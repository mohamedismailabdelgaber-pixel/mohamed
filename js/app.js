(() => {
  "use strict";

  function paintDeferredStyles(root) {
    if (!root || root.nodeType !== 1) return;
    const nodes = [];
    if (root.matches && root.matches("[data-style]")) nodes.push(root);
    if (root.querySelectorAll) nodes.push(...root.querySelectorAll("[data-style]"));
    for (const el of nodes) {
      const css = el.getAttribute("data-style");
      el.removeAttribute("data-style");
      if (!css) continue;
      for (const part of css.split(";")) {
        const i = part.indexOf(":");
        if (i < 1) continue;
        const prop = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        if (!/^[a-z-]+$/i.test(prop) || !value) continue;
        el.style.setProperty(prop, value);
      }
    }
  }
  const deferredStyleObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const n of m.addedNodes) if (n.nodeType === 1) paintDeferredStyles(n);
    }
  });
  deferredStyleObserver.observe(document.documentElement, { childList: true, subtree: true });

  const app = document.getElementById("app");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  let CAT = {};
  let POST_MAP = {};
  let PAGES = [];
  function rebuildIndex() {
    CAT = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c]));
    POST_MAP = Object.fromEntries(POSTS.map((p) => [p.slug, p]));
  }

  const catOf = (post) => CAT[post.cat] || { name: "عام", color: "#1b3a8c" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  const SOCIAL_LINKS = [
    {
      id: "website",
      label: "الموقع الرسمي",
      handle: "m.mhs1.workers.dev",
      href: "https://m.mhs1.workers.dev/",
      icon: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
    },
    {
      id: "youtube",
      label: "قناة اليوتيوب",
      handle: "@mohamedismailtech",
      href: "https://youtube.com/@mohamedismailtech?si=UWfjHGDuxyFHufcz",
      icon: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9.5 5 2.5-5 2.5Z" fill="currentColor"/></svg>`,
    },
    {
      id: "telegram",
      label: "قروب التلجرام",
      handle: "t.me/Mo9securit",
      href: "https://t.me/Mo9securit",
      icon: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4 2.8 11.2c-.7.3-.7 1.3.1 1.6l4.3 1.5 1.6 5c.2.6 1 .7 1.4.2l2.3-2.8 4.6 3.4c.5.4 1.3.1 1.4-.6L22 5.1c.2-.8-.5-1.4-1-1.1Z"/><path d="m7.2 14.3 11-7.5-7.9 8.3-.3 3.1"/></svg>`,
    },
    {
      id: "facebook",
      label: "حساب الفيسبوك",
      handle: "حساب محمد إسماعيل",
      href: "https://www.facebook.com/share/1CbFwo6kbo/",
      icon: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 8.5V7a2 2 0 0 1 2-2h1.5V2.5H15A4.5 4.5 0 0 0 10.5 7v1.5H8V12h2.5v9.5H14V12h2.5l.5-3.5Z"/></svg>`,
    },
  ];

  function socialCard(item) {
    return `<a class="social-card social-${item.id}" href="${item.href}" target="_blank" rel="noopener noreferrer">
      <span class="social-icon">${item.icon}</span>
      <span class="social-text"><strong>${item.label}</strong><small>${item.handle}</small></span>
      <span class="social-arrow" aria-hidden="true">↗</span>
    </a>`;
  }

  const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  function fmtDate(iso) {
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function sortedPosts() {
    return [...POSTS].sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  function postsByCat(slug) {
    return sortedPosts().filter((p) => p.cat === slug);
  }

  function catCount(slug) {
    return POSTS.filter((p) => p.cat === slug).length;
  }

  function gradientFor(catSlug) {
    const c = CAT[catSlug] || { color: "#1b3a8c" };
    const c2 = shade(c.color, 28);
    return `linear-gradient(135deg, ${c.color}, ${c2})`;
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, (n >> 16) + amt);
    const g = Math.min(255, ((n >> 8) & 0xff) + amt);
    const b = Math.min(255, (n & 0xff) + amt);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  function postCard(p) {
    const c = catOf(p);
    const thumbStyle = p.cover
      ? `background:linear-gradient(rgba(8,18,42,.35),rgba(8,18,42,.35)), url('${esc(p.cover)}') center/cover no-repeat`
      : `background:${gradientFor(p.cat)}`;
    return `
      <article class="post-card reveal">
        <div class="post-thumb" data-style="${thumbStyle}">
          <span>${esc(c.name)}</span>
        </div>
        <div class="post-card-body">
          <div class="post-meta">
            <span class="post-cat" data-style="background:${c.color}">${esc(c.name)}</span>
            <span>${fmtDate(p.date)}</span>
            <span>· ${p.read} دقائق قراءة</span>
          </div>
          <h3><a href="#/post/${p.slug}">${esc(p.title)}</a></h3>
          <p>${esc(p.excerpt)}</p>
          <a class="read-more" href="#/post/${p.slug}">اقرأ المزيد <span aria-hidden="true">←</span></a>
        </div>
      </article>`;
  }

  function pageHead(title, desc, crumb) {
    return `
      <section class="page-head">
        <div class="wrap">
          <div class="breadcrumb">
            <a href="#/">الرئيسية</a>
            <span class="sep">/</span>
            <span>${esc(crumb || title)}</span>
          </div>
          <h1>${esc(title)}</h1>
          <p>${esc(desc || "")}</p>
        </div>
      </section>`;
  }

  function sidebar(topPosts, excludeSlug) {
    const top = topPosts.filter((p) => p.slug !== excludeSlug).slice(0, 5);
    return `
      <aside class="sidebar">
        <div class="widget">
          <h3>الأكثر قراءة</h3>
          <ol class="widget-list">
            ${top.map((p, i) => `
              <li>
                <a href="#/post/${p.slug}">
                  <span class="widget-num">${String(i + 1).padStart(2, "0")}</span>
                  <span>${esc(p.title)}</span>
                </a>
              </li>`).join("")}
          </ol>
        </div>
        <div class="widget">
          <h3>الأقسام</h3>
          <div class="cat-list">
            ${CATEGORIES.map((c) => `
              <a class="cat-item" href="#/category/${c.slug}">
                <span class="cat-name"><i data-style="background:${c.color}"></i>${esc(c.name)}</span>
                <span class="cat-count">${catCount(c.slug)}</span>
              </a>`).join("")}
          </div>
        </div>
        <div class="widget newsletter">
          <h3>النشرة البريدية</h3>
          <p>أحدث المقالات والشروحات تصلك مرة كل أسبوع.</p>
          <form class="newsletter-form" id="newsletterForm">
            <input type="email" required placeholder="بريدك الإلكتروني" aria-label="بريدك الإلكتروني" />
            <button type="submit">اشترك الآن</button>
          </form>
        </div>
      </aside>`;
  }

  const topByRead = () => [...POSTS].sort((a, b) => b.read - a.read);

  /* ---------------- Views ---------------- */

  function viewHome() {
    document.title = "محمد للشروحات — منصة عربية شاملة";
    const sorted = sortedPosts();
    const featured = sorted.find((p) => p.featured) || sorted[0];
    const rest = sorted.filter((p) => p.slug !== featured.slug);
    const fc = catOf(featured);

    return `
      <section class="hero">
        <div class="wrap hero-inner">
          <div>
            <span class="hero-badge">${esc(SITE.brand)} — منصة عربية شاملة</span>
            <h1>${esc(SITE.heroTitle || SITE.name)}</h1>
            <p class="lead">${esc(SITE.heroLead || SITE.description || "")}</p>
            <form class="hero-search" id="heroSearch">
              <input type="search" placeholder="ابحث عن شرح أو موضوع..." aria-label="بحث" />
              <button type="submit">بحث</button>
            </form>
            <div class="hero-stats">
              <div><strong>${POSTS.length}+</strong><span>مقال وشـرح</span></div>
              <div><strong>${CATEGORIES.length}</strong><span>قسمًا متنوعًا</span></div>
              <div><strong>100%</strong><span>محتوى عربي مجاني</span></div>
            </div>
          </div>
          <div class="hero-visual">
            <div class="hero-logo-card"><img src="${esc(SITE.logoUrl || "img/logo.jpg")}" alt="شعار محمد إسماعيل" /></div>
            <div class="floating-chip c1"><i></i> شروحات مبسّطة</div>
            <div class="floating-chip c2"><i></i> محتوى موثوق</div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="wrap">
          <div class="section-head">
            <div>
              <h2>تصفّح الأقسام</h2>
              <p>اختر القسم الذي يهمك وابدأ القراءة</p>
            </div>
            <a class="section-more" href="#/categories">كل الأقسام ←</a>
          </div>
          <div class="chip-row">
            ${CATEGORIES.map((c) => `<a class="chip" href="#/category/${c.slug}"><i data-style="background:${c.color}"></i>${esc(c.name)}</a>`).join("")}
          </div>
        </div>
      </section>

      ${trendingSectionHome()}

      <section class="section" data-style="padding-top:0">
        <div class="wrap">
          <div class="section-head">
            <div>
              <h2>المقال المميز</h2>
              <p>اختيار المحرر لهذا الأسبوع</p>
            </div>
          </div>
          <article class="featured-card">
            <div class="featured-body">
              <span class="featured-badge">${esc(fc.name)} · مميز</span>
              <h2><a href="#/post/${featured.slug}">${esc(featured.title)}</a></h2>
              <p>${esc(featured.excerpt)}</p>
              <div class="post-meta" data-style="margin-bottom:16px">
                <span>${fmtDate(featured.date)}</span>
                <span>· ${featured.read} دقائق قراءة</span>
              </div>
              <a class="read-more" href="#/post/${featured.slug}">اقرأ المقال كاملًا <span aria-hidden="true">←</span></a>
            </div>
            <div class="featured-art" data-style="background:${gradientFor(featured.cat)}">
              <div class="art-inner">
                <img class="art-logo" src="${esc(SITE.logoUrl || "img/logo.jpg")}" alt="شعار محمد إسماعيل" />
                <span class="art-label">${esc(SITE.name)}</span>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="section" data-style="padding-top:0">
        <div class="wrap content-layout">
          <div>
            <div class="section-head">
              <div>
                <h2>أحدث المقالات</h2>
                <p>جديد الشروحات والموضوعات</p>
              </div>
              <a class="section-more" href="#/categories">المزيد ←</a>
            </div>
            <div class="posts-grid">
              ${rest.map(postCard).join("")}
            </div>
          </div>
          ${sidebar(topByRead(), "")}
        </div>
      </section>`;
  }

  /* ---------------- Trending topics (world + Sudan) ---------------- */

  const TREND_CACHE_MS = 45 * 1000;
  const TREND_STORE_KEY = "mohamed_trending_cache_v1";
  let trendCache = { at: 0, data: null };
  let trendLoading = false;
  let trendingTimer = null;
  let RTF = null;
  try {
    if (typeof Intl !== "undefined" && Intl.RelativeTimeFormat) {
      RTF = new Intl.RelativeTimeFormat("ar", { numeric: "auto" });
    }
  } catch (e) { /* ignore */ }

  function readTrendStore() {
    try {
      const raw = localStorage.getItem(TREND_STORE_KEY);
      if (!raw) return null;
      const item = JSON.parse(raw);
      if (!item || !item.data || !Array.isArray(item.data.world) || !Array.isArray(item.data.sudan)) return null;
      return item;
    } catch (e) { return null; }
  }

  function writeTrendStore(data) {
    try { localStorage.setItem(TREND_STORE_KEY, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* ignore */ }
  }

  function hydrateTrendCache() {
    if (trendCache.data) return;
    const item = readTrendStore();
    if (!item) return;
    const at = Number(item.at) || Date.parse(item.data.updatedAt || 0) || 0;
    trendCache = { at, data: item.data };
  }

  function marqueeSpeed() {
    return window.matchMedia && window.matchMedia("(max-width: 640px)").matches ? 32 : 40;
  }

  function sizeMarqueeTrack(track, groupSelector) {
    if (!track) return;
    const group = track.querySelector(groupSelector);
    if (!group) return;
    const width = group.getBoundingClientRect().width;
    if (!width) return;
    const seconds = Math.min(240, Math.max(60, width / marqueeSpeed()));
    track.style.setProperty("--marquee-duration", seconds.toFixed(1) + "s");
  }

  function syncMarqueeSpeeds() {
    $$(".news-bar-track").forEach((track) => sizeMarqueeTrack(track, ".news-bar-group"));
    $$(".news-ticker-track").forEach((track) => sizeMarqueeTrack(track, ".ticker-group"));
  }

  function trendIcon(kind) {
    const paths = {
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 2.7 4.2 5.7 4.2 9s-1.4 6.3-4.2 9c-2.8-2.7-4.2-5.7-4.2-9S9.2 5.7 12 3Z"/>',
      pin: '<path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>'
    };
    return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || paths.globe}</svg>`;
  }

  function trendRefreshButton() {
    return `<button type="button" class="trending-refresh" data-trending-refresh><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg> تحديث</button>`;
  }

  function trendPanel(scope, title, subtitle, kind) {
    return `
      <article class="trending-panel" data-trending-panel="${scope}">
        <div class="trending-panel-head">
          <div class="trending-panel-title">
            <span class="trending-icon">${trendIcon(kind)}</span>
            <div>
              <strong>${esc(title)}</strong>
              <small>${esc(subtitle)}</small>
            </div>
          </div>
        </div>
        <div class="trending-body" data-trending-body>
          <div class="trending-empty">جارٍ جلب آخر الأخبار...</div>
        </div>
      </article>`;
  }

  function trendingSectionHome() {
    return `
      <section class="section news-strip-section" data-style="padding-top:0">
        <div class="wrap" data-trending-root>
          <div class="news-bar" role="region" aria-label="شريط آخر الأخبار">
            <span class="news-bar-label"><i aria-hidden="true"></i> آخر الأخبار</span>
            <div class="news-bar-viewport">
              <div class="news-bar-track" data-trending-bar><span class="news-bar-empty">جارٍ جلب آخر الأخبار...</span></div>
            </div>
            <a class="news-bar-more" href="#/trending">الكل ←</a>
            ${trendRefreshButton()}
          </div>
          <div class="news-bar-meta">
            <span class="trending-updated" data-trending-updated>جارٍ التحديث...</span>
          </div>
        </div>
      </section>`;
  }

  function viewTrending() {
    document.title = `آخر الأخبار — ${SITE.name}`;
    return `
      ${pageHead("آخر الأخبار", "أحدث الأخبار العالمية والمحلية في السودان من مصادر موثوقة، تُعرض مختصرة مع ذكر المصدر وتُحدَّث تلقائيًا.", "الأخبار")}
      <section class="section" data-style="padding-top:0">
        <div class="wrap">
          <div class="trending-grid" data-trending-root>
            ${trendPanel("world", "عالميًا", "أحدث الأخبار الدولية من مصادر موثوقة", "globe")}
            ${trendPanel("sudan", "في السودان", "آخر أخبار السودان من مصادر محلية ودولية", "pin")}
          </div>
          <div class="trending-foot">
            <span class="trending-updated" data-trending-updated>جارٍ التحديث...</span>
            ${trendRefreshButton()}
          </div>
          <p class="trending-note">المصادر: الجزيرة نت، BBC عربي، DW عربية، فرانس 24، راديو دبنقا، دارفور24، كوش نيوز. تُعرض الأخبار مختصرة داخل الموقع مع ذكر المصدر دون روابط خارجية مباشرة، وتُحدَّث تلقائيًا كل بضع دقائق.</p>
        </div>
      </section>`;
  }

  function timeAgo(iso) {
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return "";
    const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (mins < 1) return "الآن";
    if (mins < 60) return RTF ? RTF.format(-mins, "minute") : `قبل ${mins} دقيقة`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return RTF ? RTF.format(-hours, "hour") : `قبل ${hours} ساعة`;
    const days = Math.floor(hours / 24);
    if (days <= 7) return RTF ? RTF.format(-days, "day") : `قبل ${days} يوم`;
    const d = new Date(ts);
    return isNaN(d) ? "" : d.toLocaleDateString("ar-EG", { day: "numeric", month: "long" });
  }

  function fmtDateTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    try {
      return d.toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    } catch {
      return d.toLocaleString();
    }
  }

  function trendItem(it) {
    const rank = Number(it.rank) || 0;
    const summary = it.summary ? `<p class="trending-summary">${esc(it.summary)}</p>` : "";
    return `
      <li class="trending-item${rank > 0 && rank <= 3 ? " is-top" : ""}">
        <span class="trending-rank" aria-hidden="true">${rank || "•"}</span>
        <div class="trending-copy">
          <h3 class="trending-headline">${esc(it.title || "")}</h3>
          ${summary}
          <div class="trending-meta">
            <span class="trending-source">${esc(it.source || "مصدر إخباري")}</span>
            ${it.publishedAt ? `<span>·</span><span>${esc(timeAgo(it.publishedAt))}</span>` : ""}
          </div>
        </div>
      </li>`;
  }

  function renderTicker(data) {
    const ticker = $("#newsTicker");
    const track = $("#newsTickerTrack");
    if (!ticker || !track) return;
    let closed = false;
    try { closed = sessionStorage.getItem("newsTickerClosed") === "1"; } catch (e) { /* ignore */ }
    if (closed) {
      ticker.hidden = true;
      document.body.classList.remove("ticker-visible");
      return;
    }
    const seen = new Set();
    const items = [...(data.world || []), ...(data.sudan || [])]
      .filter((it) => it && it.title)
      .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")))
      .filter((it) => {
        const key = it.title.replace(/\s+/g, " ").toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
    if (!items.length) {
      ticker.hidden = true;
      document.body.classList.remove("ticker-visible");
      return;
    }
    const html = items.map((it) => `<span class="ticker-item"><span class="ticker-title">${esc(it.title)}</span><span class="ticker-source">${esc(it.source || "")}</span></span>`).join("");
    track.innerHTML = `<div class="ticker-group">${html}</div><div class="ticker-group" aria-hidden="true">${html}</div>`;
    ticker.hidden = false;
    document.body.classList.add("ticker-visible");
    sizeMarqueeTrack(track, ".ticker-group");
    requestAnimationFrame(() => sizeMarqueeTrack(track, ".ticker-group"));
  }

  function renderNewsBar(data) {
    const bar = $("[data-trending-bar]");
    if (!bar) return;
    const seen = new Set();
    const items = [...(data.world || []), ...(data.sudan || [])]
      .filter((it) => it && it.title)
      .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")))
      .filter((it) => {
        const key = it.title.replace(/\s+/g, " ").toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
    if (!items.length) {
      bar.innerHTML = `<span class="news-bar-empty">لا توجد أخبار متاحة حاليًا.</span>`;
      return;
    }
    const html = items.map((it) => `<span class="news-bar-item"><span class="news-bar-title">${esc(it.title)}</span><span class="news-bar-source">${esc(it.source || "")}</span></span>`).join("");
    bar.innerHTML = `<div class="news-bar-group">${html}</div><div class="news-bar-group" aria-hidden="true">${html}</div>`;
    sizeMarqueeTrack(bar, ".news-bar-group");
    requestAnimationFrame(() => sizeMarqueeTrack(bar, ".news-bar-group"));
  }

  function updateTrendStamp(data) {
    const updated = data.updatedAt ? fmtDateTime(data.updatedAt) : "—";
    $$("[data-trending-updated]").forEach((el) => { el.textContent = "تحديث تلقائي · آخر تحديث: " + updated; });
  }

  function trendFingerprint(data) {
    return ["world", "sudan"].map((scope) => (data[scope] || []).map((it) => `${it.source || ""}|${it.title || ""}`).join("\n")).join("\n\n");
  }

  function renderTrending(data) {
    $$("[data-trending-root]").forEach((root) => {
      const compact = root.dataset.trendingCompact === "1";
      ["world", "sudan"].forEach((scope) => {
        const body = root.querySelector(`[data-trending-panel="${scope}"] [data-trending-body]`);
        if (!body) return;
        const items = Array.isArray(data[scope]) ? data[scope] : [];
        body.innerHTML = items.length
          ? `<ol class="trending-list">${items.slice(0, compact ? 4 : 12).map(trendItem).join("")}</ol>`
          : `<div class="trending-empty">لا توجد مواضيع متاحة حاليًا في هذا القسم.</div>`;
      });
    });
    updateTrendStamp(data);
    renderNewsBar(data);
    renderTicker(data);
  }

  function renderTrendingError() {
    $$("[data-trending-body]").forEach((body) => {
      body.innerHTML = `<div class="trending-empty">تعذّر جلب الأخبار الآن.<br />تحقق من اتصالك ثم اضغط «تحديث».</div>`;
    });
    const bar = $("[data-trending-bar]");
    if (bar) bar.innerHTML = `<span class="news-bar-empty">تعذّر جلب الأخبار الآن.</span>`;
    $$("[data-trending-updated]").forEach((el) => { el.textContent = "تعذّر التحديث"; });
  }

  async function loadTrending(force = false, silent = false) {
    if (!$("[data-trending-root]") && !$("#newsTicker")) return;
    if (trendLoading) return;
    hydrateTrendCache();
    const now = Date.now();
    if (!force && trendCache.data && now - trendCache.at < TREND_CACHE_MS) {
      renderTrending(trendCache.data);
      return;
    }
    const hadCache = !!trendCache.data;
    if (hadCache && !silent) {
      renderTrending(trendCache.data);
      silent = true;
    }
    trendLoading = true;
    if (!silent) {
      $$("[data-trending-body]").forEach((body) => {
        body.innerHTML = `<div class="trending-empty">جارٍ جلب آخر الأخبار...</div>`;
      });
      const bar = $("[data-trending-bar]");
      if (bar) bar.innerHTML = `<span class="news-bar-empty">جارٍ جلب آخر الأخبار...</span>`;
    }
    try {
      const res = await fetch("/api/trending" + (force ? "?fresh=1" : ""), {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error("trending request failed");
      const data = await res.json();
      if (!data || !Array.isArray(data.world) || !Array.isArray(data.sudan)) throw new Error("bad trending payload");
      const changed = !trendCache.data || trendFingerprint(trendCache.data) !== trendFingerprint(data);
      trendCache = { at: Date.now(), data };
      writeTrendStore(data);
      if (changed) renderTrending(data);
      else updateTrendStamp(data);
    } catch (e) {
      if (trendCache.data) renderTrending(trendCache.data);
      else renderTrendingError();
    } finally {
      trendLoading = false;
    }
  }

  function startTrendingTimer(enabled) {
    if (trendingTimer) { clearInterval(trendingTimer); trendingTimer = null; }
    if (!enabled) return;
    trendingTimer = setInterval(() => {
      if (document.hidden) return;
      loadTrending(false, true);
    }, 60 * 1000);
  }

  function initTrending() {
    let closed = false;
    try { closed = sessionStorage.getItem("newsTickerClosed") === "1"; } catch (e) { /* ignore */ }
    const active = !!$("[data-trending-root]") || !!($("#newsTicker") && !closed);
    if (active) loadTrending(false, false);
    startTrendingTimer(active);
  }

  function viewCategory(slug) {
    const c = CAT[slug];
    if (!c) return viewNotFound();
    const list = postsByCat(slug);
    document.title = `${c.name} — ${SITE.name}`;
    return `
      ${pageHead(c.name, `كل المقالات في قسم ${c.name}`, c.name)}
      <section class="section" data-style="padding-top:0">
        <div class="wrap content-layout">
          <div>
            ${list.length
              ? `<div class="posts-grid">${list.map(postCard).join("")}</div>`
              : `<div class="empty-state"><h3>لا توجد مقالات بعد</h3><p>سيتم إضافة محتوى هذا القسم قريبًا.</p></div>`}
          </div>
          ${sidebar(topByRead(), "")}
        </div>
      </section>`;
  }

  function viewPost(slug) {
    const p = POST_MAP[slug];
    if (!p) return viewNotFound();
    const c = catOf(p);
    document.title = `${p.title} — ${SITE.name}`;
    const related = sortedPosts().filter((x) => x.cat === p.cat && x.slug !== p.slug).slice(0, 2);
    const fallback = sortedPosts().filter((x) => x.slug !== p.slug && !related.includes(x)).slice(0, 2 - related.length);
    const rel = [...related, ...fallback];
    const idx = sortedPosts().findIndex((x) => x.slug === p.slug);
    const sorted = sortedPosts();
    const prev = sorted[idx + 1];
    const next = sorted[idx - 1];
    const shareUrl = encodeURIComponent(location.href);
    const shareText = encodeURIComponent(p.title);

    return `
      <section class="section article-section">
        <div class="wrap post-layout">
          <div class="article-main">
            <article class="post-article article-paper">
              <a class="article-kicker" href="#/category/${c.slug}" data-style="color:${c.color}">${esc(c.name)}</a>
              <h1 class="article-title">${esc(p.title)}</h1>
              <p class="article-lead">${esc(p.excerpt)}</p>
              <figure class="article-figure">
                ${p.cover
                  ? `<img src="${esc(p.cover)}" alt="${esc(p.title)}" class="post-cover" />`
                  : `<div class="article-figure-fallback" data-style="background:${gradientFor(p.cat)}"><img src="${esc(SITE.logoUrl || "img/logo.jpg")}" alt="شعار محمد إسماعيل" /></div>`}
                <figcaption class="article-caption">${esc(p.cover_caption || `صورة توضيحية — ${c.name}`)}</figcaption>
              </figure>
              <div class="article-byline">
                <span>بقلم <strong>${esc(SITE.brand || SITE.name)}</strong></span>
                <span class="dot">•</span>
                <time datetime="${esc(p.date)}">${fmtDate(p.date)}</time>
                <span class="dot">•</span>
                <span>${p.read} دقائق قراءة</span>
              </div>
              <div class="post-content">${p.body}</div>

              <div class="post-tags">
                ${(p.tags || []).map((t) => `<a href="#/search/${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}
              </div>

              <div class="share-row">
                <strong>شارك المقال:</strong>
                <a class="share-btn" target="_blank" rel="noopener" href="https://wa.me/?text=${shareText}%20${shareUrl}">واتساب</a>
                <a class="share-btn" target="_blank" rel="noopener" href="https://t.me/share/url?url=${shareUrl}&text=${shareText}">تلغرام</a>
                <a class="share-btn" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${shareUrl}&text=${shareText}">إكس</a>
                <button class="share-btn" id="copyLinkBtn" data-url="${location.href}">نسخ الرابط</button>
              </div>

              ${SITE.commentsEnabled !== "0" ? `
              <section class="comments" id="commentsBlock" data-slug="${esc(p.slug)}">
                <h2 class="comments-title">التعليقات</h2>
                <div id="commentsList" class="comments-list"><p class="comments-muted">جارٍ تحميل التعليقات...</p></div>
                <form class="comment-form" id="commentForm" autocomplete="off">
                  <h3>اترك تعليقًا</h3>
                  <div class="comment-hp" aria-hidden="true">
                    <label for="commentWebsite">موقعك الإلكتروني</label>
                    <input type="text" id="commentWebsite" name="website" tabindex="-1" autocomplete="off" />
                  </div>
                  <div class="comment-fields">
                    <input type="text" name="name" placeholder="الاسم *" required minlength="2" maxlength="60" />
                    <input type="email" name="email" placeholder="البريد الإلكتروني (اختياري)" maxlength="120" />
                  </div>
                  <textarea name="body" rows="4" placeholder="اكتب تعليقك هنا..." required minlength="2" maxlength="3000"></textarea>
                  <button type="submit" class="comment-submit">إرسال التعليق</button>
                  <p class="comments-muted" data-style="margin-top:6px">سيظهر التعليق بعد موافقة الإدارة.</p>
                </form>
              </section>` : ""}

              <div class="post-nav">
                ${prev ? `<a class="prev" href="#/post/${prev.slug}"><small>المقال السابق</small><strong>${esc(prev.title)}</strong></a>` : `<span></span>`}
                ${next ? `<a class="next" href="#/post/${next.slug}"><small>المقال التالي</small><strong>${esc(next.title)}</strong></a>` : `<span></span>`}
              </div>
            </article>

            ${rel.length ? `
            <div data-style="margin-top:34px">
              <div class="section-head">
                <div>
                  <h2>مقالات ذات صلة</h2>
                  <p>اقرأ أيضًا من نفس القسم</p>
                </div>
              </div>
              <div class="posts-grid">${rel.map(postCard).join("")}</div>
            </div>` : ""}
          </div>
          ${sidebar(topByRead(), p.slug)}
        </div>
      </section>`;
  }

  function viewLab() {
    document.title = `مختبر تطوير المواقع — ${SITE.name}`;
    return `
      ${pageHead("مختبر تطوير المواقع", "مكوّنات ومكتبات مفتوحة المصدر من GitHub، جرّبناها داخل الموقع وتعمل مباشرة هنا.", "المختبر")}
      <section class="section lab-section">
        <div class="wrap">
          <div class="section-head">
            <div>
              <h2>مكوّنات حيّة</h2>
              <p>تفاعل مع العناصر التالية؛ كلها تعمل فعليًا داخل الصفحة</p>
            </div>
          </div>

          <div class="lab-grid">
            <article class="lab-card">
              <div class="lab-card-head"><span class="lab-badge">GitHub · MIT</span><span class="lab-status">مجرّب</span></div>
              <h3>Vanilla-Tilt.js</h3>
              <p>بطاقة حقيقية من HTML تميل ثلاثي الأبعاد مع حركة المؤشر، وتعمل باللمس أيضًا.</p>
              <div class="tilt-demo" data-tilt data-tilt-max="16" data-tilt-speed="400" data-tilt-glare data-tilt-max-glare="0.28">
                <span class="tilt-orb"></span>
                <strong>مرّر المؤشر هنا</strong>
                <small>بطاقة ثلاثية الأبعاد — ليست صورة</small>
              </div>
              <a class="lab-link" href="https://github.com/micku7zu/vanilla-tilt.js" target="_blank" rel="noopener">micku7zu/vanilla-tilt.js ←</a>
            </article>

            <article class="lab-card">
              <div class="lab-card-head"><span class="lab-badge">GitHub · MIT</span><span class="lab-status">مجرّب</span></div>
              <h3>Prism.js</h3>
              <p>تظليل أكواد خفيف يعمل محليًا داخل الموقع، مع زر نسخ يظهر تلقائيًا على كل كتلة كود.</p>
              <pre class="lab-code"><code class="language-js">const site = "محمد للشروحات";
const labs = ["Prism", "Vanilla-Tilt"];
console.log("مرحبًا من " + site);</code></pre>
              <a class="lab-link" href="https://github.com/PrismJS/prism" target="_blank" rel="noopener">PrismJS/prism ←</a>
            </article>

            <article class="lab-card">
              <div class="lab-card-head"><span class="lab-badge">Web API</span><span class="lab-status">مجرّب</span></div>
              <h3>زر النسخ والإشعارات</h3>
              <p>نسخ إلى الحافظة عبر Clipboard API مع بديل تلقائي، وإشعار توضيحي عند النجاح.</p>
              <pre class="lab-code"><code class="language-css">.post-card {
  border-radius: 20px;
  transition: transform .25s ease;
}</code></pre>
              <button class="lab-btn" id="labToastBtn" type="button">جرّب الإشعار التوضيحي</button>
            </article>

            <article class="lab-card">
              <div class="lab-card-head"><span class="lab-badge">GitHub · ISC</span><span class="lab-status">مجرّب</span></div>
              <h3>Lucide Icons</h3>
              <p>أيقونات SVG متجهية بأسلوب موحّد؛ نستخدمها مضمّنة داخل الصفحة دون طلبات خارجية.</p>
              <div class="lab-icons" aria-hidden="true">
                <span><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg></span>
                <span><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg></span>
                <span><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg></span>
                <span><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg></span>
              </div>
              <a class="lab-link" href="https://github.com/lucide-icons/lucide" target="_blank" rel="noopener">lucide-icons/lucide ←</a>
            </article>
          </div>

          <div class="section-head" data-style="margin-top:44px">
            <div>
              <h2>مشاريع GitHub مفتوحة المصدر</h2>
              <p>مصادر موثوقة لتطوير مواقع أسرع وأخف</p>
            </div>
          </div>
          <div class="gh-grid">
            <a class="gh-card" href="https://github.com/PrismJS/prism" target="_blank" rel="noopener">
              <strong>PrismJS/prism</strong>
              <span>تظليل أكواد خفيف للمواقع — MIT</span>
            </a>
            <a class="gh-card" href="https://github.com/micku7zu/vanilla-tilt.js" target="_blank" rel="noopener">
              <strong>micku7zu/vanilla-tilt.js</strong>
              <span>تأثير ميل ثلاثي الأبعاد — MIT</span>
            </a>
            <a class="gh-card" href="https://github.com/lucide-icons/lucide" target="_blank" rel="noopener">
              <strong>lucide-icons/lucide</strong>
              <span>مجموعة أيقونات SVG متناسقة — ISC</span>
            </a>
            <a class="gh-card" href="https://github.com/alpinejs/alpine" target="_blank" rel="noopener">
              <strong>alpinejs/alpine</strong>
              <span>تفاعل خفيف في HTML — MIT</span>
            </a>
            <a class="gh-card" href="https://github.com/htmx/htmx" target="_blank" rel="noopener">
              <strong>htmx/htmx</strong>
              <span>تحديث أجزاء الصفحة بدون SPA — BSD-2-Clause</span>
            </a>
            <a class="gh-card" href="https://github.com/twbs/bootstrap" target="_blank" rel="noopener">
              <strong>twbs/bootstrap</strong>
              <span>إطار واجهات أمامية متكامل — MIT</span>
            </a>
          </div>
          <p class="lab-note">المكوّنات التي تحمل شارة «مجرّب» تعمل فعليًا داخل هذه الصفحة، وملفات المكتبات مستضافة محليًا دون CDN خارجي.</p>
        </div>
      </section>`;
  }

  function viewPage(slug) {
    const pg = (PAGES || []).find((x) => x.slug === slug);
    if (!pg) return viewNotFound();
    document.title = `${pg.title} — ${SITE.name}`;
    return `
      ${pageHead(pg.title, "", pg.title)}
      <section class="section" data-style="padding-top:0">
        <div class="wrap post-layout">
          <div>
            <article class="post-article">
              <div class="post-content">${pg.body}</div>
            </article>
          </div>
          ${sidebar(topByRead(), "")}
        </div>
      </section>`;
  }

  function viewCategories() {
    document.title = `كل الأقسام — ${SITE.name}`;
    return `
      ${pageHead("كل الأقسام", "تصفّح جميع أقسام الموقع", "كل الأقسام")}
      <section class="section" data-style="padding-top:0">
        <div class="wrap">
          <div class="values-grid">
            ${CATEGORIES.map((c) => `
              <a class="value-card" href="#/category/${c.slug}" data-style="text-decoration:none;color:inherit">
                <div class="value-mark" data-style="background:${c.color};color:#fff">${esc(c.name.slice(0, 1))}</div>
                <h3>${esc(c.name)}</h3>
                <p>${catCount(c.slug)} مقالًا منشورًا في هذا القسم.</p>
              </a>`).join("")}
          </div>
        </div>
      </section>`;
  }

  function viewSearch(term) {
    const q = decodeURIComponent(term || "").trim();
    document.title = `نتائج البحث: ${q} — ${SITE.name}`;
    const needle = q.toLowerCase();
    const res = sortedPosts().filter((p) => {
      const hay = [p.title, p.excerpt, p.tags.join(" "), p.body, catOf(p).name].join(" ").toLowerCase();
      return hay.includes(needle);
    });
    return `
      ${pageHead("نتائج البحث", q ? `نتائج البحث عن: ${q}` : "اكتب كلمة للبحث", "بحث")}
      <section class="section" data-style="padding-top:0">
        <div class="wrap content-layout">
          <div>
            ${res.length
              ? `<div class="posts-grid">${res.map(postCard).join("")}</div>`
              : `<div class="empty-state"><h3>لا توجد نتائج مطابقة</h3><p>جرّب كلمات مختلفة أو تصفّح الأقسام.</p></div>`}
          </div>
          ${sidebar(topByRead(), "")}
        </div>
      </section>`;
  }

  function viewAbout() {
    document.title = `عن الموقع — ${SITE.name}`;
    return `
      ${pageHead("عن الموقع", "من نحن وما الذي نقدّمه", "عن الموقع")}
      <section class="section" data-style="padding-top:0">
        <div class="wrap">
          <div class="about-card">
            <div class="about-logo"><img src="${esc(SITE.logoUrl || "img/logo.jpg")}" alt="شعار محمد إسماعيل" width="200" height="200" /></div>
            <div>
              <h2>محمد للشروحات</h2>
              <p>منصة عربية شاملة بإدارة <strong>محمد إسماعيل</strong>، نقدّم فيها شروحات تقنية مبسّطة ومقالات متنوعة في إسلاميات والصحة والتعليم والأخبار والثقافة والرياضة، لأن المعرفة الحقيقية ليست محصورة في مجال واحد.</p>
              <p>هدفنا أن تجد في مكان واحد شرحًا وافيًا لكل ما يشغل يومك، بلغة واضحة بعيدة عن التعقيد، ومحتوى يُحدَّث باستمرار.</p>
              <p>ننشر على قناتنا «محمد للشروحات» شروحات للبرامج والتطبيقات وأدوات الذكاء الاصطناعي، ونصائح لحماية الخصوصية وأمان المعلومات، إضافة إلى مقالات متنوعة في الإسلاميات والصحة والتعليم والأخبار والثقافة والرياضة.</p>
              <div class="about-stats">
                <div><strong>${POSTS.length}</strong><span>مقال</span></div>
                <div><strong>${CATEGORIES.length}</strong><span>قسم</span></div>
                <div><strong>${POSTS.reduce((a, p) => a + p.read, 0)}</strong><span>دقيقة قراءة</span></div>
              </div>
            </div>
          </div>

          <div class="channel-bio">
            <h2>نبذة عن قناة محمد للشروحات</h2>
            <p>«محمد للشروحات» قناة ومنصة عربية بإدارة <strong>محمد إسماعيل</strong>، انطلقت لتقديم شروحات تقنية مبسّطة بلغة سهلة تناسب المبتدئ والمتقدم، بعيدًا عن التعقيد والمصطلحات الغامضة.</p>
            <p>نغطّي في محتوانا شروحات البرامج والتطبيقات، وأدوات الذكاء الاصطناعي، ونصائح أمان المعلومات وحماية الخصوصية، إلى جانب مقالات متنوعة في الإسلاميات والصحة والتعليم والأخبار والثقافة والرياضة، لأن المعرفة الحقيقية ليست محصورة في مجال واحد.</p>
            <p>هدفنا أن نكون مرجعًا عربيًا موثوقًا لكل باحث عن معلومة صحيحة وشرح واضح، ومحتوى يُحدَّث باستمرار. تابعونا عبر المنصات التالية:</p>
            <div class="social-grid">${SOCIAL_LINKS.map(socialCard).join("")}</div>
          </div>

          <div class="values-grid">
            <div class="value-card">
              <div class="value-mark">1</div>
              <h3>بساطة الشرح</h3>
              <p>نحوّل الموضوعات المعقدة إلى خطوات عملية يفهمها المبتدئ والمتقدم.</p>
            </div>
            <div class="value-card">
              <div class="value-mark">2</div>
              <h3>تنوّع المحتوى</h3>
              <p>أقسام متعددة تغطي التقنية والدين والصحة والتعليم والثقافة والرياضة.</p>
            </div>
            <div class="value-card">
              <div class="value-mark">3</div>
              <h3>موثوقية المعلومة</h3>
              <p>نحرص على الدقة والمراجعة، ونشير إلى المصادر عند الحاجة.</p>
            </div>
          </div>
        </div>
      </section>`;
  }

  function viewContact() {
    document.title = `تواصل معنا — ${SITE.name}`;
    return `
      ${pageHead("تواصل معنا", "يسعدنا استقبال اقتراحاتك واستفساراتك", "تواصل معنا")}
      <section class="section" data-style="padding-top:0">
        <div class="wrap">
          <div class="contact-grid">
            <div class="contact-card">
              <h3>راسلنا عبر البريد</h3>
              <p>لأي اقتراح أو تصحيح أو طلب شرح لموضوع معيّن، أرسل رسالة وسنرد عليك في أقرب وقت.</p>
              <a class="contact-btn" href="mailto:${SITE.email}?subject=${encodeURIComponent("رسالة من موقع " + SITE.name)}">إرسال بريد</a>
            </div>
            <div class="contact-card">
              <h3>اقترح موضوعًا</h3>
              <p>هل هناك شرح أو موضوع تود أن نكتب عنه؟ راسلنا بعنوان الموضوع وسنضيفه إلى خطتنا.</p>
              <a class="contact-btn" href="mailto:${SITE.email}?subject=${encodeURIComponent("اقتراح موضوع")}">اقتراح موضوع</a>
            </div>
            <div class="contact-card contact-card--wide">
              <h3>تابعنا على منصات التواصل</h3>
              <p>شروحات ونصائح وتحديثات جديدة على يوتيوب، ونقاشات وملفات مفيدة على تلجرام وفيسبوك، وكل جديد على الموقع الرسمي.</p>
              <div class="social-grid">${SOCIAL_LINKS.map(socialCard).join("")}</div>
            </div>
          </div>
        </div>
      </section>`;
  }

  function viewNotFound() {
    document.title = `الصفحة غير موجودة — ${SITE.name}`;
    return `
      <section class="section">
        <div class="wrap empty-state">
          <h3>عذرًا، الصفحة غير موجودة</h3>
          <p>ربما حُذف الرابط أو تغيّر، يمكنك العودة إلى الصفحة الرئيسية.</p>
          <p><a class="contact-btn" href="#/">العودة للرئيسية</a></p>
        </div>
      </section>`;
  }

  /* ---------------- Router ---------------- */

  function route() {
    const hash = location.hash.replace(/^#/, "") || "/";
    const parts = hash.split("/").filter(Boolean);
    let html, activeCat = null;

    if (parts.length === 0) {
      html = viewHome();
    } else if (parts[0] === "category" && parts[1]) {
      activeCat = parts[1];
      html = viewCategory(parts[1]);
    } else if (parts[0] === "post" && parts[1]) {
      html = viewPost(parts[1]);
      activeCat = POST_MAP[parts[1]] ? POST_MAP[parts[1]].cat : null;
    } else if (parts[0] === "page" && parts[1]) {
      html = viewPage(parts[1]);
    } else if (parts[0] === "categories") {
      html = viewCategories();
    } else if (parts[0] === "lab") {
      html = viewLab();
    } else if (parts[0] === "trending") {
      html = viewTrending();
    } else if (parts[0] === "search") {
      html = viewSearch(parts[1] || "");
    } else if (parts[0] === "about") {
      html = viewAbout();
    } else if (parts[0] === "contact") {
      html = viewContact();
    } else {
      html = viewNotFound();
    }

    app.classList.remove("page-enter");
    app.innerHTML = html;
    void app.offsetWidth;
    app.classList.add("page-enter");
    closeMenu();
    highlightNav(activeCat, parts[0]);
    if (window.Prism) window.Prism.highlightAllUnder(app);
    enhanceCodeBlocks();
    initTiltCards();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    initReveal();
    bindDynamic();
    initTrending();
  }

  function highlightNav(cat, section) {
    $$("#mainNav a").forEach((a) => {
      const href = a.getAttribute("href");
      let active = false;
      if (section === undefined) active = href === "#/";
      else if (cat) active = href === `#/category/${cat}`;
      else if (section === "lab") active = href === "#/lab";
      else if (section === "trending") active = href === "#/trending";
      else active = false;
      a.classList.toggle("active", active);
    });
  }

  /* ---------------- Nav, theme, menu, search ---------------- */

  function applyTheme() {
    const color = SITE.primaryColor || "#1b3a8c";
    if (/^#[0-9a-fA-F]{6}$/.test(color)) {
      document.documentElement.style.setProperty("--primary", color);
      document.documentElement.style.setProperty("--primary-2", shade(color, 30));
    }
    if (SITE.logoUrl) {
      $$('img[src="img/logo.jpg"]').forEach((img) => { img.src = SITE.logoUrl; });
    }
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    document.documentElement.style.setProperty("--primary", dark && /^#[0-9a-fA-F]{6}$/.test(color) ? shade(color, 35) : color);
  }

  function navIcon(href) {
    const icons = {
      home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
      tech: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
      webdev: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
      software: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 9h18M8 4v5"/>',
      phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
      linux: '<path d="m4 17 6-6-6-6M12 19h8"/>',
      lab: '<path d="M9 3h6M10 3v6l-5 8a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-8V3"/><path d="M7.5 15h9"/>',
      trend: '<path d="M12 22c4.4 0 7-2.9 7-6.8 0-2.8-1.8-5.4-3.7-7.2-.9-.9-1.8-2-2.1-3.5-2.6 1.3-4.2 3.6-4.2 6.1 0 .9.2 1.7.5 2.4-1-.4-1.9-1.2-2.5-2.2C5.9 12.3 5 14 5 15.9 5 19.4 7.8 22 12 22Z"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
      file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/>',
      folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
      link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>'
    };
    const catMap = { tech: "tech", webdev: "webdev", software: "software", android: "phone", iphone: "phone", linux: "linux" };
    let key = "link";
    if (href === "#/") key = "home";
    else if (href === "#/lab") key = "lab";
    else if (href === "#/trending") key = "trend";
    else if (href === "#/categories") key = "grid";
    else if (href.indexOf("#/category/") === 0) key = catMap[href.slice(11)] || "folder";
    else if (href.indexOf("#/page/") === 0) key = "file";
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[key] + '</svg>';
  }

  function buildNav() {
    let navLinks = NAV;
    try {
      const custom = JSON.parse(SITE.nav_json || "[]");
      if (Array.isArray(custom) && custom.length) navLinks = custom;
    } catch (e) { /* keep default */ }
    navLinks = navLinks.slice();
    (PAGES || []).filter((pg) => pg.show_in_menu).forEach((pg) => {
      const href = `#/page/${pg.slug}`;
      if (!navLinks.some((l) => l.href === href)) navLinks.push({ label: pg.title, href });
    });
    $("#mainNavLinks").innerHTML = navLinks.map((n) => `<a href="${esc(n.href)}">${navIcon(n.href)}<span>${esc(n.label)}</span></a>`).join("");
    $$(".nav-panel-head strong").forEach((el) => (el.textContent = SITE.name));
    $$(".nav-panel-head small").forEach((el) => (el.textContent = SITE.tagline));
    $("#footerCategories").innerHTML = CATEGORIES.map(
      (c) => `<li><a href="#/category/${c.slug}">${esc(c.name)}</a></li>`
    ).join("");
    try {
      const fl = JSON.parse(SITE.footer_json || "[]");
      if (Array.isArray(fl) && fl.length) {
        const cols = $$(".footer-col");
        const linksCol = cols.find((col) => col.querySelector("h4") && col.querySelector("h4").textContent.trim() === "روابط");
        if (linksCol) linksCol.querySelector(".footer-links").innerHTML = fl.map((l) => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join("");
      }
    } catch (e) { /* ignore */ }
    applyTheme();
    $("#year").textContent = new Date().getFullYear();
    const footerSocial = $("#footerSocial");
    if (footerSocial) {
      footerSocial.innerHTML = SOCIAL_LINKS.map(
        (l) => `<li><a href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a></li>`
      ).join("");
    }
    $("#footerMail").textContent = SITE.email;
    $("#footerMail").href = "mailto:" + SITE.email;
    $$(".brand-text strong").forEach((el) => (el.textContent = SITE.name));
    $$(".brand-text small").forEach((el) => (el.textContent = SITE.brand + " — " + SITE.tagline));
    $$(".footer-logo-row strong").forEach((el) => (el.textContent = SITE.name));
    $$(".footer-logo-row small").forEach((el) => (el.textContent = SITE.tagline));
    const fd = $(".footer-brand p");
    if (fd) fd.textContent = SITE.description;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", SITE.description);
  }

  function closeMenu() {
    const nav = $("#mainNav");
    const btn = $("#menuToggle");
    nav.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("menu-open");
    const backdrop = $("#menuBackdrop");
    if (backdrop) backdrop.setAttribute("aria-hidden", "true");
  }

  function initChrome() {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") {
      document.documentElement.setAttribute("data-theme", saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      document.documentElement.setAttribute("data-theme", "dark");
    }
    syncThemeColor();

    $("#themeToggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("theme", next);
      syncThemeColor();
    });

    const navMenu = $("#mainNav");
    const menuToggle = $("#menuToggle");
    const menuBackdrop = $("#menuBackdrop");
    const closeDropdown = () => {
      if (!navMenu.classList.contains("open")) return;
      closeMenu();
    };
    menuToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = navMenu.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("menu-open", open);
      if (menuBackdrop) menuBackdrop.setAttribute("aria-hidden", String(!open));
    });
    if (menuBackdrop) {
      menuBackdrop.addEventListener("click", () => {
        closeDropdown();
        menuToggle.focus();
      });
    }
    document.addEventListener("click", (e) => {
      if (!navMenu.classList.contains("open")) return;
      if (navMenu.contains(e.target) && e.target.closest("a")) return closeDropdown();
      if (!navMenu.contains(e.target) && !menuToggle.contains(e.target)) closeDropdown();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && navMenu.classList.contains("open")) {
        closeDropdown();
        menuToggle.focus();
      }
    });

    document.addEventListener("click", (e) => {
      const refresh = e.target.closest && e.target.closest("[data-trending-refresh]");
      if (!refresh) return;
      e.preventDefault();
      loadTrending(true);
    });
    const tickerClose = $("#newsTickerClose");
    if (tickerClose) {
      tickerClose.addEventListener("click", () => {
        const ticker = $("#newsTicker");
        if (ticker) ticker.hidden = true;
        document.body.classList.remove("ticker-visible");
        try { sessionStorage.setItem("newsTickerClosed", "1"); } catch (e) { /* ignore */ }
        if (!$("[data-trending-root]")) startTrendingTimer(false);
      });
    }

    const searchBar = $("#searchBar");
    const searchInput = $("#searchInput");
    $("#searchToggle").addEventListener("click", () => {
      searchBar.hidden = !searchBar.hidden;
      if (!searchBar.hidden) searchInput.focus();
    });
    $("#searchClose").addEventListener("click", () => { searchBar.hidden = true; });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (q) { location.hash = "#/search/" + encodeURIComponent(q); searchBar.hidden = true; }
      }
    });

    initSpotlight();
    initHeroParallax();

    window.addEventListener("scroll", () => {
      $("#siteHeader").classList.toggle("scrolled", window.scrollY > 8);
      updateProgress();
      $("#toTop").classList.toggle("show", window.scrollY > 500);
    }, { passive: true });

    $("#toTop").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

    let wasDesktop = window.innerWidth > 1180;
    window.addEventListener("resize", () => {
      const isDesktop = window.innerWidth > 1180;
      if (isDesktop !== wasDesktop) {
        wasDesktop = isDesktop;
        if (isDesktop) closeMenu();
      }
    }, { passive: true });

    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onScheme = (e) => {
        if (localStorage.getItem("theme")) return;
        document.documentElement.setAttribute("data-theme", e.matches ? "dark" : "light");
        syncThemeColor();
      };
      if (mq.addEventListener) mq.addEventListener("change", onScheme);
      else if (mq.addListener) mq.addListener(onScheme);
    }
  }

  function initSpotlight() {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const selector = ".post-card, .featured-card, .lab-card, .widget:not(.newsletter), .gh-card, .value-card, .contact-card, .article-paper";
    let pending = null;
    let frame = 0;
    const paint = () => {
      frame = 0;
      if (!pending) return;
      const { el, x, y } = pending;
      pending = null;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${Math.round(x - r.left)}px`);
      el.style.setProperty("--my", `${Math.round(y - r.top)}px`);
    };
    document.addEventListener("pointermove", (e) => {
      const el = e.target.closest && e.target.closest(selector);
      if (!el) return;
      pending = { el, x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(paint);
    }, { passive: true });
    document.addEventListener("pointerout", (e) => {
      const el = e.target.closest && e.target.closest(selector);
      if (!el || el.contains(e.relatedTarget)) return;
      el.style.removeProperty("--mx");
      el.style.removeProperty("--my");
    }, { passive: true });
  }

  function initHeroParallax() {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let pending = null;
    let frame = 0;
    const paint = () => {
      frame = 0;
      if (!pending) return;
      const { hero, x, y } = pending;
      pending = null;
      const r = hero.getBoundingClientRect();
      if (!r.width || !r.height) return;
      hero.style.setProperty("--px", ((x - r.left) / r.width - 0.5).toFixed(3));
      hero.style.setProperty("--py", ((y - r.top) / r.height - 0.5).toFixed(3));
    };
    document.addEventListener("pointermove", (e) => {
      const hero = e.target.closest && e.target.closest(".hero");
      if (!hero) return;
      pending = { hero, x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(paint);
    }, { passive: true });
    document.addEventListener("pointerout", (e) => {
      const hero = e.target.closest && e.target.closest(".hero");
      if (!hero || hero.contains(e.relatedTarget)) return;
      hero.style.removeProperty("--px");
      hero.style.removeProperty("--py");
    }, { passive: true });
  }

  function syncThemeColor() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#070d1b" : "#132f79");
  }

  function updateProgress() {
    const bar = $("#readingProgress");
    const article = $(".post-content");
    if (!article) { bar.style.width = "0%"; return; }
    const rect = article.getBoundingClientRect();
    const total = article.offsetHeight - window.innerHeight + 200;
    const scrolled = Math.min(Math.max(-rect.top + 100, 0), Math.max(total, 1));
    bar.style.width = Math.min(100, (scrolled / Math.max(total, 1)) * 100) + "%";
  }

  /* ---------------- Dynamic bindings per view ---------------- */

  function bindDynamic() {
    const labToastBtn = $("#labToastBtn");
    if (labToastBtn) labToastBtn.addEventListener("click", () => toast("هذا إشعار تجريبي من مختبر تطوير المواقع"));

    const hero = $("#heroSearch");
    if (hero) {
      hero.addEventListener("submit", (e) => {
        e.preventDefault();
        const q = hero.querySelector("input").value.trim();
        if (q) location.hash = "#/search/" + encodeURIComponent(q);
      });
    }

    const news = $("#newsletterForm");
    if (news) {
      news.addEventListener("submit", (e) => {
        e.preventDefault();
        toast("تم تسجيل اشتراكك، شكرًا لك!");
        news.reset();
      });
    }

    const commentsBlock = $("#commentsBlock");
    if (commentsBlock) {
      const slug = commentsBlock.dataset.slug;
      const list = $("#commentsList");
      const renderComments = (items) => {
        if (!items || !items.length) {
          list.innerHTML = `<p class="comments-muted">لا توجد تعليقات بعد — كن أول من يعلّق.</p>`;
          return;
        }
        list.innerHTML = items.map((c) => `
          <div class="comment-item">
            <div class="comment-head">
              <strong>${esc(c.name)}</strong>
              <span>${fmtDate((c.created_at || "").slice(0, 10))}</span>
            </div>
            <p>${esc(c.body).replace(/\n/g, "<br>")}</p>
          </div>`).join("");
      };
      fetch(`/api/comments/${encodeURIComponent(slug)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fail"))))
        .then((data) => renderComments(data.comments))
        .catch(() => { list.innerHTML = `<p class="comments-muted">تعذّر تحميل التعليقات حاليًا.</p>`; });

      const form = $("#commentForm");
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        try {
          const res = await fetch("/api/comments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              post_slug: slug,
              name: fd.get("name"),
              email: fd.get("email"),
              body: fd.get("body"),
              website: fd.get("website"),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "تعذّر إرسال التعليق");
          toast(data.message || "تم إرسال تعليقك");
          form.reset();
        } catch (err) {
          toast(err.message || "تعذّر إرسال التعليق");
        } finally {
          btn.disabled = false;
        }
      });
    }

    const copyBtn = $("#copyLinkBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const url = copyBtn.dataset.url || location.href;
        try {
          await navigator.clipboard.writeText(url);
          toast("تم نسخ الرابط");
        } catch {
          const ta = document.createElement("textarea");
          ta.value = url;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand("copy"); toast("تم نسخ الرابط"); } catch { toast("تعذّر النسخ"); }
          ta.remove();
        }
      });
    }
  }

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function initReveal() {
    const els = $$(".reveal");
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("visible"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add("visible");
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.08 });
    els.forEach((el) => io.observe(el));
  }

  function enhanceCodeBlocks() {
    $$("pre", app).forEach((pre) => {
      if (pre.querySelector(".code-copy") || !pre.querySelector("code")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "code-copy";
      btn.textContent = "نسخ";
      btn.setAttribute("aria-label", "نسخ الكود");
      btn.addEventListener("click", async () => {
        const code = pre.querySelector("code").innerText;
        let ok = false;
        try {
          await navigator.clipboard.writeText(code);
          ok = true;
        } catch {
          const ta = document.createElement("textarea");
          ta.value = code;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          try { ok = document.execCommand("copy"); } catch { ok = false; }
          ta.remove();
        }
        if (ok) {
          btn.textContent = "تم النسخ ✓";
          btn.classList.add("copied");
          toast("تم نسخ الكود إلى الحافظة");
          setTimeout(() => { btn.textContent = "نسخ"; btn.classList.remove("copied"); }, 1800);
        } else {
          toast("تعذّر النسخ");
        }
      });
      pre.appendChild(btn);
    });
  }

  function initTiltCards() {
    if (!window.VanillaTilt) return;
    $$("[data-tilt]", app).forEach((el) => {
      if (el.vanillaTilt) return;
      window.VanillaTilt.init(el, {
        max: Number(el.dataset.tiltMax) || 14,
        speed: Number(el.dataset.tiltSpeed) || 400,
        glare: el.hasAttribute("data-tilt-glare"),
        "max-glare": Number(el.dataset.tiltMaxGlare) || 0.25,
        scale: 1.015,
      });
    });
  }

  let marqueeResizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(marqueeResizeTimer);
    marqueeResizeTimer = setTimeout(syncMarqueeSpeeds, 150);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncMarqueeSpeeds).catch(() => {});
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && trendCache.data && Date.now() - trendCache.at >= TREND_CACHE_MS) loadTrending(false, true);
  });
  window.addEventListener("online", () => {
    if (trendCache.data) loadTrending(false, true);
  });
  buildNav();
  initChrome();
  window.addEventListener("hashchange", route);
  rebuildIndex();

  async function boot() {
    try {
      const res = await fetch("/api/content", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.settings) SITE = { ...SITE, ...data.settings };
        if (Array.isArray(data.categories) && data.categories.length) CATEGORIES = data.categories;
        if (Array.isArray(data.posts)) POSTS = data.posts;
        if (Array.isArray(data.pages)) PAGES = data.pages;
      }
    } catch (e) { /* fallback to bundled content */ }
    rebuildIndex();
    buildNav();
    route();
  }
  boot();
})();
