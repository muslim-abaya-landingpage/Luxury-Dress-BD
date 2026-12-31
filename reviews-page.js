/* reviews-page.js — /reviews: approved customer reviews and looks (/api/community?reviews=1) and the store's real chat
   screenshots (customer-reviews.js). Every number on the page is counted from these; nothing is a sample.
   "Shop" opens the product the review is about, in the same side bar as the community feed (support-chat.js). */
(function (g) {
  "use strict";
  var doc = g.document, STEP = 12;
  if (!doc.getElementById("maReviewsPage")) return;
  function $(id) { return doc.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { u = String(u || ""); return /^(https:\/\/|\/(?!\/))/.test(u) ? u : ""; }
  function money(n) { n = Number(n) || 0; return n > 0 ? "৳" + Math.round(n).toLocaleString("en-US") : ""; }
  var all = [], shown = [], limit = STEP, filter = "all", query = "", stats = null, at = 0, back = null, failed = false;

  /* ---------------- data ---------------- */
  function catalog(id) {
    var cats = g.CATEGORY_PRODUCTS || {}, hit = null;
    Object.keys(cats).some(function (k) { return (cats[k] || []).some(function (p) { if (p && String(p.id) === String(id)) hit = p; return !!hit; }); });
    return hit;
  }
  function photoUrl(u) { return safeUrl(u && g.maCatalog && typeof g.maCatalog.resolveImageUrl === "function" ? g.maCatalog.resolveImageUrl(u) || u : u); }
  function section(key) {
    var hit = (g.CATALOG_SECTIONS || []).filter(function (s) { return s && s.key === key; })[0];
    return hit ? String(hit.menu || hit.key) : "";
  }
  function fromPost(p) {
    var now = p.product && p.product.id ? catalog(p.product.id) : null;
    return { id: p.id, name: p.name || "ক্রেতা", text: p.body || "", photo: safeUrl((p.photos || [])[0]), photos: (p.photos || []).map(safeUrl).filter(Boolean), video: safeUrl(p.video),
      verified: !!p.verified, rating: Number(p.rating) || 0, size: p.size || "", at: p.createdAt, cat: now ? String(now.category || "") : "",
      product: now ? { id: now.id, name: now.name, price: now.price, image: photoUrl(now.imageCard || now.image), look: p.product.image || "" } : null };
  }
  function fromChat(c, i) {
    return { id: "chat-" + (i + 1), name: c.platform + " চ্যাট", text: c.text, photo: "/" + c.image, photos: ["/" + c.image], chat: c.platform, w: c.w, h: c.h, cat: "", product: null };
  }
  function loadAll(cursor, got) {
    return fetch("/api/community?reviews=1" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) throw new Error("feed");
      if (j.stats) stats = j.stats;
      got = got.concat(j.posts || []);
      return j.next && got.length < 600 ? loadAll(j.next, got) : got;
    });
  }

  /* ---------------- page ---------------- */
  function match(r) {
    if (filter === "photo" && (r.chat || !(r.photo || r.video))) return false;
    if (filter === "verified" && !r.verified) return false;
    if (filter === "chat" && !r.chat) return false;
    if (filter.indexOf("cat:") === 0 && r.cat !== filter.slice(4)) return false;
    return !query || (r.name + " " + r.text + " " + (r.product ? r.product.name : "") + " " + (r.size || "")).toLowerCase().indexOf(query) !== -1;
  }
  function stars(n) { return n > 0 ? '<span class="rv-stars" aria-label="' + n + ' / 5">' + "★★★★★".slice(0, Math.round(n)) + " <b>" + n.toFixed(1) + "</b></span>" : ""; }
  function shopHtml(r) {
    if (!r.product) return "";
    return '<div class="rv-shop">' + (r.product.image ? '<img src="' + esc(r.product.image) + '" alt="" loading="lazy">' : "") + '<span><strong>' + esc(r.product.name) + "</strong><small>" + esc(money(r.product.price)) + "</small></span>" +
      '<a href="/product/' + encodeURIComponent(r.product.id) + '" data-rv-shop="' + esc(r.product.id) + '" data-image="' + esc(r.product.look) + '">Shop</a></div>';
  }
  function whoHtml(r) {
    return '<div class="rv-who"><i aria-hidden="true">' + esc(r.name.trim().charAt(0).toUpperCase()) + "</i><span><strong>" + esc(r.name) + "</strong><small>" +
      (r.chat ? "ক্রেতার আসল চ্যাট, নাম গোপন রাখা" : r.verified ? "ডেলিভারি পাওয়া ক্রেতা" : "ক্রেতা") + (r.size ? " · Size " + esc(r.size) : "") + "</small></span>" + (r.verified ? '<em class="rv-ver">✓ যাচাইকৃত</em>' : "") + "</div>";
  }
  function card(r, i) {
    var tag = r.chat || section(r.cat);
    return '<article class="rv-card' + (r.chat ? " is-chat" : "") + '">' +
      (r.photo || r.video ? '<button type="button" class="rv-photo" data-rv-open="' + i + '" aria-label="পুরো রিভিউ দেখুন">' + (tag ? "<span>" + esc(tag) + "</span>" : "") +
        (r.photo ? '<img src="' + esc(r.photo) + '" alt="' + esc((r.product ? r.product.name + " — " : "") + r.name) + '" loading="lazy" decoding="async">' : '<video src="' + esc(r.video) + '#t=0.1" muted playsinline preload="metadata"></video>') + "</button>" : "") +
      '<div class="rv-body">' + whoHtml(r) + stars(r.rating) + (r.text ? '<button type="button" class="rv-text" data-rv-open="' + i + '">“' + esc(r.text) + "”</button>" : "") + "</div>" + shopHtml(r) + "</article>";
  }
  function render() {
    shown = all.filter(match);
    $("rvGrid").innerHTML = shown.slice(0, limit).map(card).join("");
    $("rvMore").hidden = shown.length <= limit;
    $("rvCount").textContent = (shown.length ? shown.length + "টি রিভিউ" : "এই বাছাইয়ে কোনো রিভিউ নেই।") + (failed ? " · নতুন রিভিউগুলো এখন আনা যায়নি, একটু পরে আবার দেখুন।" : "");
  }
  function chips() {
    var cats = {}, list = [["all", "All reviews", all.length]];
    all.forEach(function (r) { if (section(r.cat)) cats[r.cat] = (cats[r.cat] || 0) + 1; });
    Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).forEach(function (k) { list.push(["cat:" + k, section(k), cats[k]]); });
    function count(f) { return all.filter(f).length; }
    list.push(["photo", "Photos", count(function (r) { return !r.chat && (r.photo || r.video); })], ["verified", "Verified buyers", count(function (r) { return r.verified; })], ["chat", "Chat", count(function (r) { return r.chat; })]);
    $("rvChips").innerHTML = list.filter(function (c) { return c[2] > 0; }).map(function (c) { return '<button type="button" data-rv-filter="' + esc(c[0]) + '" aria-pressed="' + (c[0] === filter) + '">' + esc(c[1]) + " (" + c[2] + ")</button>"; }).join("");
  }
  function boxes() {
    var s = stats || {}, list = [[s.rated ? s.average.toFixed(1) + " / 5" : "", s.rated + "টি রেটিংয়ের গড়"], [s.photos || "", "ক্রেতার ছবি ও ভিডিও"], [s.verified || "", "যাচাইকৃত ক্রেতা"], [all.length || "", "মোট রিভিউ"]];
    list = list.filter(function (b) { return b[0]; });
    if (list.length < 2) list = []; // one lonely total says nothing the filter row does not
    $("rvStats").innerHTML = list.map(function (b) { return "<div><strong>" + esc(b[0]) + "</strong><span>" + esc(b[1]) + "</span></div>"; }).join("");
  }

  /* ---------------- full review ---------------- */
  function open(i) {
    var r = shown[i], pop = $("rvPop");
    if (!r) return;
    at = i;
    if (pop.hidden) back = doc.activeElement;
    pop.innerHTML = '<div class="rv-pop-back" data-rv-close="1"></div><div class="rv-pop-card' + (r.photo || r.video ? "" : " is-text") + '">' +
      (r.video ? '<video class="rv-pop-photo" src="' + esc(r.video) + '" controls playsinline></video>' : r.photo ? '<div class="rv-pop-photo">' + r.photos.map(function (u) { return '<img src="' + esc(u) + '" alt="">'; }).join("") + "</div>" : "") +
      '<div class="rv-pop-main"><button type="button" class="rv-x" data-rv-close="1" aria-label="বন্ধ করুন">×</button>' + whoHtml(r) + stars(r.rating) + '<p class="rv-full">' + esc(r.text) + "</p>" + shopHtml(r) +
      '<div class="rv-nav"><small>' + (i + 1) + " / " + shown.length + '</small><button type="button" data-rv-go="-1"' + (i ? "" : " disabled") + '>‹ Prev</button><button type="button" data-rv-go="1"' + (i < shown.length - 1 ? "" : " disabled") + ">Next ›</button></div></div></div>";
    pop.hidden = false; doc.body.style.overflow = "hidden";
    pop.querySelector(".rv-x").focus();
  }
  function close() { $("rvPop").hidden = true; $("rvPop").innerHTML = ""; doc.body.style.overflow = ""; if (back && back.focus) back.focus(); }
  function shop(a) {
    var info = { id: a.getAttribute("data-rv-shop"), image: a.getAttribute("data-image") }, tries = 0;
    if (!$("rvPop").hidden) close();
    if (typeof g.maOpenShopLook !== "function" && g.maLoadSupportChat) g.maLoadSupportChat();
    (function go() {
      if (typeof g.maOpenShopLook === "function" || ++tries > 50) { if (!(g.maOpenShopLook && g.maOpenShopLook(info))) g.location.href = a.href; return; }
      setTimeout(go, 100);
    })();
  }

  doc.addEventListener("click", function (ev) {
    var t = ev.target.closest && ev.target.closest("[data-rv-open],[data-rv-filter],[data-rv-close],[data-rv-go],[data-rv-shop],#rvMore");
    if (!t) return;
    if (t.hasAttribute("data-rv-shop")) { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); shop(t); }
    else if (t.hasAttribute("data-rv-open")) open(parseInt(t.getAttribute("data-rv-open"), 10));
    else if (t.hasAttribute("data-rv-close")) close();
    else if (t.hasAttribute("data-rv-go")) open(at + parseInt(t.getAttribute("data-rv-go"), 10));
    else if (t.hasAttribute("data-rv-filter")) { filter = t.getAttribute("data-rv-filter"); limit = STEP; chips(); render(); }
    else { limit += STEP; render(); }
  });
  doc.addEventListener("keydown", function (ev) {
    if ($("rvPop").hidden) return;
    if (ev.key === "Escape") close();
    if (ev.key === "ArrowRight" && at < shown.length - 1) open(at + 1);
    if (ev.key === "ArrowLeft" && at > 0) open(at - 1);
  });
  $("rvSearch").addEventListener("submit", function (ev) { ev.preventDefault(); });
  $("rvSearch").addEventListener("input", function (ev) { query = ev.target.value.trim().toLowerCase(); limit = STEP; render(); });

  loadAll("", []).catch(function () { failed = true; return []; }).then(function (posts) {
    all = posts.map(fromPost).concat((g.MA_CHAT_REVIEWS || []).map(fromChat));
    boxes(); chips(); render();
  });
})(window);
