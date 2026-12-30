/* Coupons page: the list lives in the "Coupons" tab of the order sheet, the same one checkout reads. */
(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(v) { return "৳" + (Number(v) || 0).toLocaleString("en-US"); }
  var list = [], editing = "";
  var STATE = { active: "Active", off: "Off", expired: "Expired", used: "Limit reached" };

  function paint() {
    $("cpRows").innerHTML = list.length ? list.map(function (c, i) {
      return "<tr><td><strong>" + esc(c.code) + "</strong></td><td>" + (c.type === "percent" ? esc(c.value) + "%" : money(c.value)) + "</td><td>" + (c.minOrder ? money(c.minOrder) : "—") +
        "</td><td>" + esc(c.expiry || "—") + "</td><td>" + esc(c.used) + (c.limit ? " / " + esc(c.limit) : "") + '</td><td><span class="ms-pill is-' + esc(c.state) + '">' + esc(STATE[c.state] || c.state) +
        '</span></td><td><span class="ms-acts"><button type="button" class="adm-btn" data-edit="' + i + '">Edit</button><button type="button" class="adm-btn" data-toggle="' + i + '">' + (c.active ? "Turn off" : "Turn on") + "</button></span></td></tr>";
    }).join("") : '<tr><td colspan="7" class="cm-empty">কোনো কুপন নেই। "+ Add Coupon" চেপে প্রথমটি বানান।</td></tr>';
  }
  function load() {
    return MaAdmin.call("AdminCouponList", {}, { maxAgeMs: 0 }).then(function (r) { list = r.coupons || []; paint(); })
      .catch(function (e) { $("cpRows").innerHTML = '<tr><td colspan="7" class="cm-empty">লোড করা যায়নি: ' + esc(e.message) + "</td></tr>"; });
  }
  function open(c) {
    editing = c ? c.code : "";
    $("cpFormTitle").textContent = c ? "Edit " + c.code : "New coupon";
    $("cpCode").value = c ? c.code : ""; $("cpCode").readOnly = !!c;
    $("cpType").value = c ? c.type : "percent"; $("cpValue").value = c ? c.value : "";
    $("cpMin").value = c && c.minOrder ? c.minOrder : ""; $("cpExpiry").value = c ? c.expiry : ""; $("cpLimit").value = c && c.limit ? c.limit : "";
    $("cpActive").checked = c ? c.active : true; $("cpMessage").textContent = "";
    $("cpPanel").hidden = false; $(c ? "cpValue" : "cpCode").focus();
  }
  function send(c, isNew) {
    return MaAdmin.call("AdminCouponSave", { Code: c.code, CouponType: c.type, Value: c.value, MinOrder: c.minOrder || 0, Expiry: c.expiry || "", Limit: c.limit || 0, Active: c.active ? "1" : "0", New: isNew ? "1" : "" }).then(load);
  }
  $("cpNew").addEventListener("click", function () { open(null); });
  $("cpCancel").addEventListener("click", function () { $("cpPanel").hidden = true; });
  $("cpForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var c = { code: $("cpCode").value.trim().toUpperCase(), type: $("cpType").value, value: Number($("cpValue").value), minOrder: Number($("cpMin").value) || 0, expiry: $("cpExpiry").value, limit: Number($("cpLimit").value) || 0, active: $("cpActive").checked };
    var msg = $("cpMessage");
    if (!/^[A-Z0-9_-]{3,24}$/.test(c.code)) { msg.textContent = "কোডে ৩–২৪টি ইংরেজি অক্ষর বা সংখ্যা দিন।"; return; }
    if (!(c.value > 0) || (c.type === "percent" && c.value > 100)) { msg.textContent = c.type === "percent" ? "১ থেকে ১০০-এর মধ্যে % দিন।" : "ছাড়ের টাকা দিন।"; return; }
    $("cpSave").disabled = true; msg.textContent = "সেভ হচ্ছে…";
    send(c, !editing).then(function () { $("cpPanel").hidden = true; }, function (err) { msg.textContent = "সেভ হয়নি: " + err.message; })
      .then(function () { $("cpSave").disabled = false; });
  });
  $("cpRows").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-edit")) { open(list[Number(b.getAttribute("data-edit"))]); return; }
    var c = Object.assign({}, list[Number(b.getAttribute("data-toggle"))]); c.active = !c.active;
    b.disabled = true;
    send(c, false).catch(function (err) { b.disabled = false; b.textContent = "Failed"; b.title = err.message; });
  });
  document.addEventListener("DOMContentLoaded", function () { MaAdminGuard.require().then(function (s) { if (s) load(); }); });
})();
