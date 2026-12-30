/**
 * Admin → Tracking settings: health of the order-side ad tracking (Meta / TikTok Purchase sent from
 * this script), so the owner can see whether sales reach the ad accounts without opening the sheet.
 * Owner only. Tokens are never returned, only whether one is set and its first/last 4 characters.
 */

/** Meta result of one sale row, from its notes (column Q) and phone. */
function trackingRowMetaState_(notes, phone) {
  var n = String(notes || '');
  if (n.indexOf('META_PURCHASE_SENT') !== -1) return { state: 'sent' };
  if (isOwnTestPhone_(phone)) return { state: 'own' };
  var m = /CAPI_(?:FAIL|ERR):([A-Za-z0-9_.-]{1,40})/.exec(n);
  if (m) return { state: 'failed', code: m[1] };
  return { state: 'pending' };
}

function trackingRowTiktokState_(notes) {
  var n = String(notes || '');
  if (n.indexOf('TIKTOK_PURCHASE_SENT') !== -1) return 'sent';
  if (/TIKTOK_(FAIL|ERR):/.test(n)) return 'failed';
  return 'pending';
}

function trackingMask_(token) {
  var t = String(token || '');
  return t.length > 8 ? t.slice(0, 4) + '…' + t.slice(-4) : (t ? '****' : '');
}

/** Last-30-day sale counts (Confirmed or later) and whether each Purchase reached Meta. No auth: callers check. */
function trackingStats_() {
  var out = { last30: { sales: 0, metaSent: 0, metaFailed: 0, metaPending: 0, metaHeld: 0, own: 0, tiktokSent: 0, lastError: '' }, recent: [], failedIds: [], pendingIds: [], heldIds: [] };
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return out;
  var last = lastOnlineOrderDataRow_(sheet);
  if (last < 2) return out;
  var rows = readOnlineOrderRows_(sheet, 2, last - 1, 39);
  var logMap = trackingPurchaseLogMap_();
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    var orderId = String(r[8] || '').trim();
    if (!scOrderIdIsRecent_(orderId, 30)) continue;
    if (!isPurchaseStatus_(String(r[9] || '').toLowerCase().trim())) continue;
    var st = trackingRowMetaState_(r[16], r[2]);
    if (st.state === 'pending' && orderNeedsCallCheck_(r[38], r[16], r[9])) st = { state: 'held' };
    out.last30.sales++;
    if (st.state === 'sent') out.last30.metaSent++;
    else if (st.state === 'own') out.last30.own++;
    else if (st.state === 'failed') { out.last30.metaFailed++; out.failedIds.push(orderId); if (!out.last30.lastError) out.last30.lastError = st.code; }
    else if (st.state === 'held') { out.last30.metaHeld++; out.heldIds.push(orderId); }
    else { out.last30.metaPending++; out.pendingIds.push(orderId); }
    if (trackingRowTiktokState_(r[16]) === 'sent') out.last30.tiktokSent++;
    if (out.recent.length < 12) {
      var lg = logMap[orderId] || {};
      out.recent.push({ orderId: orderId, status: String(r[9] || ''), meta: st.state, code: st.code || '', tiktok: trackingRowTiktokState_(r[16]),
        via: lg.via || '', sentAt: lg.at || '', trace: lg.trace || '', test: !!lg.test });
    }
  }
  return out;
}

function adminTrackingStatus_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;

  // The alert is on by default: switch it on the first time the owner opens the page.
  try { trackingEnsureAlertTrigger_(); } catch (err) {}
  var meta = getFacebookCapiConfig_();
  var tt = getTikTokCapiConfig_();
  var stats = trackingStats_();
  var test = trackingTestCode_();
  return {
    ok: true,
    metaOn: !metaTrackingOff_(),
    meta: { pixelId: meta.pixelId || '', tokenSet: !!meta.accessToken, tokenMask: trackingMask_(meta.accessToken) },
    tiktok: { pixelCode: tt.pixelCode || '', tokenSet: !!tt.accessToken },
    ownPhones: trackingOwnPhones_(),
    test: test ? { code: test.code, until: test.until } : null,
    alert: trackingAlertInfo_(),
    last30: stats.last30,
    recent: stats.recent
  };
}

