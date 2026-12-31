/* advance-notice.js — customer payment rule on the order forms: new customers pay the delivery charge in advance by bKash
 * Send Money. The order itself is saved first. Loaded by the popup, the landing order form, /checkout, /thank-you, /order-track.
 *   maAdvance.hint(afterElement, answer)  — short note under the phone field (answer of /_ma/repeat)
 *   maAdvance.box(container, eventId)     — how to pay and the TrxID field, after the order is saved
 * This is a PERSONAL bKash account: nothing here can see a payment. A TrxID is only sent to the owner, who checks it.
 * The order server decides who pays and how much; this file only shows it. */
(function () {
  "use strict";
  if (window.maAdvance) return;
  var PAY_NUMBER = "01551642683", PINK = "#c2115a";
  // Opens the installed app on Android (or its Play Store page); it cannot carry the number or the amount.
  var APP_LINK = "intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.bKash.customerapp;end";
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
      ") bKash-এ অগ্রিম লাগতে পারে। কুরিয়ারে আপনার আগের ডেলিভারি রেকর্ড ভালো হলে লাগবে না। আগে অর্ডার করুন, তারপর জানিয়ে দেব।";
  }

  function copy(text, btn) {
    var ok = function () { btn.textContent = "✓ কপি হয়েছে"; setTimeout(function () { btn.textContent = "নম্বর কপি করুন"; }, 2500); };
    var old = function () { // Facebook's in-app browser and older phones
      var t = document.createElement("textarea");
      t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      btn.parentNode.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
      try { if (document.execCommand("copy")) ok(); } catch (e) {}
      t.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, old); else old();
  }

  function draw(root, eventId, a) {
    var amount = money(a.amount), android = /Android/i.test(navigator.userAgent);
    var BTN = "display:block;box-sizing:border-box;width:100%;min-height:48px;padding:11px;border:0;color:#fff;font:inherit;font-size:16px;font-weight:700;cursor:pointer;";
    root.innerHTML = '<section data-ma-advance aria-label="bKash পেমেন্ট" style="margin:14px 0;padding:16px;text-align:left;background:#fff;border:1px solid #e3ddd3;border-top:4px solid ' + PINK + ';color:#1d1a17">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><img src="/images/pay/bkash-mark.webp" alt="bKash" width="46" height="46" style="width:46px;height:46px;object-fit:contain">' +
      '<div style="text-align:right"><span style="display:block;font-size:13px;color:#5b534c">ঠিক এই টাকা পাঠান</span><b data-a-amount style="font-size:28px;line-height:1.15">' + amount + '</b></div></div>' +
      '<p style="margin:10px 0 12px;font-size:14px;line-height:1.6">আপনার অর্ডার সেভ হয়েছে। প্রথম অর্ডারে শুধু ডেলিভারি চার্জ আগে দিতে হয়; এটা মোট দাম থেকে বাদ যাবে, বাকি টাকা পণ্য হাতে পেয়ে দেবেন।</p>' +
      '<div style="padding:12px;background:#faf7f2"><span style="font-size:13px;color:#5b534c">bKash Personal নম্বর (Send Money)</span>' +
      '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:4px"><b data-a-number style="font-size:21px;letter-spacing:.03em">' + PAY_NUMBER + '</b>' +
      '<button type="button" data-a-copy aria-live="polite" style="min-height:44px;padding:6px 14px;border:1px solid #111;background:#fff;color:#111;font:inherit;font-size:14px;cursor:pointer">নম্বর কপি করুন</button></div></div>' +
      '<a role="button" href="' + (android ? APP_LINK : "#") + '" data-a-open style="' + BTN + 'margin-top:12px;padding-top:12px;text-align:center;text-decoration:none;background:' + PINK + '">bKash দিয়ে পে করুন</a>' +
      '<div data-a-steps hidden style="margin-top:10px;padding:12px;background:#fdf0f5;font-size:14px;line-height:1.7"><p data-a-note style="margin:0 0 4px;font-weight:700"></p>' +
      '<ol style="margin:0;padding-left:20px"><li>bKash অ্যাপ খুলুন, অথবা *247# ডায়াল করুন</li><li><b>Send Money</b> বেছে নিন (Payment নয়)</li><li>নম্বর: <b>' + PAY_NUMBER + '</b></li><li>পরিমাণ: <b>' + amount + '</b></li><li>PIN দিয়ে পাঠান, তারপর মেসেজের TrxID নিচে লিখুন</li></ol></div>' +
      '<form data-a-form novalidate style="margin-top:14px"><label style="display:block;font-size:14px;font-weight:700">Transaction ID (TrxID)' +
      '<input data-a-trx type="text" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="যেমন 9ABC12XYZ0" style="display:block;box-sizing:border-box;width:100%;min-height:48px;margin-top:5px;padding:10px;border:1px solid #b9b2a7;background:#fff;font:inherit;font-weight:400;font-size:16px;text-transform:uppercase"></label>' +
      '<p data-a-msg role="alert" style="margin:6px 0 0;font-size:13px;line-height:1.5;color:#b42318"></p>' +
      '<button type="submit" style="' + BTN + 'margin-top:10px;background:#111">TrxID জমা দিন</button>' +
      '<p style="margin:8px 0 0;font-size:12px;line-height:1.5;color:#5b534c">টাকা এসেছে কি না আমরা নিজেরা মিলিয়ে দেখি। মিললে অর্ডার কনফার্ম হবে। আপনার PIN বা OTP কাউকে দেবেন না।</p></form></section>';
    var q = function (s) { return root.querySelector(s); }, form = q("[data-a-form]"), msg = q("[data-a-msg]"), btn = q("button[type=submit]");
    var waiting = function () {
      form.innerHTML = '<p role="status" style="margin:0;padding:12px;font-size:15px;line-height:1.6;color:#5c3d00;background:#fff7e6"><b>পেমেন্ট যাচাই চলছে</b><br>TrxID পেয়েছি। টাকা মিলিয়ে দেখে আমরা অর্ডার কনফার্ম করব।</p>';
      q("[data-a-open]").hidden = true;
      q("[data-a-open]").style.display = "none";
    };
    q("[data-a-copy]").addEventListener("click", function () { copy(PAY_NUMBER, this); });
    if (a.claimed) { waiting(); return; }
    if (a.refused) msg.textContent = "আগের TrxID মেলেনি। bKash মেসেজ দেখে সঠিক TrxID লিখুন।";
    // bKash has no public link that fills in a personal Send Money, so the button can only open the app (Android).
    q("[data-a-open]").addEventListener("click", function (ev) {
      if (!android) ev.preventDefault();
      copy(PAY_NUMBER, q("[data-a-copy]"));
      q("[data-a-steps]").hidden = false;
      q("[data-a-note]").textContent = android ? "অ্যাপ না খুললে এভাবে করুন:" : "মোবাইলের bKash অ্যাপে এভাবে করুন:";
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (btn.disabled) return;
      var trx = q("[data-a-trx]").value.replace(/\s+/g, "").toUpperCase();
      if (!/^(?!01\d{9}$)[A-Z0-9]{8,12}$/.test(trx)) { msg.textContent = "সঠিক TrxID লিখুন। bKash-এর মেসেজে TrxID-এর পরে যে অক্ষর ও সংখ্যা আছে সেটাই।"; q("[data-a-trx]").focus(); return; }
      msg.textContent = "";
      btn.disabled = true;
      btn.textContent = "জমা হচ্ছে…";
      fetch("/_ma/advance/claim", { method: "POST", credentials: "same-origin", body: new URLSearchParams({ EventID: eventId, Trx: trx }) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (j && j.ok) waiting(); else throw new Error((j && j.message) || ""); })
        .catch(function (e) {
          btn.disabled = false;
          btn.textContent = "TrxID জমা দিন";
          msg.textContent = /[\u0980-\u09FF]/.test(e.message) ? e.message : "জমা হয়নি। ইন্টারনেট দেখে আবার চাপুন।";
        });
    });
  }

  function box(container, eventId) {
    if (!container || !eventId) return;
    var ask = function (more) {
      return fetch("/_ma/advance?event=" + encodeURIComponent(eventId) + more, { cache: "no-store", credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; });
    };
    ask("").then(function (a) {
      if (!a || !a.checking) return a;
      container.innerHTML = '<p data-ma-advance-wait role="status" style="margin:12px 0;padding:10px 12px;font-size:14px;line-height:1.6;color:#5c3d00;background:#fff7e6">আপনার অর্ডার সেভ হয়েছে। অগ্রিম লাগবে কি না দেখা হচ্ছে, কয়েক সেকেন্ড অপেক্ষা করুন…</p>';
      return ask("&wait=1");
    }).then(function (a) {
      var wait = container.querySelector("[data-ma-advance-wait]");
      if (a && a.required && a.amount > 0 && container.isConnected) draw(container, eventId, a);
      else if (wait) wait.textContent = "✓ এখন অগ্রিম কিছু দিতে হবে না। বাকি টাকা পণ্য হাতে পেয়ে দেবেন।";
    }).catch(function () { var wait = container.querySelector("[data-ma-advance-wait]"); if (wait) wait.remove(); });
  }
  window.maAdvance = { hint: hint, box: box };
})();
