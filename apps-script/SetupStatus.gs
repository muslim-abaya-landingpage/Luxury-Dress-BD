/**
 * Admin → "Setup ও স্ট্যাটাস" page backend.
 * AdminSetupStatus: which connections and automatic jobs are ready (owner only).
 *   Only says whether a secret is SET — never returns any key, token or ID.
 * AdminSetupAction: one-click turn-on / test for a fixed list of jobs (owner only).
 */

var SETUP_TRIGGERS_ = [
  { handler: 'orderSyncTriggerHandler', label: 'অর্ডার সিঙ্ক (প্রতি ১৫ মিনিট)', action: 'installOrderSync' },
  { handler: 'dailySafetyBackupTriggerHandler', label: 'প্রতিদিন শিটের ব্যাকআপ', action: 'installBackup' },
  { handler: 'sendDailySummaryEmail_', label: 'প্রতিদিন সকাল ৮টায় বিক্রির সারাংশ', action: 'installDailySummary', offAction: 'disableDailySummary' },
  { handler: 'siteUptimeCheck', label: 'সাইট বন্ধ হলে সতর্কবার্তা (প্রতি ঘণ্টা)', action: 'installUptimeMonitor', offAction: 'disableUptimeMonitor' },
  { handler: 'steadfastStatusSyncTriggerHandler', label: 'Steadfast ডেলিভারি স্ট্যাটাস আপডেট', action: 'installSteadfastSync' },
  { handler: 'autoCourierOnEditTrigger', label: 'Confirmed হলে কুরিয়ারে পাঠানো', action: '' },
  { handler: 'automationSummaryTriggerHandler', label: 'সাপ্তাহিক অটোমেশন রিপোর্ট', action: '' },
  { handler: 'automationLogVerificationTriggerHandler', label: 'অটোমেশন ত্রুটি যাচাই', action: '' }
];

function setupHasProp_(props, name) {
  return !!String(props.getProperty(name) || '').trim();
}

function setupTriggerCounts_() {
  var counts = {};
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      var h = t.getHandlerFunction();
      counts[h] = (counts[h] || 0) + 1;
    });
  } catch (err) { counts.__error = String(err && err.message || err); }
  return counts;
}

function getAdminSetupStatus_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var props = PropertiesService.getScriptProperties();
  var has = function (name) { return setupHasProp_(props, name); };
  var emails = [];
  try { emails = getAdminNotifyEmails_(); } catch (mailErr) {}
  var quota = null;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (quotaErr) {}
  var counts = setupTriggerCounts_();
  var connections = [
    { id: 'telegram', label: 'Telegram নোটিফিকেশন', ok: has('TELEGRAM_BOT_TOKEN') && has('TELEGRAM_CHAT_ID'),
      partial: has('TELEGRAM_BOT_TOKEN') && !has('TELEGRAM_CHAT_ID'),
      help: has('TELEGRAM_BOT_TOKEN') ? 'বটকে একটা মেসেজ পাঠিয়ে Apps Script-এ telegramSetupChatId চালান।' : 'Apps Script → Project Settings → Script Properties-এ TELEGRAM_BOT_TOKEN বসান।' },
    { id: 'email', label: 'অ্যাডমিন ই-মেইল', ok: emails.length > 0 || has('NOTIFICATION_ALERT_EMAIL'),
      detail: emails.length + 'টি ঠিকানা' + (quota != null ? ' · আজ আরও ' + quota + 'টি ই-মেইল পাঠানো যাবে' : ''),
      help: 'Staff পেজে মূল অ্যাডমিনের ই-মেইল দিন।' },
    { id: 'steadfast', label: 'Steadfast কুরিয়ার', ok: has('STEADFAST_API_KEY') && has('STEADFAST_SECRET_KEY'),
      help: 'Script Properties-এ STEADFAST_API_KEY ও STEADFAST_SECRET_KEY বসান।' },
    setupGithubConnection_(props),
    customerCodeSetupRow_(),
    { id: 'backup', label: 'ব্যাকআপ শিট', ok: has('SAFETY_BACKUP_SPREADSHEET_ID'),
      detail: props.getProperty('OPS_LAST_BACKUP_AT') ? 'শেষ ব্যাকআপ: ' + props.getProperty('OPS_LAST_BACKUP_AT') : 'এখনো কোনো ব্যাকআপ রেকর্ড নেই',
      help: 'প্রথম ব্যাকআপ চালু হলে এটি নিজে তৈরি হয়।' },
    { id: 'meta', label: 'Facebook Conversions API', ok: has('META_ACCESS_TOKEN') && (has('META_PIXEL_ID') || has('PIXEL_ID')), optional: true,
      help: 'ঐচ্ছিক — Script Properties-এ META_ACCESS_TOKEN ও META_PIXEL_ID।' },
    { id: 'tiktok', label: 'TikTok Events API', ok: has('TIKTOK_ACCESS_TOKEN') && (has('TIKTOK_PIXEL_ID') || has('TIKTOK_PIXEL_CODE')), optional: true,
      help: 'ঐচ্ছিক — Script Properties-এ TIKTOK_ACCESS_TOKEN ও TIKTOK_PIXEL_ID।' },
    { id: 'whatsapp', label: 'WhatsApp Cloud API · দুই-দিকের মেসেজ',
      ok: has('WHATSAPP_ACCESS_TOKEN') && has('WHATSAPP_PHONE_NUMBER_ID') && has('WHATSAPP_BUSINESS_ACCOUNT_ID') && has('WHATSAPP_APP_SECRET') && has('WHATSAPP_WEBHOOK_VERIFY_TOKEN') && has('WHATSAPP_WABA_SUBSCRIBED_AT'),
      partial: has('WHATSAPP_ACCESS_TOKEN') && has('WHATSAPP_PHONE_NUMBER_ID'), optional: true,
      detail: has('WHATSAPP_WABA_SUBSCRIBED_AT') ? 'API credential যাচাই হয়েছে · WABA subscribe হয়েছে' : '',
      help: 'Admin → Setup-এ WhatsApp credentials সংরক্ষণ করুন। Meta Developer Dashboard-এ callback ও messages field একবার সেট করুন।' },
    { id: 'smartpos', label: 'SmartPOS Fraud Checker', ok: has('SMARTPOS_FRAUD_API_KEY'), optional: true,
      detail: has('SMARTPOS_FRAUD_VERIFIED_AT') ? 'API key যাচাই করে নিরাপদে সংরক্ষিত · ' + props.getProperty('SMARTPOS_FRAUD_VERIFIED_AT') : '',
      help: 'Setup পেজের SmartPOS অংশে Free plan-এর Merchant API key যাচাই করে Save করুন।' },
    { id: 'pathao', label: 'Pathao Courier API', ok: has('PATHAO_CLIENT_ID') && has('PATHAO_CLIENT_SECRET') && has('PATHAO_USERNAME') && has('PATHAO_PASSWORD') && has('PATHAO_STORE_ID'), optional: true,
      help: 'Setup পেজের Pathao অংশে Client ID, Client Secret, লগইন ইমেইল, পাসওয়ার্ড ও Store ID যাচাই করে Save করুন।' }
  ];
  var jobs = SETUP_TRIGGERS_.map(function (t) {
    var on = (counts[t.handler] || 0) > 0;
    // siteUptimeCheck's trigger also runs backup catch-up, edge health, Messenger token checks and
    // abandoned-cart alerts (see Monitor.gs), so it is never deleted — only its own DOWN/RECOVERED
    // alert is muted via UPTIME_ALERT_DISABLED. Reflect that flag here, not just whether the trigger exists.
    if (t.handler === 'siteUptimeCheck' && on && has('UPTIME_ALERT_DISABLED')) on = false;
    return { handler: t.handler, label: t.label, on: on, duplicates: Math.max(0, (counts[t.handler] || 0) - 1), action: t.action, offAction: t.offAction || '' };
  });
  return {
    ok: true,
    checkedAt: Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm'),
    connections: connections,
    messengerPages: messengerPageTokenStatus_(props),
    jobs: jobs,
    triggerError: counts.__error || '',
    lastOrderSyncAt: props.getProperty('ORDERSYNC_LAST_SYNC_AT') || '',
    siteDown: props.getProperty('MONITOR_DOWN') === '1' || props.getProperty('MONITOR_DOWN') === 'true'
  };
}

