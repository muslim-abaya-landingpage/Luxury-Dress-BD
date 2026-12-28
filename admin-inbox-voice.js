/**
 * Muslim Abaya — inbox voice message: record, listen, then send. The recording becomes an MP3 in the browser because
 * Messenger and WhatsApp both play MP3. Nothing leaves the computer before "পাঠান".
 */
(function (root) {
  "use strict";
  var MAX_SECONDS = 120, RATE = 44100, KBPS = 64;
  function bn(n) { return String(n).replace(/\d/g, function (d) { return "০১২৩৪৫৬৭৮৯".charAt(+d); }); }
  function clock(s) { return bn(Math.floor(s / 60)) + ":" + bn(("0" + (s % 60)).slice(-2)); }
  function loadLame() {
    if (root.lamejs) return Promise.resolve();
    return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = "admin-lame.min.js"; s.onload = ok; s.onerror = function () { bad(new Error("ভয়েস তৈরির অংশটি লোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।")); }; document.head.appendChild(s); });
  }
  /** Any recording the browser can play → mono MP3 blob. */
  function toMp3(blob) {
    var Ctx = root.AudioContext || root.webkitAudioContext, ctx = new Ctx();
    return Promise.all([loadLame(), blob.arrayBuffer().then(function (b) { return ctx.decodeAudioData(b); })]).then(function (r) {
      ctx.close();
      var audio = r[1], off = new OfflineAudioContext(1, Math.max(1, Math.ceil(Math.min(audio.duration, MAX_SECONDS + 1) * RATE)), RATE), src = off.createBufferSource();
      src.buffer = audio; src.connect(off.destination); src.start();
      return off.startRendering();
    }).then(function (audio) {
      var f = audio.getChannelData(0), pcm = new Int16Array(f.length);
      for (var i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
      var enc = new root.lamejs.Mp3Encoder(1, RATE, KBPS), out = [];
      for (var p = 0; p < pcm.length; p += 1152) { var b = enc.encodeBuffer(pcm.subarray(p, p + 1152)); if (b.length) out.push(b); }
      var end = enc.flush(); if (end.length) out.push(end);
      return new Blob(out, { type: "audio/mpeg" });
    });
  }
  function base64(blob) {
    return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(",")[1]); }; r.onerror = bad; r.readAsDataURL(blob); });
  }
  function micError(e) {
    var n = e && e.name;
    if (n === "NotAllowedError") return "মাইক্রোফোনের অনুমতি নেই। ঠিকানার ঘরের বাঁ পাশের আইকনে চেপে Microphone → Allow করে আবার চেষ্টা করুন।";
    if (n === "NotFoundError") return "কোনো মাইক্রোফোন পাওয়া যায়নি।";
    if (n === "NotReadableError") return "মাইক্রোফোনটি অন্য কোনো অ্যাপ ব্যবহার করছে।";
    return "রেকর্ড করা যায়নি: " + ((e && e.message) || e);
  }

  /** opts: { who, send(base64) → Promise } */
  function open(opts) {
    var dlg = document.createElement("dialog"), stream = null, rec = null, timer = 0, secs = 0, mp3 = null, url = "", closed = false;
    dlg.className = "ibx-qdialog ibx-voice"; dlg.id = "ibxVoice";
    dlg.innerHTML = '<h3></h3><div class="ibx-voice-body" role="status"></div><div class="ibx-teach-note err"></div><div class="ibx-qactions"></div>';
    dlg.querySelector("h3").textContent = "🎤 ভয়েস মেসেজ · " + opts.who;
    var body = dlg.querySelector(".ibx-voice-body"), err = dlg.querySelector(".err"), acts = dlg.querySelector(".ibx-qactions");
    function buttons(list) {
      acts.textContent = "";
      list.forEach(function (b) { var el = document.createElement("button"); el.type = "button"; el.className = "adm-btn " + (b[2] ? "adm-btn-primary" : "adm-btn-secondary"); el.textContent = b[0]; el.addEventListener("click", b[1]); acts.appendChild(el); });
    }
    function release() { clearInterval(timer); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    function fail(text) { release(); body.textContent = ""; err.textContent = text; buttons([["বন্ধ করুন", close], ["আবার চেষ্টা", start, true]]); }
    function close() { dlg.close(); }
    function start() {
      err.textContent = ""; mp3 = null; secs = 0; if (url) { URL.revokeObjectURL(url); url = ""; }
      body.textContent = "মাইক্রোফোন চালু হচ্ছে…"; buttons([["বাতিল", close]]);
      if (!navigator.mediaDevices || !root.MediaRecorder) { fail("এই ব্রাউজারে ভয়েস রেকর্ড করা যায় না। Chrome ব্যবহার করুন।"); return; }
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
        if (closed) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s; var chunks = [];
        rec = new MediaRecorder(s);
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () { release(); if (!closed) finish(new Blob(chunks, { type: rec.mimeType })); };
        rec.start();
        var show = function () { body.innerHTML = '<span class="ibx-voice-dot"></span> রেকর্ড হচ্ছে <b>' + clock(secs) + "</b> <small>সর্বোচ্চ ২ মিনিট</small>"; };
        show(); timer = setInterval(function () { secs++; show(); if (secs >= MAX_SECONDS) stop(); }, 1000);
        buttons([["বাতিল", close], ["■ থামান", stop, true]]);
      }).catch(function (e) { if (!closed) fail(micError(e)); });
    }
    function stop() { clearInterval(timer); if (rec && rec.state !== "inactive") rec.stop(); }
    function finish(blob) {
      body.textContent = "তৈরি হচ্ছে…"; buttons([["বাতিল", close]]);
      toMp3(blob).then(function (b) {
        if (closed) return;
        mp3 = b; url = URL.createObjectURL(b);
        body.innerHTML = '<audio controls></audio><small>শুনে দেখুন, ঠিক থাকলে পাঠান।</small>'; body.querySelector("audio").src = url;
        buttons([["বাতিল", close], ["আবার রেকর্ড", start], ["পাঠান", send, true]]);
      }).catch(function (e) { if (!closed) fail("ভয়েস তৈরি করা যায়নি: " + (e.message || e)); });
    }
    function send() {
      if (!mp3) return;
      err.textContent = ""; acts.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
      base64(mp3).then(opts.send).then(close, function (e) { err.textContent = e.message || String(e); acts.querySelectorAll("button").forEach(function (b) { b.disabled = false; }); });
    }
    dlg.addEventListener("close", function () { closed = true; stop(); release(); if (url) URL.revokeObjectURL(url); dlg.remove(); });
    document.body.appendChild(dlg); dlg.showModal(); start();
  }
  root.MaInboxVoice = { open: open, toMp3: toMp3 };
})(window);
