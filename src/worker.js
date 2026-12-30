// Cloudflare Worker for محمد للشروحات
// Serves static assets (via the ASSETS binding) and the JSON API for the site
// and the admin dashboard.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function err(message, status = 400) {
  return json({ error: message }, status);
}

/* ---------------- crypto helpers ---------------- */

const enc = new TextEncoder();

function b64url(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(data, secret) {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return b64url(sig);
}

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SECRET = (env) => env.SESSION_SECRET || "change-me-session-secret";

async function signSession(env) {
  const payload = b64url(enc.encode(JSON.stringify({ exp: Date.now() + 1000 * 60 * 60 * 24 * 14 })));
  const sig = await hmac(payload, SECRET(env));
  return `${payload}.${sig}`;
}

async function verifySession(token, env) {
  if (!token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  const expected = await hmac(payload, SECRET(env));
  if (sig !== expected) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
    return data.exp > Date.now();
  } catch {
    return false;
  }
}

async function checkPassword(password, env) {
  const stored = await env.DB.prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'").first();
  if (stored && stored.value) {
    const [salt, hash] = stored.value.split(":");
    const calc = await sha256hex(salt + ":" + password);
    return calc === hash;
  }
  return password === (env.ADMIN_PASSWORD || "mohamed2026");
}

async function savePassword(password, env) {
  const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await sha256hex(salt + ":" + password);
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('admin_password_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).bind(`${salt}:${hash}`).run();
}

/* ---------------- auth middleware ---------------- */

async function requireAuth(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!(await verifySession(token, env))) return false;
  return true;
}

/* ---------------- data helpers ---------------- */

const DEFAULT_SETTINGS = {
  name: "محمد للشروحات",
  brand: "محمد إسماعيل",
  tagline: "منصة عربية شاملة للمعرفة والشروحات",
  description: "موقع شامل يقدّم شروحات تقنية ومقالات في الدين والصحة والتعليم والأخبار والثقافة والرياضة بأسلوب مبسّط وموثوق.",
  email: "mohamed@example.com",
  heroTitle: "مرحبًا بك في محمد للشروحات",
  heroLead: "شروحات تقنية ومقالات متنوعة في الدين والصحة والتعليم والأخبار والثقافة والرياضة — محتوى مبسّط يفيدك في يومك.",
};

function rowToPost(row) {
  let tags = [];
  try { tags = JSON.parse(row.tags || "[]"); } catch { tags = []; }
  return {
    slug: row.slug,
    title: row.title,
    cat: row.cat,
    date: row.date,
    read: row.read,
    featured: !!row.featured,
    tags,
    excerpt: row.excerpt,
    body: row.body,
  };
}

async function getSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of results || []) {
    if (row.key === "admin_password_hash") continue;
    out[row.key] = row.value;
  }
  return out;
}

async function getCategories(env) {
  const { results } = await env.DB.prepare("SELECT slug, name, color FROM categories ORDER BY sort ASC, slug ASC").all();
  return results || [];
}

async function getPosts(env) {
  const { results } = await env.DB.prepare(
    "SELECT slug, title, cat, date, read, featured, tags, excerpt, body FROM posts ORDER BY date DESC"
  ).all();
  return (results || []).map(rowToPost);
}

async function getContent(env) {
  const [settings, categories, posts] = await Promise.all([
    getSettings(env),
    getCategories(env),
    getPosts(env),
  ]);
  return { settings, categories, posts };
}

/* ---------------- validation ---------------- */

function validSlug(s) {
  return typeof s === "string" && /^[a-z0-9][a-z0-9-]{1,80}$/.test(s);
}

function cleanPost(input, existing) {
  const p = existing || {};
  const title = String(input.title ?? p.title ?? "").trim();
  const cat = String(input.cat ?? p.cat ?? "").trim();
  const date = String(input.date ?? p.date ?? new Date().toISOString().slice(0, 10)).trim();
  const read = Math.max(1, Math.min(120, parseInt(input.read ?? p.read ?? 5, 10) || 5));
  const featured = input.featured !== undefined ? (input.featured ? 1 : 0) : (p.featured ? 1 : 0);
  const excerpt = String(input.excerpt ?? p.excerpt ?? "").trim();
  const body = String(input.body ?? p.body ?? "");
  let tags = input.tags ?? p.tags ?? [];
  if (typeof tags === "string") tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
  if (!Array.isArray(tags)) tags = [];
  const slug = String(input.slug ?? p.slug ?? "").trim().toLowerCase();
  return { slug, title, cat, date, read, featured, tags, excerpt, body };
}