var SETUP_ACTIONS_ = {
  installDailySummary: function () { installDailySummaryTrigger_(); return 'প্রতিদিন সকাল ৮টায় সারাংশ চালু হয়েছে।'; },
  disableDailySummary: function () { disableDailySummaryTrigger_(); return 'প্রতিদিন সকাল ৮টার সারাংশ বন্ধ করা হয়েছে।'; },
  sendDailySummaryNow: function () {
    var r = sendDailySummaryEmail_() || {};
    if (r.error) throw new Error(r.error);
    if (!r.email && !r.telegram) throw new Error('পাঠানো যায়নি: ই-মেইল বা Telegram কোনোটাই সেট নেই।' + (r.telegramError ? ' (' + r.telegramError + ')' : ''));
    return 'গতকালের সারাংশ পাঠানো হয়েছে' + (r.email ? ' · ই-মেইল' : '') + (r.telegram ? ' · Telegram' : '') + '।';
  },
  testTelegram: function () {
    var r = sendTelegramText_('✅ Muslim Abaya অ্যাডমিন: Telegram টেস্ট মেসেজ।');
    if (!r.ok) throw new Error(r.error || 'Telegram মেসেজ যায়নি।');
    return 'Telegram-এ টেস্ট মেসেজ পাঠানো হয়েছে।' + telegramReplyState_();
  },
  installUptimeMonitor: function () { setupUptimeMonitorTrigger(); return 'সাইট মনিটর চালু হয়েছে (প্রতি ঘণ্টা)।'; },
  disableUptimeMonitor: function () { disableUptimeMonitorTrigger_(); return 'সাইট মনিটর বন্ধ করা হয়েছে।'; },
  installOrderSync: function () { setupOrderSyncNewOrderAutomation(); return 'অর্ডার সিঙ্ক চালু হয়েছে (প্রতি ১৫ মিনিট)।'; },
  installBackup: function () { setupDailySafetyBackupTriggerInternal_(); return 'প্রতিদিনের ব্যাকআপ চালু হয়েছে।'; },
  installSteadfastSync: function () { setupSteadfastStatusSyncTriggerInternal_(); return 'Steadfast স্ট্যাটাস আপডেট চালু হয়েছে।'; },
  messengerReceipts: function () { return 'Messenger “দেখেছে” ও পেজের রিপ্লাই — ' + msgrSubscribeReceipts_().join(' · '); },
  messengerProfileCheck: function () { return msgrProfileCheck_(); },
  messengerRefreshTokens: function () { return msgrRefreshFromSystemToken_(); },
  testWhatsApp: function () {
    var r = sendWhatsAppUtilityTemplate_({ orderId: 'SETUP-TEST', name: 'Muslim Abaya', total: '0', status: 'Setup test' });
    return 'WhatsApp test message পাঠানো হয়েছে' + (r && r.messages && r.messages[0] && r.messages[0].id ? '।' : '।');
  },
  whatsappWebhookSetup: function () { return whatsappWebhookSetup_(); },
  testPathao: function () {
    var r = pathaoIssueToken_();
    if (!r.ok) throw new Error(r.message || 'Pathao token নেওয়া যায়নি।');
    return 'Pathao API token যাচাই হয়েছে; কোনো অর্ডার তৈরি করা হয়নি।';
  }
};

/** Can a Telegram Reply reach the site? True only when this bot's webhook is the Worker's address. No token is shown. */
function telegramReplyState_() {
  try {
    var token = String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN') || '');
    var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(token) + '/getWebhookInfo', { muteHttpExceptions: true });
    var url = String((JSON.parse(res.getContentText()).result || {}).url || '');
    return url === 'https://muslimabaya.com/_ma/tg-hook' ? ' Telegram থেকে Reply দিয়ে উত্তর: চালু ✓' :
      ' ⚠️ Telegram থেকে Reply দিয়ে উত্তর চালু নেই (' + (url ? 'বটের webhook অন্য ঠিকানায়' : 'বটের webhook বসানো নেই') + ')।';
  } catch (e) { return ' Telegram থেকে Reply চালু কি না জানা যায়নি।'; }
}

function messengerPageTokenStatus_(props) {
  return Object.keys(MSGR_PAGES).map(function (pageId) {
    var token = String(props.getProperty('MSGR_PAGE_TOKEN_' + pageId) || '').trim();
    if (!token && String(pageId) === MSGR_PAGE_ID) token = String(props.getProperty('MSGR_PAGE_TOKEN') || '').trim();
    var row = { id: pageId, name: MSGR_PAGES[pageId], configured: !!token,
      source: props.getProperty('MSGR_PAGE_SOURCE_' + pageId) === 'system' ? 'system' : (token ? 'manual' : '') };
    if (token) row.health = msgrTokenHealth_(pageId, token, false);
    return row;
  });
}

/**
 * Is a Page token still accepted by Facebook, and when does it expire? Asks Facebook's debug_token with the
 * token itself (nothing else is sent). Cached 6 hours so the Setup page stays fast; fresh=true skips the cache.
 * Returns {state:'ok'|'warn'|'bad'|'unknown', expires:'never'|'yyyy-MM-dd'|'', message}. Never returns the token.
 */
var MSGR_HEALTH_WARN_DAYS_ = 14;
function msgrTokenHealth_(pageId, token, fresh) {
  var cache = null, key = 'msgr_health_' + pageId;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  if (cache && !fresh) {
    var hit = cache.get(key);
    if (hit) { try { return JSON.parse(hit); } catch (e2) {} }
  }
  var out;
  try {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/debug_token?input_token=' + encodeURIComponent(token), {
      headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    var body = {};
    try { body = JSON.parse(res.getContentText() || '{}'); } catch (e3) {}
    var d = body.data || {};
    if (res.getResponseCode() !== 200 || body.error || d.is_valid === false) {
      var why = (d.error && d.error.message) || (body.error && body.error.message) || ('HTTP ' + res.getResponseCode());
      out = { state: 'bad', expires: '', message: 'বাতিল — Facebook আর এই Token মানছে না (' + String(why).slice(0, 120) + ')' };
    } else {
      var at = Number(d.expires_at || 0);
      if (!at) out = { state: 'ok', expires: 'never', message: 'চালু · মেয়াদ: কখনো শেষ হবে না' };
      else {
        var days = Math.floor((at * 1000 - Date.now()) / 86400000);
        var date = Utilities.formatDate(new Date(at * 1000), 'Asia/Dhaka', 'yyyy-MM-dd');
        out = days <= MSGR_HEALTH_WARN_DAYS_
          ? { state: 'warn', expires: date, message: 'মেয়াদ শেষ হবে ' + date + ' (' + Math.max(0, days) + ' দিন বাকি) — নতুন Token দিন' }
          : { state: 'ok', expires: date, message: 'চালু · মেয়াদ শেষ ' + date };
      }
    }
  } catch (err) {
    out = { state: 'unknown', expires: '', message: 'এখন যাচাই করা যায়নি' };
  }
  if (cache && out.state !== 'unknown') { try { cache.put(key, JSON.stringify(out), 6 * 3600); } catch (e4) {} }
  return out;
}

