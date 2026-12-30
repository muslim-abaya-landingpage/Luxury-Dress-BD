/* SMS page: send by hand, gateway settings and the log. Nothing is sent until the gateway is ready (server decides). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var ready = false, details = {}; // phone -> { name, orderId, total } of orders picked on the Orders page
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /** Characters and how many SMS one message costs: 160/153 in plain English, 70/67 once any other letter is in it. */
  function parts(text) {
    var plain = /^[\x20-\x7e\n\r]*$/.test(text), n = text.length + (plain ? (text.match(/[\^{}\\\[~\]|]/g) || []).length : 0);
    var one = plain ? 160 : 70, more = plain ? 153 : 67;
    return { chars: n, sms: n === 0 ? 0 : n <= one ? 1 : Math.ceil(n / more), plain: plain };
  }
  function phones(text) {
    var seen = {}, good = [], bad = [];
    String(text || "").replace(/[০-৯]/g, function (c) { return String("০১২৩৪৫৬৭৮৯".indexOf(c)); }).split(/[,;\n\s]+/).filter(Boolean).forEach(function (raw) {
      var d = raw.replace(/\D/g, "").replace(/^88/, "");
      if (!/^01[3-9]\d{8}$/.test(d)) bad.push(raw); else if (!seen[d]) { seen[d] = true; good.push(d); }
    });
    return { good: good, bad: bad };
  }
  function fill(text, o) { return text.replace(/\{name\}/g, o.name || "").replace(/\{order\}/g, o.orderId || "").replace(/\{total\}/g, o.total == null ? "" : o.total); }
  if (typeof module === "object" && module.exports) { module.exports = { parts: parts, phones: phones }; return; }

  function show() {
    var want = /^#(settings|log)$/.test(location.hash) ? location.hash.slice(1) : "send";
    document.querySelectorAll("[data-part]").forEach(function (el) { el.hidden = el.getAttribute("data-part") !== want; });
    document.querySelectorAll("#smsTabs a").forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("href") === "#" + want); });
  }
  function plan() {
    var list = phones($("smsTo").value), text = $("smsText").value.trim(), total = 0;
    list.good.forEach(function (p) { total += parts(fill(text, details[p] || {})).sms; });
    return { list: list, text: text, total: total };
  }
  function hints() {
    var p = plan(), one = parts(p.text), o = parts($("smsOrderText").value.trim());
    $("smsToHint").textContent = p.list.good.length + "টি নম্বর" + (p.list.bad.length ? " · ভুল: " + p.list.bad.slice(0, 5).join(", ") : "");
    $("smsTextHint").textContent = one.chars + " অক্ষর · প্রতিজনে " + one.sms + "টি SMS" + (one.plain ? "" : " (বাংলায় ৭০ অক্ষরে ১টি)") + ". {name}, {order}, {total} লিখলে অর্ডারের তথ্য বসবে।";
    $("smsOrderHint").textContent = "প্রতি অর্ডারে প্রায় " + o.sms + "টি SMS-এর খরচ। {name}, {order}, {total} ব্যবহার করা যায়।";
    $("smsSend").disabled = !ready || !p.list.good.length || !p.text;
  }
  function render(r) {
    var s = r.settings || {};
    ready = !!r.ready;
    $("smsProvider").value = s.gateway === "alpha" ? "Alpha SMS" : s.gateway === "bulksmsbd" ? "BulkSMSBD" : "";
    $("smsSenderId").value = s.senderId || ""; $("smsLimit").value = s.dailyLimit || 100; $("smsApiKey").value = "";
    $("smsEnabled").checked = !!s.enabled; $("smsConfirm").checked = !!s.confirmOrders; $("smsOrderText").value = s.orderText || "";
    ["smsEnabled", "smsConfirm"].forEach(function (id) { $(id).dispatchEvent(new Event("change", { bubbles: true })); });
    $("smsKeyHint").textContent = r.hasKey ? "সেভ করা Key: " + (s.apiKeyHint || "•••") : "কোনো Key সেভ নেই।";
    var now = $("smsNow"), bal = r.balance;
    now.className = "ms-note" + (ready ? " is-ok" : " is-warn");
    now.textContent = (ready ? "SMS চালু আছে।" : "SMS এখন যাবে না: " + r.problem) +
      (bal ? (bal.ok ? " ব্যালেন্স: ৳" + bal.balance.toLocaleString("en-US") + "।" : " গেটওয়ে বলছে: " + bal.message) : "") + (r.today != null && ready ? " আজ পাঠানো: " + r.today + "/" + s.dailyLimit + "।" : "");
    if (r.log) $("smsLog").innerHTML = r.log.map(function (x) {
      return "<tr><td>" + esc(x.time) + "</td><td>" + esc(x.phone) + "</td><td>" + esc(x.orderId || "—") + '</td><td><span class="ms-pill is-' + (x.status === "Sent" ? "active" : "expired") + '">' + esc(x.status) + "</span></td><td>" + esc(x.text) + "</td></tr>";
    }).join("") || '<tr><td colspan="5" class="cm-empty">এখনো কোনো SMS পাঠানো হয়নি।</td></tr>';
    hints();
  }
  function load() {
    return MaAdmin.call("AdminSmsSettingsGet", { Details: "1" }, { maxAgeMs: 0, timeoutMs: 45000 }).then(render).catch(function (e) { $("smsNow").textContent = "লোড করা যায়নি: " + e.message; });
  }
  function rid() { return "sms-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }

  $("smsForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var msg = $("smsMessage"); $("smsSave").disabled = true; msg.textContent = "সেভ হচ্ছে…";
    MaAdmin.call("AdminSmsSettingsSave", { Enabled: $("smsEnabled").checked ? "1" : "0", Provider: $("smsProvider").value, SenderId: $("smsSenderId").value.trim(), ApiKey: $("smsApiKey").value,
      ConfirmOrders: $("smsConfirm").checked ? "1" : "0", OrderText: $("smsOrderText").value.trim(), DailyLimit: $("smsLimit").value })
      .then(function () { msg.textContent = "সেভ হয়েছে।"; return load(); }, function (e) { msg.textContent = "সেভ হয়নি: " + e.message; })
      .then(function () { $("smsSave").disabled = false; });
  });
  $("smsSendForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var p = plan(), msg = $("smsSendMsg"), sent = 0, failed = [];
    if (!ready || !p.list.good.length || !p.text) return;
    if (!confirm(p.list.good.length + " জনকে মোট " + p.total + "টি SMS-এর খরচে পাঠাবেন?\n\n" + fill(p.text, details[p.list.good[0]] || {}))) return;
    $("smsSend").disabled = true;
    var people = p.list.good.map(function (x) { return Object.assign({ phone: x }, details[x] || {}); }), jobs = [];
    while (people.length) jobs.push(people.splice(0, 25));
    jobs.reduce(function (chain, job) {
      return chain.then(function () {
        msg.textContent = "পাঠানো হচ্ছে… " + sent + "টি গেছে";
        return MaAdmin.call("AdminSmsSend", { People: JSON.stringify(job), Text: p.text, RequestId: rid() }, { maxAgeMs: 0, timeoutMs: 120000 }).then(function (r) {
          sent += r.sent; r.results.forEach(function (x) { if (!x.ok) failed.push(x.phone + " (" + x.message + ")"); });
        });
      });
    }, Promise.resolve()).then(function () { msg.textContent = sent + "টি পাঠানো হয়েছে" + (failed.length ? " · যায়নি: " + failed.join(", ") : "।"); $("smsText").value = ""; },
      function (e) { msg.textContent = sent + "টির কথা নিশ্চিত। এরপর সমস্যা: " + e.message + "। আবার পাঠানোর আগে SMS log দেখুন।"; }).then(load);
  });
  ["smsTo", "smsText", "smsOrderText"].forEach(function (id) { $(id).addEventListener("input", hints); });
  window.addEventListener("hashchange", show);
  try {
    var picked = JSON.parse(sessionStorage.getItem("ma_sms_people") || "[]"); sessionStorage.removeItem("ma_sms_people");
    picked.forEach(function (o) { phones(o.phone).good.forEach(function (d) { if (!details[d]) details[d] = { name: o.name, orderId: o.orderId, total: o.total }; }); });
    if (Object.keys(details).length) $("smsTo").value = Object.keys(details).join(", ");
  } catch (e) {}
  show(); hints();
  document.addEventListener("DOMContentLoaded", function () { MaAdminGuard.require().then(function (s) { if (s) load(); }); });
})();
