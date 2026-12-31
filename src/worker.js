// Cloudflare Worker for محمد للشروحات
// Serves static assets (via the ASSETS binding) and the hardened JSON API for
// the public site and the admin dashboard.

/* ---------------- HTTP helpers ---------------- */

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'none'",
    "upgrade-insecure-requests",
  ].join("; "),
};

function withSecurityHeaders(res, { noStore = false } = {}) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  if (noStore) headers.set("cache-control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function err(message, status = 400, extraHeaders = {}) {
  return json({ error: message }, status, extraHeaders);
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
  const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
  const bin = atob(str + pad);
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

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function timingSafeEqualBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function getSecret(env) {
  const s = env.SESSION_SECRET;
  if (!s || typeof s !== "string" || s.length < 32) {
    throw new Error("SESSION_SECRET is missing or too short");
  }
  return s;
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

const PBKDF2_ITERATIONS = 100000;

async function derivePassword(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" }, key, 256
  );
  return new Uint8Array(bits);
}

/* ---------------- sessions ---------------- */

const SESSION_COOKIE = "mhs_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

async function getSessionEpoch(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'session_epoch'").first();
  return row && row.value ? String(row.value) : "1";
}

async function signSession(env) {
  const now = Date.now();
  const payload = b64url(enc.encode(JSON.stringify({
    exp: now + SESSION_TTL_SECONDS * 1000,
    iat: now,
    ep: await getSessionEpoch(env),
    jti: b64url(crypto.getRandomValues(new Uint8Array(12))),
  })));
  const sig = await hmac(payload, await getSecret(env));
  return `${payload}.${sig}`;
}

async function verifySession(token, env) {
  if (!token || typeof token !== "string" || token.length > 2048 || !token.includes(".")) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  let expected;
  try { expected = await hmac(payload, await getSecret(env)); } catch { return false; }
  if (!timingSafeEqualStr(sig, expected)) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
    const now = Date.now();
    if (typeof data.exp !== "number" || data.exp <= now) return false;
    if (typeof data.iat !== "number" || data.iat > now + 60000 || now - data.iat > SESSION_TTL_SECONDS * 1000 + 60000) return false;
    if (String(data.ep || "") !== (await getSessionEpoch(env))) return false;
    return true;
  } catch {
    return false;
  }
}

function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return "";
}

