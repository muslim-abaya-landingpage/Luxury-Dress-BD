/**
 * Server-side conversions that run after an order's status changes.
 *
 * 1) GA4 Purchase (Measurement Protocol): sent once, when an order becomes Confirmed,
 *    so GA4 counts only real orders (fake / cancelled orders never become Confirmed).
 *    The browser no longer sends "purchase" to GA4 at checkout (GTM sends "order_placed").
 * 2) Cancel / return: when an order that was already reported as a Purchase later becomes
 *    Cancelled / Returned / Fake, GA4 gets a "refund" for the same transaction_id and Meta gets
 *    a custom "OrderCancelled" event (Meta has no way to subtract a Purchase; the custom event can
 *    be used for audiences and custom conversions). Runs from orderSyncTriggerHandler (every 15 min).
 *
 * 3) Delivered: when the parcel is delivered, Meta gets a custom "OrderDelivered" event (once per order),
 *    for a "real sale" Custom Conversion in Ads Manager. Same 15-minute sweep.
 *
 * Script properties:
 *   GA4_API_SECRET       — GA4 → Admin → Data streams → muslimabaya.com → Measurement Protocol API secrets
 *   GA4_MEASUREMENT_ID   — optional, default G-L2BNEXE0XG
 *
 * Flags are kept in the order's "Tracking Client" JSON cell (logical column 39), not in Notes,
 * because Notes is capped at 220 characters and older markers there can be cut off.
 *   v  = 2 for orders placed after this feature (only those get a server GA4 purchase,
 *        so orders that already got a browser "purchase" are never counted twice)
 *   t  = order time (ms), gc = GA client_id, gs = GA session_id
 *   g4 = GA4 purchase sent, rf = cancel/return events sent
 */

var SC_GA4_DEFAULT_MEASUREMENT_ID = 'G-L2BNEXE0XG';
var SC_GA4_ENDPOINT = 'https://www.google-analytics.com/mp/collect';
var SC_REFUND_STATUSES = { cancelled: 1, canceled: 1, returned: 1, fake: 1 };
var SC_REFUND_SWEEP_ROWS = 400;

function scGa4Config_() {
  var props = PropertiesService.getScriptProperties();
  var mid = String(props.getProperty('GA4_MEASUREMENT_ID') || SC_GA4_DEFAULT_MEASUREMENT_ID).trim();
  var secret = String(props.getProperty('GA4_API_SECRET') || '').trim();
  return { measurementId: /^G-[A-Z0-9]{4,20}$/.test(mid) ? mid : '', apiSecret: secret };
}

function scCleanGaClientId_(value) {
  var v = String(value || '').trim();
  return /^\d{1,20}\.\d{1,20}$/.test(v) ? v : '';
}

function scCleanGaSessionId_(value) {
  var v = String(value || '').trim();
  return /^\d{6,20}$/.test(v) ? v : '';
}

// A stable stand-in client_id when the shopper's browser sent none (ad blocker, cookies off).
// GA4 still counts the revenue; it just can't tie it to the visit.
function scFallbackClientId_(orderId) {
  var h = SHA256_Hash('ma-ga4|' + String(orderId || ''));
  var a = parseInt(h.slice(0, 8), 16) % 2000000000;
  var b = parseInt(h.slice(8, 16), 16) % 2000000000;
  return String(a + 1) + '.' + String(b + 1);
}

function scGa4ItemsFromCartJson_(raw) {
  var out = [];
  try {
    var items = JSON.parse(String(raw || '') || '[]');
    if (!Array.isArray(items)) return out;
    for (var i = 0; i < items.length && out.length < 50; i++) {
      var it = items[i] || {};
      var id = String(it.id || '').trim().slice(0, 100);
      var name = String(it.name || '').trim().slice(0, 100);
      if (!id && !name) continue;
      var o = { quantity: Math.max(1, parseInt(it.qty, 10) || 1) };
      if (id) o.item_id = id;
      if (name) o.item_name = name;
      var price = parseFloat(it.price);
      if (price > 0) o.price = price;
      var cat = String(it.category || '').trim().slice(0, 100);
      if (cat) o.item_category = cat;
      var variant = [it.size, it.color].map(function (x) { return String(x || '').trim(); }).filter(Boolean).join(' / ').slice(0, 100);
      if (variant) o.item_variant = variant;
      out.push(o);
    }
  } catch (err) {}
  return out;
}

