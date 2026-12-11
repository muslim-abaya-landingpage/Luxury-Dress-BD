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

function adminTrackingStatus_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;

  var meta = getFacebookCapiConfig_();
  var tt = getTikTokCapiConfig_();
  var out = {
    ok: true,
    meta: { pixelId: meta.pixelId || '', tokenSet: !!meta.accessToken, tokenMask: trackingMask_(meta.accessToken) },
    tiktok: { pixelCode: tt.pixelCode || '', tokenSet: !!tt.accessToken },
    ownPhones: trackingOwnPhones_(),
    last30: { sales: 0, metaSent: 0, metaFailed: 0, metaPending: 0, own: 0, tiktokSent: 0, lastError: '' },
    recent: []
  };
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return out;
  var last = lastOnlineOrderDataRow_(sheet);
  if (last < 2) return out;
  var rows = readOnlineOrderRows_(sheet, 2, last - 1, 17);
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    var orderId = String(r[8] || '').trim();
    if (!scOrderIdIsRecent_(orderId, 30)) continue;
    if (!isPurchaseStatus_(String(r[9] || '').toLowerCase().trim())) continue;
    var st = trackingRowMetaState_(r[16], r[2]);
    out.last30.sales++;
    if (st.state === 'sent') out.last30.metaSent++;
    else if (st.state === 'own') out.last30.own++;
    else if (st.state === 'failed') { out.last30.metaFailed++; if (!out.last30.lastError) out.last30.lastError = st.code; }
    else out.last30.metaPending++;
    if (trackingRowTiktokState_(r[16]) === 'sent') out.last30.tiktokSent++;
    if (out.recent.length < 12) {
      out.recent.push({ orderId: orderId, status: String(r[9] || ''), meta: st.state, code: st.code || '', tiktok: trackingRowTiktokState_(r[16]) });
    }
  }
  return out;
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
  if (!list) list = '01971642683,01551642683';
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