/** Sends one test event (Events Manager → Test events only) with the saved token. */
function adminTrackingTokenCheck_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var cfg = getFacebookCapiConfig_();
  if (!cfg.accessToken) return { ok: false, error: 'NO_TOKEN', message: 'Meta Conversions API টোকেন সেট করা নেই।' };
  var check = metaCapiTokenCheck_(cfg.accessToken, cfg.pixelId);
  return check.ok ? { ok: true, message: 'টোকেন কাজ করছে।' } : { ok: false, error: 'TOKEN_REFUSED', message: check.message };
}

/** Re-sends Purchases of the last 6 days that Meta refused (once each). */
function adminTrackingRetry_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var r = retryRefusedMetaPurchases_();
  return { ok: true, sent: r.sent, failed: r.failed };
}

function trackingOwnPhones_() {
  var list = '';
  try { list = String(PropertiesService.getScriptProperties().getProperty('OWN_PHONES') || ''); } catch (e) {}
  if (!list) list = '01551642683';
  return list.split(/[,\s]+/).filter(function (p) { return !!p; });
}

/** Owner's own numbers: orders from these never go to Meta/TikTok (isOwnTestPhone_). */
function adminTrackingOwnPhonesSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var raw = String(param_(e, 'Phones') || '');
  var seen = {}, list = [];
  raw.split(/[,\s]+/).forEach(function (p) {
    var d = String(p).replace(/\D/g, '');
    if (d.indexOf('880') === 0) d = '0' + d.slice(3);
    if (/^01[3-9]\d{8}$/.test(d) && !seen[d]) { seen[d] = 1; list.push(d); }
  });
  if (list.length > 10) return { ok: false, error: 'TOO_MANY', message: 'সর্বোচ্চ ১০টি নম্বর।' };
  if (!list.length) return { ok: false, error: 'EMPTY', message: 'অন্তত একটি সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।' };
  PropertiesService.getScriptProperties().setProperty('OWN_PHONES', list.join(','));
  return { ok: true, ownPhones: list };
}

// ---------------- Pixel and Test Event Code chosen on the admin page ----------------
var TRACKING_TEST_CODE_MS_ = 2 * 60 * 60 * 1000;

function trackingTestCode_() {
  try {
    var v = JSON.parse(String(PropertiesService.getScriptProperties().getProperty('META_TEST_CODE_ADMIN') || 'null'));
    var code = String((v && v.code) || '').trim();
    var until = Number(v && v.until) || 0;
    return /^[A-Za-z0-9_-]{3,40}$/.test(code) && until > Date.now() ? { code: code, until: until } : null;
  } catch (e) { return null; }
}
/** Active owner Test Event Code, or ''. Used only for the owner's own-number test orders. */
function trackingActiveTestCode_() {
  var t = trackingTestCode_();
  return t ? t.code : '';
}

/** Saves the Meta Pixel ID that order Purchases go to (same as the website's), the Test Event Code, the on/off
 *  switch and/or a new Conversions API token. A token is saved only when Meta accepts it and is never returned. */
function adminTrackingConfigSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  // The switch and the token stop or redirect the shop's sales data: owner only, as in the Worker.
  if (param_(e, 'MetaTracking') || param_(e, 'MetaToken')) { var denied = requireOwnerAdmin_(v); if (denied) return denied; }
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var props = PropertiesService.getScriptProperties();
  var pixel = String(param_(e, 'MetaPixel') || '').trim();
  var testAction = String(param_(e, 'TestAction') || '');   // 'on' (with TestCode) | 'off' | '' = leave as is
  if (pixel) {
    if (!/^\d{10,20}$/.test(pixel)) return { ok: false, error: 'INVALID_PIXEL', message: 'Pixel ID শুধু ১০–২০টি সংখ্যা হবে।' };
    props.setProperty('META_PIXEL_ID_ADMIN', pixel);
  }
  if (testAction === 'off') props.deleteProperty('META_TEST_CODE_ADMIN');
  else if (testAction === 'on') {
    var code = String(param_(e, 'TestCode') || '').trim();
    if (!code) return { ok: false, error: 'INVALID_TEST_CODE', message: 'Test Event Code দিন (যেমন TEST12345)।' };
    else if (!/^[A-Za-z0-9_-]{3,40}$/.test(code)) return { ok: false, error: 'INVALID_TEST_CODE', message: 'Test Event Code সঠিক নয় (যেমন TEST12345)।' };
    else props.setProperty('META_TEST_CODE_ADMIN', JSON.stringify({ code: code, until: Date.now() + TRACKING_TEST_CODE_MS_ }));
  }
  var tracking = String(param_(e, 'MetaTracking') || '');   // 'on' | 'off' | '' = leave as is
  if (tracking === 'off') props.setProperty('META_TRACKING', 'off');
  else if (tracking === 'on') props.deleteProperty('META_TRACKING');
  var token = String(param_(e, 'MetaToken') || '').replace(/\s+/g, '');
  if (token) {
    if (!/^[A-Za-z0-9_|.-]{50,1000}$/.test(token)) return { ok: false, error: 'INVALID_TOKEN_FORMAT', message: 'টোকেনটা পুরো আসেনি। আবার কপি করে চেষ্টা করুন।' };
    var check = metaCapiTokenCheck_(token, getFacebookCapiConfig_().pixelId);
    if (!check.ok) return { ok: false, error: 'TOKEN_REFUSED', message: String(check.message || '').split(token).join('…') };
    props.setProperty('FB_ACCESS_TOKEN', token);
    if (!metaTrackingOff_()) { try { retryRefusedMetaPurchases_(); } catch (retryErr) {} }
  }
  var ttPixel = String(param_(e, 'TiktokPixel') || '').trim();
  if (ttPixel) {
    if (!/^[A-Za-z0-9]{10,40}$/.test(ttPixel)) return { ok: false, error: 'INVALID_PIXEL', message: 'TikTok Pixel ID ঠিক নয়।' };
    props.setProperty('TIKTOK_PIXEL_ID', ttPixel);
  }
  var ttToken = String(param_(e, 'TiktokToken') || '').replace(/\s+/g, '');
  if (ttToken) {
    if (!/^[A-Za-z0-9_|.-]{20,1000}$/.test(ttToken)) return { ok: false, error: 'INVALID_TOKEN_FORMAT', message: 'টোকেনটা পুরো আসেনি। আবার কপি করে চেষ্টা করুন।' };
    props.setProperty('TIKTOK_ACCESS_TOKEN', ttToken);
  }
  var test = trackingTestCode_();
  return { ok: true, tiktokTokenSaved: !!ttToken, pixelId: getFacebookCapiConfig_().pixelId, metaOn: !metaTrackingOff_(), tokenSaved: !!token, test: test ? { code: test.code, until: test.until } : null };
}

// ---------------- Automatic alert when sales stop reaching Meta ----------------
var TRACKING_ALERT_HANDLER_ = 'trackingHealthCheck';

function trackingAlertTriggerOn_() {
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === TRACKING_ALERT_HANDLER_; });
}
function trackingEnsureAlertTrigger_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('TRACKING_ALERT_DISABLED') === '1' || trackingAlertTriggerOn_()) return;
  ScriptApp.newTrigger(TRACKING_ALERT_HANDLER_).timeBased().everyHours(6).create();
}
function trackingAlertInfo_() {
  var props = PropertiesService.getScriptProperties();
  var on = false;
  try { on = trackingAlertTriggerOn_(); } catch (e) {}
  var to = [];
  try {
    var configured = props.getProperty('NOTIFICATION_ALERT_EMAIL') || '';
    if (configured) to.push(configured);
    if (typeof getAdminNotifyEmails_ === 'function') to = to.concat(getAdminNotifyEmails_());
    to = to.filter(function (m, i, l) { return m && l.indexOf(m) === i; });
  } catch (e) {}
  return { on: on, every: '6h', to: to, lastCheck: props.getProperty('TRACKING_ALERT_LAST_CHECK') || '', lastProblem: props.getProperty('TRACKING_ALERT_LAST_SIG') || '' };
}

