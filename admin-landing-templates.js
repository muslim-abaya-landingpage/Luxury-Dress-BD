/** Landing Page Templates (admin-landing-templates.html): every template with a real product. Owner only; nothing is saved. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var ERRORS = {
    NOT_LOGGED_IN: "লগইনের সময় শেষ। আবার লগইন করুন।", OWNER_ONLY: "শুধু মালিকের অ্যাকাউন্ট থেকে টেমপ্লেট দেখা যায়।",
    AUTH_UNAVAILABLE: "লগইন যাচাই করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।", CATALOG_UNAVAILABLE: "পণ্যের তালিকা পড়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।"
  };
  var templates = [], products = [], run = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fail(text) { $("ltNotice").hidden = !text; $("ltNotice").textContent = text || ""; }
  function api(action, body) {
    var s = window.MaAdmin.getSession();
    return fetch("/api/landing-admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ Token: s && s.token, action: action }, body || {}))
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) throw new Error(ERRORS[res.error] || "টেমপ্লেট দেখানো যায়নি (" + res.error + ")।");
      return res;
    }, function () { throw new Error("সার্ভারের উত্তর পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।"); });
  }

  // The preview is a 390 px wide phone page, scaled to the card.
  function fit() {
    Array.prototype.forEach.call(document.querySelectorAll(".lt-frame"), function (box) {
      var scale = box.clientWidth / 390, f = box.firstElementChild;
      f.style.transform = "scale(" + scale + ")"; f.style.height = box.clientHeight / scale + "px";
    });
  }
  function sampleFor(t) {
    var chosen = $("ltProduct").value;
    return products.filter(function (p) { return chosen ? p.id === chosen : p.inStock && (!t.fits || p.kind === t.fits); })[0] || products[0];
  }
  function previews() {
    var mine = ++run;
    fail("");
    templates.forEach(function (t, i) {
      var p = sampleFor(t);
      if (!p) return;
      api("preview", { productId: p.id, template: t.id, overrides: {} }).then(function (res) {
        if (mine === run) document.querySelectorAll(".lt-frame iframe")[i].srcdoc = res.html;
      }).catch(function (e) { if (mine === run) fail(e.message); });
    });
  }
  function load() {
    return api("list").then(function (res) {
      templates = res.templates; products = res.products.filter(function (p) { return p.published; });
      $("ltProduct").innerHTML = '<option value="">প্রতিটির জন্য মানানসই পণ্য</option>' + products.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>"; }).join("");
      $("ltList").innerHTML = templates.map(function (t) {
        var n = res.pages.filter(function (p) { return p.template === t.id && p.status !== "archived"; }).length;
        return '<article class="lt-card"><div class="lt-frame"><iframe title="' + esc(t.name) + ' টেমপ্লেটের নমুনা" sandbox="allow-scripts"></iframe></div><h2>' + esc(t.name) + "</h2><p>" + esc(t.note) + (n ? " এখন " + n + "টি পেজে ব্যবহার হচ্ছে।" : "") + '</p><a class="adm-btn adm-btn-secondary" href="admin-landing-pages.html?template=' + encodeURIComponent(t.id) + '">এটি দিয়ে পেজ বানান</a></article>';
      }).join("");
      fit(); previews();
    }).catch(function (e) { $("ltList").innerHTML = ""; fail(e.message); });
  }
  $("ltProduct").addEventListener("change", previews);
  window.addEventListener("resize", fit);
  window.MaAdminShell.start(function () { if (!templates.length) load(); });
})();