/**
 * Once a day (called from the hourly siteUptimeCheck): check every Page token. A broken token from the System
 * User is fetched again automatically; anything still broken or about to expire is sent to e-mail/Telegram once,
 * and once more when it is fixed. Returns a short summary for the log.
 */
function messengerTokenDailyCheck_(props) {
  var today = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd');
  if (props.getProperty('MSGR_HEALTH_DAY') === today) return 'SKIP';
  props.setProperty('MSGR_HEALTH_DAY', today);
  var check = function () {
    var problems = {};
    messengerPageTokenStatus_(props).forEach(function (p) {
      if (!p.configured) return;
      var token = String(props.getProperty('MSGR_PAGE_TOKEN_' + p.id) || '').trim() || (String(p.id) === MSGR_PAGE_ID ? String(props.getProperty('MSGR_PAGE_TOKEN') || '').trim() : '');
      var h = msgrTokenHealth_(p.id, token, true);
      if (h.state === 'bad' || h.state === 'warn') problems[p.id] = p.name + ': ' + h.message;
    });
    return problems;
  };
  var problems = check();
  if (Object.keys(problems).length && props.getProperty('MSGR_SYSTEM_TOKEN')) {
    try { msgrRefreshFromSystemToken_(); problems = check(); } catch (e) {}
  }
  var before = {};
  try { before = JSON.parse(props.getProperty('MSGR_HEALTH_ALERTED') || '{}'); } catch (e2) {}
  var fresh = Object.keys(problems).filter(function (id) { return !before[id]; });
  var fixed = Object.keys(before).filter(function (id) { return !problems[id]; });
  if (fresh.length) {
    monitorNotify_('⚠ Messenger Page Token সমস্যা',
      fresh.map(function (id) { return problems[id]; }).join('\n') +
      '\n\nAdmin → Setup → Messenger Page Access Token-এ Page বেছে নতুন Token দিন। এই Page-এর Inbox-এ ততক্ষণ মেসেজ আসবে/যাবে না।');
  }
  if (fixed.length) {
    monitorNotify_('✅ Messenger Page Token আবার ঠিক', fixed.map(function (id) { return MSGR_PAGES[id] || id; }).join(', ') + ' — Inbox আবার চালু।');
  }
  props.setProperty('MSGR_HEALTH_ALERTED', JSON.stringify(problems));
  return Object.keys(problems).length ? 'PROBLEMS ' + Object.keys(problems).length : 'OK';
}

/** Accept a Page token only after Facebook confirms it belongs to the selected Page. Never return or log the token. */
function saveMessengerPageToken_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var pageId = String(param_(e, 'PageId') || '').trim();
  var accessToken = String(param_(e, 'AccessToken') || '').trim();
  if (pageId === 'system') return saveMessengerSystemToken_(accessToken);
  if (!Object.prototype.hasOwnProperty.call(MSGR_PAGES, pageId)) {
    return { ok: false, error: 'INVALID_PAGE', message: 'তালিকার একটি Facebook Page নির্বাচন করুন।' };
  }
  if (accessToken.length < 20 || accessToken.length > 5000 || /\s/.test(accessToken)) {
    return { ok: false, error: 'INVALID_TOKEN_FORMAT', message: 'সম্পূর্ণ Page Access Token পেস্ট করুন; শুরু বা শেষে অতিরিক্ত ফাঁকা স্থান রাখবেন না।' };
  }
  try {
    var response = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me?fields=id,name', {
      headers: { Authorization: 'Bearer ' + accessToken }, muteHttpExceptions: true
    });
    var body = {};
    try { body = JSON.parse(response.getContentText() || '{}'); } catch (parseErr) {}
    if (response.getResponseCode() !== 200 || body.error || !body.id) {
      var message = body.error && body.error.message ? String(body.error.message) : 'Facebook Token যাচাই করতে পারেনি।';
      return { ok: false, error: 'FACEBOOK_TOKEN_INVALID', message: message.slice(0, 220) };
    }
    if (String(body.id) !== pageId) {
      return { ok: false, error: 'TOKEN_PAGE_MISMATCH',
        message: 'এই Tokenটি "' + String(body.name || 'অন্য Page') + '" Page-এর। নির্বাচিত Page "' + MSGR_PAGES[pageId] + '"-এর Token ব্যবহার করুন।' };
    }
    var props = PropertiesService.getScriptProperties();
    props.setProperty('MSGR_PAGE_TOKEN_' + pageId, accessToken);
    props.setProperty('MSGR_PAGE_SOURCE_' + pageId, 'manual');
    try { CacheService.getScriptCache().remove('msgr_health_' + pageId); } catch (cacheErr) {}
    return { ok: true, pageId: pageId, pageName: MSGR_PAGES[pageId],
      message: MSGR_PAGES[pageId] + ' Page-এর Token যাচাই করে নিরাপদে সংরক্ষণ করা হয়েছে।' };
  } catch (err) {
    return { ok: false, error: 'TOKEN_VERIFY_FAILED', message: 'Facebook-এর সঙ্গে যাচাই করা যায়নি: ' + String(err && err.message || err).slice(0, 160) };
  }
}

function whatsappSetupGraphGet_(path, token) {
  var response = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + path, {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
  });
  var body = {};
  try { body = JSON.parse(response.getContentText() || '{}'); } catch (err) {}
  return { code: response.getResponseCode(), body: body };
}

function whatsappSetupSafeError_(body, token, secret) {
  var msg = String((body && body.error && body.error.message) || 'Meta API credential যাচাই করতে পারেনি।');
  [token, secret].forEach(function (value) { if (value) msg = msg.split(value).join('[গোপন]'); });
  return msg.slice(0, 220);
}

function whatsappSetupRecipient_(raw) {
  var bn = '০১২৩৪৫৬৭৮৯';
  var digits = String(raw || '').replace(/[০-৯]/g, function (d) { return String(bn.indexOf(d)); }).replace(/\D/g, '');
  if (digits.indexOf('00880') === 0) digits = digits.slice(2);
  else if (digits.indexOf('0') === 0 && digits.length === 11) digits = '88' + digits;
  else if (digits.length === 10 && digits.charAt(0) === '1') digits = '880' + digits;
  return /^\d{10,15}$/.test(digits) ? digits : '';
}

/**
 * Points the Meta app's WhatsApp webhook at this site, with the credentials already saved here, so nobody has to
 * copy a verify token or secret into Meta by hand. Meta calls the callback URL back before it accepts it.
 * Never returns or logs a secret; no message is sent.
 */
