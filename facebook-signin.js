/** Facebook Login SDK integration; no third-party script loads before an App ID is configured. */
(function (g) {
  "use strict";
  var doc = g.document;
  var button = doc.getElementById("maFacebookButton");
  var form = doc.getElementById("signinForm") || doc.getElementById("signupForm");
  if (!button || !form) return;

  var appId = String(g.MA_FACEBOOK_APP_ID || "").trim();
  var social = g.MaSocialUI;
  var params = new URLSearchParams(g.location.search);
  var next = g.MaAuth && g.MaAuth.safeNext ? g.MaAuth.safeNext(params.get("next"), "/") : "/";
  var busy = false;
  var askEmailAgain = false;
  var PENDING_KEY = "maFacebookPending";
  // Inside the Facebook / Instagram apps there are no popups: the whole page goes to Facebook and comes back.
  var inApp = /FBAN|FBAV|FB_IAB|Instagram/i.test(g.navigator.userAgent || "");

  function setPending(value) {
    try {
      if (value) g.sessionStorage.setItem(PENDING_KEY, value);
      else g.sessionStorage.removeItem(PENDING_KEY);
    } catch (e) { /* storage blocked: popup sign-in still works */ }
  }
  function takePending() {
    var value = "";
    try { value = g.sessionStorage.getItem(PENDING_KEY) || ""; } catch (e) { value = ""; }
    setPending("");
    return value;
  }
  function fail(text) {
    busy = false;
    button.disabled = false;
    if (social) social.message(text, "error");
  }
  function finish(response, target) {
    var accessToken = response && response.authResponse && response.authResponse.accessToken;
    if (!accessToken) {
      fail("Facebook sign-in was cancelled. You can try again or use email.");
      return;
    }
    g.MaAuth.loginWithFacebook(accessToken)
      .then(function () {
        if (social) social.message("Signed in — redirecting…", "pending");
        g.location.replace(target);
      })
      .catch(function (err) {
        askEmailAgain = !!err && err.code === "FACEBOOK_EMAIL_REQUIRED";
        fail(g.MaAuth.errorText ? g.MaAuth.errorText(err, "Facebook sign-in did not finish. Please try again.") : "Facebook sign-in failed. Please try again.");
      });
  }

  if (!appId || g.MA_FACEBOOK_LOGIN_ENABLED !== true || !g.MaAuth || typeof g.MaAuth.loginWithFacebook !== "function") {
    button.hidden = true;
    if (social) social.setProviderState("facebook", "disabled");
    return;
  }

  button.hidden = false;
  if (social) social.setProviderState("facebook", "loading");
  button.disabled = true;
  g.fbAsyncInit = function () {
    if (!g.FB || typeof g.FB.init !== "function") {
      if (social) social.message("Facebook sign-in could not start. Email sign-in is still available.", "error");
      if (social) social.setProviderState("facebook", "disabled");
      return;
    }
    g.FB.init({ appId: appId, cookie: true, xfbml: false, version: "v25.0" });
    button.disabled = false;
    if (social) social.setProviderState("facebook", "ready");
    var returning = takePending();
    if (returning) {
      busy = true;
      button.disabled = true;
      if (social) social.message("Connecting to Facebook…", "pending");
      g.FB.getLoginStatus(function (response) {
        finish(response, g.MaAuth.safeNext ? g.MaAuth.safeNext(returning, "/") : "/");
      });
    }
  };

  button.addEventListener("click", function () {
    if (busy || !g.FB || button.disabled) return;
    busy = true;
    button.disabled = true;
    if (social) social.message("Connecting to Facebook…", "pending");
    var options = { scope: "email,public_profile", return_scopes: true };
    if (askEmailAgain) options.auth_type = "rerequest";
    if (inApp) {
      setPending(next);
      // Facebook accepts only the exact registered address, so drop ?next=… (kept in sessionStorage above).
      if (g.location.search) g.history.replaceState(null, "", g.location.pathname);
    }
    g.FB.login(function (response) {
      setPending("");
      finish(response, next);
    }, options);
  });

  var script = doc.createElement("script");
  script.id = "facebook-jssdk";
  script.src = "https://connect.facebook.net/en_US/sdk.js";
  script.async = true;
  script.defer = true;
  script.onerror = function () {
    button.disabled = true;
    if (social) social.message("Facebook sign-in could not load. Email sign-in is still available.", "error");
    if (social) social.setProviderState("facebook", "disabled");
  };
  doc.head.appendChild(script);
})(window);
