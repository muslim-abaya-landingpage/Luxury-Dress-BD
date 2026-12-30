/* Dashboard → recent orders: cancel an order, or bring a cancelled one back to Pending.
   Uses the same AdminOrderUpdate request as the order page, so stock is returned by the server.
   Orders that are already with a courier are left out: cancelling here would not stop the parcel. */
(function (root) {
  "use strict";
  var REASONS = ["গ্রাহক বাতিল করেছেন", "ফোন ধরেনি", "ভুল / ডাবল অর্ডার", "স্টক নেই", "টেস্ট অর্ডার"];

  function text(v) { return String(v == null ? "" : v).trim(); }
  function status(o) { return text(o && o.status).toLowerCase(); }
  function withCourier(o) {
    return !!(text(o.tracking) || text(o.consignmentId) || !/^(|not[\s_-]*sent)$/i.test(text(o.courierStatus)));
  }
  function canCancel(o) { return !!(o && text(o.orderId)) && !withCourier(o) && /^(|pending|no response|confirmed|processing)$/.test(status(o)); }
  function canRestore(o) { return !!(o && text(o.orderId)) && !withCourier(o) && /^cancell?ed$/.test(status(o)); }
  /** Which button a row gets: "cancel", "restore" or "". */
  function actionFor(o) { return canCancel(o) ? "cancel" : canRestore(o) ? "restore" : ""; }

  /**
   * Reads the order again first (the list on screen can be old), then saves the new status.
   * Resolves { result: "saved" | "already" | "changed", order }. Rejects when nothing is known to be saved.
   */
  function apply(admin, orderId, kind, reason, withReason) {
    var target = kind === "restore" ? "Pending" : "Cancelled";
    var reached = kind === "restore" ? canCancel : canRestore;
    function read() { return admin.call("AdminOrderGet", { OrderId: orderId }).then(function (r) { return r.order || {}; }); }
    return read().then(function (now) {
      if (actionFor(now) !== kind) return { result: reached(now) ? "already" : "changed", order: now };
      var fields = { OrderId: orderId, Status: target, OnlyIfNotSent: "1" }; // checked again by the server
      var note = text(now.adminNote).replace(/^'/, ""), next = withReason ? withReason(note, reason || "") : note;
      if (next !== note && (reason || kind === "restore")) fields.AdminNote = next;
      return admin.call("AdminOrderUpdate", fields).then(function (res) {
        return { result: "saved", order: res.order || Object.assign({}, now, { status: target }) };
      }, function (err) {
        if (err && err.code === "ORDER_WITH_COURIER") return read().then(function (after) { return { result: "changed", order: after }; }, function () { throw err; });
        if (err && err.code) throw err; // the server refused it: nothing was changed
        // No answer (slow or lost connection): the save may still have landed, so look before reporting.
        return read().then(function (after) {
          if (text(after.status) === target) return { result: "saved", order: after };
          throw err;
        }, function () { throw err; });
      });
    });
  }

  var api = { actionFor: actionFor, apply: apply, REASONS: REASONS };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }

  function esc(s) { return text(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  var box = null;
  function dialog() {
    if (box) return box;
    box = document.createElement("dialog");
    box.className = "adm-cancel-dialog";
    box.setAttribute("aria-labelledby", "admCancelTitle");
    box.addEventListener("cancel", function (e) { if (box.dataset.busy) e.preventDefault(); });
    document.body.appendChild(box);
    return box;
  }

  /** onDone(order) runs when the saved status of the order is known; statusLabel turns it into Bangla. */
  function open(order, kind, statusLabel, onDone) {
    var d = dialog(), restore = kind === "restore", reason = "";
    delete d.dataset.busy;
    d.innerHTML = '<h3 id="admCancelTitle">' + (restore ? "অর্ডারটি আবার চালু করবেন?" : "অর্ডারটি বাতিল করবেন?") + "</h3>" +
      '<p class="adm-cancel-order"><b>#' + esc(order.orderId) + "</b><span>" + esc(order.name || "—") + " · " + esc(order.phone || "—") + "</span></p>" +
      (restore ? "<p>অর্ডারটি আবার “অপেক্ষমাণ” হবে। এরপর গ্রাহকের সঙ্গে কথা বলে নিশ্চিত করুন।</p>"
        : '<p id="admCancelWhy">কারণ বেছে নিন (না দিলেও চলবে)</p><div class="adm-cancel-reasons" role="group" aria-labelledby="admCancelWhy">' +
          REASONS.map(function (r) { return '<button type="button" aria-pressed="false" data-reason="' + esc(r) + '">' + esc(r) + "</button>"; }).join("") + "</div>") +
      '<p class="adm-cancel-msg" role="alert" hidden></p>' +
      '<div class="adm-cancel-foot"><button type="button" data-close>ফিরে যান</button><button type="button" class="' + (restore ? "is-restore" : "is-danger") + '" data-go>' +
      (restore ? "হ্যাঁ, চালু করুন" : "হ্যাঁ, বাতিল করুন") + "</button></div>";
    var go = d.querySelector("[data-go]"), close = d.querySelector("[data-close]"), msg = d.querySelector(".adm-cancel-msg"), label = go.textContent;
    function say(t) { msg.textContent = t; msg.hidden = false; }
    d.querySelectorAll("[data-reason]").forEach(function (b) {
      b.addEventListener("click", function () {
        var r = b.getAttribute("data-reason");
        reason = reason === r ? "" : r;
        d.querySelectorAll("[data-reason]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-reason") === reason)); });
      });
    });
    close.addEventListener("click", function () { d.close(); });
    go.addEventListener("click", function () {
      if (d.dataset.busy) return;
      d.dataset.busy = "1"; msg.hidden = true;
      d.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
      go.textContent = "সেভ হচ্ছে…";
      function settle() { delete d.dataset.busy; d.querySelectorAll("button").forEach(function (b) { b.disabled = false; }); go.textContent = label; }
      apply(root.MaAdmin, order.orderId, kind, reason, root.MaOrderTools && root.MaOrderTools.withReason).then(function (r) {
        settle();
        if (r.result === "changed") {
          say("কিছু বদলানো হয়নি। এই অর্ডারের অবস্থা এর মধ্যে বদলে গেছে, এখন: " + statusLabel(r.order.status) + (withCourier(r.order) ? " (কুরিয়ারে পাঠানো)" : "") + "।");
          go.hidden = true;
        } else d.close();
        onDone(r.order, r.result);
      }, function (err) {
        settle();
        say(err && err.code ? (err.message || "সেভ হয়নি।")
          : "সার্ভার থেকে নিশ্চিত উত্তর আসেনি। ইন্টারনেট দেখে “আপডেট” চাপুন, তারপর অর্ডারের অবস্থা মিলিয়ে নিন।");
      });
    });
    d.showModal();
    close.focus();
  }
  api.open = open;
  root.MaOrderCancel = api;
})(typeof window !== "undefined" ? window : this);