function whatsappWebhookSetup_() {
  var props = PropertiesService.getScriptProperties();
  var get = function (k) { return String(props.getProperty(k) || '').trim(); };
  var token = get('WHATSAPP_ACCESS_TOKEN'), secret = get('WHATSAPP_APP_SECRET'), verify = get('WHATSAPP_WEBHOOK_VERIFY_TOKEN');
  var phoneId = get('WHATSAPP_PHONE_NUMBER_ID'), wabaId = get('WHATSAPP_BUSINESS_ACCOUNT_ID');
  if (!token || !secret || !verify || !phoneId || !wabaId) throw new Error('আগে WhatsApp automation credentials সেভ করুন।');
  var safe = function (body) { return whatsappSetupSafeError_(body, token, secret).split(verify).join('[গোপন]'); };
  var phone = whatsappSetupGraphGet_(encodeURIComponent(phoneId) + '?fields=id,display_phone_number', token);
  if (phone.code !== 200 || phone.body.error) throw new Error('নম্বর যাচাই হয়নি: ' + safe(phone.body));
  var info = whatsappSetupGraphGet_('debug_token?input_token=' + encodeURIComponent(token), token);
  var appId = String((info.body.data || {}).app_id || '');
  if (!/^\d{5,30}$/.test(appId)) throw new Error('Token কোন Meta অ্যাপের, তা জানা যায়নি: ' + safe(info.body));
  var post = function (path, bearer, payload) {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + path, {
      method: 'post', headers: { Authorization: 'Bearer ' + bearer }, payload: payload || {}, muteHttpExceptions: true });
    var body = {};
    try { body = JSON.parse(res.getContentText() || '{}'); } catch (err) {}
    return { ok: res.getResponseCode() >= 200 && res.getResponseCode() < 300 && !body.error && body.success !== false, body: body };
  };
  var hook = post(appId + '/subscriptions', appId + '|' + secret, {
    object: 'whatsapp_business_account', callback_url: 'https://muslimabaya.com/api/whatsapp-webhook', verify_token: verify, fields: 'messages' });
  if (!hook.ok) throw new Error('Meta webhook বসেনি: ' + safe(hook.body));
  var waba = post(encodeURIComponent(wabaId) + '/subscribed_apps', token);
  if (!waba.ok) throw new Error('Webhook বসেছে, কিন্তু WhatsApp account subscribe হয়নি: ' + safe(waba.body));
  props.setProperty('WHATSAPP_WABA_SUBSCRIBED_AT', new Date().toISOString());
  return 'WhatsApp webhook চালু হয়েছে · নম্বর ' + String(phone.body.display_phone_number || '') + ' · Meta অ্যাপ ' + appId + '। কাউকে মেসেজ পাঠানো হয়নি।';
}

/** Store WhatsApp credentials only after Meta validates the number/WABA. Secrets are never echoed. */
function saveWhatsAppConfig_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var token = String(param_(e, 'AccessToken') || '').trim();
  var phoneId = String(param_(e, 'PhoneNumberId') || '').trim();
  var wabaId = String(param_(e, 'BusinessAccountId') || '').trim();
  var appSecret = String(param_(e, 'AppSecret') || '').trim();
  var verifyToken = String(param_(e, 'VerifyToken') || '').trim();
  var recipientRaw = String(param_(e, 'TestRecipient') || '').trim();
  var recipient = recipientRaw ? whatsappSetupRecipient_(recipientRaw) : '';
  var template = String(param_(e, 'TemplateName') || '').trim();
  var language = String(param_(e, 'TemplateLanguage') || '').trim();
  if (token.length < 20 || token.length > 5000 || /\s/.test(token)) return { ok: false, error: 'INVALID_TOKEN', message: 'সম্পূর্ণ System User access token দিন।' };
  if (!/^\d{5,30}$/.test(phoneId) || !/^\d{5,30}$/.test(wabaId)) return { ok: false, error: 'INVALID_ID', message: 'Phone Number ID ও WhatsApp Business Account ID সংখ্যায় দিন।' };
  if (appSecret.length < 16 || appSecret.length > 256 || /\s/.test(appSecret)) return { ok: false, error: 'INVALID_APP_SECRET', message: 'Meta App Secret-টি সম্পূর্ণ দিন।' };
  if (verifyToken.length < 16 || verifyToken.length > 128 || /\s/.test(verifyToken)) return { ok: false, error: 'INVALID_VERIFY_TOKEN', message: 'Webhook verify token অন্তত ১৬ অক্ষরের হতে হবে এবং ফাঁকা স্থান থাকা যাবে না।' };
  if (recipientRaw && !recipient) return { ok: false, error: 'INVALID_TEST_RECIPIENT', message: 'টেস্ট নম্বরটি আন্তর্জাতিক ফরম্যাটে দিন, যেমন 8801XXXXXXXXX।' };
  if (template && !/^[a-z0-9_]{1,60}$/.test(template)) return { ok: false, error: 'INVALID_TEMPLATE', message: 'WhatsApp template name ছোট হাতের অক্ষর, সংখ্যা ও underscore দিয়ে দিন।' };
  if (language && !/^[a-z]{2}_[A-Z]{2}$/.test(language)) return { ok: false, error: 'INVALID_LANGUAGE', message: 'Template language-এর ফরম্যাট en_US-এর মতো হতে হবে।' };
  try {
    var phone = whatsappSetupGraphGet_(encodeURIComponent(phoneId) + '?fields=id,display_phone_number,verified_name', token);
    if (phone.code !== 200 || phone.body.error || String(phone.body.id || '') !== phoneId) {
      return { ok: false, error: 'PHONE_ID_VERIFY_FAILED', message: whatsappSetupSafeError_(phone.body, token, appSecret) };
    }
    var waba = whatsappSetupGraphGet_(encodeURIComponent(wabaId) + '/phone_numbers?fields=id,display_phone_number&limit=100', token);
    if (waba.code !== 200 || waba.body.error || !Array.isArray(waba.body.data)) {
      return { ok: false, error: 'WABA_VERIFY_FAILED', message: whatsappSetupSafeError_(waba.body, token, appSecret) };
    }
    var belongs = waba.body.data.some(function (p) { return String(p && p.id || '') === phoneId; });
    if (!belongs) return { ok: false, error: 'PHONE_WABA_MISMATCH', message: 'এই Phone Number ID দেওয়া WhatsApp Business Account-এ নেই।' };
    var props = PropertiesService.getScriptProperties();
    props.setProperties({
      WHATSAPP_ACCESS_TOKEN: token,
      WHATSAPP_PHONE_NUMBER_ID: phoneId,
      WHATSAPP_BUSINESS_ACCOUNT_ID: wabaId,
      WHATSAPP_APP_SECRET: appSecret,
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: verifyToken
    }, false);
    if (recipient) props.setProperty('WHATSAPP_TEST_RECIPIENT', recipient);
    if (template) props.setProperty('WHATSAPP_TEMPLATE_NAME', template);
    if (language) props.setProperty('WHATSAPP_TEMPLATE_LANGUAGE', language);
    props.deleteProperty('WHATSAPP_WABA_SUBSCRIBED_AT');
    var subscribed = false, subscribeMessage = '';
    try {
      var sub = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(wabaId) + '/subscribed_apps', {
        method: 'post', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
      });
      var subBody = {};
      try { subBody = JSON.parse(sub.getContentText() || '{}'); } catch (subParseErr) {}
      subscribed = sub.getResponseCode() >= 200 && sub.getResponseCode() < 300 && !subBody.error && subBody.success !== false;
      if (subscribed) props.setProperty('WHATSAPP_WABA_SUBSCRIBED_AT', new Date().toISOString());
      else {
        props.deleteProperty('WHATSAPP_WABA_SUBSCRIBED_AT');
        subscribeMessage = whatsappSetupSafeError_(subBody, token, appSecret);
      }
    } catch (subErr) { subscribeMessage = String(subErr && subErr.message || subErr).slice(0, 180); }
    return { ok: true, phone: String(phone.body.display_phone_number || ''), webhookSubscribed: subscribed,
      message: 'WhatsApp credentials Meta-তে যাচাই করে নিরাপদে সংরক্ষণ করা হয়েছে.' +
        (subscribed ? ' WABA subscription চালু হয়েছে.' : ' WABA subscription স্বয়ংক্রিয়ভাবে চালু হয়নি; Meta permission যাচাই করুন.'),
      warning: subscribed ? '' : subscribeMessage };
  } catch (err) {
    return { ok: false, error: 'WHATSAPP_VERIFY_FAILED', message: 'Meta API যাচাই করা যায়নি: ' + String(err && err.message || err).slice(0, 160) };
  }
}

