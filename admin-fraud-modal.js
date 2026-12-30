/* Fraud check window, shared by the order page and Create Order.
   Opens with this shop's own history (free). The other couriers are asked only when the button is pressed,
   because the couriers allow only a limited number of checks. Nothing here blocks or changes an order. */
(function (root) {
  "use strict";
  var C = root.MaCourierCheck, doc = root.document, box = null, cur = null, turn = 0;
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(v) { return v == null ? "—" : esc(v); }

  function dialog(title) {
    if (!box) {
      box = doc.createElement("dialog"); box.className = "ms-dialog"; box.setAttribute("aria-labelledby", "msFraudTitle");
      box.innerHTML = '<div class="ms-dialog-head"><h2 id="msFraudTitle"></h2><button type="button" class="ms-close" aria-label="বন্ধ করুন">×</button></div><div class="ms-dialog-body"></div>';
      doc.body.appendChild(box);
      box.addEventListener("click", function (e) {
        if (e.target === box || e.target.closest(".ms-close")) box.close();
        else if (e.target.closest("[data-couriers]")) askCouriers();
      });
      box.addEventListener("close", function () { turn++; });
    }
    box.querySelector("h2").textContent = title;
    if (!box.open) box.showModal();
    return box.querySelector(".ms-dialog-body");
  }
  function ring(rate, big) {
    var r = rate == null ? 0 : Math.max(0, Math.min(100, Number(rate)));
    return '<span class="ms-ring' + (big ? " is-big" : "") + (rate == null ? " is-none" : "") + '" style="--rate:' + r + '"><b>' + (rate == null ? "—" : esc(rate) + "%") + "</b></span>";
  }
  function recent(list) {
    if (!list || !list.length) return "";
    return '<h3>Order history</h3><div class="ms-scroll"><table class="ms-table"><thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Status</th></tr></thead><tbody>' + list.map(function (o) {
      return '<tr><td>' + (o.orderId ? '<a href="admin-order.html?id=' + encodeURIComponent(o.orderId) + '">' + esc(o.orderId) + "</a>" : "—") + "</td><td>" + esc(o.time || "") + "</td><td>৳" + (Number(o.total) || 0).toLocaleString("en-US") + "</td><td>" + esc(o.status || "Pending") + "</td></tr>";
    }).join("") + "</tbody></table></div>";
  }
  function paint() {
    var body = dialog("Fraud Check · " + cur.phone), sum = C.summarize(cur.own, cur.sp);
    if (cur.loading) { body.innerHTML = '<p class="ms-state">আগের অর্ডার দেখা হচ্ছে…</p>'; return; }
    var html = "";
    if (cur.error) html += '<p class="ms-error">' + esc(cur.error) + "</p>";
    if (sum) {
      var t = C.RISK_TEXT[sum.risk] || C.RISK_TEXT.unknown, blocked = cur.own && cur.own.blocked;
      var rows = [C.ownRow(cur.own)].filter(Boolean).concat(C.courierRows(cur.sp));
      html += '<div class="ms-verdict is-' + (blocked ? "bad" : t.tone) + '"><div><b>' + esc(blocked ? "ব্লকলিস্টে আছে" : t.label) + "</b><span>" + esc(blocked ? (cur.own.blockReason || "এই নম্বর ব্লক করা আছে।") : t.note) + '</span></div><div class="ms-verdict-rate"><small>সফলতার হার</small><strong>' + (sum.successRate == null ? "—" : esc(sum.successRate) + "%") + "</strong></div></div>" +
        '<div class="ms-fraud"><section><h3>Summary</h3>' + ring(sum.successRate, true) +
        '<div class="ms-tiles"><div><small>Total parcels</small><b>' + n(sum.total) + '</b></div><div class="is-ok"><small>Success</small><b>' + n(sum.success) + '</b></div><div class="is-bad"><small>Cancelled</small><b>' + n(sum.cancelled) + "</b></div><div><small>Success rate</small><b>" + (sum.successRate == null ? "—" : esc(sum.successRate) + "%") + "</b></div></div></section>" +
        '<section class="ms-scroll"><table class="ms-table is-num"><thead><tr><th>Courier</th><th>Total</th><th>Success</th><th>Cancel</th><th>Rate</th></tr></thead><tbody>' + rows.map(function (r) {
          return "<tr><td>" + esc(r.courier) + "</td><td>" + n(r.total) + '</td><td class="is-ok">' + n(r.success) + '</td><td class="is-bad">' + n(r.cancelled) + "</td><td>" + ring(r.successRate) + "</td></tr>";
        }).join("") + "</tbody></table></section></div>";
    }
    html += '<div class="ms-ask"><button type="button" class="ms-btn" data-couriers' + (cur.asking ? " disabled" : "") + ">" + (cur.asking ? "চেক হচ্ছে…" : cur.sp ? "আবার চেক করুন" : "সব কুরিয়ারে চেক করুন") + "</button><span>" +
      (cur.spError ? '<span class="ms-error">' + esc(cur.spError) + "</span>" : cur.sp ? "উপরের হিসাব: " + esc(cur.sp.provider || "কুরিয়ার") + "।" + (cur.sp.lowestRate ? " সফলতার হার: সবচেয়ে কমটি।" : "") + (cur.sp.problems && cur.sp.problems.length ? " পাওয়া যায়নি: " + esc(cur.sp.problems.join(" · ")) : "") : "উপরের হিসাব শুধু আপনার নিজের অর্ডার থেকে। বাটন চাপলে আপনার Steadfast ও Pathao অ্যাকাউন্ট থেকে তথ্যও আসবে; Steadfast-এ চেকের সংখ্যা সীমিত।") + "</span></div>";
    body.innerHTML = html + recent(cur.own && cur.own.recent);
  }
  function askCouriers() {
    if (!cur || cur.asking) return;
    var mine = turn, who = cur;
    who.asking = true; who.spError = ""; paint();
    root.MaAdmin.call("AdminSmartPosPhoneCheck", { Phone: who.phone }, { maxAgeMs: 0, timeoutMs: 30000 }).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.message) || "চেক করা যায়নি");
      who.sp = r;
    }).catch(function (e) {
      var m = String((e && e.message) || "");
      who.spError = "চেক করা যায়নি: " + m;
    }).then(function () { who.asking = false; if (mine === turn && who === cur) paint(); });
  }
  function start(phone, orderId, done) {
    phone = C.cleanPhone(phone); if (!phone) return;
    var mine = ++turn;
    cur = { phone: phone, own: null, sp: null, loading: true };
    done(true);
    root.MaAdmin.call("AdminFraudCheck", orderId ? { Phone: phone, OrderId: orderId } : { Phone: phone }).then(function (r) { cur.own = r; }, function (e) { if (mine === turn) cur.error = "আগের অর্ডার আনা যায়নি: " + e.message; })
      .then(function () { if (mine !== turn) return; cur.loading = false; done(false); });
  }
  root.MaFraudModal = {
    open: function (phone, orderId) { start(phone, orderId, paint); },
    history: function (phone) {
      start(phone, "", function (loading) {
        dialog("Order History · " + cur.phone).innerHTML = loading ? '<p class="ms-state">লোড হচ্ছে…</p>' : cur.error ? '<p class="ms-error">' + esc(cur.error) + "</p>" : recent(cur.own && cur.own.recent) || '<p class="ms-state">এই নম্বরে আগের কোনো অর্ডার নেই।</p>';
      });
    }
  };
})(window);
