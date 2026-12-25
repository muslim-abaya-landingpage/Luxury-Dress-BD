/**
 * Landing Page Manager (admin-landing-pages.html). Owner only; everything goes through POST /api/landing-admin.
 * Product name, price, stock, sizes and colours are never edited here: they come from Product Manager.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var data = { pages: [], products: [], templates: [], former: {} };
  var edit = null; // {page (saved copy or null), product, images: [chosen], extra: [added links], slugTouched, dirty}
  var STATUS = { published: "প্রকাশিত", draft: "ড্রাফট", archived: "আর্কাইভ" };
  var ERRORS = {
    NOT_MIGRATED: "ল্যান্ডিং পেজের ডাটাবেস টেবিল এখনো তৈরি হয়নি। টেবিল বসানোর পর এই পাতা চালু হবে।",
    NOT_CONFIGURED: "এই সাইটে ডাটাবেস যুক্ত নেই।",
    NOT_LOGGED_IN: "লগইনের সময় শেষ। আবার লগইন করুন।",
    OWNER_ONLY: "শুধু মালিকের অ্যাকাউন্ট থেকে ল্যান্ডিং পেজ বদলানো যায়।",
    AUTH_UNAVAILABLE: "লগইন যাচাই করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    CATALOG_UNAVAILABLE: "পণ্যের তালিকা পড়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    CONFLICT: "পেজটি এর মধ্যে অন্য কোথাও বদলানো হয়েছে। ফিরে গিয়ে আবার খুলুন, তারপর সেভ করুন।",
    SLUG_TAKEN: "এই ঠিকানা আরেকটি পেজ ব্যবহার করছে বা আগে করেছে। অন্য ঠিকানা দিন।",
    BAD_SLUG: "ঠিকানায় অন্তত ২টি ইংরেজি অক্ষর বা সংখ্যা দিন।",
    BAD_NAME: "পেজের নাম লিখুন।",
    BAD_IMAGE: "ছবির লিংক https:// দিয়ে শুরু হতে হবে।",
    TOO_MANY_IMAGES: "সর্বোচ্চ ১২টি ছবি দেওয়া যায়।",
    PRODUCT_NOT_FOUND: "এই পণ্যটি আর নেই। অন্য পণ্য দিয়ে নতুন পেজ বানান।",
    PRODUCT_NOT_PUBLISHED: "পণ্যটি এখন ওয়েবসাইটে প্রকাশিত নেই। আগে Product Manager থেকে পণ্যটি প্রকাশ করুন।",
    BAD_STATUS: "পেজের অবস্থা এর মধ্যে বদলে গেছে। তালিকা আবার লোড করুন।",
    PAGE_NOT_FOUND: "পেজটি আর নেই। তালিকা আবার লোড করুন।"
  };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function price(p) { return p.minPrice !== p.maxPrice ? "৳" + p.minPrice + " – ৳" + p.maxPrice : "৳" + p.price; }
  function pageUrl(slug) { return location.origin + "/lp/" + slug; }
  function slugify(s) { return String(s || "").normalize("NFKD").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, ""); }

  function api(action, body) {
    var s = window.MaAdmin.getSession();
    return fetch("/api/landing-admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ Token: s && s.token, action: action }, body || {}))
    }).then(function (r) { return r.json(); }, function () { throw new Error("ইন্টারনেট সংযোগ পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।"); }).then(function (res) {
      if (!res.ok) throw new Error(ERRORS[res.error] || "কাজটি হয়নি (" + res.error + ")। আবার চেষ্টা করুন।");
      return res;
    }, function (e) { throw /সংযোগ/.test(e.message) ? e : new Error("সার্ভার থেকে ঠিক উত্তর আসেনি। আবার চেষ্টা করুন।"); });
  }

  function notice(text, bad) {
    var n = $("lpNotice");
    n.hidden = !text; n.textContent = text || ""; n.className = "adm-panel lp-notice " + (bad ? "is-bad" : "is-ok");
    if (text) n.scrollIntoView({ block: "nearest" });
  }
  function show(view) { ["lpListView", "lpPickView", "lpEditView"].forEach(function (id) { $(id).hidden = id !== view; }); window.scrollTo(0, 0); }
  function productOf(id) {
    var find = function (x) { return data.products.filter(function (p) { return p.id === x; })[0]; };
    return find(id) || find(data.former[id]) || null;
  }

  /* ---------- List ---------- */
  function paintList() {
    var live = data.pages.filter(function (p) { return p.status !== "archived"; });
    var count = function (s) { return data.pages.filter(function (p) { return p.status === s; }).length; };
    $("lpTotal").textContent = live.length; $("lpPublished").textContent = count("published"); $("lpDraft").textContent = count("draft");
    var r = data.results, t = r && r.total;
    $("lpVisitors").textContent = t ? t.visitors.toLocaleString("en-US") : "—"; $("lpOrders").textContent = t ? t.orders.toLocaleString("en-US") : "—"; $("lpRate").textContent = t ? rate(t) : "—";
    var q = $("lpSearch").value.trim().toLowerCase(), f = $("lpFilter").value;
    var rows = data.pages.filter(function (p) {
      var product = productOf(p.productId);
      return (f ? p.status === f : p.status !== "archived") && (!q || (p.name + " " + p.slug + " " + (product ? product.name : "")).toLowerCase().indexOf(q) >= 0);
    });
    $("lpList").innerHTML = rows.map(rowHtml).join("") || '<p class="adm-empty">' + (data.pages.length ? "এই খোঁজে কোনো পেজ মেলেনি।" : "এখনো কোনো ল্যান্ডিং পেজ নেই। উপরের বোতাম থেকে প্রথমটি বানান।") + "</p>";
  }
  function rate(x) { return x.visitors ? (x.orders / x.visitors * 100).toFixed(1) + "%" : "—"; }
  function figures(p) {
    if (!data.results) return "";
    var r = data.results.pages[p.id] || { visitors: 0, orders: 0 };
    return "<p>ভিজিটর " + r.visitors + " · অর্ডার " + r.orders + " · কনভার্সন " + rate(r) + "</p>";
  }
  function rowHtml(p) {
    var product = productOf(p.productId), b = function (act, label, cls) { return '<button type="button" class="adm-btn adm-btn-secondary ' + (cls || "") + '" data-act="' + act + '">' + label + "</button>"; };
    var warn = !product ? "পণ্যটি আর নেই, তাই পেজটি খুলবে না।" : !product.published ? "পণ্যটি এখন প্রকাশিত নেই, তাই পেজটি খুলবে না।" : !product.inStock ? "পণ্যটির স্টক শেষ।" : "";
    var buttons = p.status === "archived" ? b("restore", "ড্রাফটে ফেরান") + b("delete", "মুছুন", "is-danger")
      : b("edit", "এডিট") + (p.status === "published" ? '<a class="adm-btn adm-btn-secondary" target="_blank" rel="noopener" href="/lp/' + esc(p.slug) + '">দেখুন</a>' + b("copy", "লিংক কপি") + b("unpublish", "অফলাইন করুন") : b("publish", "প্রকাশ করুন")) +
        b("duplicate", "ডুপ্লিকেট") + b("archive", "আর্কাইভ") + (p.status === "draft" ? b("delete", "মুছুন", "is-danger") : "");
    return '<article class="lp-row" data-id="' + esc(p.id) + '">' + (product && product.image ? '<img src="' + esc(product.image) + '" alt="" loading="lazy">' : '<span class="lp-noimg"></span>') +
      "<div><h3>" + esc(p.name) + ' <span class="lp-status ' + p.status + '">' + STATUS[p.status] + "</span></h3><p>/lp/" + esc(p.slug) + "</p><p>" + (product ? esc(product.name) + " · " + price(product) : "") + "</p>" + figures(p) +
      (warn ? '<p class="is-warn">' + warn + "</p>" : "") + '</div><div class="lp-buttons">' + buttons + "</div></article>";
  }
  function load() {
    return api("list").then(function (res) { data = res; notice(""); paintList(); }).catch(function (e) {
      notice(e.message, true);
      if (!data.pages.length) $("lpList").innerHTML = "";
    });
  }
  function keep(page) {
    data.pages = [page].concat(data.pages.filter(function (p) { return p.id !== page.id; }));
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return Promise.reject(new Error("no clipboard"));
  }
  var ASK = {
    unpublish: "পেজটি অফলাইন করবেন? চলমান বিজ্ঞাপন থেকে কেউ এলে পেজটি পাবেন না।",
    archive: "পেজটি আর্কাইভ করবেন? প্রকাশিত থাকলে অফলাইন হয়ে যাবে।",
    "delete": "পেজটি মুছে ফেলবেন? এটি আর ফেরানো যাবে না। পণ্য ও অর্ডারে কোনো প্রভাব পড়বে না।"
  };
  var DONE = { publish: "পেজটি প্রকাশিত হয়েছে।", unpublish: "পেজটি এখন অফলাইন।", archive: "পেজটি আর্কাইভে গেছে।", restore: "পেজটি ড্রাফটে ফিরেছে।", duplicate: "কপি তৈরি হয়েছে, ড্রাফট হিসেবে আছে।", "delete": "পেজটি মুছে ফেলা হয়েছে।" };
  $("lpList").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var id = btn.closest("[data-id]").getAttribute("data-id"), act = btn.getAttribute("data-act");
    var page = data.pages.filter(function (p) { return p.id === id; })[0];
    if (act === "edit") return openEditor(page, productOf(page.productId));
    if (act === "copy") return copy(pageUrl(page.slug)).then(function () { notice("লিংক কপি হয়েছে: " + pageUrl(page.slug)); }, function () { notice("কপি করা যায়নি। লিংক: " + pageUrl(page.slug), true); });
    if (ASK[act] && !window.confirm(ASK[act])) return;
    btn.disabled = true;
    api(act, { id: id }).then(function (res) {
      if (res.page) keep(res.page); else data.pages = data.pages.filter(function (p) { return p.id !== id; });
      paintList(); notice(DONE[act]);
    }).catch(function (err) { btn.disabled = false; notice(err.message, true); });
  });
  $("lpSearch").addEventListener("input", paintList);
  $("lpFilter").addEventListener("change", paintList);

  /* ---------- Pick a product ---------- */
  function paintPick() {
    var words = $("lpPickSearch").value.trim().toLowerCase().split(/\s+/);
    var rows = data.products.filter(function (p) { var t = (p.name + " " + p.id + " " + p.category).toLowerCase(); return p.published && words.every(function (w) { return t.indexOf(w) >= 0; }); });
    $("lpPick").innerHTML = rows.map(function (p) {
      return '<button type="button" data-id="' + esc(p.id) + '">' + (p.image ? '<img src="' + esc(p.image) + '" alt="" loading="lazy">' : '<i class="lp-noimg"></i>') + "<b>" + esc(p.name) + "</b><span>" + price(p) + (p.inStock ? "" : " · স্টক শেষ") + "</span></button>";
    }).join("") || '<p class="adm-empty">এই নামে কোনো প্রকাশিত পণ্য নেই।</p>';
  }
  function pick() { notice(""); $("lpPickSearch").value = ""; paintPick(); show("lpPickView"); $("lpPickSearch").focus(); }
  $("lpNew").addEventListener("click", function () { wanted = ""; pick(); });
  $("lpPickSearch").addEventListener("input", paintPick);
  $("lpPick").addEventListener("click", function (e) { var b = e.target.closest("[data-id]"); if (b) openEditor(null, productOf(b.getAttribute("data-id"))); });

  /* ---------- Editor ---------- */
  var FIELDS = { lpTitle: "title", lpOffer: "offer", lpSubtitle: "subtitle", lpDescription: "description", lpSeoTitle: "seoTitle", lpSeoDescription: "seoDescription" };
  var wanted = new URLSearchParams(location.search).get("template") || "";
  function templateNote() {
    var t = data.templates.filter(function (x) { return x.id === $("lpTemplate").value; })[0];
    $("lpTemplateNote").textContent = t ? t.note : "";
  }
  function openEditor(page, product) {
    if (!product) return notice(ERRORS.PRODUCT_NOT_FOUND, true);
    notice("");
    var o = page ? page.overrides : {};
    edit = { page: page, product: product, images: (o.images || []).slice(), extra: (o.images || []).filter(function (u) { return product.images.indexOf(u) < 0; }), slugTouched: !!page, dirty: !page };
    $("lpName").value = page ? page.name : product.name;
    $("lpSlug").value = page ? page.slug : slugify(product.name) || slugify(product.id);
    $("lpTemplate").innerHTML = data.templates.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>"; }).join("");
    // A new page starts with the template picked on the templates page, or the one made for this kind of product.
    var fit = data.templates.filter(function (t) { return t.id === wanted; })[0] || data.templates.filter(function (t) { return t.fits && t.fits === product.kind; })[0];
    $("lpTemplate").value = page ? page.template : (fit || data.templates[0]).id;
    templateNote();
    Object.keys(FIELDS).forEach(function (id) { $(id).value = o[FIELDS[id]] || ""; });
    $("lpTitle").placeholder = product.name;
    $("lpNoindex").checked = o.noindex === true;
    $("lpImageUrl").value = "";
    $("lpProduct").innerHTML = (product.image ? '<img src="' + esc(product.image) + '" alt="">' : "") + "<div><b>" + esc(product.name) + "</b>" + price(product) + (product.inStock ? " · স্টক আছে" : " · স্টক শেষ") + "</div>";
    paintImages(); paintState(); saveNote(""); show("lpEditView"); preview();
  }
  function paintState() {
    var p = edit.page;
    $("lpEditTitle").textContent = p ? p.name : "নতুন ল্যান্ডিং পেজ";
    $("lpEditStatus").className = "lp-status " + (p ? p.status : ""); $("lpEditStatus").textContent = p ? STATUS[p.status] : "সেভ হয়নি";
    var live = p && p.status === "published";
    $("lpSave").hidden = !!live;
    $("lpPublish").textContent = live ? "পরিবর্তন প্রকাশ করুন" : "প্রকাশ করুন";
  }
  function paintImages() {
    $("lpImages").innerHTML = edit.product.images.concat(edit.extra).map(function (u) {
      var n = edit.images.indexOf(u);
      return '<button type="button" data-src="' + esc(u) + '" aria-pressed="' + (n >= 0) + '" aria-label="ছবি ' + (n >= 0 ? "বাছাই করা, ক্রম " + (n + 1) : "বাছুন") + '"><img src="' + esc(u) + '" alt="" loading="lazy">' + (n >= 0 ? "<i>" + (n + 1) + "</i>" : "") + "</button>";
    }).join("");
  }
  function saveNote(text, bad) { $("lpSaveNote").textContent = text; $("lpSaveNote").className = bad ? "is-bad" : ""; }
  function overrides() {
    var o = {};
    Object.keys(FIELDS).forEach(function (id) { if ($(id).value.trim()) o[FIELDS[id]] = $(id).value; });
    if (edit.images.length) o.images = edit.images;
    if ($("lpNoindex").checked) o.noindex = true;
    return o;
  }
  var timer = null, previewRun = 0;
  function preview() {
    clearTimeout(timer);
    var run = ++previewRun;
    api("preview", { productId: edit.product.id, slug: $("lpSlug").value, template: $("lpTemplate").value, overrides: overrides() }).then(function (res) {
      if (run === previewRun) $("lpFrame").srcdoc = res.html;
    }).catch(function (e) { if (run === previewRun) saveNote(e.message, true); });
  }
  function changed(e) {
    if (e && e.target && e.target.id === "lpImageUrl") return;
    if (e && e.target && e.target.id === "lpSlug") edit.slugTouched = true;
    edit.dirty = true; saveNote("সেভ হয়নি");
    clearTimeout(timer); timer = setTimeout(preview, 700);
  }
  $("lpForm").addEventListener("input", changed);
  $("lpTemplate").addEventListener("change", templateNote);
  $("lpForm").addEventListener("submit", function (e) { e.preventDefault(); });
  $("lpImages").addEventListener("click", function (e) {
    var b = e.target.closest("[data-src]");
    if (!b) return;
    var u = b.getAttribute("data-src"), n = edit.images.indexOf(u);
    if (n >= 0) edit.images.splice(n, 1); else if (edit.images.length >= 12) return saveNote(ERRORS.TOO_MANY_IMAGES, true); else edit.images.push(u);
    paintImages(); changed();
  });
  $("lpImageAdd").addEventListener("click", function () {
    var u = $("lpImageUrl").value.trim();
    if (!/^https:\/\/\S+$/i.test(u)) return saveNote(ERRORS.BAD_IMAGE, true);
    if (edit.images.length >= 12) return saveNote(ERRORS.TOO_MANY_IMAGES, true);
    if (edit.product.images.concat(edit.extra).indexOf(u) < 0) edit.extra.push(u);
    if (edit.images.indexOf(u) < 0) edit.images.push(u);
    $("lpImageUrl").value = ""; paintImages(); changed();
  });

  function save(publish) {
    var buttons = [$("lpSave"), $("lpPublish")], mine = edit;
    var busy = function (on) { buttons.forEach(function (b) { b.disabled = on; }); };
    var body = { name: $("lpName").value, template: $("lpTemplate").value, overrides: overrides() };
    if (edit.slugTouched) body.slug = $("lpSlug").value;
    if (edit.page) { body.id = edit.page.id; body.version = edit.page.version; } else body.productId = edit.product.id;
    busy(true); saveNote("সেভ হচ্ছে…");
    var step = mine.page && !mine.dirty ? Promise.resolve({ page: mine.page }) : api(mine.page ? "update" : "create", body);
    return step.then(function (res) {
      // Kept at once: if publishing fails next, a retry updates this page instead of making a second one.
      mine.page = res.page; mine.dirty = false; mine.slugTouched = true; keep(res.page);
      $("lpSlug").value = res.page.slug;
      return publish && res.page.status !== "published" ? api("publish", { id: res.page.id }) : res;
    }).then(function (res) {
      mine.page = res.page; keep(res.page); paintList(); paintState();
      if (publish) { show("lpListView"); notice("পেজটি প্রকাশিত হয়েছে: " + pageUrl(res.page.slug)); }
      else saveNote("সেভ হয়েছে।");
    }).catch(function (e) { paintState(); saveNote(e.message, true); }).then(function () { busy(false); });
  }
  $("lpSave").addEventListener("click", function () { save(false); });
  $("lpPublish").addEventListener("click", function () { save(true); });

  function device(mobile) {
    $("lpFrameBox").classList.toggle("is-mobile", mobile);
    $("lpMobile").setAttribute("aria-pressed", String(mobile)); $("lpDesktop").setAttribute("aria-pressed", String(!mobile));
    var f = $("lpFrame"), box = $("lpFrameBox"), scale = mobile ? 1 : Math.min(1, box.clientWidth / 1200);
    f.style.width = scale < 1 ? "1200px" : ""; f.style.height = scale < 1 ? box.clientHeight / scale + "px" : ""; f.style.transform = scale < 1 ? "scale(" + scale + ")" : "";
  }
  $("lpMobile").addEventListener("click", function () { device(true); });
  $("lpDesktop").addEventListener("click", function () { device(false); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-back]"), function (b) {
    b.addEventListener("click", function () {
      if (edit && edit.dirty && !$("lpEditView").hidden && !window.confirm("সেভ না করা লেখা হারিয়ে যাবে। ফিরে যাবেন?")) return;
      edit = null; paintList(); show("lpListView");
    });
  });
  window.addEventListener("beforeunload", function (e) { if (edit && edit.dirty) e.preventDefault(); });

  window.MaAdminShell.start(function () {
    if (edit) return;
    load().then(function () { if (wanted && data.templates.some(function (t) { return t.id === wanted; })) pick(); });
  });
})();