/**
 * One Meta Business "System User" token (made with expiry "Never") for all Pages: Facebook gives back each
 * assigned Page's own token, which also does not expire and does not depend on anyone's personal login.
 * The system token is kept so the Page tokens can be fetched again later (Setup → "Messenger token নতুন করে আনুন").
 * Never returns or logs a token.
 */
function msgrGraphGet_(path, token) {
  var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + path, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  var body = {};
  try { body = JSON.parse(res.getContentText() || '{}'); } catch (err) {}
  return { status: res.getResponseCode(), body: body };
}

function msgrPagesFromSystemToken_(token) {
  var me = msgrGraphGet_('me?fields=id,name', token);
  if (me.status !== 200 || me.body.error || !me.body.id) {
    return { ok: false, error: 'FACEBOOK_TOKEN_INVALID', message: String((me.body.error && me.body.error.message) || 'Facebook Token যাচাই করতে পারেনি।').slice(0, 220) };
  }
  if (Object.prototype.hasOwnProperty.call(MSGR_PAGES, String(me.body.id))) {
    return { ok: false, error: 'NOT_SYSTEM_TOKEN', message: 'এটা একটি Page-এর Token। এখানে Business Settings → System Users থেকে বানানো Token দিন, অথবা উপরের তালিকা থেকে সেই Page বেছে নিন।' };
  }
  var list = msgrGraphGet_('me/accounts?fields=id,name,access_token&limit=100', token);
  if (list.status !== 200 || list.body.error) {
    return { ok: false, error: 'PAGES_NOT_READABLE', message: 'Page-এর তালিকা পাওয়া যায়নি: ' + String((list.body.error && list.body.error.message) || list.status).slice(0, 200) };
  }
  var found = {};
  (list.body.data || []).forEach(function (p) { if (p && p.id && p.access_token) found[String(p.id)] = String(p.access_token); });
  var expires = '';
  var dbg = msgrGraphGet_('debug_token?input_token=' + encodeURIComponent(token), token);
  if (dbg.status === 200 && dbg.body.data) {
    var at = Number(dbg.body.data.expires_at || 0);
    expires = at > 0 ? Utilities.formatDate(new Date(at * 1000), 'Asia/Dhaka', 'yyyy-MM-dd') : 'never';
  }
  return { ok: true, pages: found, expires: expires };
}

function msgrStoreSystemPages_(token, found) {
  var props = PropertiesService.getScriptProperties();
  var saved = [], missing = [];
  Object.keys(MSGR_PAGES).forEach(function (pid) {
    if (found[pid]) { props.setProperty('MSGR_PAGE_TOKEN_' + pid, found[pid]); props.setProperty('MSGR_PAGE_SOURCE_' + pid, 'system'); saved.push(MSGR_PAGES[pid]); }
    else missing.push(MSGR_PAGES[pid]);
  });
  if (saved.length) props.setProperty('MSGR_SYSTEM_TOKEN', token);
  return { saved: saved, missing: missing };
}

function saveMessengerSystemToken_(token) {
  if (token.length < 20 || token.length > 5000 || /\s/.test(token)) {
    return { ok: false, error: 'INVALID_TOKEN_FORMAT', message: 'সম্পূর্ণ System User Token পেস্ট করুন; শুরু বা শেষে অতিরিক্ত ফাঁকা স্থান রাখবেন না।' };
  }
  try {
    var r = msgrPagesFromSystemToken_(token);
    if (!r.ok) return r;
    var s = msgrStoreSystemPages_(token, r.pages);
    if (!s.saved.length) {
      return { ok: false, error: 'NO_PAGES_ASSIGNED', message: 'Token ঠিক আছে, কিন্তু তালিকার কোনো Page এই System User-কে দেওয়া হয়নি। Business Settings → System Users → Assign assets থেকে Page-গুলো দিন (Full control)।' };
    }
    return { ok: true, pageId: 'system', saved: s.saved, missing: s.missing, expires: r.expires,
      message: 'System User Token থেকে ' + s.saved.length + 'টি Page-এর Token সংরক্ষণ হয়েছে: ' + s.saved.join(', ') + '।' +
        (s.missing.length ? ' পাওয়া যায়নি: ' + s.missing.join(', ') + '।' : '') +
        (r.expires === 'never' ? ' মেয়াদ: কখনো শেষ হবে না।' : r.expires ? ' মেয়াদ শেষ: ' + r.expires + ' — মেয়াদ "Never" দিয়ে নতুন Token বানান।' : '') };
  } catch (err) {
    return { ok: false, error: 'TOKEN_VERIFY_FAILED', message: 'Facebook-এর সঙ্গে যাচাই করা যায়নি: ' + String(err && err.message || err).slice(0, 160) };
  }
}

function msgrRefreshFromSystemToken_() {
  var token = PropertiesService.getScriptProperties().getProperty('MSGR_SYSTEM_TOKEN');
  if (!token) return 'System User Token বসানো নেই — Messenger Page Access Token অংশে "সব Page একসাথে" বেছে Token দিন।';
  var r = msgrPagesFromSystemToken_(token);
  if (!r.ok) return 'হয়নি — ' + r.message;
  var s = msgrStoreSystemPages_(token, r.pages);
  return 'নতুন করে আনা হয়েছে: ' + (s.saved.join(', ') || 'কোনো Page না') + (s.missing.length ? ' · পাওয়া যায়নি: ' + s.missing.join(', ') : '');
}