function scPostGa4_(clientId, sessionId, timestampMs, eventName, params) {
  var cfg = scGa4Config_();
  if (!cfg.measurementId || !cfg.apiSecret) return { ok: false, code: 'GA4_CONFIG_MISSING' };
  var ev = { name: eventName, params: params || {} };
  if (sessionId) ev.params.session_id = sessionId;
  ev.params.engagement_time_msec = 1;
  var body = { client_id: clientId, events: [ev] };
  // GA4 accepts back-dated events up to 72 hours; use the order time so the event joins the visit.
  if (timestampMs && Date.now() - timestampMs < 70 * 3600 * 1000 && timestampMs <= Date.now()) {
    body.timestamp_micros = String(Math.floor(timestampMs) * 1000);
  }
  var url = SC_GA4_ENDPOINT + '?measurement_id=' + encodeURIComponent(cfg.measurementId) +
    '&api_secret=' + encodeURIComponent(cfg.apiSecret);
  var res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify(body), muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  return code >= 200 && code < 300 ? { ok: true, code: 'OK' } : { ok: false, code: 'GA4_HTTP_' + code };
}

// Called from maybeSendConfirmedPurchaseCapiForRow_ (already holding the script lock).
// vals = readOnlineOrderRows_(sheet, row, 1, 17)[0]
function sendGa4ConfirmedPurchaseForRow_(sheet, row, vals) {
  var info = readOnlineOrderTrackingInfo_(sheet, row);
  if (!(Number(info.v) >= 2)) return { ok: false, code: 'GA4_OLD_ORDER' };
  if (info.g4) return { ok: true, code: 'ALREADY_SENT' };
  var orderId = String(vals[8] || ('MA-ROW-' + row)).trim();
  var value = parseOrderValue_(vals[7]);
  var params = { transaction_id: orderId, currency: 'BDT', value: value };
  var items = [];
  try { items = scGa4ItemsFromCartJson_(sheet.getRange(row, onlineOrderColumn_(sheet, 33)).getValue()); } catch (cartErr) {}
  if (items.length) params.items = items;
  var clientId = scCleanGaClientId_(info.gc) || scFallbackClientId_(orderId);
  var res = scPostGa4_(clientId, scCleanGaSessionId_(info.gs), Number(info.t) || 0, 'purchase', params);
  if (res.ok) setOnlineOrderTrackingFlags_(sheet, row, { g4: 1 });
  return res;
}

function scSendCancelEventsForRow_(sheet, row, vals, info, status) {
  if (typeof admIsTestOrderRow_ === 'function' && admIsTestOrderRow_(sheet, row)) return { ok: true, detail: { ga4: 'SKIP_TEST_ORDER', meta: 'SKIP_TEST_ORDER' }, status: status };
  var orderId = String(vals[8] || ('MA-ROW-' + row)).trim();
  var value = parseOrderValue_(vals[7]);
  var notes = String(vals[16] || '');
  var out = { ga4: 'SKIP', meta: 'SKIP' };
  if (info.g4) {
    var clientId = scCleanGaClientId_(info.gc) || scFallbackClientId_(orderId);
    var g = scPostGa4_(clientId, '', 0, 'refund', { transaction_id: orderId, currency: 'BDT', value: value });
    out.ga4 = g.code;
    if (!g.ok) return { ok: false, detail: out };
  }
  if (typeof metaTrackingOff_ === 'function' && metaTrackingOff_()) out.meta = 'TRACKING_OFF'; // not retried: a retry would repeat the GA4 refund
  else if (notes.indexOf('META_PURCHASE_SENT') !== -1 || notes.indexOf('CAPI_OK') !== -1) {
    var m = sendToFacebookCAPI(scMetaDataForRow_(sheet, row, vals, info), 'cancel_' + orderId, 'OrderCancelled');
    out.meta = m && m.code;
    if (!(m && m.ok)) return { ok: false, detail: out };
  }
  return { ok: true, detail: out, status: status };
}

/** Customer data Meta needs to match an order's server event to the person (hashed in sendToFacebookCAPI). */
function scMetaDataForRow_(sheet, row, vals, info) {
  var metaVals = sheet.getRange(row, onlineOrderColumn_(sheet, 30), 1, 3).getValues()[0];
  return {
    Name: String(vals[1] || ''), Phone: String(vals[2] || ''), Email: String(metaVals[0] || '').trim(),
    FBC: String(metaVals[1] || '').trim(), FBP: String(metaVals[2] || '').trim(),
    Total: String(vals[7] || '0'), Design: String(vals[6] || ''),
    EventSourceUrl: 'https://muslimabaya.com/checkout',
    ClientIP: info.ip || '', ClientUserAgent: info.ua || '',
    ExternalID: typeof cleanTrackingExternalId_ === 'function' ? cleanTrackingExternalId_(info.x) : ''
  };
}

