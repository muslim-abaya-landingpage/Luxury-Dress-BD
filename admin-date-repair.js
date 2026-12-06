/* Setup page: preview, then repair, order dates that Google Sheets swapped (apps-script/OrderDateRepair.gs). */
(function (root) {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  if (!$("stDrPreview")) return;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function run(apply) {
    var pre = $("stDrPreview"), app = $("stDrApply"), out = $("stDrResult");
    pre.disabled = true; app.disabled = true;
    out.textContent = apply ? "ঠিক করা হচ্ছে…" : "খোঁজা হচ্ছে…";
    root.MaAdmin.call("AdminOrderDateRepair", { Apply: apply ? "yes" : "" }, { maxAgeMs: 0, timeoutMs: 60000 }).then(function (res) {
      var rows = res.rows || [];
      $("stDrTableWrap").hidden = !rows.length;
      $("stDrRows").innerHTML = rows.map(function (r) {
        return "<tr><td>" + esc(r.orderId) + "</td><td>" + esc(r.from) + "</td><td>" + esc(r.to) + "</td></tr>";
      }).join("");
      if (apply) out.textContent = res.count + "টি অর্ডারের তারিখ ঠিক করা হয়েছে।";
      else out.textContent = res.count ? res.count + "টি অর্ডারের তারিখ উল্টে আছে। তালিকা মিলিয়ে দেখে \"ঠিক করুন\" চাপুন।" + (res.count > rows.length ? " (প্রথম " + rows.length + "টি দেখানো হচ্ছে)" : "") : "কোনো উল্টে যাওয়া তারিখ পাওয়া যায়নি।";
      app.disabled = apply || !res.count;
    }).catch(function (err) {
      out.textContent = "হয়নি: " + String((err && err.message) || err);
    }).then(function () { pre.disabled = false; });
  }
  $("stDrPreview").addEventListener("click", function () { run(false); });
  $("stDrApply").addEventListener("click", function () { run(true); });
})(window);
