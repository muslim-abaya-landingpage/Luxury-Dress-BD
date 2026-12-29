/** Sign in with Facebook by a full-page trip to Facebook and back: no popup (browsers block those) and no Facebook SDK.
 *  The small script at the top of signin.html / signup.html takes the answer out of the address into
 *  window.__maFbReturn before any tracking script can see it. */
(function (g) {
  "use strict";
  var doc = g.document;
  var button = doc.getElementById("maFacebookButton");
  var form = doc.getElementById("signinForm") || doc.getElementById("signupForm");
  var answer = g.__maFbReturn || "";
  g.__maFbReturn = "";
  if (!button || !form) return;

  var KEY = "maFacebookTrip";
  var appId = String(g.MA_FACEBOOK_APP_ID || "").trim();
  var social = g.MaSocialUI;
  var auth = g.MaAuth;

  if (!appId || g.MA_FACEBOOK_LOGIN_ENABLED !== true || !auth || typeof auth.loginWithFacebook !== "function") {
    button.hidden = true;
    if (social) social.setProviderState("facebook", "disabled");
    return;
  }

  function say(text, kind) { if (social) social.message(text, kind); }
  function takeTrip() {
    try {
      var trip = JSON.parse(g.sessionStorage.getItem(KEY) || "null");
      g.sessionStorage.removeItem(KEY);
      return trip || {};
    } catch (e) { return {}; }
  }
  function fail(text) {
    button.disabled = false;
    say(text, "error");
  }

  var askEmailAgain = false;
  button.hidden = false;
  button.disabled = false;
  if (social) social.setProviderState("facebook", "ready");

  button.addEventListener("click", function () {
    if (button.disabled) return;
    var state = Array.prototype.map.call(g.crypto.getRandomValues(new Uint8Array(16)), function (b) {
      return ("0" + b.toString(16)).slice(-2);
    }).join("");
    var next = auth.safeNext(new URLSearchParams(g.location.search).get("next") || returnedNext, "/");
    try {
      g.sessionStorage.setItem(KEY, JSON.stringify({ state: state, next: next }));
    } catch (e) {
      fail("Your browser is blocking storage, so Facebook sign-in cannot start. Please use email sign-in.");
      return;
    }
    button.disabled = true;
    say("Opening Facebook…", "pending");
    // Facebook accepts only the exact registered addresses: /signin and /signup.
    var back = g.location.origin + (/^\/signup/.test(g.location.pathname) ? "/signup" : "/signin");
    g.location.assign("https://www.facebook.com/v25.0/dialog/oauth?client_id=" + encodeURIComponent(appId) +
      "&redirect_uri=" + encodeURIComponent(back) + "&state=" + state +
      "&response_type=token&scope=" + encodeURIComponent("email,public_profile") + (askEmailAgain ? "&auth_type=rerequest" : ""));
  });

  // Browser "back" from Facebook can restore this page with the button still switched off.
  g.addEventListener("pageshow", function (event) {
    if (!event.persisted) return;
    button.disabled = false;
    say("", "");
  });

  var returnedNext = "";
  if (!answer) return;
  var data = new URLSearchParams(String(answer).replace(/^[?#]/, ""));
  var trip = takeTrip();
  returnedNext = trip.next || "";
  if (!trip.state || data.get("state") !== trip.state) {
    fail("Facebook sign-in did not finish. Please try again.");
    return;
  }
  var token = data.get("access_token");
  if (!token) {
    fail(data.get("error") === "access_denied"
      ? "Facebook sign-in was cancelled. You can try again or use email."
      : "Facebook sign-in did not finish. Please try again.");
    return;
  }
  button.disabled = true;
  say("Signing in with Facebook…", "pending");
  auth.loginWithFacebook(token)
    .then(function () {
      say("Signed in — redirecting…", "pending");
      g.location.replace(auth.safeNext(trip.next, "/"));
    })
    .catch(function (err) {
      askEmailAgain = !!err && err.code === "FACEBOOK_EMAIL_REQUIRED";
      fail(auth.errorText ? auth.errorText(err, "Facebook sign-in did not finish. Please try again.") : "Facebook sign-in failed. Please try again.");
    });
})(window);
