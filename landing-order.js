/**
 * Order form of a landing page (/lp/…). The form and its data come from functions/_lib/landing/order-form.js.
 *
 * Sends the same order fields to the same place as the site's popup checkout (checkout-popup.js): the Worker at
 * /_ma/order, or straight to the Apps Script when the Worker can not be reached. The server checks product, size,
 * price, stock, phone and duplicates again. Extra fields for the Worker only: which landing page and which ad.
 * Purchase is never sent from here; the server sends it when the order is confirmed.
 */
(function () {
  "use strict";
  var box = document.getElementById("order"), dataEl = document.getElementById("lpOrder");
  if (!box || !dataEl) return;
  var form = box.querySelector("form"), D = JSON.parse(dataEl.textContent);
  var MAX_QTY = 10, MAX_SITE_AGE_MS = 25 * 60 * 1000;
  var qty = 1, busy = false, openedAt = Date.now(), eventId = "", attempt = "", started = false, added = false;

  function $(sel) { return box.querySelector(sel); }
  function money(n) { return "৳" + Math.round(Number(n) || 0).toLocaleString("en-US"); }
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function call(name) { // a helper of cart-utils.js; the form works without it
    if (typeof window[name] !== "function") return undefined;
    try { return window[name].apply(window, [].slice.call(arguments, 1)); } catch (e) { return undefined; }
  }
  function phoneOf(raw) {
    var d = String(raw || "").replace(/[০-৯]/g, function (c) { return String(c.charCodeAt(0) - 0x09E6); }).replace(/\D/g, "");
    return d.length === 13 && d.indexOf("88") === 0 ? d.slice(2) : d;
  }
  function picked(name) { var el = form.querySelector('input[name="' + name + '"]:checked'); return el ? Number(el.value) : -1; }

  /* ---------- what is being ordered ---------- */
  function current() {
    var type = D.types.length ? D.types[Math.max(0, picked("type"))] : null;
    var color = D.colors.length > 1 ? D.colors[Math.max(0, picked("color"))] : D.colors[0] || { label: "", value: "", image: "" };
    var missing = [];
    var size = D.choices.map(function (texts, i) {
      var at = texts.length === 1 ? 0 : picked("size" + i);
      if (at < 0) missing.push("size" + i);
      return at < 0 ? "" : texts[at];
    }).filter(Boolean).join(" · ");
    var district = form.district.value, price = type ? type.price : D.price;
    var fee = !district ? null : D.delivery.freeQty > 0 && qty >= D.delivery.freeQty ? 0 : district === "ঢাকা" ? D.delivery.dhaka : D.delivery.outside;
    return { type: type ? type.name : "", color: color, size: size, missing: missing, price: price, sub: price * qty, fee: fee, total: price * qty + (fee || 0), district: district };
  }
  function line(c) {
    return { id: D.id, name: D.name, price: c.price, quantity: qty, size: c.size, color: c.color.value, colorLabel: c.color.label, productType: c.type, category: D.category, image: c.color.image || D.image };
  }
  function snapshot(c) {
    return call("buildCartTrackingSnapshot", [line(c)]) || { content_ids: [D.id], contents: [{ id: D.id, quantity: qty, item_price: c.price }], value: c.sub, currency: "BDT" };
  }
  function show() {
    var c = current();
    $('[data-o="qty"]').textContent = String(qty);
    $('[data-o="sub"]').textContent = money(c.sub);
    $('[data-o="fee"]').textContent = c.fee === null ? "জেলা বেছে নিন" : c.fee === 0 ? "ফ্রি" : money(c.fee);
    $('[data-o="total"]').textContent = money(c.total);
    $('[data-o="go"]').textContent = busy ? "অর্ডার পাঠানো হচ্ছে…" : "অর্ডার কনফার্ম করুন" + (c.fee === null ? "" : " · " + money(c.total));
    $('[data-q="-1"]').disabled = busy || qty <= 1;
    $('[data-q="1"]').disabled = busy || qty >= MAX_QTY;
  }

  /* ---------- district → upazila ---------- */
  var areas = null;
  function loadAreas() {
    if (areas) return areas;
    areas = new Promise(function (resolve) {
      if (window.CHECKOUT_UPAZILAS_BY_DISTRICT) return resolve();
      var s = document.createElement("script");
      s.src = "/checkout-locations-data.js?v=20261225";
      s.onload = resolve;
      s.onerror = resolve; // the list then has only "not in the list", and the address is still asked
      document.head.appendChild(s);
    });
    return areas;
  }
  function fillUpazila() {
    var district = form.district.value, sel = form.upazila;
    sel.length = 0;
    sel.disabled = !district;
    sel.add(new Option(district ? "উপজেলা বা থানা বেছে নিন" : "আগে জেলা বেছে নিন", ""));
    if (!district) return;
    loadAreas().then(function () {
      if (form.district.value !== district || sel.length > 1) return;
      ((window.CHECKOUT_UPAZILAS_BY_DISTRICT || {})[district] || []).forEach(function (name) { sel.add(new Option(name, name)); });
      sel.add(new Option("তালিকায় নেই", "-"));
    });
  }

  /* ---------- checking ---------- */
  function bad(key, on) { var f = $('[data-f="' + key + '"]'); if (f) f.classList.toggle("bad", !!on); }
  function alertBox(msg) { var a = $(".of-alert"); a.textContent = msg || ""; a.hidden = !msg; if (msg) a.scrollIntoView({ block: "nearest" }); }
  function read() {
    return { name: clean(form.name.value), phone: phoneOf(form.phone.value), upazila: form.upazila.value, address: clean(form.address.value) };
  }
  function check(c, v) {
    var wrong = c.missing.slice();
    if (v.name.length < 2) wrong.push("name");
    if (!/^01[3-9]\d{8}$/.test(v.phone)) wrong.push("phone");
    if (!c.district) wrong.push("district");
    if (c.district && !v.upazila) wrong.push("upazila");
    if (v.address.length < 5) wrong.push("address");
    [].forEach.call(box.querySelectorAll("[data-f]"), function (f) { f.classList.toggle("bad", wrong.indexOf(f.getAttribute("data-f")) >= 0); });
    if (!wrong.length) return true;
    var first = $('[data-f="' + wrong[0] + '"]');
    first.scrollIntoView({ block: "center" });
    var el = first.querySelector("input,select,textarea");
    if (el) el.focus({ preventScroll: true });
    return false;
  }

  /* ---------- order fields (the same as checkout-popup.js) ---------- */
  function adDetails() {
    var qp = new URLSearchParams(location.search), out = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "campaign_id", "adset_id", "ad_id", "fbclid"].forEach(function (k) {
      var v = clean(qp.get(k));
      if (v && v.indexOf("{{") < 0) out[k] = v.slice(0, k === "fbclid" ? 400 : 150);
    });
    return out;
  }
  function payload(c, v) {
    var l = line(c), fd = new URLSearchParams(), i;
    var slot = "1. " + D.name + (c.color.label ? " [Color: " + c.color.label.replace(/[\[\]\r\n]/g, " ").trim() + "]" : "");
    var set = function (k, val) { fd.append(k, val == null ? "" : String(val)); };
    if (Date.now() - openedAt > MAX_SITE_AGE_MS) openedAt = Date.now() - 5000;
    set("RecordType", "Order"); set("SiteTs", openedAt); set("_hp", "");
    set("Name", v.name); set("Phone", v.phone);
    set("Address", [v.address, v.upazila === "-" ? "" : v.upazila, c.district].filter(Boolean).join(", ").slice(0, 400));
    set("District", c.district); set("Quantity", qty); set("Design", slot); set("Total", c.total);
    set("EventID", eventId); set("EventTime", Math.floor(Date.now() / 1000)); set("ProductSlotCount", 50);
    set("PaymentMethod", "Cash On Delivery"); set("PaymentPlan", "Cash On Delivery");
    ["SenderNumber", "TransactionID", "BankReference", "CouponCode", "SpecialNotes"].forEach(function (k) { set(k, ""); });
    set("Product_1", slot);
    for (i = 2; i <= 50; i++) set("Product_" + i, "");
    set("CartJSON", JSON.stringify([{ id: D.id, name: D.name, qty: qty, price: c.price, size: c.size, color: c.color.value, productType: c.type, category: D.category }]));
    set("Source", call("maOrderSource"));
    set("Image_1", l.image);
    for (i = 2; i <= 12; i++) set("Image_" + i, "");
    var snap = snapshot(c);
    var meta = call("applyMetaTrackingFields", { phone: v.phone, first_name: v.name, event_id: eventId, transaction_id: eventId, value: c.total, currency: "BDT", content_type: "product", content_ids: snap.content_ids, contents: snap.contents }) || {};
    if (meta.fbc) set("FBC", meta.fbc);
    if (meta.fbp) set("FBP", meta.fbp);
    if (meta.external_id) set("ExternalID", meta.external_id);
    if (meta.event_source_url) set("EventSourceUrl", meta.event_source_url);
    if (meta.client_user_agent) set("ClientUserAgent", meta.client_user_agent);
    if (meta.content_ids && meta.content_ids.length) set("ContentIDs", meta.content_ids.join(","));
    var ga = call("maGaTrackingIds") || {};
    if (ga.client_id) set("GaClientId", ga.client_id);
    if (ga.session_id) set("GaSessionId", ga.session_id);
    return fd;
  }

  /* ---------- sending ---------- */
  function apiUrl() { return String(call("getSiteApiUrl") || ""); }
  function postWorker(fd) {
    if (!/^(www\.)?muslimabaya\.com$/i.test(location.hostname)) return Promise.reject(new Error("NO_WORKER"));
    var body = new FormData();
    fd.forEach(function (value, key) { body.append(key, value); });
    body.append("_ma_target", apiUrl());
    body.append("OtpUi", "1");
    body.append("LandingPage", JSON.stringify({ page: D.page, ad: adDetails() }));
    return fetch("/_ma/order", { method: "POST", body: body, credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.text(); }).then(function (t) {
      t = t.trim();
      if (/^(Success|Error\||NeedsOtp\|)/.test(t)) return t;
      throw new Error("WORKER_UNAVAILABLE");
    });
  }
  function postDirect(fd) {
    if (!apiUrl()) return Promise.reject(new Error("NO_API_URL"));
    return fetch(apiUrl(), { method: "POST", body: fd, mode: "cors", credentials: "omit", cache: "no-store" }).then(function (r) { return r.text(); }).then(function (t) { return t.trim(); });
  }
  function limited(promise) {
    return Promise.race([promise, new Promise(function (_, no) { setTimeout(function () { no(new Error("TIMEOUT")); }, 45000); })]);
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
  // Unfinished order: the same CartCheckpoint as /checkout and the popup. The order itself marks it converted.
  var checkpointTimer = 0, checkpointSig = "";
  function checkpoint() {
    if (busy || !box.contains(form)) return;
    var v = read(), c = current(), url = call("getSiteApiUrl");
    if (!url || !/^01[3-9]\d{8}$/.test(v.phone) || !(c.sub > 0)) return;
    var summary = (D.name + " x" + qty).slice(0, 200), sig = v.phone + "|" + summary;
    if (sig === checkpointSig) return;
    checkpointSig = sig;
    var q = new URLSearchParams({ RecordType: "CartCheckpoint", Phone: v.phone, Name: v.name, CartSummary: summary, CartValue: String(c.sub) });
    fetch(url, { method: "POST", body: q, credentials: "omit", cache: "no-store", keepalive: true }).catch(function () { checkpointSig = ""; });
  }
  function setBusy(on) {
    busy = on;
    $(".of-go").disabled = on;
    [].forEach.call(form.elements, function (el) { if (el.type === "radio" || el.tagName === "SELECT") el.disabled = on; else el.readOnly = on; });
    if (!form.district.value) form.upazila.disabled = true;
    show();
  }
  function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    alertBox("");
    begin();
    var c = current(), v = read();
    if (!check(c, v)) return;
    // The same details keep their order number, so trying again after a lost answer never makes a second order.
    var sig = JSON.stringify([qty, c.type, c.color.label, c.size, c.district, v]);
    if (sig !== attempt) { attempt = sig; eventId = "order_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8); }
    var fd = payload(c, v);
    setBusy(true);
    var send = function () { return limited(postWorker(fd).catch(function () { return postDirect(fd); })); };
    send().then(function (text) { return withOtp(text, fd, v.phone, eventId, send); }).then(function (text) {
      if (text.indexOf("Success") === 0) return done(c, v, (text.split("|")[1] || "").trim());
      setBusy(false);
      var msg = text.indexOf("Error|") === 0 ? text.slice(6).trim() : "অর্ডার সেভ করা যায়নি। আবার চেষ্টা করুন।";
      alertBox(msg + (/দাম নতুন করে যাচাই/.test(msg) ? "\nপেজটি রিফ্রেশ করে আবার অর্ডার করুন।" : ""));
    }).catch(function () {
      setBusy(false);
      alertBox((navigator.onLine === false ? "ইন্টারনেট সংযোগ নেই। সংযোগ ঠিক হলে" : "সার্ভারে পৌঁছানো যায়নি। কিছুক্ষণ পর") + " আবার বাটনটি চাপুন। একই অর্ডার দুবার হবে না।");
    });
  }

  function done(c, v, orderId) {
    var shown = orderId || eventId.replace(/^order_/, ""), snap = snapshot(c);
    call("saveOrderTracking", Object.assign({}, snap, { first_name: v.name, phone: v.phone, order_value: c.total, value: c.total, content_type: "product", order_items: D.name, transaction_id: eventId, event_id: eventId, currency: "BDT" }));
    call("pushPurchaseCompleteEvent", { transaction_id: eventId, event_id: eventId });
    var rows = [["অর্ডার আইডি", shown], ["পণ্য", D.name], ["ধরন", c.type], ["রং", c.color.label], ["সাইজ", c.size], ["পরিমাণ", String(qty)],
      ["ডেলিভারি চার্জ", c.fee ? money(c.fee) : "ফ্রি"], ["সর্বমোট", money(c.total)], ["মোবাইল", v.phone]].filter(function (r) { return r[1]; });
    var out = document.createElement("div"), add = function (parent, tag, text) { var el = document.createElement(tag); el.textContent = text || ""; parent.appendChild(el); return el; };
    out.className = "of-done";
    out.tabIndex = -1;
    add(out, "h2", "অর্ডার সফল হয়েছে");
    add(out, "p", "ধন্যবাদ! আমরা শীঘ্রই কল করে অর্ডার কনফার্ম করব।");
    var pay = add(out, "div"), orderEvent = eventId;
    withAdvance(function (a) { a.box(pay, orderEvent); });
    var dl = add(out, "dl");
    rows.forEach(function (r) { var row = add(dl, "div"); add(row, "dt", r[0]); add(row, "dd", r[1]); });
    if (D.whatsapp) {
      var wa = add(out, "a", "WhatsApp-এ অর্ডারের বিবরণ পাঠান");
      wa.className = "wa";
      wa.rel = "noopener";
      wa.href = D.whatsapp + "?text=" + encodeURIComponent("আসসালামু আলাইকুম, আমি ওয়েবসাইটে অর্ডার করেছি।\n" + rows.map(function (r) { return r[0] + ": " + r[1]; }).join("\n"));
    }
    box.textContent = "";
    box.appendChild(out);
    var bar = document.querySelector(".bar");
    if (bar) bar.hidden = true;
    out.focus({ preventScroll: true });
    box.scrollIntoView({ block: "start" });
    watch(eventId);
  }
  // "Success" can come before the sheet has checked the order; the shop's watcher tells the customer if it is refused.
  function watch(id) {
    if (!/^(www\.)?muslimabaya\.com$/i.test(location.hostname)) return;
    var s = document.createElement("script");
    s.src = "/order-status-watch.js?v=20261219a";
    s.onload = function () { call("maWatchOrder", id); };
    document.head.appendChild(s);
  }

  /* ---------- events: the shop's own helper sends them to the one central Pixel through GTM ---------- */
  function addToCart() {
    if (added) return;
    added = true;
    call("pushTrackingEvent", "AddToCart", Object.assign({ content_type: "product", content_name: D.name }, snapshot(current())));
  }
  function begin() {
    addToCart();
    if (started) return;
    started = true;
    call("pushTrackingEvent", "InitiateCheckout", snapshot(current()));
  }
  // Visitors per page for the admin panel. The shop's own devices are not counted, as with the Pixel.
  function countVisit() {
    if (!/^(www\.)?muslimabaya\.com$/i.test(location.hostname) || (window.MaTrackGuard && window.MaTrackGuard.blocked())) return;
    var id = "";
    try {
      id = localStorage.getItem("ma_lp_visitor") || "";
      if (!/^v\.[a-z0-9]{8,40}$/.test(id)) { id = "v." + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem("ma_lp_visitor", id); }
    } catch (e) { return; }
    var ad = adDetails(), body = JSON.stringify({ page: D.page, visitor: id, source: ad.utm_source || (ad.fbclid ? "facebook" : ""), campaign: ad.utm_campaign || "" });
    fetch("/api/landing-visit", { method: "POST", body: body, keepalive: true }).catch(function () {});
  }
  function viewed() {
    countVisit();
    var c = current();
    call("pushTrackingEvent", "ViewContent", Object.assign({ content_type: "product", content_name: D.name, content_category: D.category }, snapshot(c)));
  }

  form.addEventListener("submit", submit);
  form.addEventListener("click", function (e) {
    var b = e.target.closest("[data-q]");
    if (!b || busy) return;
    qty = Math.max(1, Math.min(MAX_QTY, qty + Number(b.getAttribute("data-q"))));
    addToCart();
    show();
  });
  form.addEventListener("change", function (e) {
    var key = e.target.name;
    bad(key, false);
    if (key === "district") fillUpazila();
    if (e.target.type === "radio") addToCart();
    if (key === "color") {
      var c = current().color, shot = c.image && [].filter.call(document.querySelectorAll(".track img"), function (im) { return im.src === new URL(c.image.replace("https://muslimabaya.com/", "/"), location.href).href; })[0];
      if (shot) shot.parentNode.scrollLeft = shot.offsetLeft - shot.parentNode.offsetLeft;
    }
    show();
  });
  // Customer payment rule (advance-notice.js): the note under the phone number and the "how to pay" box after ordering.
  function withAdvance(run) {
    if (!/^(www\.)?muslimabaya\.com$/i.test(location.hostname)) return;
    if (window.maAdvance) { run(window.maAdvance); return; }
    var s = document.createElement("script");
    s.src = "/advance-notice.js?v=20270101b";
    s.onload = function () { if (window.maAdvance) run(window.maAdvance); };
    document.head.appendChild(s);
  }
  var asked = "";
  form.phone.addEventListener("input", function () {
    var phone = phoneOf(form.phone.value);
    if (phone === asked) return;
    asked = phone;
    if (window.maAdvance) window.maAdvance.hint(form.phone, null);
    if (!/^01[3-9]\d{8}$/.test(phone)) return;
    fetch("/_ma/repeat?phone=" + encodeURIComponent(phone), { credentials: "omit" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
      if (data && data.advance && phone === asked) withAdvance(function (a) { a.hint(form.phone, data); });
    }).catch(function () {});
  });
  form.addEventListener("input", function (e) {
    bad(e.target.name, false);
    if (e.target.name === "phone") { clearTimeout(checkpointTimer); checkpointTimer = setTimeout(checkpoint, 1200); }
  });
  form.phone.addEventListener("blur", checkpoint);
  form.addEventListener("focusin", function (e) { if (/^(text|tel|textarea|select-one)$/.test(e.target.type)) { loadAreas(); begin(); } });
  [].forEach.call(document.querySelectorAll('a[href="#order"]'), function (a) { a.addEventListener("click", addToCart); });
  // The fixed order bar would cover the form's own button.
  var fixed = document.querySelector(".bar");
  if (fixed && "IntersectionObserver" in window) new IntersectionObserver(function (es) { fixed.hidden = es[0].isIntersecting || !box.contains(form); }).observe(box);
  if (form.district.value) fillUpazila(); // details the browser kept after "back"
  show();
  viewed();
})();
