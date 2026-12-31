/* order-track.js — the public "অর্ডার ট্র্যাক করুন" page. The answers come from apps-script/OrderTrack.gs:
 * phone only → how far each order has come; phone + order ID → everything, and the change / cancel request.
 * localStorage "ma_track_order" = {id, phone, event, at}: the last order placed on this device (cart-utils.js
 * rememberTrackOrder). /order-track?last=1 opens that order at once. */
(function (global) {
  "use strict";
  var STEPS = ["অর্ডার পেয়েছি", "কনফার্ম", "প্যাকিং", "কুরিয়ারে", "ডেলিভারি"];
  var MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
  var WA_NUMBER = "8801551642683";
  var DEVICE_KEY = "ma_track_order";

  function toAscii(s) { return String(s || "").replace(/[০-৯]/g, function (d) { return String(d.charCodeAt(0) - 0x9E6); }); }
  function bn(s) { return String(s == null ? "" : s).replace(/[0-9]/g, function (d) { return String.fromCharCode(0x9E6 + Number(d)); }); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  /** "০১৭…", "+880 17…", "017-…" → "017…"; "" when it is not a Bangladeshi mobile number. */
  function cleanPhone(raw) {
    var d = toAscii(raw).replace(/\D/g, "");
    if (d.indexOf("880") === 0) d = d.slice(2);
    if (d.length === 10 && d.charAt(0) === "1") d = "0" + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
  }
  function cleanId(raw) { return toAscii(raw).replace(/[#\s]/g, "").toUpperCase(); }

  // "yyyy-mm-dd" (a day in Bangladesh) or a full time → "২৭ ডিসেম্বর"
  function dayText(value, withYear) {
    var ms = Date.parse(value);
    if (!ms) return "";
    var d = /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(ms) : new Date(ms + 6 * 3600000);
    return bn(d.getUTCDate()) + " " + MONTHS[d.getUTCMonth()] + (withYear ? " " + bn(d.getUTCFullYear()) : "");
  }

  function etaHtml(o) {
    if (o.state === "hold") return "<p class='ot-eta ot-eta--late'>ডেলিভারি নিয়ে সাহায্য লাগলে নিচের বাটনে আমাদের জানান।</p>";
    var e = o.eta;
    if (!e || !e.days) return "";
    if (!e.from) return "<p class='ot-eta'>কনফার্ম হওয়ার পর <strong>" + bn(e.days[0]) + "-" + bn(e.days[1]) + " দিনের</strong> মধ্যে ডেলিভারি</p>";
    if (e.late) return "<p class='ot-eta ot-eta--late'>ডেলিভারিতে স্বাভাবিকের চেয়ে দেরি হচ্ছে। নিচের বাটনে আমাদের জানান, আমরা খোঁজ নেব।</p>";
    return "<p class='ot-eta'>সম্ভাব্য ডেলিভারি: <strong>" + dayText(e.from) + " – " + dayText(e.to) + "</strong></p>";
  }

  function stepsHtml(o) {
    if (["active", "hold", "delivered"].indexOf(o.state) === -1) return "";
    return "<ol class='ot-steps' aria-label='অর্ডারের অগ্রগতি'>" + STEPS.map(function (label, i) {
      var done = i < o.stage || o.state === "delivered", now = i === o.stage && !done;
      return "<li class='" + (done ? "is-done" : now ? "is-now" : "") + "'" + (i === o.stage ? " aria-current='step'" : "") + "><i aria-hidden='true'>" +
        (done ? "✓" : bn(i + 1)) + "</i><span>" + label + "</span></li>";
    }).join("") + "</ol>";
  }

  /* ---------- product photo: the ordered colour, never another one ---------- */
  function nameKey(s) { return String(s || "").replace(/^\s*\d+\.\s*/, "").replace(/(\s*\[[^\]]*\])+\s*(\(.*\))?\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function colourKey(s) { return String(s || "").toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9\u0980-\u09ff]+/g, "-").replace(/^-+|-+$/g, ""); }
  function findProduct(item, catalog) {
    var id = String(item.id || "").split(/::|\||#/)[0], name = nameKey(item.name), byName = null;
    var keys = Object.keys(catalog || {});
    for (var i = 0; i < keys.length; i++) {
      var list = Array.isArray(catalog[keys[i]]) ? catalog[keys[i]] : [];
      for (var j = 0; j < list.length; j++) {
        if (!list[j]) continue;
        if (id && String(list[j].id) === id) return list[j];
        if (!byName && name && nameKey(list[j].name) === name) byName = list[j]; // the product got a new ID later
      }
    }
    return byName;
  }
  function itemInfo(item, catalog) {
    var p = findProduct(item, catalog), want = colourKey(item.color), out = { id: "", photo: "", colour: "" };
    if (want) out.colour = String(item.color).replace(/-/g, " ").replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
    if (!p) return out;
    out.id = String(p.id || "");
    var withPhoto = (Array.isArray(p.colorVariants) ? p.colorVariants : []).filter(function (v) { return v && v.image; });
    var match = withPhoto.filter(function (v) { return want && (colourKey(v.color) === want || colourKey(v.colorLabel) === want); })[0];
    if (match) { out.photo = match.image; out.colour = match.colorLabel || out.colour; }
    else if (!want || !withPhoto.length) out.photo = p.imageCard || p.image || "";
    if (out.photo && !/^(https?:)?\//.test(out.photo)) out.photo = "/" + out.photo;
    return out;
  }
  function itemsHtml(o, catalog) {
    var items = Array.isArray(o.items) ? o.items : [];
    if (!items.length) return o.product ? "<p class='ot-plain'>" + esc(o.product) + (o.size ? "<br>সাইজ: " + esc(o.size) : "") + "</p>" : "";
    return "<ul class='ot-items'>" + items.map(function (it) {
      var info = itemInfo(it, catalog);
      return "<li>" + (info.photo ? "<img src='" + esc(info.photo) + "' alt='' width='72' height='90' loading='lazy'>" : "<span class='ot-nophoto' aria-hidden='true'></span>") +
        "<div><strong>" + esc(it.name || it.id) + "</strong>" +
        (info.colour ? "<span>রং: " + esc(info.colour) + "</span>" : "") +
        (it.size ? "<span>সাইজ: " + esc(it.size) + "</span>" : "") +
        "<span>পরিমাণ: " + bn(it.qty || 1) + "</span>" +
        (o.state === "delivered" && info.id && info.id === String(it.id) ? "<a class='ot-review' href='/product/" + encodeURIComponent(info.id) + "' data-review='" + esc(info.id) + "'>রিভিউ দিন ★</a>" : "") +
        "</div></li>";
    }).join("") + "</ul>";
  }

  function requestHtml(o) {
    if (!o.canRequest) return "";
    return "<div class='ot-req'><p>কুরিয়ারে পাঠানোর আগে অর্ডারে বদল চাইলে:</p><div class='ot-row'>" +
      "<button type='button' class='ot-btn' data-kind='address' aria-expanded='false'>ঠিকানা বদলান</button>" +
      "<button type='button' class='ot-btn' data-kind='cancel' aria-expanded='false'>অর্ডার বাতিল করুন</button></div>" +
      "<form hidden><label><b></b><textarea rows='3' maxlength='250'></textarea></label>" +
      "<button type='submit' class='ot-btn ot-btn--dark'>অনুরোধ পাঠান</button></form><p class='ot-req-msg' role='status' hidden></p></div>";
  }

  function waLink(o) {
    var id = o.full ? o.orderId : "";
    return "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent("আসসালামু আলাইকুম, আমার অর্ডার নিয়ে জানতে চাই।" + (id ? "\nঅর্ডার আইডি: " + id : ""));
  }

  function cardHtml(o, catalog) {
    var rows = [];
    if (o.total) rows.push(["মোট", "৳" + bn(o.total)]);
    if (o.tracking) rows.push(["ট্র্যাকিং নম্বর", o.tracking]);
    return "<article class='ot-card ot-" + esc(o.state) + "'>" +
      "<header><div><strong>" + esc(o.orderId || "অর্ডার") + "</strong><time>" + dayText(o.date, true) + "</time></div>" +
      "<span class='ot-badge'>" + esc(o.statusText || o.status) + "</span></header>" +
      stepsHtml(o) + etaHtml(o) +
      (o.courierText ? "<p class='ot-courier'>" + esc(o.courierText) + "</p>" : "") +
      (o.full ? itemsHtml(o, catalog) : "") +
      (rows.length ? "<dl>" + rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("") + "</dl>" : "") +
      (o.state === "delivered" ? "<p class='ot-24'>পণ্যে কোনো সমস্যা থাকলে পার্সেল পাওয়ার <strong>২৪ ঘণ্টার মধ্যে</strong> ছবিসহ জানান।</p>" : "") +
      requestHtml(o) +
      "<div class='ot-row ot-help'><a class='ot-btn' href='" + esc(waLink(o)) + "' target='_blank' rel='noopener'>WhatsApp-এ জানান</a>" +
      "<button type='button' class='ot-btn' data-chat>লাইভ চ্যাট</button></div></article>";
  }

  global.MAOrderTrack = { cleanPhone: cleanPhone, cleanId: cleanId, dayText: dayText, itemInfo: itemInfo, cardHtml: cardHtml };
  if (typeof document === "undefined" || !document.getElementById("trackForm")) return;

  /* ---------- page ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var form = $("trackForm"), phoneEl = $("trackPhone"), idEl = $("trackOrderId"), list = $("orderList"), msg = $("trackMsg"), btn = $("trackSubmitBtn"), loading = $("trackLoading");
  var search = 0;

  function apiUrl() { return (global.MA_SITE_API && global.MA_SITE_API.url) || ""; }
  function say(kind, text) { msg.className = "track-msg" + (kind ? " show " + kind : ""); msg.textContent = text || ""; }
  function busy(on) { btn.disabled = on; loading.classList.toggle("show", on); }

  function render(orders, phone) {
    var catalog = global.CATEGORY_PRODUCTS || {};
    list.innerHTML = orders.map(function (o) { return cardHtml(o, catalog); }).join("");
    if (orders.some(function (o) { return !o.full; })) say("info", "পণ্য, দাম ও ট্র্যাকিং নম্বর দেখতে অর্ডার আইডি দিয়ে খুঁজুন। আপনার তথ্য গোপন রাখতে শুধু নম্বরে এগুলো দেখানো হয় না।");
    if (list.getBoundingClientRect().top > global.innerHeight * 0.6) list.scrollIntoView({ block: "start", behavior: "smooth" });
    Array.prototype.forEach.call(list.children, function (card, i) { bindCard(card, orders[i], phone); });
  }

  function bindCard(card, o, phone) {
    card.querySelector("[data-chat]").addEventListener("click", function () {
      if (typeof global.maOpenSupportChat !== "function") { global.open(waLink(o), "_blank", "noopener"); return; }
      global.maOpenSupportChat();
      var input = document.querySelector(".ma-chat-input");
      if (input && !input.value && o.full) {
        input.value = "অর্ডার আইডি: " + o.orderId + "\n";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    Array.prototype.forEach.call(card.querySelectorAll("[data-review]"), function (a) {
      a.addEventListener("click", function () {
        try { sessionStorage.setItem("ma_review_order", JSON.stringify({ productId: a.getAttribute("data-review"), orderId: o.orderId, phone: phone })); } catch (e) {}
      });
    });
    Array.prototype.forEach.call(card.querySelectorAll("img"), function (im) {
      im.addEventListener("error", function () { im.style.visibility = "hidden"; });
    });
    var box = card.querySelector(".ot-req");
    if (!box) return;
    var f = box.querySelector("form"), area = f.querySelector("textarea"), note = box.querySelector(".ot-req-msg"), send = f.querySelector("button"), kind = "";
    var picks = box.querySelectorAll("[data-kind]");
    function tell(text, ok) { note.hidden = !text; note.textContent = text || ""; note.className = "ot-req-msg" + (ok ? " is-ok" : ""); }
    Array.prototype.forEach.call(picks, function (b) {
      b.addEventListener("click", function () {
        var same = kind === b.getAttribute("data-kind") && !f.hidden;
        kind = b.getAttribute("data-kind");
        f.hidden = same;
        Array.prototype.forEach.call(picks, function (x) { x.setAttribute("aria-expanded", String(x === b && !same)); });
        f.querySelector("b").textContent = kind === "address" ? "নতুন পুরো ঠিকানা" : "বাতিলের কারণ (ঐচ্ছিক)";
        area.placeholder = kind === "address" ? "বাসা, এলাকা, থানা, জেলা" : "";
        send.textContent = kind === "address" ? "ঠিকানা বদলের অনুরোধ পাঠান" : "বাতিলের অনুরোধ পাঠান";
        area.value = "";
        tell("");
        if (!same) area.focus();
      });
    });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var text = area.value.trim();
      if (kind === "address" && text.length < 10) { tell("নতুন ঠিকানা পুরোটা লিখুন (বাসা, এলাকা, থানা, জেলা)।"); return; }
      send.disabled = true;
      tell("পাঠানো হচ্ছে…", true);
      fetch(apiUrl(), { method: "POST", body: new URLSearchParams({ RecordType: "OrderChangeRequest", Phone: phone, OrderId: o.orderId, Kind: kind, Text: text }) })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          send.disabled = false;
          if (!r || !r.ok) { tell((r && r.message) || "অনুরোধটি পাঠানো যায়নি। আবার চেষ্টা করুন।"); return; }
          f.hidden = true;
          box.querySelector(".ot-row").hidden = true;
          tell(r.message, true);
        })
        .catch(function () { send.disabled = false; tell("ইন্টারনেট সংযোগে সমস্যা। আবার চেষ্টা করুন, অথবা WhatsApp-এ জানান।"); });
    });
  }

  /** retries: a new order can take a minute to reach the order sheet. */
  function track(phone, id, retries) {
    var mine = ++search;
    say("");
    list.innerHTML = "";
    if (!apiUrl()) { say("error", "সার্ভিস সাময়িকভাবে বন্ধ আছে। কিছুক্ষণ পর আবার চেষ্টা করুন।"); return; }
    busy(true);
    fetch(apiUrl() + "?RecordType=OrderTrack&Phone=" + encodeURIComponent(phone) + (id ? "&OrderId=" + encodeURIComponent(id) : ""))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (mine !== search) return;
        if (data && data.ok === true && data.orders && data.orders.length) { busy(false); render(data.orders, phone); return; }
        if (data && data.ok === true && retries > 0) {
          say("info", "অর্ডারটি এখনো সিস্টেমে উঠছে। একটু অপেক্ষা করুন, নিজে থেকেই আবার খোঁজা হবে।");
          setTimeout(function () { if (mine === search) track(phone, id, retries - 1); }, 15000);
          return;
        }
        busy(false);
        if (!data || data.ok !== true) say("error", (data && data.message) || "এখন অর্ডারের তথ্য আনা যাচ্ছে না। একটু পর আবার চেষ্টা করুন।");
        else say("empty", id ? "এই নম্বর ও অর্ডার আইডিতে কোনো অর্ডার পাইনি। আইডি ঘরটি খালি রেখে শুধু নম্বর দিয়ে খুঁজে দেখুন।"
          : "এই নম্বরে কোনো অর্ডার পাইনি। যে নম্বর দিয়ে অর্ডার করেছেন, সেটি দিন। এইমাত্র অর্ডার করে থাকলে কয়েক মিনিট পর দেখুন।");
      })
      .catch(function () {
        if (mine !== search) return;
        busy(false);
        say("error", "ইন্টারনেট সংযোগে সমস্যা। আবার চেষ্টা করুন।");
      });
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var phone = cleanPhone(phoneEl.value);
    if (!phone) { search++; busy(false); list.innerHTML = ""; say("error", "সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন ০১৭১২৩৪৫৬৭৮)।"); phoneEl.focus(); return; }
    track(phone, cleanId(idEl.value), 0);
  });

  function start() {
    var last = null;
    try { last = JSON.parse(localStorage.getItem(DEVICE_KEY) || "null"); } catch (e) {}
    if (!last || !cleanPhone(last.phone) || Date.now() - Number(last.at || 0) > 45 * 86400000) return;
    if (!phoneEl.value) phoneEl.value = last.phone;
    if (!idEl.value) idEl.value = last.id || "";
    // Advance still to be paid for the order made on this device: show how to pay and the TrxID field again.
    if (last.event && global.maAdvance) global.maAdvance.box(document.getElementById("advanceBox"), last.event);
    if (!/[?&]last=1(&|$)/.test(location.search)) return;
    if (last.id) track(cleanPhone(last.phone), cleanId(last.id), 4);
    else if (last.event) waitForId(last, 0);
  }
  /** Right after ordering, the order number may not exist yet: ask the Worker until it does (about a minute). */
  function waitForId(last, tries) {
    var mine = tries ? search : ++search, phone = cleanPhone(last.phone);
    busy(true);
    say("info", "অর্ডারটি সিস্টেমে উঠছে। একটু অপেক্ষা করুন, নিজে থেকেই দেখা যাবে।");
    fetch("/_ma/order-status?id=" + encodeURIComponent(last.event), { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (r) {
        if (mine !== search) return;
        if (/^MA-/.test(String(r.orderId || ""))) {
          last.id = String(r.orderId);
          try { localStorage.setItem(DEVICE_KEY, JSON.stringify(last)); } catch (e) {}
          idEl.value = last.id;
          track(phone, cleanId(last.id), 4);
        } else if (r.state === "rejected") { busy(false); say("error", r.message || "অর্ডারটি সেভ হয়নি। আবার অর্ডার করুন, অথবা WhatsApp-এ জানান।"); }
        else if (tries >= 14 || (r.state && r.state !== "pending")) track(phone, "", 0);
        else setTimeout(function () { if (mine === search) waitForId(last, tries + 1); }, 5000);
      });
  }
  // site-api-config.js and the product list are deferred scripts further down the page.
  if (document.readyState === "complete") start(); else global.addEventListener("load", start, { once: true });
})(typeof window !== "undefined" ? window : globalThis);
