/**
 * Muslim Abaya — courier report card on the Add order page (admin-order-new.html).
 * 1) As soon as a valid 01XXXXXXXXX number is typed, this store's own order history is checked
 *    (AdminFraudCheck; free, no outside service).
 * 2) "সব কুরিয়ারে চেক করুন" asks the shop's own Steadfast and Pathao accounts, and SmartPOS too when its key is
 *    saved (AdminSmartPosPhoneCheck → CourierHistory.gs). Only on a click, so the daily limits are not
 *    spent by typing. Results are shown on this page only, never saved, and never block an order.
 * Pure helpers are exported for tests.
 */
(function (root) {
  "use strict";

  var RISK_TEXT = {
    low: { label: "ঝুঁকি মুক্ত", note: "এই কাস্টমারকে নিশ্চিন্তে পার্সেল দিতে পারেন।", tone: "ok" },
    medium: { label: "সতর্ক থাকুন", note: "কিছু পার্সেল ফেরত/বাতিল হয়েছে — ফোনে কনফার্ম করে নিন।", tone: "warn" },
    high: { label: "ঝুঁকিপূর্ণ", note: "অনেক পার্সেল ফেরত/বাতিল — অগ্রিম ডেলিভারি চার্জ নেওয়ার কথা ভাবুন।", tone: "bad" },
    "new": { label: "নতুন কাস্টমার", note: "এই নম্বরে আগের কোনো পার্সেলের তথ্য পাওয়া যায়নি।", tone: "info" },
    unknown: { label: "তথ্য অসম্পূর্ণ", note: "আগের অর্ডার আছে, কিন্তু এখনো ডেলিভারি/বাতিল হয়নি।", tone: "info" }
  };

  function cleanPhone(v) {
    var bn = "০১২৩৪৫৬৭৮৯";
    var d = String(v == null ? "" : v).replace(/[০-৯]/g, function (c) { return String(bn.indexOf(c)); }).replace(/\D/g, "");
    if (d.indexOf("8801") === 0 && d.length === 13) d = "0" + d.slice(3);
    return /^01\d{9}$/.test(d) ? d : "";
  }

  function n(v) { var x = Number(v); return v === "" || v == null || !isFinite(x) ? null : x; }
  function pct(success, total) { return total > 0 ? Math.round((success / total) * 100) : null; }

  /** One table row from this store's own history (AdminFraudCheck result). */
  function ownRow(own) {
    if (!own || !own.stats) return null;
    var s = own.stats;
    var failed = (s.cancelled || 0) + (s.fake || 0) + (s.returned || 0);
    return { courier: "Muslim Abaya (নিজের অর্ডার)", total: s.total || 0, success: s.delivered || 0, cancelled: failed,
      successRate: own.successRate == null ? null : own.successRate, own: true };
  }

  var RATING = { excellent_customer: "খুব ভালো কাস্টমার", good_customer: "ভালো কাস্টমার", regular_customer: "নিয়মিত কাস্টমার", new_customer: "নতুন কাস্টমার", fraud_customer: "ঝুঁকিপূর্ণ কাস্টমার" };

  /** Courier rows from a SmartPOS result; the success rate is worked out when the provider leaves it out. */
  function courierRows(sp) {
    return ((sp && sp.couriers) || []).map(function (c) {
      var total = n(c.total), success = n(c.success), cancelled = n(c.cancelled), rate = n(c.successRate);
      if (rate == null && total != null && success != null) rate = pct(success, total);
      var row = { courier: c.courier, total: total == null && c.totalText ? c.totalText : total, success: success, cancelled: cancelled, successRate: rate == null ? null : Math.round(rate) };
      var note = [RATING[c.rating] || "", n(c.reports) ? n(c.reports) + "টি অভিযোগ" : ""].filter(Boolean).join(" · ");
      if (note) row.courier += " (" + note + ")";
      return row;
    });
  }

  /**
   * Summary for the top cards. SmartPOS totals (all couriers) win when present; otherwise this
   * store's own history is used. `source` says which, so the page can label it honestly.
   */
  function summarize(own, sp) {
    if (sp && sp.ok !== false) {
      var rows = courierRows(sp);
      var total = n(sp.totalParcel), success = n(sp.successParcel), cancelled = n(sp.cancelParcel), rate = n(sp.successRate);
      // Steadfast tells a range ("25+") and a rate, not counts: then no total is made up.
      var hidden = sp.couriers && sp.couriers.some(function (c) { return n(c.total) == null || n(c.success) == null; }) && Array.isArray(sp.problems);
      if (total == null && rows.length && !hidden) {
        total = 0; success = 0; cancelled = 0;
        rows.forEach(function (r) { total += r.total || 0; success += r.success || 0; cancelled += r.cancelled || 0; });
      }
      if (rate == null && total) rate = pct(success || 0, total);
      // Use the provider's own label only when it is a real verdict; otherwise work it out from the numbers.
      var risk = /^(low|medium|high)$/.test(sp.risk) ? sp.risk : hidden || (sp.problems && sp.problems.length) ? "unknown" : (total ? (rate >= 80 ? "low" : rate >= 50 ? "medium" : "high") : "new");
      if (hidden) return { source: "couriers", total: rows.length === 1 && rows[0].total != null ? rows[0].total : null, success: null, cancelled: null, successRate: rate == null ? null : Math.round(rate), risk: risk };
      return { source: "couriers", total: total || 0, success: success || 0, cancelled: cancelled || 0,
        successRate: rate == null ? null : Math.round(rate), risk: risk };
    }
    if (own && own.stats) {
      var r = ownRow(own);
      return { source: "own", total: r.total, success: r.success, cancelled: r.cancelled, successRate: r.successRate,
        risk: own.blocked ? "high" : (RISK_TEXT[own.risk] ? own.risk : "unknown"), blocked: !!own.blocked, blockReason: own.blockReason || "" };
    }
    return null;
  }

  /** Last BD mobile number written in a list of chat texts (newest last), or "". */
  function findPhone(texts) {
    for (var i = (texts || []).length - 1; i >= 0; i--) {
      var t = String(texts[i] == null ? "" : texts[i]).replace(/[০-৯]/g, function (c) { return String("০১২৩৪৫৬৭৮৯".indexOf(c)); });
      var m = t.replace(/(\d)[\s-](?=\d)/g, "$1").match(/(?:\+?88)?01[3-9]\d{8}/g);
      if (m) { var p = cleanPhone(m[m.length - 1]); if (p) return p; }
    }
    return "";
  }

  var api = { RISK_TEXT: RISK_TEXT, cleanPhone: cleanPhone, findPhone: findPhone, ownRow: ownRow, courierRows: courierRows, summarize: summarize };
  root.MaCourierCheck = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (typeof document === "undefined") return;

  /* ---------------------------------- page ---------------------------------- */
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cell(v, suffix) { return v == null ? "—" : esc(v) + (suffix || ""); }

  var cur = { phone: "", own: null, sp: null, spError: "", ownLoading: false, spLoading: false }, timer = 0, seq = 0;

  function paint() {
    var card = $("ccCard");
    if (!card) return;
    // The inbox shows the card (with its own number box) even before a number is known.
    var always = card.hasAttribute("data-always");
    card.hidden = !cur.phone && !always;
    var box = $("ccPhoneInput");
    if (box && document.activeElement !== box && box.value !== cur.phone) box.value = cur.phone;
    var body = $("ccBody");
    if (body) body.hidden = !cur.phone;
    if ($("ccEmptyNote")) $("ccEmptyNote").hidden = !!cur.phone;
    if ($("ccPhone")) $("ccPhone").textContent = cur.phone;
    if (!cur.phone) return;
    var sum = summarize(cur.own, cur.sp);
    var head = $("ccSummary");
    if (!sum) {
      head.innerHTML = '<p class="cc-muted">' + (cur.ownLoading ? "আগের অর্ডার দেখা হচ্ছে…" : "এখনো কোনো তথ্য নেই।") + "</p>";
    } else {
      var t = RISK_TEXT[sum.risk] || RISK_TEXT.unknown;
      head.innerHTML =
        '<div class="cc-stats">' +
          '<div class="cc-stat"><b>' + cell(sum.total) + '</b><span>অর্ডার</span></div>' +
          '<div class="cc-stat is-ok"><b>' + cell(sum.success) + '</b><span>ডেলিভারি</span></div>' +
          '<div class="cc-stat is-bad"><b>' + cell(sum.cancelled) + '</b><span>বাতিল/ফেরত</span></div>' +
          '<div class="cc-stat is-rate cc-rate-' + t.tone + '"><b>' + (sum.successRate == null ? "—" : sum.successRate + "%") + '</b><span>সফলতার হার</span></div>' +
        "</div>" +
        '<div class="cc-verdict cc-' + t.tone + '"><b>' + esc(sum.blocked ? "ব্লকলিস্টে আছে" : t.label) + "</b><span>" +
          esc(sum.blocked ? ("এই নম্বরটি Blocked তালিকায় আছে" + (sum.blockReason ? ": " + sum.blockReason : "") + "।") : t.note) + "</span></div>" +
        '<p class="cc-source">' + (sum.source === "couriers" ? "হিসাব: " + esc((cur.sp && cur.sp.provider) || "কুরিয়ার") + "-এর তথ্য।" + (cur.sp && cur.sp.lowestRate ? " সফলতার হার: কুরিয়ারগুলোর মধ্যে সবচেয়ে কমটি।" : "") : "হিসাব: শুধু muslimabaya.com-এর নিজের অর্ডার। সব কুরিয়ারের তথ্য দেখতে নিচের বাটন চাপুন।") + "</p>";
    }

    var rows = [];
    var o = ownRow(cur.own);
    if (o) rows.push(o);
    rows = rows.concat(courierRows(cur.sp));
    $("ccRows").innerHTML = rows.length ? rows.map(function (r) {
      return '<tr' + (r.own ? ' class="is-own"' : "") + "><td>" + esc(r.courier) + "</td><td>" + cell(r.total) + "</td><td>" + cell(r.success) + "</td><td>" + cell(r.cancelled) + "</td><td>" + cell(r.successRate, "%") + "</td></tr>";
    }).join("") : '<tr><td colspan="5" class="cc-muted">কোনো তথ্য নেই।</td></tr>';

    var btn = $("ccCheckBtn");
    btn.disabled = cur.spLoading;
    btn.textContent = cur.spLoading ? "চেক হচ্ছে…" : (cur.sp ? "আবার চেক করুন" : "সব কুরিয়ারে চেক করুন");
    var note = $("ccNote");
    if (cur.spError) { note.className = "cc-note is-error"; note.textContent = cur.spError; }
    else if (cur.sp && cur.sp.problems) { note.className = "cc-note"; note.textContent = (cur.sp.problems.length ? "পাওয়া যায়নি: " + cur.sp.problems.join(" · ") + "। " : "") + "“—” মানে কুরিয়ার সংখ্যাটি জানায়নি।"; }
    else if (cur.sp && cur.sp.dailyUsage) { note.className = "cc-note"; note.textContent = "আজ এই সাইট থেকে " + cur.sp.dailyUsage.count + "টি চেক হয়েছে (ফ্রি প্ল্যানে দিনে আনুমানিক " + cur.sp.dailyUsage.freePlanLimit + "টি)।" + (cur.sp.communityReports ? " Community report: " + cur.sp.communityReports + "টি।" : ""); }
    else { note.className = "cc-note"; note.textContent = "আপনার নিজের Steadfast ও Pathao অ্যাকাউন্ট থেকে তথ্য আসে। Steadfast-এ চেকের সংখ্যা সীমিত, তাই দরকার হলেই চাপুন।"; }
  }

  function loadOwn(phone, id) {
    cur.ownLoading = true; paint();
    root.MaAdmin.call("AdminFraudCheck", { Phone: phone }).then(function (res) {
      if (id !== seq) return;
      cur.own = res && res.ok !== false ? res : null;
    }).catch(function () { if (id === seq) cur.own = null; }).then(function () {
      if (id !== seq) return;
      cur.ownLoading = false; paint();
    });
  }

  function checkCouriers() {
    if (!cur.phone || cur.spLoading || !root.MaAdmin) return;
    var id = seq, phone = cur.phone;
    cur.spLoading = true; cur.spError = ""; paint();
    root.MaAdmin.call("AdminSmartPosPhoneCheck", { Phone: phone }, { maxAgeMs: 0, timeoutMs: 30000 }).then(function (res) {
      if (id !== seq) return;
      if (!res || res.ok === false) throw new Error((res && res.message) || "চেক করা যায়নি");
      cur.sp = res;
    }).catch(function (err) {
      if (id !== seq) return;
      var m = String((err && err.message) || err || "চেক করা যায়নি");
      cur.spError = "চেক করা যায়নি: " + m;
    }).then(function () {
      if (id !== seq) return;
      cur.spLoading = false; paint();
    });
  }

  /** Called by the Add order page whenever the billing phone may have changed. */
  function onPhone(value) {
    var phone = cleanPhone(value);
    if (phone === cur.phone) return;
    clearTimeout(timer);
    seq++;
    cur = { phone: phone, own: null, sp: null, spError: "", ownLoading: false, spLoading: false };
    paint();
    if (!phone || !root.MaAdmin) return;
    var id = seq;
    timer = setTimeout(function () { loadOwn(phone, id); }, 500);
  }

  api.onPhone = onPhone;
  /** Redraw after a page re-creates the card's HTML (the inbox does this for every chat it opens). */
  api.refresh = paint;
  // Delegated, so it keeps working when the card's HTML is replaced.
  document.addEventListener("click", function (e) {
    if (e.target && e.target.closest && e.target.closest("#ccCheckBtn")) checkCouriers();
  });
  document.addEventListener("input", function (e) {
    if (e.target && e.target.id === "ccPhoneInput") onPhone(e.target.value);
  });
})(typeof window !== "undefined" ? window : globalThis);
