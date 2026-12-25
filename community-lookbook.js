/* community-lookbook.js — "Real Customer Looks" strip on the home page: photos of real customers with a love
   button, size, name and review. Data: /api/community?photos=1 (posts approved in Admin → Community, photos the
   owner added there, and approved photo reviews). If there are none yet, nothing is shown — no sample posts and
   no invented love counts. A love needs no account: one per browser. */
(function () {
  "use strict";
  var LOVED = "ma_loved_looks";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function href(r) { return typeof window.siteHref === "function" ? window.siteHref(r) : r; }
  function read(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  var loved = {};
  try { loved = JSON.parse(read(LOVED) || "{}") || {}; } catch (e) {}
  var visitorId = "";
  function visitor() {
    visitorId = visitorId || read("ma_vid") || "";
    if (!/^[A-Za-z0-9_.-]{8,80}$/.test(visitorId)) {
      visitorId = "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      write("ma_vid", visitorId);
    }
    return visitorId;
  }
  var HEART = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z"/></svg>';
  var CHECK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8 12.4 2.7 2.7L16 9.6"/></svg>';

  function css() {
    if (document.getElementById("mlb-style")) return;
    var st = document.createElement("style");
    st.id = "mlb-style";
    st.textContent =
      ".mlb{max-width:1240px;margin:36px auto 12px;padding:0 16px;color:#141312}" +
      ".mlb-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin:0 0 18px}" +
      ".mlb-tag{display:inline-block;margin:0 0 8px;padding:5px 10px;border:1px solid #ddd8d0;background:#fff;font-size:11px;font-weight:700;letter-spacing:.12em}" +
      ".mlb h2{margin:0;font-size:24px;line-height:1.25;font-weight:800}" +
      ".mlb-sub{margin:4px 0 0;font-size:14px;line-height:1.6;color:#5f5a54}" +
      ".mlb-tools{display:flex;gap:8px;flex:none}" +
      ".mlb-share{display:inline-flex;align-items:center;min-height:42px;padding:0 16px;background:#141312;color:#fff;font-size:13px;font-weight:700;text-decoration:none;white-space:nowrap}" +
      ".mlb-nav{width:42px;height:42px;border:1px solid #cfc9c0;background:#fff;color:#141312;font-size:18px;line-height:1;cursor:pointer}" +
      ".mlb-row{display:grid;grid-auto-flow:column;grid-auto-columns:240px;justify-content:start;gap:16px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:none;padding-bottom:4px}" +
      ".mlb-row::-webkit-scrollbar{display:none}" +
      ".mlb-card{position:relative;scroll-snap-align:start;display:flex;flex-direction:column;background:#fff;border:1px solid #e6e1d9;border-radius:0}" +
      ".mlb-photo{position:relative;display:block;aspect-ratio:3/4;background:#ece7df;overflow:hidden}" +
      ".mlb-photo img{width:100%;height:100%;object-fit:cover;display:block}" +
      ".mlb-photo::after{content:'';position:absolute;inset:auto 0 0;height:38%;background:linear-gradient(to top,rgba(12,11,10,.78),rgba(12,11,10,0))}" +
      ".mlb-size{position:absolute;z-index:1;left:10px;top:10px;padding:5px 9px;background:rgba(20,19,18,.78);color:#fff;font-size:11px;font-weight:700}" +
      ".mlb-love{position:absolute;z-index:2;right:4px;top:4px;min-width:44px;min-height:44px;padding:6px;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
      ".mlb-love span{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;background:rgba(20,19,18,.78);color:#fff;font:700 12px/1.2 inherit;font-family:inherit}" +
      ".mlb-love svg{fill:none;stroke:#fff;stroke-width:2;transition:transform .18s ease}" +
      ".mlb-love[aria-pressed=true] svg{fill:#ff3b5c;stroke:#ff3b5c;transform:scale(1.12)}" +
      ".mlb-who{position:absolute;z-index:1;left:10px;right:10px;bottom:10px;display:flex;align-items:center;gap:7px;color:#fff;font-size:13px;font-weight:700}" +
      ".mlb-who i{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;flex:none;border-radius:50%;background:#f3eee6;color:#141312;font-style:normal;font-size:12px}" +
      ".mlb-who b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".mlb-who svg{flex:none;color:#5fd99a}" +
      ".mlb-text{margin:0;padding:12px 12px 0;font-size:13px;line-height:1.55;color:#3f3b36;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
      ".mlb-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding:0 12px;min-height:44px;font-size:12px}" +
      ".mlb-foot a{display:inline-flex;align-items:center;min-height:44px;color:#141312;font-weight:700;text-decoration:none}" +
      ".mlb-foot small{color:#77716a;font-size:11px;white-space:nowrap}" +
      ".mlb a:focus-visible,.mlb button:focus-visible{outline:2px solid #b69655;outline-offset:2px}" +
      "@media (max-width:768px){.mlb{margin-top:26px;padding:0 14px}.mlb-head{display:block}.mlb h2{font-size:22px}.mlb-tools{margin-top:12px}.mlb-nav{display:none}.mlb-row{grid-auto-columns:min(66%,250px);gap:10px;scroll-snap-type:x mandatory}}" +
      "@media (prefers-reduced-motion:reduce){.mlb-love svg{transition:none}}";
    document.head.appendChild(st);
  }

  function card(p) {
    var link = href("/community?post=" + encodeURIComponent(p.id));
    var on = !!loved[p.id];
    var name = p.name || "ক্রেতা";
    return '<article class="mlb-card" data-id="' + esc(p.id) + '">' +
      '<a class="mlb-photo" href="' + esc(link) + '"><img src="' + esc(p.photos[0]) + '" alt="' + esc(((p.product && p.product.name) || "পোশাক") + " — " + name + "-এর ছবি") + '" loading="lazy" decoding="async">' +
      (p.size ? '<span class="mlb-size">Size ' + esc(p.size) + "</span>" : "") +
      '<span class="mlb-who"><i aria-hidden="true">' + esc(String(name).trim().charAt(0).toUpperCase()) + "</i><b>" + esc(name) + "</b>" + (p.verified ? CHECK : "") + "</span></a>" +
      '<button type="button" class="mlb-love" aria-pressed="' + on + '" aria-label="লাভ দিন"><span>' + HEART + '<em style="font-style:normal">' + (p.reactionTotal || 0) + "</em></span></button>" +
      (p.body ? '<p class="mlb-text">“' + esc(p.body) + "”</p>" : "") +
      '<div class="mlb-foot"><a href="' + esc(link) + '">বিস্তারিত দেখুন ›</a>' + (p.verified ? "<small>Verified Buyer</small>" : "") + "</div></article>";
  }

  function love(btn) {
    var id = btn.closest("[data-id]").getAttribute("data-id");
    var num = btn.querySelector("em");
    var was = btn.getAttribute("aria-pressed") === "true", before = parseInt(num.textContent, 10) || 0;
    if (btn.disabled) return;
    btn.disabled = true;
    function show(on, n) { btn.setAttribute("aria-pressed", String(on)); num.textContent = String(Math.max(0, n)); }
    show(!was, before + (was ? -1 : 1));
    fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "guest_love", postId: id, visitor: visitor(), on: !was }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error();
        show(!was, j.reactionTotal);
        if (was) delete loved[id]; else loved[id] = 1;
        write(LOVED, JSON.stringify(loved));
      })
      .catch(function () { show(was, before); }) // not saved: the count goes back to the real one
      .then(function () { btn.disabled = false; });
  }

  function render(list) {
    if (!list.length || document.getElementById("maLookbook")) return;
    css();
    var sec = document.createElement("section");
    sec.id = "maLookbook";
    sec.className = "mlb";
    sec.setAttribute("aria-labelledby", "mlbTitle");
    sec.innerHTML = '<div class="mlb-head"><div><span class="mlb-tag">CUSTOMER LOOKS</span><h2 id="mlbTitle">Real Customer Looks</h2>' +
      '<p class="mlb-sub">আমাদের ক্রেতাদের পাঠানো আসল ছবি। পছন্দ হলে ❤️ দিন।</p></div>' +
      '<div class="mlb-tools"><button type="button" class="mlb-nav" data-mlb="-1" aria-label="আগের ছবি">‹</button><button type="button" class="mlb-nav" data-mlb="1" aria-label="পরের ছবি">›</button>' +
      '<a class="mlb-share" href="' + esc(href("/community?compose=look")) + '">আপনার ছবি দিন ›</a></div></div>' +
      '<div class="mlb-row" tabindex="0" aria-label="ক্রেতাদের ছবি">' + list.map(card).join("") + "</div>";
    var anchor = document.getElementById("ma-customer-reviews-mount") || document.getElementById("site-footer-mount");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor); else document.body.appendChild(sec);
    var row = sec.querySelector(".mlb-row");
    if (row.scrollWidth <= row.clientWidth + 4) sec.querySelectorAll(".mlb-nav").forEach(function (b) { b.hidden = true; });
    sec.addEventListener("click", function (ev) {
      var l = ev.target.closest(".mlb-love");
      if (l) { love(l); return; }
      var n = ev.target.closest("[data-mlb]");
      if (n) row.scrollBy({ left: Number(n.getAttribute("data-mlb")) * row.clientWidth * 0.8, behavior: "smooth" });
    });
  }

  function load() {
    if (!window.fetch) return;
    fetch("/api/community?photos=1").then(function (r) { return r.json(); }).then(function (j) {
      render((j && j.ok && Array.isArray(j.posts) ? j.posts : []).filter(function (p) { return p && p.id && p.photos && p.photos.length; }));
    }).catch(function () {});
  }
  // Loaded only when the visitor comes near this part of the page.
  var foot = document.getElementById("site-footer-mount");
  if ("IntersectionObserver" in window && foot) {
    var io = new IntersectionObserver(function (ents) {
      if (ents.some(function (e) { return e.isIntersecting || e.boundingClientRect.top < 0; })) { io.disconnect(); load(); }
    }, { rootMargin: "1600px 0px" });
    io.observe(foot);
  } else load();
})();
