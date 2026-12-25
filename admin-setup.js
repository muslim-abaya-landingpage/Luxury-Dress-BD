/* Admin → Setup ও স্ট্যাটাস: shows which connections / automatic jobs are ready and turns jobs on in one click. */
(function () {
  "use strict";
  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var busy = false;

  function row(state, title, detail, actionHtml) {
    var icon = state === "ok" ? "✓" : state === "warn" ? "!" : state === "off" ? "–" : "×";
    return '<li class="st-row st-' + state + '"><span class="st-dot" aria-hidden="true">' + icon + '</span>' +
      '<div class="st-text"><b>' + esc(title) + '</b>' + (detail ? '<small>' + esc(detail) + '</small>' : "") + '</div>' +
      (actionHtml || "") + '</li>';
  }

  function render(res) {
    var jobs = res.jobs || [], conns = res.connections || [];
    var required = conns.filter(function (c) { return !c.optional; });
    var okCount = jobs.filter(function (j) { return j.on; }).length + required.filter(function (c) { return c.ok; }).length;
    var total = jobs.length + required.length;
    byId("stScore").textContent = okCount + "/" + total;
    byId("stScore").className = "st-score" + (okCount === total ? " is-ok" : "");
    byId("stHeadline").textContent = okCount === total ? "সব ঠিক আছে" : (total - okCount) + "টি জিনিস দেখা দরকার";
    byId("stSub").textContent = "শেষ যাচাই: " + (res.checkedAt || "—") + " (বাংলাদেশ সময়)" +
      (res.lastOrderSyncAt ? " · শেষ অর্ডার সিঙ্ক: " + res.lastOrderSyncAt : "") +
      (res.siteDown ? " · ⚠ সাইট মনিটর শেষবার সাইট বন্ধ পেয়েছে" : "");

    byId("stJobs").innerHTML = jobs.map(function (j) {
      var detail = j.on ? (j.duplicates ? "চালু · একই কাজ " + (j.duplicates + 1) + " বার সেট করা — “আবার সেট করুন” চাপলে একটিতে নামবে" : "চালু") : "বন্ধ";
      // Jobs with offAction (daily summary, uptime monitor) have no self-heal — a real on/off toggle is safe.
      // Jobs without it (order sync, backup, steadfast sync) self-heal every ~15 min, so an "off" would silently
      // flip back on — those only get a one-click "fix/reset" action, never a trustworthy off switch.
      var btnLabel, btnAction, btnClass;
      if (j.on && j.duplicates) { btnLabel = "আবার সেট করুন"; btnAction = j.action; btnClass = "adm-btn-secondary"; }
      else if (j.on && j.offAction) { btnLabel = "বন্ধ করুন"; btnAction = j.offAction; btnClass = "adm-btn-secondary"; }
      else if (j.on && j.action) { btnLabel = "আবার সেট"; btnAction = j.action; btnClass = "adm-btn-secondary"; }
      else if (!j.on && j.action) { btnLabel = "চালু করুন"; btnAction = j.action; btnClass = "adm-btn-primary"; }
      else { btnLabel = ""; btnAction = ""; btnClass = ""; }
      var btn = btnAction ? '<button type="button" class="adm-btn ' + btnClass + '" data-action="' + esc(btnAction) + '">' + btnLabel + "</button>" : "";
      return row(j.on ? (j.duplicates ? "warn" : "ok") : "bad", j.label, detail, btn);
    }).join("") || '<li class="st-empty">তথ্য নেই</li>';
    if (res.triggerError) byId("stJobs").insertAdjacentHTML("afterbegin", row("warn", "অটোমেটিক কাজের তালিকা পড়া যায়নি", res.triggerError));

    byId("stConnections").innerHTML = conns.map(function (c) {
      var state = c.ok ? "ok" : c.partial ? "warn" : c.optional ? "off" : "bad";
      var detail = c.ok ? (c.detail || "সেট করা আছে") : (c.optional ? "ঐচ্ছিক · " : "") + (c.help || "সেট করা নেই");
      return row(state, c.label, detail, "");
    }).join("");
    renderMessengerTokenStatus(res.messengerPages || []);
    loadSmartPosQuota();
    loadCloudflareTokens();
  }

  // Secrets stored in Cloudflare (checked by /api/token-status): shown at the top of “সংযোগ”.
  function loadCloudflareTokens() {
    var session = window.MaAdmin && MaAdmin.getSession && MaAdmin.getSession();
    if (!session || !session.token) return;
    fetch("/api/token-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ Token: session.token }) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok || !res.items) return;
        var html = res.items.filter(function (i) { return i.id === "cf-github"; }).map(function (i) {
          return row(i.state, "প্রোডাক্ট দ্রুত-সেভ — Cloudflare GITHUB_TOKEN", i.message, "");
        }).join("");
        var list = byId("stConnections");
        var old = list.querySelector("[data-cf-token]");
        if (old) old.remove();
        list.insertAdjacentHTML("afterbegin", html.replace('<li class="', '<li data-cf-token="1" class="'));
      })
      .catch(function () {});
  }

  function renderMessengerTokenStatus(pages) {
    var node = byId("stMessengerTokenStatus");
    if (!node) return;
    node.textContent = "";
    if (!pages.length) {
      var empty = document.createElement("li");
      empty.className = "st-empty";
      empty.textContent = "Messenger Page-এর তথ্য পাওয়া যায়নি।";
      node.appendChild(empty);
      return;
    }
    pages.forEach(function (p) {
      var name = String(p.name || "Facebook Page");
      var pageId = String(p.id == null ? "" : p.id);
      var initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(function (part) { return part.charAt(0); }).join("").toUpperCase();
      var card = document.createElement("li");
      card.className = "st-msgr-card";
      var avatar = document.createElement("span");
      avatar.className = "st-msgr-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = initials;
      var copy = document.createElement("span");
      copy.className = "st-msgr-card-copy";
      var title = document.createElement("strong");
      title.textContent = name;
      var id = document.createElement("code");
      id.className = "st-msgr-page-id";
      id.textContent = "Page ID: " + pageId;
      copy.appendChild(title);
      copy.appendChild(id);
      var state = document.createElement("span");
      var h = p.health || null;
      var level = !p.configured ? "bad" : h ? h.state : "ok";
      state.className = "st-msgr-state" + (level === "ok" ? " is-ok" : level === "warn" || level === "unknown" ? " is-warn" : "");
      state.textContent = !p.configured ? "Token নেই"
        : !h ? "✓ সংরক্ষিত"
        : h.state === "ok" ? (h.expires === "never" ? "✓ চালু · মেয়াদহীন" : "✓ চালু · মেয়াদ " + h.expires)
        : h.state === "warn" ? "⚠ মেয়াদ শেষ " + h.expires
        : h.state === "bad" ? "✕ বাতিল — নতুন Token দিন" : "? যাচাই করা যায়নি";
      if (h && h.message) state.title = h.message;
      var src = document.createElement("small");
      src.className = "st-msgr-source";
      src.textContent = p.source === "system" ? "System User (কারো লগইনের ওপর নির্ভর করে না)" : p.configured ? "ব্যক্তিগত প্রোফাইলের Token" : "";
      if (src.textContent) copy.appendChild(src);
      card.appendChild(avatar);
      card.appendChild(copy);
      card.appendChild(state);
      node.appendChild(card);
    });
  }

  function saveMessengerToken(event) {
    event.preventDefault();
    var tokenInput = byId("stMessengerAccessToken");
    var token = tokenInput.value.trim();
    var button = byId("stMessengerTokenSave");
    var out = byId("stMessengerTokenResult");
    if (!token) return;
    button.disabled = true;
    button.textContent = "যাচাই হচ্ছে…";
    out.className = "st-result";
    out.textContent = "";
    MaAdmin.saveMessengerPageToken(byId("stMessengerPage").value, token).then(function (res) {
      tokenInput.value = "";
      out.className = "st-result is-ok";
      out.textContent = "✓ " + (res.message || "Token যাচাই করে নিরাপদে সংরক্ষণ করা হয়েছে।");
      load();
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () {
      button.disabled = false;
      button.textContent = "Token যাচাই করে Save করুন";
    });
  }

  function saveWhatsAppConfig(event) {
    event.preventDefault();
    var button = byId("stWhatsAppSave"), out = byId("stWhatsAppResult");
    var config = {
      businessAccountId: byId("stWhatsAppBusinessId").value.trim(),
      phoneNumberId: byId("stWhatsAppPhoneId").value.trim(),
      accessToken: byId("stWhatsAppAccessToken").value.trim(),
      appSecret: byId("stWhatsAppAppSecret").value.trim(),
      verifyToken: byId("stWhatsAppVerifyToken").value.trim(),
      testRecipient: byId("stWhatsAppTestRecipient").value.trim(),
      templateName: byId("stWhatsAppTemplate").value.trim(),
      templateLanguage: byId("stWhatsAppTemplateLanguage").value.trim()
    };
    button.disabled = true;
    button.textContent = "Meta-তে যাচাই হচ্ছে…";
    out.className = "st-result";
    out.textContent = "";
    MaAdmin.saveWhatsAppConfig(config).then(function (res) {
      byId("stWhatsAppAccessToken").value = "";
      byId("stWhatsAppAppSecret").value = "";
      byId("stWhatsAppVerifyToken").value = "";
      out.className = res.webhookSubscribed ? "st-result is-ok" : "st-result is-warn";
      out.textContent = "✓ " + (res.message || "WhatsApp credentials নিরাপদে সংরক্ষণ করা হয়েছে।") + (res.warning ? " ⚠ " + res.warning : "");
      load();
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () {
      button.disabled = false;
      button.textContent = "যাচাই করে নিরাপদে Save করুন";
    });
  }

  function saveGithubKey(event) {
    event.preventDefault();
    var input = byId("stGhKey"), button = byId("stGhKeySave"), out = byId("stGhKeyResult");
    var key = input.value.trim();
    if (!key) return;
    button.disabled = true; button.textContent = "যাচাই হচ্ছে…";
    out.className = "st-result"; out.textContent = "";
    MaAdmin.saveGithubAppKey(key).then(function (res) {
      input.value = "";
      out.className = "st-result is-ok";
      out.textContent = "✓ " + (res.message || "GitHub App সংযুক্ত হয়েছে।");
      load();
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () { button.disabled = false; button.textContent = "Key যাচাই করে Save করুন"; });
  }

  var smartPosQuotaBusy = false;
  function renderSmartPosQuota(res) {
    var daily = res.dailyUsage || {}, count = Number(daily.count) || 0;
    var limit = Number(daily.freePlanLimit) || 20;
    byId("stSmartPosDailyCount").textContent = count + " / " + limit + " attempt" + (count === 1 ? "" : "s");
    byId("stSmartPosDailyDetail").textContent = "এই integration-এর request only · আনুমানিক বাকি " + Math.max(0, limit - count) + " · reset " + (daily.resetsAt || "Dhaka 00:00");
    var quota = res.quota || {};
    if (!res.configured) {
      byId("stSmartPosAccountQuota").textContent = "API key নেই";
      byId("stSmartPosAccountQuotaDetail").textContent = "আগে SmartPOS Merchant API key যাচাই করে Save করুন।";
    } else if (res.providerOk && quota.remaining != null) {
      byId("stSmartPosAccountQuota").textContent = quota.remaining + " remaining";
      byId("stSmartPosAccountQuotaDetail").textContent = (quota.used != null ? "ব্যবহৃত " + quota.used : "ব্যবহার তথ্য নেই") +
        (quota.limit != null ? " · মোট " + quota.limit : "") + (quota.resetsAt ? " · reset " + quota.resetsAt : "");
    } else if (res.providerOk) {
      byId("stSmartPosAccountQuota").textContent = "Quota তথ্য নেই";
      byId("stSmartPosAccountQuotaDetail").textContent = "Key কাজ করছে, তবে endpoint quota counter দেয়নি।";
    } else {
      byId("stSmartPosAccountQuota").textContent = "এখন পাওয়া যায়নি";
      byId("stSmartPosAccountQuotaDetail").textContent = "Key, connection বা SmartPOS status যাচাই করুন।";
    }
    var message = byId("stSmartPosQuotaMessage");
    message.className = "st-smartpos-quota-message" + (count >= limit ? " is-warn" : !res.providerOk && res.configured ? " is-warn" : "");
    message.textContent = (res.message || "") + (count >= limit ? " · Free plan-এর প্রকাশিত দৈনিক সীমা ছুঁয়েছে; SmartPOS Dashboard-এ account usage মিলিয়ে নিন।" : "") +
      (res.checkedAt ? " · সর্বশেষ আপডেট " + res.checkedAt + " (বাংলাদেশ সময়)" : "");
  }
  function loadSmartPosQuota() {
    if (smartPosQuotaBusy) return;
    var button = byId("stSmartPosQuotaRefresh"), message = byId("stSmartPosQuotaMessage");
    smartPosQuotaBusy = true;
    if (button) { button.disabled = true; button.textContent = "কোটা আনা হচ্ছে…"; }
    MaAdmin.getSmartPosQuotaStatus().then(renderSmartPosQuota).catch(function (err) {
      message.className = "st-smartpos-quota-message is-bad";
      message.textContent = "কোটা হালনাগাদ হয়নি: " + String(err && err.message || err);
      byId("stSmartPosAccountQuota").textContent = "এখন পাওয়া যায়নি";
    }).finally(function () {
      smartPosQuotaBusy = false;
      if (button) { button.disabled = false; button.textContent = "↻ হালনাগাদ"; }
    });
  }

  function saveSmartPosKey(event) {
    event.preventDefault();
    var input = byId("stSmartPosApiKey"), button = byId("stSmartPosKeySave"), out = byId("stSmartPosKeyResult");
    var key = input.value.trim();
    if (!key) return;
    button.disabled = true; button.textContent = "Quota endpoint দিয়ে যাচাই হচ্ছে…";
    out.className = "st-result"; out.textContent = "";
    MaAdmin.saveSmartPosFraudApiKey(key).then(function (res) {
      input.value = "";
      out.className = "st-result is-ok";
      var q = res.quota || {};
      var quotaText = q.remaining != null ? " · অবশিষ্ট search: " + q.remaining + (q.limit != null ? "/" + q.limit : "") : "";
      out.textContent = "✓ " + (res.message || "SmartPOS key নিরাপদে সংরক্ষিত হয়েছে।") + quotaText;
      load();
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () { button.disabled = false; button.textContent = "Key যাচাই করে নিরাপদে Save করুন"; });
  }

  function savePathaoConfig(event) {
    event.preventDefault();
    var button = byId("stPathaoSave"), out = byId("stPathaoResult"), form = byId("stPathaoForm");
    button.disabled = true; button.textContent = "Pathao-তে যাচাই হচ্ছে…";
    out.className = "st-result"; out.textContent = "";
    MaAdmin.savePathaoConfig({
      clientId: byId("stPathaoClientId").value.trim(), clientSecret: byId("stPathaoClientSecret").value.trim(),
      username: byId("stPathaoUsername").value.trim(), password: byId("stPathaoPassword").value,
      storeId: byId("stPathaoStoreId").value.trim()
    }).then(function (res) {
      form.reset();
      out.className = "st-result is-ok";
      out.textContent = "✓ " + (res.message || "Pathao যুক্ত হয়েছে।");
      load();
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () { button.disabled = false; button.textContent = "✓ যাচাই করে নিরাপদে Save করুন"; });
  }

  var CR_FIELDS = ["steadfastInside", "steadfastOutside", "pathaoInside", "pathaoOutside", "redxInside", "redxOutside"];
  var CR_INPUT_ID = { steadfastInside: "crSteadfastInside", steadfastOutside: "crSteadfastOutside", pathaoInside: "crPathaoInside", pathaoOutside: "crPathaoOutside", redxInside: "crRedxInside", redxOutside: "crRedxOutside" };
  function loadCourierRates() {
    MaAdmin.getCourierRates().then(function (rates) {
      CR_FIELDS.forEach(function (k) {
        var el = byId(CR_INPUT_ID[k]);
        if (el && rates && rates[k] !== "" && rates[k] != null) el.value = rates[k];
      });
    }).catch(function () {});
  }
  function saveCourierRates(event) {
    event.preventDefault();
    var button = byId("stCourierRatesSave"), out = byId("stCourierRatesResult");
    var rates = {};
    CR_FIELDS.forEach(function (k) { rates[k] = byId(CR_INPUT_ID[k]).value; });
    button.disabled = true; button.textContent = "Save হচ্ছে…";
    out.className = "st-result"; out.textContent = "";
    MaAdmin.saveCourierRates(rates).then(function () {
      out.className = "st-result is-ok";
      out.textContent = "✓ হার Save হয়েছে।";
    }).catch(function (err) {
      out.className = "st-result is-bad";
      out.textContent = "× " + String(err && err.message || err);
    }).finally(function () { button.disabled = false; button.textContent = "হার Save করুন"; });
  }

  function load() {
    if (busy) return;
    busy = true;
    byId("stError").hidden = true;
    byId("admRefresh").disabled = true;
    MaAdmin.getSetupStatus().then(render).catch(function (err) {
      var msg = String(err && err.message || err);
      if (/OWNER_ONLY|শুধুমাত্র মূল/.test(msg)) msg = "এই পেজ শুধু মূল অ্যাডমিন দেখতে পারবেন।";
      else if (/Unknown|UNKNOWN_RECORD|RecordType|not supported/i.test(msg)) msg = "সার্ভার এখনো নতুন সংস্করণে আপডেট হয়নি। কয়েক মিনিট পরে আবার চেষ্টা করুন।";
      byId("stError").textContent = msg;
      byId("stError").hidden = false;
      byId("stHeadline").textContent = "যাচাই করা যায়নি";
    }).finally(function () {
      busy = false;
      byId("admRefresh").disabled = false;
    });
  }

  function runAction(btn) {
    var action = btn.getAttribute("data-action");
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "চলছে…";
    var inTests = !!btn.closest(".st-tests");
    var outId = btn.getAttribute("data-out");
    var out = outId ? byId(outId) : (inTests ? byId("stResult") : byId("stJobResult"));
    out.className = "st-result";
    out.textContent = "";
    MaAdmin.runSetupAction(action).then(function (res) {
      out.textContent = "✓ " + (res.message || "হয়ে গেছে।");
      out.className = "st-result is-ok";
      if (!inTests && !outId) load();
    }).catch(function (err) {
      out.textContent = "× " + String(err && err.message || err);
      out.className = "st-result is-bad";
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = label;
    });
  }

  function paintDevice() {
    var app = window.MaAdminApp;
    var node = byId("stDevice");
    if (!app) { node.innerHTML = row("off", "এই ব্রাউজারে সমর্থিত নয়", ""); return; }
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    var installRow = app.installed() ? row("ok", "অ্যাপ হিসেবে চলছে", "হোম স্ক্রিন থেকে খোলা হয়েছে")
      : app.canInstall() ? row("bad", "অ্যাপ হিসেবে ইনস্টল করা নেই", "এক চাপে হোম স্ক্রিন / ডেস্কটপে যোগ হবে", '<button type="button" class="adm-btn adm-btn-primary" data-device="install">ইনস্টল করুন</button>')
      : row("off", "অ্যাপ হিসেবে ইনস্টল", ios ? "iPhone: Safari-তে Share ⬆ → “Add to Home Screen”" : "ব্রাউজারের মেনু (⋮) → “Install app” / “Add to Home screen”");
    var perm = ("Notification" in window) ? Notification.permission : "unsupported";
    var alertRow = perm === "unsupported" ? row("off", "নতুন অর্ডারের নোটিফিকেশন", ios ? "iPhone-এ আগে অ্যাপ হিসেবে যোগ করুন, তারপর এখানে চালু করুন" : "এই ব্রাউজারে নোটিফিকেশন নেই")
      : app.alertsOn() ? row("ok", "নতুন অর্ডারের নোটিফিকেশন চালু", "প্রতি ১ মিনিটে নতুন অর্ডার দেখা হয়", '<span class="st-btns"><button type="button" class="adm-btn adm-btn-secondary" data-device="test">টেস্ট</button><button type="button" class="adm-btn adm-btn-secondary" data-device="off">বন্ধ করুন</button></span>')
      : row(perm === "denied" ? "warn" : "bad", "নতুন অর্ডারের নোটিফিকেশন বন্ধ", perm === "denied" ? "ব্রাউজারে ব্লক করা — ঠিকানার পাশের 🔒 আইকন থেকে Notifications → Allow করুন" : "চালু করলে ব্রাউজার অনুমতি চাইবে", perm === "denied" ? "" : '<button type="button" class="adm-btn adm-btn-primary" data-device="on">চালু করুন</button>');
    var soundRow = app.soundOn && app.soundOn()
      ? row("ok", "নতুন অর্ডারে সাউন্ড চালু", (app.soundReady && app.soundReady() ? "অ্যাডমিনের যেকোনো পেজ খোলা থাকলে নতুন অর্ডারে শব্দ হবে" : "পেজের যেকোনো জায়গায় একবার চাপলেই চালু হবে। রিফ্রেশের পর সেই চাপটুকুও এড়াতে: ঠিকানার বাঁ পাশের আইকন → Site settings → Sound → Allow, অথবা অ্যাপ হিসেবে খুলুন"), '<span class="st-btns"><button type="button" class="adm-btn adm-btn-secondary" data-device="soundtest">শুনুন</button><button type="button" class="adm-btn adm-btn-secondary" data-device="soundoff">বন্ধ করুন</button></span>')
      : row("bad", "নতুন অর্ডারে সাউন্ড বন্ধ", "চালু করলে নতুন অর্ডার এলে প্যানেলে শব্দ হবে", '<button type="button" class="adm-btn adm-btn-primary" data-device="soundon">চালু করুন</button>');
    var voiceRow = !app.voiceOn || !app.soundOn() ? "" : app.voiceOn()
      ? row("ok", "বাংলা ভয়েসে অর্ডারের ঘোষণা চালু", "গ্রাহকের নাম ও মোট মূল্য বলে জানাবে", '<span class="st-btns"><button type="button" class="adm-btn adm-btn-secondary" data-device="voicetest">শুনুন</button><button type="button" class="adm-btn adm-btn-secondary" data-device="voiceoff">বন্ধ করুন</button></span>')
      : row("off", "বাংলা ভয়েসে অর্ডারের ঘোষণা বন্ধ", "শুধু শব্দ হবে, নাম বলবে না", '<button type="button" class="adm-btn adm-btn-primary" data-device="voiceon">চালু করুন</button>');
    node.innerHTML = installRow + alertRow + (app.soundOn ? soundRow : "") + voiceRow;
  }
  function deviceAction(btn) {
    var kind = btn.getAttribute("data-device"), app = window.MaAdminApp, out = byId("stDeviceResult");
    out.className = "st-result"; out.textContent = "";
    var done = function (msg) { out.className = "st-result is-ok"; out.textContent = "✓ " + msg; paintDevice(); };
    var fail = function (err) { out.className = "st-result is-bad"; out.textContent = "× " + String(err && err.message || err); paintDevice(); };
    if (kind === "install") app.install().then(function (ok) { if (ok) done("অ্যাপ যোগ হচ্ছে।"); else paintDevice(); });
    else if (kind === "on") app.enableAlerts().then(function () { done("নোটিফিকেশন চালু হয়েছে।"); }).catch(fail);
    else if (kind === "off") { app.disableAlerts(); done("নোটিফিকেশন বন্ধ করা হয়েছে।"); }
    else if (kind === "test") { app.test(); done("টেস্ট নোটিফিকেশন পাঠানো হয়েছে।"); }
    else if (kind === "soundon" || kind === "soundtest") { app.setSound(true); done("সাউন্ড চালু — এখন একটা টুং শব্দ শোনার কথা।"); }
    else if (kind === "voicetest" || kind === "voiceon") {
      app.setVoice(true); paintDevice();
      out.textContent = "ভয়েস চলছে…";
      app.testVoice().then(function (used) { done(used === "device" ? "ভয়েস চালু — এই ডিভাইসের নিজস্ব বাংলা ভয়েস ব্যবহার হচ্ছে।" : "ভয়েস চালু — আমাদের বাংলা রেকর্ডিং ব্যবহার হচ্ছে।"); }).catch(function () { fail("ভয়েস চালানো গেল না। ইন্টারনেট দেখে আবার চেষ্টা করুন।"); });
    }
    else if (kind === "voiceoff") { app.setVoice(false); done("ভয়েস বন্ধ করা হয়েছে, শুধু শব্দ হবে।"); }
    else if (kind === "soundoff") { app.setSound(false); done("সাউন্ড বন্ধ করা হয়েছে।"); }
  }
  window.addEventListener("beforeinstallprompt", function () { setTimeout(paintDevice, 0); });
  window.addEventListener("load", paintDevice);
  document.addEventListener("click", function (event) {
    var dev = event.target.closest("[data-device]");
    if (dev) { deviceAction(dev); return; }
    var btn = event.target.closest("[data-action]");
    if (btn && !btn.disabled) runAction(btn);
  });

  var logoutAllBtn = byId("stLogoutAll");
  if (logoutAllBtn) logoutAllBtn.addEventListener("click", function () {
    if (!window.confirm("সব ডিভাইস থেকে Logout করবেন? এই ডিভাইসেও আবার পাসওয়ার্ড দিতে হবে।")) return;
    var out = byId("stLogoutAllResult");
    logoutAllBtn.disabled = true;
    out.textContent = "Logout হচ্ছে…";
    MaAdmin.logoutAll().then(function () { location.href = "admin-login.html"; }).catch(function (err) {
      logoutAllBtn.disabled = false;
      out.textContent = "Logout হয়নি: " + (err && err.message || err);
    });
  });
  var messengerPageSelect = byId("stMessengerPage");
  function syncMessengerTokenLabel() {
    var system = messengerPageSelect && messengerPageSelect.value === "system";
    var label = document.querySelector('label[for="stMessengerAccessToken"]');
    var help = byId("stMessengerTokenHelp");
    var input = byId("stMessengerAccessToken");
    if (label) label.textContent = system ? "System User Token" : "Page Access Token";
    if (input) input.placeholder = system ? "Meta Business System User Token পেস্ট করুন" : "Facebook Page Access Token পেস্ট করুন";
    if (help) help.textContent = system ? "Business Settings → Users → System users → Generate token (মেয়াদ: Never) থেকে কপি করা Token দিন। একটা Token দিয়েই সব Page সংযুক্ত হবে।" : "Meta-র Generate Access Token থেকে কপি করা সম্পূর্ণ Token দিন।";
  }
  if (messengerPageSelect) { messengerPageSelect.addEventListener("change", syncMessengerTokenLabel); syncMessengerTokenLabel(); }
  var messengerTokenForm = byId("stMessengerTokenForm");
  if (messengerTokenForm) messengerTokenForm.addEventListener("submit", saveMessengerToken);
  var whatsAppForm = byId("stWhatsAppForm");
  if (whatsAppForm) whatsAppForm.addEventListener("submit", saveWhatsAppConfig);
  var ghKeyForm = byId("stGhKeyForm");
  if (ghKeyForm) ghKeyForm.addEventListener("submit", saveGithubKey);
  var smartPosKeyForm = byId("stSmartPosKeyForm");
  if (smartPosKeyForm) smartPosKeyForm.addEventListener("submit", saveSmartPosKey);
  var pathaoForm = byId("stPathaoForm");
  if (pathaoForm) pathaoForm.addEventListener("submit", savePathaoConfig);
  var smartPosQuotaRefresh = byId("stSmartPosQuotaRefresh");
  if (smartPosQuotaRefresh) smartPosQuotaRefresh.addEventListener("click", loadSmartPosQuota);
  var courierRatesForm = byId("stCourierRatesForm");
  if (courierRatesForm) courierRatesForm.addEventListener("submit", saveCourierRates);

  MaAdminShell.start(function () { load(); loadCourierRates(); });
})();
