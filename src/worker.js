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

function bytesToB64(bytes) {
  let bin = "";
  const arr = new Uint8Array(bytes);
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(str) {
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

async function requireAuth(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return verifySession(token, env);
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
  primaryColor: "#1b3a8c",
  logoUrl: "",
  commentsEnabled: "1",
  nav_json: "",
  footer_json: "",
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
    status: row.status || "published",
    cover: row.cover || "",
  };
}

function rowToPage(row) {
  return {
    slug: row.slug,
    title: row.title,
    body: row.body,
    status: row.status || "published",
    show_in_menu: !!row.show_in_menu,
    sort: row.sort || 0,
    updated_at: row.updated_at,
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

async function getPosts(env, includeAll = false) {
  const sql = includeAll
    ? "SELECT slug, title, cat, date, read, featured, tags, excerpt, body, status, cover FROM posts ORDER BY date DESC"
    : "SELECT slug, title, cat, date, read, featured, tags, excerpt, body, status, cover FROM posts WHERE status = 'published' ORDER BY date DESC";
  const { results } = await env.DB.prepare(sql).all();
  return (results || []).map(rowToPost);
}

async function getPages(env, includeAll = false) {
  const sql = includeAll
    ? "SELECT slug, title, body, status, show_in_menu, sort, updated_at FROM pages ORDER BY sort ASC, title ASC"
    : "SELECT slug, title, body, status, show_in_menu, sort, updated_at FROM pages WHERE status = 'published' ORDER BY sort ASC, title ASC";
  const { results } = await env.DB.prepare(sql).all();
  return (results || []).map(rowToPage);
}

async function getContent(env) {
  const [settings, categories, posts, pages] = await Promise.all([
    getSettings(env),
    getCategories(env),
    getPosts(env, false),
    getPages(env, false),
  ]);
  return { settings, categories, posts, pages };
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
  const status = String(input.status ?? p.status ?? "published") === "draft" ? "draft" : "published";
  const cover = String(input.cover ?? p.cover ?? "").trim();
  let tags = input.tags ?? p.tags ?? [];
  if (typeof tags === "string") tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
  if (!Array.isArray(tags)) tags = [];
  const slug = String(input.slug ?? p.slug ?? "").trim().toLowerCase();
  return { slug, title, cat, date, read, featured, tags, excerpt, body, status, cover };
}

function cleanPage(input, existing, isNew) {
  const p = existing || {};
  const slug = String(input.slug ?? p.slug ?? "").trim().toLowerCase();
  const title = String(input.title ?? p.title ?? "").trim();
  const body = String(input.body ?? p.body ?? "");
  const status = String(input.status ?? p.status ?? "published") === "draft" ? "draft" : "published";
  const show_in_menu = input.show_in_menu !== undefined ? (input.show_in_menu ? 1 : 0) : (p.show_in_menu ? 1 : 0);
  const sort = parseInt(input.sort ?? p.sort ?? 0, 10) || 0;
  return { slug, title, body, status, show_in_menu, sort };
}

async function upsertSetting(env, key, value) {
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).bind(key, String(value)).run();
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

      // ---- public comments
      const pubComments = path.match(/^\/api\/comments\/([a-z0-9-]+)$/);
      if (pubComments && method === "GET") {
        const settings = await getSettings(env);
        if (settings.commentsEnabled === "0") return json({ comments: [], enabled: false });
        const { results } = await env.DB.prepare(
          "SELECT id, name, body, created_at FROM comments WHERE post_slug = ? AND status = 'approved' ORDER BY created_at DESC"
        ).bind(pubComments[1]).all();
        return json({ comments: results || [], enabled: true });
      }

      if (path === "/api/comments" && method === "POST") {
        const settings = await getSettings(env);
        if (settings.commentsEnabled === "0") return err("التعليقات معطّلة حاليًا", 403);
        const body = await request.json().catch(() => ({}));
        const post_slug = String(body.post_slug || "").trim();
        const name = String(body.name || "").trim();
        const text = String(body.body || "").trim();
        if (!validSlug(post_slug)) return err("المقال غير صالح");
        if (name.length < 2) return err("الاسم قصير جدًا");
        if (text.length < 2) return err("التعليق قصير جدًا");
        if (text.length > 3000) return err("التعليق طويل جدًا");
        const post = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ? AND status = 'published'").bind(post_slug).first();
        if (!post) return err("المقال غير موجود", 404);
        const now = new Date().toISOString();
        await env.DB.prepare(
          "INSERT INTO comments (post_slug, name, email, body, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
        ).bind(post_slug, name, String(body.email || "").trim(), text, now).run();
        return json({ ok: true, message: "تم إرسال تعليقك وسيظهر بعد الموافقة عليه" }, 201);
      }

      // ---- public media
      const pubMedia = path.match(/^\/api\/media\/([a-zA-Z0-9-]{4,80})$/);
      if (pubMedia && method === "GET") {
        const row = await env.DB.prepare("SELECT mime, data FROM media WHERE id = ?").bind(pubMedia[1]).first();
        if (!row) return err("Not found", 404);
        return new Response(b64ToBytes(row.data), {
          headers: {
            "content-type": row.mime,
            "cache-control": "public, max-age=31536000, immutable",
          },
        });
      }

      if (!path.startsWith("/api/admin")) {
        return err("Not found", 404);
      }

      if (!(await requireAuth(request, env))) {
        return err("غير مصرّح", 401);
      }

      // ---- overview
      if (path === "/api/admin/overview" && method === "GET") {
        const [content, pagesAll, counts, pendingComments, mediaCount] = await Promise.all([
          getContent(env),
          getPages(env, true),
          env.DB.prepare(
            "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status='published' THEN 1 ELSE 0 END),0) AS published, COALESCE(SUM(featured), 0) AS featured, COALESCE(SUM(read), 0) AS read_minutes FROM posts"
          ).first(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM comments WHERE status = 'pending'").first(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM media").first(),
        ]);
        const perCat = {};
        for (const p of content.posts) perCat[p.cat] = (perCat[p.cat] || 0) + 1;
        return json({
          posts: counts.total || 0,
          published: counts.published || 0,
          drafts: (counts.total || 0) - (counts.published || 0),
          featured: counts.featured || 0,
          readMinutes: counts.read_minutes || 0,
          categories: content.categories.length,
          pages: pagesAll.length,
          pendingComments: pendingComments.c || 0,
          media: mediaCount.c || 0,
          perCategory: perCat,
          recent: content.posts.slice(0, 5),
        });
      }

      // ---- posts CRUD
      if (path === "/api/admin/posts" && method === "GET") {
        return json({ posts: await getPosts(env, true) });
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
          `INSERT INTO posts (slug, title, cat, date, read, featured, tags, excerpt, body, created_at, updated_at, status, cover)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          input.slug, input.title, input.cat, input.date, input.read, input.featured,
          JSON.stringify(input.tags), input.excerpt, input.body, now, now, input.status, input.cover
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
            `UPDATE posts SET slug = ?, title = ?, cat = ?, date = ?, read = ?, featured = ?, tags = ?, excerpt = ?, body = ?, status = ?, cover = ?, updated_at = ? WHERE slug = ?`
          ).bind(
            newSlug, input.title, input.cat, input.date, input.read, input.featured,
            JSON.stringify(input.tags), input.excerpt, input.body, input.status, input.cover, now, slug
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
        const allowed = ["name", "brand", "tagline", "description", "email", "heroTitle", "heroLead", "primaryColor", "logoUrl", "commentsEnabled"];
        for (const key of allowed) {
          if (body[key] !== undefined) await upsertSetting(env, key, body[key]);
        }
        return json({ settings: await getSettings(env) });
      }

      // ---- menu (header + footer)
      if (path === "/api/admin/menu" && method === "GET") {
        const s = await getSettings(env);
        let nav = [];
        let footer = [];
        try { nav = JSON.parse(s.nav_json || "[]"); } catch { nav = []; }
        try { footer = JSON.parse(s.footer_json || "[]"); } catch { footer = []; }
        return json({ nav, footer });
      }

      if (path === "/api/admin/menu" && method === "PUT") {
        const body = await request.json().catch(() => ({}));
        const cleanLinks = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 30).map((l) => ({
          label: String((l && l.label) || "").trim().slice(0, 60),
          href: String((l && l.href) || "").trim().slice(0, 300),
        })).filter((l) => l.label && l.href);
        if (body.nav !== undefined) await upsertSetting(env, "nav_json", JSON.stringify(cleanLinks(body.nav)));
        if (body.footer !== undefined) await upsertSetting(env, "footer_json", JSON.stringify(cleanLinks(body.footer)));
        if (body.commentsEnabled !== undefined) await upsertSetting(env, "commentsEnabled", body.commentsEnabled ? "1" : "0");
        const s = await getSettings(env);
        return json({
          nav: JSON.parse(s.nav_json || "[]"),
          footer: JSON.parse(s.footer_json || "[]"),
          commentsEnabled: s.commentsEnabled !== "0",
        });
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

      // ---- pages CRUD
      if (path === "/api/admin/pages" && method === "GET") {
        return json({ pages: await getPages(env, true) });
      }

      if (path === "/api/admin/pages" && method === "POST") {
        const input = cleanPage(await request.json().catch(() => ({})), null, true);
        if (!validSlug(input.slug)) return err("الرابط (slug) غير صالح");
        if (!input.title) return err("عنوان الصفحة مطلوب");
        const exists = await env.DB.prepare("SELECT slug FROM pages WHERE slug = ?").bind(input.slug).first();
        if (exists) return err("يوجد صفحة بهذا الرابط", 409);
        const now = new Date().toISOString();
        await env.DB.prepare(
          "INSERT INTO pages (slug, title, body, status, show_in_menu, sort, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(input.slug, input.title, input.body, input.status, input.show_in_menu, input.sort, now).run();
        return json({ page: { ...input, updated_at: now } }, 201);
      }

      const pageMatch = path.match(/^\/api\/admin\/pages\/([a-z0-9-]+)$/);
      if (pageMatch) {
        const slug = pageMatch[1];
        const row = await env.DB.prepare("SELECT * FROM pages WHERE slug = ?").bind(slug).first();
        if (!row) return err("الصفحة غير موجودة", 404);
        if (method === "GET") return json({ page: rowToPage(row) });
        if (method === "PUT") {
          const input = cleanPage(await request.json().catch(() => ({})), rowToPage(row), false);
          if (!input.title) return err("عنوان الصفحة مطلوب");
          const newSlug = String(input.slug || slug).toLowerCase();
          if (!validSlug(newSlug)) return err("الرابط (slug) غير صالح");
          if (newSlug !== slug) {
            const clash = await env.DB.prepare("SELECT slug FROM pages WHERE slug = ?").bind(newSlug).first();
            if (clash) return err("يوجد صفحة أخرى بهذا الرابط", 409);
          }
          await env.DB.prepare(
            "UPDATE pages SET slug = ?, title = ?, body = ?, status = ?, show_in_menu = ?, sort = ?, updated_at = ? WHERE slug = ?"
          ).bind(newSlug, input.title, input.body, input.status, input.show_in_menu, input.sort, new Date().toISOString(), slug).run();
          return json({ page: input });
        }
        if (method === "DELETE") {
          await env.DB.prepare("DELETE FROM pages WHERE slug = ?").bind(slug).run();
          return json({ ok: true });
        }
      }

      // ---- media
      if (path === "/api/admin/media" && method === "GET") {
        const { results } = await env.DB.prepare("SELECT id, name, mime, size, created_at FROM media ORDER BY created_at DESC").all();
        return json({ media: results || [] });
      }

      if (path === "/api/admin/media" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const name = String(body.name || "image").trim().slice(0, 120);
        const mime = String(body.mime || "").trim().toLowerCase();
        const data = String(body.data || "");
        if (!data) return err("الملف فارغ");
        if (!/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/.test(mime)) return err("نوع الملف غير مدعوم (صور فقط: PNG/JPG/GIF/WEBP/AVIF/SVG)");
        let bytes;
        try { bytes = b64ToBytes(data); } catch { return err("بيانات الملف غير صالحة"); }
        if (bytes.length > 1_200_000) return err("حجم الصورة يتجاوز 1.2 ميجابايت");
        const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
        await env.DB.prepare(
          "INSERT INTO media (id, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(id, name, mime, bytes.length, data, new Date().toISOString()).run();
        return json({ media: { id, name, mime, size: bytes.length, url: `/api/media/${id}` } }, 201);
      }

      const mediaMatch = path.match(/^\/api\/admin\/media\/([a-zA-Z0-9-]{4,80})$/);
      if (mediaMatch && method === "DELETE") {
        await env.DB.prepare("DELETE FROM media WHERE id = ?").bind(mediaMatch[1]).run();
        return json({ ok: true });
      }

      // ---- comments moderation
      if (path === "/api/admin/comments" && method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT c.id, c.post_slug, c.name, c.email, c.body, c.status, c.created_at, p.title AS post_title FROM comments c LEFT JOIN posts p ON p.slug = c.post_slug ORDER BY c.created_at DESC LIMIT 300"
        ).all();
        return json({ comments: results || [] });
      }

      const commentMatch = path.match(/^\/api\/admin\/comments\/(\d+)$/);
      if (commentMatch) {
        const id = commentMatch[1];
        if (method === "DELETE") {
          await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id).run();
          return json({ ok: true });
        }
        if (method === "PUT") {
          const body = await request.json().catch(() => ({}));
          const status = String(body.status || "").trim();
          if (!["pending", "approved", "spam"].includes(status)) return err("حالة غير صالحة");
          await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
          return json({ ok: true });
        }
      }

      return err("Not found", 404);
    } catch (e) {
      return json({ error: "خطأ في الخادم: " + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};
