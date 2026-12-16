/**
 * Single cart format for homepage + category + checkout.
 * Array: [{ id, name, price, quantity, image? }]
 */
(function (global) {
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

  var BDT = "\u09F3";

  global.MA_BDT = BDT;
  global.formatBdt = function formatBdt(amount) {
    var n = Number(amount);
    if (!isFinite(n)) n = 0;
    return BDT + n.toLocaleString("en-BD", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  };

  var CATALOG = [
    { id: "DR-01", name: "Baby Pink Floral", price: 550, image: "images/Baby-Pink-Floral-Print.jpeg", category: "premium-two-piece" },
    { id: "DR-08", name: "Black Base Rose", price: 550, image: "images/Black-Base-Rose-Floral.jpeg", category: "premium-two-piece" },
    { id: "DR-16", name: "Black White Polka", price: 550, image: "images/Black-White-Polka-Dots.jpeg", category: "premium-two-piece" },
    { id: "DR-23", name: "Royal Blue Golden", price: 550, image: "images/Royal-Blue-Golden-Floral-Print.jpeg", category: "premium-two-piece" },
    { id: "DR-28", name: "Pink Floral Printed Co-ord Set", price: 550, image: "images/premium-pink-floral-co-ord-set.webp", category: "premium-two-piece" },
    {
      id: "DR-29",
      name: "Baby Pink / Light Pink",
      price: 550,
      image: "https://github.com/muslim-abaya-landingpage/Luxury-Dress-BD/blob/main/images/Baby%20PinkLight%20Pink.jpeg?raw=1",
      category: "premium-two-piece"
    },
    {
      id: "DR-30",
      name: "Sage Green / Mint Green",
      price: 550,
      image: "https://github.com/muslim-abaya-landingpage/Luxury-Dress-BD/blob/main/images/Sage%20GreenMint%20Green.jpeg?raw=1",
      category: "premium-two-piece"
    }
  ];

  var PLACEHOLDER_IMG = "Baby-Pink-Floral-Print.jpeg";

  function findCatalogProductFull(id, name) {
    var nid = String(id || "").trim();
    var nname = String(name || "").trim().toLowerCase();
    var i;
    for (i = 0; i < CATALOG.length; i++) {
      if (nid && CATALOG[i].id === nid) {
        if (!nname || namesLikelySameProduct(nname, CATALOG[i].name)) return CATALOG[i];
      }
      if (nname && String(CATALOG[i].name || "").trim().toLowerCase() === nname) return CATALOG[i];
    }
    var cats = (typeof window !== "undefined" && window.CATEGORY_PRODUCTS) || {};
    var keys = Object.keys(cats);
    var k;
    for (k = 0; k < keys.length; k++) {
      var list = cats[keys[k]];
      if (!Array.isArray(list)) continue;
      for (i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p) continue;
        if (nid && String(p.id || "").trim() === nid) {
          return Object.assign({ category: p.category || keys[k] }, p);
        }
        if (nname && String(p.name || "").trim().toLowerCase() === nname) {
          return Object.assign({ category: p.category || keys[k] }, p);
        }
      }
    }
    return null;
  }

  function resolveItemImage(item) {
    if (!item) return "";
    var stored = String(item.image || item.img || "").trim();
    if (stored) return stored;
    var cat = item.id ? CATALOG.find(function (p) { return p.id === item.id; }) : findByName(item.name);
    if (!cat) cat = findCatalogProductFull(item.id, item.name);
    if (cat && cat.image) return cat.image;
    return "";
  }

  /** Full https URL for Google Sheet IMAGE() and external tools. */
  function resolveAbsoluteStoreImageUrl(item) {
    var raw = resolveItemImage(item);
    if (!raw) return "";
    raw = String(raw).trim();
    if (/^https?:\/\//i.test(raw)) {
      if (raw.indexOf("github.com") !== -1 && raw.indexOf("/blob/") !== -1) {
        raw = raw.replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/");
        raw = raw.replace(/\?raw=1$/i, "");
      }
      return raw;
    }
    var origin = "https://muslimabaya.com";
    if (typeof window !== "undefined" && window.location && window.location.protocol !== "file:") {
      origin = String(window.location.origin || origin).replace(/\/$/, "");
    }
    if (raw.charAt(0) === "/") raw = raw.slice(1);
    return origin + "/" + raw.replace(/^\.?\//, "");
  }

  function findByName(name) {
    var n = String(name || "").trim().toLowerCase();
    for (var i = 0; i < CATALOG.length; i++) {
      if (CATALOG[i].name.trim().toLowerCase() === n) return CATALOG[i];
    }
    return null;
  }

  /** Resolve a product's category key from the full catalog (when loaded). */
  function categoryFromCatalog(id, name) {
    var cats = (typeof window !== "undefined" && window.CATEGORY_PRODUCTS) || null;
    if (!cats) return "";
    var nid = String(id || "").trim();
    var nname = String(name || "").trim().toLowerCase();
    var keys = Object.keys(cats);
    for (var i = 0; i < keys.length; i++) {
      var list = cats[keys[i]];
      if (!Array.isArray(list)) continue;
      for (var j = 0; j < list.length; j++) {
        var p = list[j];
        if (!p) continue;
        if (nid && String(p.id) === nid) return p.category || keys[i];
        if (nname && String(p.name || "").trim().toLowerCase() === nname) return p.category || keys[i];
      }
    }
    return "";
  }

  function namesLikelySameProduct(a, b) {
    var left = String(a || "")
      .replace(/\s*\([^)]*\)\s*$/, "")
      .trim()
      .toLowerCase();
    var right = String(b || "")
      .replace(/\s*\([^)]*\)\s*$/, "")
      .trim()
      .toLowerCase();
    if (!left || !right) return false;
    return left === right || left.indexOf(right) !== -1 || right.indexOf(left) !== -1;
  }

  function catalogEntryForLine(item, lineId) {
    var cat = null;
    if (lineId) {
      cat = CATALOG.find(function (p) {
        return p.id === lineId;
      });
      if (cat && item && item.name && !namesLikelySameProduct(item.name, cat.name)) {
        cat = null;
      }
    }
    if (!cat && item && item.name) cat = findByName(item.name);
    return cat || null;
  }

  function isStoreCartLineSelected(line) {
    if (!line) return false;
    if (line.selected === false || line.selected === 0 || line.selected === "0" || line.selected === "false") {
      return false;
    }
    return true;
  }

  function getSelectedStoreCartLines(arr) {
    return (Array.isArray(arr) ? arr : []).filter(isStoreCartLineSelected);
  }

  function cartSelectedQty(arr) {
    var q = 0;
    getSelectedStoreCartLines(arr).forEach(function (item) {
      q += parseInt(item.quantity, 10) || 0;
    });
    return q;
  }

  /** Size Manager choices on a cart line ({key, label, value, custom}); the order server checks them again. */
  function cleanMeasurements(list) {
    if (!Array.isArray(list) || !list.length) return null;
    var out = [];
    list.slice(0, 20).forEach(function (m) {
      var key = String((m && m.key) || "");
      var value = String(m && m.value != null ? m.value : "").trim().slice(0, 80);
      if (!/^[a-z0-9_]{1,40}$/.test(key) || !value) return;
      out.push({ key: key, label: String((m && m.label) || "").slice(0, 60), value: value, custom: !!(m && m.custom) });
    });
    return out.length ? out : null;
  }

  function normalizeLine(item) {
    if (!item || !item.name) return null;
    var qty = parseInt(item.quantity, 10);
    if (isNaN(qty) || qty < 1) return null;
    var lineId = String(item.id || "").trim();
    var cat = catalogEntryForLine(item, lineId);
    // "Sold individually" (Product Manager → Inventory): at most 1 per order; the order server checks too.
    var fullForLimit = lineId ? findCatalogProductFull(lineId, "") : null;
    if (fullForLimit && fullForLimit.soldIndividually === true) qty = 1;
    var line = {
      id: lineId || (cat && cat.id) || "",
      name: item.name,
      price: parseInt(item.price, 10) || (cat && cat.price) || 550,
      quantity: qty,
      image: item.image || (cat && cat.image) || "",
      color: item.color || (cat && cat.color) || "",
      colorLabel: item.colorLabel || (cat && cat.colorLabel) || "",
      fabric: item.fabric || item.material || (cat && cat.fabric) || "",
      description: item.description || (cat && cat.description) || "",
      size: item.size || item.selectedSize || "",
      category: item.category || item.categoryKey || (cat && cat.category) || categoryFromCatalog(lineId, item.name) || "",
      categoryLabel: item.categoryLabel || (cat && cat.categoryLabel) || "",
      selected: isStoreCartLineSelected(item)
    };
    if (Array.isArray(item.globalAttributes)) {
      line.globalAttributes = item.globalAttributes.slice(0, 20).map(function (a) {
        if (!a || !a.id || !(a.termId || a.valueId)) return null;
        return { id: String(a.id).slice(0, 40), termId: String(a.termId || a.valueId).slice(0, 50), name: String(a.name || a.id).slice(0, 60), term: String(a.term || a.value || a.termId).slice(0, 60) };
      }).filter(Boolean);
    }
    if (item.lengthSize) line.lengthSize = String(item.lengthSize);
    if (item.bodySize) line.bodySize = String(item.bodySize);
    if (item.selectedSize) line.selectedSize = String(item.selectedSize);
    if (item.productType) line.productType = String(item.productType);
    if (item.variationSku) line.variationSku = String(item.variationSku).slice(0, 60);
    var measurements = cleanMeasurements(item.measurements);
    if (measurements) line.measurements = measurements;
    if (!line.size && line.lengthSize && typeof global.getCartLineSizeLabel === "function") {
      var rebuilt = global.getCartLineSizeLabel(line);
      if (rebuilt) line.size = rebuilt;
    }
    line.image = resolveItemImage(line);
    return line;
  }

  function cartLineMergeKey(line) {
    if (!line) return "";
    return [
      String(line.id || "").trim(),
      String(line.size || line.selectedSize || "").trim(),
      String(line.color || line.colorLabel || "").trim().toLowerCase(),
      String(line.productType || "").trim(),
      String(line.category || "").trim(),
      (Array.isArray(line.globalAttributes) ? line.globalAttributes.slice().sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); }).map(function (a) { return String(a.id) + "=" + String(a.termId || a.valueId); }).join(",") : ""),
      line.id ? "" : String(line.name || "").trim()
    ].join("|");
  }

  function normalizeArray(arr) {
    var map = {};
    if (!Array.isArray(arr)) return [];
    arr.forEach(function (raw) {
      var line = normalizeLine(raw);
      if (!line) return;
      var key = cartLineMergeKey(line);
      if (!map[key]) {
        map[key] = line;
      } else {
        map[key].quantity += line.quantity;
      }
    });
    return Object.keys(map).map(function (k) {
      return map[k];
    });
  }

  function lookupProductById(id) {
    var nid = String(id || "").trim();
    if (!nid) return null;
    var cat = CATALOG.find(function (p) {
      return p.id === nid;
    });
    if (cat) return cat;
    var cats = (typeof window !== "undefined" && window.CATEGORY_PRODUCTS) || null;
    if (!cats) return null;
    var keys = Object.keys(cats);
    for (var i = 0; i < keys.length; i++) {
      var list = cats[keys[i]];
      if (!Array.isArray(list)) continue;
      for (var j = 0; j < list.length; j++) {
        var p = list[j];
        if (p && String(p.id) === nid) {
          return {
            id: p.id,
            name: p.name,
            price: parseInt(p.price, 10) || 550,
            image: p.image || p.img || "",
            category: p.category || keys[i]
          };
        }
      }
    }
    return null;
  }

  function objectToArray(obj) {
    var arr = [];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return arr;
    var usedKeys = {};
    CATALOG.forEach(function (p) {
      var qty = parseInt(obj[p.id], 10) || 0;
      if (qty > 0) {
        usedKeys[p.id] = true;
        arr.push({
          id: p.id,
          name: p.name,
          price: p.price,
          quantity: qty,
          image: p.image
        });
      }
    });
    Object.keys(obj).forEach(function (key) {
      if (usedKeys[key]) return;
      var qty = parseInt(obj[key], 10) || 0;
      if (qty <= 0) return;
      var found = lookupProductById(key);
      if (found) {
        arr.push({
          id: found.id,
          name: found.name,
          price: found.price,
          quantity: qty,
          image: found.image,
          category: found.category || ""
        });
      }
    });
    return arr;
  }

  function parseStoredRaw(raw) {
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === "object") return objectToArray(parsed);
    } catch (e) {}
    return [];
  }

  function parseStored(raw) {
    return normalizeArray(parseStoredRaw(raw));
  }

  function loadStoreCart(options) {
    var readOnly = options && options.readOnly === true;
    /* One canonical read: persist mirrors the same JSON into every key — concatenating
       all keys used to multiply quantity (e.g. 1 item × 4 keys → qty 4). */
    var keys = ["secured_checkout_cart", "category_cart_v2", "user_cart", "cart"];
    var best = [];
    var i;
    for (i = 0; i < keys.length; i++) {
      var rawItems = parseStoredRaw(localStorage.getItem(keys[i]));
      if (rawItems.length) {
        best = normalizeArray(rawItems);
        break;
      }
    }
    if (!best.length) {
      try {
        best = normalizeArray(parseStoredRaw(sessionStorage.getItem("cart")));
      } catch (e2) {}
    }
    if (best.length > 0 && !readOnly) persistStoreCart(best);
    return best;
  }

  function flushStoreCartForCheckout(lines) {
    var normalized = normalizeArray(lines || []);
    persistStoreCart(normalized);
    markStoreCartSession();
    try {
      sessionStorage.setItem("ma_checkout_cart_ts", String(Date.now()));
    } catch (e) {}
    return normalized;
  }

  function syncCartBadgeFromStore() {
    var lines = loadStoreCart({ readOnly: true });
    refreshCartBadgeUI(lines);
    return lines;
  }

  function persistStoreCart(arr) {
    var normalized = normalizeArray(arr || []);
    var s = JSON.stringify(normalized);
    localStorage.setItem("secured_checkout_cart", s);
    localStorage.setItem("category_cart_v2", s);
    localStorage.setItem("user_cart", s);
    localStorage.setItem("cart", s);
    try {
      sessionStorage.setItem("cart", s);
    } catch (e) {}
    return normalized;
  }

  function clearStoreCart() {
    ["secured_checkout_cart", "category_cart_v2", "user_cart", "cart"].forEach(function (k) {
      localStorage.removeItem(k);
    });
    try {
      sessionStorage.removeItem("cart");
    } catch (e) {}
  }

  function cartTotalQty(arr) {
    var q = 0;
    (arr || []).forEach(function (item) {
      q += parseInt(item.quantity, 10) || 0;
    });
    return q;
  }

  function lineFromCatalogId(productId, addQty) {
    var p = CATALOG.find(function (x) { return x.id === productId; });
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      price: p.price,
      quantity: parseInt(addQty, 10) || 1,
      image: p.image
    };
  }

  function stockVariantForLine(line, product) {
    var keyFn = global.stockLineKey || (global.maCatalog && global.maCatalog.stockLineKey);
    if (typeof keyFn === "function") return keyFn(product, line);
    return String((line && (line.size || line.selectedSize || line.color)) || "")
      .replace(/\s+/g, " ").trim().toLowerCase();
  }

  function addOrMergeItem(arr, item) {
    var list = normalizeArray(arr);
    var line = normalizeLine(item);
    if (!line) return list;
    var catalogItem = findCatalogProductFull(line.id, line.name);
    var requiredGlobal = catalogItem && Array.isArray(catalogItem.globalAttributes) ? catalogItem.globalAttributes.filter(function (a) { return a && a.variation === true && Array.isArray(a.terms) && a.terms.length; }) : [];
    if (requiredGlobal.some(function (a) {
      return !(Array.isArray(line.globalAttributes) && line.globalAttributes.some(function (x) { return x && x.id === a.id && x.termId; }));
    })) {
      if (typeof global.alert === "function") global.alert("এই পণ্যের ভ্যারিয়েশন নির্বাচন করতে পণ্যের বিস্তারিত পেজ খুলুন।");
      return list;
    }
    var inStockFn = global.isInStock || (global.maCatalog && global.maCatalog.isInStock);
    var stockQtyFn = global.getStockQty || (global.maCatalog && global.maCatalog.getStockQty);
    var variantTrackedFn = global.hasTrackedStockVariants || (global.maCatalog && global.maCatalog.hasTrackedStockVariants);
    var variant = catalogItem ? stockVariantForLine(line, catalogItem) : (line.size || line.selectedSize || line.color || "");
    if (catalogItem && typeof inStockFn === "function" && !inStockFn(catalogItem, variant, line.color)) {
      return list;
    }
    if (catalogItem && catalogItem.soldIndividually === true) {
      if (list.some(function (x) { return String(x.id) === String(line.id); })) return list;
      line.quantity = 1;
    }
    var backorder = catalogItem && global.maCatalog && typeof global.maCatalog.onBackorder === "function" && global.maCatalog.onBackorder(catalogItem);
    var cap = catalogItem && !backorder && typeof stockQtyFn === "function" ? stockQtyFn(catalogItem, variant, line.color) : null;
    if (typeof cap === "number") {
      var perVariant = typeof variantTrackedFn === "function" ? variantTrackedFn(catalogItem) : false;
      var already = 0;
      list.forEach(function (x) {
        if (String(x.id) === String(line.id) && (!perVariant || stockVariantForLine(x, catalogItem) === stockVariantForLine(line, catalogItem))) {
          already += parseInt(x.quantity, 10) || 0;
        }
      });
      var room = cap - already;
      if (room <= 0) return list;
      if (line.quantity > room) line.quantity = room;
    }
    var key = cartLineMergeKey(line);
    var found = list.find(function (x) {
      return cartLineMergeKey(x) === key;
    });
    if (found) {
      found.quantity = (parseInt(found.quantity, 10) || 0) + line.quantity;
      if (line.image) found.image = line.image;
      if (line.color) found.color = line.color;
      if (line.colorLabel) found.colorLabel = line.colorLabel;
    } else {
      line.selected = true;
      list.push(line);
    }
    return persistStoreCart(list);
  }

  function setStoreCartLineSelected(arr, index, selected) {
    var list = normalizeArray(arr || []);
    if (!list[index]) return list;
    list[index].selected = !!selected;
    return persistStoreCart(list);
  }

  function setAllStoreCartLinesSelected(arr, selected) {
    var list = normalizeArray(arr || []);
    var on = !!selected;
    list.forEach(function (line) {
      line.selected = on;
    });
    return persistStoreCart(list);
  }

  function removeSelectedStoreCartLines(arr) {
    var list = Array.isArray(arr) ? arr.slice() : loadStoreCart({ readOnly: true });
    var kept = list.filter(function (line) {
      return !isStoreCartLineSelected(line);
    });
    return persistStoreCart(kept);
  }

  /** Homepage / simple lines → full checkout line (size + image) */
  function enrichHomeCartLine(homeProduct, line) {
    if (!line) return line;
    var out = Object.assign({}, line);
    var catKey = (homeProduct && homeProduct.category) || out.category || "";
    var full = findCatalogProductFull(out.id, out.name);
    if (full && full.image && !out.image) out.image = full.image;
    if (!out.category && full && full.category) out.category = full.category;
    var colorSource = homeProduct || full;
    if (colorSource && !out.color && !out.colorLabel) {
      var label = String(colorSource.colorLabel || colorSource.color || "").trim();
      var gallery = Array.isArray(colorSource.images) ? colorSource.images : [];
      var multiple = label.toLowerCase().indexOf("multiple") !== -1;
      if (multiple && gallery.length) {
        var firstImg = gallery[0];
        var file = String(firstImg || "").split("/").pop().split("?")[0];
        try { file = decodeURIComponent(file); } catch (e1) {}
        var fromFile = file
          .replace(/\.(jpe?g|png|webp|gif|avif)$/i, "")
          .replace(/womens?-two-piece-dress/gi, "")
          .replace(/[-_]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (fromFile) {
          out.colorLabel = fromFile.replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
          out.color = out.colorLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          out.image = firstImg;
        }
      } else if (label) {
        out.colorLabel = label;
        out.color = colorSource.color || label;
      }
    }

    if (typeof global.isAbayaProduct === "function" && global.isAbayaProduct(out, catKey)) {
      var abCfg = typeof global.getAbayaSizeConfig === "function" ? global.getAbayaSizeConfig() : null;
      if (abCfg) {
        var abLen = out.lengthSize || abCfg.lengthSizes[0];
        out.lengthSize = String(abLen);
        out.bodySize = out.bodySize || abCfg.bodySizeLabel;
        if (typeof global.formatAbayaCartSize === "function") {
          out.size = global.formatAbayaCartSize(abLen);
        }
      }
    } else if (typeof global.isTwoPieceProduct === "function" && global.isTwoPieceProduct(out, catKey)) {
      var tpCfg = typeof global.getTwoPieceSizeConfig === "function" ? global.getTwoPieceSizeConfig() : null;
      if (tpCfg) {
        out.bodySize = out.bodySize || tpCfg.bodySizeLabel;
        out.lengthSize = out.lengthSize || tpCfg.lengthSizeLabel;
        if (typeof global.formatTwoPieceCartSize === "function") {
          out.size = global.formatTwoPieceCartSize(out.lengthSize);
        }
      }
    }
    out.image = resolveItemImage(out);
    return out;
  }

  /** Homepage cart object → checkout lines (all selected products + qty). */
  function buildLinesFromHomeCart(cartObj, productList) {
    var lines = [];
    if (!cartObj || typeof cartObj !== "object" || !Array.isArray(productList)) {
      return normalizeArray(lines);
    }
    Object.keys(cartObj).forEach(function (id) {
      var qty = parseInt(cartObj[id], 10) || 0;
      if (qty <= 0) return;
      var p = productList.find(function (x) {
        return x && (x.id === id || x.catalogId === id);
      });
      if (!p) return;
      var line = enrichHomeCartLine(p, {
        id: p.catalogId || p.id,
        name: p.name,
        price: parseInt(p.price, 10) || 550,
        quantity: qty,
        image: p.img || p.image || "",
        category: p.category || "",
        categoryLabel: p.categoryLabel || ""
      });
      lines.push(line);
    });
    return normalizeArray(lines);
  }

  /* ---------- Order Now popup checkout (lazy) ----------
     The popup and the district / upazila lists load on the first Order Now click only, so no page
     gets heavier. Returns true when the popup takes over; opts.fallback() runs if it cannot load. */
  var POPUP_ASSETS = [
    ["CHECKOUT_DISTRICTS", "/checkout-location-labels.js?v=1d04956cd4baedee"],
    ["CHECKOUT_UPAZILAS_BY_DISTRICT", "/checkout-locations.js?v=f33df14e7a66da3e"],
    ["maCheckoutPopup", "/checkout-popup.js?v=20261102a"]
  ];
  var popupLoading = null;
  function loadPopupScript(globalName, src) {
    if (global[globalName]) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("load " + src)); };
      document.head.appendChild(s);
    });
  }
  function loadCheckoutPopup() {
    if (global.maCheckoutPopup && global.maCheckoutPopup.open) return Promise.resolve(global.maCheckoutPopup);
    if (!popupLoading) {
      popupLoading = Promise.all(POPUP_ASSETS.map(function (a) { return loadPopupScript(a[0], a[1]); }))
        .then(function () {
          if (!global.maCheckoutPopup || !global.maCheckoutPopup.open) throw new Error("popup missing");
          return global.maCheckoutPopup;
        })
        .catch(function (err) { popupLoading = null; throw err; });
    }
    return popupLoading;
  }
  function maOpenCheckoutPopup(line, opts) {
    opts = opts || {};
    if (!line || !line.id || typeof document === "undefined" || typeof fetch !== "function") return false;
    loadCheckoutPopup().then(function (popup) {
      if (!popup.open(line, opts) && typeof opts.fallback === "function") opts.fallback();
    }, function () {
      if (typeof opts.fallback === "function") opts.fallback();
    });
    return true;
  }
  global.maOpenCheckoutPopup = maOpenCheckoutPopup;
  global.maLoadCheckoutPopup = loadCheckoutPopup;
  // Start downloading the popup as soon as a finger/mouse goes down on Order Now (before the click).
  if (typeof document !== "undefined" && document.addEventListener) {
    var warmPopup = function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest('button[data-action="buy-now"]')) {
        loadCheckoutPopup().catch(function () {});
      }
    };
    document.addEventListener("pointerdown", warmPopup, { passive: true, capture: true });
  }

  global.STORE_CATALOG = CATALOG;
  global.loadStoreCart = loadStoreCart;
  global.syncCartBadgeFromStore = syncCartBadgeFromStore;
  global.resetShopCartContext = global.resetShopCartContext || function () {};
  global.persistStoreCart = persistStoreCart;
  global.clearStoreCart = clearStoreCart;
  global.normalizeStoreCart = normalizeArray;
  global.homeCartObjectToArray = objectToArray;
  global.cartTotalQty = cartTotalQty;
  global.cartSelectedQty = cartSelectedQty;
  global.cartLineMergeKey = cartLineMergeKey;
  global.isStoreCartLineSelected = isStoreCartLineSelected;
  global.getSelectedStoreCartLines = getSelectedStoreCartLines;
  global.setStoreCartLineSelected = setStoreCartLineSelected;
  global.setAllStoreCartLinesSelected = setAllStoreCartLinesSelected;
  global.removeSelectedStoreCartLines = removeSelectedStoreCartLines;
  global.addOrMergeStoreCartItem = addOrMergeItem;
  global.buildLinesFromHomeCart = buildLinesFromHomeCart;
  global.enrichHomeCartLine = enrichHomeCartLine;
  global.flushStoreCartForCheckout = flushStoreCartForCheckout;
  global.findCatalogByName = findByName;
  global.resolveStoreItemImage = resolveItemImage;
  global.resolveAbsoluteStoreImageUrl = resolveAbsoluteStoreImageUrl;

  function refreshCartBadgeUI(cartLines) {
    if (typeof global.updateCartBadge === "function") {
      global.updateCartBadge(cartLines);
    }
  }

  var SESSION_KEY = "muslim_abaya_home_cart_active";

  function markStoreCartSession() {
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch (e) {}
  }

  function clearStoreCartSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function afterCartMutation(cartLines) {
    markStoreCartSession();
    var lines = cartLines;
    if (!lines && typeof loadStoreCart === "function") lines = loadStoreCart({ readOnly: true });
    refreshCartBadgeUI(lines);
  }

  var ORDER_TRACKING_KEY = "muslim_abaya_order_tracking";
  var PURCHASE_FIRED_KEY = "ma_purchase_event_fired";

  /** E.164 for Meta / GTM (Bangladesh). */
  function normalizePhoneE164(phone) {
    var digits = String(phone || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.indexOf("880") === 0 && digits.length >= 12) return digits.slice(0, 13);
    if (digits.indexOf("01") === 0 && digits.length === 11) return "880" + digits.slice(1);
    if (digits.length === 10 && digits.charAt(0) === "1") return "880" + digits;
    return digits;
  }

  function splitFullName(name) {
    var parts = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return { user_first_name: "", user_last_name: "" };
    if (parts.length === 1) return { user_first_name: parts[0], user_last_name: "" };
    return { user_first_name: parts[0], user_last_name: parts.slice(1).join(" ") };
  }

  var META_FBC_STORAGE_KEY = "ma_meta_fbc";
  var META_FBP_STORAGE_KEY = "ma_meta_fbp";

  function readCookieValue(name) {
    if (typeof document === "undefined") return "";
    var escaped = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var m = document.cookie.match(new RegExp("(?:^|; )" + escaped + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }

  // GA4 ids for the server-side Purchase sent when the order is Confirmed (Apps Script).
  // _ga = GA1.1.<client_id>; _ga_L2BNEXE0XG = GS1.1.<session_id>.… or GS2.1.s<session_id>$…
  function readGaTrackingIds() {
    var out = { client_id: "", session_id: "" };
    var m = /^GA\d+\.\d+\.(\d+\.\d+)$/.exec(readCookieValue("_ga"));
    if (m) out.client_id = m[1];
    var s = readCookieValue("_ga_L2BNEXE0XG");
    var sm = /^GS1\.\d+\.(\d{6,20})\./.exec(s) || /^GS2\.\d+\.s(\d{6,20})/.exec(s);
    if (sm) out.session_id = sm[1];
    return out;
  }

  function writeCookieValue(name, value, days) {
    if (typeof document === "undefined" || !name || !value) return;
    var maxAge = Math.max(1, parseInt(days, 10) || 90) * 24 * 60 * 60;
    document.cookie =
      String(name) +
      "=" +
      encodeURIComponent(String(value)) +
      "; path=/; max-age=" +
      String(maxAge) +
      "; samesite=lax";
  }

  function readMetaStorage(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch (e) {
      return "";
    }
  }

  function writeMetaStorage(key, value) {
    try {
      localStorage.setItem(key, String(value || ""));
    } catch (e) {}
  }

  function readFbclidFromUrl() {
    if (typeof window === "undefined" || !window.location || !window.location.search) return "";
    try {
      return new URLSearchParams(window.location.search).get("fbclid") || "";
    } catch (e) {
      return "";
    }
  }

  function buildFbcFromFbclid(fbclid) {
    var clickId = String(fbclid || "").trim();
    if (!clickId) return "";
    return "fb.1." + Math.floor(Date.now() / 1000) + "." + clickId;
  }

  function buildFallbackFbp() {
    var rand = Math.floor(Math.random() * 10000000000);
    return "fb.1." + Math.floor(Date.now() / 1000) + "." + rand;
  }

  function readStoredCustomerIdentity() {
    var out = {};
    if (typeof localStorage === "undefined") return out;
    try {
      var raw = localStorage.getItem("ma_customer") || localStorage.getItem("ma_meta_identity");
      if (!raw) return out;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return out;
      if (parsed.email) out.email = String(parsed.email).trim().toLowerCase();
      if (parsed.phone) out.phone = String(parsed.phone);
      if (parsed.name) out.name = String(parsed.name).trim();
    } catch (e) {}
    return out;
  }

  function ensureMetaBrowserIds() {
    var cookieFbc = readCookieValue("_fbc");
    var cookieFbp = readCookieValue("_fbp");
    var savedFbc = readMetaStorage(META_FBC_STORAGE_KEY);
    var savedFbp = readMetaStorage(META_FBP_STORAGE_KEY);
    var fbclid = readFbclidFromUrl();
    var nextFbc = cookieFbc || savedFbc;
    if (fbclid) nextFbc = buildFbcFromFbclid(fbclid) || nextFbc;
    if (nextFbc) {
      writeMetaStorage(META_FBC_STORAGE_KEY, nextFbc);
      writeCookieValue("_fbc", nextFbc, 90);
    }
    var nextFbp = cookieFbp || savedFbp;
    if (!nextFbp) nextFbp = buildFallbackFbp();
    if (nextFbp) {
      writeMetaStorage(META_FBP_STORAGE_KEY, nextFbp);
      writeCookieValue("_fbp", nextFbp, 90);
    }
    return { fbc: nextFbc || "", fbp: nextFbp || "" };
  }

  /* ---------- where the visitor came from (order "Source") ----------
     Kept for 30 days so it survives the walk from the ad's landing page to /checkout,
     where the URL no longer carries utm_* and the referrer is our own site.
     The last ad/social visit wins; a later direct visit does not erase it. */
  var SOURCE_KEY = "ma_source";
  var SOURCE_AT_KEY = "ma_source_at";
  var SOURCE_DAYS = 30;

  function sourceLabel(name) {
    var n = String(name || "").trim().toLowerCase();
    if (!n) return "";
    if (/^(facebook|fb|meta|m\.facebook|l\.facebook|lm\.facebook)$/.test(n) || n.indexOf("facebook") === 0) return "Facebook";
    if (/^(instagram|ig)$/.test(n)) return "Instagram";
    if (/^(messenger|msgr|msg)$/.test(n)) return "Messenger";
    if (n === "an" || n === "audience_network") return "Audience Network"; // Meta's own automatic utm_source values: fb, ig, msg, an
    if (/^(whatsapp|wa)$/.test(n)) return "WhatsApp";
    if (n.indexOf("tiktok") === 0) return "TikTok";
    if (n.indexOf("google") === 0) return "Google";
    if (n.indexOf("youtube") === 0) return "YouTube";
    return String(name).trim().slice(0, 40);
  }

  function cleanSourcePart(value, max) {
    return String(value || "").replace(/[\u0000-\u001f\u007f<>"]/g, " ").replace(/\s+/g, " ").trim().replace(/^[=+\-@]+/, "").slice(0, max);
  }

  // "Facebook Ads · Winter Abaya" for a paid click, "Facebook" for a post or profile link, "" for direct.
  function detectVisitSource(search, referrer, host) {
    var qp;
    try { qp = new URLSearchParams(search || ""); } catch (e) { return ""; }
    var label = sourceLabel(qp.get("utm_source") || qp.get("source"));
    var medium = String(qp.get("utm_medium") || "").toLowerCase();
    var campaign = cleanSourcePart(qp.get("utm_campaign"), 60);
    if (campaign.indexOf("{{") !== -1 || /^__[A-Z_]+__$/.test(campaign)) campaign = ""; // an ad macro that was not filled in
    // utm_content = the ad ({{ad.name}} in Meta, __CID_NAME__ in TikTok), so the report can tell ads apart.
    var ad = cleanSourcePart(qp.get("utm_content"), 40);
    if (ad.indexOf("{{") !== -1 || /^__[A-Z_]+__$/.test(ad)) ad = "";
    if (!label && qp.get("fbclid")) { label = "Facebook"; }
    if (!label && qp.get("ttclid")) { label = "TikTok"; medium = medium || "paid"; }
    if (!label && qp.get("gclid")) { label = "Google"; medium = medium || "cpc"; }
    if (!label && referrer) {
      var refHost = "";
      try { refHost = new URL(referrer).hostname.toLowerCase(); } catch (e2) {}
      if (refHost && refHost !== String(host || "").toLowerCase()) {
        if (/(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(refHost)) label = "Facebook";
        else if (/(^|\.)instagram\.com$/.test(refHost)) label = "Instagram";
        else if (/(^|\.)messenger\.com$/.test(refHost)) label = "Messenger";
        else if (/(^|\.)tiktok\.com$/.test(refHost)) label = "TikTok";
        else if (/(^|\.)google\./.test(refHost)) label = "Google";
        else if (/(^|\.)(youtube\.com|youtu\.be)$/.test(refHost)) label = "YouTube";
      }
    }
    if (!label) return "";
    var paid = /^(paid|cpc|ppc|ads?|paid_social|paidsocial|social_paid|cpm)/.test(medium);
    var out = label + (paid ? " Ads" : "");
    if (campaign) out += " · " + campaign;
    if (ad && campaign) out += " · " + ad;
    return cleanSourcePart(out, 100);
  }

  function rememberVisitSource() {
    if (typeof window === "undefined" || !window.location) return "";
    var found = detectVisitSource(window.location.search, typeof document !== "undefined" ? document.referrer : "", window.location.hostname);
    if (found) {
      writeMetaStorage(SOURCE_KEY, found);
      writeMetaStorage(SOURCE_AT_KEY, String(Date.now()));
    }
    return found;
  }

  // The source to send with an order: this page's own, else the remembered one (if under 30 days old).
  function orderSourceValue() {
    var now = rememberVisitSource();
    if (now) return now;
    var saved = readMetaStorage(SOURCE_KEY);
    var at = parseInt(readMetaStorage(SOURCE_AT_KEY), 10) || 0;
    if (saved && at && Date.now() - at > SOURCE_DAYS * 86400000) {
      try { localStorage.removeItem(SOURCE_KEY); localStorage.removeItem(SOURCE_AT_KEY); } catch (e) {}
      return "";
    }
    return saved;
  }

  try { rememberVisitSource(); } catch (e) {}

  function cartLinesToContentIds(lines) {
    if (!Array.isArray(lines)) return [];
    return lines
      .map(function (line) {
        return line && (line.id || line.name) ? String(line.id || line.name) : "";
      })
      .filter(Boolean);
  }

  /** First-party visitor ID (random, no personal data): localStorage + a 1-year cookie. */
  function visitorId() {
    var key = "ma_vid", id = "";
    try { id = localStorage.getItem(key) || ""; } catch (e) {}
    if (!id) {
      try { var m = /(?:^|;\s*)_ma_vid=([A-Za-z0-9.]{8,64})/.exec(document.cookie || ""); if (m) id = m[1]; } catch (e) {}
    }
    if (!/^v\.[a-z0-9]{8,40}$/.test(id)) {
      var rnd = "";
      try {
        var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
        for (var i = 0; i < a.length; i++) rnd += ("0" + a[i].toString(16)).slice(-2);
      } catch (e) { rnd = Math.random().toString(36).slice(2) + Date.now().toString(36); }
      id = "v." + rnd.slice(0, 24);
    }
    try { localStorage.setItem(key, id); } catch (e) {}
    try { document.cookie = "_ma_vid=" + id + "; Max-Age=31536000; Path=/; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : ""); } catch (e) {}
    return id;
  }

  /** Standard fields for GTM → Meta Pixel (Advanced Matching). */
  function applyMetaTrackingFields(payload) {
    if (!payload || typeof payload !== "object") return {};
    var out = {};
    var k;
    for (k in payload) {
      if (Object.prototype.hasOwnProperty.call(payload, k)) out[k] = payload[k];
    }

    var phoneRaw = out.user_phone || out.phone || "";
    var e164 = normalizePhoneE164(phoneRaw);
    if (e164) {
      out.user_phone = e164;
      if (!out.phone) out.phone = phoneRaw;
    }

    if (!out.user_email || !out.user_phone || !out.user_first_name) {
      var stored = readStoredCustomerIdentity();
      if (stored.email && !out.user_email && !out.email) {
        out.user_email = stored.email;
      }
      if (stored.phone && !out.user_phone && !out.phone) {
        out.phone = stored.phone;
        var fromStored = normalizePhoneE164(stored.phone);
        if (fromStored) out.user_phone = fromStored;
      }
      if (stored.name && !out.user_first_name && !out.first_name) {
        out.first_name = stored.name;
      }
    }

    var nameSrc = out.user_first_name || out.first_name || "";
    if (nameSrc && !out.user_last_name) {
      var split = splitFullName(nameSrc);
      out.user_first_name = split.user_first_name;
      if (split.user_last_name) out.user_last_name = split.user_last_name;
    } else if (out.first_name && !out.user_first_name) {
      var split2 = splitFullName(out.first_name);
      out.user_first_name = split2.user_first_name;
      if (split2.user_last_name) out.user_last_name = split2.user_last_name;
    }

    var email = out.user_email || out.email;
    if (email) out.user_email = String(email).trim().toLowerCase();

    var eventName = String(out.event || out.event_name || "").trim();
    var eventId = out.event_id || out.transaction_id || "";
    if (!eventId && eventName) {
      eventId =
        eventName.toLowerCase().replace(/[^a-z0-9_]+/g, "_") +
        "_" +
        Date.now() +
        "_" +
        Math.floor(Math.random() * 1000000);
    }
    if (eventId) {
      out.event_id = String(eventId);
      if (out.transaction_id || /purchase|checkout|order/i.test(eventName)) {
        out.transaction_id = String(out.transaction_id || eventId);
      }
    }

    if (typeof out.value === "undefined" && typeof out.order_value !== "undefined") {
      out.value = parseFloat(out.order_value) || 0;
    }
    if (typeof out.order_value === "undefined" && typeof out.value !== "undefined") {
      out.order_value = out.value;
    }

    var browserIds = ensureMetaBrowserIds();
    if (!out.fbc && browserIds.fbc) out.fbc = browserIds.fbc;
    if (!out.fbp && browserIds.fbp) out.fbp = browserIds.fbp;
    if (!out.event_source_url && typeof window !== "undefined" && window.location) {
      out.event_source_url = window.location.href;
    }
    if (!out.client_user_agent && typeof navigator !== "undefined") {
      out.client_user_agent = navigator.userAgent || "";
    }

    if (!out.content_ids && out.content_id) {
      out.content_ids = [String(out.content_id)];
    }

    // Mirror keys expected by GTM Data Layer Variables (DLV - first_name, phone, etc.)
    if (out.user_first_name && !out.first_name) out.first_name = out.user_first_name;
    if (out.first_name && !out.user_first_name) out.user_first_name = out.first_name;
    if (out.user_email && !out.email) out.email = out.user_email;
    if (out.email && !out.user_email) out.user_email = String(out.email).trim().toLowerCase();
    // external_id is an opaque first-party identifier, never an email or phone number.
    // Use the stable browser visitor ID when no independent opaque ID was supplied.
    var externalId = String(out.external_id || "").trim().toLowerCase();
    var contactPhone = String(out.user_phone || out.phone || "").trim().toLowerCase();
    var contactEmail = String(out.user_email || out.email || "").trim().toLowerCase();
    if (!externalId || externalId === contactPhone || externalId === contactEmail) {
      var vid = visitorId();
      if (vid) out.external_id = vid;
      else delete out.external_id;
    }

    var qty = parseInt(out.quantity, 10) || 1;
    if (!out.contents && Array.isArray(out.content_ids) && out.content_ids.length) {
      // Meta expects value to be the event total while item_price is the unit price.
      // AddToCart events can represent multiple units, so do not copy the total into
      // every generated content item.
      var eventValue = typeof out.value === "number" ? out.value : parseFloat(out.value) || 0;
      var unitPrice = qty > 0 ? eventValue / qty : eventValue;
      out.contents = out.content_ids.map(function (id) {
        return {
          id: String(id),
          quantity: qty,
          item_price: unitPrice
        };
      });
    }
    if (!out.order_items) {
      if (Array.isArray(out.contents) && out.contents.length) {
        out.order_items = out.contents
          .map(function (item) {
            if (!item) return "";
            var label = item.id || item.name || "";
            var q = parseInt(item.quantity, 10) || 1;
            return label ? label + " x" + q : "";
          })
          .filter(Boolean)
          .join(", ");
      } else if (out.content_name) {
        out.order_items = String(out.content_name) + " x" + qty;
      }
    }
    if (typeof out.num_items === "undefined" && Array.isArray(out.contents)) {
      out.num_items = out.contents.reduce(function (sum, item) {
        return sum + (parseInt(item && item.quantity, 10) || 1);
      }, 0);
    }

    // Stape FB CAPI tags read eventModel.* from the dataLayer.
    var eventValue =
      typeof out.value !== "undefined" ? out.value : out.order_value;
    var userData = {};
    if (out.user_phone) userData.ph = out.user_phone;
    if (out.user_email) userData.em = out.user_email;
    if (out.user_first_name) userData.fn = out.user_first_name;
    if (out.user_last_name) userData.ln = out.user_last_name;
    if (out.fbc) userData.fbc = out.fbc;
    if (out.fbp) userData.fbp = out.fbp;
    if (out.external_id) userData.external_id = out.external_id;
    out.eventModel = {
      event_name: eventName || undefined,
      event_id: out.event_id || "",
      currency: out.currency || "BDT",
      value: eventValue != null ? parseFloat(eventValue) || 0 : undefined,
      items: Array.isArray(out.contents) ? out.contents : [],
      transaction_id: out.transaction_id || out.event_id || "",
      user_data: userData
    };

    out.currency = out.currency || "BDT";
    if (!out.content_type && (out.content_ids || out.contents)) {
      out.content_type = "product";
    }
    return out;
  }

  function buildCartTrackingSnapshot(cartLines) {
    var lines = Array.isArray(cartLines) ? cartLines : [];
    var value = 0;
    var contents = [];
    lines.forEach(function (line) {
      if (!line) return;
      var q = parseInt(line.quantity, 10) || 1;
      var price = parseInt(line.price, 10) || 0;
      value += q * price;
      contents.push({
        id: line.id || line.name || "",
        quantity: q,
        item_price: price
      });
    });
    return {
      value: value,
      order_value: value,
      currency: "BDT",
      content_ids: cartLinesToContentIds(lines),
      contents: contents,
      num_items: cartTotalQty(lines)
    };
  }

  function saveOrderTracking(payload) {
    if (!payload) return;
    var tracked = applyMetaTrackingFields(payload);
    try {
      sessionStorage.setItem(ORDER_TRACKING_KEY, JSON.stringify(tracked));
    } catch (e) {}
    rememberMetaIdentity(tracked);
  }

  /**
   * After an order, keep the customer's own phone/email on this device (key "ma_meta_identity",
   * read by the GTM Meta Pixel tag for advanced matching and by later site events), so a
   * returning guest is matched without signing in. Meta receives it hashed.
   */
  function rememberMetaIdentity(t) {
    try {
      var phone = String(t && (t.user_phone || t.phone) || "").replace(/\D/g, "");
      var email = String(t && (t.user_email || t.email) || "").trim().toLowerCase();
      if (!/^8801\d{9}$|^01\d{9}$/.test(phone)) phone = "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) email = "";
      if (!phone && !email) return;
      var prev = {};
      try { prev = JSON.parse(localStorage.getItem("ma_meta_identity") || "{}") || {}; } catch (e2) {}
      var next = { phone: phone || prev.phone || "", email: email || prev.email || "" };
      var name = String(t.user_first_name || t.first_name || "").trim().slice(0, 60);
      if (name) next.name = name; else if (prev.name) next.name = prev.name;
      localStorage.setItem("ma_meta_identity", JSON.stringify(next));
    } catch (e) {}
  }

  /**
   * Product Manager → Advanced "Purchase note" and General "Downloadable files" of the ordered products, kept for
   * the order confirmation (thank-you page / checkout popup). Returns [{name, note, downloads:[{name,file}]}].
   */
  function orderNotesForLines(lines) {
    var out = [], seen = {};
    (Array.isArray(lines) ? lines : []).forEach(function (line) {
      var id = String(line && line.id || "").trim();
      if (!id || seen[id]) return;
      seen[id] = true;
      var p = findCatalogProductFull(id, "");
      if (!p) return;
      var note = String(p.purchaseNote || "").trim().slice(0, 1000);
      var downloads = Array.isArray(p.downloads) ? p.downloads.filter(function (d) { return d && /^https?:\/\//i.test(String(d.file || "")); }).slice(0, 20) : [];
      if (note || downloads.length) out.push({ name: String(p.name || line.name || ""), note: note, downloads: downloads.map(function (d) { return { name: String(d.name || "Download"), file: String(d.file) }; }) });
    });
    return out;
  }
  /** Every line is a Virtual product (Product Manager → Product data): no delivery charge (the order server agrees). */
  function allLinesVirtual(lines) {
    var list = Array.isArray(lines) ? lines.filter(Boolean) : [];
    if (!list.length) return false;
    return list.every(function (line) { var p = findCatalogProductFull(String(line.id || "").trim(), ""); return !!(p && p.virtual === true); });
  }
  function saveOrderNotes(lines) {
    try {
      var notes = orderNotesForLines(lines);
      if (notes.length) sessionStorage.setItem("ma_last_order_notes", JSON.stringify(notes));
      else sessionStorage.removeItem("ma_last_order_notes");
    } catch (e) {}
  }
  /** Safe HTML block for the notes above (text escaped; links only http/https). */
  function orderNotesHtml(notes) {
    var e = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    if (!Array.isArray(notes) || !notes.length) return "";
    return "<div class='ma-order-notes' style='margin:16px 0;text-align:left;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;background:#fafafa'>" +
      notes.map(function (n) {
        return "<div style='margin:0 0 10px'><strong>" + e(n.name) + "</strong>" +
          (n.note ? "<p style='margin:4px 0;white-space:pre-line'>" + e(n.note) + "</p>" : "") +
          (n.downloads && n.downloads.length ? "<ul style='margin:4px 0 0;padding-left:18px'>" + n.downloads.map(function (d) {
            return "<li><a href='" + e(d.file) + "' target='_blank' rel='noopener' download>" + e(d.name) + "</a></li>";
          }).join("") + "</ul>" : "") + "</div>";
      }).join("") + "</div>";
  }

  function readOrderTracking() {
    try {
      var raw = sessionStorage.getItem(ORDER_TRACKING_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function clearOrderTracking() {
    try {
      sessionStorage.removeItem(ORDER_TRACKING_KEY);
    } catch (e) {}
  }

  function getPurchaseFiredId() {
    try {
      return sessionStorage.getItem(PURCHASE_FIRED_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function markPurchaseFired(transactionId) {
    if (!transactionId) return;
    try {
      sessionStorage.setItem(PURCHASE_FIRED_KEY, String(transactionId));
    } catch (e) {}
  }

  function pushPurchaseCompleteEvent(extra) {
    var saved = readOrderTracking() || {};
    var merged = {};
    var k;
    for (k in saved) {
      if (Object.prototype.hasOwnProperty.call(saved, k)) merged[k] = saved[k];
    }
    if (extra && typeof extra === "object") {
      for (k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) merged[k] = extra[k];
      }
    }
    if (!merged.transaction_id && !merged.event_id) {
      merged.transaction_id = "order_" + Date.now();
    }
    if (!merged.event_id) merged.event_id = merged.transaction_id;
    var txKey = String(merged.transaction_id || merged.event_id || "");
    if (txKey && getPurchaseFiredId() === txKey) {
      return merged;
    }
    if (trackingOff()) return merged;
    merged.event = "purchase_complete";
    merged.content_type = merged.content_type || "product";
    merged.currency = merged.currency || "BDT";
    var payload = applyMetaTrackingFields(merged);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    // Meta Purchase is sent right when the order is placed (browser Pixel + Conversions API),
    // so ads optimised for purchases get the signal at once. Both copies carry the order's
    // event_id; the order-sheet Apps Script sends Purchase again on "Confirmed" with the same
    // event_id, and Meta keeps one of them. TikTok CompletePayment still goes only on Confirmed.
    sendMetaPurchaseAtOrder(payload);
    markPurchaseFired(txKey);
    return payload;
  }

  function purchaseNumber(v) {
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : 0;
  }

  /** Meta Purchase at order placement: browser fbq + server copy via /_ma/e, same event_id. */
  function sendMetaPurchaseAtOrder(p) {
    try {
      if (!p || trackingOff()) return;
      var eventId = String(p.event_id || p.transaction_id || "").slice(0, 120);
      if (!eventId) return;
      var contents = (Array.isArray(p.contents) ? p.contents : []).map(function (c) {
        return { id: String(c && c.id || ""), quantity: parseInt(c && c.quantity, 10) || 1, item_price: purchaseNumber(c && c.item_price) };
      }).filter(function (c) { return c.id; });
      var custom = {
        value: purchaseNumber(p.value != null ? p.value : p.order_value),
        currency: "BDT",
        content_type: "product",
        order_id: eventId
      };
      if (contents.length) {
        custom.contents = contents;
        custom.content_ids = contents.map(function (c) { return c.id; });
        custom.num_items = contents.reduce(function (n, c) { return n + c.quantity; }, 0);
      }
      var tries = 0;
      (function browserCopy() {
        if (typeof window.fbq === "function") {
          try { window.fbq("track", "Purchase", custom, { eventID: eventId }); } catch (e) {}
          return;
        }
        if (++tries < 10) setTimeout(browserCopy, 500);
      })();
      if (!/^(www\.)?muslimabaya\.com$|^shop\.muslimabaya\.com$/i.test(location.hostname)) return;
      var body = JSON.stringify({
        event_name: "Purchase",
        event_id: eventId,
        event_source_url: location.href,
        user_data: {
          ph: p.user_phone || p.phone || undefined,
          em: p.user_email || p.email || undefined,
          fn: p.user_first_name || undefined,
          ln: p.user_last_name || undefined
        },
        custom_data: custom
      });
      try {
        if (navigator.sendBeacon && navigator.sendBeacon("/_ma/e", new Blob([body], { type: "application/json" }))) return;
      } catch (e2) {}
      try { fetch("/_ma/e", { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true }); } catch (e3) {}
    } catch (err) {}
  }

  var TIKTOK_PIXEL_ID = "D6FK9GBC77UC649NNCP0";
  var TIKTOK_EVENT_MAP = {
    ViewContent: "ViewContent",
    AddToCart: "AddToCart",
    InitiateCheckout: "InitiateCheckout",
    purchase_complete: "CompletePayment", generate_lead: "Contact"
  };

  function trackingOff() {
    if (typeof window === "undefined") return true;
    if (!/^(www\.)?muslimabaya\.com$|^shop\.muslimabaya\.com$/i.test(location.hostname)) return true;
    return !!(window.MaTrackGuard && window.MaTrackGuard.blocked());
  }

  function ensureTikTokPixelLoaded() {
    if (typeof window === "undefined" || window.__tiktokPixelInit) return;
    if (trackingOff()) return;
    window.__tiktokPixelInit = true;
    !function (w, d, t) {
      w.TiktokAnalyticsObject = t;
      var ttq = (w[t] = w[t] || []);
      ttq.methods = [
        "page", "track", "identify", "instances", "debug", "on", "off", "once", "ready",
        "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"
      ];
      ttq.setAndDefer = function (obj, method) {
        obj[method] = function () {
          obj.push([method].concat(Array.prototype.slice.call(arguments, 0)));
        };
      };
      for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
      ttq.instance = function (id) {
        var inst = ttq._i[id] || [];
        for (var j = 0; j < ttq.methods.length; j++) ttq.setAndDefer(inst, ttq.methods[j]);
        return inst;
      };
      ttq.load = function (id, opts) {
        var src = "https://analytics.tiktok.com/i18n/pixel/events.js";
        ttq._i = ttq._i || {};
        ttq._i[id] = [];
        ttq._i[id]._u = src;
        ttq._t = ttq._t || {};
        ttq._t[id] = +new Date();
        ttq._o = ttq._o || {};
        ttq._o[id] = opts || {};
        var s = d.createElement("script");
        s.type = "text/javascript";
        s.async = true;
        s.src = src + "?sdkid=" + id + "&lib=" + t;
        var first = d.getElementsByTagName("script")[0];
        if (first && first.parentNode) first.parentNode.insertBefore(s, first);
        else d.head.appendChild(s);
      };
      ttq.load(TIKTOK_PIXEL_ID);
      ttq.page();
    }(window, document, "ttq");
  }

  function formatTikTokPhoneE164(data) {
    data = data || {};
    var e164 = data.user_phone || normalizePhoneE164(data.phone || "");
    if (!e164) return "";
    var digits = String(e164).replace(/\D/g, "");
    if (!digits) return "";
    return "+" + digits;
  }

  function buildTikTokIdentifyPayload(data) {
    data = data || {};
    var out = {};
    var email = String(data.user_email || data.email || "")
      .trim()
      .toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      out.email = email;
    }
    var phone = formatTikTokPhoneE164(data);
    if (phone) out.phone_number = phone;
    var ext = data.external_id || data.transaction_id || data.event_id;
    if (!ext && phone) ext = phone.replace(/\D/g, "");
    if (ext) out.external_id = String(ext);
    return out;
  }

  function tikTokIdentify(data) {
    var idPayload = buildTikTokIdentifyPayload(data);
    if (!idPayload.email && !idPayload.phone_number && !idPayload.external_id) return;
    ensureTikTokPixelLoaded();
    try {
      if (window.ttq && typeof window.ttq.identify === "function") {
        window.ttq.identify(idPayload);
      } else if (window.ttq) {
        window.ttq.push(["identify", idPayload]);
      }
    } catch (e) {}
  }

  function buildTikTokTrackPayload(data) {
    data = data || {};
    var out = { currency: data.currency || "BDT" };
    if (data.value != null) out.value = data.value;
    else if (data.order_value != null) out.value = data.order_value;
    var ids = data.content_ids;
    if (ids) {
      var first = Array.isArray(ids) ? ids[0] : ids;
      if (first) out.content_id = String(first);
    }
    var tid = data.transaction_id || data.event_id;
    if (tid) {
      out.order_id = String(tid);
      out.event_id = String(tid);
    }
    var match = buildTikTokIdentifyPayload(data);
    if (match.email) out.email = match.email;
    if (match.phone_number) out.phone_number = match.phone_number;
    if (match.external_id) out.external_id = match.external_id;
    return out;
  }

  function pushToTikTok(eventName, data) {
    var ttEvent = TIKTOK_EVENT_MAP[eventName];
    if (!ttEvent) return;
    ensureTikTokPixelLoaded();
    tikTokIdentify(data);
    var payload = buildTikTokTrackPayload(data);
    try {
      if (window.ttq && typeof window.ttq.track === "function") {
        window.ttq.track(ttEvent, payload);
      } else if (window.ttq) {
        window.ttq.push(["track", ttEvent, payload]);
      }
    } catch (e) {}
  }

  function syncTikTokUserFromFormFields() {
    if (typeof document === "undefined") return;
    var phoneEl = document.getElementById("userPhone");
    var emailEl = document.getElementById("userEmail");
    var nameEl = document.getElementById("userName");
    var raw = {
      phone: phoneEl ? phoneEl.value : "",
      email: emailEl ? emailEl.value : "",
      first_name: nameEl ? nameEl.value : ""
    };
    if (!raw.phone && !raw.email) return;
    tikTokIdentify(applyMetaTrackingFields(raw));
  }

  function pushTrackingEvent(eventName, data) {
    if (!eventName) return;
    var base = { event: eventName };
    if (data && typeof data === "object") {
      var k;
      for (k in data) {
        if (Object.prototype.hasOwnProperty.call(data, k)) base[k] = data[k];
      }
    }
    // Enrich events only with values the shopper has already entered into the checkout form.
    // applyMetaTrackingFields normalizes them for the data layer; the CAPI relay hashes them
    // before sending to Meta. Do not scrape arbitrary page text or include address fields.
    if (typeof document !== "undefined") {
      var phoneEl = document.getElementById("userPhone");
      var emailEl = document.getElementById("userEmail");
      var nameEl = document.getElementById("userName");
      if (phoneEl && phoneEl.value && !base.phone && !base.user_phone) base.phone = phoneEl.value;
      if (emailEl && emailEl.value && !base.email && !base.user_email) base.email = emailEl.value;
      if (nameEl && nameEl.value && !base.first_name && !base.user_first_name) base.first_name = nameEl.value;
    }
    var payload = applyMetaTrackingFields(base);
    if (trackingOff()) return payload;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    pushToTikTok(eventName, payload);
    return payload;
  }

  if (typeof window !== "undefined") {
    function scheduleTikTok() {
      function run() {
        ensureTikTokPixelLoaded();
      }
      // ~3 s after load, in an idle slot (not at the first scroll/tap, which made it compete with browsing)
      function afterLoad() {
        window.setTimeout(function () {
          if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 2000 });
          else run();
        }, 3000);
      }
      if (document.readyState === "complete") afterLoad();
      else window.addEventListener("load", afterLoad, { once: true });
      window.addEventListener("pagehide", run, { once: true });
    }
    scheduleTikTok();(function(){var fired=false;function fireLead(a){if(fired)return;fired=true;var label="";try{label=(a&&a.textContent||"").trim().slice(0,60);}catch(e){}if(typeof pushTrackingEvent==="function")pushTrackingEvent("generate_lead",{content_name:label||"WhatsApp/Messenger contact",content_category:"lead"});}document.addEventListener("click",function(ev){var a=ev.target&&ev.target.closest?ev.target.closest('a[href*="wa.me"],a[href*="m.me"]'):null;if(a)fireLead(a);},true);})();
  }

  global.refreshCartBadgeUI = refreshCartBadgeUI;
  global.ensureTikTokPixelLoaded = ensureTikTokPixelLoaded;
  global.tikTokIdentify = tikTokIdentify;
  global.syncTikTokUserFromFormFields = syncTikTokUserFromFormFields;
  global.markStoreCartSession = markStoreCartSession;
  global.clearStoreCartSession = clearStoreCartSession;
  global.afterCartMutation = afterCartMutation;
  global.saveOrderTracking = saveOrderTracking;
  global.readOrderTracking = readOrderTracking;
  global.saveOrderNotes = saveOrderNotes;
  global.allLinesVirtual = allLinesVirtual;
  global.orderNotesForLines = orderNotesForLines;
  global.orderNotesHtml = orderNotesHtml;
  global.clearOrderTracking = clearOrderTracking;
  global.pushPurchaseCompleteEvent = pushPurchaseCompleteEvent;
  global.pushTrackingEvent = pushTrackingEvent;
  global.normalizePhoneE164 = normalizePhoneE164;
  global.buildCartTrackingSnapshot = buildCartTrackingSnapshot;
  global.applyMetaTrackingFields = applyMetaTrackingFields;
  global.maGaTrackingIds = readGaTrackingIds;
  global.maOrderSource = orderSourceValue;
  global.maDetectVisitSource = detectVisitSource;
})(typeof window !== "undefined" ? window : this);