/* ---------------- request handler ---------------- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
        },
      });
    }

    try {
      if (path === "/api/health") return json({ ok: true, time: new Date().toISOString() });

      if (path === "/api/content" && method === "GET") {
        return json(await getContent(env));
      }

      if (path === "/api/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.password || !(await checkPassword(String(body.password), env))) {
          return err("كلمة المرور غير صحيحة", 401);
        }
        return json({ token: await signSession(env) });
      }

      if (!path.startsWith("/api/admin")) {
        return err("Not found", 404);
      }

      if (!(await requireAuth(request, env))) {
        return err("غير مصرّح", 401);
      }

      // ---- overview
      if (path === "/api/admin/overview" && method === "GET") {
        const [content, counts] = await Promise.all([
          getContent(env),
          env.DB.prepare(
            "SELECT COUNT(*) AS posts, COALESCE(SUM(featured), 0) AS featured, COALESCE(SUM(read), 0) AS read_minutes FROM posts"
          ).first(),
        ]);
        const perCat = {};
        for (const p of content.posts) perCat[p.cat] = (perCat[p.cat] || 0) + 1;
        return json({
          posts: counts.posts || 0,
          featured: counts.featured || 0,
          readMinutes: counts.read_minutes || 0,
          categories: content.categories.length,
          perCategory: perCat,
          recent: content.posts.slice(0, 5),
          settings: content.settings,
        });
      }

      // ---- posts CRUD
      if (path === "/api/admin/posts" && method === "GET") {
        return json({ posts: await getPosts(env) });
      }

      if (path === "/api/admin/posts" && method === "POST") {
        const input = cleanPost(await request.json().catch(() => ({})));
        if (!validSlug(input.slug)) return err("الرابط (slug) غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط");
        if (!input.title) return err("العنوان مطلوب");
        if (!input.cat) return err("القسم مطلوب");
        const exists = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ?").bind(input.slug).first();
        if (exists) return err("يوجد مقال بهذا الرابط بالفعل", 409);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO posts (slug, title, cat, date, read, featured, tags, excerpt, body, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          input.slug, input.title, input.cat, input.date, input.read, input.featured,
          JSON.stringify(input.tags), input.excerpt, input.body, now, now
        ).run();
        return json({ post: input }, 201);
      }

      const postMatch = path.match(/^\/api\/admin\/posts\/([a-z0-9-]+)$/);
      if (postMatch) {
        const slug = postMatch[1];
        const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).first();
        if (!row) return err("المقال غير موجود", 404);

        if (method === "GET") return json({ post: rowToPost(row) });

        if (method === "PUT") {
          const input = cleanPost(await request.json().catch(() => ({})), rowToPost(row));
          if (!input.title) return err("العنوان مطلوب");
          if (!input.cat) return err("القسم مطلوب");
          const newSlug = input.slug;
          if (!validSlug(newSlug)) return err("الرابط (slug) غير صالح");
          if (newSlug !== slug) {
            const clash = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ?").bind(newSlug).first();
            if (clash) return err("يوجد مقال آخر بهذا الرابط", 409);
          }
          const now = new Date().toISOString();
          await env.DB.prepare(
            `UPDATE posts SET slug = ?, title = ?, cat = ?, date = ?, read = ?, featured = ?, tags = ?, excerpt = ?, body = ?, updated_at = ? WHERE slug = ?`
          ).bind(
            newSlug, input.title, input.cat, input.date, input.read, input.featured,
            JSON.stringify(input.tags), input.excerpt, input.body, now, slug
          ).run();
          return json({ post: input });
        }

        if (method === "DELETE") {
          await env.DB.prepare("DELETE FROM posts WHERE slug = ?").bind(slug).run();
          return json({ ok: true });
        }
      }

      // ---- settings
      if (path === "/api/admin/settings" && method === "GET") {
        return json({ settings: await getSettings(env) });
      }

      if (path === "/api/admin/settings" && method === "PUT") {
        const body = await request.json().catch(() => ({}));
        const allowed = Object.keys(DEFAULT_SETTINGS);
        for (const key of allowed) {
          if (body[key] !== undefined) {
            await env.DB.prepare(
              "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
            ).bind(key, String(body[key])).run();
          }
        }
        return json({ settings: await getSettings(env) });
      }

      // ---- password change
      if (path === "/api/admin/password" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.current || !(await checkPassword(String(body.current), env))) {
          return err("كلمة المرور الحالية غير صحيحة", 400);
        }
        if (!body.next || String(body.next).length < 6) {
          return err("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل", 400);
        }
        await savePassword(String(body.next), env);
        return json({ ok: true });
      }

      // ---- categories CRUD
      if (path === "/api/admin/categories" && method === "GET") {
        return json({ categories: await getCategories(env) });
      }

      if (path === "/api/admin/categories" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const slug = String(body.slug || "").trim().toLowerCase();
        const name = String(body.name || "").trim();
        const color = String(body.color || "#1b3a8c").trim();
        if (!validSlug(slug)) return err("الرابط (slug) غير صالح");
        if (!name) return err("اسم القسم مطلوب");
        const exists = await env.DB.prepare("SELECT slug FROM categories WHERE slug = ?").bind(slug).first();
        if (exists) return err("يوجد قسم بهذا الرابط", 409);
        const maxSort = await env.DB.prepare("SELECT COALESCE(MAX(sort), 0) AS m FROM categories").first();
        await env.DB.prepare(
          "INSERT INTO categories (slug, name, color, sort) VALUES (?, ?, ?, ?)"
        ).bind(slug, name, color, (maxSort.m || 0) + 1).run();
        return json({ category: { slug, name, color } }, 201);
      }

      const catMatch = path.match(/^\/api\/admin\/categories\/([a-z0-9-]+)$/);
      if (catMatch && (method === "PUT" || method === "DELETE")) {
        const slug = catMatch[1];
        const existing = await env.DB.prepare("SELECT slug, name, color FROM categories WHERE slug = ?").bind(slug).first();
        if (!existing) return err("القسم غير موجود", 404);
        if (method === "DELETE") {
          const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM posts WHERE cat = ?").bind(slug).first();
          if ((used.c || 0) > 0) {
            return err(`لا يمكن حذف القسم لوجود ${used.c} مقالًا مرتبطًا به. انقل المقالات أولًا.`, 409);
          }
          await env.DB.prepare("DELETE FROM categories WHERE slug = ?").bind(slug).run();
          return json({ ok: true });
        }
        const body = await request.json().catch(() => ({}));
        const name = String(body.name || existing.name).trim();
        const color = String(body.color || existing.color).trim();
        if (!name) return err("اسم القسم مطلوب");
        await env.DB.prepare("UPDATE categories SET name = ?, color = ? WHERE slug = ?").bind(name, color, slug).run();
        return json({ category: { slug, name, color } });
      }

      return err("Not found", 404);
    } catch (e) {
      return json({ error: "خطأ في الخادم: " + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};
