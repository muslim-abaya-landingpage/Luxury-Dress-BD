/**
 * shop.muslimabaya.com editor (admin-shop-landing.html). Owner only; everything goes through
 * POST /api/shop-landing-admin. Prices, stock and sizes are shown here but changed in Product Manager.
 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var SHOP = "https://shop.muslimabaya.com/";
  var data = null;    // the last answer of the API
  var content = null; // what the form is editing
  var dirty = false;
  var LIMIT = { images: 15, reviews: 30 };
  var ERRORS = {
    NOT_MIGRATED: "এই পাতার ডাটাবেস টেবিল এখনো তৈরি হয়নি। টেবিল বসানোর পর এটি চালু হবে।",
    NOT_CONFIGURED: "এই সাইটে ডাটাবেস যুক্ত নেই।",
    NOT_LOGGED_IN: "লগইনের সময় শেষ। আবার লগইন করুন।",
    OWNER_ONLY: "শুধু মালিকের অ্যাকাউন্ট থেকে এই পেজ বদলানো যায়।",
    AUTH_UNAVAILABLE: "লগইন যাচাই করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    CATALOG_UNAVAILABLE: "পণ্যের তালিকা পড়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    CONFLICT: "এর মধ্যে অন্য কোথাও থেকে সেভ করা হয়েছে। পাতাটি রিফ্রেশ করে আবার বদলান।",
    TOO_LARGE: "লেখা খুব বেশি বড়। কিছু কমিয়ে আবার সেভ করুন।",
    MISSING_TEXT: "SEO শিরোনাম, অর্ডার বোতাম, পণ্য বাছাই ও অর্ডার ফর্মের লেখা ফাঁকা রাখা যাবে না।",
    BAD_PHONE: "ফোন ও WhatsApp নম্বর ১১ ডিজিটের বাংলাদেশি নম্বর হতে হবে।",
    NO_IMAGE: "উপরের ছবিতে অন্তত একটি ছবি দিন।",
    BAD_IMAGE: "একটি ছবির লিংক ঠিক নেই। ছবিটি বাদ দিয়ে আবার যোগ করুন।",
    TOO_MANY_IMAGES: "ছবি বেশি হয়ে গেছে। কিছু ছবি বাদ দিন।",
    BAD_DATE: "অফার শেষের সময় ঠিক নেই।",
    BAD_PRODUCTS: "প্রতিটি পণ্যের নাম লিখুন। পেজে ১ থেকে ৮টি পণ্য রাখা যায়।",
    PRODUCT_NOT_FOUND: "পণ্যটি Product Manager-এ নেই বা প্রকাশিত নেই।",
    TYPE_NOT_FOUND: "পণ্যের ধরনটি আর নেই। অন্য ধরন বাছুন।",
    NOT_SUPPORTED: "এই পণ্যের সাইজ বা ভ্যারিয়েশনের নিয়ম এই পেজে চলে না। অন্য পণ্য বাছুন।"
  };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /** Photos that belong to the shop page itself are stored as images/… or reviews/…. */
  function src(u) { return /^(images|reviews)\//.test(u) ? SHOP + u : u; }
  function productOf(id) {
    var find = function (x) { return data.products.filter(function (p) { return p.id === x; })[0]; };
    return find(id) || find(data.former[id]) || null;
  }
  function typeOf(product, name) {
    var same = function (s) { return String(s || "").toLowerCase().replace(/\s+/g, ""); };
    return product && product.types.filter(function (t) { return product.types.length === 1 && !t.name || same(t.name) === same(name); })[0] || null;
  }
  function api(action, body) {
    var s = window.MaAdmin.getSession();
    return fetch("/api/shop-landing-admin", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ Token: s && s.token, action: action }, body || {}))
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (res.ok) return res;
      throw Object.assign(new Error((res.detail ? res.detail + ": " : "") + (ERRORS[res.error] || "কাজটি হয়নি (" + res.error + ")। আবার চেষ্টা করুন।")), { known: true });
    }).catch(function (e) { throw e.known ? e : new Error("সার্ভারের উত্তর পাওয়া যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।"); });
  }
  function notice(text, bad) {
    var n = $("slNotice");
    n.hidden = !text; n.textContent = text || ""; n.className = "adm-panel lp-notice " + (bad ? "is-bad" : "is-ok");
  }
  function note(text, bad) { $("slNote").textContent = text; $("slNote").className = bad ? "is-bad" : ""; }
  function changed() { dirty = true; note("সেভ হয়নি"); }
  function when(t) { return new Date(t).toLocaleString("bn-BD", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }

  /* ---------- Form ---------- */
  function field(el) { return el.getAttribute("data-text").split("."); }
  var texts = Array.prototype.slice.call(document.querySelectorAll("[data-text]"));
  function toDhaka(iso) { return iso ? new Date(Date.parse(iso) + 6 * 3600000).toISOString().slice(0, 16) : ""; }

  function paint() {
    texts.forEach(function (el) { var f = field(el); el.value = content[f[0]][f[1]] || ""; });
    $("slFeatures").value = content.sections.features.join("\n");
    $("slEnds").value = toDhaka(content.hero.offerEndsAt);
    paintPhotos("images"); paintPhotos("reviews"); paintProducts();
  }
  function paintMeta() {
    var d = data.delivery;
    $("slDelivery").innerHTML = "ডেলিভারি চার্জ: ঢাকার ভিতরে ৳" + d.dhaka + ", বাইরে ৳" + d.outside + (d.freeQty ? ", " + d.freeQty + "টি বা বেশি নিলে ফ্রি" : "") + '। মূল সাইটের একই নিয়ম। <a href="product-manager.html#store-settings" target="_blank" rel="noopener">বদলান</a>';
    $("slVersions").innerHTML = data.versions.map(function (v, i) { return '<option value="' + v.version + '">' + esc(when(v.savedAt)) + (i ? "" : " (এখন লাইভ)") + "</option>"; }).join("") + '<option value="0">পেজের প্রথম লেখা ও ছবি</option>';
  }
  function kindOf(el, name) { return el.getAttribute(name) === "images" ? "images" : "reviews"; }
  function photosOf(kind) { return kind === "images" ? content.hero.images : content.reviews; }
  function paintPhotos(kind) {
    var list = photosOf(kind);
    $(kind === "images" ? "slImages" : "slReviews").innerHTML = list.map(function (u, i) {
      var n = i + 1;
      return '<figure><img src="' + esc(src(u)) + '" alt="ছবি ' + n + '" loading="lazy"><div data-kind="' + kind + '" data-i="' + i + '">' +
        '<button type="button" data-move="-1" aria-label="ছবি ' + n + ' আগে নিন"' + (i ? "" : " disabled") + '>‹</button>' +
        '<button type="button" data-move="0" aria-label="ছবি ' + n + ' বাদ দিন">×</button>' +
        '<button type="button" data-move="1" aria-label="ছবি ' + n + ' পরে নিন"' + (n < list.length ? "" : " disabled") + ">›</button></div></figure>";
    }).join("") || '<p class="lp-hint">কোনো ছবি নেই।</p>';
  }
  function paintProducts() {
    $("slProducts").innerHTML = content.products.map(function (p, i) {
      var product = productOf(p.catalogId), type = typeOf(product, p.productType);
      var options = data.products.map(function (x) { return '<option value="' + esc(x.id) + '"' + (product === x ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("");
      var types = product && product.types[0].name ? '<label>পণ্যের ধরন<select data-p="productType">' + (type ? "" : '<option value="">বাছুন</option>') + product.types.map(function (t) {
        return '<option value="' + esc(t.name) + '"' + (t === type ? " selected" : "") + ">" + esc(t.name) + " (৳" + t.price + ")</option>";
      }).join("") + "</select></label>" : "";
      var price = !type ? '<span class="is-warn">এই পণ্যটি এখন বিক্রি করা যাচ্ছে না, তাই পেজে দেখাচ্ছে না। নিচে পণ্য ও ধরন ঠিক করুন।</span>'
        : "<b>৳" + type.price + "</b>" + (type.regularPrice ? "<s>৳" + type.regularPrice + "</s> " : "") + (product.inStock ? "স্টকে আছে" : '<span class="is-warn">স্টক শেষ</span>') + " · সাইজ " + esc(type.sizes.join(", "));
      return '<div class="sl-product" data-i="' + i + '"><div class="sl-top"><button type="button" data-do="photo" aria-label="' + esc(p.name || "পণ্য") + ': ছবি বদলান">' + (p.image ? '<img src="' + esc(src(p.image)) + '" alt="">' : "") + "<span>ছবি বদলান</span></button>" +
        '<div class="sl-price">' + price + (product ? '<br><a href="product-manager.html?edit=' + encodeURIComponent(product.id) + '" target="_blank" rel="noopener">দাম ও স্টক বদলান</a>' : "") + "</div></div>" +
        '<div class="sl-two"><label>পেজে যে নাম দেখাবে<input data-p="name" maxlength="120" value="' + esc(p.name) + '"></label><label>নামের নিচের লেখা<input data-p="details" maxlength="160" value="' + esc(p.details) + '"></label>' +
        '<label>মূল পণ্য (Product Manager)<select data-p="catalogId">' + (product ? "" : '<option value="">বাছুন</option>') + options + "</select></label>" + types +
        '<label>রং <small>অর্ডারে লেখা থাকবে</small><input data-p="color" maxlength="60" value="' + esc(p.color) + '"></label></div>' +
        '<label class="lp-check"><input type="checkbox" data-p="askSize"' + (p.askSize ? " checked" : "") + "> গ্রাহক সাইজ বাছবেন</label>" +
        (content.products.length > 1 ? '<button type="button" class="adm-btn adm-btn-secondary" data-do="remove">পেজ থেকে বাদ দিন</button>' : "") + "</div>";
    }).join("");
    $("slAddProduct").hidden = content.products.length >= 8;
  }

  /** Every photo the page uses, so the media library does not delete one of them. */
  function usedBy(value) {
    var all = content.hero.images.concat(content.reviews, content.products.map(function (p) { return p.image; }));
    return all.indexOf(value) >= 0 ? ["shop.muslimabaya.com"] : [];
  }
  function pick(options, done) {
    window.MaMediaLibrary.open(Object.assign({ fileBase: "shop-landing", usedBy: usedBy, onSelect: function (items) {
      done(items.map(function (it) { return new URL(it.url, location.origin + "/").href; })); changed();
    } }, options));
  }

  $("slForm").addEventListener("submit", function (e) { e.preventDefault(); });
  $("slForm").addEventListener("input", function (e) {
    var el = e.target, name = el.getAttribute("data-text"), key = el.getAttribute("data-p");
    if (el.id === "slVersions") return;
    if (name) { var f = field(el); content[f[0]][f[1]] = el.value; }
    else if (el.id === "slFeatures") content.sections.features = el.value.split("\n");
    else if (el.id === "slEnds") content.hero.offerEndsAt = el.value ? new Date(el.value + ":00+06:00").toISOString() : "";
    else if (key) {
      var p = content.products[Number(el.closest("[data-i]").getAttribute("data-i"))];
      p[key] = el.type === "checkbox" ? el.checked : el.value;
      if (key === "catalogId") {
        var product = productOf(p.catalogId);
        p.productType = product ? product.types[0].name : "";
        if (product) { p.name = product.name; p.details = ""; p.color = ""; if (product.image) p.image = new URL(product.image, location.origin + "/").href; }
      }
      if (key === "catalogId" || key === "productType") paintProducts();
    }
    changed();
  });
  $("slForm").addEventListener("click", function (e) {
    var move = e.target.closest("[data-move]"), add = e.target.closest("[data-photos]"), act = e.target.closest("[data-do]");
    if (move) {
      var box = move.closest("[data-kind]"), kind = kindOf(box, "data-kind"), i = Number(box.getAttribute("data-i")), step = Number(move.getAttribute("data-move"));
      var item = photosOf(kind).splice(i, 1)[0];
      if (step) photosOf(kind).splice(i + step, 0, item);
      paintPhotos(kind); changed();
    } else if (add) {
      var k = kindOf(add, "data-photos"), room = LIMIT[k] - photosOf(k).length;
      if (room < 1) return note(ERRORS.TOO_MANY_IMAGES, true);
      pick({ title: "ছবি যোগ করুন", button: "যোগ করুন", multiple: true, max: room }, function (urls) {
        urls.forEach(function (u) { if (photosOf(k).indexOf(u) < 0) photosOf(k).push(u); });
        paintPhotos(k);
      });
    } else if (act) {
      var n = Number(act.closest("[data-i]").getAttribute("data-i"));
      if (act.getAttribute("data-do") === "photo") return pick({ title: "পণ্যের ছবি", button: "এই ছবি দিন" }, function (urls) { content.products[n].image = urls[0]; paintProducts(); });
      if (!window.confirm("পণ্যটি এই পেজ থেকে বাদ দেবেন? মূল পণ্যটি Product Manager-এ থাকবে।")) return;
      content.products.splice(n, 1); paintProducts(); changed();
    }
  });
  $("slAddProduct").addEventListener("click", function () {
    var used = content.products.map(function (p) { return p.catalogId; });
    var p = data.products.filter(function (x) { return used.indexOf(x.id) < 0 && x.inStock; })[0] || data.products[0];
    if (!p) return note(ERRORS.CATALOG_UNAVAILABLE, true);
    content.products.push({ id: "item-" + Date.now().toString(36), name: p.name, details: "", image: p.image ? new URL(p.image, location.origin + "/").href : content.hero.images[0], catalogId: p.id, productType: p.types[0].name, color: "", askSize: true });
    paintProducts(); changed();
  });
  $("slOpen").addEventListener("click", function () {
    if (dirty && !window.confirm("সেভ না করা পরিবর্তন হারিয়ে যাবে। আগের সেভ আনবেন?")) return;
    api("open", { version: Number($("slVersions").value) }).then(function (res) {
      content = res.content; paint(); changed(); note("আগের সেভ ফর্মে এসেছে। লাইভ করতে সেভ করুন।"); window.scrollTo(0, 0);
    }).catch(function (e) { note(e.message, true); });
  });

  function take(res) { data = res; content = JSON.parse(JSON.stringify(res.content)); dirty = false; paint(); paintMeta(); }
  $("slSave").addEventListener("click", function () {
    var b = $("slSave");
    b.disabled = true; note("সেভ হচ্ছে…"); notice("");
    api("save", { version: data.version, content: content }).then(function (res) { take(res); note("সেভ হয়েছে। এক মিনিটের মধ্যে পেজে দেখা যাবে।"); })
      .catch(function (e) { note(e.message, true); }).then(function () { b.disabled = false; });
  });
  window.addEventListener("beforeunload", function (e) { if (dirty) e.preventDefault(); });

  window.MaAdminShell.start(function () {
    if (dirty) return;
    api("get").then(function (res) { take(res); note(""); notice(""); $("slForm").hidden = false; $("slActions").hidden = false; })
      .catch(function (e) { notice(e.message, true); });
  });
})();
