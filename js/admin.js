(() => {
  "use strict";

  const TOKEN_KEY = "mhs_admin_token";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  let token = localStorage.getItem(TOKEN_KEY) || "";
  const state = {
    posts: [],
    categories: [],
    settings: {},
    overview: null,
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
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401 && !path.endsWith("/login")) {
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
    token = "";
    localStorage.removeItem(TOKEN_KEY);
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
      const data = await api("/api/login", { method: "POST", body: { password } });
      token = data.token;
      localStorage.setItem(TOKEN_KEY, token);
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
    const [ov, postsRes, catsRes, settingsRes] = await Promise.all([
      api("/api/admin/overview"),
      api("/api/admin/posts"),
      api("/api/admin/categories"),
      api("/api/admin/settings"),
    ]);
    state.overview = ov;
    state.posts = postsRes.posts || [];
    state.categories = catsRes.categories || [];
    state.settings = settingsRes.settings || {};
  }

  /* ---------------- Helpers ---------------- */

  const catOf = (slug) => state.categories.find((c) => c.slug === slug) || { name: slug, color: "#1b3a8c" };
  const catBadge = (slug) => {
    const c = catOf(slug);
    return `<span class="badge badge-cat" style="background:${esc(c.color)}">${esc(c.name)}</span>`;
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
      body: `<p style="margin:0;color:var(--muted)">${esc(text)}</p>`,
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
            <div><strong>${posts.length}</strong><span>إجمالي المقالات</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon green">${iconCat}</div>
            <div><strong>${state.categories.length}</strong><span>الأقسام</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon gold">${iconStar}</div>
            <div><strong>${featured}</strong><span>مقالات مميزة</span></div>
          </div>
          <div class="stat-card">
            <div class="stat-icon red">${iconClock}</div>
            <div><strong>${minutes}</strong><span>دقيقة قراءة</span></div>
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
                    <div class="bar-track"><div class="bar-fill" style="width:${Math.round((n / maxCat) * 100)}%;background:${esc(c.color)}"></div></div>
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
                <tr><th>العنوان</th><th>القسم</th><th>التاريخ</th><th>القراءة</th><th>مميز</th><th>إجراءات</th></tr>
              </thead>
              <tbody>
                ${[...state.posts].sort((a, b) => (a.date < b.date ? 1 : -1)).map((p) => `
                  <tr data-slug="${esc(p.slug)}" data-title="${esc(p.title.toLowerCase())}" data-cat="${esc(p.cat)}">
                    <td class="td-title"><a href="#" data-edit="${esc(p.slug)}">${esc(p.title)}</a><span class="td-sub">${esc(p.slug)}</span></td>
                    <td>${catBadge(p.cat)}</td>
                    <td>${fmtDate(p.date)}</td>
                    <td>${p.read} د</td>
                    <td>${p.featured ? `<span class="badge badge-yes">مميز</span>` : `<span class="badge badge-no">عادي</span>`}</td>
                    <td>
                      <div class="td-actions">
                        <button class="btn btn-sm btn-outline" data-edit="${esc(p.slug)}">تعديل</button>
                        <button class="btn btn-sm btn-danger" data-del="${esc(p.slug)}">حذف</button>
                      </div>
                    </td>
                  </tr>`).join("") || `<tr><td colspan="6"><div class="empty"><h3>لا توجد مقالات</h3><p>ابدأ بإضافة أول مقال من زر «مقال جديد».</p></div></td></tr>`}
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
              <input id="pfSlug" required value="${esc(p.slug)}" placeholder="learn-programming" dir="ltr" style="text-align:left" pattern="[a-z0-9][a-z0-9-]{1,80}" />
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
              <span class="hint"><button type="button" class="btn btn-sm btn-outline" id="previewToggle" style="margin-top:6px">معاينة المحتوى</button></span>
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
                <div class="cat-dot" style="background:${esc(c.color)}">${esc(c.name.slice(0, 1))}</div>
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
              <input id="cfSlug" required value="${esc(c.slug)}" dir="ltr" style="text-align:left" placeholder="misc" pattern="[a-z0-9][a-z0-9-]{1,80}" ${isEdit ? "disabled" : ""} />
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
                <input id="sfEmail" type="email" value="${esc(s.email || "")}" dir="ltr" style="text-align:left" />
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
                <input type="password" id="pwNext" required minlength="6" autocomplete="new-password" />
                <span class="hint">6 أحرف على الأقل.</span>
              </div>
              <div class="field">
                <label for="pwConfirm">تأكيد كلمة المرور الجديدة *</label>
                <input type="password" id="pwConfirm" required minlength="6" autocomplete="new-password" />
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="savePass">تحديث كلمة المرور</button>
            </div>
          </form>
        </div>

        <div class="settings-card" style="margin-top:18px">
          <h3 style="margin-bottom:6px">معلومات الجلسة</h3>
          <p style="color:var(--muted);margin:0;font-size:0.9rem">تسجيل الدخول محمي برمز جلسة موقّع ينتهي تلقائيًا بعد 14 يومًا. كلمة المرور تُخزّن مشفّرة (SHA-256 مع ملح عشوائي) في قاعدة البيانات.</p>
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

  /* ---------------- Router ---------------- */

  const PAGES = {
    dashboard: { title: "لوحة المعلومات", render: renderDashboard },
    posts: { title: "المقالات", render: renderPosts },
    categories: { title: "الأقسام", render: renderCategories },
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
      if (token && !$("#appView").hidden) route();
    });

    if (!token) {
      showLogin();
      return;
    }
    enterApp().catch(() => showLogin());
  }

  init();
})();
