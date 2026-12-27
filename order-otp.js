/* order-otp.js — asks the customer for the WhatsApp code of an order the Worker answered "NeedsOtp|" to.
 * Loaded only when that happens (paid OTP switched on in Order Settings and the order looks risky).
 *
 *   window.maOrderOtp(phone, eventId) -> Promise of one extra field for sending the same order again:
 *     { OtpToken: "..." }  the phone is verified
 *     { OtpSkip: "1" }     no code (no WhatsApp, not delivered): the order still goes through, marked "not verified"
 */
(function () {
  "use strict";
  if (window.maOrderOtp) return;
  var SKIP_AFTER_MS = 40000;
  var BTN = "display:block;width:100%;padding:12px;margin:0 0 8px;font:inherit;font-weight:600;cursor:pointer;border:1px solid #1a1a1a;border-radius:0;";

  function api(path, fields) {
    return fetch(path, { method: "POST", body: new URLSearchParams(fields), credentials: "same-origin", cache: "no-store" })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.message) || "এই মুহূর্তে কাজ করছে না, একটু পর চেষ্টা করুন।");
        return j;
      });
  }

  window.maOrderOtp = function (phone, eventId) {
    return new Promise(function (resolve) {
      var wrap = document.createElement("div");
      wrap.id = "maOtpModal";
      wrap.setAttribute("role", "dialog");
      wrap.setAttribute("aria-modal", "true");
      wrap.setAttribute("aria-label", "ফোন ভেরিফাই করুন");
      wrap.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;color:#1a1a1a";
      wrap.innerHTML =
        '<div style="background:#fff;max-width:360px;width:100%;padding:22px 20px;text-align:center;box-sizing:border-box">' +
        '<h3 style="margin:0 0 8px;font-size:18px">ফোন ভেরিফাই করুন</h3>' +
        '<p style="margin:0 0 10px;font-size:14px;color:#555">অর্ডারটি নিশ্চিত করতে WhatsApp-এ পাঠানো কোডটি লিখুন — <b data-otp-phone></b></p>' +
        '<p data-otp-status role="status" style="margin:0 0 8px;font-size:13px;color:#1a7a3c;min-height:18px"></p>' +
        '<input data-otp-code type="tel" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="৬ সংখ্যার কোড" placeholder="৬ সংখ্যার কোড" style="width:100%;box-sizing:border-box;padding:12px;font-size:20px;text-align:center;border:1px solid #999;border-radius:0;margin-bottom:8px">' +
        '<p data-otp-error role="alert" style="margin:0 0 10px;font-size:13px;color:#c0392b;min-height:18px"></p>' +
        '<button type="button" data-otp-verify style="' + BTN + 'background:#1a1a1a;color:#fff">ভেরিফাই করুন</button>' +
        '<button type="button" data-otp-resend style="' + BTN + 'background:#fff;color:#1a1a1a">আবার কোড পাঠান</button>' +
        '<button type="button" data-otp-skip hidden style="width:100%;padding:10px;font:inherit;font-size:14px;cursor:pointer;background:none;border:0;text-decoration:underline;color:#1a1a1a">কোড পাইনি, কোড ছাড়াই অর্ডার পাঠান</button>' +
        "</div>";
      var q = function (name) { return wrap.querySelector("[data-otp-" + name + "]"); };
      var status = q("status"), error = q("error"), code = q("code"), verify = q("verify"), resend = q("resend"), skip = q("skip");
      var overflow = document.body.style.overflow, cooldown = null, finished = false;
      q("phone").textContent = phone;
      document.body.appendChild(wrap);
      document.body.style.overflow = "hidden";
      code.focus();
      var skipTimer = setTimeout(function () { skip.hidden = false; }, SKIP_AFTER_MS);

      function finish(answer) {
        if (finished) return;
        finished = true;
        clearTimeout(skipTimer);
        clearInterval(cooldown);
        wrap.remove();
        document.body.style.overflow = overflow;
        resolve(answer);
      }
      function wait(seconds) {
        clearInterval(cooldown);
        resend.disabled = true;
        var tick = function () {
          resend.textContent = seconds > 0 ? "আবার কোড পাঠান (" + seconds + ")" : "আবার কোড পাঠান";
          if (seconds <= 0) { clearInterval(cooldown); resend.disabled = false; }
          seconds -= 1;
        };
        tick();
        cooldown = setInterval(tick, 1000);
      }
      function send() {
        resend.disabled = true;
        error.textContent = "";
        status.textContent = "কোড পাঠানো হচ্ছে…";
        api("/_ma/otp/send", { Phone: phone, EventID: eventId }).then(function () {
          status.textContent = "WhatsApp-এ কোড পাঠানো হয়েছে।";
          wait(60);
        }).catch(function (e) {
          status.textContent = "";
          error.textContent = e.message;
          resend.disabled = false;
          skip.hidden = false;
        });
      }
      verify.onclick = function () {
        // Bangla digits are accepted too.
        var value = code.value.replace(/[০-৯]/g, function (d) { return d.charCodeAt(0) - 0x09e6; }).trim();
        if (!/^\d{6}$/.test(value)) { error.textContent = "৬ সংখ্যার কোডটি লিখুন।"; return; }
        verify.disabled = true;
        error.textContent = "";
        api("/_ma/otp/verify", { Phone: phone, Code: value })
          .then(function (r) { finish({ OtpToken: r.token }); })
          .catch(function (e) { verify.disabled = false; error.textContent = e.message; });
      };
      code.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); verify.click(); } };
      resend.onclick = send;
      skip.onclick = function () { finish({ OtpSkip: "1" }); };
      send();
    });
  };
})();
