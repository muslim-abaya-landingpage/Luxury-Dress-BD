/* advance-notice.js — customer payment rule on the order forms. New customers pay the delivery charge in advance; the
 * order itself is saved first. Loaded by the popup, the landing order form, /checkout and /thank-you.
 *   maAdvance.hint(afterElement, answer)  — short note under the phone field (answer of /_ma/repeat)
 *   maAdvance.box(container, eventId)     — how to pay and the TrxID field, after the order is saved
 * The order server decides who pays; this file only shows it. */
(function () {
  "use strict";
  if (window.maAdvance) return;
  var PAY_NUMBER = "01551642683";
  function money(n) { return "৳" + (Number(n) || 0).toLocaleString("en-US"); }

  function hint(after, answer) {
    if (!after || !after.parentNode) return;
    var el = after.parentNode.querySelector("[data-ma-advance-hint]");
    if (!answer || !answer.advance) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("p");
      el.setAttribute("data-ma-advance-hint", "");
      el.setAttribute("role", "status");
      el.style.cssText = "margin:8px 0 0;padding:9px 11px;font-size:13px;line-height:1.55;color:#5c3d00;background:#fff7e6;border:1px solid #f1d9a6";
      after.parentNode.insertBefore(el, after.nextSibling);
    }
    el.textContent = "প্রথম অর্ডারে শুধু ডেলিভারি চার্জ (ঢাকায় " + money(answer.dhaka) + ", বাইরে " + money(answer.outside) +
      ") অগ্রিম দিতে হবে। আগে অর্ডার করুন, তারপর bKash/Nagad নম্বর দেখানো হবে। বাকি টাকা পণ্য হাতে পেয়ে।";
  }

  function draw(root, eventId, a) {
    var BTN = "width:100%;min-height:46px;margin-top:10px;padding:11px;border:0;background:#111;color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer";
    root.innerHTML = '<section data-ma-advance style="margin:14px 0;padding:16px;text-align:left;background:#fff7e6;border:1px solid #f1d9a6;color:#1d1a17">' +
      '<h4 style="margin:0 0 6px;font-size:17px">অর্ডার পাঠাতে ' + money(a.amount) + ' অগ্রিম দিন</h4>' +
      '<p style="margin:0 0 10px;font-size:14px;line-height:1.6">আপনার অর্ডার সেভ হয়েছে। প্রথম অর্ডারে শুধু ডেলিভারি চার্জ আগে দিতে হয়; এটা মোট দাম থেকে বাদ যাবে, বাকি টাকা পণ্য হাতে পেয়ে দেবেন।</p>' +
      '<p style="margin:0;font-size:14px">এই নম্বরে <b>Send Money</b> করুন (bKash / Nagad Personal):</p>' +
      '<div style="display:flex;align-items:center;gap:10px;margin:6px 0 12px"><b style="font-size:21px;letter-spacing:.03em">' + PAY_NUMBER + '</b>' +
      '<button type="button" data-a-copy style="min-height:40px;padding:6px 14px;border:1px solid #111;background:#fff;font:inherit;font-size:13px;cursor:pointer">কপি</button></div>' +
      '<form data-a-form novalidate><div role="radiogroup" aria-label="কোথা থেকে পাঠিয়েছেন" style="display:flex;gap:18px;margin-bottom:8px;font-size:14px">' +
      '<label style="padding:6px 0"><input type="radio" name="m" value="bKash" checked> bKash</label><label style="padding:6px 0"><input type="radio" name="m" value="Nagad"> Nagad</label></div>' +
      '<label style="display:block;font-size:14px">টাকা পাঠানোর পর TrxID লিখুন' +
      '<input data-a-trx type="text" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="যেমন 9ABC12XYZ" style="display:block;box-sizing:border-box;width:100%;min-height:46px;margin-top:5px;padding:10px;border:1px solid #b9b2a7;background:#fff;font:inherit;font-size:16px"></label>' +
      '<p data-a-msg role="alert" style="margin:6px 0 0;font-size:13px;color:#b42318"></p>' +
      '<button type="submit" style="' + BTN + '">টাকা পাঠিয়েছি</button></form></section>';
    var q = function (s) { return root.querySelector(s); }, form = q("[data-a-form]"), msg = q("[data-a-msg]"), btn = q("button[type=submit]");
    var thanks = function () {
      form.innerHTML = '<p role="status" style="margin:0;font-size:15px;color:#176345;font-weight:700">✓ ধন্যবাদ! TrxID পেয়েছি। টাকা মিলিয়ে আমরা অর্ডার পাঠিয়ে দেব।</p>';
    };
    if (a.claimed) { thanks(); return; }
    q("[data-a-copy]").addEventListener("click", function () {
      var b = this;
      try { navigator.clipboard.writeText(PAY_NUMBER).then(function () { b.textContent = "কপি হয়েছে"; }, function () {}); } catch (e) {}
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (btn.disabled) return;
      var trx = q("[data-a-trx]").value.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9]{6,20}$/.test(trx)) { msg.textContent = "সঠিক TrxID লিখুন (ইংরেজি অক্ষর ও সংখ্যা)।"; q("[data-a-trx]").focus(); return; }
      msg.textContent = "";
      btn.disabled = true;
      fetch("/_ma/advance/claim", { method: "POST", credentials: "same-origin", body: new URLSearchParams({ EventID: eventId, Trx: trx, Method: form.elements.m.value }) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (j && j.ok) thanks(); else throw new Error((j && j.message) || ""); })
        .catch(function (e) {
          btn.disabled = false;
          msg.textContent = /[\u0980-\u09FF]/.test(e.message) ? e.message : "পাঠানো যায়নি। ইন্টারনেট দেখে আবার চাপুন।";
        });
    });
  }

  function box(container, eventId) {
    if (!container || !eventId) return;
    fetch("/_ma/advance?event=" + encodeURIComponent(eventId), { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (a) { if (a && a.required && a.amount > 0 && container.isConnected) draw(container, eventId, a); })
      .catch(function () {});
  }
  window.maAdvance = { hint: hint, box: box };
})();