/**
 * "OrderDelivered" to Meta when the customer actually received the parcel (status or courier status
 * Delivered). In Ads Manager it becomes a Custom Conversion, so ads can be judged — and, once there are
 * enough, optimised — on real deliveries instead of placed orders (cash-on-delivery has many fakes).
 * Sent once per order (flag dv); event_id delivered_<orderId> so a retry is de-duplicated by Meta.
 */
function scSendDeliveredEventForRow_(sheet, row, vals, info) {
  if (typeof admIsTestOrderRow_ === 'function' && admIsTestOrderRow_(sheet, row)) return { ok: false, code: 'SKIP_TEST_ORDER' };
  var orderId = String(vals[8] || ('MA-ROW-' + row)).trim();
  var m = sendToFacebookCAPI(scMetaDataForRow_(sheet, row, vals, info), 'delivered_' + orderId, 'OrderDelivered');
  return { ok: !!(m && m.ok), code: m && m.code };
}

/**
 * Every 15 minutes: orders that were reported as a Purchase and are now Cancelled / Returned / Fake.
 * Each order is handled once (flag rf). Only the newest SC_REFUND_SWEEP_ROWS rows are checked.
 */
function serverConversionsRefundSweep_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss && ss.getSheetByName('Online Order');
  if (!sheet) return { ok: false, code: 'NO_SHEET' };
  // getLastRow() counts formatted empty rows (the sheet reports 966 for 68 orders), so the last 400 rows
  // were all empty and no real order was ever checked. Use the last row that holds an order.
  var last = typeof lastOnlineOrderDataRow_ === 'function' ? lastOnlineOrderDataRow_(sheet) : sheet.getLastRow();
  if (last < 2) return { ok: true, sent: 0 };
  var first = Math.max(2, last - SC_REFUND_SWEEP_ROWS + 1);
  var rows = readOnlineOrderRows_(sheet, first, last - first + 1, 17);
  var col = onlineOrderColumn_(sheet, ONLINE_ORDER_TRACKING_CLIENT_COL);
  if (sheet.getMaxColumns() < col ||
      String(sheet.getRange(1, col).getValue() || '').trim() !== ONLINE_ORDER_TRACKING_CLIENT_HEADER) {
    return { ok: true, sent: 0 };
  }
  var cells = sheet.getRange(first, col, last - first + 1, 1).getValues();
  var sent = 0, failed = 0;
  for (var i = 0; i < rows.length; i++) {
    var status = String(rows[i][9] || '').toLowerCase().trim();
    if (!SC_REFUND_STATUSES[status]) continue;
    var info = scParseTrackingInfo_(cells[i][0]);
    // Only orders placed after this feature went live (v2), so old orders are not re-reported.
    if (info.rf || !(Number(info.v) >= 2)) continue;
    var notes = String(rows[i][16] || '');
    var wasReported = info.g4 || notes.indexOf('META_PURCHASE_SENT') !== -1 || notes.indexOf('CAPI_OK') !== -1;
    if (!wasReported) continue;
    var row = first + i;
    try {
      var r = scSendCancelEventsForRow_(sheet, row, rows[i], info, status);
      if (r.ok) { setOnlineOrderTrackingFlags_(sheet, row, { rf: 1 }); sent++; }
      else failed++;
    } catch (err) { failed++; }
    if (sent + failed >= 30) break;
  }
  // Delivered orders → OrderDelivered (once each; only orders placed after server tracking began, v2).
  // Left alone while Meta tracking is off; sent when it is on again.
  var delivered = 0;
  var metaOff = typeof metaTrackingOff_ === 'function' && metaTrackingOff_();
  for (var k = 0; !metaOff && k < rows.length && sent + failed + delivered < 60; k++) {
    var st = String(rows[k][9] || '').toLowerCase().trim();
    var cs = String(rows[k][12] || '').toLowerCase().trim();
    if (st !== 'delivered' && cs !== 'delivered') continue;
    var dInfo = scParseTrackingInfo_(cells[k][0]);
    if (dInfo.dv || !(Number(dInfo.v) >= 2)) continue;
    try {
      var d = scSendDeliveredEventForRow_(sheet, first + k, rows[k], dInfo);
      if (d.ok) { setOnlineOrderTrackingFlags_(sheet, first + k, { dv: 1 }); delivered++; }
      else failed++;
    } catch (dErr) { failed++; }
  }
  // Missed Purchases: a sale set to Processing / Shipped / Delivered without passing through
  // "Confirmed" (or changed by the courier sync, which edits no cell by hand) never fired the
  // Purchase hook. Send it once here, only for orders from the last 6 days (Meta accepts 7)
  // and never again after a recorded failure (the note shows it to the owner instead).
  var purchases = 0, purchaseRetry = 0, purchaseTooOld = 0;
  var canSendPurchase = typeof maybeSendConfirmedPurchaseCapiForRow_ === 'function';
  // Diagnostics for the automation log: how many rows were read and what a refused (HTTP 400) sale looks like.
  var seen400 = [];
  for (var q = 0; q < rows.length; q++) {
    if (String(rows[q][16] || '').indexOf('CAPI_FAIL') !== -1) seen400.push({ row: first + q, st: String(rows[q][9] || ''), cs: String(rows[q][12] || ''), id: String(rows[q][8] || '').slice(0, 20) });
  }
  for (var p = rows.length - 1; canSendPurchase && p >= 0 && sent + failed + delivered + purchases < 80; p--) {
    var pStatus = String(rows[p][9] || '').toLowerCase().trim();
    var pCourier = String(rows[p][12] || '').toLowerCase().trim();
    if (!isPurchaseStatus_(pStatus) && pCourier !== 'delivered') continue;
    var pNotes = String(rows[p][16] || '');
    // One more try for a sale Meta refused with HTTP 400 before staff-typed orders were sent as "other"
    // (CAPI_RETRY marks it, so a sale that still fails is not sent again and again).
    var retry400 = pNotes.indexOf('CAPI_FAIL:META_HTTP_400') !== -1 && pNotes.indexOf('CAPI_RETRY') === -1;
    if (pNotes.indexOf('META_PURCHASE_SENT') !== -1 || pNotes.indexOf('Fake') !== -1) continue;
    if (pNotes.indexOf('CAPI_') !== -1 && !retry400) continue;
    // The order ID (MA-YYYYMMDD-NNNN) carries the real order day; some date cells were saved with day and
    // month swapped (e.g. 6 Dec shown as 12 Jun), so either one being recent is enough.
    if (!scOrderIsRecent_(rows[p][0], 6) && !scOrderIdIsRecent_(rows[p][8], 6)) { if (retry400) purchaseTooOld++; continue; }
    if (!isPurchaseStatus_(pStatus)) continue; // courier says delivered but the order status was never moved: leave it to staff
    try {
      if (retry400) { appendAutoCourierNote_(sheet, first + p, 'CAPI_RETRY'); purchaseRetry++; }
      var pr = maybeSendConfirmedPurchaseCapiForRow_(sheet, first + p);
      if (pr && (pr.metaCode === 'OK' || pr.code === 'SENT' || pr.code === 'PARTIAL_FAILURE')) purchases++;
    } catch (pErr) { failed++; }
  }
  return { ok: true, sent: sent, failed: failed, delivered: delivered, purchases: purchases, purchaseRetry: purchaseRetry, purchaseTooOld: purchaseTooOld, rowsRead: rows.length, first: first, canSend: canSendPurchase, seen400: seen400.slice(0, 3) };
}