function sessionCookie(token, maxAge = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

async function requireAuth(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return false;
  return verifySession(token, env);
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function csrfOk(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return true;
  if (request.headers.get("x-requested-with") !== "mhs-admin") return false;
  return sameOrigin(request);
}

/* ---------------- password & rate limiting ---------------- */

async function checkPassword(password, env) {
  const stored = await env.DB.prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'").first();
  if (stored && stored.value) {
    const value = String(stored.value);
    if (value.startsWith("pbkdf2$")) {
      const parts = value.split("$");
      if (parts.length !== 4) return false;
      const iterations = parseInt(parts[1], 10);
      if (!iterations || iterations < 10000 || iterations > 2000000) return false;
      try {
        const salt = b64ToBytes(parts[2]);
        const expected = b64ToBytes(parts[3]);
        const actual = await derivePassword(password, salt, iterations);
        return timingSafeEqualBytes(actual, expected);
      } catch {
        return false;
      }
    }
    // Legacy format: salt:sha256(salt:password) — verify then upgrade to PBKDF2.
    const [salt, hash] = value.split(":");
    if (salt && hash) {
      const calc = await sha256hex(salt + ":" + password);
      if (timingSafeEqualStr(calc, hash)) {
        await savePassword(password, env);
        return true;
      }
    }
    return false;
  }
  const fallback = env.ADMIN_PASSWORD || "";
  if (!fallback) return false;
  const a = await sha256hex("env:" + password);
  const b = await sha256hex("env:" + fallback);
  if (timingSafeEqualStr(a, b)) {
    await savePassword(password, env);
    return true;
  }
  return false;
}

async function savePassword(password, env) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(password, salt, PBKDF2_ITERATIONS);
  const stored = `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('admin_password_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).bind(stored).run();
}

async function rotateSessionEpoch(env) {
  const cur = parseInt(await getSessionEpoch(env), 10) || 1;
  const next = String(cur + 1);
  await upsertSetting(env, "session_epoch", next);
  return next;
}

async function getRate(env, key) {
  try {
    return await env.DB.prepare(
      "SELECT attempts, window_start, locked_until FROM rate_limits WHERE key = ?"
    ).bind(key).first();
  } catch {
    return null;
  }
}

async function bumpRate(env, key, windowMs, maxAttempts, lockMs) {
  const now = Date.now();
  const row = await getRate(env, key);
  let attempts = 1;
  let window_start = now;
  let locked_until = 0;
  if (row && now - row.window_start < windowMs) {
    attempts = (row.attempts || 0) + 1;
    window_start = row.window_start;
    locked_until = row.locked_until || 0;
    if (attempts >= maxAttempts && lockMs > 0) {
      locked_until = Math.max(locked_until, now + lockMs);
    }
  }
  await env.DB.prepare(
    `INSERT INTO rate_limits (key, attempts, window_start, locked_until) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, window_start = excluded.window_start, locked_until = excluded.locked_until`
  ).bind(key, attempts, window_start, locked_until).run();
  return { attempts, window_start, locked_until };
}

async function clearRate(env, key) {
  await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run();
}

async function clientKey(request, env, prefix) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const secret = await getSecret(env);
  const digest = await hmac(`rate|${prefix}|${ip}`, secret);
  return `${prefix}:${digest.slice(0, 32)}`;
}

async function readJson(request, maxBytes = 32768) {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    throw new HttpError(415, "نوع المحتوى يجب أن يكون application/json");
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new HttpError(413, "حجم الطلب كبير جدًا");
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, "حجم الطلب كبير جدًا");
  try {
    const parsed = JSON.parse(text || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new HttpError(400, "بيانات JSON غير صالحة");
    }
    return parsed;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "بيانات JSON غير صالحة");
  }
}

/* ---------------- validation & sanitization ---------------- */

function validSlug(s) {
  return typeof s === "string" && /^[a-z0-9][a-z0-9-]{1,80}$/.test(s);
}

function stripControl(s) {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

function safeUrl(input, opts = {}) {
  if (typeof input !== "string") return "";
  const u = input.trim();
  if (!u) return "";
  const max = opts.max || 500;
  if (u.length > max) return "";
  if (/[\u0000-\u001F\u007F\s]/.test(u.slice(0, 12)) || /[\u0000-\u001F\u007F]/.test(u)) return "";
  const schemeMatch = u.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const allowed = opts.schemes || ["http", "https"];
    if (!allowed.includes(scheme)) return "";
    if ((scheme === "http" || scheme === "https") && !/^https?:\/\/[^\s/]+/i.test(u)) return "";
    if ((scheme === "mailto" || scheme === "tel") && u.length < scheme.length + 3) return "";
    return u;
  }
  if (opts.relative === false) return "";
  if (!/^[#/.]/.test(u) && !/^[A-Za-z0-9_\-\u0600-\u06FF]/.test(u)) return "";
  // Block protocol-relative and backslash tricks.
  if (u.startsWith("//") || u.includes("\\")) return "";
  return u;
}

function isSafeContentUrl(val, attr) {
  if (attr === "srcset") {
    return val.split(",").every((part) => {
      const first = part.trim().split(/\s+/)[0] || "";
      return safeUrl(first, { schemes: ["http", "https"], max: 1000 }) !== "" || first.startsWith("/") || first.startsWith("./");
    });
  }
  if (attr === "href" || attr === "xlink:href") {
    return safeUrl(val, { schemes: ["http", "https", "mailto", "tel"], max: 2000 }) !== "";
  }
  return safeUrl(val, { schemes: ["http", "https"], max: 2000 }) !== "" || val.trim().startsWith("/") || val.trim().startsWith("./");
}

function sanitizeHtml(input, maxLen = 200000) {
  let s = String(input ?? "");
  if (s.length > maxLen) s = s.slice(0, maxLen);
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  const blocked = [
    "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet",
    "form", "input", "button", "textarea", "select", "option", "meta", "link", "base",
    "svg", "math", "template", "noscript",
  ];
  for (const tag of blocked) {
    s = s.replace(new RegExp(`<\\s*${tag}\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*${tag}\\s*>`, "gi"), "");
    s = s.replace(new RegExp(`<\\s*\\/?\\s*${tag}\\b[^>]*>`, "gi"), "");
  }
  // Only rewrite attributes inside real HTML tags so escaped code samples
  // such as &lt;script src=...&gt; keep their exact text.
  s = s.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g, (m, tag, attrs) => {
    let a = attrs;
    // Remove all inline event handlers and srcdoc.
    a = a.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    a = a.replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    // Validate URL-bearing attributes.
    a = a.replace(
      /\s+(href|src|xlink:href|action|formaction|poster|background|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (m2, attr, dq, sq, bare) => {
        const val = String(dq ?? sq ?? bare ?? "").trim();
        if (!isSafeContentUrl(val, attr.toLowerCase())) return "";
        return ` ${attr}="${val.replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
      }
    );
    // Sanitize inline styles against CSS-based injection.
    a = a.replace(/\s+style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m3, dq, sq, bare) => {
      const val = String(dq ?? sq ?? bare ?? "");
      if (/expression\s*\(|javascript\s*:|vbscript\s*:|@import|behavior\s*:|url\s*\(\s*["']?\s*(?:javascript|data|vbscript)\s*:/i.test(val)) {
        return "";
      }
      return ` style="${val.replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
    });
    // Remove dangerous protocols left in odd attribute contexts.
    a = a.replace(/(?:javascript|vbscript|data)\s*:/gi, "");
    return `<${tag}${a}>`;
  });
  return s;
}

function cleanText(value, maxLen, fallback = "") {
  let s = stripControl(value ?? fallback).trim();
  if (s.length > maxLen) s = s.slice(0, maxLen);
  return s;
}

function cleanPost(input, existing) {
  const p = existing || {};
  const slug = String(input.slug ?? p.slug ?? "").trim().toLowerCase();
  const title = cleanText(input.title ?? p.title, 200);
  const cat = cleanText(input.cat ?? p.cat, 60);
  let date = cleanText(input.date ?? p.date ?? new Date().toISOString().slice(0, 10), 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) {
    date = /^\d{4}-\d{2}-\d{2}$/.test(p.date || "") ? p.date : new Date().toISOString().slice(0, 10);
  }
  const read = Math.max(1, Math.min(120, parseInt(input.read ?? p.read ?? 5, 10) || 5));
  const featured = input.featured !== undefined ? (input.featured ? 1 : 0) : (p.featured ? 1 : 0);
  const excerpt = cleanText(input.excerpt ?? p.excerpt, 600);
  const body = sanitizeHtml(input.body ?? p.body ?? "", 200000);
  const status = String(input.status ?? p.status ?? "published") === "draft" ? "draft" : "published";
  const rawCover = String(input.cover ?? p.cover ?? "").trim();
  const cover = rawCover ? safeUrl(rawCover, { schemes: ["http", "https"], max: 600 }) : "";
  let tags = input.tags ?? p.tags ?? [];
  if (typeof tags === "string") tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
  if (!Array.isArray(tags)) tags = [];
  tags = tags.slice(0, 20).map((t) => cleanText(t, 40)).filter(Boolean);
  const coverCaption = cleanText(input.cover_caption ?? p.cover_caption ?? "", 240);
  return { slug, title, cat, date, read, featured, tags, excerpt, body, status, cover, cover_caption: coverCaption };
}

function cleanPage(input, existing) {
  const p = existing || {};
  const slug = String(input.slug ?? p.slug ?? "").trim().toLowerCase();
  const title = cleanText(input.title ?? p.title, 200);
  const body = sanitizeHtml(input.body ?? p.body ?? "", 200000);
  const status = String(input.status ?? p.status ?? "published") === "draft" ? "draft" : "published";
  const show_in_menu = input.show_in_menu !== undefined ? (input.show_in_menu ? 1 : 0) : (p.show_in_menu ? 1 : 0);
  const sort = Math.max(-1000, Math.min(1000, parseInt(input.sort ?? p.sort ?? 0, 10) || 0));
  return { slug, title, body, status, show_in_menu, sort };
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
  if (!Array.isArray(tags)) tags = [];
  return {
    slug: row.slug,
    title: row.title,
    cat: row.cat,
    date: row.date,
    read: row.read,
    featured: !!row.featured,
    tags,
    excerpt: row.excerpt,
    body: sanitizeHtml(row.body || ""),
    status: row.status || "published",
    cover: row.cover || "",
    cover_caption: row.cover_caption || "",
  };
}

function rowToPage(row) {
  return {
    slug: row.slug,
    title: row.title,
    body: sanitizeHtml(row.body || ""),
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
    if (row.key === "admin_password_hash" || row.key === "session_epoch") continue;
    out[row.key] = row.value;
  }
  return out;
}

async function getCategories(env) {
  const { results } = await env.DB.prepare(
    "SELECT slug, name, color FROM categories ORDER BY sort ASC, slug ASC"
  ).all();
  return results || [];
}

async function getPosts(env, includeAll = false) {
  const sql = includeAll
    ? "SELECT slug, title, cat, date, read, featured, tags, excerpt, body, status, cover, cover_caption FROM posts ORDER BY date DESC"
    : "SELECT slug, title, cat, date, read, featured, tags, excerpt, body, status, cover, cover_caption FROM posts WHERE status = 'published' ORDER BY date DESC";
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

async function upsertSetting(env, key, value) {
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).bind(key, String(value)).run();
}

/* ---------------- media ---------------- */

const IMAGE_TYPES = {
  "image/png": { ext: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", magic: [0xff, 0xd8, 0xff] },
  "image/gif": { ext: "gif", magic: [0x47, 0x49, 0x46, 0x38] },
  "image/webp": { ext: "webp", magic: [0x52, 0x49, 0x46, 0x46] },
  "image/avif": { ext: "avif", magic: null },
};

function matchesImageMagic(bytes, mime) {
  const info = IMAGE_TYPES[mime];
  if (!info) return false;
  if (mime === "image/avif") {
    // ....ftypavif / ftypavis
    if (bytes.length < 12) return false;
    const brand = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (brand !== "ftyp") return false;
    const sub = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return sub === "avif" || sub === "avis" || sub === "mif1";
  }
  const magic = info.magic;
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic[i]) return false;
  if (mime === "image/webp") {
    if (bytes.length < 12) return false;
    return String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP";
  }
  return true;
}

/* ---------------- API handlers ---------------- */

async function handleLogin(request, env) {
  if (!sameOrigin(request)) throw new HttpError(403, "طلب غير مسموح");
  const ipKey = await clientKey(request, env, "login");
  const state = await getRate(env, ipKey);
  const now = Date.now();
  if (state && state.locked_until > now) {
    const retry = Math.ceil((state.locked_until - now) / 1000);
    throw new HttpError(429, "محاولات دخول كثيرة. حاول مرة أخرى بعد قليل.", { "retry-after": String(Math.max(1, retry)) });
  }
  const body = await readJson(request, 4096);
  const password = typeof body.password === "string" ? body.password.slice(0, 300) : "";
  if (!password) throw new HttpError(401, "كلمة المرور غير صحيحة");
  const ok = await checkPassword(password, env);
  if (!ok) {
    const r = await bumpRate(env, ipKey, 15 * 60 * 1000, 5, 15 * 60 * 1000);
    if (r.locked_until > now) {
      throw new HttpError(429, "محاولات دخول كثيرة. حاول مرة أخرى بعد 15 دقيقة.", {
        "retry-after": String(Math.ceil((r.locked_until - now) / 1000)),
      });
    }
    throw new HttpError(401, "كلمة المرور غير صحيحة");
  }
  await clearRate(env, ipKey);
  const token = await signSession(env);
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(token) });
}

/* ---------------- trending topics (world + Sudan) ---------------- */

const SUDAN_KEYWORDS = /السودان|السوداني|الخرطوم|دارفور|كسلا|القضارف|بورتسودان|الدعم السريع|الفاشر|نيالا|الأبيض|الرصيرص|سنار|ود مدني/i;

const TRENDING_FEEDS = {
  world: [
    { url: "https://www.aljazeera.net/rss", source: "الجزيرة نت" },
    { url: "https://feeds.bbci.co.uk/arabic/rss.xml", source: "BBC عربي" },
    { url: "https://rss.dw.com/rdf/rss-ar-all", source: "DW عربية" },
    { url: "https://www.france24.com/ar/rss", source: "فرانس 24" },
  ],
  sudan: [
    { url: "https://www.dabangasudan.org/ar/feed", source: "راديو دبنقا" },
    { url: "https://darfur24.com/feed/", source: "دارفور24" },
    { url: "https://kushnews.net/feed/", source: "كوش نيوز" },
    { url: "https://www.aljazeera.net/rss", source: "الجزيرة نت", filter: SUDAN_KEYWORDS },
  ],
};

function rssTag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  return m ? m[1] : "";
}

function decodeNewsText(value) {
  let s = String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ""; }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try { return String.fromCodePoint(Number(d)); } catch { return ""; }
    });
  const map = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
  s = s.replace(/&(amp|quot|apos|lt|gt|nbsp);/g, (_, n) => map[n]);
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function parseNewsItems(xml, limit = 6, defaultSource = "", filter = null) {
  const items = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(xml)) && items.length < 100) {
    const block = m[1];
    let title = decodeNewsText(rssTag(block, "title"));
    if (!title) continue;
    let summary = decodeNewsText(rssTag(block, "description"));
    if (summary.length > 220) summary = summary.slice(0, 217).replace(/\s+\S*$/, "") + "…";
    let source = defaultSource || decodeNewsText(rssTag(block, "News:Source")) || decodeNewsText(rssTag(block, "source"));
    if (!source) {
      const sep = title.lastIndexOf(" - ");
      if (sep > 10 && title.length - sep <= 48) {
        source = title.slice(sep + 3).trim();
        title = title.slice(0, sep).trim();
      }
    }
    if (!title) continue;
    if (filter && !filter.test(title + " " + summary)) continue;
    const ts = Date.parse(decodeNewsText(rssTag(block, "pubDate")));
    items.push({
      title: title.slice(0, 220),
      summary: summary.slice(0, 220),
      source: (source || "مصدر إخباري").slice(0, 60),
      publishedAt: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
    });
  }
  const seen = new Set();
  const now = Date.now();
  const recent = items.filter((it) => {
    if (!it.publishedAt) return true;
    const age = now - Date.parse(it.publishedAt);
    return age >= -60 * 60 * 1000 && age <= 14 * 24 * 60 * 60 * 1000;
  });
  return (recent.length ? recent : items)
    .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")))
    .filter((it) => {
      const key = it.title.replace(/\s+/g, " ").toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

async function fetchTrendingFeed(feed, limit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let res;
  let xml;
  try {
    res = await fetch(feed.url, {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; MohamedSite/1.0; +https://m.mhs1.workers.dev/)",
        "accept": "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
        "accept-language": "ar,en;q=0.8",
      },
      signal: controller.signal,
      cf: { cacheTtl: 600, cacheEverything: true },
    });
    if (!res.ok) throw new Error(`${feed.source || feed.url} ${res.status}`);
    xml = await res.text();
  } finally {
    clearTimeout(timer);
  }
  const items = parseNewsItems(xml, feed.filter ? 40 : limit, feed.source || "", feed.filter || null);
  if (!items.length) throw new Error(`${feed.source || feed.url} empty`);
  return items.slice(0, limit);
}

async function fetchTrendingGroup(feeds, limit, exclude = null) {
  const results = await Promise.allSettled(feeds.map((feed) => fetchTrendingFeed(feed, 4)));
  const items = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else errors.push(r.reason && r.reason.message ? r.reason.message : `feed ${i} failed`);
  });
  const seen = new Set();
  const merged = items
    .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")))
    .filter((it) => {
      if (exclude && exclude.test(it.title + " " + (it.summary || ""))) return false;
      const key = it.title.replace(/\s+/g, " ").toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map((it, i) => ({ rank: i + 1, ...it }));
  if (!merged.length) throw new Error(errors.join(" | ") || "no items");
  return merged;
}

async function readStoredNews(env) {
  if (!env || !env.DB) return null;
  try {
    const row = await env.DB.prepare("SELECT payload FROM news_cache WHERE id = 1").first();
    if (!row || !row.payload) return null;
    const data = JSON.parse(row.payload);
    if (!data || !Array.isArray(data.world) || !Array.isArray(data.sudan)) return null;
    return data;
  } catch { return null; }
}

async function writeStoredNews(env, data) {
  if (!env || !env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO news_cache (id, payload, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at"
    ).bind(JSON.stringify(data), data.updatedAt || new Date().toISOString()).run();
  } catch { /* best-effort archive */ }
}

async function getTrending(env, origin, fresh = false) {
  const REFRESH_MS = 60 * 1000;
  let cache = null;
  try { cache = caches.default; } catch { /* cache unavailable */ }
  const key = new Request(`${origin}/__trending_cache_v3__`);
  let cached = null;
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) cached = await hit.json();
    } catch { /* ignore corrupt cache */ }
  }
  if (!cached) cached = await readStoredNews(env);
  if (cached && !fresh) {
    const age = Date.now() - Date.parse(cached.updatedAt || 0);
    if (Number.isFinite(age) && age >= 0 && age < REFRESH_MS) return cached;
  }
  const [worldRes, sudanRes] = await Promise.allSettled([
    fetchTrendingGroup(TRENDING_FEEDS.world, 12, SUDAN_KEYWORDS),
    fetchTrendingGroup(TRENDING_FEEDS.sudan, 12),
  ]);
  const world = worldRes.status === "fulfilled" ? worldRes.value : [];
  const sudan = sudanRes.status === "fulfilled" ? sudanRes.value : [];
  if (!world.length && !sudan.length) {
    console.error("trending feeds failed", worldRes.status === "rejected" ? worldRes.reason : "", sudanRes.status === "rejected" ? sudanRes.reason : "");
    if (cached && Array.isArray(cached.world) && Array.isArray(cached.sudan)) return { ...cached, stale: true };
    throw new HttpError(502, "تعذّر جلب الأخبار الآن، حاول لاحقًا");
  }
  const data = {
    world: world.length ? world : (cached && Array.isArray(cached.world) ? cached.world : []),
    sudan: sudan.length ? sudan : (cached && Array.isArray(cached.sudan) ? cached.sudan : []),
    updatedAt: new Date().toISOString(),
    partial: !world.length || !sudan.length,
  };
  await writeStoredNews(env, data);
  if (cache) {
    try {
      await cache.put(key, new Response(JSON.stringify(data), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "public, max-age=604800",
        },
      }));
    } catch { /* cache write failure is non-fatal */ }
  }
  return data;
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { allow: "GET, POST, PUT, DELETE, OPTIONS", "cache-control": "no-store" },
    });
  }

  if (path === "/api/health" && method === "GET") {
    return json({ ok: true });
  }

  if (path === "/api/content" && method === "GET") {
    return json(await getContent(env));
  }

  if (path === "/api/trending" && method === "GET") {
    const fresh = url.searchParams.get("fresh") === "1";
    const data = await getTrending(env, url.origin, fresh);
    if (fresh) return json(data, 200, { "cache-control": "no-store" });
    return json(data, 200, { "cache-control": "public, max-age=60, stale-while-revalidate=60" });
  }

  if (path === "/api/login") {
    if (method !== "POST") throw new HttpError(405, "الطريقة غير مسموحة");
    return handleLogin(request, env);
  }

  if (path === "/api/logout" && method === "POST") {
    if (!sameOrigin(request)) throw new HttpError(403, "طلب غير مسموح");
    return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
  }

  // ---- public comments
  const pubComments = path.match(/^\/api\/comments\/([a-z0-9-]+)$/);
  if (pubComments && method === "GET") {
    const settings = await getSettings(env);
    if (settings.commentsEnabled === "0") return json({ comments: [], enabled: false });
    const { results } = await env.DB.prepare(
      "SELECT id, name, body, created_at FROM comments WHERE post_slug = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 200"
    ).bind(pubComments[1]).all();
    return json({ comments: results || [], enabled: true });
  }

  if (path === "/api/comments") {
    if (method !== "POST") throw new HttpError(405, "الطريقة غير مسموحة");
    if (!sameOrigin(request)) throw new HttpError(403, "طلب غير مسموح");
    const settings = await getSettings(env);
    if (settings.commentsEnabled === "0") throw new HttpError(403, "التعليقات معطّلة حاليًا");
    const body = await readJson(request, 8192);
    // Honeypot field: silently accept but discard bot submissions.
    if (typeof body.website === "string" && body.website.trim()) {
      return json({ ok: true, message: "تم إرسال تعليقك وسيظهر بعد الموافقة عليه" }, 201);
    }
    const post_slug = String(body.post_slug || "").trim();
    const name = cleanText(body.name, 100);
    const email = cleanText(body.email, 120);
    const text = cleanText(body.body, 4000);
    if (!validSlug(post_slug)) throw new HttpError(400, "المقال غير صالح");
    if (name.length < 2 || name.length > 60) throw new HttpError(400, "الاسم يجب أن يكون بين حرفين و60 حرفًا");
    if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(email)) {
      throw new HttpError(400, "البريد الإلكتروني غير صالح");
    }
    if (text.length < 2) throw new HttpError(400, "التعليق قصير جدًا");
    if (text.length > 3000) throw new HttpError(400, "التعليق طويل جدًا");
    const linkCount = (text.match(/https?:\/\//gi) || []).length;
    if (linkCount > 2) throw new HttpError(400, "لا يُسمح بأكثر من رابطين في التعليق");
    const post = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ? AND status = 'published'").bind(post_slug).first();
    if (!post) throw new HttpError(404, "المقال غير موجود");
    const cKey = await clientKey(request, env, "comment");
    const cState = await getRate(env, cKey);
    if (cState && cState.locked_until > Date.now()) {
      throw new HttpError(429, "أرسلت تعليقات كثيرة. حاول لاحقًا.", { "retry-after": "600" });
    }
    const cRate = await bumpRate(env, cKey, 10 * 60 * 1000, 5, 10 * 60 * 1000);
    if (cRate.attempts > 5) {
      throw new HttpError(429, "أرسلت تعليقات كثيرة. حاول لاحقًا.", { "retry-after": "600" });
    }
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO comments (post_slug, name, email, body, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
    ).bind(post_slug, name, email, text, now).run();
    return json({ ok: true, message: "تم إرسال تعليقك وسيظهر بعد الموافقة عليه" }, 201);
  }

  // ---- public media
  const pubMedia = path.match(/^\/api\/media\/([a-zA-Z0-9-]{4,80})$/);
  if (pubMedia && method === "GET") {
    const row = await env.DB.prepare("SELECT mime, data FROM media WHERE id = ?").bind(pubMedia[1]).first();
    if (!row || !IMAGE_TYPES[row.mime]) throw new HttpError(404, "Not found");
    let bytes;
    try { bytes = b64ToBytes(row.data); } catch { throw new HttpError(404, "Not found"); }
    return new Response(bytes, {
      headers: {
        "content-type": row.mime,
        "content-length": String(bytes.length),
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "content-disposition": "inline",
      },
    });
  }

  if (!path.startsWith("/api/admin")) {
    throw new HttpError(404, "Not found");
  }

  if (!(await requireAuth(request, env))) {
    throw new HttpError(401, "غير مصرّح");
  }
  if (!csrfOk(request)) {
    throw new HttpError(403, "طلب غير مسموح");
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
    const input = cleanPost(await readJson(request, 300000));
    if (!validSlug(input.slug)) throw new HttpError(400, "الرابط (slug) غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط");
    if (!input.title) throw new HttpError(400, "العنوان مطلوب");
    if (!input.cat) throw new HttpError(400, "القسم مطلوب");
    const catRow = await env.DB.prepare("SELECT slug FROM categories WHERE slug = ?").bind(input.cat).first();
    if (!catRow) throw new HttpError(400, "القسم غير موجود");
    const exists = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ?").bind(input.slug).first();
    if (exists) throw new HttpError(409, "يوجد مقال بهذا الرابط بالفعل");
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO posts (slug, title, cat, date, read, featured, tags, excerpt, body, created_at, updated_at, status, cover, cover_caption)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      input.slug, input.title, input.cat, input.date, input.read, input.featured,
      JSON.stringify(input.tags), input.excerpt, input.body, now, now, input.status, input.cover, input.cover_caption
    ).run();
    return json({ post: input }, 201);
  }

  const postMatch = path.match(/^\/api\/admin\/posts\/([a-z0-9-]+)$/);
  if (postMatch) {
    const slug = postMatch[1];
    const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).first();
    if (!row) throw new HttpError(404, "المقال غير موجود");

    if (method === "GET") return json({ post: rowToPost(row) });

    if (method === "PUT") {
      const input = cleanPost(await readJson(request, 300000), rowToPost(row));
      if (!input.title) throw new HttpError(400, "العنوان مطلوب");
      if (!input.cat) throw new HttpError(400, "القسم مطلوب");
      const catRow = await env.DB.prepare("SELECT slug FROM categories WHERE slug = ?").bind(input.cat).first();
      if (!catRow) throw new HttpError(400, "القسم غير موجود");
      const newSlug = input.slug;
      if (!validSlug(newSlug)) throw new HttpError(400, "الرابط (slug) غير صالح");
      if (newSlug !== slug) {
        const clash = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ?").bind(newSlug).first();
        if (clash) throw new HttpError(409, "يوجد مقال آخر بهذا الرابط");
      }
      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE posts SET slug = ?, title = ?, cat = ?, date = ?, read = ?, featured = ?, tags = ?, excerpt = ?, body = ?, status = ?, cover = ?, cover_caption = ?, updated_at = ? WHERE slug = ?`
      ).bind(
        newSlug, input.title, input.cat, input.date, input.read, input.featured,
        JSON.stringify(input.tags), input.excerpt, input.body, input.status, input.cover, input.cover_caption, now, slug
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
    const body = await readJson(request, 32768);
    const validators = {
      name: (v) => cleanText(v, 100),
      brand: (v) => cleanText(v, 80),
      tagline: (v) => cleanText(v, 160),
      description: (v) => cleanText(v, 600),
      email: (v) => {
        const e = cleanText(v, 120);
        return /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(e) ? e : null;
      },
      heroTitle: (v) => cleanText(v, 160),
      heroLead: (v) => cleanText(v, 600),
      primaryColor: (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || "").trim()) ? String(v).trim() : null),
      logoUrl: (v) => {
        const s = String(v || "").trim();
        if (!s) return "";
        return safeUrl(s, { schemes: ["http", "https"], max: 600 }) || null;
      },
      commentsEnabled: (v) => (v ? "1" : "0"),
    };
    for (const key of Object.keys(validators)) {
      if (body[key] === undefined) continue;
      const cleaned = validators[key](body[key]);
      if (cleaned === null || cleaned === undefined) throw new HttpError(400, `قيمة غير صالحة للحقل: ${key}`);
      await upsertSetting(env, key, cleaned);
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
    const body = await readJson(request, 32768);
    const cleanLinks = (arr) => (Array.isArray(arr) ? arr : []).slice(0, 30).map((l) => {
      const label = cleanText(l && l.label, 60);
      const href = safeUrl(String((l && l.href) || "").trim(), { schemes: ["http", "https", "mailto", "tel"], max: 300 });
      return { label, href };
    }).filter((l) => l.label && l.href);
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
    const body = await readJson(request, 8192);
    if (!body.current || !(await checkPassword(String(body.current).slice(0, 300), env))) {
      throw new HttpError(400, "كلمة المرور الحالية غير صحيحة");
    }
    const next = String(body.next || "");
    if (next.length < 10 || next.length > 200) {
      throw new HttpError(400, "كلمة المرور الجديدة يجب أن تكون بين 10 و200 حرف");
    }
    if (!/[A-Za-z\u0600-\u06FF]/.test(next) || !/[0-9]/.test(next)) {
      throw new HttpError(400, "كلمة المرور يجب أن تحتوي حروفًا وأرقامًا");
    }
    if (next === String(body.current)) throw new HttpError(400, "يجب أن تختلف عن كلمة المرور الحالية");
    await savePassword(next, env);
    await rotateSessionEpoch(env);
    const token = await signSession(env);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(token) });
  }

  // ---- categories CRUD
  if (path === "/api/admin/categories" && method === "GET") {
    return json({ categories: await getCategories(env) });
  }

  if (path === "/api/admin/categories" && method === "POST") {
    const body = await readJson(request, 8192);
    const slug = String(body.slug || "").trim().toLowerCase();
    const name = cleanText(body.name, 60);
    let color = String(body.color || "#1b3a8c").trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) color = "#1b3a8c";
    if (!validSlug(slug)) throw new HttpError(400, "الرابط (slug) غير صالح");
    if (!name) throw new HttpError(400, "اسم القسم مطلوب");
    const exists = await env.DB.prepare("SELECT slug FROM categories WHERE slug = ?").bind(slug).first();
    if (exists) throw new HttpError(409, "يوجد قسم بهذا الرابط");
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
    if (!existing) throw new HttpError(404, "القسم غير موجود");
    if (method === "DELETE") {
      const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM posts WHERE cat = ?").bind(slug).first();
      if ((used.c || 0) > 0) {
        throw new HttpError(409, `لا يمكن حذف القسم لوجود ${used.c} مقالًا مرتبطًا به. انقل المقالات أولًا.`);
      }
      await env.DB.prepare("DELETE FROM categories WHERE slug = ?").bind(slug).run();
      return json({ ok: true });
    }
    const body = await readJson(request, 8192);
    const name = cleanText(body.name ?? existing.name, 60);
    let color = String(body.color || existing.color).trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) color = existing.color;
    if (!name) throw new HttpError(400, "اسم القسم مطلوب");
    await env.DB.prepare("UPDATE categories SET name = ?, color = ? WHERE slug = ?").bind(name, color, slug).run();
    return json({ category: { slug, name, color } });
  }

  // ---- pages CRUD
  if (path === "/api/admin/pages" && method === "GET") {
    return json({ pages: await getPages(env, true) });
  }

  if (path === "/api/admin/pages" && method === "POST") {
    const input = cleanPage(await readJson(request, 300000), null);
    if (!validSlug(input.slug)) throw new HttpError(400, "الرابط (slug) غير صالح");
    if (!input.title) throw new HttpError(400, "عنوان الصفحة مطلوب");
    const exists = await env.DB.prepare("SELECT slug FROM pages WHERE slug = ?").bind(input.slug).first();
    if (exists) throw new HttpError(409, "يوجد صفحة بهذا الرابط");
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
    if (!row) throw new HttpError(404, "الصفحة غير موجودة");
    if (method === "GET") return json({ page: rowToPage(row) });
    if (method === "PUT") {
      const input = cleanPage(await readJson(request, 300000), rowToPage(row));
      if (!input.title) throw new HttpError(400, "عنوان الصفحة مطلوب");
      const newSlug = String(input.slug || slug).toLowerCase();
      if (!validSlug(newSlug)) throw new HttpError(400, "الرابط (slug) غير صالح");
      if (newSlug !== slug) {
        const clash = await env.DB.prepare("SELECT slug FROM pages WHERE slug = ?").bind(newSlug).first();
        if (clash) throw new HttpError(409, "يوجد صفحة أخرى بهذا الرابط");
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
    const { results } = await env.DB.prepare(
      "SELECT id, name, mime, size, created_at FROM media ORDER BY created_at DESC"
    ).all();
    return json({ media: results || [] });
  }

  if (path === "/api/admin/media" && method === "POST") {
    const body = await readJson(request, 2200000);
    const name = cleanText(body.name || "image", 120) || "image";
    const mime = String(body.mime || "").trim().toLowerCase();
    const data = String(body.data || "");
    if (!data) throw new HttpError(400, "الملف فارغ");
    const info = IMAGE_TYPES[mime];
    if (!info) throw new HttpError(400, "نوع الملف غير مدعوم (صور فقط: PNG/JPG/GIF/WEBP/AVIF)");
    if (data.length > 1700000) throw new HttpError(413, "حجم الصورة يتجاوز 1.2 ميجابايت");
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(data)) throw new HttpError(400, "بيانات الملف غير صالحة");
    let bytes;
    try { bytes = b64ToBytes(data.replace(/\s+/g, "")); } catch { throw new HttpError(400, "بيانات الملف غير صالحة"); }
    if (bytes.length > 1200000) throw new HttpError(413, "حجم الصورة يتجاوز 1.2 ميجابايت");
    if (!matchesImageMagic(bytes, mime)) throw new HttpError(400, "محتوى الصورة لا يطابق نوعها");
    const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.DB.prepare(
      "INSERT INTO media (id, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(id, `${name}`.replace(/\.[A-Za-z0-9]{1,5}$/, "") + "." + info.ext, mime, bytes.length, bytesToB64(bytes), new Date().toISOString()).run();
    return json({ media: { id, name: `${name}`, mime, size: bytes.length, url: `/api/media/${id}` } }, 201);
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
      const body = await readJson(request, 4096);
      const status = String(body.status || "").trim();
      if (!["pending", "approved", "spam"].includes(status)) throw new HttpError(400, "حالة غير صالحة");
      await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
      return json({ ok: true });
    }
  }

  throw new HttpError(404, "Not found");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      url.protocol = "https:";
      const headers = new Headers(SECURITY_HEADERS);
      headers.set("location", url.toString());
      headers.set("cache-control", "public, max-age=3600");
      return new Response(null, { status: 301, headers });
    }
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path.startsWith("/api/")) {
      try {
        const res = await handleApi(request, env);
        return withSecurityHeaders(res, { noStore: !path.startsWith("/api/media/") && path !== "/api/trending" });
      } catch (e) {
        if (e instanceof HttpError) {
          return withSecurityHeaders(err(e.message, e.status, e.headers), { noStore: true });
        }
        console.error("API error:", e && e.stack ? e.stack : e);
        return withSecurityHeaders(err("خطأ في الخادم، حاول لاحقًا", 500), { noStore: true });
      }
    }
    // Static assets: serve through the ASSETS binding so security headers are applied.
    const assetRes = await env.ASSETS.fetch(request);
    const isAdminPath = path === "/admin" || path === "/admin.html";
    const res = withSecurityHeaders(assetRes, { noStore: isAdminPath });
    return res;
  },
};
