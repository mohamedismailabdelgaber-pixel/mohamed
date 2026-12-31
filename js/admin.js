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

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    posts: [],
    categories: [],
    settings: {},
    overview: null,
    pages: [],
    media: [],
    comments: [],
    menu: { nav: [], footer: [] },
    page: "dashboard",
  };

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  function fmtDate(iso) {
    const d = new Date((iso || "") + "T00:00:00");
    if (isNaN(d)) return iso || "";
    return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  /* ---------------- API ---------------- */

  async function api(path, opts = {}) {
    const headers = {
      "Content-Type": "application/json",
      "X-Requested-With": "mhs-admin",
      ...(opts.headers || {}),
    };
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers,
      credentials: "same-origin",
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401 && !path.endsWith("/login") && !path.endsWith("/logout")) {
      logout(true);
      throw new Error("انتهت الجلسة، سجّل الدخول من جديد");
    }
    if (!res.ok) throw new Error((data && data.error) || "حدث خطأ غير متوقع");
    return data;
  }

  let toastTimer;
  function toast(msg, isError = false) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.toggle("error", isError);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  /* ---------------- Auth views ---------------- */

  function showLogin() {
    $("#appView").hidden = true;
    $("#loginView").hidden = false;
    setTimeout(() => $("#loginPassword").focus(), 50);
  }

  function showApp() {
    $("#loginView").hidden = true;
    $("#appView").hidden = false;
  }

  function logout(expired = false) {
    fetch("/api/logout", {
      method: "POST",
      headers: { "X-Requested-With": "mhs-admin" },
      credentials: "same-origin",
    }).catch(() => {});
    closeModal();
    showLogin();
    if (expired) {
      const e = $("#loginError");
      e.textContent = "انتهت الجلسة، يرجى تسجيل الدخول مجددًا.";
      e.hidden = false;
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const errEl = $("#loginError");
    errEl.hidden = true;
    const password = $("#loginPassword").value;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api("/api/login", { method: "POST", body: { password } });
      $("#loginPassword").value = "";
      await enterApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  async function enterApp() {
    showApp();
    if (!location.hash) location.hash = "#dashboard";
    await refreshAll();
    route();
  }

  async function refreshAll() {
    const [ov, postsRes, catsRes, settingsRes, pagesRes, mediaRes, commentsRes, menuRes] = await Promise.all([
      api("/api/admin/overview"),
      api("/api/admin/posts"),
      api("/api/admin/categories"),
      api("/api/admin/settings"),
      api("/api/admin/pages"),
      api("/api/admin/media"),
      api("/api/admin/comments"),
      api("/api/admin/menu"),
    ]);
    state.overview = ov;
    state.posts = postsRes.posts || [];
    state.categories = catsRes.categories || [];
    state.settings = settingsRes.settings || {};
    state.pages = pagesRes.pages || [];
    state.media = mediaRes.media || [];
    state.comments = commentsRes.comments || [];
    state.menu = { nav: menuRes.nav || [], footer: menuRes.footer || [] };
    applyAdminLogo(state.settings.logoUrl);
  }

  function applyAdminLogo(url) {
    const src = url || "img/logo.jpg";
    ["#loginLogo", "#sidebarLogo"].forEach((sel) => {
      const img = $(sel);
      if (img) img.src = src;
    });
    const fav = document.querySelector('link[rel="icon"]');
    if (fav) fav.href = src;
  }

  async function loadPublicBranding() {
    try {
      const res = await fetch("/api/content", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const url = data && data.settings && data.settings.logoUrl;
      if (url) applyAdminLogo(url);
    } catch (e) { /* keep default logo */ }
  }

  /* ---------------- Helpers ---------------- */

  const catOf = (slug) => state.categories.find((c) => c.slug === slug) || { name: slug, color: "#1b3a8c" };
  const catBadge = (slug) => {
    const c = catOf(slug);
    return `<span class="badge badge-cat" data-style="background:${esc(c.color)}">${esc(c.name)}</span>`;
  };

  /* ---------------- Modal ---------------- */

  function openModal({ title, body, foot = "", small = false }) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = body;
    $("#modalFoot").innerHTML = foot;
    $("#modalBackdrop").hidden = false;
    $("#modalBackdrop .modal").classList.toggle("small", small);
  }

  function closeModal() {
    $("#modalBackdrop").hidden = true;
    $("#modalBody").innerHTML = "";
    $("#modalFoot").innerHTML = "";
  }

  function confirmDialog({ title, text, confirmLabel = "تأكيد", onConfirm }) {
    openModal({
      title,
      small: true,
      body: `<p data-style="margin:0;color:var(--muted)">${esc(text)}</p>`,
      foot: `
        <button class="btn btn-danger" id="confirmYes">${esc(confirmLabel)}</button>
        <button class="btn btn-ghost" id="confirmNo">إلغاء</button>`,
    });
    $("#confirmYes").addEventListener("click", async () => {
      const btn = $("#confirmYes");
      btn.disabled = true;
      try {
        await onConfirm();
        closeModal();
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
    $("#confirmNo").addEventListener("click", closeModal);
  }

  /* ---------------- Dashboard ---------------- */

  function renderDashboard() {
    const posts = state.posts;
    const featured = posts.filter((p) => p.featured).length;
    const minutes = posts.reduce((a, p) => a + (Number(p.read) || 0), 0);
    const perCat = {};
    posts.forEach((p) => (perCat[p.cat] = (perCat[p.cat] || 0) + 1));
    const maxCat = Math.max(1, ...Object.values(perCat));
    const recent = [...posts].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);

    const iconPost = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/></svg>`;
    const iconCat = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`;
    const iconStar = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/></svg>`;
    const iconClock = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;

    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>لوحة المعلومات</h1>
            <p>نظرة عامة على محتوى موقع «${esc(state.settings.name || "محمد للشروحات")}»</p>
          </div>
          <button class="btn btn-primary" id="quickNewPost">+ مقال جديد</button>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-icon">${iconPost}</div>
            <div><strong>${posts.length}</strong><span>المقالات (${posts.filter((p) => p.status === "draft").length} مسودة)</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon green">${iconCat}</div>
            <div><strong>${state.categories.length}</strong><span>الأقسام</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon gold">${iconStar}</div>
            <div><strong>${state.pages.length}</strong><span>الصفحات</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon red">${iconClock}</div>
            <div><strong>${state.comments.filter((c) => c.status === "pending").length}</strong><span>تعليقات بانتظار المراجعة</span></div>
          </div>
        </div>

        <div class="panels">
          <div class="panel">
            <div class="panel-head">
              <h3>أحدث المقالات</h3>
              <a class="btn btn-sm btn-outline" href="#posts">إدارة المقالات</a>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>العنوان</th><th>القسم</th><th>التاريخ</th><th>مميز</th></tr></thead>
                <tbody>
                  ${recent.map((p) => `
                    <tr>
                      <td class="td-title"><a href="#posts" data-edit="${esc(p.slug)}">${esc(p.title)}</a><span class="td-sub">${esc(p.slug)}</span></td>
                      <td>${catBadge(p.cat)}</td>
                      <td>${fmtDate(p.date)}</td>
                      <td>${p.featured ? `<span class="badge badge-yes">مميز</span>` : `<span class="badge badge-no">عادي</span>`}</td>
                    </tr>`).join("") || `<tr><td colspan="4" class="empty">لا توجد مقالات بعد</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>توزيع المقالات على الأقسام</h3></div>
            <div class="panel-body">
              ${state.categories.map((c) => {
                const n = perCat[c.slug] || 0;
                return `
                  <div class="bar-row">
                    <span class="bar-label">${esc(c.name)}</span>
                    <div class="bar-track"><div class="bar-fill" data-style="width:${Math.round((n / maxCat) * 100)}%;background:${esc(c.color)}"></div></div>
                    <span class="bar-count">${n}</span>
                  </div>`;
              }).join("")}
            </div>
          </div>
        </div>
      </div>`;

    $("#quickNewPost").addEventListener("click", () => openPostModal(null));
    $$("[data-edit]").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const post = state.posts.find((p) => p.slug === a.dataset.edit);
        if (post) openPostModal(post);
      })
    );
  }

  /* ---------------- Posts ---------------- */

  function renderPosts() {
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>المقالات</h1>
            <p>إضافة وتعديل وحذف مقالات الموقع</p>
          </div>
          <button class="btn btn-primary" id="newPost">+ مقال جديد</button>
        </div>

        <div class="toolbar">
          <input type="search" id="postSearch" placeholder="ابحث بعنوان المقال أو الرابط..." />
          <select id="postCatFilter">
            <option value="">كل الأقسام</option>
            ${state.categories.map((c) => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join("")}
          </select>
        </div>

        <div class="panel">
          <div class="table-wrap">
            <table class="data" id="postsTable">
              <thead>
                <tr><th>العنوان</th><th>القسم</th><th>التاريخ</th><th>الحالة</th><th>مميز</th><th>إجراءات</th></tr>
              </thead>
              <tbody>
                ${[...state.posts].sort((a, b) => (a.date < b.date ? 1 : -1)).map((p) => `
                  <tr data-slug="${esc(p.slug)}" data-title="${esc(p.title.toLowerCase())}" data-cat="${esc(p.cat)}">
                    <td class="td-title"><a href="#" data-edit="${esc(p.slug)}">${esc(p.title)}</a><span class="td-sub">${esc(p.slug)}</span></td>
                    <td>${catBadge(p.cat)}</td>
                    <td>${fmtDate(p.date)}</td>
                    <td>${p.status === "draft" ? `<span class="badge badge-no">مسودة</span>` : `<span class="badge badge-yes">منشور</span>`}</td>
                    <td>${p.featured ? `<span class="badge badge-yes">مميز</span>` : `<span class="badge badge-no">عادي</span>`}</td>
                    <td>
                      <div class="td-actions">
                        <button class="btn btn-sm btn-outline" data-edit="${esc(p.slug)}">تعديل</button>
                        <button class="btn btn-sm btn-danger" data-del="${esc(p.slug)}">حذف</button>
                      </div>
                    </td>
                  </tr>`).join("") || `<tr><td colspan="7"><div class="empty"><h3>لا توجد مقالات</h3><p>ابدأ بإضافة أول مقال من زر «مقال جديد».</p></div></td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;

    $("#newPost").addEventListener("click", () => openPostModal(null));

    const applyFilter = () => {
      const q = $("#postSearch").value.trim().toLowerCase();
      const cat = $("#postCatFilter").value;
      $$("#postsTable tbody tr[data-slug]").forEach((tr) => {
        const okQ = !q || tr.dataset.title.includes(q) || tr.dataset.slug.includes(q);
        const okC = !cat || tr.dataset.cat === cat;
        tr.style.display = okQ && okC ? "" : "none";
      });
    };
    $("#postSearch").addEventListener("input", applyFilter);
    $("#postCatFilter").addEventListener("change", applyFilter);

    $$("#postsTable [data-edit]").forEach((el) =>
      el.addEventListener("click", (e) => {
        e.preventDefault();
        const post = state.posts.find((p) => p.slug === el.dataset.edit);
        if (post) openPostModal(post);
      })
    );
    $$("#postsTable [data-del]").forEach((el) =>
      el.addEventListener("click", () => {
        const slug = el.dataset.del;
        const post = state.posts.find((p) => p.slug === slug);
        confirmDialog({
          title: "حذف المقال",
          text: `هل أنت متأكد من حذف مقال «${post ? post.title : slug}»؟ لا يمكن التراجع عن هذا الإجراء.`,
          confirmLabel: "حذف نهائيًا",
          onConfirm: async () => {
            await api(`/api/admin/posts/${encodeURIComponent(slug)}`, { method: "DELETE" });
            await refreshAll();
            renderPosts();
            toast("تم حذف المقال");
          },
        });
      })
    );
  }

  function openPostModal(post) {
    const isEdit = !!post;
    const p = post || {
      slug: "",
      title: "",
      cat: state.categories[0] ? state.categories[0].slug : "",
      date: new Date().toISOString().slice(0, 10),
      read: 5,
      featured: false,
      tags: [],
      excerpt: "",
      body: "",
      status: "published",
      cover: "",
      cover_caption: "",
    };

    openModal({
      title: isEdit ? "تعديل المقال" : "مقال جديد",
      body: `
        <form id="postForm">
          <div class="form-grid">
            <div class="field full">
              <label for="pfTitle">عنوان المقال *</label>
              <input id="pfTitle" required value="${esc(p.title)}" placeholder="اكتب عنوانًا جاذبًا وواضحًا" />
            </div>
            <div class="field">
              <label for="pfSlug">الرابط (Slug) *</label>
              <input id="pfSlug" required value="${esc(p.slug)}" placeholder="learn-programming" dir="ltr" data-style="text-align:left" pattern="[a-z0-9][a-z0-9-]{1,80}" />
              <span class="hint">أحرف إنجليزية صغيرة وأرقام وشرطات فقط، بدون مسافات.</span>
            </div>
            <div class="field">
              <label for="pfCat">القسم *</label>
              <select id="pfCat" required>
                ${state.categories.map((c) => `<option value="${esc(c.slug)}" ${c.slug === p.cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="pfDate">تاريخ النشر</label>
              <input type="date" id="pfDate" value="${esc(p.date)}" />
            </div>
            <div class="field">
              <label for="pfRead">مدة القراءة (دقائق)</label>
              <input type="number" id="pfRead" min="1" max="120" value="${esc(p.read)}" />
            </div>
            <div class="field">
              <label for="pfStatus">حالة النشر</label>
              <select id="pfStatus">
                <option value="published" ${p.status !== "draft" ? "selected" : ""}>منشور</option>
                <option value="draft" ${p.status === "draft" ? "selected" : ""}>مسودة</option>
              </select>
            </div>
            <div class="field">
              <label for="pfCover">صورة الغلاف (رابط)</label>
              <input id="pfCover" value="${esc(p.cover || "")}" dir="ltr" data-style="text-align:left" placeholder="/api/media/xxxx أو رابط صورة" />
              <span class="hint">انسخ رابطًا من قسم «الوسائط» والصقه هنا.</span>
            </div>
            <div class="field full">
              <label for="pfCoverCaption">تعليق الصورة (يظهر أسفل الصورة)</label>
              <input id="pfCoverCaption" value="${esc(p.cover_caption || "")}" maxlength="240" placeholder="مثال: صورة توضيحية — المصدر: ..." />
            </div>
            <div class="field full">
              <label for="pfExcerpt">الوصف المختصر</label>
              <textarea id="pfExcerpt" rows="2" placeholder="جملة أو جملتان تظهران في بطاقة المقال ونتائج البحث">${esc(p.excerpt)}</textarea>
            </div>
            <div class="field full">
              <label for="pfTags">الوسوم (مفصولة بفاصلة)</label>
              <input id="pfTags" value="${esc((p.tags || []).join(", "))}" placeholder="برمجة, مبتدئين, مهارات" />
            </div>
            <div class="field full">
              <label for="pfBody">محتوى المقال (HTML مسموح: h2, p, ul, li, blockquote, strong)</label>
              <textarea id="pfBody" class="code" rows="12" placeholder="<p>اكتب فقرات المقال هنا...</p>">${esc(p.body)}</textarea>
              <span class="hint"><button type="button" class="btn btn-sm btn-outline" id="previewToggle" data-style="margin-top:6px">معاينة المحتوى</button></span>
            </div>
            <div class="field full">
              <div class="check-row">
                <input type="checkbox" id="pfFeatured" ${p.featured ? "checked" : ""} />
                <label for="pfFeatured">مقال مميز (يظهر في واجهة الموقع)</label>
              </div>
            </div>
            <div class="field full" id="previewWrap" hidden>
              <label>معاينة</label>
              <div class="preview-box" id="previewBox"></div>
            </div>
          </div>
        </form>`,
      foot: `
        <button class="btn btn-primary" id="savePost">${isEdit ? "حفظ التعديلات" : "نشر المقال"}</button>
        <button class="btn btn-ghost" id="cancelPost">إلغاء</button>`,
    });

    const bodyField = $("#pfBody");
    $("#previewToggle").addEventListener("click", () => {
      const wrap = $("#previewWrap");
      wrap.hidden = !wrap.hidden;
      if (!wrap.hidden) $("#previewBox").innerHTML = bodyField.value;
    });

    $("#cancelPost").addEventListener("click", closeModal);
    $("#savePost").addEventListener("click", async () => {
      const btn = $("#savePost");
      const payload = {
        title: $("#pfTitle").value.trim(),
        slug: $("#pfSlug").value.trim().toLowerCase(),
        cat: $("#pfCat").value,
        date: $("#pfDate").value,
        read: parseInt($("#pfRead").value, 10) || 5,
        status: $("#pfStatus").value,
        cover: $("#pfCover").value.trim(),
        cover_caption: $("#pfCoverCaption").value.trim(),
        featured: $("#pfFeatured").checked,
        excerpt: $("#pfExcerpt").value.trim(),
        tags: $("#pfTags").value.split(",").map((t) => t.trim()).filter(Boolean),
        body: $("#pfBody").value,
      };
      if (!payload.title) return toast("العنوان مطلوب", true);
      if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(payload.slug)) return toast("الرابط (slug) غير صالح", true);

      btn.disabled = true;
      try {
        if (isEdit) {
          await api(`/api/admin/posts/${encodeURIComponent(post.slug)}`, { method: "PUT", body: payload });
          toast("تم حفظ التعديلات");
        } else {
          await api("/api/admin/posts", { method: "POST", body: payload });
          toast("تم نشر المقال بنجاح");
        }
        await refreshAll();
        closeModal();
        renderPosts();
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------------- Categories ---------------- */

  function renderCategories() {
    const counts = {};
    state.posts.forEach((p) => (counts[p.cat] = (counts[p.cat] || 0) + 1));

    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>الأقسام</h1>
            <p>إدارة أقسام الموقع وألوانها</p>
          </div>
          <button class="btn btn-primary" id="newCat">+ قسم جديد</button>
        </div>

        <div class="cards-grid">
          ${state.categories.map((c) => `
            <div class="cat-card">
              <div class="cat-card-top">
                <div class="cat-dot" data-style="background:${esc(c.color)}">${esc(c.name.slice(0, 1))}</div>
                <div>
                  <h4>${esc(c.name)}</h4>
                  <small>${esc(c.slug)}</small>
                </div>
              </div>
              <div class="cat-card-foot">
                <span class="count">${counts[c.slug] || 0} مقال</span>
                <div class="td-actions">
                  <button class="btn btn-sm btn-outline" data-cat-edit="${esc(c.slug)}">تعديل</button>
                  <button class="btn btn-sm btn-danger" data-cat-del="${esc(c.slug)}">حذف</button>
                </div>
              </div>
            </div>`).join("") || `<div class="empty"><h3>لا توجد أقسام</h3></div>`}
        </div>
      </div>`;

    $("#newCat").addEventListener("click", () => openCategoryModal(null));
    $$("[data-cat-edit]").forEach((el) =>
      el.addEventListener("click", () => {
        const c = state.categories.find((x) => x.slug === el.dataset.catEdit);
        if (c) openCategoryModal(c);
      })
    );
    $$("[data-cat-del]").forEach((el) =>
      el.addEventListener("click", () => {
        const slug = el.dataset.catDel;
        const c = state.categories.find((x) => x.slug === slug);
        confirmDialog({
          title: "حذف القسم",
          text: `هل تريد حذف قسم «${c ? c.name : slug}»؟`,
          confirmLabel: "حذف",
          onConfirm: async () => {
            await api(`/api/admin/categories/${encodeURIComponent(slug)}`, { method: "DELETE" });
            await refreshAll();
            renderCategories();
            toast("تم حذف القسم");
          },
        });
      })
    );
  }

  function openCategoryModal(cat) {
    const isEdit = !!cat;
    const c = cat || { slug: "", name: "", color: "#1b3a8c" };

    openModal({
      title: isEdit ? "تعديل القسم" : "قسم جديد",
      small: true,
      body: `
        <form id="catForm">
          <div class="form-grid">
            <div class="field full">
              <label for="cfName">اسم القسم *</label>
              <input id="cfName" required value="${esc(c.name)}" placeholder="مثال: منوعات" />
            </div>
            <div class="field full">
              <label for="cfSlug">الرابط (Slug) *</label>
              <input id="cfSlug" required value="${esc(c.slug)}" dir="ltr" data-style="text-align:left" placeholder="misc" pattern="[a-z0-9][a-z0-9-]{1,80}" ${isEdit ? "disabled" : ""} />
              <span class="hint">${isEdit ? "لا يمكن تغيير رابط القسم بعد إنشائه." : "أحرف إنجليزية صغيرة وأرقام وشرطات فقط."}</span>
            </div>
            <div class="field full">
              <label for="cfColor">لون القسم</label>
              <input type="color" id="cfColor" value="${esc(c.color)}" />
            </div>
          </div>
        </form>`,
      foot: `
        <button class="btn btn-primary" id="saveCat">${isEdit ? "حفظ" : "إضافة القسم"}</button>
        <button class="btn btn-ghost" id="cancelCat">إلغاء</button>`,
    });

    $("#cancelCat").addEventListener("click", closeModal);
    $("#saveCat").addEventListener("click", async () => {
      const btn = $("#saveCat");
      const payload = {
        name: $("#cfName").value.trim(),
        slug: $("#cfSlug").value.trim().toLowerCase(),
        color: $("#cfColor").value,
      };
      if (!payload.name) return toast("اسم القسم مطلوب", true);
      btn.disabled = true;
      try {
        if (isEdit) {
          await api(`/api/admin/categories/${encodeURIComponent(cat.slug)}`, { method: "PUT", body: { name: payload.name, color: payload.color } });
          toast("تم تعديل القسم");
        } else {
          if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(payload.slug)) throw new Error("الرابط (slug) غير صالح");
          await api("/api/admin/categories", { method: "POST", body: payload });
          toast("تمت إضافة القسم");
        }
        await refreshAll();
        closeModal();
        renderCategories();
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------------- Settings ---------------- */

  function renderSettings() {
    const s = state.settings;
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>إعدادات الموقع</h1>
            <p>البيانات التي تظهر في واجهة الموقع والفوتر والوصف</p>
          </div>
        </div>

        <div class="settings-card">
          <form id="settingsForm">
            <div class="form-grid">
              <div class="field">
                <label for="sfName">اسم الموقع *</label>
                <input id="sfName" required value="${esc(s.name || "")}" />
              </div>
              <div class="field">
                <label for="sfBrand">الاسم الشخصي / العلامة</label>
                <input id="sfBrand" value="${esc(s.brand || "")}" />
              </div>
              <div class="field full">
                <label for="sfTagline">الوصف القصير (Tagline)</label>
                <input id="sfTagline" value="${esc(s.tagline || "")}" />
              </div>
              <div class="field full">
                <label for="sfDesc">وصف الموقع (SEO)</label>
                <textarea id="sfDesc" rows="2">${esc(s.description || "")}</textarea>
              </div>
              <div class="field">
                <label for="sfEmail">البريد الإلكتروني للتواصل</label>
                <input id="sfEmail" type="email" value="${esc(s.email || "")}" dir="ltr" data-style="text-align:left" />
              </div>
              <div class="field">
                <label for="sfHeroTitle">عنوان الواجهة الرئيسية</label>
                <input id="sfHeroTitle" value="${esc(s.heroTitle || "")}" />
              </div>
              <div class="field full">
                <label for="sfHeroLead">نص الواجهة الرئيسية</label>
                <textarea id="sfHeroLead" rows="2">${esc(s.heroLead || "")}</textarea>
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="saveSettings">حفظ الإعدادات</button>
            </div>
          </form>
        </div>
      </div>`;

    $("#settingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#saveSettings");
      btn.disabled = true;
      try {
        const payload = {
          name: $("#sfName").value.trim(),
          brand: $("#sfBrand").value.trim(),
          tagline: $("#sfTagline").value.trim(),
          description: $("#sfDesc").value.trim(),
          email: $("#sfEmail").value.trim(),
          heroTitle: $("#sfHeroTitle").value.trim(),
          heroLead: $("#sfHeroLead").value.trim(),
        };
        if (!payload.name) throw new Error("اسم الموقع مطلوب");
        const res = await api("/api/admin/settings", { method: "PUT", body: payload });
        state.settings = res.settings;
        toast("تم حفظ الإعدادات بنجاح");
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------------- Security ---------------- */

  function renderSecurity() {
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>الأمان</h1>
            <p>تغيير كلمة مرور لوحة التحكم</p>
          </div>
        </div>

        <div class="settings-card">
          <form id="passForm">
            <div class="form-grid">
              <div class="field full">
                <label for="pwCurrent">كلمة المرور الحالية *</label>
                <input type="password" id="pwCurrent" required autocomplete="current-password" />
              </div>
              <div class="field">
                <label for="pwNext">كلمة المرور الجديدة *</label>
                <input type="password" id="pwNext" required minlength="10" autocomplete="new-password" />
                <span class="hint">10 أحرف على الأقل، وتشمل حروفًا وأرقامًا.</span>
              </div>
              <div class="field">
                <label for="pwConfirm">تأكيد كلمة المرور الجديدة *</label>
                <input type="password" id="pwConfirm" required minlength="10" autocomplete="new-password" />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="savePass">تحديث كلمة المرور</button>
            </div>
          </form>
        </div>

        <div class="settings-card" data-style="margin-top:18px">
          <h3 data-style="margin-bottom:6px">معلومات الجلسة</h3>
          <p data-style="color:var(--muted);margin:0;font-size:0.9rem">الجلسة محفوظة في كوكي HttpOnly آمنة وغير قابلة للقراءة من JavaScript، وتنتهي بعد 14 يومًا أو فور تغيير كلمة المرور. كلمة المرور تُخزَّن بصيغة PBKDF2-SHA256 مع ملح عشوائي، مع تحديد محاولات الدخول لمنع التخمين.</p>
        </div>
      </div>`;

    $("#passForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#savePass");
      const current = $("#pwCurrent").value;
      const next = $("#pwNext").value;
      const confirm = $("#pwConfirm").value;
      if (next !== confirm) return toast("كلمتا المرور الجديدتان غير متطابقتين", true);
      btn.disabled = true;
      try {
        await api("/api/admin/password", { method: "POST", body: { current, next } });
        e.target.reset();
        toast("تم تحديث كلمة المرور بنجاح");
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }


  /* ---------------- Pages ---------------- */

  function renderPages() {
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>الصفحات</h1>
            <p>صفحات ثابتة مثل «من نحن» و«سياسة الخصوصية»</p>
          </div>
          <button class="btn btn-primary" id="newPage">+ صفحة جديدة</button>
        </div>
        <div class="panel">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>العنوان</th><th>الرابط</th><th>الحالة</th><th>في القائمة</th><th>آخر تحديث</th><th>إجراءات</th></tr></thead>
              <tbody>
                ${state.pages.map((pg) => `
                  <tr>
                    <td class="td-title">${esc(pg.title)}</td>
                    <td><span class="td-sub" data-style="margin:0">${esc(pg.slug)}</span></td>
                    <td>${pg.status === "draft" ? `<span class="badge badge-no">مسودة</span>` : `<span class="badge badge-yes">منشورة</span>`}</td>
                    <td>${pg.show_in_menu ? `<span class="badge badge-yes">نعم</span>` : `<span class="badge badge-no">لا</span>`}</td>
                    <td>${fmtDate((pg.updated_at || "").slice(0, 10))}</td>
                    <td><div class="td-actions">
                      <button class="btn btn-sm btn-outline" data-page-edit="${esc(pg.slug)}">تعديل</button>
                      <button class="btn btn-sm btn-danger" data-page-del="${esc(pg.slug)}">حذف</button>
                    </div></td>
                  </tr>`).join("") || `<tr><td colspan="6"><div class="empty"><h3>لا توجد صفحات</h3><p>أنشئ صفحة جديدة مثل «من نحن».</p></div></td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;

    $("#newPage").addEventListener("click", () => openPageModal(null));
    $$("[data-page-edit]").forEach((el) => el.addEventListener("click", () => {
      const pg = state.pages.find((x) => x.slug === el.dataset.pageEdit);
      if (pg) openPageModal(pg);
    }));
    $$("[data-page-del]").forEach((el) => el.addEventListener("click", () => {
      const slug = el.dataset.pageDel;
      const pg = state.pages.find((x) => x.slug === slug);
      confirmDialog({
        title: "حذف الصفحة",
        text: `هل تريد حذف صفحة «${pg ? pg.title : slug}»؟`,
        confirmLabel: "حذف",
        onConfirm: async () => {
          await api(`/api/admin/pages/${encodeURIComponent(slug)}`, { method: "DELETE" });
          await refreshAll();
          renderPages();
          toast("تم حذف الصفحة");
        },
      });
    }));
  }

  function openPageModal(page) {
    const isEdit = !!page;
    const pg = page || { slug: "", title: "", body: "", status: "published", show_in_menu: false, sort: 0 };
    openModal({
      title: isEdit ? "تعديل الصفحة" : "صفحة جديدة",
      body: `
        <form id="pageForm">
          <div class="form-grid">
            <div class="field">
              <label for="gfTitle">عنوان الصفحة *</label>
              <input id="gfTitle" required value="${esc(pg.title)}" placeholder="من نحن" />
            </div>
            <div class="field">
              <label for="gfSlug">الرابط (Slug) *</label>
              <input id="gfSlug" required value="${esc(pg.slug)}" dir="ltr" data-style="text-align:left" placeholder="about" pattern="[a-z0-9][a-z0-9-]{1,80}" />
            </div>
            <div class="field">
              <label for="gfStatus">الحالة</label>
              <select id="gfStatus">
                <option value="published" ${pg.status !== "draft" ? "selected" : ""}>منشورة</option>
                <option value="draft" ${pg.status === "draft" ? "selected" : ""}>مسودة</option>
              </select>
            </div>
            <div class="field">
              <label for="gfSort">الترتيب</label>
              <input type="number" id="gfSort" value="${esc(pg.sort || 0)}" />
            </div>
            <div class="field full">
              <div class="check-row">
                <input type="checkbox" id="gfMenu" ${pg.show_in_menu ? "checked" : ""} />
                <label for="gfMenu">إظهار الرابط في القائمة العلوية</label>
              </div>
            </div>
            <div class="field full">
              <label for="gfBody">محتوى الصفحة (HTML مسموح)</label>
              <textarea id="gfBody" class="code" rows="12">${esc(pg.body)}</textarea>
            </div>
          </div>
        </form>`,
      foot: `
        <button class="btn btn-primary" id="savePage">${isEdit ? "حفظ" : "إنشاء الصفحة"}</button>
        <button class="btn btn-ghost" id="cancelPage">إلغاء</button>`,
    });
    $("#cancelPage").addEventListener("click", closeModal);
    $("#savePage").addEventListener("click", async () => {
      const btn = $("#savePage");
      const payload = {
        title: $("#gfTitle").value.trim(),
        slug: $("#gfSlug").value.trim().toLowerCase(),
        status: $("#gfStatus").value,
        sort: parseInt($("#gfSort").value, 10) || 0,
        show_in_menu: $("#gfMenu").checked,
        body: $("#gfBody").value,
      };
      if (!payload.title) return toast("عنوان الصفحة مطلوب", true);
      if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(payload.slug)) return toast("الرابط (slug) غير صالح", true);
      btn.disabled = true;
      try {
        if (isEdit) {
          await api(`/api/admin/pages/${encodeURIComponent(page.slug)}`, { method: "PUT", body: payload });
          toast("تم حفظ الصفحة");
        } else {
          await api("/api/admin/pages", { method: "POST", body: payload });
          toast("تم إنشاء الصفحة");
        }
        await refreshAll();
        closeModal();
        renderPages();
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------------- Media ---------------- */

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("تعذّر قراءة الملف"));
      reader.readAsDataURL(file);
    });
  }

  async function uploadMediaFile(file) {
    if (file.size > 1_200_000) throw new Error("حجم الصورة يتجاوز 1.2 ميجابايت");
    const dataUrl = await readFileBase64(file);
    const res = await api("/api/admin/media", {
      method: "POST",
      body: { name: file.name, mime: file.type, data: dataUrl.split(",")[1] || "" },
    });
    return res.media;
  }

  function renderMedia() {
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>الوسائط</h1>
            <p>رفع الصور واستخدامها في المقالات والصفحات وأغلفتها</p>
          </div>
          <div>
            <input type="file" id="mediaInput" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden />
            <button class="btn btn-primary" id="uploadMediaBtn">+ رفع صور</button>
          </div>
        </div>
        <div id="uploadStatus"></div>
        <div class="media-grid" id="mediaGrid">
          ${state.media.map((m) => `
            <div class="media-card">
              <div class="media-thumb"><img src="/api/media/${esc(m.id)}" alt="${esc(m.name)}" loading="lazy" /></div>
              <div class="media-info">
                <strong title="${esc(m.name)}">${esc(m.name)}</strong>
                <small>${(m.size / 1024).toFixed(1)} ك.ب</small>
              </div>
              <div class="media-actions">
                <button class="btn btn-sm btn-outline" data-copy-url="/api/media/${esc(m.id)}">نسخ الرابط</button>
                <button class="btn btn-sm btn-danger" data-del-media="${esc(m.id)}">حذف</button>
              </div>
            </div>`).join("") || `<div class="empty" data-style="grid-column:1/-1"><h3>مكتبة الوسائط فارغة</h3><p>ارفع أول صورة لتظهر هنا.</p></div>`}
        </div>
      </div>`;

    const input = $("#mediaInput");
    $("#uploadMediaBtn").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      const status = $("#uploadStatus");
      status.innerHTML = `<div class="panel" data-style="padding:12px 16px;margin-bottom:14px">جارٍ رفع ${files.length} صورة...</div>`;
      let ok = 0, fail = 0;
      for (const f of files) {
        try { await uploadMediaFile(f); ok++; } catch (e) { fail++; toast(`${f.name}: ${e.message}`, true); }
      }
      input.value = "";
      await refreshAll();
      renderMedia();
      if (ok) toast(`تم رفع ${ok} صورة${fail ? ` وفشل ${fail}` : ""}`);
    });

    $$("[data-copy-url]").forEach((btn) => btn.addEventListener("click", async () => {
      const url = location.origin + btn.dataset.copyUrl;
      try { await navigator.clipboard.writeText(url); toast("تم نسخ الرابط"); }
      catch { toast(url); }
    }));
    $$("[data-del-media]").forEach((btn) => btn.addEventListener("click", () => {
      const id = btn.dataset.delMedia;
      confirmDialog({
        title: "حذف الصورة",
        text: "سيتم حذف الصورة نهائيًا ولن تظهر في المقالات التي تستخدم رابطها.",
        confirmLabel: "حذف",
        onConfirm: async () => {
          await api(`/api/admin/media/${encodeURIComponent(id)}`, { method: "DELETE" });
          await refreshAll();
          renderMedia();
          toast("تم حذف الصورة");
        },
      });
    }));
  }

  /* ---------------- Comments ---------------- */

  function renderComments() {
    let filter = "all";
    const draw = () => {
      const list = state.comments.filter((c) => filter === "all" || c.status === filter);
      const badge = (st) => st === "approved"
        ? `<span class="badge badge-yes">معتمد</span>`
        : st === "spam" ? `<span class="badge badge-no">مزعج</span>` : `<span class="badge" data-style="background:var(--warning-soft);color:var(--warning)">قيد المراجعة</span>`;
      $("#content").innerHTML = `
        <div class="content-wrap">
          <div class="page-intro">
            <div>
              <h1>التعليقات</h1>
              <p>مراجعة تعليقات الزوار والموافقة عليها أو حذفها</p>
            </div>
            <select id="commentFilter" class="toolbar-select">
              <option value="all" ${filter === "all" ? "selected" : ""}>الكل (${state.comments.length})</option>
              <option value="pending" ${filter === "pending" ? "selected" : ""}>قيد المراجعة (${state.comments.filter((c) => c.status === "pending").length})</option>
              <option value="approved" ${filter === "approved" ? "selected" : ""}>المعتمدة (${state.comments.filter((c) => c.status === "approved").length})</option>
              <option value="spam" ${filter === "spam" ? "selected" : ""}>المزعجة (${state.comments.filter((c) => c.status === "spam").length})</option>
            </select>
          </div>
          <div class="panel">
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>الكاتب</th><th>التعليق</th><th>المقال</th><th>التاريخ</th><th>الحالة</th><th>إجراءات</th></tr></thead>
                <tbody>
                  ${list.map((c) => `
                    <tr>
                      <td class="td-title">${esc(c.name)}${c.email ? `<span class="td-sub">${esc(c.email)}</span>` : ""}</td>
                      <td data-style="max-width:320px">${esc(c.body)}</td>
                      <td>${c.post_title ? `<a href="#posts">${esc(c.post_title)}</a>` : `<span class="td-sub">${esc(c.post_slug)}</span>`}</td>
                      <td>${fmtDate((c.created_at || "").slice(0, 10))}</td>
                      <td>${badge(c.status)}</td>
                      <td><div class="td-actions">
                        ${c.status !== "approved" ? `<button class="btn btn-sm btn-outline" data-approve="${c.id}">اعتماد</button>` : ""}
                        ${c.status !== "pending" ? `<button class="btn btn-sm btn-outline" data-pend="${c.id}">تعليق</button>` : ""}
                        <button class="btn btn-sm btn-danger" data-del-comment="${c.id}">حذف</button>
                      </div></td>
                    </tr>`).join("") || `<tr><td colspan="6"><div class="empty"><h3>لا توجد تعليقات</h3><p>ستظهر تعليقات الزوار هنا لمراجعتها.</p></div></td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>`;

      $("#commentFilter").addEventListener("change", (e) => { filter = e.target.value; draw(); });
      const setStatus = async (id, status) => {
        try {
          await api(`/api/admin/comments/${id}`, { method: "PUT", body: { status } });
          await refreshAll();
          draw();
          toast("تم تحديث حالة التعليق");
        } catch (e) { toast(e.message, true); }
      };
      $$("[data-approve]").forEach((b) => b.addEventListener("click", () => setStatus(b.dataset.approve, "approved")));
      $$("[data-pend]").forEach((b) => b.addEventListener("click", () => setStatus(b.dataset.pend, "pending")));
      $$("[data-del-comment]").forEach((b) => b.addEventListener("click", () => {
        confirmDialog({
          title: "حذف التعليق",
          text: "سيتم حذف التعليق نهائيًا.",
          confirmLabel: "حذف",
          onConfirm: async () => {
            await api(`/api/admin/comments/${b.dataset.delComment}`, { method: "DELETE" });
            await refreshAll();
            draw();
            toast("تم حذف التعليق");
          },
        });
      }));
    };
    draw();
  }

  /* ---------------- Menu ---------------- */

  function renderMenu() {
    const rowHtml = (l = { label: "", href: "" }) => `
      <div class="menu-row">
        <input class="menu-label" placeholder="اسم الرابط (مثال: من نحن)" value="${esc(l.label)}" />
        <input class="menu-href" placeholder="#/page/about أو https://..." value="${esc(l.href)}" dir="ltr" data-style="text-align:left" />
        <button type="button" class="btn btn-sm btn-danger menu-remove">حذف</button>
      </div>`;

    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>القوائم</h1>
            <p>التحكم في روابط القائمة العلوية والفوتر</p>
          </div>
        </div>

        <div class="settings-card" data-style="max-width:920px">
          <h3 data-style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            القائمة العلوية
            <button class="btn btn-sm btn-outline" id="addNavRow">+ إضافة رابط</button>
          </h3>
          <div id="navRows" class="menu-rows">
            ${(state.menu.nav.length ? state.menu.nav : []).map(rowHtml).join("")}
          </div>
          <p class="hint" data-style="color:var(--muted);font-size:0.82rem;margin:8px 0 0">أمثلة: <code>#/</code> الرئيسية، <code>#/category/tech</code> قسم، <code>#/page/about</code> صفحة، أو رابط خارجي كامل.</p>

          <hr data-style="border:none;border-top:1px dashed var(--border);margin:22px 0" />

          <h3 data-style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            روابط الفوتر
            <button class="btn btn-sm btn-outline" id="addFooterRow">+ إضافة رابط</button>
          </h3>
          <div id="footerRows" class="menu-rows">
            ${(state.menu.footer.length ? state.menu.footer : []).map(rowHtml).join("")}
          </div>

          <hr data-style="border:none;border-top:1px dashed var(--border);margin:22px 0" />

          <div class="check-row">
            <input type="checkbox" id="commentsEnabled" ${state.settings.commentsEnabled !== "0" ? "checked" : ""} />
            <label for="commentsEnabled">تفعيل التعليقات على المقالات</label>
          </div>

          <div class="form-actions">
            <button class="btn btn-primary" id="saveMenu">حفظ القوائم</button>
            <button class="btn btn-outline" id="resetMenu">إرجاع القائمة الافتراضية</button>
          </div>
        </div>
      </div>`;

    const bindRemove = (root) => $$(".menu-remove", root).forEach((b) => {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.addEventListener("click", () => b.closest(".menu-row").remove());
    });
    const navRows = $("#navRows");
    const footerRows = $("#footerRows");
    bindRemove(navRows); bindRemove(footerRows);

    $("#addNavRow").addEventListener("click", () => {
      navRows.insertAdjacentHTML("beforeend", rowHtml());
      bindRemove(navRows);
    });
    $("#addFooterRow").addEventListener("click", () => {
      footerRows.insertAdjacentHTML("beforeend", rowHtml());
      bindRemove(footerRows);
    });

    const collect = (root) => $$(".menu-row", root).map((r) => ({
      label: r.querySelector(".menu-label").value.trim(),
      href: r.querySelector(".menu-href").value.trim(),
    })).filter((l) => l.label && l.href);

    $("#saveMenu").addEventListener("click", async () => {
      const btn = $("#saveMenu");
      btn.disabled = true;
      try {
        const payload = {
          nav: collect(navRows),
          footer: collect(footerRows),
          commentsEnabled: $("#commentsEnabled").checked,
        };
        const res = await api("/api/admin/menu", { method: "PUT", body: payload });
        state.menu = { nav: res.nav || [], footer: res.footer || [] };
        state.settings.commentsEnabled = res.commentsEnabled ? "1" : "0";
        toast("تم حفظ القوائم");
      } catch (e) { toast(e.message, true); }
      finally { btn.disabled = false; }
    });

    $("#resetMenu").addEventListener("click", () => {
      navRows.innerHTML = "";
      footerRows.innerHTML = "";
      collect($("#navRows"));
      const defaults = [
        { label: "الرئيسية", href: "#/" },
        { label: "التقنية", href: "#/category/tech" },
        { label: "إسلاميات", href: "#/category/islam" },
        { label: "الصحة", href: "#/category/health" },
        { label: "عن الموقع", href: "#/about" },
        { label: "تواصل معنا", href: "#/contact" },
      ];
      navRows.innerHTML = defaults.map(rowHtml).join("");
      bindRemove(navRows);
      footerRows.innerHTML = "";
      toast("تمت استعادة الافتراضي — اضغط حفظ");
    });
  }

  /* ---------------- Appearance ---------------- */

  function renderAppearance() {
    const s = state.settings;
    $("#content").innerHTML = `
      <div class="content-wrap">
        <div class="page-intro">
          <div>
            <h1>المظهر</h1>
            <p>اللون الرئيسي للموقع وشعاره</p>
          </div>
        </div>
        <div class="settings-card">
          <form id="appearanceForm">
            <div class="form-grid">
              <div class="field">
                <label for="apColor">اللون الرئيسي</label>
                <div data-style="display:flex;gap:10px;align-items:center">
                  <input type="color" id="apColor" value="${esc(/^#[0-9a-fA-F]{6}$/.test(s.primaryColor || "") ? s.primaryColor : "#1b3a8c")}" />
                  <input type="text" id="apColorText" value="${esc(s.primaryColor || "#1b3a8c")}" dir="ltr" data-style="text-align:left" />
                </div>
                <span class="hint">يُطبّق على الأزرار والروابط والعناوين في الموقع كله.</span>
              </div>
              <div class="field">
                <label>معاينة اللون</label>
                <div data-style="display:flex;gap:8px;align-items:center">
                  <span id="colorPreview" data-style="display:inline-block;width:64px;height:40px;border-radius:10px;background:${esc(s.primaryColor || "#1b3a8c")}"></span>
                  <button type="button" class="btn btn-sm btn-outline" id="resetColor">الافتراضي</button>
                </div>
              </div>
              <div class="field full">
                <label>شعار الموقع</label>
                <div data-style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
                  <img src="${esc(s.logoUrl || "img/logo.jpg")}" alt="الشعار" data-style="width:96px;height:96px;border-radius:50%;object-fit:cover;border:2px solid var(--border);background:#fff" />
                  <div>
                    <input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/avif" hidden />
                    <button type="button" class="btn btn-outline btn-sm" id="uploadLogoBtn">رفع شعار جديد</button>
                    <button type="button" class="btn btn-ghost btn-sm" id="removeLogo">إرجاع الشعار الأصلي</button>
                    <p class="hint" data-style="margin-top:6px">PNG أو JPG أو WEBP أو AVIF — بحد أقصى 1.2 ميجابايت. يُفضّل صورة مربعة.</p>
                  </div>
                </div>
                <input type="hidden" id="apLogoUrl" value="${esc(s.logoUrl || "")}" />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="saveAppearance">حفظ المظهر</button>
            </div>
          </form>
        </div>
      </div>`;

    const colorInput = $("#apColor");
    const colorText = $("#apColorText");
    const sync = (val) => {
      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
        colorInput.value = val;
        colorText.value = val;
        $("#colorPreview").style.background = val;
      }
    };
    colorInput.addEventListener("input", (e) => sync(e.target.value));
    colorText.addEventListener("input", (e) => sync(e.target.value));
    $("#resetColor").addEventListener("click", () => sync("#1b3a8c"));

    const logoFile = $("#logoFile");
    $("#uploadLogoBtn").addEventListener("click", () => logoFile.click());
    logoFile.addEventListener("change", async () => {
      const f = logoFile.files && logoFile.files[0];
      if (!f) return;
      try {
        const media = await uploadMediaFile(f);
        $("#apLogoUrl").value = media.url;
        const img = $(".settings-card img");
        img.src = media.url;
        toast("تم رفع الشعار — اضغط حفظ المظهر");
      } catch (e) { toast(e.message, true); }
      logoFile.value = "";
    });
    $("#removeLogo").addEventListener("click", () => {
      $("#apLogoUrl").value = "";
      $(".settings-card img").src = "img/logo.jpg";
      toast("سيُعاد الشعار الأصلي بعد الحفظ");
    });

    $("#appearanceForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#saveAppearance");
      btn.disabled = true;
      try {
        const res = await api("/api/admin/settings", {
          method: "PUT",
          body: {
            primaryColor: $("#apColorText").value.trim(),
            logoUrl: $("#apLogoUrl").value.trim(),
          },
        });
        state.settings = res.settings;
        applyAdminLogo(res.settings.logoUrl);
        toast("تم حفظ المظهر");
      } catch (err) { toast(err.message, true); }
      finally { btn.disabled = false; }
    });
  }

  /* ---------------- Router ---------------- */

  const PAGES = {
    dashboard: { title: "لوحة المعلومات", render: renderDashboard },
    posts: { title: "المقالات", render: renderPosts },
    categories: { title: "الأقسام", render: renderCategories },
    pages: { title: "الصفحات", render: renderPages },
    media: { title: "الوسائط", render: renderMedia },
    comments: { title: "التعليقات", render: renderComments },
    menu: { title: "القوائم", render: renderMenu },
    appearance: { title: "المظهر", render: renderAppearance },
    settings: { title: "إعدادات الموقع", render: renderSettings },
    security: { title: "الأمان", render: renderSecurity },
  };

  function route() {
    const page = (location.hash.replace(/^#/, "") || "dashboard").split("/")[0];
    const p = PAGES[page] || PAGES.dashboard;
    state.page = page in PAGES ? page : "dashboard";
    $("#pageTitle").textContent = p.title;
    $$("#sidebarNav a").forEach((a) => a.classList.toggle("active", a.dataset.page === state.page));
    p.render();
    closeSidebar();
    window.scrollTo({ top: 0 });
  }

  /* ---------------- Sidebar ---------------- */

  function openSidebar() {
    $("#sidebar").classList.add("open");
    $("#sidebarOverlay").classList.add("show");
  }
  function closeSidebar() {
    $("#sidebar").classList.remove("open");
    $("#sidebarOverlay").classList.remove("show");
  }

  /* ---------------- Boot ---------------- */

  function init() {
    $("#loginForm").addEventListener("submit", handleLogin);
    $("#togglePass").addEventListener("click", () => {
      const inp = $("#loginPassword");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("#togglePass").textContent = show ? "إخفاء" : "إظهار";
    });

    $("#logoutBtn").addEventListener("click", () => logout(false));
    $("#menuToggle").addEventListener("click", openSidebar);
    $("#sidebarOverlay").addEventListener("click", closeSidebar);
    $("#modalClose").addEventListener("click", closeModal);
    $("#modalBackdrop").addEventListener("mousedown", (e) => {
      if (e.target === $("#modalBackdrop")) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#modalBackdrop").hidden) closeModal();
    });

    window.addEventListener("hashchange", () => {
      if (!$("#appView").hidden) route();
    });

    loadPublicBranding();
    (async () => {
      try {
        const res = await fetch("/api/admin/overview", {
          headers: { "X-Requested-With": "mhs-admin" },
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) { showLogin(); return; }
        await enterApp();
      } catch (e) {
        showLogin();
      }
    })();
  }

  init();
})();
