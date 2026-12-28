/* order-status-watch.js — after the customer sees "order successful", ask the Worker for a short while
 * whether the order really reached the sheet. The Worker answers "Success" after 1.5 s to keep checkout
 * fast while the Apps Script (8–25 s) is still checking price, size and stock; if the Apps Script then
 * rejects the order, this shows the customer a clear notice instead of a false "successful".
 *
 *   window.maWatchOrder(eventId)  — start watching one order (popup checkout)
 *   sessionStorage "ma_watch_order" = "<eventId>|<ms>" — picked up on the thank-you page (checkout page)
 */
(function () {
  "use strict";
  if (window.maWatchOrder) return;

  var WA_NUMBER = "8801551642683";
  var POLL_MS = 4000;
  var MAX_MS = 75000;
  var active = {};

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function showRejected(message) {
    if (document.getElementById("ma-osw")) return;
    var box = document.createElement("div");
    box.id = "ma-osw";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-live", "assertive");
    box.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(15,12,10,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:inherit";
    var wa = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent("আসসালামু আলাইকুম, ওয়েবসাইটে অর্ডার করতে গিয়ে সমস্যা হয়েছে। অর্ডারটি করতে চাই।");
    box.innerHTML =
      "<div style='background:#fff;max-width:380px;width:100%;border-radius:14px;padding:22px 20px;box-shadow:0 18px 50px rgba(0,0,0,.25);text-align:center;color:#1d1a17'>" +
      "<div style='font-size:34px;line-height:1'>⚠️</div>" +
      "<h3 style='margin:10px 0 6px;font-size:18px'>দুঃখিত, অর্ডারটি সেভ হয়নি</h3>" +
      "<p style='margin:0 0 6px;font-size:14px;color:#5b534c'>" + esc(message || "অর্ডারটি যাচাই করা যায়নি।") + "</p>" +
      "<p style='margin:0 0 14px;font-size:13px;color:#8a8077'>পেজ রিফ্রেশ করে আবার অর্ডার করুন, অথবা WhatsApp-এ জানান — আমরা অর্ডার নিয়ে নেব।</p>" +
      "<div style='display:flex;flex-direction:column;gap:8px'>" +
      "<button type='button' data-osw-reload style='border:0;border-radius:10px;padding:12px;font-size:15px;font-weight:700;background:#2b1d17;color:#fff;cursor:pointer'>পেজ রিফ্রেশ করে আবার অর্ডার করুন</button>" +
      "<a href='" + wa + "' target='_blank' rel='noopener' style='border-radius:10px;padding:11px;font-size:14px;font-weight:700;background:#e8f7ee;color:#11803d;text-decoration:none'>WhatsApp-এ অর্ডার করুন</a>" +
      "<button type='button' data-osw-close style='border:0;background:none;color:#8a8077;font-size:13px;padding:6px;cursor:pointer'>বন্ধ করুন</button>" +
      "</div></div>";
    box.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t.closest("[data-osw-reload]")) { location.reload(); return; }
      if (t.closest("[data-osw-close]") || t === box) box.remove();
    });
    document.body.appendChild(box);
    try { sessionStorage.removeItem("ma_last_order_id"); } catch (e) {}
  }

  // The order now has its real number: keep it for the tracking page and show it where a number is shown.
  function showSaved(eventId, orderId) {
    try {
      sessionStorage.setItem("ma_last_order_id", orderId);
      var t = JSON.parse(localStorage.getItem("ma_track_order") || "null");
      if (t && t.event === eventId) { t.id = orderId; localStorage.setItem("ma_track_order", JSON.stringify(t)); }
    } catch (e) {}
    try {
      var line = document.getElementById("orderIdLine"), pop = document.querySelector("[data-cop-oid]");
      if (line) { line.style.display = "block"; line.textContent = "Order ID: " + orderId; }
      if (pop) pop.textContent = orderId;
    } catch (e2) {}
  }

  function watch(eventId) {
    eventId = String(eventId || "");
    if (!/^order_[A-Za-z0-9_-]{6,80}$/.test(eventId) || active[eventId]) return;
    active[eventId] = true;
    var started = Date.now();
    function tick() {
      if (Date.now() - started > MAX_MS) return finish();
      fetch("/_ma/order-status?id=" + encodeURIComponent(eventId), { cache: "no-store", credentials: "same-origin" })
        .then(function (res) { return res.ok ? res.json() : { state: "pending" }; })
        .then(function (r) {
          var st = r && r.state;
          if (st === "rejected") { showRejected(r.message); return finish(); }
          if (st === "saved" && /^MA-/.test(String(r.orderId || ""))) showSaved(eventId, String(r.orderId));
          if (st === "saved" || st === "check" || st === "unknown") return finish();
          setTimeout(tick, POLL_MS);
        })
        .catch(function () { setTimeout(tick, POLL_MS); });
    }
    function finish() {
      try {
        var saved = sessionStorage.getItem("ma_watch_order") || "";
        if (saved.indexOf(eventId + "|") === 0) sessionStorage.removeItem("ma_watch_order");
      } catch (e) {}
    }
    setTimeout(tick, 2500);
  }

  window.maWatchOrder = watch;

  // Checkout page → thank-you page hand-over.
  try {
    var pending = sessionStorage.getItem("ma_watch_order") || "";
    var parts = pending.split("|");
    if (parts[0] && Date.now() - Number(parts[1] || 0) < 5 * 60 * 1000) {
      var start = function () { watch(parts[0]); };
      if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
    }
  } catch (e) {}
})();
