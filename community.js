/* community.js — /community: customer posts (outfit reviews, styling looks, polls, questions) from /api/community.
   Every view opens without signing in. Sending a post, reactions, votes, comments and saving need the customer
   account (same as checkout): a small box asks for it, and what was written is kept for after sign-in. New posts are published after the owner approves them in Admin → Community. All counts are real. */
(function (g) {
  "use strict";
  var doc = g.document;
  var root = doc.getElementById("maCommunity");
  if (!root) return;
  var auth = g.MaAuth || null;
  var API = "/api/community";
  var REACT = { love: "❤️", dua: "🤲", like: "👍" };
  var KIND_LABEL = { review: "আউটফিট রিভিউ", look: "স্টাইলিং লুক", poll: "পোল", question: "প্রশ্ন" };
  var ERR = {
    AUTH_REQUIRED: "আগে লগইন করুন।", EMPTY: "কিছু লিখুন বা ছবি দিন।", POLL_OPTIONS: "পোলে অন্তত ২টা অপশন দিন।",
    PHOTO_REQUIRED: "স্টাইলিং লুকে অন্তত একটা ছবি বা ভিডিও দিন।", TOO_MANY: "অনেকবার পোস্ট/মন্তব্য হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।",
    NOT_FOUND: "পোস্টটি পাওয়া যায়নি।"
  };

  var state = { view: "feed", media: "any", mode: "grid", tag: "", notes: [], nf: "all", tab: "all", q: "", next: "", total: 0, posts: [], mine: { reactions: {}, votes: {}, saved: {} }, byId: {}, detail: null };
  function $(id) { return doc.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function href(r) { return typeof g.siteHref === "function" ? g.siteHref(r) : r; }
  function session() { return auth && auth.getSession ? auth.getSession() : null; }
  function token() { var s = session(); return s && s.token; }
  function signinHref(next) { return "/signin?next=" + encodeURIComponent(next || "/community"); }
  /* Signed out: a small box asks for sign-in; the page stays where it is. "next" is where sign-in returns to. */
  var askFrom = null;
  function requireLogin(why, next) {
    if (token()) return true;
    $("cfAskWhy").textContent = why || "এই কাজটির জন্য একবার লগইন করতে হবে।";
    $("cfAskGo").href = signinHref(next);
    askFrom = doc.activeElement;
    $("cfAsk").hidden = false; doc.body.classList.add("cf-lock");
    $("cfAskGo").focus();
    return false;
  }
  function closeAsk() {
    $("cfAsk").hidden = true;
    if ($("cfComposer").hidden && $("cfDetail").hidden && $("cfNotify").hidden) doc.body.classList.remove("cf-lock");
    if (askFrom && askFrom.focus) askFrom.focus();
  }
  function postPath(id) { return "/community?post=" + encodeURIComponent(id); }
  /* What was being written, kept in this tab only while the visitor signs in. */
  var DRAFT = "ma_cf_draft";
  function putDraft(d) { try { g.sessionStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {} }
  function takeDraft() { try { var d = JSON.parse(g.sessionStorage.getItem(DRAFT) || "null"); g.sessionStorage.removeItem(DRAFT); return d; } catch (e) { return null; } }
  function initial(name) { var t = String(name || "?").trim(); return esc(t ? t.charAt(0).toUpperCase() : "?"); }
  function ago(ms) {
    if (!ms) return "";
    var s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + " মিনিট আগে";
    if (s < 86400) return Math.round(s / 3600) + " ঘণ্টা আগে";
    if (s < 172800) return "গতকাল";
    if (s < 30 * 86400) return Math.round(s / 86400) + " দিন আগে";
    return new Date(ms).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  function money(n) { n = Number(n) || 0; return n > 0 ? "৳" + Math.round(n).toLocaleString("en-US") : ""; }

  function api(body) {
    body.token = token();
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.error === "AUTH_REQUIRED") {
          if (auth && auth.logout) auth.logout();
          // an expired sign-in found while only reading stays quiet
          if (body.action === "create") askForPost();
          else if (/^(react|vote|save|unsave|comment)$/.test(body.action)) requireLogin("", postPath(body.postId));
        }
        return j || { ok: false };
      });
  }

  /* ---------------- rendering ---------------- */
  function photosHtml(p, big) {
    var ph = p.photos || [];
    if (!ph.length) return "";
    var n = Math.min(ph.length, 5);
    return '<div class="cf-photos cf-photos-' + (big ? 1 : Math.min(n, 3)) + '">' + ph.slice(0, big ? 5 : 3).map(function (u, i) {
      var more = !big && i === 2 && ph.length > 3 ? '<span class="cf-photos-more">+' + (ph.length - 3) + "</span>" : "";
      return '<button type="button" class="cf-photo" data-cf-zoom="' + esc(u) + '" aria-label="ছবি বড় করে দেখুন">' +
        '<img src="' + esc(u) + '" alt="' + esc((p.product && p.product.name) || KIND_LABEL[p.kind] || "ক্রেতার ছবি") + " — ছবি " + (i + 1) + '" loading="lazy" decoding="async">' + more + "</button>";
    }).join("") + "</div>";
  }
  /* Post text with tappable #hashtags. */
  function textHtml(s) {
    return esc(s).replace(/(^|[\s(])(#[\p{L}\p{M}\p{N}_]{2,40})/gu, function (m, pre, tag) { return pre + '<button type="button" class="cf-hash" data-cf-tag="' + tag + '">' + tag + "</button>"; });
  }
  function videoHtml(p) {
    return p.video ? '<video class="cf-video" src="' + esc(p.video) + '" controls playsinline preload="metadata"' + (p.photos && p.photos[0] ? ' poster="' + esc(p.photos[0]) + '"' : "") + "></video>" : "";
  }
  function tile(p) {
    state.byId[p.id] = p;
    var many = (p.photos || []).length > 1;
    return '<button type="button" class="cf-tile" data-cf-open="' + esc(p.id) + '" aria-label="' + esc((p.name || "ক্রেতা") + "-এর পোস্ট") + '">' +
      (p.photos && p.photos[0] ? '<img src="' + esc(p.photos[0]) + '" alt="" loading="lazy" decoding="async">' : '<video src="' + esc(p.video) + '#t=0.1" muted playsinline preload="metadata"></video>') +
      (p.video ? '<i class="cf-tile-mark">▶</i>' : many ? '<i class="cf-tile-mark">❐</i>' : "") +
      '<span class="cf-tile-n">♥ ' + (p.reactionTotal || 0) + " &nbsp; 💬 " + (p.comments || 0) + "</span></button>";
  }
  function pollHtml(p) {
    if (p.kind !== "poll") return "";
    var votes = p.votes || [];
    var total = votes.reduce(function (a, b) { return a + (b || 0); }, 0);
    var mine = state.mine.votes[p.id];
    return '<div class="cf-poll">' + (p.poll || []).map(function (o, i) {
      var pct = total ? Math.round(((votes[i] || 0) / total) * 100) : 0;
      return '<button type="button" class="cf-poll-opt' + (mine === i ? " is-mine" : "") + '" data-cf-vote="' + i + '" data-id="' + esc(p.id) + '">' +
        '<span class="cf-poll-bar" style="width:' + pct + '%"></span><span class="cf-poll-txt">' + (mine === i ? "✓ " : "") + esc(o) + "</span>" +
        '<span class="cf-poll-pct">' + (total ? pct + "%" : "") + "</span></button>";
    }).join("") + '<p class="cf-poll-total">' + total + " ভোট</p></div>";
  }
  function catalogById(id) {
    var cats = g.CATEGORY_PRODUCTS || {}, hit = null;
    Object.keys(cats).some(function (k) { return (cats[k] || []).some(function (x) { if (x && String(x.id) === String(id)) hit = x; return !!hit; }); });
    return hit;
  }
  function photoUrl(u) { return u && g.maCatalog && typeof g.maCatalog.resolveImageUrl === "function" ? g.maCatalog.resolveImageUrl(u) || u : u; }
  /* "Shop": the tagged product opens in a side bar with its own colours and sizes (support-chat.js, the shop's
     product popup). If that cannot open, the product page opens instead. */
  function shopLook(btn) {
    var info = { id: btn.getAttribute("data-cf-shop"), image: btn.getAttribute("data-image") }, tries = 0;
    btn.setAttribute("aria-busy", "true");
    if (typeof g.maOpenShopLook !== "function" && g.maLoadSupportChat) g.maLoadSupportChat();
    (function go() {
      if (typeof g.maOpenShopLook === "function" || ++tries > 50) {
        btn.removeAttribute("aria-busy");
        if (!(g.maOpenShopLook && g.maOpenShopLook(info))) g.location.href = btn.href;
        return;
      }
      setTimeout(go, 100);
    })();
  }
  function productHtml(p, big) {
    var pr = p.product;
    if (!pr || !pr.id) return "";
    var link = href("/product/" + encodeURIComponent(pr.id));
    var now = catalogById(pr.id); // today's name and price; the post keeps only what they were when it was written
    var img = photoUrl(pr.image || (now && (now.imageCard || now.image)) || "");
    if (now) pr = { id: pr.id, name: now.name, price: now.price, image: pr.image };
    return '<div class="cf-shop' + (big ? " is-big" : "") + '">' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : "") +
      '<span class="cf-shop-txt"><small>SHOP THE LOOK</small><strong>' + esc(pr.name || "পোশাকটি দেখুন") + "</strong>" + (pr.price ? "<b>" + money(pr.price) + "</b>" : "") + "</span>" +
      '<a class="cf-shop-btn" href="' + esc(link) + '" data-cf-shop="' + esc(pr.id) + '" data-image="' + esc(pr.image || "") + '">Shop</a></div>';
  }
  function actionsHtml(p) {
    var mine = state.mine.reactions[p.id] || "";
    var saved = !!state.mine.saved[p.id];
    return '<div class="cf-actions">' +
      '<span class="cf-react-wrap"><button type="button" class="cf-act cf-like' + (mine ? " is-on" : "") + '" data-cf-like="' + esc(p.id) + '" aria-pressed="' + (mine ? "true" : "false") + '" aria-label="রিঅ্যাক্ট (চেপে ধরে অন্য রিঅ্যাকশন)">' +
      '<span class="cf-like-ico">' + (mine ? REACT[mine] : "♡") + "</span><span>" + (p.reactionTotal || 0) + "</span></button>" +
      '<span class="cf-react-pick" hidden>' + Object.keys(REACT).map(function (k) { return '<button type="button" data-cf-react="' + k + '" data-id="' + esc(p.id) + '" aria-label="' + k + '">' + REACT[k] + "</button>"; }).join("") + "</span></span>" +
      '<button type="button" class="cf-act" data-cf-open="' + esc(p.id) + '" aria-label="মন্তব্য"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5.5h16v10.5H9l-5 4z"/></svg><span>' + (p.comments || 0) + "</span></button>" +
      '<button type="button" class="cf-act" data-cf-share="' + esc(p.id) + '"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="m8.2 11 7.6-3.8M8.2 13l7.6 3.8"/></svg><span>শেয়ার</span></button>' +
      '<button type="button" class="cf-act cf-save' + (saved ? " is-on" : "") + '" data-cf-save="' + esc(p.id) + '" aria-pressed="' + (saved ? "true" : "false") + '" aria-label="সেভ"><svg width="20" height="20" viewBox="0 0 24 24" fill="' + (saved ? "currentColor" : "none") + '" stroke="currentColor" stroke-width="1.8"><path d="M6 4h12v17l-6-4-6 4z"/></svg></button>' +
      "</div>";
  }
  function headHtml(p) {
    return '<div class="cf-user"><span class="cf-avatar" aria-hidden="true">' + initial(p.name) + "</span>" +
      '<span class="cf-who"><strong>' + esc(p.name || "ক্রেতা") + "</strong>" + (p.verified ? '<span class="cf-ver">✓ যাচাইকৃত</span>' : "") +
      "<small>" + esc(ago(p.createdAt)) + (p.kind ? " · " + esc(KIND_LABEL[p.kind]) : "") + (p.size ? " · Size " + esc(p.size) : "") + "</small></span>" +
      (p.rating ? '<span class="cf-rating" aria-label="' + p.rating + ' / 5">' + "★★★★★".slice(0, Math.round(p.rating)) + "</span>" : "") + "</div>";
  }
  function card(p) {
    state.byId[p.id] = p;
    return '<article class="cf-post" data-id="' + esc(p.id) + '">' + headHtml(p) +
      (p.body ? '<p class="cf-text" data-cf-open="' + esc(p.id) + '">' + textHtml(p.body) + "</p>" + (p.body.length > 150 ? '<button type="button" class="cf-readmore" data-cf-open="' + esc(p.id) + '">...আরও</button>' : "") : "") +
      videoHtml(p) + photosHtml(p, false) + pollHtml(p) + productHtml(p, false) + actionsHtml(p) + "</article>";
  }
  /* Status line (loading, errors) and the card of an empty view. */
  function setStatus(text) { var st = $("cfStatus"); st.className = "cf-status"; st.textContent = text; st.hidden = false; }
  var ICON = {
    saved: '<path d="M6 4h12v17l-6-4-6 4z"/>', reels: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 9h17M8 4l2 5M14 4l2 5"/><path d="m10.5 12.5 4 2.3-4 2.3z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', post: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>'
  };
  function emptyHtml(icon, title, text, buttons) {
    return '<span class="cf-empty-ico"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[icon] + "</svg></span><strong>" + title + "</strong><p>" + text + '</p><div class="cf-empty-go">' + buttons + "</div>";
  }
  function goBtn(attr, label, light) { return '<button type="button" class="cf-create' + (light ? " is-light" : "") + '" ' + attr + ">" + label + "</button>"; }
  function loginBtn() { return token() ? "" : '<a class="cf-create is-light" href="' + signinHref() + '">লগইন করুন</a>'; }
  function showEmpty() {
    var st = $("cfStatus");
    st.className = "cf-status cf-empty"; st.hidden = false;
    st.innerHTML = state.tab === "saved" ? emptyHtml("saved", "এখনো কিছু সেভ করেননি", "পোস্টের সেভ আইকনে চাপলে পোস্টটি এখানে থাকবে।", goBtn('data-cf-view="feed"', "ফিড দেখুন") + loginBtn()) :
      state.q ? emptyHtml("search", "এই খোঁজে কোনো পোস্ট নেই", "অন্য শব্দ দিয়ে খুঁজে দেখুন।", goBtn('data-cf-view="feed"', "সব পোস্ট দেখুন")) :
      state.view === "reels" ? emptyHtml("reels", "এখনো কোনো রিল নেই", "আনবক্সিং বা স্টাইলিংয়ের ছোট ভিডিও দিয়ে প্রথম রিলটা আপনিই দিন।", goBtn('data-cf-compose="look"', "+ প্রথম রিল দিন") + goBtn('data-cf-view="explore"', "লুক দেখুন", true)) :
      emptyHtml("post", "এখনো কোনো পোস্ট প্রকাশ হয়নি", "নিজের লুক, রিভিউ বা প্রশ্ন দিয়ে প্রথম পোস্টটা আপনিই দিন।", goBtn('data-cf-compose="' + (/^(look|poll|question)$/.test(state.tab) ? state.tab : "review") + '"', "+ পোস্ট দিন"));
  }
  function renderFeed() {
    var asGrid = state.view === "explore" && state.mode === "grid";
    $("cfGrid").className = "cf-feed" + (asGrid ? " is-grid" : state.view === "reels" ? " is-reels" : "");
    $("cfGrid").innerHTML = state.posts.map(asGrid ? tile : card).join("");
    if (state.posts.length) $("cfStatus").hidden = true; else showEmpty();
    $("cfMoreWrap").hidden = !state.next;
    $("cfMoreNote").textContent = state.total ? state.posts.length + " / " + state.total + " পোস্ট দেখানো হচ্ছে" : "";
  }
  function renderStories(stories) {
    var box = $("cfStories");
    Array.prototype.slice.call(box.querySelectorAll(".cf-story:not(.cf-story-me)")).forEach(function (n) { n.remove(); });
    (stories || []).forEach(function (s) {
      var b = doc.createElement("button");
      b.type = "button";
      b.className = "cf-story";
      b.setAttribute("data-cf-open", s.id);
      b.innerHTML = '<span class="cf-story-ring">' + (s.kind === "look" ? '<span class="cf-story-badge">LOOK</span>' : "") + '<img src="' + esc(s.photo) + '" alt="" loading="lazy"></span><span class="cf-story-name">' + esc(s.name) + "</span>";
      box.appendChild(b);
    });
  }

  function renderSide(j) {
    $("cfCount").textContent = j.published ? " · " + j.published + " posts" : "";
    $("cfTags").innerHTML = (j.tags || []).map(function (t) { return '<button type="button" class="cf-chip is-tag' + (state.q === t ? " is-active" : "") + '" data-cf-tag="' + esc(t) + '">' + esc(t) + "</button>"; }).join("");
    var media = j.media || [];
    $("cfMediaCard").hidden = !media.length;
    $("cfMedia").innerHTML = media.map(function (m) { return '<button type="button" data-cf-open="' + esc(m.id) + '" aria-label="পোস্ট দেখুন"><img src="' + esc(m.photo) + '" alt="" loading="lazy"></button>'; }).join("");
  }
  /* Feed / Explore / Reels / Saved. Saved is the feed with its Saved tab. */
  function setTab(tab) {
    state.tab = tab;
    Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-tab]"), function (b) {
      var on = b.getAttribute("data-cf-tab") === tab; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  function markNav() {
    var now = state.view === "feed" && state.tab === "saved" ? "saved" : state.view;
    Array.prototype.forEach.call(doc.querySelectorAll(".cf-side [data-cf-view], .cf-bnav [data-cf-view]"), function (b) { b.classList.toggle("is-active", b.getAttribute("data-cf-view") === now); });
  }
  function showView(view, q) {
    state.view = view === "saved" ? "feed" : view;
    setTab(view === "saved" ? "saved" : "all");
    state.q = q || "";
    state.media = "any";
    markMedia();
    root.setAttribute("data-view", state.view);
    ["feed", "explore", "reels"].forEach(function (v) { root.querySelector(".cf-only-" + v).hidden = v !== state.view; });
    $("cfExSearch").elements.q.value = state.q;
    $("cfSearch").elements.q.value = "";
    markNav();
    load(false);
    var top = root.querySelector(".cf-layout");
    if (top.getBoundingClientRect().top < 0) top.scrollIntoView();
  }
  function markMedia() { Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-media]"), function (b) { b.classList.toggle("is-active", b.getAttribute("data-cf-media") === state.media); }); }

  /* ---------------- notifications ---------------- */
  function seenAt() { try { return Number(g.localStorage.getItem("ma_cf_seen")) || 0; } catch (e) { return 0; } }
  function dots(on) { Array.prototype.forEach.call(doc.querySelectorAll(".cf-dot"), function (d) { d.hidden = !on; }); }
  function loadNotes() {
    if (!token()) return Promise.resolve();
    return api({ action: "notifications" }).then(function (j) {
      state.notes = j.ok && j.items || [];
      dots(state.notes.some(function (n) { return n.at > seenAt(); }));
    });
  }
  function renderNotes() {
    var list = state.notes.filter(function (n) { return state.nf === "all" || n.type === state.nf; });
    $("cfNotifyList").innerHTML = list.length ? list.map(function (n) {
      var what = n.type === "reply" ? "<b>" + esc(n.name) + "</b> মন্তব্য করেছেন: " + esc(n.text) : n.type === "reaction" ? "আপনার পোস্টে <b>" + n.count + "</b>টি রিঅ্যাকশন" :
        n.status === "approved" ? "আপনার পোস্ট <b>প্রকাশ হয়েছে</b>" : "আপনার পোস্ট প্রকাশ করা হয়নি";
      return '<button type="button" class="cf-note" ' + (n.type === "status" && n.status !== "approved" ? "disabled" : 'data-cf-open="' + esc(n.postId) + '"') + "><span>" + what + "</span><small>" + (n.post ? esc(n.post) + " · " : "") + esc(ago(n.at)) + "</small></button>";
    }).join("") : '<div class="cf-status cf-empty is-plain">' + (token() ? emptyHtml("bell", "এখানে নতুন কিছু নেই", "আপনার পোস্টে মন্তব্য বা রিঅ্যাকশন এলে এখানে দেখাবে।", "") :
      emptyHtml("bell", "এখানে নতুন কিছু নেই", "লগইন করলে আপনার পোস্টের মন্তব্য, রিঅ্যাকশন ও খবর এখানে দেখাবে।", loginBtn())) + "</div>";
  }
  function openNotes() {
    $("cfNotify").hidden = false; doc.body.classList.add("cf-lock");
    $("cfNotifyList").innerHTML = '<p class="cf-status">লোড হচ্ছে…</p>';
    loadNotes().then(function () {
      renderNotes();
      try { g.localStorage.setItem("ma_cf_seen", String(Date.now())); } catch (e) {}
      dots(false);
    }).catch(function () { $("cfNotifyList").innerHTML = '<p class="cf-status">লোড হয়নি। আবার চেষ্টা করুন।</p>'; });
  }
  function closeNotes() { $("cfNotify").hidden = true; doc.body.classList.remove("cf-lock"); }

  /* ---------------- loading ---------------- */
  function loadState(ids) {
    if (!token() || !ids.length) return Promise.resolve();
    return api({ action: "state", ids: ids }).then(function (j) {
      if (!j.ok) return;
      ["reactions", "votes", "saved"].forEach(function (k) { Object.assign(state.mine[k], j[k] || {}); });
    }).catch(function () {});
  }
  var loadNo = 0;
  function load(append) {
    var no = ++loadNo; // a slow answer for an earlier tab is dropped
    if (!append) { state.posts = []; state.next = ""; $("cfGrid").innerHTML = ""; $("cfMoreWrap").hidden = true; setStatus("লোড হচ্ছে…"); }
    if (state.tab === "saved") {
      if (!token()) { state.total = 0; renderFeed(); return; }
      return api({ action: "saved" }).then(function (j) {
        if (no !== loadNo) return;
        state.posts = j.ok ? j.posts || [] : [];
        state.total = state.posts.length;
        return loadState(state.posts.map(function (p) { return p.id; }));
      }).then(function () { if (no === loadNo) renderFeed(); }).catch(function () { if (no === loadNo) setStatus("লোড হয়নি। আবার চেষ্টা করুন।"); });
    }
    var qs = "?tab=" + encodeURIComponent(state.tab) + (state.q ? "&q=" + encodeURIComponent(state.q) : "") + (state.view === "explore" ? "&media=" + state.media : state.view === "reels" ? "&media=video" : "") + (append && state.next ? "&cursor=" + encodeURIComponent(state.next) : "");
    return fetch(API + qs).then(function (r) { return r.json(); }).then(function (j) {
      if (no !== loadNo) return;
      if (!j || !j.ok) throw new Error("x");
      var page = j.posts || [];
      state.posts = append ? state.posts.concat(page) : page;
      state.next = j.next || "";
      state.total = j.total || 0;
      if (!append && j.stories) renderStories(j.stories);
      if (!append) renderSide(j);
      return loadState(page.map(function (p) { return p.id; }));
    }).then(function () { if (no === loadNo) renderFeed(); }).catch(function () { if (no !== loadNo) return; setStatus("ফিড লোড হয়নি। একটু পরে আবার চেষ্টা করুন।"); });
  }
  function loadMine() {
    if (!token()) return;
    api({ action: "mine" }).then(function (j) {
      var pending = (j.ok && j.posts || []).filter(function (p) { return p.status !== "approved"; });
      var box = $("cfMine");
      box.hidden = !pending.length;
      box.innerHTML = pending.length ? '<h2>আপনার পোস্ট</h2>' + pending.map(function (p) {
        return '<div class="cf-mine-item"><span class="cf-mine-badge is-' + esc(p.status) + '">' + (p.status === "pending" ? "অনুমোদনের অপেক্ষায়" : "প্রকাশ হয়নি") + "</span>" +
          "<span>" + esc(KIND_LABEL[p.kind]) + " · " + esc((p.body || "").slice(0, 70)) + "</span></div>";
      }).join("") : "";
    }).catch(function () {});
  }

  /* ---------------- interactions ---------------- */
  function updatePostEverywhere(id) {
    var p = state.byId[id];
    if (!p) return;
    Array.prototype.forEach.call(doc.querySelectorAll('.cf-post[data-id="' + id.replace(/"/g, "") + '"]'), function (el) { el.outerHTML = card(p); });
    if (state.detail && state.detail.id === id) renderDetail();
  }
  function react(id, reaction) {
    if (!requireLogin("রিঅ্যাকশন দিতে একবার লগইন করতে হবে।", postPath(id))) return;
    var p = state.byId[id];
    if (!p) return;
    var prev = state.mine.reactions[id] || "";
    var next = reaction === prev ? "" : reaction;
    api({ action: "react", postId: id, reaction: next }).then(function (j) {
      if (!j.ok) { toast(ERR[j.error] || "হয়নি, আবার চেষ্টা করুন।"); return; }
      state.mine.reactions[id] = j.mine || "";
      p.reactions = j.reactions; p.reactionTotal = j.reactionTotal;
      updatePostEverywhere(id);
    });
  }
  function vote(id, option) {
    if (!requireLogin("ভোট দিতে একবার লগইন করতে হবে।", postPath(id))) return;
    var p = state.byId[id];
    api({ action: "vote", postId: id, option: option }).then(function (j) {
      if (!j.ok) { toast(ERR[j.error] || "ভোট হয়নি।"); return; }
      state.mine.votes[id] = j.mine;
      if (p) { p.votes = j.votes; updatePostEverywhere(id); }
    });
  }
  function save(id) {
    if (!requireLogin("পোস্ট সেভ করে রাখতে একবার লগইন করতে হবে।", postPath(id))) return;
    var on = !state.mine.saved[id];
    api({ action: on ? "save" : "unsave", postId: id }).then(function (j) {
      if (!j.ok) return;
      state.mine.saved[id] = on;
      if (!on && state.tab === "saved") { state.posts = state.posts.filter(function (p) { return p.id !== id; }); renderFeed(); }
      else updatePostEverywhere(id);
      toast(on ? "সেভ করা হয়েছে" : "সেভ থেকে সরানো হয়েছে");
    });
  }
  function share(id) {
    var url = g.location.origin + "/community?post=" + encodeURIComponent(id);
    var p = state.byId[id];
    if (g.navigator.share) { g.navigator.share({ title: "Muslim Abaya Community", text: p && p.body ? p.body.slice(0, 100) : "", url: url }).catch(function () {}); return; }
    if (g.navigator.clipboard) g.navigator.clipboard.writeText(url).then(function () { toast("লিংক কপি হয়েছে"); });
  }
  var toastTimer;
  function toast(text) {
    var t = $("cfToast");
    if (!t) { t = doc.createElement("div"); t.id = "cfToast"; t.className = "cf-toast"; t.setAttribute("role", "status"); doc.body.appendChild(t); }
    t.textContent = text; t.classList.add("is-on");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("is-on"); }, 2200);
  }

  /* ---------------- post detail ---------------- */
  function openDetail(id) {
    var sheet = $("cfDetail");
    sheet.hidden = false; doc.body.classList.add("cf-lock");
    $("cfDetailBody").innerHTML = '<p class="cf-status">লোড হচ্ছে…</p>';
    try { g.history.replaceState(null, "", "/community?post=" + encodeURIComponent(id)); } catch (e) {}
    fetch(API + "?post=" + encodeURIComponent(id)).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) { $("cfDetailBody").innerHTML = '<p class="cf-status">' + (ERR[j.error] || "পোস্টটি খোলা যায়নি।") + "</p>"; return; }
      state.byId[id] = Object.assign(state.byId[id] || {}, j.post);
      state.detail = state.byId[id];
      return loadState([id]).then(renderDetail);
    }).catch(function () { $("cfDetailBody").innerHTML = '<p class="cf-status">পোস্টটি খোলা যায়নি।</p>'; });
  }
  function renderDetail() {
    var p = state.detail;
    if (!p) return;
    $("cfDetailWho").innerHTML = '<span class="cf-avatar" aria-hidden="true">' + initial(p.name) + "</span><strong>" + esc(p.name) + "</strong>";
    var on = !!state.mine.saved[p.id];
    $("cfDetailTools").innerHTML = '<button type="button" class="cf-icon-btn" data-cf-save="' + esc(p.id) + '" aria-pressed="' + on + '" aria-label="সেভ"><svg width="18" height="18" viewBox="0 0 24 24" fill="' + (on ? "currentColor" : "none") + '" stroke="currentColor" stroke-width="1.8"><path d="M6 4h12v17l-6-4-6 4z"/></svg></button>' +
      '<button type="button" class="cf-icon-btn" data-cf-share="' + esc(p.id) + '" aria-label="শেয়ার"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="m8.2 11 7.6-3.8M8.2 13l7.6 3.8"/></svg></button>';
    var comments = p.commentList || [];
    $("cfDetailBody").innerHTML = videoHtml(p) + photosHtml(p, true) + '<div class="cf-detail-main">' + headHtml(p) +
      (p.body ? '<p class="cf-text cf-text-full">' + textHtml(p.body) + "</p>" : "") + pollHtml(p) + productHtml(p, true) + actionsHtml(p) +
      '<h3 class="cf-comments-h">মন্তব্য (' + comments.length + ")</h3>" +
      (comments.length ? '<ul class="cf-comments">' + comments.map(function (c) {
        return '<li><span class="cf-avatar cf-avatar-sm" aria-hidden="true">' + initial(c.name) + '</span><div><strong>' + esc(c.name) + "</strong> <small>" + esc(ago(c.createdAt)) + "</small><p>" + esc(c.body) + "</p></div></li>";
      }).join("") + "</ul>" : '<p class="cf-hint">এখনো কোনো মন্তব্য নেই।</p>') + "</div>";
  }
  function closeDetail() {
    $("cfDetail").hidden = true; doc.body.classList.remove("cf-lock"); state.detail = null;
    try { g.history.replaceState(null, "", "/community"); } catch (e) {}
  }
  $("cfCommentForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var input = ev.target.elements.comment;
    var p = state.detail;
    if (!p || !input.value.trim()) return;
    if (!token()) { putDraft({ post: p.id, comment: input.value }); requireLogin("মন্তব্য পাঠাতে একবার লগইন করতে হবে। আপনার লেখাটা থেকে যাবে।", postPath(p.id)); return; }
    var btn = ev.target.querySelector("button"); btn.disabled = true;
    api({ action: "comment", postId: p.id, body: input.value.trim() }).then(function (j) {
      btn.disabled = false;
      if (!j.ok) { toast(ERR[j.error] || "মন্তব্য যায়নি।"); return; }
      input.value = "";
      p.commentList = (p.commentList || []).concat([j.comment]);
      p.comments = (p.comments || 0) + 1;
      updatePostEverywhere(p.id);
    }).catch(function () { btn.disabled = false; toast("মন্তব্য যায়নি।"); });
  });

  /* ---------------- composer ---------------- */
  var compose = { kind: "review", photos: [], video: "", uploading: 0, product: null, orderId: "" };
  function setKind(kind) {
    compose.kind = kind;
    Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-kind]"), function (b) {
      var on = b.getAttribute("data-cf-kind") === kind;
      b.classList.toggle("is-active", on); b.setAttribute("aria-checked", on ? "true" : "false");
    });
    $("cfPollEdit").hidden = kind !== "poll";
    $("cfSizeEdit").hidden = kind !== "review" && kind !== "look";
    $("cfBody").placeholder = kind === "poll" ? "আপনার প্রশ্ন লিখুন (যেমন: বিয়ের দাওয়াতে কোন ফেব্রিক ভালো লাগে?)" :
      kind === "question" ? "সাইজ, ফেব্রিক বা স্টাইলিং নিয়ে প্রশ্ন লিখুন…" : "আপনার সৎ মতামত, সাইজের পরামর্শ বা স্টাইলিং আইডিয়া লিখুন…";
  }
  /* Sending needs the account: the whole form is kept and comes back after sign-in. */
  function askForPost(why) {
    var f = $("cfComposeForm").elements, d = { kind: compose.kind, video: compose.video, product: compose.product, orderId: compose.orderId, tag: compose.tag, fields: {} };
    DRAFT_FIELDS.forEach(function (k) { d.fields[k] = f[k].value; });
    d.photos = compose.photos.map(function (p) { return p.url; }).filter(Boolean);
    putDraft(d);
    requireLogin(why || "পোস্ট পাঠাতে একবার লগইন করতে হবে। আপনার লেখা ও ছবি থেকে যাবে।", "/community?compose=draft");
  }
  var DRAFT_FIELDS = ["body", "size", "opt0", "opt1", "opt2", "opt3"];
  function restorePost(d) {
    var f = $("cfComposeForm").elements;
    openComposer(KIND_LABEL[d.kind] ? d.kind : "review");
    DRAFT_FIELDS.forEach(function (k) { f[k].value = d.fields[k] || ""; });
    compose.photos = (d.photos || []).map(function (u) { return { preview: u, url: u }; });
    renderThumbs();
    if (d.video) { compose.video = d.video; showVideo('<span>✓ ভিডিও যোগ করা আছে</span><button type="button" class="cf-link" data-cf-unvideo="1">সরান</button>'); }
    if (d.tag) { setTag({ product: d.tag, orderId: d.orderId }); }
  }
  function openComposer(kind) {
    setKind(kind || "review");
    $("cfComposer").hidden = false; doc.body.classList.add("cf-lock");
    $("cfFormMsg").textContent = "";
    setTimeout(function () { $("cfBody").focus(); }, 50);
  }
  function closeComposer() { $("cfComposer").hidden = true; doc.body.classList.remove("cf-lock"); }
  function renderThumbs() {
    $("cfThumbs").innerHTML = compose.photos.map(function (ph, i) {
      return '<span class="cf-thumb' + (ph.url ? "" : " is-loading") + '"><img src="' + esc(ph.preview) + '" alt=""><button type="button" data-cf-unphoto="' + i + '" aria-label="ছবি সরান">×</button></span>';
    }).join("");
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || "")) { reject(new Error("ছবির ফাইল দিন।")); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = doc.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var q = [0.8, 0.68, 0.55];
        for (var i = 0; i < q.length; i++) {
          var data = c.toDataURL("image/webp", q[i]);
          if (data.indexOf("data:image/webp") !== 0) { reject(new Error("এই ব্রাউজার ছবি তৈরি করতে পারছে না।")); return; }
          var b64 = data.split(",")[1];
          if (b64.length * 0.75 <= 690000) { resolve({ b64: b64, preview: data }); return; }
        }
        reject(new Error("ছবিটা খুব বড়।"));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("ছবিটা খোলা যায়নি।")); };
      img.src = url;
    });
  }
  $("cfFile").addEventListener("change", function (ev) {
    var files = Array.prototype.slice.call(ev.target.files || [], 0, 5 - compose.photos.length);
    ev.target.value = "";
    files.forEach(function (f) {
      var slot = { preview: "", url: "" };
      compose.photos.push(slot); compose.uploading++;
      shrink(f).then(function (s) {
        slot.preview = s.preview; renderThumbs();
        return fetch("/api/review-photo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: s.b64 }) }).then(function (r) { return r.json(); });
      }).then(function (j) {
        if (!j || !j.ok) throw new Error(j && j.error === "TOO_MANY" ? "অনেক ছবি পাঠানো হয়েছে, এক ঘণ্টা পর চেষ্টা করুন।" : "ছবি আপলোড হয়নি।");
        slot.url = j.url;
      }).catch(function (e) {
        compose.photos.splice(compose.photos.indexOf(slot), 1);
        $("cfFormMsg").textContent = e.message || "ছবি আপলোড হয়নি।";
      }).then(function () { compose.uploading--; renderThumbs(); });
    });
    renderThumbs();
  });
  /* A short video: length and size are checked here, the file type again on the server. */
  function videoOk(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 30 * 1024 * 1024) { reject(new Error("ভিডিওটা ৩০ MB-এর বেশি। ছোট করে আবার দিন।")); return; }
      var v = doc.createElement("video"), url = URL.createObjectURL(file);
      function end(err) { URL.revokeObjectURL(url); if (err) reject(new Error(err)); else resolve(); }
      v.preload = "metadata";
      v.onloadedmetadata = function () { end(v.duration > 61 ? "ভিডিওটা ৬০ সেকেন্ডের বেশি।" : ""); };
      v.onerror = function () { end("এই ভিডিও চালানো যাচ্ছে না। MP4 ভিডিও দিন।"); };
      v.src = encodeURI(url); // a blob: address made just above
    });
  }
  function showVideo(html) { $("cfVideoShow").hidden = !html; $("cfVideoShow").innerHTML = html || ""; }
  $("cfVideo").addEventListener("change", function (ev) {
    var file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file || compose.uploading) return;
    compose.uploading++; compose.video = ""; $("cfFormMsg").textContent = "";
    showVideo("ভিডিও আপলোড হচ্ছে…");
    videoOk(file).then(function () {
      return fetch("/api/community-video", { method: "POST", headers: { "Content-Type": file.type || "video/mp4", "X-Customer-Token": token() || "" }, body: file }).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (!j || !j.ok) throw new Error(j && ERR[j.error] || "ভিডিও আপলোড হয়নি।");
      compose.video = j.url;
      showVideo('<span>✓ ' + esc(file.name) + '</span><button type="button" class="cf-link" data-cf-unvideo="1">সরান</button>');
    }).catch(function (e) { showVideo(""); $("cfFormMsg").textContent = e.message || "ভিডিও আপলোড হয়নি।"; })
      .then(function () { compose.uploading--; });
  });
  function catalogMatch(name) {
    var all = [], cats = g.CATEGORY_PRODUCTS || {};
    Object.keys(cats).forEach(function (k) { (cats[k] || []).forEach(function (p) { if (p && p.id && p.name && p.isImageView !== true) all.push(p); }); });
    var n = String(name || "").toLowerCase();
    var best = null, bestLen = 0;
    all.forEach(function (p) { var pn = String(p.name).toLowerCase(); if (pn.length > bestLen && n.indexOf(pn) !== -1) { best = p; bestLen = pn.length; } });
    return best;
  }
  $("cfVideo").addEventListener("click", function (ev) {
    if (token()) return;
    ev.preventDefault(); // the video upload needs the account
    if (!compose.uploading) askForPost("ভিডিও দিতে একবার লগইন করতে হবে। আপনার লেখা ও ছবি থেকে যাবে।");
  });
  $("cfPickOrder").addEventListener("click", function () {
    if (!token()) { if (!compose.uploading) askForPost("নিজের অর্ডার দেখতে একবার লগইন করতে হবে। আপনার লেখা ও ছবি থেকে যাবে।"); return; }
    var box = $("cfOrders");
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false; box.innerHTML = '<p class="cf-hint">আপনার অর্ডার আনা হচ্ছে…</p>';
    var apiUrl = (g.MA_AUTH_CONFIG && g.MA_AUTH_CONFIG.apiUrl) || "";
    var body = new URLSearchParams(); body.append("RecordType", "CustomerAccount"); body.append("Token", token() || "");
    fetch(apiUrl, { method: "POST", mode: "cors", credentials: "omit", body: body }).then(function (r) { return r.text(); }).then(function (t) {
      var j = {}; try { j = JSON.parse(t); } catch (e) {}
      var orders = j.ok ? j.orders || [] : [];
      if (!orders.length) { box.innerHTML = '<p class="cf-hint">এই অ্যাকাউন্টের মোবাইল নম্বরে কোনো অর্ডার পাওয়া যায়নি। অ্যাকাউন্ট পেজে মোবাইল নম্বর যোগ করে দেখুন।</p>'; return; }
      box.innerHTML = orders.slice(0, 10).map(function (o, i) {
        return '<button type="button" class="cf-order" data-cf-order="' + i + '"><strong>' + esc(o.product) + "</strong><small>#" + esc(o.orderId) + " · " + esc(o.status) + "</small></button>";
      }).join("");
      box._orders = orders;
    }).catch(function () { box.innerHTML = '<p class="cf-hint">অর্ডার আনা যায়নি।</p>'; });
  });
  /* Photo of the colour named in the order ("… [Color: Maroon]"), so "Shop" starts with the colour she wears. */
  function wornImage(p, text) {
    var hit = (p.colorVariants || []).filter(function (v) { var l = v && String(v.colorLabel || v.color || "").toLowerCase(); return l && String(text).toLowerCase().indexOf(l) !== -1; })
      .sort(function (a, b) { return String(b.colorLabel || b.color).length - String(a.colorLabel || a.color).length; })[0];
    return hit && hit.image || "";
  }
  function setTag(order) {
    compose.orderId = order ? String(order.orderId || "") : "";
    compose.tag = order ? String(order.product || "") : "";
    var p = order ? catalogMatch(order.product) : null;
    compose.product = p ? { id: p.id, name: p.name, image: wornImage(p, order.product) || p.imageCard || p.image || "", price: p.price || 0 } : null;
    var tagged = $("cfTagged");
    tagged.hidden = !order;
    tagged.innerHTML = order ? "<span>✓ " + esc(order.product) + " · #" + esc(order.orderId) + '</span><button type="button" class="cf-link" data-cf-untag="1">সরান</button>' : "";
    $("cfOrders").hidden = true;
  }
  $("cfComposeForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target, msg = $("cfFormMsg");
    if (compose.uploading) { msg.textContent = "আপলোড শেষ হওয়া পর্যন্ত একটু অপেক্ষা করুন।"; return; }
    if (!token()) { askForPost(); return; }
    var post = { kind: compose.kind, body: f.elements.body.value.trim(), photos: compose.photos.map(function (p) { return p.url; }).filter(Boolean),
      product: compose.product, orderId: compose.orderId };
    if (compose.video && (compose.kind === "review" || compose.kind === "look")) post.video = compose.video;
    if (!$("cfSizeEdit").hidden) post.size = f.elements.size.value.trim();
    if (compose.kind === "poll") post.poll = ["opt0", "opt1", "opt2", "opt3"].map(function (k) { return f.elements[k].value.trim(); }).filter(Boolean);
    var btn = $("cfSubmit"); btn.disabled = true; msg.textContent = "পাঠানো হচ্ছে…";
    api({ action: "create", post: post }).then(function (j) {
      btn.disabled = false;
      if (!j.ok) { msg.textContent = ERR[j.error] || "পোস্ট যায়নি। আবার চেষ্টা করুন।"; return; }
      f.reset(); compose.photos = []; compose.video = ""; showVideo(""); renderThumbs(); setTag(null);
      closeComposer();
      toast("পোস্ট জমা হয়েছে। অনুমোদনের পর সবাই দেখতে পাবে।");
      loadMine();
    }).catch(function () { btn.disabled = false; msg.textContent = "পোস্ট যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।"; });
  });

  /* ---------------- events ---------------- */
  var pressTimer = 0, pressed = false;
  doc.addEventListener("pointerdown", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-cf-like]");
    if (!b) return;
    pressed = false;
    pressTimer = setTimeout(function () { pressed = true; var pick = b.parentNode.querySelector(".cf-react-pick"); if (pick) pick.hidden = false; }, 450);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { doc.addEventListener(t, function () { clearTimeout(pressTimer); }); });
  doc.addEventListener("contextmenu", function (ev) { if (ev.target.closest && ev.target.closest("[data-cf-like]")) ev.preventDefault(); });

  doc.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("button, a, [data-cf-open]") : null;
    if (!t) { Array.prototype.forEach.call(doc.querySelectorAll(".cf-react-pick"), function (p) { p.hidden = true; }); return; }
    if (t.hasAttribute("data-cf-like")) { if (pressed) { pressed = false; return; } react(t.getAttribute("data-cf-like"), "love"); return; }
    if (t.hasAttribute("data-cf-react")) { t.parentNode.hidden = true; react(t.getAttribute("data-id"), t.getAttribute("data-cf-react")); return; }
    if (t.hasAttribute("data-cf-vote")) { vote(t.getAttribute("data-id"), parseInt(t.getAttribute("data-cf-vote"), 10)); return; }
    if (t.hasAttribute("data-cf-save")) { save(t.getAttribute("data-cf-save")); return; }
    if (t.hasAttribute("data-cf-share")) { share(t.getAttribute("data-cf-share")); return; }
    if (t.hasAttribute("data-cf-open")) { if (!$("cfNotify").hidden) closeNotes(); openDetail(t.getAttribute("data-cf-open")); return; }
    if (t.hasAttribute("data-cf-zoom")) {
      var src = t.getAttribute("data-cf-zoom");
      if (g.MAReviewPhoto) g.MAReviewPhoto.open(src); else g.open(src, "_blank", "noopener");
      return;
    }
    if (t.hasAttribute("data-cf-shop")) { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); if (!t.hasAttribute("aria-busy")) shopLook(t); return; }
    if (t.hasAttribute("data-cf-tag")) { if (!$("cfDetail").hidden) closeDetail(); showView("explore", t.getAttribute("data-cf-tag")); return; }
    if (t.hasAttribute("data-cf-view")) { showView(t.getAttribute("data-cf-view")); return; }
    if (t.hasAttribute("data-cf-media")) { state.media = t.getAttribute("data-cf-media"); markMedia(); load(false); return; }
    if (t.hasAttribute("data-cf-mode")) {
      state.mode = t.getAttribute("data-cf-mode");
      Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-mode]"), function (b) { b.classList.toggle("is-active", b === t); });
      renderFeed(); return;
    }
    if (t.hasAttribute("data-cf-notify")) { openNotes(); return; }
    if (t.hasAttribute("data-cf-nf")) {
      state.nf = t.getAttribute("data-cf-nf");
      Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-nf]"), function (b) { b.classList.toggle("is-active", b === t); });
      renderNotes(); return;
    }
    if (t.hasAttribute("data-cf-unvideo")) { compose.video = ""; showVideo(""); return; }
    if (t.hasAttribute("data-cf-say")) { say(parseInt(t.getAttribute("data-cf-say"), 10)); return; }
    if (t.hasAttribute("data-cf-share-page")) {
      var page = g.location.origin + "/community";
      if (g.navigator.share) g.navigator.share({ title: "Muslim Abaya Community", url: page }).catch(function () {});
      else if (g.navigator.clipboard) g.navigator.clipboard.writeText(page).then(function () { toast("লিংক কপি হয়েছে"); });
      return;
    }
    if (t.id === "cfAboutBtn") { var ab = $("cfAbout"); ab.hidden = !ab.hidden; t.setAttribute("aria-expanded", ab.hidden ? "false" : "true"); return; }
    if (t.hasAttribute("data-cf-compose")) { openComposer(t.getAttribute("data-cf-compose")); return; }
    if (t.hasAttribute("data-cf-kind")) { setKind(t.getAttribute("data-cf-kind")); return; }
    if (t.hasAttribute("data-cf-unphoto")) { compose.photos.splice(parseInt(t.getAttribute("data-cf-unphoto"), 10), 1); renderThumbs(); return; }
    if (t.hasAttribute("data-cf-order")) { setTag(($("cfOrders")._orders || [])[parseInt(t.getAttribute("data-cf-order"), 10)]); return; }
    if (t.hasAttribute("data-cf-untag")) { setTag(null); return; }
    if (t.hasAttribute("data-cf-close")) { var c = t.getAttribute("data-cf-close"); if (c === "ask") closeAsk(); else if (c === "composer") closeComposer(); else if (c === "notify") closeNotes(); else closeDetail(); return; }
    if (t.hasAttribute("data-cf-search")) { var s = $("cfSearch"); s.hidden = !s.hidden; if (!s.hidden) s.elements.q.focus(); return; }
    if (t.hasAttribute("data-cf-tab")) {
      setTab(t.getAttribute("data-cf-tab"));
      markNav();
      load(false);
      return;
    }
    if (t.id === "cfMore") { t.disabled = true; Promise.resolve(load(true)).then(function () { t.disabled = false; }); }
  });
  $("cfSearch").addEventListener("submit", function (ev) { ev.preventDefault(); state.q = ev.target.elements.q.value.trim(); load(false); });
  $("cfExSearch").addEventListener("submit", function (ev) { ev.preventDefault(); state.q = ev.target.elements.q.value.trim(); load(false); });
  doc.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    if (!$("cfAsk").hidden) closeAsk(); else if (!$("cfNotify").hidden) closeNotes(); else if (!$("cfComposer").hidden) closeComposer(); else if (!$("cfDetail").hidden) closeDetail();
  });

  var s0 = session();
  if (s0 && s0.name) {
    $("cfMeAvatar").textContent = $("cfSideAvatar").textContent = String(s0.name).trim().charAt(0).toUpperCase();
    $("cfSideName").textContent = s0.name; $("cfSideNote").textContent = "আমার অ্যাকাউন্ট";
  }
  /* The two lines at the top change every 5 seconds, unless the visitor asked for less motion. */
  var sayNow = 0;
  function say(i) {
    sayNow = i;
    Array.prototype.forEach.call($("cfSay").children, function (p, n) { p.classList.toggle("is-on", n === i); });
    Array.prototype.forEach.call(doc.querySelectorAll("[data-cf-say]"), function (b, n) { b.classList.toggle("is-on", n === i); });
  }
  if (!(g.matchMedia && g.matchMedia("(prefers-reduced-motion: reduce)").matches)) setInterval(function () { if (!doc.hidden) say(1 - sayNow); }, 5000);
  loadNotes().catch(function () {});
  load(false);
  loadMine();
  var deep = null;
  try { deep = new URLSearchParams(g.location.search).get("post"); } catch (e) {}
  var draft = takeDraft();
  if (deep && /^[A-Za-z0-9-]{3,40}$/.test(deep)) {
    openDetail(deep);
    if (draft && draft.post === deep) $("cfCommentForm").elements.comment.value = draft.comment || "";
  }
  if (/[?&]compose=draft(&|$)/.test(g.location.search)) {
    if (draft && draft.fields) restorePost(draft);
    try { g.history.replaceState(null, "", "/community"); } catch (e) {}
  }
  // "আপনার ছবি দিন" on the home page: open the composer.
  var want = /[?&]compose=(look|review)(&|$)/.exec(g.location.search);
  if (want) openComposer(want[1]);
})(window);
