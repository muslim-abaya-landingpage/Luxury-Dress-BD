/**
 * On-site popup checkout (Order Now / অর্ডার করুন).
 *
 * Opens over the current page for ONE product line that the product page / quick view already built
 * (same size, colour, measurement and price rules as Add to Cart — nothing about sizes is decided here).
 * The order goes to the same backend as /checkout: the Cloudflare Worker (/_ma/order) on the live site,
 * otherwise straight to the Apps Script. The server re-checks price, stock, phone and duplicates, and
 * answers "Success|<Order ID>" or "Error|<message>". WhatsApp is offered only AFTER the order is saved.
 *
 * Loaded lazily by window.maOpenCheckoutPopup (cart-utils.js) on the first Order Now click.
 * Public API: window.maCheckoutPopup.open(line, { stockCap, sourceProduct }) and .close().
 */
(function () {
  "use strict";
  if (window.maCheckoutPopup && window.maCheckoutPopup.version) return;

  var WA_NUMBER = "8801551642683";
  var MAX_QTY_DEFAULT = 10;
  var FREE_DELIVERY_QTY = 3;
  var FEE_DHAKA = 80;
  var FEE_OUTSIDE = 150;
  var MAX_SITE_AGE_MS = 25 * 60 * 1000;

  var state = null; // the open popup
  var lastFocus = null;

  function $(sel, rootEl) { return (rootEl || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function money(n) {
    var v = Math.round(Number(n) || 0);
    return "৳" + v.toLocaleString("en-US");
  }
  function toAsciiDigits(s) {
    return String(s || "").replace(/[০-৯]/g, function (d) { return String(d.charCodeAt(0) - 0x09E6); });
  }
  /** "+880 1712-345678" / "০১৭১২৩৪৫৬৭৮" → "01712345678"; anything else is returned digits-only. */
  function normalizeBdPhone(raw) {
    var d = toAsciiDigits(raw).replace(/\D/g, "");
    if (d.indexOf("880") === 0 && d.length === 13) d = d.slice(2);
    else if (d.indexOf("88") === 0 && d.length === 13) d = d.slice(2);
    return d;
  }
  function isValidBdPhone(p) { return /^01[3-9]\d{8}$/.test(p); }

  // Customer payment rule (advance-notice.js): the note under the phone number and the "how to pay" box after ordering.
  function withAdvance(run) {
    if (window.maAdvance) { run(window.maAdvance); return; }
    var s = document.createElement("script");
    s.src = "/advance-notice.js?v=20270101c";
    s.onload = function () { if (window.maAdvance) run(window.maAdvance); };
    document.head.appendChild(s);
  }

  // Repeat-customer welcome note: asks the worker (not Apps Script) whether this phone has a
  // past non-blocked order. Never blocks or changes the form; a failed/slow check just stays silent.
  var repeatCheckLast = "";
  function checkRepeatCustomer(phone, root) {
    var note = $("#ma-cop-repeat", root);
    if (!note) return;
    if (!isValidBdPhone(phone)) { note.style.display = "none"; return; }
    if (phone === repeatCheckLast) return;
    repeatCheckLast = phone;
    fetch("/_ma/repeat?phone=" + encodeURIComponent(phone), { credentials: "omit" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!root || !root.isConnected || phone !== repeatCheckLast) return;
        note.style.display = (data && data.repeat) ? "" : "none";
        if (data && data.advance) withAdvance(function (a) { a.hint(note, data); });
        else if (window.maAdvance) window.maAdvance.hint(note, null);
      })
      .catch(function () {});
  }

  // Unfinished checkout: once a valid phone is typed, tell the order server (same CartCheckpoint as /checkout), so
  // someone who stops here still shows in Admin → Growth and Ad audiences. An order marks it converted. Never blocks the form.
  var checkpointTimer = null, checkpointSig = "";
  function sendCheckpoint() {
    if (!state || state.done || state.busy || !state.line || !state.root) return;
    var phone = normalizeBdPhone($("#ma-cop-phone", state.root).value), url = apiUrl(), value = totals().subtotal;
    if (!isValidBdPhone(phone) || !url || !(value > 0)) return;
    var name = $("#ma-cop-name", state.root).value.replace(/\s+/g, " ").trim();
    var summary = (lineBaseName(state.line) + " x" + state.qty).slice(0, 200);
    var sig = phone + "|" + summary;
    if (sig === checkpointSig) return;
    checkpointSig = sig;
    var q = new URLSearchParams({ RecordType: "CartCheckpoint", Phone: phone, Name: name, CartSummary: summary, CartValue: String(value) });
    fetch(url, { method: "POST", mode: "cors", cache: "no-store", credentials: "omit", keepalive: true, body: q }).catch(function () { checkpointSig = ""; });
  }
  function scheduleCheckpoint() {
    clearTimeout(checkpointTimer);
    checkpointTimer = setTimeout(sendCheckpoint, 1200);
  }

  function lineBaseName(line) {
    if (typeof window.getCartLineBaseName === "function") return window.getCartLineBaseName(line);
    return String(line.name || "").replace(/\s*\((Size|Body|Length)[^)]*\)\s*$/i, "");
  }
  function lineSizeLabel(line) {
    if (typeof window.getCartLineSizeLabel === "function") return window.getCartLineSizeLabel(line) || "";
    return String(line.size || line.selectedSize || "").trim();
  }
  function lineImage(line) {
    if (typeof window.resolveAbsoluteStoreImageUrl === "function") {
      try { var u = window.resolveAbsoluteStoreImageUrl(line); if (u) return u; } catch (e) {}
    }
    return String(line.image || line.img || "");
  }
  function measurementText(line) {
    if (!Array.isArray(line.measurements) || !line.measurements.length) return "";
    return line.measurements.map(function (m) {
      return String(m.label || m.key || "") + ": " + String(m.value == null ? "" : m.value);
    }).join(", ");
  }

  // Delivery is chosen as Inside / Outside Dhaka (no district or thana lists). The server prices
  // delivery from District: "ঢাকা" is the Dhaka rate, anything else the outside rate.
  var ZONES = {
    inside: { label: "ঢাকার ভেতরে", district: "ঢাকা" },
    outside: { label: "ঢাকার বাইরে", district: "ঢাকার বাইরে" }
  };
  function zoneFee(zone, qty) {
    var rule = window.maDelivery;
    var district = (ZONES[zone] || ZONES.inside).district;
    if (rule) return rule.fee(district, qty);
    if (FREE_DELIVERY_QTY > 0 && qty >= FREE_DELIVERY_QTY) return 0;
    return zone === "outside" ? FEE_OUTSIDE : FEE_DHAKA;
  }
  function zoneRate(zone) {
    var rule = window.maDelivery;
    var set = rule ? rule.settings() : { dhaka: FEE_DHAKA, outside: FEE_OUTSIDE };
    return zone === "outside" ? set.outside : set.dhaka;
  }

  function apiUrl() {
    var u = "";
    try { if (typeof window.getSiteApiUrl === "function") u = window.getSiteApiUrl() || ""; } catch (e) {}
    if (!u && window.MA_AUTH_CONFIG && window.MA_AUTH_CONFIG.apiUrl) u = window.MA_AUTH_CONFIG.apiUrl;
    return String(u || "");
  }
  function isLiveHost() {
    var h = String(location.hostname || "").toLowerCase();
    return h === "muslimabaya.com" || h === "www.muslimabaya.com";
  }
  function newEventId() {
    return "order_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  }

  /* ---------- totals ---------- */
  function totals() {
    var qty = state.qty;
    var unit = parseInt(state.line.price, 10) || 0;
    var subtotal = unit * qty;
    var fee = null;
    var rule = window.maDelivery;
    var freeQty = rule ? rule.settings().freeQty : FREE_DELIVERY_QTY;
    if (freeQty > 0 && qty >= freeQty) fee = 0;
    else if (typeof window.allLinesVirtual === "function" && window.allLinesVirtual([state.line])) fee = 0;
    else fee = zoneFee(state.zone, qty);
    return { qty: qty, unit: unit, subtotal: subtotal, fee: fee, total: subtotal + (fee || 0) };
  }

  /* ---------- markup ---------- */
  function css() {
    if (document.getElementById("ma-cop-css")) return;
    var s = document.createElement("style");
    s.id = "ma-cop-css";
    s.textContent = [
      ".ma-cop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:flex-end;justify-content:center;font-family:inherit;color:#1a1a1a}",
      ".ma-cop *{box-sizing:border-box}",
      ".ma-cop__back{position:absolute;inset:0;background:rgba(15,15,15,.5);opacity:0;transition:opacity .22s ease}",
      ".ma-cop__panel{position:relative;width:100%;max-width:520px;max-height:94vh;max-height:94dvh;background:#fff;border-radius:20px 20px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.22);display:flex;flex-direction:column;overflow:hidden;transform:translateY(24px);opacity:0;transition:transform .26s cubic-bezier(.2,.8,.2,1),opacity .22s ease}",
      ".ma-cop.is-open .ma-cop__back{opacity:1}.ma-cop.is-open .ma-cop__panel{transform:none;opacity:1}",
      "@media (min-width:700px){.ma-cop{align-items:center;padding:24px}.ma-cop__panel{border-radius:18px;max-height:90vh;transform:translateY(12px) scale(.98)}}",
      "@media (prefers-reduced-motion:reduce){.ma-cop__back,.ma-cop__panel{transition:none}}",
      ".ma-cop__head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px 12px 18px;border-bottom:1px solid #efece6;background:#fff}",
      ".ma-cop__head:before{content:'';position:absolute;top:7px;left:50%;width:40px;height:4px;margin-left:-20px;border-radius:4px;background:#ddd}@media (min-width:700px){.ma-cop__head:before{display:none}}",
      ".ma-cop__title{margin:0;font-size:18px;font-weight:700;color:#111}.ma-cop__title b{color:inherit;font-weight:700}",
      ".ma-cop__sub{margin:2px 0 0;font-size:12.5px;color:#4d7c5a;font-weight:600}",
      ".ma-cop__x{appearance:none;border:0;background:#f3f1ec;color:#333;width:36px;height:36px;border-radius:50%;font-size:22px;line-height:36px;cursor:pointer;flex:0 0 auto}",
      ".ma-cop__x:focus-visible,.ma-cop button:focus-visible,.ma-cop a:focus-visible{outline:2px solid #a8875c;outline-offset:2px}",
      ".ma-cop__body{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:14px 18px 0;overscroll-behavior:contain;flex:1}",
      ".ma-cop__item{display:flex;gap:12px;align-items:center;padding:10px;border:1px solid #efece6;border-radius:14px;background:#fff}",
      ".ma-cop__img{width:64px;height:80px;flex:0 0 64px;border-radius:10px;object-fit:cover;background:#f1eee8}",
      ".ma-cop__meta{min-width:0;flex:1}.ma-cop__name{font-weight:700;font-size:14.5px;line-height:1.35;margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
      ".ma-cop__attrs{display:flex;flex-wrap:wrap;gap:4px 6px;margin:0 0 6px}",
      ".ma-cop__attr{font-size:12px;color:#555;margin:0;padding:2px 8px;border-radius:999px;background:#f5f3ef}.ma-cop__attr b{color:#222;font-weight:600}",
      ".ma-cop__line{display:flex;align-items:center;justify-content:space-between;gap:10px}",
      ".ma-cop__price{font-weight:700;color:#111;margin:0;font-size:16px}",
      ".ma-cop__qty{display:flex;align-items:center;gap:8px}.ma-cop__qty span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}",
      ".ma-cop__step{display:inline-flex;align-items:center;border:1px solid #e2ddd3;border-radius:999px;overflow:hidden;background:#fff}",
      ".ma-cop__step button{appearance:none;border:0;background:transparent;width:36px;height:34px;font-size:19px;cursor:pointer;color:#111}",
      ".ma-cop__step button:disabled{color:#c4c4c4;cursor:not-allowed}.ma-cop__step output{min-width:26px;text-align:center;font-weight:700}",
      ".ma-cop__note{font-size:12px;color:#8a6d3b;margin:6px 0 0}",
      ".ma-cop__h{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:700;margin:18px 0 10px;color:#111}",
      ".ma-cop__h span{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#111;color:#fff;font-size:12px}",
      ".ma-cop__f{margin:0 0 12px}.ma-cop__f label{display:block;font-size:13px;font-weight:600;margin:0 0 6px;color:#333}.ma-cop__f label i{color:#c0392b;font-style:normal}",
      ".ma-cop__f input,.ma-cop__f select,.ma-cop__f textarea{width:100%;font:inherit;font-size:16px;min-height:48px;padding:12px 14px;border:1px solid #e2ddd3;border-radius:12px;background:#fafaf8;color:#111;transition:border-color .15s,box-shadow .15s,background .15s}",
      ".ma-cop__f select{appearance:none;-webkit-appearance:none;padding-right:36px;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23666' stroke-width='1.6' fill='none'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 14px center}",
      ".ma-cop__f select:disabled{color:#999;background-color:#f3f2ef}",
      ".ma-cop__f textarea{min-height:76px;resize:vertical;line-height:1.45}.ma-cop__f--note textarea{min-height:48px}",
      ".ma-cop__f input::placeholder,.ma-cop__f textarea::placeholder{color:#a3a3a3}",
      ".ma-cop__f input:focus,.ma-cop__f select:focus,.ma-cop__f textarea:focus{outline:none;border-color:#a8875c;background-color:#fff;box-shadow:0 0 0 3px rgba(201,169,110,.22)}",
      ".ma-cop__hint{font-size:12px;color:#777;margin:5px 0 0}",
      ".ma-cop__f.is-bad input,.ma-cop__f.is-bad select,.ma-cop__f.is-bad textarea{border-color:#c0392b;background-color:#fff}",
      ".ma-cop__err{display:none;color:#c0392b;font-size:12.5px;margin-top:5px}.ma-cop__f.is-bad .ma-cop__err{display:block}.ma-cop__f.is-bad .ma-cop__hint{display:none}",
      ".ma-cop__2{display:grid;grid-template-columns:1fr;gap:0 10px}@media (min-width:420px){.ma-cop__2{grid-template-columns:1fr 1fr}}",
      ".ma-cop__sum{margin:6px 0 0;padding:12px 14px;border-radius:14px;background:#faf8f4;border:1px solid #efece6;font-size:14px;color:#444}",
      ".ma-cop__row{display:flex;justify-content:space-between;gap:12px;padding:3px 0}.ma-cop__row span:last-child{color:#111;font-weight:600}",
      ".ma-cop__row--total{border-top:1px dashed #e2ddd3;margin-top:6px;padding-top:9px;font-size:16px;font-weight:700;color:#111}.ma-cop__row--total span:last-child{font-weight:700}",
      ".ma-cop__sum .ma-cop__fine{text-align:left;margin:6px 0 0;color:#8a8a8a}",
      ".ma-cop__pay{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:#eef7f0;color:#1f5130;font-size:13.5px;margin:12px 0 0}",
      ".ma-cop__foot{position:sticky;bottom:0;margin:12px -18px 0;padding:10px 18px calc(12px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #efece6;box-shadow:0 -6px 16px rgba(0,0,0,.05)}",
      ".ma-cop__alert{display:none;margin:0 0 10px;padding:10px 12px;border-radius:10px;background:#fdecea;color:#7f1d1d;font-size:13.5px;line-height:1.45;white-space:pre-line}.ma-cop__alert.is-on{display:block}",
      ".ma-cop__go{appearance:none;border:0;width:100%;min-height:54px;border-radius:14px;background:#111;color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;transition:transform .1s,background .15s}",
      ".ma-cop__go:active{transform:scale(.99)}.ma-cop__go:hover{background:#000}",
      ".ma-cop__go:disabled{opacity:.75;cursor:progress}",
      ".ma-cop__spin{width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;animation:maCopSpin .8s linear infinite;display:none}.ma-cop__go.is-busy .ma-cop__spin{display:inline-block}",
      "@keyframes maCopSpin{to{transform:rotate(360deg)}}",
      ".ma-cop__fine{font-size:12px;color:#777;text-align:center;margin:8px 0 0}",
      ".ma-cop__ok{text-align:center;padding:6px 0 4px}.ma-cop__tick{width:58px;height:58px;border-radius:50%;margin:4px auto 10px;background:#eef7f0;color:#1f8f4e;font-size:30px;line-height:58px}",
      ".ma-cop__oid{display:inline-flex;align-items:center;gap:8px;margin:6px 0 4px;padding:8px 12px;border:1px dashed #a8875c;border-radius:10px;font-weight:700;font-size:16px;letter-spacing:.3px}",
      ".ma-cop__copy{appearance:none;border:1px solid #d6d0c4;background:#fff;border-radius:8px;padding:4px 8px;font:inherit;font-size:12px;cursor:pointer}",
      ".ma-cop__det{text-align:left;margin:14px 0 0;border:1px solid #efece6;border-radius:12px;padding:10px 14px;font-size:13.5px;background:#faf8f4}",
      ".ma-cop__det div{display:flex;justify-content:space-between;gap:14px;padding:4px 0;border-bottom:1px solid #f0ebe1}.ma-cop__det div:last-child{border-bottom:0}.ma-cop__det dt{color:#666;flex:0 0 auto}.ma-cop__det dd{margin:0;text-align:right;font-weight:600;word-break:break-word}",
      ".ma-cop__acts{display:grid;gap:10px;margin:16px 0 18px}",
      ".ma-cop__btn2{display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;border-radius:12px;font:inherit;font-size:15.5px;font-weight:700;text-decoration:none;cursor:pointer;border:1px solid #111;background:#fff;color:#111}",
      ".ma-cop__btn2--dark{background:#111;color:#fff}",
      ".ma-cop__btn2--wa{border-color:#1f8f4e;color:#1f6e3f}",
      /* Simple cash-on-delivery form: warm panel, icon fields, delivery-area cards, dark brown button */
      ".ma-cop__panel{background:#f3efe9}.ma-cop__head{background:#f3efe9;border-bottom:1px solid #e3ddd3;padding:16px 16px 14px 18px}",
      ".ma-cop__title{display:flex;align-items:center;gap:12px;font-size:20px;letter-spacing:.3px}",
      ".ma-cop__homeico{display:inline-flex;width:28px;height:28px;color:#222}.ma-cop__homeico svg{width:28px;height:28px}",
      ".ma-cop__x{background:transparent;font-size:28px}",
      ".ma-cop__lead{text-align:center;font-weight:700;font-size:16px;margin:4px 0 16px;color:#111}",
      ".ma-cop__f label{font-weight:500;font-size:14.5px;color:#222}",
      ".ma-cop__in{position:relative}.ma-cop__ico{position:absolute;left:14px;top:50%;transform:translateY(-50%);width:20px;height:20px;color:#222;pointer-events:none}.ma-cop__ico svg{width:20px;height:20px;fill:currentColor}",
      ".ma-cop__in input{padding-left:46px!important;border-radius:10px!important;background:#e9e6e1!important;border:1px solid #ddd8cf!important;box-shadow:0 2px 3px rgba(0,0,0,.12)}",
      ".ma-cop__in input:focus{background:#fff!important;border-color:#a8875c!important}",
      ".ma-cop__f.is-bad .ma-cop__in input{border-color:#c0392b!important}",
      ".ma-cop__item{margin:4px 0 4px;border-radius:12px;padding:14px;border-color:#e6e1d8}",
      ".ma-cop__h{font-size:19px;font-weight:500;margin:20px 0 10px}",
      ".ma-cop__ships{display:grid;gap:10px;margin:0 0 16px}",
      ".ma-cop__ship{display:flex;align-items:center;gap:14px;min-height:62px;padding:12px 16px;border:1px solid #ebe6de;border-radius:10px;background:#fff;cursor:pointer}",
      ".ma-cop__ship.is-on{border-color:#c0603a}",
      ".ma-cop__ship input{position:absolute;opacity:0;width:1px;height:1px}",
      ".ma-cop__radio{width:26px;height:26px;flex:0 0 26px;border-radius:50%;border:2px solid #aaa;display:inline-flex;align-items:center;justify-content:center}",
      ".ma-cop__ship.is-on .ma-cop__radio{border-color:#222}.ma-cop__ship.is-on .ma-cop__radio:after{content:'';width:14px;height:14px;border-radius:50%;background:#222}",
      ".ma-cop__ship input:focus-visible+.ma-cop__radio{outline:2px solid #a8875c;outline-offset:2px}",
      ".ma-cop__shipname{flex:1;font-weight:700;font-size:15.5px;color:#111}.ma-cop__shipfee{font-size:15px;color:#333}",
      ".ma-cop__sum{background:#dcdad7;border:0;border-radius:6px;padding:16px 20px;font-size:16px;color:#222}",
      ".ma-cop__row{padding:4px 0}.ma-cop__row span:last-child{font-weight:500}",
      ".ma-cop__row--total{border-top:0;margin-top:10px;padding-top:6px;font-size:20px}.ma-cop__row--total span:last-child{font-size:22px}",
      ".ma-cop__foot{background:#f3efe9;border-top:0;box-shadow:none}",
      ".ma-cop__go{background:#3a1d14;border-radius:8px;min-height:60px;font-weight:600;letter-spacing:.3px}.ma-cop__go:hover{background:#2b140d}",
      "html.ma-cop-lock,html.ma-cop-lock body{overflow:hidden!important}",
      "html.ma-cop-lock #maChatFab,html.ma-cop-lock #stickyOrderBar{visibility:hidden!important}"
    ].join("");
    document.head.appendChild(s);
  }

  function itemHtml(line) {
    var size = lineSizeLabel(line);
    var color = String(line.colorLabel || line.color || "").trim();
    var meas = measurementText(line);
    var type = String(line.productType || "").trim();
    var img = lineImage(line);
    var chips = (type ? "<p class='ma-cop__attr'>ধরন: <b>" + esc(type) + "</b></p>" : "") +
      (size ? "<p class='ma-cop__attr'>সাইজ: <b>" + esc(size) + "</b></p>" : "") +
      (meas ? "<p class='ma-cop__attr'>মাপ: <b>" + esc(meas) + "</b></p>" : "") +
      (color ? "<p class='ma-cop__attr'>কালার: <b>" + esc(color) + "</b></p>" : "");
    return "<div class='ma-cop__item'>" +
      (img ? "<img class='ma-cop__img' src='" + esc(img) + "' alt='" + esc(lineBaseName(line)) + "' width='64' height='80' decoding='async'>" : "") +
      "<div class='ma-cop__meta'>" +
      "<p class='ma-cop__name'>" + esc(lineBaseName(line)) + "</p>" +
      (chips ? "<div class='ma-cop__attrs'>" + chips + "</div>" : "") +
      "<div class='ma-cop__line'><p class='ma-cop__price' data-cop-unit>" + money(line.price) + "</p>" +
      "<div class='ma-cop__qty'><span>পরিমাণ</span><div class='ma-cop__step'>" +
      "<button type='button' data-cop-qty='-1' aria-label='পরিমাণ কমান'>&minus;</button>" +
      "<output data-cop-qtyv aria-live='polite'>1</output>" +
      "<button type='button' data-cop-qty='1' aria-label='পরিমাণ বাড়ান'>+</button>" +
      "</div></div></div>" +
      "<p class='ma-cop__note' data-cop-stocknote hidden></p>" +
      "</div></div>";
  }

  var ICON = {
    user: "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-4.4 0-9 2.2-9 5.5V22h18v-2.5C21 16.2 16.4 14 12 14z'/></svg>",
    phone: "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z'/></svg>",
    pin: "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z'/></svg>",
    note: "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M3 6h18v2H3zm0 5h18v2H3zm0 5h12v2H3z'/></svg>",
    home: "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M12 3 2 11h3v10h6v-6h2v6h6V11h3z' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linejoin='round'/></svg>"
  };
  function zoneHtml(zone, checked) {
    return "<label class='ma-cop__ship" + (checked ? " is-on" : "") + "' data-cop-zone='" + zone + "'>" +
      "<input type='radio' name='zone' value='" + zone + "'" + (checked ? " checked" : "") + ">" +
      "<span class='ma-cop__radio' aria-hidden='true'></span>" +
      "<span class='ma-cop__shipname'>" + esc(ZONES[zone].label) + "</span>" +
      "<span class='ma-cop__shipfee' data-cop-zonefee='" + zone + "'>" + money(zoneRate(zone)) + "</span></label>";
  }
  function formHtml(line) {
    var hint = window.maDelivery ? window.maDelivery.hintBn() : "ঢাকা ৳" + FEE_DHAKA + " · ঢাকার বাইরে ৳" + FEE_OUTSIDE + " · " + FREE_DELIVERY_QTY + "টি বা বেশি পণ্যে ফ্রি ডেলিভারি";
    return "<form class='ma-cop__form' novalidate autocomplete='on'>" +
      "<p class='ma-cop__lead'>অর্ডার কনফার্ম করতে ফর্মটি পূরণ করুন</p>" +
      field("name", "আপনার নাম", true, iconInput("user", "<input id='ma-cop-name' name='name' type='text' autocomplete='name' maxlength='80' placeholder='পুরো নাম'>"), "আপনার নাম লিখুন।") +
      field("phone", "মোবাইল নম্বর", true, iconInput("phone", "<input id='ma-cop-phone' name='phone' type='tel' inputmode='numeric' autocomplete='tel' maxlength='17' placeholder='01XXXXXXXXX'>") + "<p id='ma-cop-repeat' style='display:none;margin:6px 0 0;font-size:12px;color:#15803d;font-weight:600'>স্বাগতম, আবার এসেছেন! 🎉</p>", "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।") +
      field("address", "ঠিকানা", true, iconInput("pin", "<input id='ma-cop-address' name='address' type='text' maxlength='300' autocomplete='street-address' placeholder='বাসা/রোড, এলাকা, থানা, জেলা'>"), "পূর্ণ ঠিকানা লিখুন (কমপক্ষে ৮ অক্ষর)।") +
      itemHtml(line) +
      "<p class='ma-cop__h'>ডেলিভারি এলাকা</p>" +
      "<div class='ma-cop__ships' role='radiogroup' aria-label='ডেলিভারি এলাকা'>" + zoneHtml("inside", true) + zoneHtml("outside", false) + "</div>" +
      field("note", "অর্ডার নোট (ঐচ্ছিক)", false, iconInput("note", "<input id='ma-cop-note' name='note' type='text' maxlength='300' placeholder='অর্ডার নোট'>"), "") +
      "<div class='ma-cop__sum' aria-live='polite'>" +
      "<div class='ma-cop__row'><span>সাবটোটাল</span><span data-cop-sub></span></div>" +
      "<div class='ma-cop__row'><span>ডেলিভারি চার্জ</span><span data-cop-fee></span></div>" +
      "<div class='ma-cop__row ma-cop__row--total'><span data-cop-totallabel>সর্বমোট</span><span data-cop-total></span></div>" +
      "<p class='ma-cop__fine'>" + esc(hint) + "</p>" +
      "</div>" +
      "<div class='ma-cop__foot'>" +
      "<div class='ma-cop__alert' role='alert' data-cop-alert></div>" +
      "<button type='submit' class='ma-cop__go' data-cop-go><span class='ma-cop__spin' aria-hidden='true'></span><span data-cop-golabel>অর্ডার কনফার্ম করুন</span></button>" +
      "<p class='ma-cop__fine'>পণ্য হাতে পেয়ে টাকা দিন। অর্ডারের পর আমরা কল করে কনফার্ম করব।</p>" +
      "</div>" +
      "</form>";
  }
  function iconInput(icon, input) {
    return "<div class='ma-cop__in'><span class='ma-cop__ico'>" + ICON[icon] + "</span>" + input + "</div>";
  }
  function field(key, label, required, control, err) {
    return "<div class='ma-cop__f" + (key === "note" ? " ma-cop__f--note" : "") + "' data-cop-f='" + key + "'><label for='ma-cop-" + key + "'>" + esc(label) + (required ? " <i>*</i>" : "") + "</label>" +
      control + (err ? "<div class='ma-cop__err'>" + esc(err) + "</div>" : "") + "</div>";
  }

  /* ---------- rendering ---------- */
  function renderTotals() {
    var t = totals();
    var root = state.root;
    $("[data-cop-qtyv]", root).textContent = String(t.qty);
    $("[data-cop-sub]", root).textContent = money(t.subtotal);
    $("[data-cop-fee]", root).textContent = t.fee === 0 ? "ফ্রি" : money(t.fee);
    $("[data-cop-total]", root).textContent = money(t.total);
    Array.prototype.forEach.call(root.querySelectorAll("[data-cop-zone]"), function (el) {
      var z = el.getAttribute("data-cop-zone");
      el.classList.toggle("is-on", z === state.zone);
      var feeEl = $("[data-cop-zonefee='" + z + "']", el);
      if (feeEl) feeEl.textContent = zoneFee(z, t.qty) === 0 ? "ফ্রি" : money(zoneRate(z));
    });
    var minus = $("[data-cop-qty='-1']", root);
    var plus = $("[data-cop-qty='1']", root);
    if (minus) minus.disabled = state.busy || t.qty <= 1;
    if (plus) plus.disabled = state.busy || t.qty >= state.maxQty;
    var note = $("[data-cop-stocknote]", root);
    if (note) {
      var showCap = typeof state.stockCap === "number" && t.qty >= state.maxQty;
      note.hidden = !showCap;
      note.textContent = showCap ? "এই সাইজে স্টকে আছে " + state.stockCap + "টি।" : "";
    }
    if (!state.busy) $("[data-cop-golabel]", root).textContent = "অর্ডার কনফার্ম করুন - " + money(t.total);
  }

  function setBad(key, bad) {
    var f = $("[data-cop-f='" + key + "']", state.root);
    if (f) f.classList.toggle("is-bad", !!bad);
  }

  function showAlert(msg) {
    var a = $("[data-cop-alert]", state.root);
    if (!a) return;
    a.textContent = msg || "";
    a.classList.toggle("is-on", !!msg);
    if (msg) {
      try { a.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) {}
    }
  }

  function readForm() {
    var r = state.root;
    var phone = normalizeBdPhone($("#ma-cop-phone", r).value);
    return {
      name: $("#ma-cop-name", r).value.replace(/\s+/g, " ").trim(),
      phone: phone,
      zone: state.zone,
      address: $("#ma-cop-address", r).value.replace(/\s+/g, " ").trim(),
      note: $("#ma-cop-note", r).value.replace(/\s+/g, " ").trim()
    };
  }

  function validate(v) {
    var bad = {
      name: v.name.length < 2 || v.name.length > 80,
      phone: !isValidBdPhone(v.phone),
      address: v.address.length < 8
    };
    Object.keys(bad).forEach(function (k) { setBad(k, bad[k]); });
    var first = ["name", "phone", "address"].filter(function (k) { return bad[k]; })[0];
    if (first) {
      var el = $("[data-cop-f='" + first + "'] input:not([type=hidden]), [data-cop-f='" + first + "'] select:not([disabled]), [data-cop-f='" + first + "'] textarea", state.root);
      if (el) try { el.focus(); } catch (e) {}
      return false;
    }
    return true;
  }

  /* ---------- order payload (same fields as /checkout) ---------- */
  function buildPayload(v) {
    var line = state.line;
    var t = totals();
    var base = lineBaseName(line);
    var color = String(line.colorLabel || line.color || "").trim();
    var slot = "1. " + base + (color ? " [Color: " + color.replace(/[\[\]\r\n]/g, " ").trim() + "]" : "");
    var fullAddress = v.address.slice(0, 400);
    var fd = new URLSearchParams();
    if (Date.now() - state.openedAt > MAX_SITE_AGE_MS) state.openedAt = Date.now() - 5000;
    fd.append("RecordType", "Order");
    fd.append("SiteTs", String(state.openedAt));
    // Always empty, as on /checkout: a hidden trap field was filled by phone autofill (Facebook's in-app
    // browser put the customer's name in it) and the sheet refused a real order as SPAM.
    fd.append("_hp", "");
    fd.append("Name", v.name);
    fd.append("Phone", v.phone);
    fd.append("Address", fullAddress);
    fd.append("District", ZONES[v.zone].district);
    fd.append("Quantity", String(t.qty));
    fd.append("Design", slot);
    fd.append("Total", String(t.total));
    fd.append("EventID", state.eventId);
    fd.append("EventTime", String(Math.floor(Date.now() / 1000)));
    fd.append("ProductSlotCount", "50");
    fd.append("PaymentMethod", "Cash On Delivery");
    fd.append("PaymentPlan", "Cash On Delivery");
    fd.append("SenderNumber", "");
    fd.append("TransactionID", "");
    fd.append("BankReference", "");
    fd.append("CouponCode", "");
    fd.append("SpecialNotes", v.note ? ("গ্রাহকের নোট: " + v.note) : "");
    fd.append("Product_1", slot);
    for (var i = 2; i <= 50; i++) fd.append("Product_" + i, "");
    var cartJson = [{
      id: String(line.id || "").trim(),
      name: base,
      qty: t.qty,
      price: Number(line.price) || 0,
      size: String(line.size || line.selectedSize || "").trim(),
      color: String(line.color || "").trim(),
      productType: String(line.productType || "").trim(),
      category: String(line.category || "").trim(),
      measurements: Array.isArray(line.measurements) && line.measurements.length
        ? line.measurements.map(function (m) { return { key: m.key, value: m.value }; })
        : undefined
    }];
    fd.append("CartJSON", JSON.stringify(cartJson));
    fd.append("Source", sourceValue());
    var img = lineImage(line);
    fd.append("Image_1", img || "");
    for (var j = 2; j <= 12; j++) fd.append("Image_" + j, "");
    if (typeof window.applyMetaTrackingFields === "function") {
      try {
        var snap = trackingSnapshot();
        var meta = window.applyMetaTrackingFields({
          phone: v.phone, first_name: v.name, event_id: state.eventId, transaction_id: state.eventId,
          value: t.total, currency: "BDT", content_type: "product",
          content_ids: snap.content_ids, contents: snap.contents
        }) || {};
        if (meta.fbc) fd.append("FBC", meta.fbc);
        if (meta.fbp) fd.append("FBP", meta.fbp);
        if (meta.external_id) fd.append("ExternalID", String(meta.external_id));
        if (meta.event_source_url) fd.append("EventSourceUrl", String(meta.event_source_url));
        if (meta.client_user_agent) fd.append("ClientUserAgent", String(meta.client_user_agent));
        if (meta.content_ids && meta.content_ids.length) fd.append("ContentIDs", meta.content_ids.join(","));
      } catch (metaErr) {}
    }
    try {
      var gaIds = typeof window.maGaTrackingIds === "function" ? window.maGaTrackingIds() : {};
      if (gaIds.client_id) fd.append("GaClientId", gaIds.client_id);
      if (gaIds.session_id) fd.append("GaSessionId", gaIds.session_id);
    } catch (gaIdErr) {}
    return fd;
  }

  function sourceValue() {
    // cart-utils.js keeps where the visitor came from (utm_*, fbclid, social referrer) for 30 days
    if (typeof window.maOrderSource === "function") { try { return window.maOrderSource() || ""; } catch (e) {} }
    try {
      var qp = new URLSearchParams(window.location.search);
      var s = qp.get("utm_source") || qp.get("source") || "";
      if (!s) { try { s = localStorage.getItem("ma_source") || ""; } catch (e) {} }
      return s;
    } catch (e2) { return ""; }
  }

  function trackingLine() {
    return Object.assign({}, state.line, { quantity: state.qty });
  }
  function trackingSnapshot() {
    if (typeof window.buildCartTrackingSnapshot === "function") {
      try { return window.buildCartTrackingSnapshot([trackingLine()]); } catch (e) {}
    }
    return { content_ids: [String(state.line.id || "")], contents: [], value: totals().total, currency: "BDT" };
  }

  /* ---------- sending ---------- */
  function postEdge(fd) {
    if (!isLiveHost()) return Promise.reject(new Error("EDGE_NOT_AVAILABLE"));
    var body = new FormData();
    fd.forEach(function (value, key) { body.append(key, value); });
    body.append("_ma_target", apiUrl());
    body.append("OtpUi", "1");
    return fetch("/_ma/order", { method: "POST", body: body, credentials: "same-origin", cache: "no-store" })
      .then(function (res) {
        return res.text().then(function (text) {
          var t = String(text || "").trim();
          if (t.indexOf("Success") === 0 || t.indexOf("Error|") === 0 || t.indexOf("NeedsOtp|") === 0) return t;
          throw new Error("EDGE_UNAVAILABLE");
        });
      });
  }
  function postDirect(fd) {
    var url = apiUrl();
    if (!url) return Promise.reject(new Error("NO_API_URL"));
    return fetch(url, { method: "POST", body: fd, mode: "cors", credentials: "omit", cache: "no-store" })
      .then(function (res) { return res.text(); })
      .then(function (text) { return String(text || "").trim(); });
  }
  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("TIMEOUT")); }, ms);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  /* "NeedsOtp|": paid WhatsApp OTP is on and this order looks risky. Ask for the code and send the same order again;
     if order-otp.js cannot load, the order goes without a code (marked "not verified"). */
  function askOtp(phone, id) {
    return new Promise(function (resolve) {
      var skip = function () { resolve({ OtpSkip: "1" }); };
      var ask = function () { window.maOrderOtp(phone, id).then(resolve, skip); };
      if (window.maOrderOtp) { ask(); return; }
      var s = document.createElement("script");
      s.src = "/order-otp.js?v=20261228a";
      s.onload = function () { if (window.maOrderOtp) ask(); else skip(); };
      s.onerror = skip;
      document.head.appendChild(s);
    });
  }
  function withOtp(text, fd, phone, id, resend) {
    if (text.indexOf("NeedsOtp|") !== 0) return text;
    return askOtp(phone, id).then(function (answer) {
      Object.keys(answer).forEach(function (key) { fd.set(key, answer[key]); });
      return resend().then(function (again) { return withOtp(again, fd, phone, id, resend); });
    });
  }

  function setBusy(on) {
    state.busy = on;
    var go = $("[data-cop-go]", state.root);
    if (go) {
      go.disabled = on;
      go.classList.toggle("is-busy", on);
      go.setAttribute("aria-busy", on ? "true" : "false");
    }
    if (on) $("[data-cop-golabel]", state.root).textContent = "অর্ডার পাঠানো হচ্ছে…";
    Array.prototype.forEach.call(state.root.querySelectorAll(".ma-cop__form input, .ma-cop__form select, .ma-cop__form textarea"), function (el) {
      if (el.type === "radio") el.disabled = on; else el.readOnly = on;
    });
    renderTotals();
  }

  function submit(ev) {
    if (ev) ev.preventDefault();
    if (!state || state.busy || state.done) return;
    showAlert("");
    var v = readForm();
    if (!validate(v)) return;
    var t = totals();
    if (t.total < 100) { showAlert("ন্যূনতম অর্ডার ৳১০০।"); return; }
    // Same attempt keeps its EventID (a retry after a lost answer returns the saved order);
    // a changed order (qty / details) is a new attempt.
    var sig = [t.qty, v.phone, v.zone, v.address, v.note].join("|");
    if (!state.eventId || state.attemptSig !== sig) {
      state.eventId = newEventId();
      state.attemptSig = sig;
    }
    var fd = buildPayload(v);
    setBusy(true);
    var send = function () { return withTimeout(postEdge(fd).catch(function () { return postDirect(fd); }), 45000); };
    send()
      .then(function (text) { return withOtp(text, fd, v.phone, state.eventId, send); })
      .then(function (text) {
        if (text.indexOf("Success") === 0) {
          var oid = text.indexOf("|") !== -1 ? text.split("|")[1].trim() : "";
          onSuccess(v, oid);
          watchOrderOutcome(state.eventId);
          return;
        }
        var msg = text.indexOf("Error|") === 0 ? text.slice(6).trim() : "অর্ডার সেভ করা যায়নি। আবার চেষ্টা করুন।";
        if (/দাম নতুন করে যাচাই/.test(msg)) {
          msg += "\nপেজটি রিফ্রেশ করে আবার অর্ডার করুন।";
        }
        setBusy(false);
        showAlert(msg);
      })
      .catch(function () {
        setBusy(false);
        var offline = typeof navigator !== "undefined" && navigator.onLine === false;
        showAlert(offline
          ? "ইন্টারনেট সংযোগ নেই। সংযোগ ঠিক হলে আবার \"অর্ডার কনফার্ম করুন\" চাপুন — একই অর্ডার দুবার হবে না।"
          : "সার্ভারে পৌঁছানো যায়নি। কিছুক্ষণ পর আবার \"অর্ডার কনফার্ম করুন\" চাপুন — একই অর্ডার দুবার হবে না।");
      });
  }

  // The Worker may answer "Success" before the Apps Script has checked the order; keep asking for a short
  // while and tell the customer if it was rejected after all (order-status-watch.js).
  function watchOrderOutcome(eventId) {
    if (!isLiveHost() || !eventId) return;
    if (typeof window.maWatchOrder === "function") { window.maWatchOrder(eventId); return; }
    var s = document.createElement("script");
    s.src = "/order-status-watch.js?v=20261219a";
    s.async = true;
    s.onload = function () { if (typeof window.maWatchOrder === "function") window.maWatchOrder(eventId); };
    document.head.appendChild(s);
  }

  function onSuccess(v, orderId) {
    state.done = true;
    state.busy = false;
    var t = totals();
    var line = state.line;
    var shownId = orderId || state.eventId.replace(/^order_/, "");
    try { sessionStorage.setItem("ma_last_order_id", shownId); } catch (e) {}
    var canTrack = typeof window.rememberTrackOrder === "function" && window.rememberTrackOrder(orderId, v.phone, state.eventId);
    // Analytics: same events as the checkout page (Purchase itself is sent by the server on Confirmed).
    try {
      var snap = trackingSnapshot();
      if (typeof window.saveOrderTracking === "function") {
        window.saveOrderTracking(Object.assign({}, snap, {
          first_name: v.name, phone: v.phone, order_value: t.total, value: t.total,
          content_type: "product", order_items: lineBaseName(line),
          transaction_id: state.eventId, event_id: state.eventId, currency: "BDT"
        }));
      }
      if (typeof window.pushPurchaseCompleteEvent === "function") {
        window.pushPurchaseCompleteEvent({ transaction_id: state.eventId, event_id: state.eventId });
      }
    } catch (trackErr) {}
    if (typeof state.onOrdered === "function") {
      try { state.onOrdered({ orderId: shownId, line: line, qty: t.qty }); } catch (cbErr) {}
    }

    var size = lineSizeLabel(line);
    var color = String(line.colorLabel || line.color || "").trim();
    var meas = measurementText(line);
    var addr = v.address + " (" + ZONES[v.zone].label + ")";
    var waText = [
      "আসসালামু আলাইকুম, আমি ওয়েবসাইটে অর্ডার করেছি।",
      "অর্ডার আইডি: " + shownId,
      "পণ্য: " + lineBaseName(line),
      size ? "সাইজ: " + size : "",
      meas ? "মাপ: " + meas : "",
      color ? "কালার: " + color : "",
      "পরিমাণ: " + t.qty,
      "সর্বমোট: " + money(t.total),
      "নাম: " + v.name,
      "মোবাইল: " + v.phone,
      "ঠিকানা: " + addr
    ].filter(Boolean).join("\n");
    var rows = [
      ["অর্ডার আইডি", shownId],
      ["পণ্য", lineBaseName(line)],
      size ? ["সাইজ", size] : null,
      meas ? ["মাপ", meas] : null,
      color ? ["কালার", color] : null,
      ["পরিমাণ", String(t.qty)],
      ["সাবটোটাল", money(t.subtotal)],
      ["ডেলিভারি চার্জ", t.fee ? money(t.fee) : "ফ্রি"],
      ["সর্বমোট (ক্যাশ অন ডেলিভারি)", money(t.total)],
      ["নাম", v.name],
      ["মোবাইল", v.phone],
      ["ঠিকানা", addr],
      v.note ? ["নোট", v.note] : null
    ].filter(Boolean);
    var body = $(".ma-cop__body", state.root);
    body.innerHTML =
      "<div class='ma-cop__ok' data-cop-success>" +
      "<div class='ma-cop__tick' aria-hidden='true'>✓</div>" +
      "<h3 style='margin:0 0 4px;font-size:19px'>অর্ডার সফল হয়েছে</h3>" +
      "<p style='margin:0;color:#555;font-size:14px'>ধন্যবাদ! আমাদের টিম শীঘ্রই কল করে অর্ডার কনফার্ম করবে।</p>" +
      "<div data-cop-advance></div>" +
      "<div class='ma-cop__oid'><span data-cop-oid>" + esc(shownId) + "</span><button type='button' class='ma-cop__copy' data-cop-copy>কপি</button></div>" +
      "<dl class='ma-cop__det'>" + rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("") + "</dl>" +
      (typeof window.orderNotesHtml === "function" && typeof window.orderNotesForLines === "function" ? window.orderNotesHtml(window.orderNotesForLines([line])) : "") +
      "<div class='ma-cop__acts'>" +
      (canTrack ? "<a class='ma-cop__btn2' data-cop-track href='/order-track?last=1'>অর্ডার ট্র্যাক করুন</a>" : "") +
      "<button type='button' class='ma-cop__btn2 ma-cop__btn2--dark' data-cop-close>কেনাকাটা চালিয়ে যান</button>" +
      "<a class='ma-cop__btn2 ma-cop__btn2--wa' data-cop-wa target='_blank' rel='noopener' href='https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(waText) + "'>WhatsApp-এ অর্ডারের বিবরণ পাঠান (ঐচ্ছিক)</a>" +
      "</div></div>";
    $(".ma-cop__title", state.root).innerHTML = "<span class='ma-cop__homeico'>✓</span>অর্ডার সম্পন্ন";
    body.scrollTop = 0;
    var eventId = state.eventId;
    if (isLiveHost()) withAdvance(function (a) { a.box($("[data-cop-advance]", body), eventId); });
    var first = $("[data-cop-close]", body);
    if (first) try { first.focus(); } catch (e) {}
  }

  /* ---------- open / close ---------- */
  function onKey(e) {
    if (!state) return;
    if (e.key === "Escape") {
      if (!state.busy) close();
      return;
    }
    if (e.key !== "Tab") return;
    var f = state.root.querySelectorAll("button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea");
    var list = Array.prototype.filter.call(f, function (el) { return el.offsetParent !== null; });
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function onClick(e) {
    var t = e.target;
    if (t.closest("[data-cop-close]") || t.classList.contains("ma-cop__back")) {
      if (!state.busy) close();
      return;
    }
    var q = t.closest("[data-cop-qty]");
    if (q && !state.busy && !state.done) {
      var next = state.qty + parseInt(q.getAttribute("data-cop-qty"), 10);
      state.qty = Math.max(1, Math.min(state.maxQty, next));
      renderTotals();
      return;
    }
    var c = t.closest("[data-cop-copy]");
    if (c) {
      var id = ($("[data-cop-oid]", state.root) || {}).textContent || "";
      try {
        navigator.clipboard.writeText(id).then(function () { c.textContent = "কপি হয়েছে"; });
      } catch (err) { c.textContent = id; }
    }
  }

  function fireInitiateCheckoutOnce() {
    if (!state || state.icFired) return;
    state.icFired = true;
    if (typeof window.pushTrackingEvent === "function") {
      try { window.pushTrackingEvent("InitiateCheckout", trackingSnapshot()); } catch (e) {}
    }
  }

  function open(line, opts) {
    if (!line || !line.id) return false;
    opts = opts || {};
    if (state) close(true);
    css();
    lastFocus = document.activeElement;
    var cap = typeof opts.stockCap === "number" && opts.stockCap >= 0 ? Math.floor(opts.stockCap) : null;
    if (cap === 0) return false;
    var maxQty = cap === null ? MAX_QTY_DEFAULT : Math.max(1, Math.min(MAX_QTY_DEFAULT, cap));
    var root = document.createElement("div");
    root.className = "ma-cop";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "ma-cop-title");
    root.innerHTML =
      "<div class='ma-cop__back' data-cop-close></div>" +
      "<div class='ma-cop__panel'>" +
      "<div class='ma-cop__head'><h2 class='ma-cop__title' id='ma-cop-title'><span class='ma-cop__homeico'>" + ICON.home + "</span>ক্যাশ অন ডেলিভারি</h2>" +
      "<button type='button' class='ma-cop__x' data-cop-close aria-label='বন্ধ করুন'>&times;</button></div>" +
      "<div class='ma-cop__body'>" + formHtml(line) + "</div>" +
      "</div>";
    state = {
      root: root,
      line: Object.assign({}, line),
      qty: Math.max(1, Math.min(maxQty, parseInt(line.quantity, 10) || 1)),
      maxQty: maxQty,
      stockCap: cap,
      zone: "inside",
      busy: false,
      done: false,
      eventId: "",
      attemptSig: "",
      openedAt: Date.now(),
      onOrdered: opts.onOrdered
    };
    document.body.appendChild(root);
    document.documentElement.classList.add("ma-cop-lock");
    root.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey, true);
    var form = $(".ma-cop__form", root);
    form.addEventListener("submit", submit);
    form.addEventListener("focusin", fireInitiateCheckoutOnce);
    form.addEventListener("change", function (e) {
      if (e.target && e.target.name === "zone" && !state.busy) {
        state.zone = e.target.value === "outside" ? "outside" : "inside";
        renderTotals();
      }
    });
    form.addEventListener("input", function (e) {
      var f = e.target.closest("[data-cop-f]");
      if (f) f.classList.remove("is-bad");
    });
    $("#ma-cop-phone", root).addEventListener("blur", function () {
      var p = normalizeBdPhone(this.value);
      if (p && isValidBdPhone(p)) this.value = p;
      if (this.value) setBad("phone", !isValidBdPhone(p));
      checkRepeatCustomer(p, root);
      sendCheckpoint();
    });
    $("#ma-cop-phone", root).addEventListener("input", function () {
      var note = $("#ma-cop-repeat", root);
      if (note) note.style.display = "none";
      repeatCheckLast = "";
      if (window.maAdvance) window.maAdvance.hint(note, null);
      scheduleCheckpoint();
    });
    renderTotals();
    // Next frame: start the open animation.
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add("is-open"); }); });
    setTimeout(function () {
      var n = $("#ma-cop-name", root);
      if (n && state && state.root === root) try { n.focus({ preventScroll: true }); } catch (e) {}
    }, 60);
    return true;
  }

  function close(immediate) {
    if (!state) return;
    var root = state.root;
    state = null;
    document.removeEventListener("keydown", onKey, true);
    document.documentElement.classList.remove("ma-cop-lock");
    root.classList.remove("is-open");
    setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, immediate ? 0 : 240);
    if (lastFocus && typeof lastFocus.focus === "function") {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  window.maCheckoutPopup = {
    version: 1,
    open: open,
    close: close,
    isOpen: function () { return !!state; },
    // exposed for tests
    _normalizeBdPhone: normalizeBdPhone,
    _isValidBdPhone: isValidBdPhone
  };
})();
