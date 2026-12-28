/* Admin as an installable app + new-order notifications (while any admin page is open, even in the background).
   Turn on from Setup ও স্ট্যাটাস → "এই ডিভাইস" or the dashboard's desktop-alert button (same setting). */
(function () {
  "use strict";
  var OPT_KEY = "ma_admin_desktop_alerts", SEEN_KEY = "ma_order_seen", LEAD_KEY = "ma_order_poll_at", SOUND_KEY = "ma_admin_order_sound", ALERT_KEY = "ma_order_alert",
    SPOKEN_KEY = "ma_order_alert_done", READY_KEY = "ma_admin_sound_ready", VOICE_KEY = "ma_admin_order_voice";
  var POLL_MS = 60 * 1000;
  var deferredPrompt = null;
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function dhakaDay() { return new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10); }

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/admin-sw.js", { scope: "/admin" }).catch(function () {});
    });
  }

  function notify(title, body, url) {
    var opts = { body: body, tag: "ma-new-order", renotify: true, requireInteraction: true, silent: false, icon: "/images/admin/admin-icon-192.png", badge: "/images/admin/admin-icon-192.png", data: { url: url } };
    var fallback = function () { try { var n = new Notification(title, opts); n.onclick = function () { window.focus(); location.href = url; }; } catch (e) {} };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration("/admin").then(function (reg) { if (reg && reg.showNotification) reg.showNotification(title, opts); else fallback(); }).catch(fallback);
    } else fallback();
  }
  // Notifications are on once the browser allows them, unless someone turned them off here.
  function enabled() { return get(OPT_KEY) !== "0" && "Notification" in window && Notification.permission === "granted"; }
  function soundOn() { return get(SOUND_KEY) !== "0"; } // on unless turned off
  function voiceOn() { return get(VOICE_KEY) !== "0"; } // on unless turned off

  // Browsers only let a page play sound after the person has clicked or typed on it once, and forget that on a
  // refresh. So: sound starts by itself where the browser allows it (installed app, "Sound: Allow" for this
  // site); otherwise the first click, tap or key anywhere on the page turns it on, without a button to press.
  // An alert that arrives before that is kept and played at that moment (see "pending" below).
  var audioCtx = null;
  function unlockAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audioCtx) { audioCtx = new Ctx(); audioCtx.onstatechange = soundStateChanged; }
      if (audioCtx.state !== "running" && audioCtx.state !== "closed") { var p = audioCtx.resume(); if (p && p.catch) p.catch(function () {}); }
    } catch (e) {}
  }
  function audioReady() { return !!(audioCtx && audioCtx.state === "running"); }
  function soundStateChanged() {
    if (!audioReady()) return;
    set(READY_KEY, "1");
    paintSoundPill();
    playPending();
  }
  ["pointerdown", "pointerup", "click", "keydown", "touchend"].forEach(function (ev) {
    window.addEventListener(ev, function () { if (soundOn() && !audioReady()) unlockAudio(); }, { passive: true, capture: true });
  });

  // Shown only on a device where sound has never worked yet; after that it does not come back on refresh.
  function paintSoundPill() {
    var pill = document.getElementById("maSoundPill");
    var need = soundOn() && !audioReady() && get(READY_KEY) !== "1";
    if (!need) { if (pill) pill.remove(); return; }
    if (pill || !document.body) return;
    pill = document.createElement("button");
    pill.type = "button"; pill.id = "maSoundPill";
    pill.textContent = "🔔 অর্ডারের সাউন্ড ও ভয়েস চালু করুন (একবারই)";
    pill.style.cssText = "position:fixed;left:50%;bottom:calc(" + (document.getElementById("maMobileNav") && window.innerWidth <= 760 ? 76 : 16) + "px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:99998;background:#7a1f2b;color:#fff;border:0;padding:11px 18px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.25);font:600 14px/1.3 inherit;cursor:pointer";
    pill.addEventListener("click", function () {
      unlockAudio();
      set(READY_KEY, "1");
      pill.remove();
      setTimeout(chime, 120);
      if ("Notification" in window && Notification.permission === "default" && get(OPT_KEY) !== "0") {
        try { Notification.requestPermission(); } catch (e) {}
      }
    });
    document.body.appendChild(pill);
  }
  function autoSetup() {
    if (!soundOn()) return;
    unlockAudio();
    setTimeout(paintSoundPill, 1200);
    // An order that came in just before this page was opened or refreshed and was not heard yet.
    var last = readAlert(get(ALERT_KEY));
    if (last && fresh(last)) offerAlert(last);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoSetup); else setTimeout(autoSetup, 0);

  // If sound is still blocked when an order comes in, the tab title blinks so it is noticed.
  var titleTimer = null;
  function flashTitle(text) {
    if (titleTimer) return;
    var original = document.title, on = false, n = 0;
    titleTimer = setInterval(function () {
      document.title = (on = !on) ? text : original;
      if (++n > 40 || (document.hasFocus() && n > 6)) { clearInterval(titleTimer); titleTimer = null; document.title = original; }
    }, 1000);
  }
  function chime() {
    unlockAudio();
    if (!audioCtx || audioCtx.state !== "running") return false;
    var t = audioCtx.currentTime;
    [[880, 0], [1175, 0.16], [1568, 0.32]].forEach(function (n) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t + n[1]);
      g.gain.exponentialRampToValueAtTime(0.35, t + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.45);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + n[1]); o.stop(t + n[1] + 0.5);
    });
    return true;
  }
  function toast(text, url) {
    var el = document.getElementById("maOrderToast");
    if (!el) {
      el = document.createElement("a");
      el.id = "maOrderToast"; el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:99999;background:#7a1f2b;color:#fff;padding:14px 18px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.25);font:600 15px/1.4 inherit;text-decoration:none;max-width:320px";
      document.body.appendChild(el);
    }
    el.href = url; el.textContent = text + " — দেখতে চাপুন";
    el.hidden = false;
    clearTimeout(el._t); el._t = setTimeout(function () { el.hidden = true; }, 20000);
  }
  // ---- one alert, heard once ----
  // Every open admin tab gets the alert; the first tab that may play sound claims it, so two tabs never talk at once.
  var PENDING_MS = 15 * 60 * 1000, pending = null, playing = Promise.resolve();
  function readAlert(text) { try { var a = JSON.parse(text || "null"); return a && a.id && a.t ? a : null; } catch (e) { return null; } }
  function fresh(a) { return Date.now() - a.t < PENDING_MS && get(SPOKEN_KEY) !== a.id; }
  function claim(a) {
    // The lock is kept a moment after writing: another tab can see a localStorage change slightly late.
    var take = function () { if (get(SPOKEN_KEY) === a.id) return false; set(SPOKEN_KEY, a.id); return wait(300).then(function () { return true; }); };
    if (navigator.locks && navigator.locks.request) return navigator.locks.request("ma-order-alert", take).catch(take);
    return Promise.resolve(take());
  }
  function offerAlert(a) {
    if (!soundOn()) return;
    if (!audioReady()) { pending = a; return; }
    claim(a).then(function (mine) {
      if (!mine) return;
      playing = playing.then(function () { chime(); return wait(900); }).then(function () { return sayOrder(a.info); }).catch(function () {});
    });
  }
  function playPending() { var a = pending; pending = null; if (a && fresh(a)) offerAlert(a); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var voiceScript = null;
  function loadVoice() {
    if (window.MaOrderVoice) return Promise.resolve(window.MaOrderVoice);
    if (!voiceScript) voiceScript = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/admin-order-voice.js?v=1";
      s.onload = function () { resolve(window.MaOrderVoice); };
      s.onerror = function () { voiceScript = null; s.remove(); reject(new Error("VOICE_LOAD")); };
      document.head.appendChild(s);
    });
    return voiceScript;
  }
  function sayOrder(info) {
    if (!voiceOn() || !info) return Promise.resolve("off");
    return loadVoice().then(function (v) { return v.speak(info, audioCtx); });
  }
  function alertNewOrder(title, body, url, info) {
    if (enabled()) notify(title, body, url);
    // The same order gives the same id in every tab, so it is spoken once even if two tabs noticed it.
    var a = { id: (info && info.key) || Date.now() + "-" + Math.random().toString(36).slice(2, 8), t: Date.now(), title: title, url: url, info: info || { count: 1 } };
    if (document.body) toast(title, url);
    if (soundOn() && !audioReady()) flashTitle("🔔 " + title);
    set(ALERT_KEY, JSON.stringify(a)); // tells the other open admin tabs
    offerAlert(a);
  }
  window.addEventListener("storage", function (e) {
    if (e.key !== ALERT_KEY || !e.newValue) return;
    var a = readAlert(e.newValue);
    if (!a || Date.now() - a.t > 30000) return;
    if (document.body) toast(a.title, a.url);
    offerAlert(a);
  });

  // The newest real order (name and total) for the spoken alert. Without it the alert is general.
  function newestOrder() {
    if (!MaAdmin.call) return Promise.resolve(null);
    return MaAdmin.call("AdminOrderList", { Limit: 20 }, { timeoutMs: 12000, maxAgeMs: 0 }).then(function (res) {
      return (res && res.orders || []).filter(function (o) { return o && !o.isTestOrder; })[0] || null;
    }).catch(function () { return null; });
  }

  // One tab at a time checks for orders. Tabs opened together used to check in the same instant, both found the new
  // order and both spoke. A check that hangs gives the turn back after 40 seconds.
  function poll() {
    if (!(navigator.locks && navigator.locks.request)) { check(); return; }
    navigator.locks.request("ma-order-poll", { ifAvailable: true }, function (lock) {
      if (!lock) return null;
      return Promise.race([Promise.resolve(check()).then(function () { return wait(500); }), wait(40000)]);
    }).catch(function () {});
  }
  function check() {
    if ((!enabled() && !soundOn()) || !window.MaAdmin || !MaAdmin.getSession || !MaAdmin.getSession() || !MaAdmin.getAnalyticsV2) return;
    var now = Date.now(), last = Number(get(LEAD_KEY)) || 0;
    if (now - last < POLL_MS - 5000) return; // another admin tab checked moments ago
    set(LEAD_KEY, String(now));
    return MaAdmin.getAnalyticsV2({ range: "today" }).then(function (res) {
      var count = Number(res && res.summary && res.summary.totalOrders) || 0;
      var day = dhakaDay(), seen = String(get(SEEN_KEY) || "").split("|");
      // Known count: today's last check, or 0 when the last check was on an earlier day (orders after midnight).
      var known = seen[0] === day ? Number(seen[1] || 0) : 0, alerted = null;
      if (seen[0] && count > known) {
        var added = count - known;
        alerted = newestOrder().then(function (o) {
          var name = o ? String(o.name || "").trim() : "", total = o ? Number(o.total) || 0 : 0;
          var who = name ? (added === 1 ? name + (total ? " · ৳" + total : "") : "সর্বশেষ: " + name) + "। " : "";
          alertNewOrder(added === 1 ? "🛍 নতুন অর্ডার" + (name ? ": " + name : " এসেছে") : "🛍 " + added + "টি নতুন অর্ডার",
            who + "আজ মোট " + count + "টি অর্ডার। দেখতে চাপুন।", "/admin-orders", { count: added, name: name, total: added === 1 ? total : 0, key: o && o.orderId ? day + "|" + count + "|" + o.orderId : "" });
        });
      }
      set(SEEN_KEY, day + "|" + count);
      return alerted;
    }).catch(function () {});
  }
  setTimeout(poll, 8000);
  setInterval(poll, 30000); // cheap check; the leader key keeps real requests to one per 2 minutes

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    document.documentElement.classList.add("ma-can-install");
    var foot = document.querySelector(".adm-sidebar-foot");
    if (foot && !document.getElementById("maInstallBtn")) {
      var b = document.createElement("button");
      b.type = "button"; b.id = "maInstallBtn"; b.className = "adm-btn adm-btn-secondary ma-install-btn";
      b.textContent = "📲 অ্যাপ হিসেবে ইনস্টল";
      b.addEventListener("click", function () { window.MaAdminApp.install(); });
      foot.insertBefore(b, foot.firstChild);
    }
  });
  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    document.documentElement.classList.remove("ma-can-install");
    var b = document.getElementById("maInstallBtn"); if (b) b.remove();
  });

  window.MaAdminApp = {
    canInstall: function () { return !!deferredPrompt; },
    installed: function () { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; },
    install: function () {
      if (!deferredPrompt) return Promise.resolve(false);
      var p = deferredPrompt; deferredPrompt = null;
      p.prompt();
      return p.userChoice.then(function (c) { return c && c.outcome === "accepted"; });
    },
    alertsOn: enabled,
    enableAlerts: function () {
      if (!("Notification" in window)) return Promise.reject(new Error("এই ব্রাউজারে নোটিফিকেশন নেই।"));
      return Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") throw new Error("ব্রাউজারে নোটিফিকেশনের অনুমতি দেওয়া হয়নি। ঠিকানার পাশের 🔒 আইকন থেকে Allow করুন।");
        set(OPT_KEY, "1");
        set(SEEN_KEY, ""); set(LEAD_KEY, "0");
        poll();
        return true;
      });
    },
    disableAlerts: function () { set(OPT_KEY, "0"); },
    soundOn: soundOn,
    soundReady: audioReady,
    setSound: function (on) { set(SOUND_KEY, on ? "1" : "0"); if (on) { unlockAudio(); chime(); } else pending = null; paintSoundPill(); },
    voiceOn: voiceOn,
    setVoice: function (on) { set(VOICE_KEY, on ? "1" : "0"); },
    // Resolves with "device" (the device's own Bangla voice) or "clips" (our recordings).
    testVoice: function () { unlockAudio(); chime(); return wait(900).then(loadVoice).then(function (v) { return v.speak({ count: 1, name: "আয়েশা আক্তার", total: 1250 }, audioCtx); }); },
    test: function () { alertNewOrder("🛍 টেস্ট: নতুন অর্ডার", "নতুন অর্ডার এলে এভাবে জানানো হবে।", "/admin-orders", { count: 1, name: "আয়েশা আক্তার", total: 1250 }); }
  };
})();