/** Owner turns the alert on (On=1) or off (On=0), or runs a check now (Run=1). */
function adminTrackingAlert_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var props = PropertiesService.getScriptProperties();
  var on = String(param_(e, 'On') || '');
  if (on === '0') {
    props.setProperty('TRACKING_ALERT_DISABLED', '1');
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === TRACKING_ALERT_HANDLER_) ScriptApp.deleteTrigger(t); });
  } else if (on === '1') {
    props.deleteProperty('TRACKING_ALERT_DISABLED');
    trackingEnsureAlertTrigger_();
  }
  var out = { ok: true, alert: trackingAlertInfo_() };
  if (String(param_(e, 'Run') || '') === '1') { out.check = trackingHealthCheck(); out.alert = trackingAlertInfo_(); }
  return out;
}

/** Problems found now, as short Bangla lines; [] when all is well. Retries refused sales first. */
function trackingFindProblems_() {
  var problems = [];
  var cfg = getFacebookCapiConfig_();
  var tokenOk = false;
  if (!cfg.accessToken) problems.push('Meta Conversions API টোকেন সেট করা নেই — কোনো বিক্রি Meta-তে যাচ্ছে না।');
  else {
    var check = metaCapiTokenCheck_(cfg.accessToken, cfg.pixelId);
    tokenOk = !!check.ok;
    if (!tokenOk) problems.push('Meta টোকেন কাজ করছে না: ' + (check.message || 'অজানা কারণ') + '। Meta Pixel Settings পাতা থেকে নতুন টোকেন বসান।');
  }
  var stats = trackingStats_();
  if (tokenOk && stats.last30.metaFailed) {
    try { retryRefusedMetaPurchases_(); } catch (err) {}
    stats = trackingStats_();
  }
  if (stats.last30.metaFailed) {
    problems.push(stats.last30.metaFailed + 'টি বিক্রি Meta নেয়নি (কারণ: ' + (stats.last30.lastError || 'অজানা') + '): ' + stats.failedIds.slice(0, 10).join(', '));
  }
  if (stats.last30.metaPending) {
    problems.push(stats.last30.metaPending + 'টি Confirmed বিক্রি এখনো Meta-তে যায়নি: ' + stats.pendingIds.slice(0, 10).join(', '));
  }
  if (stats.last30.metaHeld) {
    problems.push(stats.last30.metaHeld + 'টি Confirmed অর্ডারে গ্রাহককে কল করে যাচাই বাকি, তাই Meta-তে পাঠানো হয়নি: ' + stats.heldIds.slice(0, 10).join(', ') + ' (অ্যাডমিনে অর্ডারটি খুলে Save চাপুন)');
  }
  return problems;
}

/** Time-trigger handler (every 6 hours). Emails/Telegrams the admins when a problem appears, again at most once
 *  a day while it lasts, and once when it is fixed. */
