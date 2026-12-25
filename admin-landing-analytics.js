/** Landing Page Analytics (admin-landing-analytics.html): visitors and orders per page and per ad. Owner only. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var ERRORS = {
    NOT_LOGGED_IN: "লগইনের সময় শেষ। আবার লগইন করুন।", OWNER_ONLY: "শুধু মালিকের অ্যাকাউন্ট থেকে এই হিসাব দেখা যায়।",
    AUTH_UNAVAILABLE: "লগইন যাচাই করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।", NOT_MIGRATED: "হিসাবের ডাটাবেস টেবিল এখনো তৈরি হয়নি।"
  };
  var run = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function num(n) { return Number(n || 0).toLocaleString("en-US"); }
  function rate(x) { return x.visitors ? (x.orders / x.visitors * 100).toFixed(1) + "%" : "—"; }
  function fail(text) { $("laNotice").hidden = !text; $("laNotice").textContent = text || ""; }

  function nameOf(id, names) {
    if (id === "shop") return "<b>shop.muslimabaya.com</b>";
    var p = names[id];
    if (!p) return "মুছে ফেলা পেজ";
    return "<b>" + esc(p.name) + "</b><small>" + (p.status === "deleted" ? "মুছে ফেলা" : "/lp/" + esc(p.slug)) + "</small>";
  }
  function paint(res) {
    var r = res.results, t = r.total, empty = function (n) { return '<tr><td colspan="' + n + '">এই সময়ে কোনো তথ্য নেই।</td></tr>'; };
    $("laVisitors").textContent = num(t.visitors); $("laOrders").textContent = num(t.orders); $("laRate").textContent = rate(t); $("laValue").textContent = "৳" + num(t.value);
    $("laPages").innerHTML = Object.keys(r.pages).sort(function (a, b) { return r.pages[b].orders - r.pages[a].orders || r.pages[b].visitors - r.pages[a].visitors; }).map(function (id) {
      var p = r.pages[id];
      return "<tr><td>" + nameOf(id, res.names) + '</td><td>' + num(p.visitors) + '</td><td>' + num(p.orders) + '</td><td>' + rate(p) + '</td><td>৳' + num(p.value) + "</td></tr>";
    }).join("") || empty(5);
    $("laAds").innerHTML = r.ads.map(function (a) {
      return "<tr><td>" + (a.source || a.campaign ? "<b>" + esc(a.source || "—") + "</b><small>" + esc(a.campaign) + "</small>" : "সরাসরি বা লিংকে নাম নেই") + "</td><td>" + nameOf(a.page, res.names) + '</td><td>' + num(a.visitors) + '</td><td>' + num(a.orders) + '</td><td>৳' + num(a.value) + "</td></tr>";
    }).join("") || empty(5);
  }
  function load() {
    var mine = ++run, s = window.MaAdmin.getSession();
    fail("");
    return fetch("/api/landing-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ Token: s && s.token, action: "results", days: Number($("laDays").value) }) })
      .then(function (r) { return r.json(); }).then(function (res) {
        if (mine !== run) return;
        if (!res.ok) return fail(ERRORS[res.error] || "হিসাব আনা যায়নি (" + res.error + ")। আবার চেষ্টা করুন।");
        if (!res.results) return fail(ERRORS.NOT_MIGRATED);
        paint(res);
      }).catch(function () { if (mine === run) fail("সার্ভারে পৌঁছানো যায়নি। আবার চেষ্টা করুন।"); });
  }
  $("laDays").addEventListener("change", load);
  $("laReload").addEventListener("click", load);
  window.MaAdminShell.start(load);
})();