/**
 * Statuses that mean a real, staff-checked sale. An order moved straight from Pending to
 * Processing / Shipped / Delivered (skipping Confirmed) still counts as a Purchase for Meta;
 * the META_PURCHASE_SENT note keeps it to one event per order.
 */
function isPurchaseStatus_(status) {
  var s = String(status || '').toLowerCase().trim();
  return s === 'confirmed' || s === 'processing' || s === 'shipped' || s === 'delivered';
}

/** True when the order's date cell is within the last `days` days. */
function scOrderIsRecent_(cell, days) {
  var t = 0;
  if (cell instanceof Date) t = cell.getTime();
  else {
    // Orders are written as "dd-MM-yyyy HH:mm:ss" in Bangladesh time (GMT+6).
    var m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(cell || '').trim());
    if (m) t = Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0) - 6, +(m[5] || 0), +(m[6] || 0));
  }
  if (!t || isNaN(t)) return false;
  var age = Date.now() - t;
  return age >= 0 && age <= days * 86400000;
}

/** True when an order ID of the form MA-YYYYMMDD-NNNN was created within the last `days` days (Bangladesh day). */
function scOrderIdIsRecent_(orderId, days) {
  var m = /^MA-(\d{4})(\d{2})(\d{2})-\d+$/i.exec(String(orderId || '').trim());
  if (!m) return false;
  var t = Date.UTC(+m[1], +m[2] - 1, +m[3], -6, 0, 0); // start of that day in GMT+6
  if (isNaN(t)) return false;
  var age = Date.now() - t;
  return age >= 0 && age <= (days + 1) * 86400000;
}

function scParseTrackingInfo_(raw) {
  try {
    var p = JSON.parse(String(raw || '') || '{}');
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch (err) { return {}; }
}