function trackingHealthCheck() {
  var props = PropertiesService.getScriptProperties();
  // Switched off by the owner: unsent sales are expected, so no alert.
  if (metaTrackingOff_()) { props.setProperty('TRACKING_ALERT_LAST_CHECK', new Date().toISOString()); return { ok: true, off: true, problems: [], notified: '' }; }
  var problems = trackingFindProblems_();
  var now = Date.now();
  var sig = problems.join('\n');
  var lastSig = props.getProperty('TRACKING_ALERT_LAST_SIG') || '';
  var lastSent = Number(props.getProperty('TRACKING_ALERT_LAST_SENT') || 0);
  props.setProperty('TRACKING_ALERT_LAST_CHECK', new Date(now).toISOString());
  var sent = '';
  var page = 'https://muslimabaya.com/admin-tracking-settings';
  if (problems.length && (sig !== lastSig || now - lastSent > 24 * 60 * 60 * 1000)) {
    trackingNotify_('⚠️ বিক্রির তথ্য Meta-তে যাচ্ছে না — Muslim Abaya',
      'বিজ্ঞাপনের ট্র্যাকিংয়ে সমস্যা পাওয়া গেছে:\n\n- ' + problems.join('\n- ') + '\n\nবিস্তারিত ও "টোকেন পরীক্ষা": ' + page);
    props.setProperty('TRACKING_ALERT_LAST_SENT', String(now));
    sent = 'PROBLEM';
  } else if (!problems.length && lastSig) {
    trackingNotify_('✅ বিক্রির তথ্য আবার Meta-তে যাচ্ছে — Muslim Abaya', 'আগের ট্র্যাকিং সমস্যাটি আর নেই।\n\n' + page);
    sent = 'RECOVERED';
  }
  if (problems.length) props.setProperty('TRACKING_ALERT_LAST_SIG', sig); else props.deleteProperty('TRACKING_ALERT_LAST_SIG');
  return { ok: !problems.length, problems: problems, notified: sent };
}

function trackingNotify_(subject, body) {
  if (typeof monitorNotify_ === 'function') return monitorNotify_(subject, body);
  if (typeof sendAdminAndTelegramNotification_ === 'function') return sendAdminAndTelegramNotification_(subject, subject + '\n\n' + body);
}

// ---------------- Receipt of every Purchase sent to Meta ----------------
// One row per send in the sheet "Meta Purchase Log": what Meta answered (events_received, fbtrace_id —
// the ID Meta support asks for), which pixel, and how it was sent (website / WhatsApp ad / other),
// so "sent but not in Events Manager" can be traced instead of guessed.
var TRACKING_PURCHASE_LOG_ = 'Meta Purchase Log';

function trackingLogMetaPurchase_(orderId, eventId, total, res) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(TRACKING_PURCHASE_LOG_);
    if (!sh) {
      sh = ss.insertSheet(TRACKING_PURCHASE_LOG_);
      sh.getRange(1, 1, 1, 10).setValues([['Time', 'Order ID', 'Event ID', 'Pixel', 'Sent as', 'Value', 'Result', 'Events received', 'Meta fbtrace_id', 'Test']]);
      sh.setFrozenRows(1);
    }
    res = res || {};
    sh.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm:ss'),
      String(orderId || ''), String(eventId || ''), "'" + String(res.pixelId || ''),
      String(res.actionSource || ''), String(total || ''), res.ok ? 'OK' : String(res.code || 'FAILED'),
      String(res.eventsReceived == null ? '' : res.eventsReceived), String(res.fbtraceId || ''), res.test ? 'TEST' : ''
    ]);
    var extra = sh.getLastRow() - 1 - 2000;   // keep the newest 2000 sends
    if (extra > 0) sh.deleteRows(2, extra);
  } catch (err) {}
}

/** Latest log row per order ID: {at, via, result, trace, test}. */
function trackingPurchaseLogMap_() {
  var out = {};
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TRACKING_PURCHASE_LOG_);
    if (!sh || sh.getLastRow() < 2) return out;
    var n = Math.min(500, sh.getLastRow() - 1);
    var rows = sh.getRange(sh.getLastRow() - n + 1, 1, n, 10).getValues();
    rows.forEach(function (r) {
      var id = String(r[1] || '').trim();
      if (!id) return;
      out[id] = { at: String(r[0] || ''), via: String(r[4] || ''), result: String(r[6] || ''), trace: String(r[8] || ''), test: String(r[9] || '') === 'TEST' };
    });
  } catch (err) {}
  return out;
}
