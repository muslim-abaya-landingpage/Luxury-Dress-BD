(function () {
  // Own-device tracking guard (same code in site-header.js and cart-utils.js; whichever loads
  // first defines it). A browser where the admin panel is used is marked as the owner's own
  // device, and on that device Meta/TikTok/GTM tracking stays off, so the owner's own visits and
  // test checkouts are not recorded while ads run. A test switch turns tracking back on for that
  // device for 60 minutes; it then switches itself off. Nothing changes for real visitors.
  if (typeof window !== "undefined" && !window.MaTrackGuard) {
    window.MaTrackGuard = (function () {
      var DEVICE_KEY = "ma_internal_device";
      var TEST_KEY = "ma_track_test_until";
      var TEST_MS = 60 * 60 * 1000;
      function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
      function put(k, v) {
        try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch (e) {}
      }
      function adminSession() {
        try {
          var s = JSON.parse(get("ma_admin_session") || "null");
          return !!(s && s.token && (s.role === "admin" || s.role === "staff") && (!s.expires || Date.now() < s.expires));
        } catch (e) { return false; }
      }
      // A cookie for all *.muslimabaya.com sites as well, so the landing pages (shop.muslimabaya.com)
      // know this browser too; localStorage alone is per site.
      function ownCookie() { try { return /(?:^|;\s*)ma_own_device=1(?:;|$)/.test(document.cookie || ""); } catch (e) { return false; } }
      function setOwnCookie(on) {
        try {
          var dom = /(^|\.)muslimabaya\.com$/i.test(location.hostname) ? "; Domain=.muslimabaya.com" : "";
          document.cookie = "ma_own_device=" + (on ? "1; Max-Age=34560000" : "; Max-Age=0") + "; Path=/; SameSite=Lax" + dom + (location.protocol === "https:" ? "; Secure" : "");
        } catch (e) {}
      }
      function isOwnDevice() { return get(DEVICE_KEY) === "1" || ownCookie() || adminSession(); }
      function testUntil() {
        var t = parseInt(get(TEST_KEY) || "0", 10);
        return t > Date.now() ? t : 0;
      }
      function testOrderMode() { try { return new URLSearchParams(location.search).get("testorder") === "1" && isOwnDevice(); } catch (e) { return false; } }
      function blocked() { return testOrderMode() || (isOwnDevice() && !testUntil()); }
      function markOwnDevice() { put(DEVICE_KEY, "1"); setOwnCookie(true); }
      function unmarkOwnDevice() { put(DEVICE_KEY, null); put(TEST_KEY, null); setOwnCookie(false); }
      function startTest() { markOwnDevice(); put(TEST_KEY, Date.now() + TEST_MS); }
      function stopTest() { put(TEST_KEY, null); }
      // URL switches for a phone/browser without admin login:
      // ?notrack=1 marks it as own device, ?notrack=0 unmarks it, ?track=1 / ?track=0 = test on/off.
      try {
        var q = new URLSearchParams(location.search);
        if (q.get("notrack") === "1") markOwnDevice();
        else if (q.get("notrack") === "0") unmarkOwnDevice();
        if (q.get("track") === "1") startTest();
        else if (q.get("track") === "0") stopTest();
      } catch (e) {}
      if (adminSession() || get(DEVICE_KEY) === "1") markOwnDevice(); // keeps the shared cookie fresh
      else if (ownCookie()) put(DEVICE_KEY, "1");
      return {
        blocked: blocked, isOwnDevice: isOwnDevice, testUntil: testUntil,
        markOwnDevice: markOwnDevice, unmarkOwnDevice: unmarkOwnDevice,
        startTest: startTest, stopTest: stopTest, testOrderMode: testOrderMode
      };
    })();
  }

  var GTM_ID = 'GTM-ML7RL6BR';
  var SEO_VER = '20261022-seo6';
  var HEADER_CFG = window.SITE_HEADER_CONFIG || {};

  var TOP_BAR_FACEBOOK_FALLBACK =
    (HEADER_CFG.topBar && HEADER_CFG.topBar.facebookUrl) ||
    'https://www.facebook.com/muslimabayaa';
  var TOP_BAR_LINKS =
    (HEADER_CFG.topBar && Array.isArray(HEADER_CFG.topBar.links) && HEADER_CFG.topBar.links.length)
      ? HEADER_CFG.topBar.links
      : [
          { label: 'Help', href: '/help' },
          { label: 'Sign Up', href: '/signup' },
          { label: 'Sign In', href: '/signin' }
        ];

  var HEADER_BRAND = HEADER_CFG.brand || {
    name: 'Muslim Abaya',
    logoSrc: 'assets/logo-muslim-abaya.svg?v=20260603',
    logoAlt: 'Muslim Abaya',
    fallbackText: 'MUSLIM ABAYA'
  };

  var HEADER_WHATSAPP = HEADER_CFG.whatsapp || 'https://wa.me/8801551642683';

  var SEARCH_PLACEHOLDER = (HEADER_CFG.search && HEADER_CFG.search.placeholder) || 'Search';

  var ANNOUNCEMENTS =
    Array.isArray(HEADER_CFG.announcements) && HEADER_CFG.announcements.length
      ? HEADER_CFG.announcements
      : [
          "💳 Cash on Delivery Available Across Bangladesh"
        ];

  (  function bootSiteSeo() {
    if (window.__maSiteSeoBoot) return;
    if (document.documentElement.getAttribute("data-seo-managed") === "full") return;
    if (document.querySelector('script[src*="site-seo.js"]')) {
      window.__maSiteSeoBoot = true;
      return;
    }
    window.__maSiteSeoBoot = true;
    function loadScript(src, next) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { if (next) next(); };
      s.onerror = function () { if (next) next(); };
      (document.head || document.documentElement).appendChild(s);
    }
    loadScript(siteAssetAbs('site-seo-config.js?v=f43c464aca42e009' + SEO_VER), function () {
      loadScript(siteAssetAbs('site-seo.js?v=c14606d57f81bb4d' + SEO_VER), function () {
        if (window.MaSiteSeo && typeof window.MaSiteSeo.apply === 'function') {
          window.MaSiteSeo.apply();
        }
      });
    });
  })();

  function getSocialUrl(key, fallback) {
    var seo = window.SITE_SEO;
    if (seo && seo.social && seo.social[key]) return seo.social[key];
    return fallback;
  }

  (function stripIndexHtmlFromUrl() {
    try {
      if (window.location.protocol === 'file:') return;
      var path = window.location.pathname || '';
      if (/\/index\.html$/i.test(path)) {
        var clean = path.replace(/\/index\.html$/i, '/') || '/';
        history.replaceState(null, '', clean + window.location.search + window.location.hash);
      }
    } catch (urlErr) {}
  })();

  (function injectEarlyHints() {
    if (!document.head) return;
    var added = {};
    function hint(rel, href, crossOrigin) {
      if (!href || added[href]) return;
      added[href] = true;
      var link = document.createElement('link');
      link.rel = rel;
      link.href = href;
      if (crossOrigin) link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
    hint('dns-prefetch', 'https://muslimabaya.com');
    hint('dns-prefetch', 'https://www.youtube.com');
    hint('dns-prefetch', 'https://cdnjs.cloudflare.com');
    // Tracking origins (GTM itself loads first-party from /gtm.js, ~3 s after the page
    // has loaded; fbevents.js, the TikTok pixel and Clarity come even later). Opening
    // TCP + TLS connections to them at page start only competed with the LCP image and
    // went unused long enough for browsers to close them, and Lighthouse flags more than
    // 4 preconnects. A DNS lookup is cheap and still saves time when those scripts fire.
    hint('dns-prefetch', 'https://www.googletagmanager.com');
    hint('dns-prefetch', 'https://connect.facebook.net');
    hint('dns-prefetch', 'https://analytics.tiktok.com');
    hint('dns-prefetch', 'https://www.clarity.ms');
    hint('dns-prefetch', 'https://scripts.clarity.ms');
  })();

  function getSiteRoot() {
    var path = window.location.pathname || '/';
    var slash = path.lastIndexOf('/');
    if (slash <= 0) return '/';
    return path.slice(0, slash + 1);
  }

  /** Always relative paths — works on file:// and https:// */
  function siteAsset(file) {
    return String(file || '').replace(/^\//, '');
  }

  function prefersCleanUrls() {
    return window.location.protocol === 'https:' || window.location.protocol === 'http:';
  }

  /** Like siteAsset(), but returns an ABSOLUTE path ("/file.js") on http(s) pages so
      dynamically injected scripts/styles resolve correctly from subdirectory pages
      (e.g. /product/{id}) instead of relative to that subdirectory. Falls back to the
      old relative behavior on file:// so local double-click testing still works. */
  function siteAssetAbs(file) {
    var f = siteAsset(file);
    return prefersCleanUrls() ? '/' + f : f;
  }

  // Uploaded company logos are served from the first-party image CDN; local theme assets stay relative.
  function brandLogoUrl(file) {
    var value = String(file || '');
    return /^(?:https?:)?\/\//i.test(value) ? value : siteAssetAbs(value);
  }

  function routeToHtmlFile(route) {
    var full = String(route || '/');
    var query =
      full.indexOf('?') >= 0 ? '?' + full.split('?').slice(1).join('?') : '';
    var r = full.split('?')[0];
    var htmlName = r.match(/([^/\\]+\.html?)$/i);
    if (htmlName) return htmlName[1] + query;
    if (!r || r === '/') return 'index.html' + query;
    r = r.replace(/^\/[A-Za-z]:\/+/, '').replace(/^\/+/, '');
    if (r.charAt(0) !== '/') r = '/' + r;
    if (/\.html?$/i.test(r)) return r.replace(/^\//, '') + query;
    var file = SITE_ROUTE_FILES[r];
    if (!file && window.CATALOG_SECTIONS) {
      var sections = window.CATALOG_SECTIONS;
      for (var si = 0; si < sections.length; si++) {
        var sec = sections[si];
        if (sec.path === r || '/' + sec.key === r) {
          file = sec.page;
          break;
        }
      }
    }
    return (file || r.replace(/^\//, '') + '.html') + query;
  }

  var SITE_ROUTE_FILES = {
    '/': 'index.html',
    '/abaya': 'abaya.html',
    '/borka': 'borka.html',
    '/cover-up': 'cover-up.html',
    '/tops-kurti': 'tops-kurti.html',
    '/premium-two-piece': 'premium-two-piece.html',
    '/three-piece-dress': 'three-piece-dress.html',
    '/embroidery': 'embroidery.html',
    '/karchupi': 'karchupi.html',
    '/kaftan': 'kaftan.html',
    '/hijab': 'hijab.html',
    '/panjabi': 'panjabi.html',
    '/video': 'video.html',
    '/category': 'category.html',
    '/checkout': 'checkout.html',
    '/product-links': 'product-links.html',
    '/product-manager': 'product-manager.html',
    '/about': 'about.html',
    '/help': 'help.html',
    '/signin': 'signin.html',
    '/account': 'account.html',
    '/community': 'community.html',
    '/reviews': 'reviews.html',
    '/wishlist': 'wishlist.html',
    '/signup': 'signup.html',
    '/terms': 'terms.html',
    '/refund': 'refund.html',
    '/thank-you': 'thank-you.html',
    '/success': 'success.html'
  };

  var CLEAN_ROUTE_FROM_FILE = (function () {
    var map = { 'index.html': '/' };
    Object.keys(SITE_ROUTE_FILES).forEach(function (route) {
      var file = SITE_ROUTE_FILES[route];
      if (file && route !== '/') map[file] = route;
    });
    return map;
  })();

  function siteHref(route) {
    // Keep fragments intact and resolve internal URLs from the site root,
    // including links emitted on /product/{id} pages.
    if (prefersCleanUrls()) {
      var value = String(route || '/');
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value;
      if (value.charAt(0) !== '/') value = '/' + value;
      var parts = value.match(/^([^?#]*)([\s\S]*)$/);
      return parts[1].replace(/\/index\.html$/i, '/').replace(/\.html$/i, '') + parts[2];
    }
    var file = routeToHtmlFile(route);
    if (!prefersCleanUrls()) return file;
    var q = file.indexOf('?') >= 0 ? file.slice(file.indexOf('?')) : '';
    var base = q ? file.slice(0, file.indexOf('?')) : file;
    var clean = CLEAN_ROUTE_FROM_FILE[base];
    if (clean) return clean + q;
    return file;
  }

  /**
   * Hides the links of categories that are completely sold out (worked out in product-utils.js, soldOutCategories)
   * in the menu, footer, category tiles and /category. CSS only, so a restock shows them again at once.
   * The list is remembered for a day for pages without product data (help, terms, sign-in ...).
   */
  var HIDDEN_CATS_KEY = "ma_hidden_cats";
  function hideCategories(cats, fromMemory) {
    var list = (Array.isArray(cats) ? cats : []).filter(function (c) {
      return c && /^[a-z0-9-]+$/i.test(c.key || "") && /^\/[a-z0-9-]+$/i.test(c.path || "");
    });
    var rules = [];
    list.forEach(function (c) {
      [c.path, c.path + ".html", c.path.slice(1) + ".html"].forEach(function (href) {
        var a = 'a[href="' + href + '"]';
        rules.push("#site-header-mount li:has(>" + a + ")", "#site-header-mount " + a, "#site-footer-mount li:has(>" + a + ")", ".cat-tiles " + a + ":not(.is-active)", ".ch-page " + a);
      });
      rules.push('.mnp-pill[data-mnp-key="' + c.key + '"]');
    });
    var css = document.getElementById("ma-hidden-cats-css");
    if (!css) {
      css = document.createElement("style");
      css.id = "ma-hidden-cats-css";
      document.head.appendChild(css);
    }
    css.textContent = rules.map(function (r) { return r + "{display:none!important}"; }).join("");
    if (fromMemory) return;
    try { localStorage.setItem(HIDDEN_CATS_KEY, JSON.stringify({ at: Date.now(), cats: list })); } catch (e) {}
  }
  window.maHideCategories = hideCategories;
  try {
    var hiddenCats = JSON.parse(localStorage.getItem(HIDDEN_CATS_KEY) || "null");
    if (hiddenCats && Date.now() - hiddenCats.at < 86400000) hideCategories(hiddenCats.cats, true);
  } catch (e) {}

  function categoryHasProducts(key) {
    if (window.maCatalog && typeof window.maCatalog.categoryHasProducts === "function") {
      return window.maCatalog.categoryHasProducts(key);
    }
    var list = (window.CATEGORY_PRODUCTS || {})[key];
    return (
      Array.isArray(list) &&
      list.some(function (p) {
        return p && (p.image || p.name);
      })
    );
  }

  /** মেনু সক্রিয়: enabled:true অথবা ওই ক্যাটাগরিতে অন্তত ১টি প্রোডাক্ট */
  function navItemEnabledForSection(sec) {
    if (sec && sec.key && categoryHasProducts(sec.key)) return true;
    return sec.enabled !== false;
  }

  /**
   * মোবাইল "ক্যাটাগরি" মেগা-মেনুতে কোন মূল ক্যাটাগরির নিচে কোন সাব-ক্যাটাগরি দেখাবে।
   * শুধু বাস্তব, ইতিমধ্যে থাকা ক্যাটাগরি-কী বসানো হয়েছে — কোনো কাল্পনিক সাব-ক্যাটাগরি নেই।
   */
  var MEGA_MENU_SUBCATS = {
    abaya: ["embroidery", "karchupi"]
  };

  /**
   * Product Manager-এ কোনো ক্যাটাগরির "Parent" (parentKey) বসানো থাকলে সেটাই সাব-ক্যাটাগরি।
   * কোথাও parentKey না থাকলে আগের মতো MEGA_MENU_SUBCATS ব্যবহার হয়।
   */
  function sectionsUseParents() {
    return (window.CATALOG_SECTIONS || []).some(function (sec) { return sec && sec.parentKey; });
  }
  function subcatKeysFor(key) {
    if (sectionsUseParents()) {
      return (window.CATALOG_SECTIONS || [])
        .filter(function (sec) { return sec && sec.parentKey === key; })
        .map(function (sec) { return sec.key; });
    }
    return MEGA_MENU_SUBCATS[key] || [];
  }
  function isChildCategory(key) {
    return (window.CATALOG_SECTIONS || []).some(function (sec) { return sec && sec.key === key && sec.parentKey; });
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
function buildNavMenuItems() {
    var sections = window.CATALOG_SECTIONS || [];
    var extras = window.SITE_NAV_EXTRAS || [];

    // মূল ক্যাটাগরিগুলোর জন্য আসল পেজ পাথ (sec.path, যেমন "/tops-kurti") ব্যবহার করা হচ্ছে —
    // আগে এখানে "#" + key দিয়ে হ্যাশ-লিংক বানানো হতো, যেটা siteHref() দিয়ে গেলে
    // "#tops-kurti.html"-এর মতো একটা অকেজো স্ট্রিং তৈরি করত। ব্রাউজার "#" দিয়ে শুরু হওয়া
    // যেকোনো href-কে শুধু বর্তমান পেজের ভেতরের একটা fragment হিসেবে ধরে — তাই ক্লিক করলে
    // পেজই বদলাতো না। এখন সঠিক পাথ ব্যবহার করা হচ্ছে, যাতে মেনু ক্লিক করলে আসল ক্যাটাগরি পেজে যায়।
    var items = sections.map(function (sec) {
      var href = sec.path || ("/" + String(sec.key || "").replace(/\.html$/i, "").trim());
      return {
        key: sec.key,
        href: href,
        label: sec.menu,
        enabled: navItemEnabledForSection(sec)
      };
    });

    extras.forEach(function (ex) {
      var href = ex.path || ("/" + String(ex.key || "").replace(/\.html$/i, "").trim());
      items.push({
        key: ex.key,
        href: href,
        label: ex.menu,
        enabled: ex.enabled !== false
      });
    });

    return items;
}

  /* ---------- Desktop: a wide bar under the menu for every category ----------
   * Left: the category's own sub-categories, then its newest products. Right: its newest product as a picture.
   * Everything comes from the live catalog when the bar opens, so a new product is there by itself.
   * Borka is shown inside Abaya on desktop; phones keep it in their menu. */
  var MEGA_ROWS = 9;
  function megaSubs(key, items) {
    var keys = subcatKeysFor(key).concat(key === "abaya" ? ["borka"] : []);
    return keys.map(function (k) { return items.filter(function (x) { return x.key === k && x.enabled !== false; })[0]; }).filter(Boolean);
  }
  function megaProducts(key) {
    var seen = {};
    return ((window.CATEGORY_PRODUCTS || {})[key] || []).filter(function (p) {
      if (!p || !p.id || !p.name || p.isImageView === true || seen[p.id]) return false;
      if (p.soldOut === true || p.stock === 0 || p.inStock === false) return false;
      seen[p.id] = 1;
      return true;
    });
  }
  function megaPhoto(p) {
    var u = String((p && (p.imageCard || p.image)) || "");
    if (u && window.maCatalog && typeof window.maCatalog.resolveImageUrl === "function") u = window.maCatalog.resolveImageUrl(u) || u;
    return /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : u && !/^[a-z][a-z0-9+.-]*:/i.test(u) ? "/" + u.replace(/^[./]+/, "") : "";
  }
  function megaLink(card, i) {
    return '<li><a href="' + escHtml(card.url) + '" data-card="' + i + '"><span>' + escHtml(card.name) + '</span><i aria-hidden="true">&rarr;</i></a></li>';
  }
  /* Newest product of a sub-category. /borka is a page worked out from several categories, not a category itself. */
  function megaSubPhoto(key) {
    var list = megaProducts(key);
    if (!list.length && key === "borka" && window.maCatalog && typeof window.maCatalog.borkaSets === "function") {
      try { list = window.maCatalog.borkaSets(window.CATEGORY_PRODUCTS || {}).filter(function (p) { return p && p.soldOut !== true && p.stock !== 0; }); } catch (e) {}
    }
    return megaPhoto(list.filter(megaPhoto)[0]);
  }
  /* The picture on the right belongs to the name under the mouse: megaCards[i] is what link i shows. */
  var megaCards = [];
  function megaCardHtml(c, label) {
    return '<img src="' + escHtml(c.img) + '" alt="' + escHtml(c.name) + '" decoding="async">' + (c.isNew ? '<span class="mega-tag">NEW</span>' : "") +
      '<span class="mega-text"><small>' + escHtml(label) + "</small><b>" + escHtml(c.name) + "</b><em>" + (c.price > 0 ? "৳" + c.price.toLocaleString("en-IN") + " · " : "") + (c.sub ? "View collection" : "View product") + " &rarr;</em></span>";
  }
  function megaPick(i) {
    var c = megaCards[i], card = document.querySelector("#maMega .mega-card");
    if (!c || !card) return;
    Array.prototype.forEach.call(document.querySelectorAll("#maMega [data-card]"), function (a) { a.classList.toggle("is-on", a.getAttribute("data-card") === String(i)); });
    if (!c.img || card.getAttribute("data-now") === String(i)) return;
    card.setAttribute("data-now", String(i));
    card.href = c.url;
    card.innerHTML = megaCardHtml(c, card.getAttribute("data-label"));
  }
  function megaHtml(it, items) {
    var subs = megaSubs(it.key, items), products = megaProducts(it.key);
    var label = String(it.label || ""), all = siteHref(it.href);
    var list = products.slice(0, Math.max(3, MEGA_ROWS - subs.length));
    if (!subs.length && !list.length) return "";
    var subCards = subs.map(function (x) { return { url: siteHref(x.href), name: String(x.label || ""), img: megaSubPhoto(x.key), price: 0, sub: true }; });
    var own = list.map(function (p, i) { return { url: "/product/" + encodeURIComponent(p.id), name: String(p.name), img: megaPhoto(p), price: Number(p.price) || 0, isNew: i === 0 }; });
    megaCards = subCards.concat(own);
    var start = 0;
    megaCards.some(function (c, i) { if (!c.sub && c.img) { start = i; return true; } return false; });
    var top = megaCards[start];
    // The other pictures are fetched as soon as the bar opens, so the change is instant.
    megaCards.forEach(function (c) { if (c.img && c !== top) { var im = new Image(); im.src = c.img; } });
    return '<div class="mega-in"><div class="mega-main">' +
      '<div class="mega-head"><strong>' + escHtml(label) + ' COLLECTIONS</strong><a href="' + escHtml(all) + '">EXPLORE ALL ' + escHtml(label) + ' <span aria-hidden="true">&rarr;</span></a></div>' +
      (subs.length ? '<ul class="mega-list mega-subs">' + subCards.map(megaLink).join("") + "</ul>" : "") +
      (own.length ? '<ul class="mega-list">' + own.map(function (c, i) { return megaLink(c, subs.length + i); }).join("") + "</ul>" : "") + "</div>" +
      (top.img ? '<a class="mega-card" href="' + escHtml(top.url) + '" data-label="' + escHtml(label) + '" data-now="' + start + '">' + megaCardHtml(top, label) + "</a>" : "") +
      "</div>";
  }
  var megaItems = [], megaOpenKey = "", megaTimer = 0;
  function megaBox() {
    var box = document.getElementById("maMega"), bar = document.querySelector(".header-middle-nav");
    if (!box && bar) {
      box = document.createElement("div");
      box.id = "maMega"; box.className = "mega"; box.hidden = true;
      box.addEventListener("mouseenter", function () { clearTimeout(megaTimer); });
      box.addEventListener("mouseleave", function () { megaLater("", 180); });
      ["mouseover", "focusin"].forEach(function (type) {
        box.addEventListener(type, function (ev) {
          var a = ev.target.closest && ev.target.closest("[data-card]");
          if (a) megaPick(parseInt(a.getAttribute("data-card"), 10));
        });
      });
      box.addEventListener("focusout", function (ev) { if (!box.contains(ev.relatedTarget)) megaLater("", 60); });
      bar.appendChild(box);
    }
    return box;
  }
  function megaTop(key) { return key ? document.querySelector('.desktop-menu a[data-mega="' + key + '"]') : null; }
  function megaShow(key) {
    clearTimeout(megaTimer);
    if (key === megaOpenKey) return;
    var box = megaBox(), was = megaTop(megaOpenKey), it = megaItems.filter(function (x) { return x.key === key; })[0];
    if (was) was.setAttribute("aria-expanded", "false");
    var html = it && box ? megaHtml(it, megaItems) : "";
    megaOpenKey = html ? key : "";
    if (!box) return;
    box.innerHTML = html;
    box.hidden = !html;
    if (html) megaTop(key).setAttribute("aria-expanded", "true");
  }
  function megaLater(key, ms) { clearTimeout(megaTimer); megaTimer = setTimeout(function () { megaShow(key); }, ms); }
  function bindMega(nav) {
    if (nav.__maMega) return;
    nav.__maMega = true;
    function keyOf(ev) { var a = ev.target.closest && ev.target.closest("li") && ev.target.closest("li").querySelector("a"); return a ? a.getAttribute("data-mega") || "" : null; }
    nav.addEventListener("mouseover", function (ev) { var k = keyOf(ev); if (k !== null) megaLater(k, megaOpenKey ? 60 : 130); });
    nav.addEventListener("mouseleave", function () { megaLater("", 180); });
    // Keyboard: ↓ opens the bar and goes into it, Esc closes it and returns to the menu.
    nav.addEventListener("keydown", function (ev) {
      var k = keyOf(ev);
      if (ev.key !== "ArrowDown" || !k) return;
      ev.preventDefault();
      megaShow(k);
      var first = megaOpenKey && megaBox().querySelector("a");
      if (first) first.focus();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape" || !megaOpenKey) return;
      var back = megaTop(megaOpenKey), inside = megaBox().contains(document.activeElement);
      megaShow("");
      if (back && inside) back.focus();
    });
    window.addEventListener("resize", fitNav);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitNav);
  }
  /* The menu always fits: tighter gaps first, then no arrows, then no FEED badge. */
  function fitNav() {
    var nav = document.querySelector(".desktop-menu");
    if (!nav) return;
    nav.classList.remove("fit-1", "fit-2", "fit-3");
    for (var i = 1; i <= 3 && nav.offsetParent && nav.scrollWidth > nav.clientWidth + 1; i++) nav.classList.add("fit-" + i);
  }
  function renderDesktopMenuItem(it) {
    var label = escHtml(it.label || "");
    if (it.enabled === false) {
      return '<li><span class="nav-link-soon" aria-disabled="true" title="Coming Soon">' + label + "</span></li>";
    }
    return '<li class="nav-has-sub"><a href="' + siteHref(it.href) + '" data-mega="' + escHtml(it.key) + '" aria-expanded="false">' + label +
      ' <svg class="nav-chev" width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 4.2 4 4 4-4"/></svg></a></li>';
  }

  /**
   * একটা কালেকশন পিল — সবসময় বাটন, ক্লিক করলে সাব-ক্যাটাগরি অ্যাকর্ডিয়ন আপডেট হয়
   * (সাবক্যাটাগরি না থাকলেও "সব <ক্যাটাগরি>" লিংকটা অ্যাকর্ডিয়নে দেখা যাবে —
   * প্রতিটা কালেকশনে একই রকম আচরণ)।
   */
  function renderMegaPill(it, isActive) {
    var label = String(it.label || "");
    if (it.enabled === false) {
      return '<span class="mnp-pill mnp-pill-soon" aria-disabled="true" title="Coming Soon">' + escHtml(label) + "</span>";
    }
    var cls = "mnp-pill" + (isActive ? " mnp-pill-active" : "");
    return (
      '<button type="button" class="' + cls + '" data-mnp-key="' + escHtml(it.key) + '">' +
      escHtml(label) +
      "</button>"
    );
  }

  /** একটা ক্যাটাগরির "সাব-ক্যাটাগরি সিলেক্ট করুন" অ্যাকর্ডিয়ন বডি */
  function renderSubcatPanel(it, items) {
    var subKeys = subcatKeysFor(it.key);
    var subs = subKeys
      .map(function (k) {
        return items.filter(function (x) { return x.key === k && x.enabled !== false; })[0];
      })
      .filter(Boolean);
    var bullets = subs
      .map(function (s) {
        return (
          '<li><a href="' + siteHref(s.href) + '" onclick="window.toggleAbayaMenu()">' + escHtml(s.label) + "</a></li>"
        );
      })
      .join("");
    return (
      '<div class="mnp-subcat-box" id="mnpSubcat">' +
      '<div class="mnp-subcat-head">' +
      "<span>সাব-ক্যাটাগরি সিলেক্ট করুন</span>" +
      '<button type="button" class="mnp-subcat-toggle" data-mnp-toggle="1" aria-expanded="true" aria-controls="mnpSubcatBody">' +
      escHtml(it.label) + ' লুকান <span aria-hidden="true">&#9652;</span></button>' +
      "</div>" +
      '<div class="mnp-subcat-body" id="mnpSubcatBody">' +
      '<a class="mnp-subcat-all" href="' + siteHref(it.href) + '" onclick="window.toggleAbayaMenu()">' +
      "সব " + escHtml(it.label) +
      "</a>" +
      (bullets ? '<ul class="mnp-subcat-list">' + bullets + "</ul>" : "") +
      '<button type="button" class="mnp-subcat-hide" data-mnp-toggle="1">ড্রপডাউন লুকান</button>' +
      "</div>" +
      "</div>"
    );
  }

  function buildMegaMenuBodyHtml(items) {
    var enabledItems = items.filter(function (it) { return it.enabled !== false; });
    var defaultActive = enabledItems[0] || null;

    var pillsHtml = items.filter(function (it) { return !isChildCategory(it.key); }).map(function (it) {
      return renderMegaPill(it, defaultActive && it.key === defaultActive.key);
    }).join("");

    return (
      '<a class="mnp-community-card" href="' + siteHref("/community") + '" onclick="window.toggleAbayaMenu()">' +
      '<span class="mnp-community-ico" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c0-3.2 2.5-5.6 5.5-5.6s5.5 2.4 5.5 5.6"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 13.6c1.8.6 3 2.4 3 4.6"/></svg></span>' +
      '<span class="mnp-community-txt"><strong>কমিউনিটি ফিড</strong><small>ক্রেতাদের ছবি ও রিভিউ</small></span>' +
      '<span class="mnp-community-arrow" aria-hidden="true">&rarr;</span>' +
      "</a>" +
      '<div class="mnp-section-label">কালেকশন</div>' +
      '<div class="mnp-collections">' + pillsHtml + "</div>" +
      (defaultActive ? renderSubcatPanel(defaultActive, items) : "") +
      '<div class="mnp-section-label">তথ্য</div>' +
      '<div class="mnp-info-grid">' +
      '<a class="mnp-info-btn" href="' + siteHref("/about") + '" onclick="window.toggleAbayaMenu()">আমাদের সম্পর্কে</a>' +
      '<a class="mnp-info-btn" href="' + siteHref("/help") + '" onclick="window.toggleAbayaMenu()">সাহায্য ও সাপোর্ট</a>' +
      '<a class="mnp-info-btn" href="' + siteHref("/wishlist") + '" onclick="window.toggleAbayaMenu()">পছন্দের তালিকা</a>' +
      '<a class="mnp-info-btn" href="' + siteHref("/account") + '" onclick="window.toggleAbayaMenu()">আমার অ্যাকাউন্ট</a>' +
      "</div>" +
      '<div class="mnp-section-label">সাহায্য দরকার?</div>' +
      '<a class="mnp-help-card" href="' + HEADER_WHATSAPP + '" target="_blank" rel="noopener">' +
      ICON_CHAT +
      '<span><strong>WhatsApp সাপোর্ট</strong><br><small>তাৎক্ষণিক উত্তর</small></span>' +
      "</a>" +
      '<div class="mnp-footer-tag">' + escHtml(HEADER_BRAND.name).toUpperCase() + " · প্রিমিয়াম মডেস্ট ফ্যাশন</div>"
    );
  }

  function bindMegaMenuEvents(items) {
    var body = document.getElementById("mnpBody");
    if (!body || body._mnpBound) return;
    body._mnpBound = true;
    body.addEventListener("click", function (e) {
      var tog = e.target.closest && e.target.closest("[data-mnp-toggle]");
      if (tog && body.contains(tog)) {
        var box = document.getElementById("mnpSubcat");
        if (!box) return;
        var hidden = box.classList.toggle("is-collapsed");
        var head = box.querySelector(".mnp-subcat-toggle");
        if (head) {
          head.setAttribute("aria-expanded", hidden ? "false" : "true");
          head.innerHTML = head.innerHTML.replace(hidden ? "লুকান" : "দেখান", hidden ? "দেখান" : "লুকান")
            .replace(hidden ? "&#9652;" : "&#9662;", hidden ? "&#9662;" : "&#9652;").replace(hidden ? "▴" : "▾", hidden ? "▾" : "▴");
        }
        return;
      }
      var btn = e.target.closest && e.target.closest(".mnp-pill[data-mnp-key]");
      if (!btn || !body.contains(btn)) return;
      var key = btn.getAttribute("data-mnp-key");
      var it = items.filter(function (x) { return x.key === key; })[0];
      if (!it) return;
      body.querySelectorAll(".mnp-pill").forEach(function (p) { p.classList.remove("mnp-pill-active"); });
      btn.classList.add("mnp-pill-active");
      var existing = document.getElementById("mnpSubcat");
      if (existing) existing.outerHTML = renderSubcatPanel(it, items);
    });
  }

  function applyDynamicNavMenu() {
    var items = buildNavMenuItems();
    if (!items.length) return;
    var desktop = document.querySelector(".desktop-menu ul");
    if (desktop) {
      megaItems = items;
      desktop.innerHTML = items.filter(function (it) { return it.key !== "borka"; }).map(renderDesktopMenuItem).join("") +
        '<li><a class="nav-community" href="' + siteHref("/community") + '">COMMUNITY <span class="nav-feed">FEED</span></a></li>';
      bindMega(desktop.parentNode);
      fitNav();
    }
    var mobile = document.getElementById("mnpBody");
    if (mobile) {
      mobile.innerHTML = buildMegaMenuBodyHtml(items);
      bindMegaMenuEvents(items);
    }
    fixAllPageLinks();
  }

  function fixHeaderLinks(root) {
    if (!root) return;
    root.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (!href || href.indexOf('http') === 0 || href.indexOf('mailto:') === 0 || href.indexOf('tel:') === 0 || href.indexOf('#') === 0) return;
      if (href.charAt(0) === '/' || /^\/[A-Za-z]:/.test(href)) {
        a.setAttribute('href', siteHref(href));
        return;
      }
      if (!/\.html?$/i.test(href) && href.indexOf('?') === -1 && href.indexOf('/') === -1) {
        a.setAttribute('href', siteHref('/' + href));
      }
    });
  }

  /** Breadcrumb / body links — href="/" works on Cloudflare Pages; file:// needs real .html paths */
  function fixAllPageLinks() {
    fixHeaderLinks(document.body);
  }
  var ICON_SEARCH =
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11.5 21C16.7467 21 21 16.7467 21 11.5C21 6.25329 16.7467 2 11.5 2C6.25329 2 2 6.25329 2 11.5C2 16.7467 6.25329 21 11.5 21Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 22L20 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_BAG =
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7.5 7.67V6.7C7.5 4.45 9.31 2.24 11.56 2.03C14.24 1.77 16.5 3.88 16.5 6.51V7.89" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 22H15C19.02 22 19.74 20.39 19.95 18.43L20.7 12.43C20.97 9.99 20.27 8 16 8H8C3.73 8 3.03 9.99 3.3 12.43L4.05 18.43C4.26 20.39 4.98 22 9 22Z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.5 12H15.51" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8.5 12H8.51" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_CHAT =
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.5 19H8c-4 0-6-1-6-6V8c0-4 2-6 6-6h8c4 0 6 2 6 6v5c0 4-2 6-6 6h-.5c-.31 0-.61.15-.8.4l-1.5 2c-.66.88-1.74.88-2.4 0l-1.5-2c-.16-.22-.53-.4-.8-.4z" stroke="currentColor" stroke-width="1.5" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 11h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 11h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8 11h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var ICON_USER =
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 12C14.7614 12 17 9.76142 17 7C17 4.23858 14.7614 2 12 2C9.23858 2 7 4.23858 7 7C7 9.76142 9.23858 12 12 12Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M20.59 22C20.59 18.13 16.74 15 12 15C7.26 15 3.41 18.13 3.41 22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_MENU =
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';
  var ICON_CHEV_LEFT =
    '<svg class="slider-arrow-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
  var ICON_CHEV_RIGHT =
    '<svg class="slider-arrow-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  // "Buy 3 Dresses & Enjoy FREE …" follows Product Manager → Store settings (free delivery from N pieces).
  // With free delivery switched off (0) that line says nationwide home delivery / cash on delivery instead.
  // site-header.js can run before product-config.js, so the slides are updated again once the page has loaded.
  function announcementsForDelivery(list) {
    var d = window.SITE_LINKS && window.SITE_LINKS.delivery;
    var n = d ? parseInt(d.freeQty, 10) : NaN;
    if (!(n >= 0 && n <= 99)) return list;
    return list.map(function (t) {
      t = String(t);
      if (!/free\s+(nationwide\s+)?delivery/i.test(t)) return t;
      if (n === 0) return '🚚 Nationwide Home Delivery · Cash on Delivery';
      return t.replace(/\bBuy \d+ (Dresses|Items|Pieces)\b/i, function (m, w) { return 'Buy ' + n + ' ' + w; });
    });
  }
  function refreshAnnouncementSlides() {
    var wanted = announcementsForDelivery(ANNOUNCEMENTS);
    var slides = document.querySelectorAll('.ann-slide');
    if (slides.length !== wanted.length) return;
    for (var i = 0; i < slides.length; i++) if (slides[i].innerHTML !== wanted[i]) slides[i].innerHTML = wanted[i];
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refreshAnnouncementSlides);
  else setTimeout(refreshAnnouncementSlides, 0);
  window.addEventListener('load', refreshAnnouncementSlides);
  function buildAnnouncementSlidesHtml() {
    return announcementsForDelivery(ANNOUNCEMENTS).map(function (text, i) {
      return '<div class="ann-slide' + (i === 0 ? ' active' : '') + '">' + text + '</div>';
    }).join('');
  }

  function buildTopBarLinksHtml() {
    return TOP_BAR_LINKS.map(function (l) {
      return '<a href="' + l.href + '">' + l.label + '</a>';
    }).join(' | ');
  }

  function buildHeaderHtml() {
    var fbUrl = getSocialUrl('facebook', TOP_BAR_FACEBOOK_FALLBACK);
    return (
    '<header class="abaya-main-header">' +
    '<div class="header-top-bar"><div class="custom-container"><div class="top-bar-content">' +
    '<a href="' + fbUrl + '" target="_blank" rel="noopener noreferrer">Facebook</a> | ' +
    buildTopBarLinksHtml() +
    '</div></div></div>' +
    '<div class="header-middle-nav"><div class="custom-container nav-row">' +
    '<div class="brand-text-logo"><a href="/" class="brand-logo-link" aria-label="' + HEADER_BRAND.name + ' Home">' +
    '<img class="brand-logo-img" src="' + brandLogoUrl(HEADER_BRAND.logoSrc) + '" alt="' + HEADER_BRAND.logoAlt + '" width="220" height="46" decoding="async" fetchpriority="high">' +
  '<span class="brand-logo-fallback" aria-hidden="true">' + HEADER_BRAND.fallbackText + '</span></a></div>' +
    '<nav class="desktop-menu" aria-label="Main"><ul></ul></nav>' +
    '<div class="nav-icons">' +
    '<button type="button" class="nav-icon-btn" id="navSearchOpen" aria-label="Search" aria-expanded="false">' + ICON_SEARCH + '</button>' +
    '<button type="button" class="cart-drawer-trigger" data-cart-trigger="1" style="position:relative" aria-label="Cart">' + ICON_BAG + '<span id="cart-count">0</span></button>' +
    '<a href="' + HEADER_WHATSAPP + '" target="_blank" rel="noopener" aria-label="Message">' + ICON_CHAT + '</a>' +
    '<a href="/account" aria-label="Account">' + ICON_USER + '</a>' +
    '<button type="button" class="nav-menu-btn" onclick="window.toggleAbayaMenu()" aria-label="Menu">' + ICON_MENU + '</button>' +
    '</div></div></div>' +
    '<div class="site-search-drawer" id="siteSearchDrawer" aria-hidden="true" inert>' +
    '<div class="custom-container site-search-inner">' +
    '<div class="site-search-row">' +
    '<form class="site-search-form" id="siteSearchForm" role="search" autocomplete="off">' +
    ICON_SEARCH +
    '<input type="search" id="siteSearchInput" name="q" placeholder="' + SEARCH_PLACEHOLDER + '" autocomplete="off" aria-label="Search products">' +
    '</form>' +
    '<button type="button" class="site-search-close" id="siteSearchClose" aria-label="Close search">&times;</button>' +
    '</div>' +
    '<ul class="site-search-results" id="siteSearchResults" hidden></ul>' +
    '</div></div>' +
    '<div class="header-announcement-bar"><div class="custom-container announcement-slider">' +
    '<button type="button" class="slider-arrow left-arrow" onclick="window.moveAnnouncement(-1)" aria-label="Previous">' + ICON_CHEV_LEFT + '</button>' +
    '<div class="announcement-content">' +
    buildAnnouncementSlidesHtml() +
    '</div>' +
    '<button type="button" class="slider-arrow right-arrow" onclick="window.moveAnnouncement(1)" aria-label="Next">' + ICON_CHEV_RIGHT + '</button>' +
    '</div></div>' +
    '</header>' +
    '<div class="menu-overlay" id="menuOverlay" onclick="window.toggleAbayaMenu()"></div>' +
    '<div class="mobile-nav-panel" id="mobileMenuPanel">' +
    '<div class="mobile-nav-top">' +
    '<span class="mnp-brand">' + escHtml(HEADER_BRAND.name) + '</span>' +
    '<button type="button" class="mnp-close" onclick="window.toggleAbayaMenu()" aria-label="Close menu">&times;</button>' +
    '</div>' +
    '<div class="mnp-body" id="mnpBody"></div>' +
    '</div>'
    );
  }
  var annIdx = 0;
  var annTimer = null;

  function showAnnSlide(index) {
    var slides = document.querySelectorAll('.ann-slide');
    if (!slides.length) return;
    slides.forEach(function (s) { s.classList.remove('active'); });
    annIdx = index;
    if (annIdx >= slides.length) annIdx = 0;
    if (annIdx < 0) annIdx = slides.length - 1;
    slides[annIdx].classList.add('active');
  }

  window.moveAnnouncement = function (step) {
    showAnnSlide(annIdx + step);
  };

  window.toggleAbayaMenu = function () {
    var menu = document.getElementById('mobileMenuPanel');
    var overlay = document.getElementById('menuOverlay');
    if (!menu) return;
    var willOpen = !menu.classList.contains('active');
    if (willOpen && typeof window.closeCartDrawer === 'function') {
      window.closeCartDrawer();
    }
    menu.classList.toggle('active');
    if (overlay) overlay.classList.toggle('active');
  };

  function updateCartBadge(cartLines) {
    var badge = document.getElementById('cart-count');
    if (!badge) return;
    var total = 0;
    try {
      if (Array.isArray(cartLines) && typeof cartTotalQty === 'function') {
        total = cartTotalQty(cartLines);
      } else if (typeof cartTotalQty === 'function' && typeof loadStoreCart === 'function') {
        total = cartTotalQty(loadStoreCart({ readOnly: true }));
      } else {
        var raw = localStorage.getItem('secured_checkout_cart') || localStorage.getItem('category_cart_v2') || localStorage.getItem('user_cart') || localStorage.getItem('cart') || '[]';
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach(function (item) { total += parseInt(item.quantity, 10) || 0; });
        }
      }
    } catch (e) {}
    if (total > 0) {
      badge.textContent = String(total);
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }

  var catalogLoadPromise = null;

  function catalogReady() {
    return !!(
      window.CATALOG_SECTIONS &&
      window.CATALOG_SECTIONS.length &&
      window.CATEGORY_PRODUCTS
    );
  }

  function waitForCatalogReady(done, tries) {
    if (catalogReady() || (tries || 0) > 150) {
      done();
      return;
    }
    setTimeout(function () {
      waitForCatalogReady(done, (tries || 0) + 1);
    }, 25);
  }

  function applyStoreBrandLogo() {
    var brand = window.SITE_LINKS && window.SITE_LINKS.brand;
    var src = brand && typeof brand.logoSrc === "string" ? brand.logoSrc.trim() : "";
    var valid = /^https:\/\/images\.muslimabaya\.com\/images\/uploads\/[a-z0-9_-]+\.webp$/i.test(src) ||
      /^assets\/[a-z0-9._/-]+(?:\?v=[a-z0-9_-]+)?$/i.test(src);
    if (!valid) return;
    var img = document.querySelector(".brand-logo-img");
    if (!img) return;
    var link = img.closest(".brand-logo-link");
    img.onerror = function () {
      img.style.display = "none";
      if (link) link.classList.add("brand-logo-failed");
    };
    img.style.display = "";
    var url = brandLogoUrl(src);
    function show() {
      // An uploaded logo that is only a symbol (about as wide as it is tall) keeps the store name beside it.
      var iconOnly = probe.naturalWidth > 0 && probe.naturalWidth < probe.naturalHeight * 1.8;
      if (link) {
        link.classList.toggle("brand-logo-icon-only", iconOnly);
        if (iconOnly && !link.querySelector(".brand-logo-name")) {
          var words = String(HEADER_BRAND.name || "").trim().split(/\s+/);
          var last = words.pop() || "";
          link.insertAdjacentHTML("beforeend", '<span class="brand-logo-name" aria-hidden="true">' +
            (words.length ? "<small>" + escHtml(words.join(" ")) + "</small>" : "") + "<b>" + escHtml(last) + "</b></span>");
        }
      }
      if (img.getAttribute("src") !== url) img.src = url;
    }
    // The current logo stays until the uploaded one has loaded, so the name never disappears.
    var probe = new Image();
    probe.onload = show;
    probe.src = url;
  }

  function ensureProductCatalog(cb) {
    function finish() {
      if (typeof window.syncCatalogFromSections === "function") {
        window.syncCatalogFromSections();
      }
      applyStoreBrandLogo();
      if (typeof window.refreshFooterShopLinks === "function") {
        window.refreshFooterShopLinks();
      }
      try {
        window.dispatchEvent(new CustomEvent("ma:catalog-ready"));
      } catch (e) {}
      cb();
    }
    if (catalogReady()) {
      finish();
      return;
    }
    // The homepage downloads an ordered static bundle. Wait for it rather than
    // injecting a second copy of its constituent scripts while defer runs.
    var homeBundle = document.querySelector('script[src*="home-render.min.js"]');
    if (homeBundle && homeBundle.getAttribute("data-loaded") !== "1") {
      function bundleFinished() {
        homeBundle.setAttribute("data-loaded", "1");
        ensureProductCatalog(cb);
      }
      homeBundle.addEventListener("load", bundleFinished, { once: true });
      homeBundle.addEventListener("error", bundleFinished, { once: true });
      return;
    }
    if (!catalogLoadPromise) {
      catalogLoadPromise = new Promise(function (resolve) {
        function loadScript(file) {
          return new Promise(function (done) {
            var base = file.split("?")[0];
            var existing = document.querySelector('script[src*="' + base + '"]');
            if (existing) {
              waitForCatalogReady(done, 0);
              return;
            }
            var s = document.createElement("script");
            s.src = siteAssetAbs(file);
            s.async = true;
            s.onload = function () {
              s.setAttribute("data-loaded", "1");
              done();
            };
            s.onerror = function () {
              done();
            };
            document.head.appendChild(s);
          });
        }
        loadScript("product-catalog-sync.js?v=ab0c6a1d0c536477")
          .then(function () {
            return loadScript("product-config.js?v=9f0fe21a5d0fbb0f");
          })
          .then(function () {
            return loadScript("product-utils.js?v=72b921b6721f1fcf");
          })
          .then(function () {
            return loadScript("category-products.js?v=e12061816c7e9d6f");
          })
          .then(function () {
            return loadScript("product-links-data.js?v=202cec5a853e9f49");
          })
          .then(function () {
            return loadScript("product-catalog-loader.js?v=52b440e993917f01");
          })
          .then(function () {
            waitForCatalogReady(resolve, 0);
          });
      });
    }
    catalogLoadPromise.then(finish);
  }

  function flattenCatalog() {
    var all = window.CATEGORY_PRODUCTS || {};
    var nav = window.CATEGORY_NAV || [];
    var hrefByKey = {};
    nav.forEach(function (n) {
      if (n.key) hrefByKey[n.key] = n.href || '/abaya';
    });
    var out = [];
    Object.keys(all).forEach(function (key) {
      (all[key] || []).forEach(function (p) {
        if (!p || !p.name) return;
        if (window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(p, 'search')) return;
        out.push({
          name: p.name,
          href: hrefByKey[key] || '/abaya',
          key: key,
          p: p
        });
      });
    });
    return out;
  }

  function initSiteSearch() {
    var openBtn = document.getElementById('navSearchOpen');
    var drawer = document.getElementById('siteSearchDrawer');
    var closeBtn = document.getElementById('siteSearchClose');
    var form = document.getElementById('siteSearchForm');
    var input = document.getElementById('siteSearchInput');
    var results = document.getElementById('siteSearchResults');
    if (!openBtn || !drawer || !input) return;

    var catalog = [];

    function setSearchOpen(open) {
      document.body.classList.toggle('site-search-open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      if (open) drawer.removeAttribute('inert');
      else drawer.setAttribute('inert', '');
      openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        if (typeof window.closeCartDrawer === 'function') window.closeCartDrawer();
        var menu = document.getElementById('mobileMenuPanel');
        var overlay = document.getElementById('menuOverlay');
        if (menu) menu.classList.remove('active');
        if (overlay) overlay.classList.remove('active');
        window.setTimeout(function () { input.focus(); }, 80);
      } else {
        input.value = '';
        if (results) {
          results.hidden = true;
          results.innerHTML = '';
        }
      }
    }

    function buildSearchMatches(query) {
      var q = String(query || '').trim();
      if (!q) return [];
      var all = window.CATEGORY_PRODUCTS || {};
      var meta = window.CATEGORY_META || {};
      var nav = window.CATEGORY_NAV || [];
      var hrefByKey = {};
      nav.forEach(function (n) {
        if (n.key) hrefByKey[n.key] = n.href || '/abaya';
      });
      if (window.maSearch) {
        var terms = window.maSearch.getTerms(q);
        var seen = {};
        var out = [];
        Object.keys(all).forEach(function (key) {
          var catProducts = all[key] || [];
          var categoryHit = window.maSearch.categoryMatches(key, meta, q);
          catProducts.forEach(function (p) {
            if (!p || !p.name) return;
            if (window.maCatalog && window.maCatalog.listable && !window.maCatalog.listable(p, 'search')) return;
            var id = p.id || p.name;
            if (seen[id]) return;
            if (categoryHit || window.maSearch.productMatches(p, key, meta, q)) {
              seen[id] = true;
              out.push({
                name: p.name,
                href: hrefByKey[key] || '/abaya',
                key: key,
                p: p,
                rank: window.maSearch.searchRank ? window.maSearch.searchRank(p, key, meta, q) : 1,
                i: out.length
              });
            }
          });
        });
        // Best matches first: whole category, then product name, then tags only.
        return out.sort(function (a, b) { return b.rank - a.rank || a.i - b.i; });
      }
      if (!catalog.length) catalog = flattenCatalog();
      var qLower = q.toLowerCase();
      var seenLegacy = {};
      return catalog.filter(function (item) {
        if (item.name.toLowerCase().indexOf(qLower) === -1) return false;
        var id = item.name + '|' + item.href;
        if (seenLegacy[id]) return false;
        seenLegacy[id] = true;
        return true;
      });
    }

    /** Small photo of a search result (same card thumbnails the product cards use) and its full photo as fallback. */
    function searchThumb(p) {
      function abs(raw) {
        if (!raw) return '';
        var u = window.maCatalog && window.maCatalog.resolveImageUrl ? window.maCatalog.resolveImageUrl(raw) : String(raw);
        return /^(?:https?:)?\/\//i.test(u) ? u : siteAssetAbs(u);
      }
      var full = abs(p.image || p.img);
      var m = full.replace(/^\//, '');
      var small = abs(p.imageCard) || (/^images\/(?!card\/|uploads\/|hero-banner\/)[^?#]+$/.test(m) ? siteAssetAbs('images/card/' + m + '.webp') : full);
      return { src: small, full: full };
    }

    function renderResults(items) {
      if (!results) return;
      if (!items.length) {
        var typed = input.value.trim();
        results.hidden = !typed;
        results.innerHTML = typed ? '<li class="site-search-empty">“' + escHtml(typed) + '” নামে কোনো প্রোডাক্ট পাওয়া যায়নি। অন্য শব্দে খুঁজে দেখুন।</li>' : '';
        return;
      }
      results.innerHTML = items
        .slice(0, 8)
        .map(function (item) {
          var q = encodeURIComponent(input.value.trim());
          var p = item.p || {};
          // Straight to the product; a product without an ID still opens its category with the search applied.
          var href = p.id ? siteHref('/product/' + encodeURIComponent(p.id)) : siteHref(item.href) + (q ? '?q=' + q : '');
          var pic = searchThumb(p);
          var price = typeof window.maFormatPriceHtml === 'function'
            ? window.maFormatPriceHtml(p, null, parseInt(p.price, 10) || 0)
            : (parseInt(p.price, 10) ? '\u09F3' + parseInt(p.price, 10) : '');
          return '<li><a href="' + escHtml(href) + '">' +
            (pic.src ? '<img src="' + escHtml(pic.src) + '" data-full="' + escHtml(pic.full) + '" alt="" width="48" height="60" loading="lazy" decoding="async"' +
              ' onerror="var f=this.getAttribute(\'data-full\');this.removeAttribute(\'data-full\');if(f&&f!==this.getAttribute(\'src\'))this.src=f;else this.style.visibility=\'hidden\'">' : '') +
            '<span class="site-search-name">' + escHtml(item.name) + '</span>' +
            (parseInt(p.price, 10) ? '<span class="site-search-price">' + price + '</span>' : '') +
            '</a></li>';
        })
        .join('') +
        (items.length > 8 ? '<li><button type="submit" form="siteSearchForm" class="site-search-more">আরও ফলাফল দেখুন →</button></li>' : '');
      results.hidden = false;
    }

    function runSearch() {
      var q = input.value.trim();
      if (!q) {
        renderResults([]);
        return;
      }
      ensureProductCatalog(function () {
        renderResults(buildSearchMatches(q));
      });
    }

    openBtn.addEventListener('click', function () {
      var willOpen = !document.body.classList.contains('site-search-open');
      setSearchOpen(willOpen);
      if (willOpen) ensureProductCatalog(function () { catalog = flattenCatalog(); });
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', function () { setSearchOpen(false); });
    }

    document.addEventListener('click', function (e) {
      if (!document.body.classList.contains('site-search-open')) return;
      if (drawer.contains(e.target) || openBtn.contains(e.target)) return;
      setSearchOpen(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.body.classList.contains('site-search-open')) {
        setSearchOpen(false);
      }
    });

    input.addEventListener('input', runSearch);

    try {
      var urlQ = new URLSearchParams(window.location.search).get('q');
      if (urlQ) input.value = urlQ;
    } catch (prefillErr) {}

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = input.value.trim();
        if (!q) return;
        ensureProductCatalog(function () {
          var href = '/abaya';
          if (window.maSearch) {
            href = window.maSearch.pickRedirectHref(
              q,
              window.CATEGORY_NAV,
              window.CATEGORY_META,
              window.CATEGORY_PRODUCTS
            );
          } else {
            if (!catalog.length) catalog = flattenCatalog();
            var matches = buildSearchMatches(q);
            if (matches.length) href = matches[0].href;
          }
          window.location.href = siteHref(href) + '?q=' + encodeURIComponent(q);
        });
      });
    }
  }

  var headerOffsetFrame = 0;
  var lastHeaderHeight = 0;
  var headerSizeObserver = null;

  function syncSiteHeaderOffset() {
    var mount = document.getElementById('site-header-mount');
    if (!mount) return;
    // The header itself is position:fixed (see .abaya-main-header in
    // site-header.css), so it's removed from normal document flow —
    // measuring mount.offsetHeight here only reports the mount's own
    // static placeholder height (min-height:148px), completely
    // disconnected from the real header's rendered height. That mismatch
    // is what let the fixed header float taller than its reserved space
    // and cover the top of whatever came after it (e.g. the homepage
    // hero banner). Measure the actual fixed header element instead, and
    // push that real height back onto the placeholder so they always match.
    var header = mount.querySelector('.abaya-main-header') || mount.firstElementChild;
    var realHeight = header ? header.offsetHeight : mount.offsetHeight;
    if (realHeight && realHeight !== lastHeaderHeight) {
      lastHeaderHeight = realHeight;
      mount.style.minHeight = realHeight + 'px';
      document.documentElement.style.setProperty('--site-header-h', realHeight + 'px');
    }
  }

  function scheduleSiteHeaderOffset() {
    if (headerOffsetFrame) return;
    headerOffsetFrame = window.requestAnimationFrame(function () {
      headerOffsetFrame = 0;
      syncSiteHeaderOffset();
    });
  }

  function observeSiteHeaderSize(mount) {
    var header = mount.querySelector('.abaya-main-header') || mount.firstElementChild;
    if (header && typeof window.ResizeObserver === 'function') {
      if (headerSizeObserver) headerSizeObserver.disconnect();
      headerSizeObserver = new window.ResizeObserver(scheduleSiteHeaderOffset);
      headerSizeObserver.observe(header);
    } else {
      // Mobile browser chrome can resize the viewport height during a swipe.
      // Only a width change needs a new header measurement in this fallback.
      var width = document.documentElement.clientWidth || window.innerWidth;
      window.addEventListener('resize', function () {
        var nextWidth = document.documentElement.clientWidth || window.innerWidth;
        if (nextWidth === width) return;
        width = nextWidth;
        scheduleSiteHeaderOffset();
      }, { passive: true });
      if (header) header.addEventListener('transitionend', scheduleSiteHeaderOffset);
    }
  }

  var prefetchedUrls = Object.create(null);
  var prefetchTimer = 0;

  function canPrefetch() {
    try {
      var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && (conn.saveData || /(^2g$|^slow-2g$)/.test(String(conn.effectiveType || '')))) return false;
    } catch (e) {}
    return true;
  }

  function prefetchPage(url) {
    if (!url || prefetchedUrls[url] || !canPrefetch()) return;
    prefetchedUrls[url] = true;
    var link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'document';
    link.href = url;
    document.head.appendChild(link);
  }

  function resolveInternalUrl(anchor) {
    if (!anchor) return '';
    var href = anchor.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || /^mailto:|^tel:|^javascript:/i.test(href)) return '';
    if (/^https?:\/\//i.test(href)) {
      try {
        var target = new URL(href, window.location.href);
        if (target.origin !== window.location.origin) return '';
        href = target.pathname + target.search;
      } catch (err) {
        return '';
      }
    }
    if (href.charAt(0) === '/' || /^\/[A-Za-z]:/.test(href)) return siteHref(href);
    if (/\.html?$/i.test(href) || href.indexOf('?') >= 0) return href;
    return '';
  }

  function initFastNavigation() {
    if (!canPrefetch()) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    /* Only the link the visitor hovers / touches / focuses is prefetched (below).
       Blanket "warm every popular page" prefetching was removed: it fetched ~11 HTML
       pages (incl. checkout) on every page load, wasting mobile data and logging 503s. */

    function schedulePrefetch(anchor) {
      var url = resolveInternalUrl(anchor);
      if (!url) return;
      clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(function () {
        prefetchPage(url);
      }, 45);
    }

    document.addEventListener('mouseover', function (ev) {
      var anchor = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (anchor) schedulePrefetch(anchor);
    }, true);

    document.addEventListener('focusin', function (ev) {
      var anchor = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (anchor) schedulePrefetch(anchor);
    }, true);
  }

  function mountHeader() {
    var mount = document.getElementById('site-header-mount');
    if (!mount) return;
    mount.innerHTML = buildHeaderHtml();
    mount.querySelectorAll(".brand-logo-img[data-src]").forEach(function (img) {
      var link = img.closest(".brand-logo-link");
      img.src = siteAsset(img.getAttribute("data-src") || "assets/logo-muslim-abaya.svg");
      img.onerror = function () {
        img.style.display = "none";
        if (link) link.classList.add("brand-logo-failed");
      };
    });
    fixHeaderLinks(mount);
    document.body.classList.add('global-layout');
    document.body.classList.add('has-sticky-header');
    if (typeof syncCartBadgeFromStore === "function") {
      syncCartBadgeFromStore();
    } else {
      updateCartBadge();
    }
    initSiteSearch();
    ensureProductCatalog(function () {
      var applyNav = function () {
        applyDynamicNavMenu();
        scheduleSiteHeaderOffset();
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(applyNav, { timeout: 600 });
      } else {
        applyNav();
      }
    });
    // Measure in the next frame (and via ResizeObserver) instead of right now: reading the header
    // height here forced a full-page layout while the rest of the page was still being built.
    scheduleSiteHeaderOffset();
    observeSiteHeaderSize(mount);
    if (document.fonts && typeof document.fonts.ready === 'object' && document.fonts.ready.then) {
      document.fonts.ready.then(scheduleSiteHeaderOffset);
    }
    if (annTimer) clearInterval(annTimer);
    annTimer = setInterval(function () { window.moveAnnouncement(1); }, 4000);
    initFastNavigation();
    fixAllPageLinks();
  }

  window.updateCartBadge = updateCartBadge;
  window.initFastNavigation = initFastNavigation;
  window.prefetchPage = prefetchPage;
  window.syncSiteHeaderOffset = syncSiteHeaderOffset;
  window.siteHref = siteHref;
  window.siteAsset = siteAsset;
  window.siteAssetAbs = siteAssetAbs;
  window.fixAllPageLinks = fixAllPageLinks;
  window.applyDynamicNavMenu = applyDynamicNavMenu;

  function ensureCartDrawerAssets() {
    if (!document.querySelector('link[href*="cart-drawer.css"], link[href*="cart-drawer.min.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = siteAssetAbs('cart-drawer.css?v=240572a95b17c0f7');
      document.head.appendChild(link);
    }
    if (document.querySelector('script[src*="cart-drawer.js"]')) return;
    if (!document.querySelector('link[href*="qty-stepper.css"]')) {
      var qtyCss = document.createElement('link');
      qtyCss.rel = 'stylesheet';
      qtyCss.href = siteAssetAbs('qty-stepper.css?v=cb5533d3baadf468');
      document.head.appendChild(qtyCss);
    }
    var s = document.createElement('script');
    s.src = siteAssetAbs('cart-drawer.js?v=8a0d2d850d4a01e6');
    s.defer = true;
    document.body.appendChild(s);
  }

  // Tracking (GTM → Meta pixel/CAPI, GA, TikTok) runs only on the live domains, so local
  // tests (127.0.0.1), *.pages.dev previews and copies of the site never send events into
  // the real Meta dataset.
  function isLiveTrackingHost() {
    return /^(www\.)?muslimabaya\.com$|^shop\.muslimabaya\.com$/i.test(location.hostname);
  }

  function ensureGtmLoaded() {
    if (window.__maGtmLoaded) return;
    if (!isLiveTrackingHost()) { window.__maGtmLoaded = true; return; }
    if (window.MaTrackGuard && window.MaTrackGuard.blocked()) { window.__maGtmLoaded = true; return; }
        var hasInlineGtm = !!document.querySelector('script[src*="muslimabaya.com/gtm.js?id=' + GTM_ID + '"]');
    if (hasInlineGtm) {
      window.__maGtmLoaded = true;
      return;
    }
    window.__maGtmLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var gtmScript = document.createElement('script');
    gtmScript.async = true;
    gtmScript.src = 'https://muslimabaya.com/gtm.js?id=' + GTM_ID;
    document.head.appendChild(gtmScript);
  }

  // Small switch shown only on the owner's own device (never to customers): shows whether
  // tracking is off here and turns 60-minute test tracking on/off. The page reloads so the
  // pixels load (or stop) cleanly.
  function mountOwnDeviceTrackingSwitch() {
    var guard = window.MaTrackGuard;
    if (!guard || !guard.isOwnDevice() || !isLiveTrackingHost()) return;
    if (document.getElementById('maTrackSwitch')) return;
    var until = guard.testUntil();
    var box = document.createElement('div');
    box.id = 'maTrackSwitch';
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:10px;bottom:136px;z-index:2147483000;display:flex;align-items:center;gap:8px;' +
      'padding:6px 6px 6px 10px;border-radius:999px;font:600 12px/1.2 system-ui,-apple-system,"Noto Sans Bengali",sans-serif;' +
      'box-shadow:0 4px 14px rgba(0,0,0,.18);color:#fff;background:' + (until ? '#b42318' : '#1f2937');
    var label = document.createElement('span');
    var mins = until ? Math.max(1, Math.ceil((until - Date.now()) / 60000)) : 0;
    label.textContent = until ? ('টেস্ট ট্র্যাকিং চালু (' + mins + ' মিনিট)') : 'ট্র্যাকিং বন্ধ (আপনার ডিভাইস)';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = until ? 'বন্ধ করুন' : 'টেস্ট চালু';
    btn.style.cssText = 'border:0;border-radius:999px;padding:5px 10px;font:inherit;cursor:pointer;background:#fff;color:#111';
    btn.addEventListener('click', function () {
      if (guard.testUntil()) guard.stopTest(); else guard.startTest();
      location.reload();
    });
    box.appendChild(label);
    box.appendChild(btn);
    document.body.appendChild(box);
    // When the 60 minutes end, events on this page stop at once (each event re-checks);
    // only the label is refreshed, so a half-filled test form is not lost.
    if (until) setTimeout(function () { box.remove(); mountOwnDeviceTrackingSwitch(); }, Math.max(1000, until - Date.now() + 500));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountOwnDeviceTrackingSwitch);
  else mountOwnDeviceTrackingSwitch();

  /* Run non-urgent work (tracking, chat widget) only when the visitor is not in the middle of a
     swipe: waits until the page has been still for 0.7 s (at most ~6 s more), then an idle slot.
     Heavy scripts that start mid-scroll are what make phone scrolling stutter. */
  (function () {
    var lastMove = 0;
    function noteMove() { lastMove = Date.now(); }
    window.addEventListener('scroll', noteMove, { passive: true });
    window.addEventListener('touchmove', noteMove, { passive: true });
    window.maRunWhenStill = function (fn) {
      var waits = 0;
      function attempt() {
        if (Date.now() - lastMove < 700 && waits < 8) { waits++; window.setTimeout(attempt, 750); return; }
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(function () { fn(); }, { timeout: 2000 });
        else fn();
      }
      attempt();
    };
  })();

  /** True when this page was opened from an ad link (click ID or paid utm tags in the address). */
  function isAdVisit() {
    return /[?&](fbclid|gclid|gbraid|wbraid|ttclid)=[^&]/i.test(location.search) ||
      /[?&]utm_medium=(paid|cpc|ppc|paid_social|paidsocial)(&|$)/i.test(location.search);
  }

  /** GTM — first user gesture or tab hide (keeps Ads pixels, stays off the LCP path) */
  function scheduleDeferredGtm() {
    if (window.__maGtmScheduled) return;
    window.__maGtmScheduled = true;
    var fired = false;
    function run() {
      if (fired) return;
      fired = true;
      ensureGtmLoaded();
    }
    /* Load GTM ~3 s after the page has loaded, in an idle slot. Waiting for the first scroll/tap
       instead made the heavy tracking scripts start exactly while the visitor began browsing. */
    function afterLoad() {
      window.setTimeout(function () {
        window.maRunWhenStill(run);
      }, 3000);
    }
    /* A visitor who came from an ad was paid for, and many leave before "load + 3 s" on a slow phone. Meta then
       never hears of the visit (fewer landing page views, no signal to learn from). For them GTM starts as soon as
       the page has painted; everyone else keeps the later start. */
    if (isAdVisit()) {
      window.requestAnimationFrame(function () { window.requestAnimationFrame(function () { window.setTimeout(run, 200); }); });
    } else if (document.readyState === 'complete') afterLoad();
    else window.addEventListener('load', afterLoad, { once: true });
    window.addEventListener('pagehide', run, { once: true });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') run();
    });
  }
  function runHeaderBoot() {
    // product-config.js is loaded as a deferred script before DOMContentLoaded;
    // let the owner-managed store logo override the theme's default brand asset.
    var storeBrand = window.SITE_LINKS && window.SITE_LINKS.brand;
    // storeBrand.logoSrc itself is applied by applyStoreBrandLogo(), which also keeps the store name visible.
    // product-config.js (where it is saved) can run after this file, so it is applied again once that has run.
    // After the page has loaded, so the logo file does not compete with the first product photo (mobile LCP).
    window.addEventListener('load', applyStoreBrandLogo, { once: true });
    if (storeBrand && storeBrand.logoAlt) HEADER_BRAND.logoAlt = storeBrand.logoAlt;
    mountHeader();
    ensureCartDrawerAssets();
    scheduleDeferredGtm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runHeaderBoot);
  } else {
    runHeaderBoot();
  }
})();