function runAdminSetupAction_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var name = String(param_(e, 'Action') || '');
  if (!Object.prototype.hasOwnProperty.call(SETUP_ACTIONS_, name)) return { ok: false, error: 'UNKNOWN_ACTION', message: 'অজানা কাজ।' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'BUSY', message: 'অন্য একটি সেটআপ চলছে, একটু পরে আবার চাপুন।' };
  try {
    return { ok: true, action: name, message: SETUP_ACTIONS_[name]() };
  } catch (err) {
    return { ok: false, error: 'ACTION_FAILED', message: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}


/**
 * Apps Script GITHUB_TOKEN (used when the fast Cloudflare save is unavailable): checks it against GitHub and
 * reads its expiry from the "github-authentication-token-expiration" response header (absent = no expiry).
 */
function setupGithubConnection_(props) {
  if (props.getProperty('GITHUB_APP_PRIVATE_KEY')) {
    var appLabel = 'প্রোডাক্ট সেভ — Apps Script (বিকল্প পথ) · GitHub App';
    try {
      ghAppTokenFromKey_(props.getProperty('GITHUB_APP_PRIVATE_KEY'), true);
      return { id: 'publisher', label: appLabel, ok: true, detail: 'ঠিক আছে · GitHub App — টোকেন নিজে থেকে নবায়ন হয়, কখনো বদলাতে হবে না' };
    } catch (appErr) {
      if (!props.getProperty('GITHUB_TOKEN')) return { id: 'publisher', label: appLabel, ok: false, help: 'GitHub App key কাজ করছে না (' + String(appErr && appErr.message).slice(0, 40) + ')। Setup-এ নতুন .pem দিন।' };
    }
  }
  var label = 'প্রোডাক্ট সেভ — Apps Script GITHUB_TOKEN (বিকল্প পথ)';
  var token = props.getProperty('GITHUB_TOKEN');
  if (!token) return { id: 'publisher', label: label, ok: false, help: 'Apps Script → Project Settings → Script Properties-এ GITHUB_TOKEN বসান।' };
  try {
    var res = UrlFetchApp.fetch('https://api.github.com/repos/muslim-abaya-landingpage/Luxury-Dress-BD', {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'MuslimAbaya-Setup' }, muteHttpExceptions: true });
    var code = res.getResponseCode();
    if (code === 401) return { id: 'publisher', label: label, ok: false, help: 'টোকেন কাজ করছে না (মেয়াদ শেষ বা মুছে ফেলা)। নতুন টোকেন বানিয়ে Script Properties-এ GITHUB_TOKEN বদলান।' };
    if (code < 200 || code >= 300) return { id: 'publisher', label: label, ok: false, partial: true, help: 'GitHub উত্তর দিয়েছে ' + code + '। টোকেনে Luxury-Dress-BD রিপো ও Contents: Read and write আছে কিনা দেখুন।' };
    var headers = res.getAllHeaders(), exp = '';
    Object.keys(headers).forEach(function (k) { if (k.toLowerCase() === 'github-authentication-token-expiration') exp = String(headers[k]); });
    if (!exp) return { id: 'publisher', label: label, ok: true, detail: 'ঠিক আছে · মেয়াদ নেই (No expiration)' };
    var when = new Date(exp.replace(' UTC', 'Z').replace(/^(\d{4}-\d\d-\d\d) /, '$1T'));
    var days = isNaN(when) ? null : Math.floor((when.getTime() - Date.now()) / 86400000);
    var date = isNaN(when) ? exp : Utilities.formatDate(when, 'Asia/Dhaka', 'yyyy-MM-dd');
    if (days !== null && days < 0) return { id: 'publisher', label: label, ok: false, help: 'মেয়াদ শেষ হয়েছে ' + date + '। নতুন টোকেন বানিয়ে বদলান।' };
    if (days !== null && days <= 14) return { id: 'publisher', label: label, ok: false, partial: true, help: 'মেয়াদ শেষ হবে ' + date + ' (' + days + ' দিন বাকি)। এখনই নতুন টোকেন বানিয়ে বদলান।' };
    return { id: 'publisher', label: label, ok: true, detail: 'ঠিক আছে · মেয়াদ শেষ ' + date };
  } catch (e) {
    return { id: 'publisher', label: label, ok: false, partial: true, help: 'GitHub-এ যাচাই করা যায়নি: ' + String(e.message || e).slice(0, 80) };
  }
}

// ================= Courier charge suggestion (Admin → Order) =================
// A per-district rate table the owner fills in once, from the rates their own
// Pathao/RedX accounts actually quote. Never invented numbers — if a courier's
// rate is blank, that courier is simply not shown as a suggestion.
var COURIER_RATES_PROP_ = 'COURIER_RATES_JSON';
var COURIER_RATES_DEFAULT_ = { steadfastInside: 80, steadfastOutside: 150, pathaoInside: '', pathaoOutside: '', redxInside: '', redxOutside: '' };

function getAdminCourierRates_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var raw = PropertiesService.getScriptProperties().getProperty(COURIER_RATES_PROP_);
  var rates = COURIER_RATES_DEFAULT_;
  if (raw) {
    try { rates = Object.assign({}, COURIER_RATES_DEFAULT_, JSON.parse(raw)); } catch (err) {}
  }
  return { ok: true, rates: rates };
}

function saveAdminCourierRates_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var rates = {};
  ['steadfastInside', 'steadfastOutside', 'pathaoInside', 'pathaoOutside', 'redxInside', 'redxOutside'].forEach(function (k) {
    var raw = String(param_(e, k) || '').trim();
    if (!raw) { rates[k] = ''; return; }
    var n = Number(raw);
    rates[k] = (isFinite(n) && n >= 0 && n <= 2000) ? n : '';
  });
  PropertiesService.getScriptProperties().setProperty(COURIER_RATES_PROP_, JSON.stringify(rates));
  return { ok: true, rates: rates };
}

// ================= Courier charge zones (district-based) =================
// The reference admin panel lets the owner define named delivery-charge zones,
// each covering a pick of districts with its own flat fee (e.g. "ঢাকার ভিতরে" ৳70,
// "চট্টগ্রাম সিটি" ৳100, "দূরবর্তী জেলা" ৳150). This replaces the single
// inside/outside-Dhaka split with as many zones as the owner wants, while the
// flat per-courier rates above still work as a fallback when no zone matches.
var COURIER_ZONES_PROP_ = 'COURIER_ZONES_JSON';
var COURIER_ZONES_MAX_ = 30;
var COURIER_ZONES_MAX_DISTRICTS_ = 80;

function getAdminCourierZones_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var raw = PropertiesService.getScriptProperties().getProperty(COURIER_ZONES_PROP_);
  var zones = [];
  if (raw) {
    try { zones = JSON.parse(raw); if (!Array.isArray(zones)) zones = []; } catch (err) { zones = []; }
  }
  return { ok: true, zones: zones };
}

function saveAdminCourierZones_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var raw = String(param_(e, 'ZonesJson') || '[]');
  var input;
  try { input = JSON.parse(raw); } catch (err) { return { ok: false, error: 'BAD_INPUT', message: 'জোনের তথ্য পড়া যায়নি।' }; }
  if (!Array.isArray(input)) return { ok: false, error: 'BAD_INPUT', message: 'জোনের তথ্য পড়া যায়নি।' };
  if (input.length > COURIER_ZONES_MAX_) return { ok: false, error: 'TOO_MANY_ZONES', message: 'সর্বোচ্চ ' + COURIER_ZONES_MAX_ + 'টি জোন রাখা যাবে।' };
  var zones = [];
  for (var i = 0; i < input.length; i++) {
    var z = input[i] || {};
    var name = String(z.name || '').trim().slice(0, 60);
    if (!name) continue;
    var feeRaw = String(z.fee == null ? '' : z.fee).trim();
    var fee = '';
    if (feeRaw) {
      var n = Number(feeRaw);
      fee = (isFinite(n) && n >= 0 && n <= 2000) ? n : '';
    }
    var districts = Array.isArray(z.districts) ? z.districts : [];
    districts = districts.map(function (d) { return String(d || '').trim().slice(0, 40); }).filter(function (d) { return !!d; });
    districts = districts.slice(0, COURIER_ZONES_MAX_DISTRICTS_);
    // de-dupe while preserving order
    var seen = {};
    districts = districts.filter(function (d) { if (seen[d]) return false; seen[d] = true; return true; });
    zones.push({ name: name, fee: fee, districts: districts });
  }
  PropertiesService.getScriptProperties().setProperty(COURIER_ZONES_PROP_, JSON.stringify(zones));
  return { ok: true, zones: zones };
}

// Looks up the fee for a given district from the saved zones. Returns null if
// no zone is configured or none matches — callers should fall back to the
// flat inside/outside rates in that case, never invent a number.
function courierZoneFeeForDistrict_(district) {
  var raw = PropertiesService.getScriptProperties().getProperty(COURIER_ZONES_PROP_);
  if (!raw) return null;
  var zones;
  try { zones = JSON.parse(raw); } catch (err) { return null; }
  if (!Array.isArray(zones)) return null;
  var d = String(district || '').trim();
  if (!d) return null;
  for (var i = 0; i < zones.length; i++) {
    var z = zones[i];
    if (z && Array.isArray(z.districts) && z.districts.indexOf(d) !== -1 && z.fee !== '' && z.fee != null) {
      return { zone: z.name, fee: z.fee };
    }
  }
  return null;
}

