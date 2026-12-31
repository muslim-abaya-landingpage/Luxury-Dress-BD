/**
 * অ্যাডমিন পেজ সুরক্ষা — লগইন ছাড়া প্রবেশ বন্ধ
 */
(function (g) {
  function loginUrl() {
    var page = "admin-login.html";
    var next = location.pathname.split("/").pop() || "admin-dashboard.html";
    if (location.search) next += location.search;
    return page + "?next=" + encodeURIComponent(next);
  }

  var STAMP_KEY = "ma_admin_verified_at";
  var FRESH_MS = 10 * 60 * 1000;
  var verifying = null;

  function recentlyVerified(token) {
    try {
      var stamp = JSON.parse(sessionStorage.getItem(STAMP_KEY) || "null");
      return stamp && stamp.token === token && Date.now() - stamp.at < FRESH_MS;
    } catch (e) { return false; }
  }
  function verifyNow() {
    if (verifying) return verifying;
    verifying = g.MaAdmin.verifySession().then(function (s) {
      if (!s) { location.href = loginUrl(); return null; }
      try { sessionStorage.setItem(STAMP_KEY, JSON.stringify({ token: s.token, at: Date.now() })); } catch (e) {}
      return s;
    }).catch(function () { return g.MaAdmin.getSession(); });
    verifying.then(function () { verifying = null; });
    return verifying;
  }

  // The shell can start immediately; every API request still validates authorization.
  function requireAdmin() {
    var cached = g.MaAdmin && g.MaAdmin.getSession && g.MaAdmin.getSession();
    if (!cached) { location.href = loginUrl(); return Promise.resolve(null); }
    if (!recentlyVerified(cached.token)) verifyNow();
    return Promise.resolve(cached);
  }

  function requireOwner() {
    return requireAdmin().then(function (s) {
      if (!s) return null;
      if (s.role !== "admin") {
        alert("এই পেজ শুধুমাত্র মূল অ্যাডমিনের জন্য।");
        location.href = "admin-dashboard.html";
        return null;
      }
      return s;
    });
  }

  // ── Custom staff roles: hide the menu links a role cannot use ──────────────────────────────
  // The server refuses anything a role does not allow (Code.gs staffRoleGate_); this only keeps the
  // menu tidy and sends the staff member to a page they can use.
  var PAGE_PERMISSIONS = {
    "admin-dashboard.html": ["orders.view", "reports.view"],
    "admin-today.html": ["orders.view"],
    "admin-orders.html": ["orders.view"], "admin-order.html": ["orders.view", "orders.manage"],
    "admin-order-new.html": ["orders.manage"], "admin-customers.html": ["orders.view"],
    "admin-fraud.html": ["orders.manage"], "courier-management.html": ["orders.fulfil"],
    "admin-inbox.html": ["inbox.reply"], "stock-analytics.html": ["stock.manage"],
    "admin-reports.html": ["reports.view"], "admin-growth.html": ["reports.view"],
    "admin-reviews.html": ["reviews.manage"]
  };
  var PAGE_ORDER = ["admin-dashboard.html", "admin-orders.html", "admin-inbox.html", "courier-management.html",
    "admin-order-new.html", "stock-analytics.html", "admin-reports.html", "admin-growth.html", "admin-reviews.html"];
  function pageName(href) {
    try { return (new URL(href, location.href).pathname.split("/").pop() || "").toLowerCase(); } catch (e) { return ""; }
  }
  function pageAllowed(page, perms) {
    var need = PAGE_PERMISSIONS[page];
    if (!need) return false; // every other admin page is owner-only or not part of any role
    for (var i = 0; i < need.length; i++) if (perms.indexOf(need[i]) !== -1) return true;
    return false;
  }
  function applyRoleMenu(s) {
    if (!s || s.role !== "staff" || !s.staffRole || !Array.isArray(s.permissions)) return;
    var perms = s.permissions;
    var here = pageName(location.href);
    if (/^admin-|^courier-management|^stock-analytics/.test(here) && !pageAllowed(here, perms)) {
      for (var i = 0; i < PAGE_ORDER.length; i++) {
        if (pageAllowed(PAGE_ORDER[i], perms)) { location.replace(PAGE_ORDER[i]); return; }
      }
    }
    var links = document.querySelectorAll("#admSidebar a[href], .adm-sidebar a[href]");
    Array.prototype.forEach.call(links, function (a) {
      var page = pageName(a.getAttribute("href"));
      if (!/\.html$/.test(page) || page === "admin-login.html") return;
      if (!pageAllowed(page, perms)) a.style.display = "none";
    });
    Array.prototype.forEach.call(document.querySelectorAll(".adm-nav-group"), function (group) {
      var visible = Array.prototype.some.call(group.querySelectorAll(".adm-nav-children a[href]"), function (a) { return a.style.display !== "none"; });
      if (!visible) { group.style.display = "none"; return; }
      // The top link only opens the submenu, so it stays when any page inside is allowed.
      var top = group.querySelector(".adm-nav-top");
      if (top) top.style.display = "";
    });
  }

  // ── Who is online: a small badge, refreshed about once a minute while the tab is visible ──────
  var PAGE_LABELS = {
    "admin-dashboard.html": "ড্যাশবোর্ড", "admin-today.html": "আজকের কাজ", "admin-orders.html": "অর্ডার তালিকা", "admin-order.html": "একটি অর্ডার",
    "admin-order-new.html": "নতুন অর্ডার", "admin-inbox.html": "ইনবক্স", "courier-management.html": "কুরিয়ার",
    "stock-analytics.html": "স্টক", "product-manager.html": "প্রোডাক্ট", "admin-customers.html": "কাস্টমার",
    "admin-reports.html": "রিপোর্ট", "admin-staff.html": "স্টাফ", "admin-setup.html": "সেটিংস"
  };
  function bn(n) { return String(n).replace(/\d/g, function (d) { return "০১২৩৪৫৬৭৮৯".charAt(+d); }); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var presenceTimer = null, presenceBox = null, presenceOpen = false, lastOnline = [];
  function presenceStyle() {
    if (document.getElementById("maPresenceCss")) return;
    var css = document.createElement("style");
    css.id = "maPresenceCss";
    css.textContent = ".ma-presence{position:fixed;right:16px;bottom:68px;z-index:9000;font:13px/1.35 'Hind Siliguri',system-ui,sans-serif}" +
      ".ma-presence-btn{display:flex;align-items:center;gap:6px;border:1px solid rgba(0,0,0,.12);background:#fff;color:#1f2937;border-radius:999px;padding:6px 12px;box-shadow:0 4px 14px rgba(0,0,0,.12);cursor:pointer;font:inherit}" +
      ".ma-presence-dot{width:8px;height:8px;border-radius:50%;background:#16a34a;box-shadow:0 0 0 3px rgba(22,163,74,.18)}" +
      ".ma-presence-list{position:absolute;right:0;bottom:calc(100% + 8px);min-width:220px;max-width:280px;background:#fff;color:#1f2937;border:1px solid rgba(0,0,0,.1);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.16);padding:8px;margin:0;list-style:none}" +
      ".ma-presence-list li{display:flex;flex-direction:column;padding:6px 8px;border-radius:8px}.ma-presence-list li+li{border-top:1px solid #f1f1f1}" +
      ".ma-presence-list small{color:#6b7280}" +
      "@media (max-width:760px){.ma-presence{bottom:120px;right:10px}}" +
      "@media print{.ma-presence{display:none}}";
    document.head.appendChild(css);
  }
  function renderPresence() {
    if (!presenceBox) return;
    var n = lastOnline.length;
    var html = '<button type="button" class="ma-presence-btn" aria-expanded="' + presenceOpen + '"><span class="ma-presence-dot" aria-hidden="true"></span>' + bn(n) + " জন অনলাইন</button>";
    if (presenceOpen) {
      html += '<ul class="ma-presence-list">' + lastOnline.map(function (p) {
        var where = PAGE_LABELS[p.page] || (p.page ? p.page.replace(/\.html$/, "") : "");
        var who = esc(p.name) + (p.self ? " (আপনি)" : "") + (p.owner ? " · মালিক" : (p.role ? " · " + esc(p.role) : " · স্টাফ"));
        return "<li><strong>" + who + "</strong><small>" + (where ? esc(where) + " পেজে" : "অ্যাডমিন প্যানেলে") + "</small></li>";
      }).join("") + "</ul>";
    }
    presenceBox.innerHTML = html;
  }
  function beat(away) {
    if (!g.MaAdmin || !g.MaAdmin.presence || !g.MaAdmin.getSession()) return;
    var page = pageName(location.href);
    var req = g.MaAdmin.presence(page, away);
    if (away) return;
    req.then(function (res) {
      lastOnline = (res && res.online) || [];
      if (!presenceBox) {
        presenceStyle();
        presenceBox = document.createElement("div");
        presenceBox.className = "ma-presence";
        presenceBox.addEventListener("click", function (e) {
          if (e.target.closest(".ma-presence-btn")) { presenceOpen = !presenceOpen; renderPresence(); }
        });
        document.body.appendChild(presenceBox);
      }
      renderPresence();
    }).catch(function () { /* the badge is optional: errors just leave the last list */ });
  }
  function startPresence() {
    if (presenceTimer || !g.MaAdmin || !g.MaAdmin.presence) return;
    beat(false);
    presenceTimer = setInterval(function () { if (document.visibilityState === "visible") beat(false); }, 60000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") beat(false); });
    g.addEventListener("pagehide", function () { beat(true); });
  }

  // Pages without the side menu (Reports, Accounting, SMS…) get a "← ফিরে যান" button: back to the page
  // the owner came from inside the admin panel, otherwise the dashboard.
  function addBackButton() {
    if (document.getElementById("admSidebar") || document.querySelector(".ma-back-btn")) return;
    var actions = document.querySelector(".cm-head-actions");
    if (!actions) return;
    var btn = document.createElement("a");
    btn.className = "adm-btn adm-btn-secondary ma-back-btn";
    btn.href = "admin-dashboard.html";
    btn.textContent = "← ফিরে যান";
    btn.addEventListener("click", function (e) {
      var fromAdmin = false;
      try { fromAdmin = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (err) {}
      if (fromAdmin && history.length > 1) { e.preventDefault(); history.back(); }
    });
    actions.insertBefore(btn, actions.firstChild);
  }

  function afterLogin(s) {
    if (!s) return;
    applyRoleMenu(s);
    startPresence();
  }

  g.MaAdminGuard = { require: requireAdmin, requireOwner: requireOwner };

  document.addEventListener("DOMContentLoaded", function () {
    addBackButton();
    var cached = g.MaAdmin && g.MaAdmin.getSession && g.MaAdmin.getSession();
    if (cached) afterLogin(cached);
  });

  if (document.documentElement.getAttribute("data-admin-guard") === "1") {
    document.addEventListener("DOMContentLoaded", function () {
      requireAdmin();
    });
  }
})(window);
