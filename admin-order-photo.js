/**
 * Muslim Abaya — product photo for the "WhatsApp-এ কনফার্ম" button (admin-order.html).
 *
 * A wa.me link can carry text only. So the button also copies the ordered product's photo (the ordered colour) to the
 * clipboard; in the WhatsApp chat that opens, Ctrl+V adds it. Several products become one picture. Free, no WhatsApp API.
 * When the photo cannot be found or copied, WhatsApp still opens with the text, as before.
 *
 * "⚡ অটো পাঠান" (attachAuto) sends photo, details and buttons from the shop's API number with one click
 * (apps-script/WhatsAppConfirm.gs); when WhatsApp's rules do not allow that, it says why and points to the button above.
 * Pure helpers are exported for tests.
 */
(function (root) {
  "use strict";

  var MAX_PHOTOS = 9, WAIT_MS = 3000; // the browser lets a click open a new tab for about 5 seconds only

  function nameKey(name) {
    // NFC: "য়" is stored as one character or two, depending on who typed it
    return String(name || "").normalize("NFC").replace(/^\s*\d+\.\s*/, "").replace(/\s*[×x]\s*\d+.*$/i, "").replace(/(\s*\[[^\]]*\])+\s*(\(.*\))?\s*$/, "")
      .replace(/\s+/g, " ").trim().toLowerCase();
  }
  function colourKey(c) { return String(c || "").normalize("NFC").toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9\u0980-\u09ff]+/g, "-").replace(/^-+|-+$/g, ""); }

  function buildIndex(catalog) {
    var idx = { byId: {}, byName: {}, colours: {} };
    Object.keys(catalog || {}).forEach(function (k) {
      (Array.isArray(catalog[k]) ? catalog[k] : []).forEach(function (p) {
        var img = p && (p.image || (Array.isArray(p.images) && p.images[0]));
        if (!img) return;
        var n = nameKey(p.name), map = null;
        if (p.id && !idx.byId[p.id]) idx.byId[p.id] = img;
        if (n && !idx.byName[n]) idx.byName[n] = img;
        (Array.isArray(p.colorVariants) ? p.colorVariants : []).forEach(function (v) {
          if (!v || !v.image) return;
          map = map || {};
          [v.color, v.colorLabel].forEach(function (c) { var ck = colourKey(c); if (ck && !map[ck]) map[ck] = v.image; });
        });
        if (map) {
          if (p.id && !idx.colours["id:" + p.id]) idx.colours["id:" + p.id] = map;
          if (n && !idx.colours["name:" + n]) idx.colours["name:" + n] = map;
        }
      });
    });
    return idx;
  }

  /** Same rule as the order popup: known colour without its own photo → "" (never another colour's photo). */
  function findPhoto(idx, id, name, colour) {
    id = String(id || "");
    var inName = /\[\s*(?:color|colour|কালার|রং)\s*:\s*([^\]]+)\]/i.exec(String(name || ""));
    var want = colourKey(inName ? inName[1] : colour), base = id.split(/::|\||#/)[0], n = nameKey(name), sets = idx.colours;
    var bare = n.replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, ""); // orders add the chosen type: "Name (Full Set …) [Color: …]"
    var set = (id && (sets["id:" + id] || sets["id:" + base])) || (n && (sets["name:" + n] || sets["name:" + bare]));
    if (want && set) return set[want] || "";
    if (id && (idx.byId[id] || idx.byId[base])) return idx.byId[id] || idx.byId[base];
    return n ? idx.byName[n] || idx.byName[bare] || "" : "";
  }

  function orderLines(o) {
    var cart = (Array.isArray(o && o.cartItems) ? o.cartItems : []).filter(function (c) { return c && (c.id || c.name); });
    if (cart.length) return cart.map(function (c) { return { id: c.id, name: c.name, color: c.color }; });
    var items = Array.isArray(o && o.items) && o.items.length ? o.items : String((o && o.design) || "").split(/\n/);
    return items.map(function (s) { return { id: "", name: String(s || "").trim(), color: "" }; }).filter(function (l) { return l.name; });
  }

  /** { lines: number of ordered lines, missing: lines without a photo, urls: photos without repeats } */
  function orderPhotos(idx, o) {
    var lines = orderLines(o), urls = [], missing = 0;
    lines.forEach(function (l) {
      var u = findPhoto(idx, l.id, l.name, l.color);
      if (!u) missing++; else if (urls.indexOf(u) === -1) urls.push(u);
    });
    if (urls.length > MAX_PHOTOS) { missing += urls.length - MAX_PHOTOS; urls = urls.slice(0, MAX_PHOTOS); }
    return { lines: lines.length, missing: missing, urls: urls };
  }

  /** Addresses to try: the JPEG copy on our own domain first (the canvas may read it), then the photo itself. */
  function sources(url) {
    var u = String(url || "").trim(), out = [];
    var own = /^(?:https:\/\/(?:www\.)?muslimabaya\.com)?\/?(images\/[^?#]+)$/i.exec(u);
    var r2 = own ? null : /^https:\/\/images\.muslimabaya\.com\/([^?#]+)$/i.exec(u);
    if (!own && !r2) return out;
    var p = own ? own[1] : r2[1];
    try { p = decodeURI(p); } catch (e) {}
    if (!/\.(jpe?g|png)$/i.test(p)) out.push(encodeURI("/images/wa/" + (own ? "" : "r2/") + p + ".jpg"));
    out.push(encodeURI((own ? "/" : "https://images.muslimabaya.com/") + p));
    return out;
  }

  var api = { buildIndex: buildIndex, findPhoto: findPhoto, orderPhotos: orderPhotos, sources: sources };
  root.MaOrderPhoto = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (typeof document === "undefined") return;

  /* ---------------- browser ---------------- */
  var indexPromise = null;
  function loadIndex() {
    if (indexPromise) return indexPromise;
    indexPromise = new Promise(function (resolve, reject) {
      if (root.CATEGORY_PRODUCTS) { resolve(); return; }
      var s = document.createElement("script");
      s.src = "/category-products.js?v=" + Math.floor(Date.now() / 3600000);
      s.onload = function () { resolve(); };
      s.onerror = function () { indexPromise = null; reject(new Error("CATALOG")); };
      document.head.appendChild(s);
    }).then(function () { return buildIndex(root.CATEGORY_PRODUCTS); });
    return indexPromise;
  }
  function loadImage(url) {
    return sources(url).reduce(function (p, src) {
      return p.catch(function () {
        return new Promise(function (resolve, reject) {
          var im = new Image();
          im.crossOrigin = "anonymous";
          im.onload = function () { resolve(im); };
          im.onerror = function () { reject(new Error("PHOTO")); };
          im.src = src;
        });
      });
    }, Promise.reject(new Error("PHOTO")));
  }
  /** The clipboard takes PNG only, and one picture: several photos are drawn side by side. */
  function draw(images) {
    var c = document.createElement("canvas"), x = c.getContext("2d"), n = images.length;
    if (n === 1) {
      var im = images[0], k = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, 0, 0, c.width, c.height);
    } else {
      var cols = n <= 4 ? 2 : 3, w = 600, h = 800, gap = 12;
      c.width = cols * w + (cols - 1) * gap; c.height = Math.ceil(n / cols) * (h + gap) - gap;
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      images.forEach(function (im, i) {
        var s = Math.min(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * s, ih = im.naturalHeight * s;
        x.drawImage(im, (i % cols) * (w + gap) + (w - iw) / 2, Math.floor(i / cols) * (h + gap) + (h - ih) / 2, iw, ih);
      });
    }
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { if (b) resolve(b); else reject(new Error("PNG")); }, "image/png");
    });
  }
  /** → { blob, missing } ; blob is null when no photo could be loaded. */
  function prepare(o) {
    return loadIndex().then(function (idx) {
      var plan = orderPhotos(idx, o), missing = plan.missing;
      return Promise.all(plan.urls.map(function (u) { return loadImage(u).catch(function () { missing++; return null; }); }))
        .then(function (list) {
          list = list.filter(Boolean);
          return list.length ? draw(list).then(function (b) { return { blob: b, missing: missing }; }) : { blob: null, missing: missing };
        });
    });
  }
  function canCopy() { return !!(root.ClipboardItem && navigator.clipboard && navigator.clipboard.write); }
  function copy(blob) {
    return Promise.race([
      navigator.clipboard.write([new root.ClipboardItem({ "image/png": blob })]),
      new Promise(function (resolve, reject) { setTimeout(function () { reject(new Error("TIMEOUT")); }, WAIT_MS); })
    ]);
  }

  /** link: the WhatsApp button. Shows the photo beside it, and copies that photo when the button is clicked. */
  function attach(link) {
    var ready = null, turn = 0, shownUrl = "", seen = "";
    var note = document.createElement("div");
    note.id = "otWaPhoto"; note.hidden = true; note.setAttribute("role", "status");
    note.style.cssText = "flex-basis:100%;display:none;align-items:center;gap:10px;font-size:.82rem;line-height:1.5;margin-top:4px";
    var thumb = document.createElement("img"), words = document.createElement("span");
    thumb.alt = "WhatsApp-এ যে ছবি যাবে"; thumb.style.cssText = "height:64px;width:auto;border:1px solid rgba(127,127,127,.35)";
    note.appendChild(thumb); note.appendChild(words);
    link.parentNode.appendChild(note);
    function say(text, blob) {
      if (shownUrl) { URL.revokeObjectURL(shownUrl); shownUrl = ""; }
      thumb.style.display = blob ? "" : "none";
      if (blob) { shownUrl = URL.createObjectURL(blob); thumb.src = shownUrl; }
      words.textContent = text; note.hidden = !text; note.style.display = text ? "flex" : "none";
    }
    function lacking(r) { return r.missing ? " (" + r.missing + "টি পণ্যের ছবি পাওয়া যায়নি)" : ""; }

    link.addEventListener("click", function (e) {
      if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || !ready) return; // no photo: the plain link opens
      e.preventDefault();
      var r = ready, href = link.href;
      copy(r.blob).then(function () {
        say("✓ ছবি কপি হয়েছে। WhatsApp চ্যাটে Ctrl+V চাপুন, ছবি যোগ হলে Send করুন।" + lacking(r), r.blob);
      }, function () {
        say("ছবি কপি করা যায়নি, শুধু লেখা যাচ্ছে। ছবিটির ওপর রাইট-ক্লিক → Copy image করে WhatsApp-এ Ctrl+V চাপুন।", r.blob);
      }).then(function () {
        var w = root.open(href, "_blank");
        if (w) { try { w.opener = null; } catch (err) {} }
        else root.location.href = href; // new tab blocked
      });
    });

    return function setOrder(o) {
      var key = o ? JSON.stringify([o.orderId, orderLines(o)]) : "";
      if (key === seen) return;
      seen = key; ready = null; say("");
      var mine = ++turn;
      if (!o || !canCopy()) return;
      prepare(o).then(function (r) {
        if (mine !== turn) return;
        if (!r.blob) { say("এই অর্ডারের পণ্যের ছবি পাওয়া যায়নি, WhatsApp-এ শুধু লেখা যাবে।"); return; }
        ready = r;
        say("“WhatsApp-এ কনফার্ম” চাপলে এই ছবি কপি হবে। WhatsApp খুললে Ctrl+V চাপুন, তারপর Send।" + lacking(r), r.blob);
      }).catch(function () {
        if (mine === turn) { seen = ""; say("পণ্যের ছবি লোড হয়নি, WhatsApp-এ শুধু লেখা যাবে।"); }
      });
    };
  }
  api.attach = attach;

  /** Why the message did not go by itself, and what to do instead. */
  function autoProblem(err) {
    var other = " পাশের “WhatsApp-এ কনফার্ম” বোতাম দিয়ে পাঠান।", code = err && err.code, why = (err && err.message) || "";
    if (code === "WINDOW_CLOSED" || code === "FREE_USED_UP") return why + other + " সব কাস্টমারকে অটো পাঠাতে WhatsApp সহকারী পেজে “অর্ডার কনফার্ম মেসেজ” চালু করুন।";
    if (code === "UNSURE" || code === "BUSY") return why;
    if (/REQUEST_TIMEOUT|NETWORK/.test(code + why)) return "উত্তর আসেনি। মেসেজ গিয়ে থাকতে পারে, আবার পাঠানোর আগে ইনবক্স দেখুন।";
    return "পাঠানো যায়নি: " + why + other;
  }

  /** The server knows only the saved order: true when something typed on the page is not saved yet. */
  function unsaved(o, saved) {
    return ["name", "address", "charge", "advance"].some(function (k) { return String(o[k] == null ? "" : o[k]).trim() !== String(saved[k] == null ? "" : saved[k]).trim(); });
  }
  var SAVE_FIRST = "আগে “✓ Update Order” চেপে পরিবর্তন সেভ করুন, তারপর পাঠান।";

  /** Invoice buttons: share = the device's share window; auto = straight to the customer from the API number. */
  function attachInvoice(share, auto, getOrder, getSaved) {
    var line = document.createElement("div");
    line.id = "otInvoiceMsg"; line.setAttribute("role", "status"); line.hidden = true;
    line.style.cssText = "flex-basis:100%;font-size:.82rem;line-height:1.5;margin-top:4px";
    share.parentNode.appendChild(line);
    function say(t) { line.textContent = t; line.hidden = !t; }
    var SHARE_SAID = { shared: "", cancelled: "", again: "ইনভয়েস তৈরি। “📤 ইনভয়েস শেয়ার” আরেকবার চাপুন।" };
    share.addEventListener("click", function () {
      var o = getOrder();
      if (!o || share.disabled) return;
      share.disabled = true; say("ইনভয়েস তৈরি হচ্ছে…");
      root.MaInvoice.share(o).then(function (r) {
        if (r !== "unsupported") { say(SHARE_SAID[r] || ""); return; }
        return root.MaInvoice.download(o).then(function () { say("এই ব্রাউজারে শেয়ার উইন্ডো নেই, তাই PDF ডাউনলোড হলো।"); });
      }).catch(function () { say("শেয়ার করা যায়নি। “⬇ PDF ইনভয়েস” দিয়ে ডাউনলোড করুন।"); }).then(function () { share.disabled = false; });
    });
    if (auto) auto.addEventListener("click", function () {
      var o = getOrder(), saved = getSaved();
      if (!o || auto.disabled) return;
      if (unsaved(o, saved)) { say(SAVE_FIRST); return; }
      if (!root.confirm("ইনভয়েস পাঠাবেন?\n\n" + (o.name || "") + " · " + o.phone + "\n" + o.orderId)) return;
      auto.disabled = true; say("ইনভয়েস পাঠানো হচ্ছে…");
      root.MaInvoice.file(o).then(function (f) {
        return new Promise(function (resolve, reject) {
          var r = new FileReader();
          r.onload = function () { resolve(String(r.result).split(",")[1] || ""); };
          r.onerror = function () { reject(new Error("PDF")); };
          r.readAsDataURL(f);
        });
      }).then(function (pdf) {
        return root.MaAdmin.call("AdminWaInvoiceSend", { OrderId: o.orderId, Pdf: pdf }, { timeoutMs: 90000 });
      }).then(function () {
        if (o.orderId === (getSaved() || {}).orderId) say("✓ ইনভয়েস কাস্টমারের WhatsApp-এ পাঠানো হয়েছে।");
      }).catch(function (err) {
        var code = err && err.code, why = (err && err.message) || "";
        say(code === "UNSURE" || code === "BUSY" ? why
          : /REQUEST_TIMEOUT|NETWORK/.test(code + why) ? "উত্তর আসেনি। ইনভয়েস গিয়ে থাকতে পারে, আবার পাঠানোর আগে ইনবক্স দেখুন।"
          : "পাঠানো যায়নি: " + why + " “📤 ইনভয়েস শেয়ার” দিয়ে পাঠান।");
      }).then(function () { auto.disabled = false; });
    });
    return function reset() { say(""); };
  }
  api.attachInvoice = attachInvoice;

  /** button: "⚡ অটো পাঠান". getOrder: the order with what is typed on the page now; getSaved: the order as saved. */
  function attachAuto(button, getOrder, getSaved) {
    var line = document.createElement("div");
    line.id = "otWaAutoMsg"; line.setAttribute("role", "status"); line.hidden = true;
    line.style.cssText = "flex-basis:100%;font-size:.82rem;line-height:1.5;margin-top:4px";
    button.parentNode.appendChild(line);
    function say(t) { line.textContent = t; line.hidden = !t; }
    function send(o, again) {
      return loadIndex().then(function (idx) { return orderPhotos(idx, o).urls; }, function () { return []; }).then(function (urls) {
        return root.MaAdmin.call("AdminWaConfirmSend", { OrderId: o.orderId, Photos: urls.join("\n"), Again: again ? "true" : "" }, { timeoutMs: 90000 });
      });
    }
    button.addEventListener("click", function () {
      var o = getOrder(), saved = getSaved();
      if (!o || button.disabled) return;
      // The server sends the saved order, so what is typed but not saved would not be in the message.
      if (unsaved(o, saved)) { say(SAVE_FIRST); return; }
      button.disabled = true; say("ছবিসহ পাঠানো হচ্ছে…");
      send(o).catch(function (err) {
        if (err && err.code === "ALREADY_SENT") {
          if (!root.confirm(err.message + "\n\nআবার পাঠাবেন?")) return null;
          return send(o, true);
        }
        throw err;
      }).then(function (res) {
        if (o.orderId !== (getSaved() || {}).orderId) return; // another order is open by now
        say(res ? "✓ " + (res.photo ? "ছবিসহ" : "ছবি ছাড়া") + " কনফার্ম মেসেজ পাঠানো হয়েছে। কাস্টমার “হ্যাঁ” বললে ধন্যবাদ মেসেজ নিজে থেকেই যাবে, আপনি Telegram-এ জানবেন।" : "");
      }).catch(function (err) { say(autoProblem(err)); }).then(function () { button.disabled = false; });
    });
    return function reset() { say(""); };
  }
  api.attachAuto = attachAuto;
})(typeof window !== "undefined" ? window : globalThis);