// ================= Accounting: Expenses ledger =================
// Append-only, like Courier Settlements — a record once saved is never edited or
// deleted here (keeps the books honest). Income for a range is simply the
// delivered-sales figure Analytics v2 already computes (never re-derived here,
// so the two numbers can never drift apart).
var EXPENSE_CATEGORIES_ = ['Ad/Marketing', 'Salary', 'Rent', 'Packaging', 'Courier/Shipping', 'Utility', 'Other'];

function admExpenseSheet_() {
  return ensureSheet_('Expenses', ['Expense ID', 'Date', 'Category', 'Amount', 'Note', 'Recorded By', 'Recorded At']);
}

function admExpenseRows_() {
  var sheet = admExpenseSheet_();
  var last = sheet.getLastRow();
  return last >= 2 ? sheet.getRange(2, 1, last - 1, 7).getValues() : [];
}

function listAdminExpenses_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var range = String(param_(e, 'Range') || '30d').trim().toLowerCase();
  var fromStr = String(param_(e, 'From') || '').trim();
  var toStr = String(param_(e, 'To') || '').trim();
  var bounds = bdRangeBounds_(range, fromStr, toStr);
  if (bounds.ok === false) return bounds;
  var rows = admExpenseRows_();
  var list = [];
  var total = 0;
  rows.forEach(function (r) {
    var dateKey = String(r[1] || '').trim();
    if (range !== 'all') {
      if (!dateKey || dateKey < bounds.fromKey || dateKey > bounds.toKey) return;
    }
    var amount = admNum_(r[3]);
    total += amount;
    list.push({
      id: String(r[0] || ''), date: dateKey, category: String(r[2] || ''),
      amount: amount, note: String(r[4] || ''), recordedBy: String(r[5] || ''),
      recordedAt: formatCell_(r[6])
    });
  });
  list.reverse();
  return { ok: true, expenses: list, total: Math.round(total * 100) / 100, categories: EXPENSE_CATEGORIES_, range: range, from: bounds.fromKey, to: bounds.toKey };
}

function saveAdminExpense_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var date = String(param_(e, 'Date') || '').trim();
  if (!date) date = Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'INVALID_DATE', message: 'তারিখ YYYY-MM-DD ফরম্যাটে দিন।' };
  var category = admCellText_(param_(e, 'Category') || 'Other', 40).trim() || 'Other';
  var amount;
  try { amount = admMoneyParam_(e, 'Amount', NaN); } catch (amtErr) { return { ok: false, error: 'INVALID_AMOUNT', message: 'সঠিক পরিমাণ দিন।' }; }
  if (!(amount > 0)) return { ok: false, error: 'INVALID_AMOUNT', message: 'খরচের পরিমাণ শূন্যের বেশি হতে হবে।' };
  var note = admCellText_(param_(e, 'Note'), 240);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = admExpenseSheet_();
    var id = 'EXP-' + Utilities.getUuid().replace(/-/g, '').slice(0, 14).toUpperCase();
    var actor = admCellText_(v.email || v.name || 'admin', 100);
    appendRow_(sheet, [id, date, category, amount, note, actor, new Date()]);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

// Net balance for a range: Analytics v2's delivered-sales figure (realized
// revenue only — pending/unshipped orders are not counted as income) minus
// expenses recorded in the same range.
function getAdminAccountingSummary_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var analytics = getAdminAnalyticsV2_(e);
  if (!analytics.ok) return analytics;
  var expenseRes = listAdminExpenses_(e);
  if (!expenseRes.ok) return expenseRes;
  var income = Math.round((analytics.summary.deliveredSalesValue || 0) * 100) / 100;
  var expense = expenseRes.total;
  return {
    ok: true, range: expenseRes.range, from: expenseRes.from, to: expenseRes.to,
    income: income, expense: expense, net: Math.round((income - expense) * 100) / 100,
    expenses: expenseRes.expenses, categories: expenseRes.categories
  };
}

// ================= SMS gateway =================
// Off until the owner saves a gateway, its API key and turns the switch on: every SMS costs money.
// Two gateways are known: Alpha SMS (sms.net.bd) and BulkSMSBD. The key never goes back to a browser.
var SMS_SETTINGS_PROP_ = 'SMS_GATEWAY_SETTINGS_JSON';
var SMS_ORDER_TEXT_ = 'Muslim Abaya: We received your order {order}. Total Tk {total}. We will call you to confirm. Thank you.';
var SMS_SETTINGS_DEFAULT_ = { enabled: false, provider: '', apiKey: '', senderId: '', apiUrl: '', confirmOrders: false, orderText: SMS_ORDER_TEXT_, dailyLimit: 100 };

function smsSettings_() {
  var raw = PropertiesService.getScriptProperties().getProperty(SMS_SETTINGS_PROP_);
  if (raw) {
    try { return Object.assign({}, SMS_SETTINGS_DEFAULT_, JSON.parse(raw)); } catch (err) {}
  }
  return Object.assign({}, SMS_SETTINGS_DEFAULT_);
}

function smsGateway_(s) {
  if (/alpha|sms\.net\.bd/i.test(s.provider)) return 'alpha';
  return /bulk\s*sms\s*bd/i.test(s.provider) ? 'bulksmsbd' : '';
}

/** Why nothing can be sent now, or '' when the gateway is ready. */
function smsProblem_(s) {
  if (!smsGateway_(s)) return 'গেটওয়ে বাছুন (Alpha SMS বা BulkSMSBD)।';
  if (!s.apiKey) return 'API Key বসানো নেই।';
  if (smsGateway_(s) === 'bulksmsbd' && !s.senderId) return 'BulkSMSBD-তে Sender ID লাগে।';
  return s.enabled ? '' : 'SMS পাঠানো বন্ধ আছে।';
}

function smsMasked_(s) {
  var masked = Object.assign({}, s, { gateway: smsGateway_(s) });
  if (masked.apiKey) masked.apiKeyHint = '•••' + String(masked.apiKey).slice(-4);
  delete masked.apiKey;
  return masked;
}

function smsDay_() { return Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd'); }
function smsSentToday_() {
  var saved = String(PropertiesService.getScriptProperties().getProperty('SMS_SENT_TODAY') || '').split('|');
  return saved[0] === smsDay_() ? Number(saved[1]) || 0 : 0;
}

function smsPhone_(phone) {
  var d = String(phone || '').replace(/\D/g, '').replace(/^88/, '');
  return /^01[3-9]\d{8}$/.test(d) ? '88' + d : '';
}

function smsText_(text, o) {
  return String(text || '').replace(/\{name\}/g, String(o.name || '')).replace(/\{order\}/g, String(o.orderId || '')).replace(/\{total\}/g, String(o.total == null ? '' : o.total)).trim().slice(0, 600);
}

function smsFetch_(url, payload) {
  var res = UrlFetchApp.fetch(url, { method: 'post', payload: payload, muteHttpExceptions: true });
  try { return JSON.parse(res.getContentText()); } catch (err) { return { bad: true, http: res.getResponseCode() }; }
}

function smsBalance_(s) {
  try {
    if (smsGateway_(s) === 'alpha') {
      var a = smsFetch_('https://api.sms.net.bd/user/balance/', { api_key: s.apiKey });
      return Number(a.error) === 0 && a.data ? { ok: true, balance: Number(a.data.balance) } : { ok: false, message: String(a.msg || 'ব্যালেন্স আনা যায়নি').slice(0, 160) };
    }
    var b = smsFetch_('http://bulksmsbd.net/api/getBalanceApi', { api_key: s.apiKey });
    return isFinite(Number(b.balance)) && b.balance != null ? { ok: true, balance: Number(b.balance) } : { ok: false, message: String(b.error_message || b.message || 'ব্যালেন্স আনা যায়নি').slice(0, 160) };
  } catch (err) { return { ok: false, message: 'গেটওয়ে সাড়া দেয়নি।' }; }
}

/** Sends one SMS and writes it to the "SMS Log" tab. Never throws. */
function smsSend_(phone, text, kind, orderId) {
  var s = smsSettings_(), to = smsPhone_(phone), problem = smsProblem_(s);
  if (problem) return { ok: false, error: 'SMS_NOT_READY', message: problem };
  if (!to) return { ok: false, error: 'INVALID_PHONE', message: 'মোবাইল নম্বর সঠিক নয়।' };
  if (!text) return { ok: false, error: 'EMPTY', message: 'মেসেজ খালি।' };
  var used = smsSentToday_();
  if (used >= s.dailyLimit) return { ok: false, error: 'DAILY_LIMIT', message: 'আজকের সীমা (' + s.dailyLimit + 'টি) শেষ।' };
  // Counted before sending, so a slow or unclear answer can never let the limit be passed.
  PropertiesService.getScriptProperties().setProperty('SMS_SENT_TODAY', smsDay_() + '|' + (used + 1));
  var out;
  try {
    if (smsGateway_(s) === 'alpha') {
      var pay = { api_key: s.apiKey, msg: text, to: to };
      if (s.senderId) pay.sender_id = s.senderId;
      var a = smsFetch_('https://api.sms.net.bd/sendsms', pay);
      out = Number(a.error) === 0 && !a.bad ? { ok: true } : { ok: false, error: 'GATEWAY_' + (a.error == null ? 'HTTP_' + a.http : a.error), message: String(a.msg || 'গেটওয়ে গ্রহণ করেনি') };
    } else {
      var b = smsFetch_('http://bulksmsbd.net/api/smsapi', { api_key: s.apiKey, type: /[^\x00-\x7f]/.test(text) ? 'unicode' : 'text', number: to, senderid: s.senderId, message: text });
      out = Number(b.response_code) === 202 ? { ok: true } : { ok: false, error: 'GATEWAY_' + (b.response_code || 'HTTP_' + b.http), message: String(b.error_message || 'গেটওয়ে গ্রহণ করেনি') };
    }
  } catch (err) { out = { ok: false, error: 'GATEWAY_UNREACHABLE', message: 'গেটওয়ে সাড়া দেয়নি। SMS গেছে কি না নিশ্চিত নয়।' }; }
  if (out.message) out.message = out.message.split(s.apiKey).join('•••').slice(0, 200);
  try {
    appendRow_(ensureSheet_('SMS Log', ['Time', 'Phone', 'Kind', 'OrderId', 'Status', 'Text']),
      [Utilities.formatDate(new Date(), 'GMT+6', 'dd-MM-yyyy HH:mm:ss'), to.slice(2), kind, orderId || '', out.ok ? 'Sent' : 'Failed: ' + out.error, text]);
  } catch (logErr) {}
  return out;
}

/** After a website order, when the owner has turned it on: at most one SMS per number in 6 hours. */
function smsOrderReceived_(o) {
  var s = smsSettings_();
  if (!s.confirmOrders || smsProblem_(s)) return;
  var cache = CacheService.getScriptCache(), key = 'sms_order_' + smsPhone_(o.phone);
  if (cache.get(key)) return;
  cache.put(key, '1', 21600);
  smsSend_(o.phone, smsText_(s.orderText, o), 'order', o.orderId);
}

/** Send SMS page and the Orders page: up to 25 people a call, each request ID only once. */
function adminSmsSend_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var problem = smsProblem_(smsSettings_());
  if (problem) return { ok: false, error: 'SMS_NOT_READY', message: problem };
  var people;
  try { people = JSON.parse(String(param_(e, 'People') || '[]')); } catch (err) { people = null; }
  if (!Array.isArray(people) || !people.length || people.length > 25) return { ok: false, error: 'INVALID_PEOPLE', message: 'একবারে ১–২৫টি নম্বর দিন।' };
  var text = String(param_(e, 'Text') || '').trim();
  if (!text) return { ok: false, error: 'EMPTY', message: 'মেসেজ লিখুন।' };
  var id = String(param_(e, 'RequestId') || '');
  if (!/^[A-Za-z0-9-]{8,60}$/.test(id)) return { ok: false, error: 'NO_REQUEST_ID', message: 'পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache();
    if (cache.get('sms_req_' + id)) return { ok: false, error: 'ALREADY_SENT', message: 'এই SMS একবার পাঠানো হয়েছে।' };
    cache.put('sms_req_' + id, '1', 21600);
    var results = people.map(function (p) {
      p = p || {};
      var r = smsSend_(p.phone, smsText_(text, p), 'manual', String(p.orderId || '').slice(0, 40));
      return { phone: String(p.phone || '').slice(0, 20), ok: r.ok, message: r.message || '' };
    });
    return { ok: true, sent: results.filter(function (r) { return r.ok; }).length, results: results, today: smsSentToday_() };
  } finally { lock.releaseLock(); }
}

function getAdminSmsSettings_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var settings = smsSettings_(), problem = smsProblem_(settings);
  var out = { ok: true, settings: smsMasked_(settings), hasKey: !!settings.apiKey, ready: !problem, problem: problem };
  if (String(param_(e, 'Details') || '') !== '1') return out;
  out.today = smsSentToday_();
  if (settings.apiKey && smsGateway_(settings)) out.balance = smsBalance_(settings);
  var sheet = ensureSheet_('SMS Log', ['Time', 'Phone', 'Kind', 'OrderId', 'Status', 'Text']), last = sheet.getLastRow();
  out.log = last < 2 ? [] : sheet.getRange(Math.max(2, last - 19), 1, Math.min(20, last - 1), 6).getDisplayValues().reverse()
    .map(function (r) { return { time: r[0], phone: r[1], kind: r[2], orderId: r[3], status: r[4], text: r[5] }; });
  return out;
}

function saveAdminSmsSettings_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var current = smsSettings_();
  // A field that is not sent keeps its saved value; a blank ApiKey means "leave the stored key unchanged".
  var given = function (key) { var x = param_(e, key); return x != null; };
  var apiKeyRaw = param_(e, 'ApiKey');
  var limit = given('DailyLimit') ? Math.round(Number(param_(e, 'DailyLimit'))) : current.dailyLimit;
  if (!(limit >= 1 && limit <= 5000)) return { ok: false, error: 'INVALID_LIMIT', message: 'দিনের সীমা ১ থেকে ৫০০০-এর মধ্যে দিন।' };
  var settings = {
    enabled: String(param_(e, 'Enabled') || '').trim() === '1',
    provider: admCellText_(param_(e, 'Provider'), 40).trim(),
    apiKey: (apiKeyRaw == null || String(apiKeyRaw).trim() === '') ? current.apiKey : admCellText_(apiKeyRaw, 200).trim(),
    senderId: admCellText_(param_(e, 'SenderId'), 20).trim(),
    apiUrl: given('ApiUrl') ? admCellText_(param_(e, 'ApiUrl'), 200).trim() : current.apiUrl,
    confirmOrders: given('ConfirmOrders') ? String(param_(e, 'ConfirmOrders')) === '1' : current.confirmOrders,
    orderText: given('OrderText') ? (admCellText_(param_(e, 'OrderText'), 400).trim() || SMS_ORDER_TEXT_) : current.orderText,
    dailyLimit: limit
  };
  PropertiesService.getScriptProperties().setProperty(SMS_SETTINGS_PROP_, JSON.stringify(settings));
  var problem = smsProblem_(settings);
  return { ok: true, settings: smsMasked_(settings), hasKey: !!settings.apiKey, ready: !problem, problem: problem };
}
