/**
 * Muslim Abaya — Admin Order Panel API (orders.html / order.html)
 *
 * Code.gs-এর পাশে আলাদা ফাইল। Apps Script-এ সব .gs ফাইল একই scope শেয়ার করে,
 * তাই Code.gs-এর verifyAdminSession_, param_, normalizePhone_ ইত্যাদি এখানে সরাসরি চলে।
 *
 * RecordType (সব POST, Token সহ):
 *   AdminOrderList   — অর্ডার তালিকা + স্ট্যাটাস কাউন্ট
 *   AdminOrderGet    — একটি অর্ডার + আগের/পরের ID + কাস্টমারের অর্ডার ইতিহাস
 *   AdminOrderUpdate — কাস্টমার/প্রাইসিং/স্ট্যাটাস/নোট/অ্যাসাইন সেভ
 *   AdminFraudCheck  — ফোন নম্বরের delivery/cancel ইতিহাস থেকে ঝুঁকি
 *   AdminBlockCustomer — ফোন ব্লক/আনব্লক (Blocked শীট)
 *   AdminSendCourier — Steadfast-এ পার্সেল পাঠানো
 *   AdminOrderStaff  — অ্যাসাইনের জন্য স্টাফ তালিকা (Admins শীট)
 *
 * Online Order শীটের admin কলাম (logical AN; H size থাকলে physical AO থেকে) স্বয়ংক্রিয়ভাবে তৈরি হয়:
 *   AN Admin Note · AO Courier Note · AP Advance · AQ Discount · AR Assigned To · AS Source · AT Courier · AU Test Order
 */

// Cols 30–35 are used by Code.gs (Email/FBC/FBP, cart JSON, coupon); the panel starts at 40 (AN).
var ADM_COL_COUPON_CODE = 34;
var ADM_COL_COUPON_DISC = 35;
var ADM_COL_ADMIN_NOTE = 40;
var ADM_COL_COURIER_NOTE = 41;
var ADM_COL_ADVANCE = 42;
var ADM_COL_DISCOUNT = 43;
var ADM_COL_ASSIGNED = 44;
var ADM_COL_SOURCE = 45;
var ADM_COL_COURIER = 46;
var ADM_COL_TEST_ORDER = 47;
var ADM_LAST_COL = 46;
// Customer payment rule of the order (CustomerRules.gs decides and writes it; read here for the order page).
var CR_COL_ = 48;
var CR_HEADER_ = 'Advance Rule';

var ADM_STATUSES = ['Pending', 'No Response', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Fake'];

function admExtraHeaders_() {
  return ['Admin Note', 'Courier Note', 'Advance', 'Discount', 'Assigned To', 'Source', 'Courier'];
}

function admIsTestOrderDataRow_(r) {
  r = r || [];
  return String(r[ADM_COL_TEST_ORDER - 1] || '').trim().toUpperCase() === 'TEST' ||
    (typeof isOwnTestPhone_ === 'function' && isOwnTestPhone_(r[2]));
}

function admIsTestOrderRow_(sheet, row) {
  try {
    if (!sheet || !row || row < 2) return false;
    var col = onlineOrderColumn_(sheet, ADM_COL_TEST_ORDER);
    if (sheet.getMaxColumns() >= col && String(sheet.getRange(1, col).getValue() || '').trim() === 'Test Order' &&
        String(sheet.getRange(row, col).getValue() || '').trim().toUpperCase() === 'TEST') return true;
    var phone = normalizePhone_(sheet.getRange(row, onlineOrderColumn_(sheet, 3)).getValue());
    return typeof isOwnTestPhone_ === 'function' && isOwnTestPhone_(phone);
  } catch (err) { return false; }
}

/** Found by its header, because the owner's own columns ("QA Check") may stand after ours. A new one goes last. */
function customerRuleColumn_(sheet, create) {
  var from = onlineOrderColumn_(sheet, CR_COL_), max = sheet.getMaxColumns();
  var heads = max < from ? [] : sheet.getRange(1, from, 1, max - from + 1).getValues()[0].map(function (h) { return String(h || '').trim(); });
  var at = heads.indexOf(CR_HEADER_);
  if (at !== -1) return from + at;
  if (!create) return 0;
  var col = Math.max(from, sheet.getLastColumn() + 1);
  if (max < col) sheet.insertColumnsAfter(max, col - max);
  sheet.getRange(1, col).setValue(CR_HEADER_);
  return col;
}

function customerRuleRead_(sheet, row) {
  var col = customerRuleColumn_(sheet, false);
  var raw = col ? String(sheet.getRange(row, col).getValue() || '').trim() : '';
  return customerRuleParse_(raw);
}

function customerRuleParse_(raw) {
  var m = /^(DUE|CLAIMED|REJECTED|PAID):(\d+)$/.exec(String(raw || '').trim());
  return { state: m ? m[1] : String(raw || '').trim(), amount: m ? Number(m[2]) : 0 };
}

function admGetSheet_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) throw new Error('NO_SHEET');
  admEnsureHeaders_(sheet);
  return sheet;
}

function admEnsureHeaders_(sheet) {
  // Headers rarely change; once verified, skip the read for 6 hours (the check still runs if the cache is empty).
  var cacheKey = 'adm_headers_ok_v2_' + sheet.getSheetId();
  var cache = null;
  try { cache = CacheService.getScriptCache(); if (cache.get(cacheKey)) return; } catch (cacheErr) { cache = null; }
  admEnsureHeadersUncached_(sheet);
  if (cache) { try { cache.put(cacheKey, '1', 21600); } catch (putErr) {} }
}

function admEnsureHeadersUncached_(sheet) {
  var headers = admExtraHeaders_();
  var maxCols = sheet.getMaxColumns();
  var lastCol = onlineOrderColumn_(sheet, ADM_LAST_COL);
  if (maxCols < lastCol) sheet.insertColumnsAfter(maxCols, lastCol - maxCols);
  var range = sheet.getRange(1, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE), 1, headers.length);
  var cur = range.getValues()[0];
  var missing = false;
  for (var i = 0; i < headers.length; i++) {
    var existing = String(cur[i] || '').trim();
    if (existing && existing !== headers[i]) throw new Error('HEADER_CONFLICT');
    if (!existing) missing = true;
  }
  if (!missing) return;
  range.setValues([headers]);
  try {
    range.setBackground('#1a1a2e').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');
  } catch (err) {}
}

function admNum_(v) {
  var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function admCellText_(value, maxLen) {
  var text = String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, maxLen || 500);
  return /^\s*[=+\-@]/.test(text) ? "'" + text : text;
}

function admMoneyParam_(e, key, fallback) {
  if (!admHasParam_(e, key)) return fallback;
  var text = String(param_(e, key) || '').trim();
  var value = text === '' ? 0 : Number(text);
  if (!isFinite(value) || value < 0) throw new Error('INVALID_AMOUNT');
  return Math.round(value * 100) / 100;
}

function admRowToOrder_(r, rowNumber) {
  var total = admNum_(r[7]);
  var charge = admNum_(r[4]);
  var discount = admNum_(r[ADM_COL_DISCOUNT - 1]);
  var coupon = admNum_(r[ADM_COL_COUPON_DISC - 1]);
  var advance = admNum_(r[ADM_COL_ADVANCE - 1]);
  var design = String(r[6] || '');
  var items = design.split(/\n/).map(function (s) {
    return String(s || '').replace(/^\d+\.\s*/, '').trim();
  }).filter(Boolean);
  var cartItems = admCartItems_(r[32]);
  items = admItemLines_(items, cartItems);
  return {
    row: rowNumber,
    time: formatCell_(r[0]),
    name: String(r[1] || ''),
    phone: normalizePhone_(r[2]),
    qty: admNum_(r[3]),
    charge: charge,
    address: String(r[5] || ''),
    design: design,
    size: String(r.orderSizeText_ || ''),
    items: items,
    total: total,
    totalMissing: String(r[7] == null ? '' : r[7]).trim() === '',
    subtotal: Math.max(0, total - charge + discount + coupon),
    couponCode: String(r[ADM_COL_COUPON_CODE - 1] || ''),
    couponDiscount: coupon,
    discount: discount,
    advance: advance,
    due: Math.max(0, total - advance),
    orderId: String(r[8] || ''),
    status: String(r[9] || 'Pending') || 'Pending',
    tracking: String(r[10] || ''),
    consignmentId: String(r[11] || ''),
    courierStatus: String(r[12] || ''),
    district: String(r[13] || ''),
    payment: String(r[14] || ''),
    txn: String(r[15] || ''),
    customerNote: String(r[16] || ''),
    email: String(r[29] || '').trim(),
    adminNote: String(r[ADM_COL_ADMIN_NOTE - 1] || ''),
    courierNote: String(r[ADM_COL_COURIER_NOTE - 1] || ''),
    assignedTo: String(r[ADM_COL_ASSIGNED - 1] || ''),
    source: String(r[ADM_COL_SOURCE - 1] || r[36] || '') || 'Website',
    isTestOrder: admIsTestOrderDataRow_(r),
    courier: String(r[ADM_COL_COURIER - 1] || '') || 'Steadfast',
    // Product IDs from the saved cart (column 33), so the panel can show each product's photo.
    cartItems: cartItems
  };
}

// Website/landing orders save their cart as JSON; manual and Facebook orders have none.
function admCartItems_(cell) {
  var raw = String(cell == null ? '' : cell).trim();
  if (!raw || raw.charAt(0) !== '[') return [];
  var list;
  try { list = JSON.parse(raw); } catch (err) { return []; }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map(function (it) {
    it = it || {};
    return {
      id: String(it.id || '').trim().slice(0, 120),
      name: String(it.name || '').trim().slice(0, 160),
      qty: Number(it.qty) || 0,
      size: String(it.size || it.selectedSize || '').trim().slice(0, 80),
      color: String(it.color || '').trim().slice(0, 80),
      // Which part of the set was ordered ("Full Set Abaya", "Only Abaya" …) and its price for one piece.
      productType: String(it.productType || '').trim().slice(0, 80),
      price: Number(it.price) || 0
    };
  }).filter(function (it) { return it.id || it.name; });
}

/**
 * Website orders save only the product names as text. Adds what was ordered to each line, as manual orders have it:
 * "Name [Color: X] (Only Abaya · Body 46 · Length 52) × 1 = ৳1,050". Lines that already carry a price, or that do
 * not match the saved cart one to one, stay as they are. The sheet itself is not changed.
 */
function admItemLines_(lines, cart) {
  if (!cart || !cart.length || lines.length !== cart.length || lines.some(function (l) { return /=\s*৳/.test(l); })) return lines;
  return lines.map(function (line, i) {
    var it = cart[i], extra = [it.productType, it.size].filter(function (x) { return x && line.indexOf('(' + x) === -1; }).join(' · '), qty = Number(it.qty) || 1;
    return line + (extra ? ' (' + extra + ')' : '') + ' × ' + qty + (it.price > 0 ? ' = ৳' + Math.round(it.price * qty).toLocaleString('en-US') : '');
  });
}

function admReadAll_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return readOnlineOrderRows_(sheet, 2, lastRow - 1, ADM_LAST_COL);
}

function admReadHistory_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  // Fraud history needs only date, phone, total, order ID, status and courier status.
  return readOnlineOrderRows_(sheet, 2, lastRow - 1, 13);
}

function admFindRow_(sheet, orderId) {
  var id = String(orderId || '').trim();
  if (!id) return 0;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var ids = sheet.getRange(2, onlineOrderColumn_(sheet, 9), lastRow - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || '').trim() === id) return i + 2;
  }
  return 0;
}

// ── Blocked customers ──

function admBlockedSheet_() {
  return ensureSheet_('Blocked', ['Phone', 'Reason', 'BlockedAt', 'BlockedBy']);
}

function admBlockedAuditSheet_() {
  return ensureSheet_('Blocked Audit', ['Phone', 'Action', 'Reason', 'ChangedAt', 'ChangedBy']);
}

function admBlockedMap_() {
  var sheet = admBlockedSheet_();
  var map = {};
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return map;
  var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  for (var i = 0; i < data.length; i++) {
    var p = normalizePhone_(data[i][0]);
    if (p) map[p] = String(data[i][1] || '');
  }
  return map;
}

/** Code.gs → handleOnlineOrderPost_ থেকে কল হয়: ব্লক করা নম্বরের অর্ডার নেওয়া হবে না */
function isPhoneBlocked_(phone) {
  var p = normalizePhone_(phone);
  if (!p) return false;
  try {
    return Object.prototype.hasOwnProperty.call(admBlockedMap_(), p);
  } catch (err) {
    return false;
  }
}

function adminBlockCustomer_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01\d{9}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ফোন নম্বর নয়।' };
  var unblock = param_(e, 'Block') === '0';
  var reason = admCellText_(param_(e, 'Reason'), 200);
  var actor = admCellText_(v.email || v.name || 'admin', 100);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = admBlockedSheet_();
    var lastRow = sheet.getLastRow();
    var found = 0;
    if (lastRow >= 2) {
      var phones = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < phones.length; i++) {
        if (normalizePhone_(phones[i][0]) === phone) { found = i + 2; break; }
      }
    }
    var changed = false;
    if (unblock) {
      if (found) { sheet.deleteRow(found); changed = true; }
    } else if (!found) {
      appendRow_(sheet, [phone, reason, new Date(), actor]);
      changed = true;
    }
    // Append-only audit survives removal of the active Blocked row.
    if (changed) appendRow_(admBlockedAuditSheet_(), [phone, unblock ? 'UNBLOCK' : 'BLOCK', reason, new Date(), actor]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, phone: phone, blocked: !unblock };
}

// ── Fraud check (নিজের অর্ডার ইতিহাস থেকে) ──

// One earlier order's outcome, from its status and courier status — the same rules as admHistoryForPhone_
// (kept separate because tests and the order page load that function on its own).
function admHistoryBucket_(status, courierStatus) {
  var st = String(status || 'Pending').toLowerCase();
  var cs = String(courierStatus || '').toLowerCase();
  if (st === 'delivered' || cs === 'delivered') return 'delivered';
  if (st === 'fake') return 'fake';
  if (st === 'cancelled' || cs === 'cancelled') return 'cancelled';
  if (cs.indexOf('return') !== -1) return 'returned';
  if (st === 'pending' || st === 'no response') return 'pending';
  return 'active';
}

// Delivery success rate and history risk ('new', 'unknown', 'low', 'medium', 'high') from earlier orders.
function admRiskFromStats_(stats) {
  var failed = stats.cancelled + stats.fake + stats.returned;
  var decided = stats.delivered + failed;
  var rate = decided ? Math.round((stats.delivered / decided) * 100) : null;
  var risk = 'new';
  if (decided) {
    if (stats.fake > 0 || (failed >= 2 && rate < 50)) risk = 'high';
    else if (failed > 0 && rate < 80) risk = 'medium';
    else risk = 'low';
  } else if (stats.total > 0) {
    risk = 'unknown';
  }
  return { successRate: rate, risk: risk };
}

function admEmptyHistoryStats_() {
  return { total: 0, delivered: 0, cancelled: 0, fake: 0, returned: 0, pending: 0, active: 0 };
}

function admHistoryForPhone_(rows, phone, skipOrderId) {
  var stats = { total: 0, delivered: 0, cancelled: 0, fake: 0, returned: 0, pending: 0, active: 0 };
  var recent = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    if (normalizePhone_(r[2]) !== phone) continue;
    var oid = String(r[8] || '');
    if (skipOrderId && oid === skipOrderId) continue;
    var st = String(r[9] || 'Pending').toLowerCase();
    var cs = String(r[12] || '').toLowerCase();
    stats.total++;
    if (st === 'delivered' || cs === 'delivered') stats.delivered++;
    else if (st === 'fake') stats.fake++;
    else if (st === 'cancelled' || cs === 'cancelled') stats.cancelled++;
    else if (cs.indexOf('return') !== -1) stats.returned++;
    else if (st === 'pending' || st === 'no response') stats.pending++;
    else stats.active++;
    if (recent.length < 8) {
      recent.push({
        orderId: oid,
        time: formatCell_(r[0]),
        status: String(r[9] || 'Pending'),
        courierStatus: String(r[12] || ''),
        total: admNum_(r[7])
      });
    }
  }
  var failed = stats.cancelled + stats.fake + stats.returned;
  var decided = stats.delivered + failed;
  var rate = decided ? Math.round((stats.delivered / decided) * 100) : null;
  var risk = 'new';
  if (decided) {
    if (stats.fake > 0 || (failed >= 2 && rate < 50)) risk = 'high';
    else if (failed > 0 && rate < 80) risk = 'medium';
    else risk = 'low';
  } else if (stats.total > 0) {
    risk = 'unknown';
  }
  return { stats: stats, successRate: rate, risk: risk, recent: recent };
}

/**
 * Customer label and history risk for one order, from the same phone's EARLIER orders only:
 * type 'new' (no earlier order), 'returning' (at least one delivered) or 'repeat' (earlier orders, none
 * delivered yet). reviewNeeded marks a still-Pending order whose history is risky or whose phone is blocked.
 * This is a warning for a person to check; it never changes the order's status.
 */
function admCustomerProfile_(prior, status, blocked) {
  var stats = prior || admEmptyHistoryStats_();
  var rr = admRiskFromStats_(stats);
  var st = String(status || 'Pending').trim().toLowerCase();
  var pending = !st || st === 'pending' || st === 'no response';
  return {
    customer: {
      type: stats.total === 0 ? 'new' : stats.delivered > 0 ? 'returning' : 'repeat',
      previous: stats.total,
      delivered: stats.delivered,
      failed: stats.cancelled + stats.fake + stats.returned,
      fake: stats.fake,
      successRate: rr.successRate
    },
    risk: rr.risk,
    reviewNeeded: pending && (rr.risk === 'high' || rr.risk === 'medium' || !!blocked)
  };
}

function adminFraudCheck_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01\d{9}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ফোন নম্বর নয়।' };
  var rows = admReadHistory_(admGetSheet_());
  var h = admHistoryForPhone_(rows, phone, param_(e, 'OrderId'));
  var blockedMap = admBlockedMap_();
  return {
    ok: true,
    phone: phone,
    stats: h.stats,
    successRate: h.successRate,
    risk: h.risk,
    recent: h.recent,
    blocked: Object.prototype.hasOwnProperty.call(blockedMap, phone),
    blockReason: blockedMap[phone] || '',
    source: 'own-orders'
  };
}


/**
 * StockLedger-এ প্রতিটি Delivered অর্ডারে একটি SELL/SELL_DIRECT/SELL_UNTRACKED_RESERVATION
 * এন্ট্রি তৈরি হয় (applyStockLifecycleForStatusChangeLocked_ দেখুন), ঠিক যে মুহূর্তে অর্ডার
 * Delivered হিসেবে রেকর্ড হয়। এটাই এখন পর্যন্ত একমাত্র সময়ের রেকর্ড — আলাদা কোনো
 * "DeliveredAt" কলাম Online Order শিটে নেই, তাই এই লেজার-টাইমস্ট্যাম্পকেই প্রক্সি হিসেবে
 * ব্যবহার করা হচ্ছে। সীমাবদ্ধতা: কার্টে কোনো ট্র্যাক করা আইটেম না থাকলে বা অর্ডারটি
 * "LEGACY_SKIPPED" হলে এই হিসাব পাওয়া যাবে না — সেসব অর্ডার গড় থেকে বাদ পড়ে, অনুমান করা হয় না।
 */
function admDeliveredAtFromStockLedger_() {
  var sheet = ensureStockLedgerSheet_();
  var data = sheet.getDataRange().getValues();
  var SELL_TYPES = { SELL: true, SELL_DIRECT: true, SELL_UNTRACKED_RESERVATION: true };
  var map = {};
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!SELL_TYPES[String(r[3] || '')]) continue;
    var orderId = String(r[9] || '');
    var ts = r[0];
    if (!orderId || !(ts instanceof Date)) continue;
    if (!map[orderId] || ts.getTime() < map[orderId].getTime()) map[orderId] = ts;
  }
  return map;
}

/** Courier delivery performance from Muslim Abaya's own Online Order records. */
function adminCourierPerformance_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var sheet = admGetSheet_();
  var lastRow = lastOnlineOrderDataRow_(sheet);
  var rows = lastRow >= 2 ? readOnlineOrderRows_(sheet, 2, lastRow - 1, ADM_LAST_COL) : [];
  var deliveredAtByOrderId = admDeliveredAtFromStockLedger_();
  var map = {};
  rows.forEach(function (r) {
    var courier = String(r[45] || '').trim();
    if (!courier) return;
    var key = courier.toLowerCase();
    if (!map[key]) map[key] = { courier: courier, total: 0, delivered: 0, cancelled: 0, returned: 0, fake: 0, active: 0, deliveryHoursSum: 0, deliveryHoursCount: 0 };
    var x = map[key], status = String(r[9] || 'Pending').trim().toLowerCase();
    var courierStatus = String(r[12] || '').trim().toLowerCase();
    x.total++;
    if (status === 'delivered' || courierStatus === 'delivered') {
      x.delivered++;
      var placedAt = r[0];
      var deliveredAt = deliveredAtByOrderId[String(r[8] || '')];
      if (deliveredAt && placedAt instanceof Date) {
        var hours = (deliveredAt.getTime() - placedAt.getTime()) / 3600000;
        // Guard against bad/legacy data (negative or implausibly large gaps) skewing the average.
        if (hours >= 0 && hours <= 24 * 60) {
          x.deliveryHoursSum += hours;
          x.deliveryHoursCount++;
        }
      }
    }
    else if (status === 'fake') x.fake++;
    else if (status === 'cancelled' || courierStatus === 'cancelled') x.cancelled++;
    else if (courierStatus.indexOf('return') !== -1 || status.indexOf('return') !== -1) x.returned++;
    else x.active++;
  });
  var result = Object.keys(map).map(function (key) {
    var x = map[key], decided = x.delivered + x.cancelled + x.returned + x.fake;
    x.successRate = decided ? Math.round(x.delivered * 100 / decided) : null;
    x.avgDeliveryHours = x.deliveryHoursCount ? Math.round((x.deliveryHoursSum / x.deliveryHoursCount) * 10) / 10 : null;
    x.avgDeliverySampleSize = x.deliveryHoursCount;
    delete x.deliveryHoursSum;
    delete x.deliveryHoursCount;
    return x;
  }).sort(function (a, b) { return b.total - a.total; });
  return { ok: true, source: 'own-orders', couriers: result, totalOrders: rows.length };
}

// ── List / Get ──

// Orders copied from before order IDs existed (MA-LEGACY-…) that were never closed. The list keeps them in
// their own tab instead of among today's work; their status is not guessed or changed.
var ADM_OLD_RECORD_DAYS = 45;
function admIsOldRecord_(r) {
  if (!/^MA-LEGACY-/i.test(String(r[8] || '').trim())) return false;
  if (!/^(|pending|no response|confirmed|processing|shipped)$/.test(String(r[9] || '').trim().toLowerCase())) return false;
  var day = dayKeyFromCell_(r[0]);
  return !!day && day < Utilities.formatDate(new Date(Date.now() - ADM_OLD_RECORD_DAYS * 86400000), 'GMT+6', 'yyyy-MM-dd');
}

function adminOrderList_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var limitValue = String(param_(e, 'Limit') || '').trim();
  var cursorValue = String(param_(e, 'Cursor') || '').trim();
  var orderView = String(param_(e, 'OrderView') || 'real').trim().toLowerCase();
  if (orderView !== 'archive') orderView = 'real';
  var limit = parseInt(limitValue, 10) || 80;
  if (limit < 1) limit = 1;
  var sheet = admGetSheet_();
  // Page from the last real order, not getLastRow(): trailing formula/format
  // rows made the first page (newest 300 rows) entirely empty.
  var lastRow = lastOnlineOrderDataRow_(sheet);
  var rowCount = Math.max(0, lastRow - 1);
  // Keep older admin clients working: only clients that send paging params are capped.
  if (!limitValue && !cursorValue) limit = Math.max(1, rowCount);
  else if (limit > 300) limit = 300;
  var cursor = parseInt(cursorValue, 10);
  if (!isFinite(cursor) || cursor < 0) cursor = 0;
  var endRow = cursor > 0 ? Math.min(cursor, lastRow) : lastRow;
  var startRow = endRow >= 2 ? Math.max(2, endRow - limit + 1) : 2;
  var pageRows = endRow >= startRow
    ? readOnlineOrderRows_(sheet, startRow, endRow - startRow + 1, ADM_LAST_COL)
    : [];
  // Counts and customer history need only the first 13 logical fields (up to courier status);
  // avoid reading notes, addresses, cart JSON and images.
  var countRows = rowCount ? readOnlineOrderRows_(sheet, 2, rowCount, 13) : [];
  var testFlagCol = onlineOrderColumn_(sheet, ADM_COL_TEST_ORDER);
  var hasTestFlagHeader = sheet.getMaxColumns() >= testFlagCol && String(sheet.getRange(1, testFlagCol).getValue() || '').trim() === 'Test Order';
  var testFlagRows = hasTestFlagHeader && rowCount ? sheet.getRange(2, testFlagCol, rowCount, 1).getValues() : [];
  var ruleRows = [];
  try {
    var ruleCol = customerRuleColumn_(sheet, false);
    if (ruleCol && pageRows.length) ruleRows = sheet.getRange(startRow, ruleCol, pageRows.length, 1).getValues();
  } catch (ruleErr) {}
  var blockedMap = admBlockedMap_();
  var todayKey = Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd');
  var counts = { all: 0, today: 0, review: 0, test: 0, real: 0 };
  ADM_STATUSES.forEach(function (s) { counts[s] = 0; });
  var oldCounts = { all: 0 };
  var orders = [];
  // Oldest to newest, so each order only sees the same phone's EARLIER orders.
  var priorByPhone = {};
  var profiles = {};
  for (var i = 0; i < countRows.length; i++) {
    var r = countRows[i];
    if (!r[1] && !r[2]) continue;
    var status = String(r[9] || 'Pending') || 'Pending';
    counts.all++;
    var isTestOrder = String((testFlagRows[i] || [])[0] || '').trim().toUpperCase() === 'TEST' || (typeof isOwnTestPhone_ === 'function' && isOwnTestPhone_(r[2]));
    if (isTestOrder) counts.test++;
    else {
      counts.real++;
      if (counts.hasOwnProperty(status)) counts[status]++;
      if (admIsOldRecord_(r)) { oldCounts.all++; oldCounts[status] = (oldCounts[status] || 0) + 1; }
      if (dayKeyFromCell_(r[0]) === todayKey) counts.today++;
    }
    var rowPhone = normalizePhone_(r[2]);
    var prior = rowPhone ? priorByPhone[rowPhone] : null;
    var profile = admCustomerProfile_(prior, status, rowPhone && Object.prototype.hasOwnProperty.call(blockedMap, rowPhone));
    if (!isTestOrder && profile.reviewNeeded) counts.review++;
    var rowNo = i + 2;
    if (rowNo >= startRow && rowNo <= endRow) profiles[rowNo] = profile;
    if (rowPhone && !isTestOrder) {
      if (!prior) prior = priorByPhone[rowPhone] = admEmptyHistoryStats_();
      prior.total++;
      prior[admHistoryBucket_(r[9], r[12])]++;
    }
  }
  for (var j = pageRows.length - 1; j >= 0; j--) {
    var rowNumber = startRow + j;
    var pageRow = pageRows[j];
    if (!pageRow[1] && !pageRow[2]) continue;
    var order = admRowToOrder_(pageRow, rowNumber);
    order.isTestOrder = admIsTestOrderRow_(sheet, rowNumber);
    var statusKey = String(order.status || '').trim().toLowerCase();
    var isArchivedOrder = order.isTestOrder || /^(cancelled|canceled|fake|fraud)$/.test(statusKey);
    if (orderView === 'archive' ? !isArchivedOrder : isArchivedOrder) continue;
    order.blocked = Object.prototype.hasOwnProperty.call(blockedMap, order.phone);
    var prof = profiles[rowNumber] || admCustomerProfile_(null, order.status, order.blocked);
    order.customerProfile = prof.customer;
    order.risk = prof.risk;
    order.reviewNeeded = prof.reviewNeeded;
    order.oldRecord = !order.isTestOrder && admIsOldRecord_(pageRow);
    order.advanceRule = customerRuleParse_((ruleRows[rowNumber - startRow] || [])[0]);
    orders.push(admOrderListSummary_(order));
  }
  return {
    ok: true,
    orders: orders,
    counts: counts,
    oldCounts: oldCounts,
    statuses: ADM_STATUSES,
    sheetUrl: v.sheetUrl,
    nextCursor: startRow > 2 ? startRow - 1 : 0,
    limit: limit
  };
}

function admOrderListSummary_(order) {
  return {
    row: order.row,
    time: order.time,
    name: order.name,
    phone: order.phone,
    qty: order.qty,
    charge: order.charge,
    size: order.size,
    items: order.items,
    total: order.total,
    advance: order.advance,
    address: order.address,
    subtotal: order.subtotal,
    discount: order.discount,
    couponDiscount: order.couponDiscount,
    due: order.due,
    orderId: order.orderId,
    status: order.status,
    tracking: order.tracking,
    consignmentId: order.consignmentId,
    courierStatus: order.courierStatus,
    district: order.district,
    payment: order.payment,
    adminNote: order.adminNote,
    assignedTo: order.assignedTo,
    courier: order.courier,
    source: order.source,
    blocked: order.blocked,
    customerProfile: order.customerProfile || null,
    risk: order.risk || '',
    reviewNeeded: !!order.reviewNeeded,
    advanceRule: order.advanceRule || null,
    txn: order.txn,
    isTestOrder: !!order.isTestOrder,
    oldRecord: !!order.oldRecord
  };
}

/** Finds an Order ID in already-read rows (last match wins, like admFindRow_) plus the IDs of the rows around it. */
function admLocateOrder_(rows, orderId) {
  var id = String(orderId || '').trim();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][8] || '').trim() === id) {
      return { index: i, prevId: i > 0 ? String(rows[i - 1][8] || '') : '', nextId: i < rows.length - 1 ? String(rows[i + 1][8] || '') : '' };
    }
  }
  return { index: -1, prevId: '', nextId: '' };
}

function adminOrderGet_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var sheet = admGetSheet_();
  var orderId = String(param_(e, 'OrderId') || '').trim();
  if (!orderId) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
  // One read gives the row, its neighbours' IDs and the customer history (was 4 separate reads).
  var rows = admReadHistory_(sheet);
  var at = admLocateOrder_(rows, orderId);
  if (at.index < 0) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
  var row = at.index + 2;
  var vals = readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0];
  var order = admRowToOrder_(vals, row);
  order.isTestOrder = admIsTestOrderRow_(sheet, row);
  try { order.advanceRule = customerRuleRead_(sheet, row); } catch (ruleErr) {}
  var prevId = at.prevId;
  var nextId = at.nextId;
  var history = admHistoryForPhone_(rows, order.phone, order.orderId);
  var blockedMap = admBlockedMap_();
  order.blocked = Object.prototype.hasOwnProperty.call(blockedMap, order.phone);
  order.blockReason = blockedMap[order.phone] || '';

  return {
    ok: true,
    order: order,
    // prevId = শীটে ঠিক আগের (পুরনো) অর্ডার, nextId = পরের (নতুন) অর্ডার
    prevId: prevId,
    nextId: nextId,
    history: history,
    statuses: ADM_STATUSES,
    couriers: ['Steadfast', 'Pathao', 'RedX', 'Paperfly', 'Manual']
  };
}

// ── Update ──

function admHasParam_(e, key) {
  var p = (e && e.parameter) || {};
  if (Object.prototype.hasOwnProperty.call(p, key)) return true;
  try { return !!(getParams_(e) && Object.prototype.hasOwnProperty.call(getParams_(e), key)); } catch (err) { return false; }
}

/** The parcel is, or was, with a courier: a courier record, or a status that means it left the shop. */
function admOrderWithCourier_(vals) {
  return !!(String(vals[10] || '').trim() || String(vals[11] || '').trim() ||
    !/^(|not[\s_-]*sent)$/i.test(String(vals[12] || '').trim()) || /^(shipped|delivered)$/i.test(String(vals[9] || '').trim()));
}

function adminOrderUpdate_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var sheet, row, prevStatus, newStatus, stockHook = null;
  try {
    sheet = admGetSheet_();
    row = admFindRow_(sheet, param_(e, 'OrderId'));
    if (!row) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
    var vals = readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0];
    var isTestOrder = admIsTestOrderRow_(sheet, row);
    prevStatus = String(vals[9] || 'Pending');
    // The page saw an order that was not sent yet. Checked inside the lock that sending to a courier also takes,
    // so a parcel booked in between is never marked Cancelled. Recording a returned parcel does not send this.
    if (String(param_(e, 'OnlyIfNotSent') || '') === '1' && admOrderWithCourier_(vals)) {
      return { ok: false, error: 'ORDER_WITH_COURIER', message: 'অর্ডারটি এর মধ্যে কুরিয়ারে পাঠানো হয়েছে, তাই বাতিল করা হয়নি। কিছুই বদলানো হয়নি; পাতাটি রিফ্রেশ করে দেখুন।' };
    }

    if (admHasParam_(e, 'Name')) {
      var name = String(param_(e, 'Name') || '').replace(/\s+/g, ' ').trim();
      if (name.length < 2 || name.length > 80) return { ok: false, error: 'INVALID_NAME', message: 'সঠিক নাম দিন।' };
      vals[1] = admCellText_(name, 80);
    }
    if (admHasParam_(e, 'Phone')) {
      var phone = normalizePhone_(param_(e, 'Phone'));
      if (!/^01\d{9}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ১১ ডিজিট মোবাইল নম্বর দিন।' };
      vals[2] = phone;
    }
    if (admHasParam_(e, 'Address')) {
      var address = String(param_(e, 'Address') || '').trim();
      if (address.length < 5 || address.length > 400) return { ok: false, error: 'INVALID_ADDRESS', message: 'সঠিক ঠিকানা দিন।' };
      vals[5] = admCellText_(address, 400);
    }

    // প্রাইসিং: subtotal = total - charge + discount + coupon (পুরনো মান দিয়ে), তারপর নতুন মান বসিয়ে total আবার হিসাব
    var oldTotal = admNum_(vals[7]);
    var oldCharge = admNum_(vals[4]);
    var oldDiscount = admNum_(vals[ADM_COL_DISCOUNT - 1]);
    var coupon = admNum_(vals[ADM_COL_COUPON_DISC - 1]);
    var subtotal = Math.max(0, oldTotal - oldCharge + oldDiscount + coupon);
    var charge = admMoneyParam_(e, 'Charge', oldCharge);
    var discount = admMoneyParam_(e, 'Discount', oldDiscount);
    var advance = admMoneyParam_(e, 'Advance', admNum_(vals[ADM_COL_ADVANCE - 1]));
    var total = Math.max(0, subtotal + charge - discount - coupon);
    if (advance > total) return { ok: false, error: 'INVALID_ADVANCE', message: 'অ্যাডভান্স মোট টাকার বেশি হতে পারে না।' };
    vals[4] = charge;
    vals[7] = String(total);
    vals[ADM_COL_DISCOUNT - 1] = discount;
    vals[ADM_COL_ADVANCE - 1] = advance;

    if (admHasParam_(e, 'Status')) {
      var st = String(param_(e, 'Status') || '').trim();
      if (ADM_STATUSES.indexOf(st) === -1) return { ok: false, error: 'INVALID_STATUS', message: 'অবৈধ স্ট্যাটাস।' };
      vals[9] = st;
    }
    var wasReceived = admReturnReceived_(vals[ADM_COL_ADMIN_NOTE - 1]);
    if (admHasParam_(e, 'AdminNote')) vals[ADM_COL_ADMIN_NOTE - 1] = admCellText_(param_(e, 'AdminNote'), 500);
    if (admHasParam_(e, 'CourierNote')) vals[ADM_COL_COURIER_NOTE - 1] = admCellText_(param_(e, 'CourierNote'), 300);
    if (admHasParam_(e, 'AssignedTo')) vals[ADM_COL_ASSIGNED - 1] = admCellText_(param_(e, 'AssignedTo'), 80);
    if (admHasParam_(e, 'Courier')) vals[ADM_COL_COURIER - 1] = admCellText_(param_(e, 'Courier'), 40);
    if (admHasParam_(e, 'Source')) vals[ADM_COL_SOURCE - 1] = admCellText_(param_(e, 'Source'), 40);
    if (!vals[ADM_COL_SOURCE - 1]) vals[ADM_COL_SOURCE - 1] = 'Website';

    newStatus = String(vals[9] || 'Pending');
    // Pending payment verification: the order moves on only after the owner has checked or waived the advance.
    if (newStatus !== prevStatus && !isTestOrder && /^(Confirmed|Processing|Shipped|Delivered)$/.test(newStatus) && typeof customerRuleHold_ === 'function') {
      var paymentHold = customerRuleHold_(sheet, row, false);
      if (paymentHold) return { ok: false, error: 'PAYMENT_NOT_VERIFIED', message: paymentHold };
    }
    var callVerified = String(param_(e, 'CallVerified') || '') === '1';
    if (!callVerified && !isTestOrder && admHasParam_(e, 'Status') && isPurchaseStatus_(newStatus) &&
        orderNeedsCallCheck_(vals[38], vals[16], newStatus)) return callCheckRequiredResponse_(vals[8]);
    // A cancelled parcel that has just come back: its pieces were kept reserved until now (parcelStillOut_).
    var goodsBack = newStatus === 'Cancelled' && !wasReceived && admReturnReceived_(vals[ADM_COL_ADMIN_NOTE - 1]);
    var releaseHeld = goodsBack && !isTestOrder && newStatus === prevStatus && String(sheet.getRange(row, onlineOrderColumn_(sheet, 36)).getValue() || '').trim().toUpperCase() === 'RESERVED';
    var testStockStage = isTestOrder ? String(sheet.getRange(row, onlineOrderColumn_(sheet, 36)).getValue() || '').trim().toUpperCase() : '';
    var releaseTestReservation = isTestOrder && testStockStage === 'RESERVED' && (newStatus === 'Cancelled' || newStatus === 'Fake');
    if ((!isTestOrder || releaseTestReservation) && (newStatus !== prevStatus || releaseHeld) && typeof applyStockLifecycleForStatusChangeLocked_ === 'function') {
      try {
        applyStockLifecycleForStatusChangeLocked_(sheet, row, newStatus, goodsBack);
        stockHook = isTestOrder ? 'TEST_RESERVATION_RELEASED' : 'OK';
      } catch (stockErr) {
        var stockMessage = String(stockErr && stockErr.message || stockErr);
        if (stockMessage.indexOf('OUT_OF_STOCK:') === 0) {
          return { ok: false, error: 'OUT_OF_STOCK', message: 'পর্যাপ্ত available stock নেই। ' + stockMessage.slice('OUT_OF_STOCK:'.length) };
        }
        if (stockMessage.indexOf('VARIANT_NOT_TRACKED:') === 0) {
          return { ok: false, error: 'VARIANT_NOT_TRACKED', message: 'এই অর্ডারের নির্বাচিত সাইজের stock setup করা নেই। আগে Stock Analytics-এ সাইজটি track করুন।' };
        }
        if (stockMessage === 'STOCK_RECONFIRM_REQUIRES_REVIEW') {
          return { ok: false, error: 'STOCK_RECONFIRM_REQUIRES_REVIEW', message: 'এই অর্ডারটি ইতিমধ্যে Delivered/SOLD। পুনরায় Confirmed করতে হলে আগে Stock Ledger যাচাই করে ম্যানুয়াল সিদ্ধান্ত নিন; স্ট্যাটাস পরিবর্তন করা হয়নি।' };
        }
        if (stockMessage.indexOf('STOCK_LEDGER_MISMATCH:') === 0) {
          return { ok: false, error: 'STOCK_LEDGER_MISMATCH', message: 'Reserved stock-এর হিসাব অর্ডারের সাথে মিলছে না। স্ট্যাটাস বদলানো হয়নি; Stock Ledger মিলিয়ে নিন।' };
        }
        return { ok: false, error: 'STOCK_UPDATE_FAILED', message: 'স্টক যাচাই/আপডেট করা যায়নি; অর্ডারের স্ট্যাটাস বদলানো হয়নি। আবার চেষ্টা করুন।' };
      }
    }

    // ফোন কলামে শূন্য হারানো ঠেকাতে টেক্সট ফরম্যাট
    sheet.getRange(row, 3).setNumberFormat('@');
    // Only write editable cells; preserve product formulas, images, cart metadata and system notes.
    [2, 3, 5, 6, 8, 10].forEach(function (col) { sheet.getRange(row, onlineOrderColumn_(sheet, col)).setValue(vals[col - 1]); });
    sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE), 1, ADM_LAST_COL - ADM_COL_ADMIN_NOTE + 1)
      .setValues([vals.slice(ADM_COL_ADMIN_NOTE - 1, ADM_LAST_COL)]);
    if (callVerified && !isTestOrder) setOnlineOrderTrackingFlags_(sheet, row, { pv: Date.now() });
  } finally {
    lock.releaseLock();
  }

  var hooks = {};
  if (stockHook) hooks.stock = stockHook;
  if (!isTestOrder && newStatus === 'Fake' && prevStatus !== 'Fake') {
    try { hooks.autoBlock = admAutoBlockRepeatFake_(sheet, vals[2]); } catch (blockErr) { hooks.autoBlock = 'FAILED'; }
  }
  if (newStatus.toLowerCase() === 'confirmed') {
    var confirmedHooks = admRunConfirmedHooks_(sheet, row);
    hooks.capi = confirmedHooks.capi;
    hooks.courier = confirmedHooks.courier;
  }
  else if (isPurchaseStatus_(newStatus) && prevStatus !== newStatus) {
    // Skipped "Confirmed" (e.g. Pending → Shipped): still report the sale to Meta, once.
    try { var lateCapi = maybeSendConfirmedPurchaseCapiForRow_(sheet, row); hooks.capi = lateCapi && lateCapi.code; } catch (capiErr) { hooks.capi = 'ERR'; }
  }

  var fresh = admRowToOrder_(readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0], row);
  fresh.isTestOrder = admIsTestOrderRow_(sheet, row);
  return { ok: true, order: fresh, hooks: hooks };
}

function admRunConfirmedHooks_(sheet, row) {
  var out = { capi: null, courier: null };
  if (admIsTestOrderRow_(sheet, row)) return { capi: 'SKIP_TEST_ORDER', courier: 'SKIP_TEST_ORDER' };
  try {
    var capi = maybeSendConfirmedPurchaseCapiForRow_(sheet, row);
    out.capi = capi && capi.code;
  } catch (err) { out.capi = 'ERR'; }
  try {
    if (isAutoCourierEnabled_() && shouldAutoCourierOnConfirmed_()) {
      var vals = readOnlineOrderRows_(sheet, row, 1, 17)[0];
      if (!String(vals[10] || '').trim() && !String(vals[11] || '').trim()) {
        var res = tryAutoCourierForOrder_({
          sheet: sheet,
          row: row,
          orderId: String(vals[8] || ('MA-ROW-' + row)),
          name: String(vals[1] || ''),
          phone: String(vals[2] || ''),
          address: String(vals[5] || ''),
          design: String(vals[6] || ''),
          slotItems: designTextToSlotItems_(String(vals[6] || '')),
          qty: parseInt(String(vals[3] || '0'), 10) || 0,
          total: admNum_(vals[7]) - admNum_(sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADVANCE)).getValue()),
          payment: String(vals[14] || 'Cash On Delivery')
        });
        out.courier = res && res.ok ? 'SENT' : ((res && res.reason) || 'FAIL');
      } else {
        out.courier = 'ALREADY_SENT';
      }
    }
  } catch (err2) { out.courier = 'ERR'; }
  return out;
}

// ── Steadfast ──

function adminSendCourier_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  return admTellShipped_(adminSendCourierCore_(param_(e, 'OrderId'), param_(e, 'Courier'), String(param_(e, 'CallVerified') || '') === '1' ? 'yes' : 'ask'));
}

/** Internal entry point — no admin-session check. Used by the WhatsApp owner-approval flow
 * (courierApprovalDecide_, CourierApproval.gs) after the owner approves a held, risky order. */
function adminSendCourierByOrderId_(orderId) {
  return admTellShipped_(adminSendCourierCore_(orderId));
}

/** After the lock is released: the customer's WhatsApp message with the tracking number (WhatsAppShipped.gs). */
function admTellShipped_(res) {
  if (res && res.ok && typeof waShippedNotify_ === 'function') res.customerMessage = waShippedNotify_(res.order);
  return res;
}

// callCheck: 'ask' = refuse until the phone check is done, 'yes' = staff just confirmed it,
// empty = the owner's own WhatsApp approval (the parcel goes; the Purchase still waits for the check or delivery).
function adminSendCourierCore_(orderId, courierChoice, callCheck) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = admGetSheet_();
    var row = admFindRow_(sheet, orderId);
    if (!row) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
    var vals = readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0];
    var o = admRowToOrder_(vals, row);
    if (admIsTestOrderRow_(sheet, row)) return { ok: false, error: 'TEST_ORDER_BLOCKED', message: 'এটি TEST ORDER — কুরিয়ারে পাঠানো যাবে না।' };
    if (o.tracking || o.consignmentId) {
      return { ok: false, error: 'ALREADY_SENT', message: 'ইতিমধ্যে কুরিয়ারে পাঠানো হয়েছে: ' + (o.tracking || o.consignmentId) };
    }
    if (isPhoneBlocked_(o.phone)) {
      return { ok: false, error: 'BLOCKED', message: 'এই কাস্টমার ব্লক করা আছে।' };
    }
    if (o.status === 'Cancelled' || o.status === 'Fake') {
      return { ok: false, error: 'ORDER_NOT_ELIGIBLE', message: 'অর্ডারটি ' + o.status + ' হিসেবে চিহ্নিত, তাই কুরিয়ারে পাঠানো যাবে না।' };
    }
    if (!o.name || !o.phone || !o.address) {
      return { ok: false, error: 'MISSING_FIELDS', message: 'নাম, ফোন বা ঠিকানা খালি।' };
    }
    var advanceHold = typeof customerRuleHold_ === 'function' ? customerRuleHold_(sheet, row, false) : '';
    if (advanceHold) return { ok: false, error: 'ADVANCE_DUE', message: advanceHold };
    if (callCheck === 'ask' && orderNeedsCallCheck_(vals[38], vals[16], o.status)) return callCheckRequiredResponse_(o.orderId);
    if (callCheck === 'yes') setOnlineOrderTrackingFlags_(sheet, row, { pv: Date.now() });
    var gate = courierApprovalGate_(o);
    if (gate.gate === 'hold') return { ok: false, error: 'AWAITING_WHATSAPP_APPROVAL', message: gate.message };
    if (gate.gate === 'rejected') return { ok: false, error: 'REJECTED_VIA_WHATSAPP', message: gate.message };
    var codAmountForCourier = courierCodAmount_(o.payment, o.total, o.advance);
    var payload = {
      invoice: String(o.orderId || ('MA-ROW-' + row)).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40),
      recipient_name: o.name.slice(0, 100),
      recipient_phone: o.phone,
      recipient_address: o.address.slice(0, 250),
      cod_amount: codAmountForCourier,
      note: (o.courierNote || ('Order ' + o.orderId + ' · Qty ' + o.qty)).slice(0, 200),
      item_description: buildCourierItemDescription_({
        design: o.design,
        sizeText: o.size,
        slotItems: designTextToSlotItems_(o.design),
        qty: o.qty
      })
    };
    // Which courier: the one asked for, else the one saved on the order (Steadfast by default).
    var courier = /^pathao$/i.test(String(courierChoice || '').trim()) ? 'Pathao'
      : (String(courierChoice || '').trim() ? 'Steadfast' : (/^pathao$/i.test(String(o.courier || '')) ? 'Pathao' : 'Steadfast'));
    if (courier === 'Pathao') {
      var pres;
      try {
        pres = pathaoCreateOrder_({
          orderId: payload.invoice, name: payload.recipient_name, phone: payload.recipient_phone,
          address: payload.recipient_address, amountToCollect: codAmountForCourier,
          itemQuantity: Math.max(1, Number(o.qty) || 1), itemDescription: payload.item_description,
          specialInstruction: payload.note
        });
      } catch (pErr) {
        return { ok: false, error: 'COURIER_FAIL', message: 'Pathao: ' + String(pErr && pErr.message ? pErr.message : pErr).slice(0, 200) };
      }
      if (!pres || !pres.ok || !pres.consignmentId) {
        return { ok: false, error: 'COURIER_FAIL', message: (pres && pres.message) || 'Pathao পার্সেল তৈরি হয়নি।' };
      }
      var pcid = String(pres.consignmentId);
      sheet.getRange(row, onlineOrderColumn_(sheet, 10), 1, 4).setValues([['Shipped', pcid, pcid, 'pending']]);
      sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_COURIER)).setValue('Pathao');
      return { ok: true, courier: 'Pathao', tracking: pcid, consignmentId: pcid, order: admRowToOrder_(readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0], row) };
    }
    var res;
    try {
      res = steadfastPlaceOrder_(payload);
    } catch (apiErr) {
      return { ok: false, error: 'COURIER_FAIL', message: String(apiErr && apiErr.message ? apiErr.message : apiErr).slice(0, 200) };
    }
    var c = res && res.consignment ? res.consignment : null;
    if (!c) {
      var msg = '';
      try { msg = JSON.stringify(res).slice(0, 200); } catch (jerr) {}
      return { ok: false, error: 'COURIER_FAIL', message: 'Steadfast পার্সেল তৈরি হয়নি। ' + msg };
    }
    sheet.getRange(row, onlineOrderColumn_(sheet, 10), 1, 4).setValues([['Shipped', c.tracking_code || '', c.consignment_id || '', c.status || 'in_review']]);
    sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_COURIER)).setValue('Steadfast');
    return {
      ok: true,
      tracking: c.tracking_code || '',
      consignmentId: c.consignment_id || '',
      order: admRowToOrder_(readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0], row)
    };
  } finally {
    lock.releaseLock();
  }
}

// ── COD settlement ledger ──
// Append-only records: partial payouts are supported; order totals are never overwritten.
function admCourierSettlementSheet_() {
  return ensureSheet_('Courier Settlements', [
    'Settlement ID', 'Order ID', 'Courier', 'Consignment ID', 'Tracking Code',
    'COD Due', 'Received Amount', 'Transaction Reference', 'Settlement Date',
    'Note', 'Recorded At', 'Recorded By'
  ]);
}

function admCourierSettlementData_() {
  var sheet = admCourierSettlementSheet_();
  var last = sheet.getLastRow();
  return last >= 2 ? sheet.getRange(2, 1, last - 1, 12).getValues() : [];
}

function admCourierSettlementList_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var sheet = admGetSheet_();
  var rows = admReadAll_(sheet);
  var ledger = admCourierSettlementData_();
  var paid = {}, recent = [], totalDue = 0, totalReceived = 0, partialDone = partialSettled_(), refusedPaid = partialRefused_();
  ledger.forEach(function (r) {
    var id = String(r[1] || '').trim();
    var amount = admNum_(r[6]);
    if (id) paid[id] = (paid[id] || 0) + amount;
    recent.push({
      settlementId: String(r[0] || ''),
      orderId: id,
      courier: String(r[2] || ''),
      amount: amount,
      reference: String(r[7] || ''),
      date: formatCell_(r[8]),
      recordedAt: formatCell_(r[10])
    });
  });
  recent.reverse();
  recent = recent.slice(0, 50);
  var orders = [];
  rows.forEach(function (r, i) {
    if (!r[1] && !r[2]) return;
    var o = admRowToOrder_(r, i + 2);
    var status = String(o.status || '').toLowerCase();
    var courierStatus = String(o.courierStatus || '').toLowerCase();
    var isDelivered = status === 'delivered' || courierStatus === 'delivered';
    if (partialIsCourier_(o.courierStatus) && !partialDone[o.orderId]) return; // the amount collected is not known yet
    var isClosedBad = /cancel|return|fake/.test(status) || /cancel|return|fake/.test(courierStatus);
    // Nothing kept, but the delivery charge was paid to the courier: that money is still due to the shop.
    if (refusedPaid[o.orderId] && status === 'cancelled') { isDelivered = true; isClosedBad = false; }
    var payment = String(o.payment || '').trim();
    // Courier-collected cash: COD orders and partial-advance (bKash/Nagad) orders with a due.
    var courierDue = admCourierCashDue_(o);
    if (!isDelivered || isClosedBad || !(courierDue > 0) || !o.orderId) return;
    var settled = Math.round((paid[o.orderId] || 0) * 100) / 100;
    var remaining = Math.max(0, Math.round((courierDue - settled) * 100) / 100);
    totalDue += courierDue;
    totalReceived += settled;
    orders.push({
      orderId: o.orderId, date: o.time, customer: o.name, phone: o.phone,
      courier: o.courier || 'Steadfast', tracking: o.tracking,
      consignmentId: o.consignmentId, codDue: courierDue, received: settled,
      remaining: remaining, status: remaining <= 0 ? 'Settled' : settled > 0 ? 'Partial' : 'Due'
    });
  });
  orders.sort(function (a, b) { return b.remaining - a.remaining || String(b.date).localeCompare(String(a.date)); });
  return {
    ok: true, orders: orders, recent: recent,
    summary: {
      deliveredCodOrders: orders.length,
      totalDue: Math.round(totalDue * 100) / 100,
      totalReceived: Math.round(totalReceived * 100) / 100,
      outstanding: Math.max(0, Math.round((totalDue - totalReceived) * 100) / 100)
    }
  };
}

function admCourierSettlementSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var orderId = admCellText_(param_(e, 'OrderId'), 80).trim();
  var amount = admMoneyParam_(e, 'Amount', 0);
  var reference = admCellText_(param_(e, 'Reference'), 100).trim();
  var date = String(param_(e, 'SettlementDate') || '').trim();
  var note = admCellText_(param_(e, 'Note'), 240);
  if (!orderId) return { ok: false, error: 'ORDER_REQUIRED', message: 'অর্ডার নির্বাচন করুন।' };
  if (!(amount > 0)) return { ok: false, error: 'INVALID_AMOUNT', message: 'প্রাপ্ত টাকার পরিমাণ শূন্যের বেশি হতে হবে।' };
  if (reference.length < 3) return { ok: false, error: 'REFERENCE_REQUIRED', message: 'ব্যাংক/MFS ট্রানজ্যাকশন রেফারেন্স দিন।' };
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'INVALID_DATE', message: 'তারিখ YYYY-MM-DD ফরম্যাটে দিন।' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var orderSheet = admGetSheet_();
    var row = admFindRow_(orderSheet, orderId);
    if (!row) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
    var order = admRowToOrder_(readOnlineOrderRows_(orderSheet, row, 1, ADM_LAST_COL)[0], row);
    var status = String(order.status || '').toLowerCase();
    var courierStatus = String(order.courierStatus || '').toLowerCase();
    var delivered = status === 'delivered' || courierStatus === 'delivered';
    var closedBad = /cancel|return|fake/.test(status) || /cancel|return|fake/.test(courierStatus);
    if (status === 'cancelled' && partialRefused_()[orderId]) { delivered = true; closedBad = false; }
    var isCod = admCourierCashDue_(order) > 0;
    if (!delivered || closedBad) return { ok: false, error: 'NOT_DELIVERED', message: 'শুধু Delivered এবং Return/Cancel নয়—এমন অর্ডারের COD জমা নেওয়া যাবে।' };
    if (!isCod) return { ok: false, error: 'NOT_COD', message: 'এটি Cash on Delivery অর্ডার নয়।' };
    var ledgerSheet = admCourierSettlementSheet_();
    var ledger = admCourierSettlementData_();
    var paid = 0;
    for (var i = 0; i < ledger.length; i++) {
      if (String(ledger[i][1] || '').trim() !== orderId) continue;
      paid += admNum_(ledger[i][6]);
      if (String(ledger[i][7] || '').trim().toLowerCase() === reference.toLowerCase()) {
        return { ok: false, error: 'DUPLICATE_REFERENCE', message: 'এই অর্ডারে একই ট্রানজ্যাকশন রেফারেন্স আগে সংরক্ষিত হয়েছে।' };
      }
    }
    var remaining = Math.max(0, Math.round((order.due - paid) * 100) / 100);
    if (remaining <= 0) return { ok: false, error: 'ALREADY_SETTLED', message: 'এই অর্ডারের COD সম্পূর্ণ জমা হয়েছে।' };
    if (amount > remaining + 0.009) return { ok: false, error: 'AMOUNT_EXCEEDS_DUE', message: 'বাকি পাওনা ' + remaining + ' টাকার বেশি জমা দেখানো যাবে না।' };
    var settlementId = 'CS-' + Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
    var actor = admCellText_(v.email || v.name || 'admin', 100);
    appendRow_(ledgerSheet, [
      settlementId, orderId, admCellText_(order.courier || 'Steadfast', 40),
      admCellText_(order.consignmentId, 80), admCellText_(order.tracking, 80),
      order.due, amount, reference, date || Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd'),
      note, new Date(), actor
    ]);
    var received = Math.round((paid + amount) * 100) / 100;
    return {
      ok: true, settlementId: settlementId, orderId: orderId,
      received: received, remaining: Math.max(0, Math.round((order.due - received) * 100) / 100)
    };
  } finally {
    lock.releaseLock();
  }
}

// ── Returned parcels: has the courier actually handed the parcel back? ──

// Marker written into the admin note when a returned parcel is received (also used by Scan to Return).
var ADM_RETURN_RECEIVED_MARKERS = ['ফেরত বুঝে পাওয়া গেছে', 'কুরিয়ার থেকে প্যাকেজ ফেরত এসেছে'];

function admReturnReceived_(note) {
  var n = String(note || '');
  for (var i = 0; i < ADM_RETURN_RECEIVED_MARKERS.length; i++) if (n.indexOf(ADM_RETURN_RECEIVED_MARKERS[i]) !== -1) return true;
  return false;
}

// 'full' = the whole parcel comes back, 'partial' = some items come back, '' = nothing to receive.
function admReturnKind_(o) {
  var shipped = !!(o.tracking || o.consignmentId);
  if (!shipped) return '';
  var cs = String(o.courierStatus || '').toLowerCase();
  var st = String(o.status || '').toLowerCase();
  if (cs.indexOf('partial') !== -1) return st === 'cancelled' ? 'full' : 'partial'; // cancelled = nothing was kept
  if (cs.indexOf('return') !== -1 || cs.indexOf('cancel') !== -1) return 'full';
  if (st === 'cancelled') return 'full';
  return '';
}

function admReturnList_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var rows = admReadAll_(admGetSheet_());
  var pending = [], received = [], settled = partialSettled_(), unsettled = 0;
  rows.forEach(function (r, i) {
    if (!r[1] && !r[2]) return;
    var o = admRowToOrder_(r, i + 2);
    var kind = admReturnKind_(o);
    if (!kind || !o.orderId) return;
    var item = {
      orderId: o.orderId, date: o.time, customer: o.name, phone: o.phone, courier: o.courier,
      tracking: o.tracking, consignmentId: o.consignmentId, status: o.status, courierStatus: o.courierStatus,
      kind: kind, total: o.total, items: o.items.slice(0, 4), adminNote: o.adminNote
    };
    item.received = admReturnReceived_(o.adminNote);
    // Partial: what was kept and paid must also be entered, else sales and stock stay wrong.
    if (kind === 'partial' && !settled[o.orderId] && !/cancel|return|fake/i.test(o.status)) {
      item.needsAmount = true; unsettled++;
      item.lines = partialLines_(r[32]); item.qty = o.qty; item.charge = o.charge; item.advance = o.advance;
    }
    (item.received && !item.needsAmount ? received : pending).push(item);
  });
  pending.reverse();
  received.reverse();
  return { ok: true, pending: pending, received: received.slice(0, 50), summary: { pending: pending.length, received: received.length, unsettled: unsettled } };
}

// ── Staff ──

function adminStaffList_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var sheet = getAdminsSheet_();
  var lastRow = sheet.getLastRow();
  var names = [];
  if (lastRow >= 2) {
    var data = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
    for (var i = 0; i < data.length; i++) {
      var status = String(data[i][5] || 'active').toLowerCase();
      var name = String(data[i][2] || data[i][0] || '').trim();
      if (name && status !== 'disabled' && status !== 'blocked' && names.indexOf(name) === -1) names.push(name);
    }
  }
  return { ok: true, staff: names };
}

/** The balance Steadfast holds for the shop (dashboard button). Read only; the courier's raw answer is never passed on. */
function adminCourierBalance_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  try {
    var res = steadfastApiRequest_('get', '/get_balance', null) || {};
    var raw = res.current_balance != null ? res.current_balance : res.balance;
    if (raw != null && String(raw).trim() !== '' && isFinite(Number(raw))) return { ok: true, courier: 'Steadfast', balance: Number(raw) };
  } catch (err) {
    if (String(err && err.message || '').indexOf('STEADFAST_KEYS_MISSING') !== -1) return { ok: false, error: 'STEADFAST_KEYS_MISSING', message: 'Steadfast API key সেট করা নেই।' };
  }
  return { ok: false, error: 'COURIER_UNAVAILABLE', message: 'Steadfast থেকে এখন ব্যালেন্স পাওয়া যাচ্ছে না।' };
}

// ── Router (Code.gs doPost থেকে কল হয়) ──

function handleAdminOrderRequest_(type, e) {
  try {
    switch (type) {
      case 'AdminCourierTracking': return adminCourierTracking_(e);
      case 'AdminCourierSettlementList': return admCourierSettlementList_(e);
      case 'AdminReturnList': return admReturnList_(e);
      case 'AdminPartialDeliverySave': return adminPartialDeliverySave_(e);
      case 'AdminCourierSettlementSave': return admCourierSettlementSave_(e);
      case 'AdminOrderList': return adminOrderList_(e);
      case 'AdminOrderGet': return adminOrderGet_(e);
      case 'AdminOrderUpdate': return adminOrderUpdate_(e);
      case 'AdminFraudCheck': return adminFraudCheck_(e);
      case 'AdminSmartPosFraudCheck': return checkSmartPosFraudForOrder_(e);
      case 'AdminSmartPosPhoneCheck': return checkSmartPosFraudForPhone_(e);
      case 'AdminCourierPerformance': return adminCourierPerformance_(e);
      case 'AdminCourierBalance': return adminCourierBalance_(e);
      case 'AdminBlockCustomer': return adminBlockCustomer_(e);
      case 'AdminSendCourier': return adminSendCourier_(e);
      case 'AdminWaConfirmSend': return waConfirmSend_(e);
      case 'AdminWaInvoiceSend': return waInvoiceSend_(e);
      case 'AdminOrderStaff': return adminStaffList_(e);
      case 'AdminManualOrderCreate': return adminManualOrderCreate_(e);
      case 'AdminOrderCreate': return adminOrderCreateFull_(e);
      case 'AdminCustomerLookup': return adminCustomerLookup_(e);
      case 'AdminCouponCheck': return adminCouponCheck_(e);
      case 'AdminAdvanceDecision': return adminAdvanceDecision_(e);
      case 'AdminCustomerRuleGet': return adminCustomerRuleGet_(e);
      case 'AdminCustomerRuleSave': return adminCustomerRuleSave_(e);
    }
  } catch (err) {
    var code = String(err && err.message ? err.message : err);
    if (code === 'NO_SHEET') return { ok: false, error: 'NO_SHEET', message: 'Online Order শীট পাওয়া যায়নি।' };
    if (code === 'HEADER_CONFLICT') return { ok: false, error: code, message: 'অর্ডার শীটের AN–AU কলামে অন্য তথ্য আছে। কলামগুলো যাচাই করতে হবে।' };
    if (code === 'INVALID_AMOUNT') return { ok: false, error: code, message: 'চার্জ, ডিসকাউন্ট ও অ্যাডভান্সে সঠিক শূন্য বা ধনাত্মক সংখ্যা দিন।' };
    return { ok: false, error: 'SERVER_ERROR', message: code.slice(0, 200) };
  }
  return null;
}

// Editor-only setup check: initialize empty panel headers and log aggregates, never order details.
// This function is deliberately absent from the public doPost router.
function adminOrderPanelSetupAudit() {
  var sheet = admGetSheet_();
  var rows = admReadAll_(sheet);
  var seen = {};
  var result = { panelHeadersReady: true, orders: 0, missingOrderIds: 0, duplicateOrderIds: 0 };
  rows.forEach(function (row) {
    if (!row[1] && !row[2]) return;
    result.orders++;
    var id = String(row[8] || '').trim();
    if (!id) result.missingOrderIds++;
    else if (seen[id]) result.duplicateOrderIds++;
    else seen[id] = true;
  });
  console.log('ADMIN_ORDER_PANEL_AUDIT ' + JSON.stringify(result));
  return result;
}

// Owner runs once from the Apps Script editor. Fills only blank IDs on existing order rows.
function repairMissingAdminOrderIds() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = admGetSheet_();
    var rows = admReadAll_(sheet);
    var used = {};
    rows.forEach(function (row) { var id = String(row[8] || '').trim(); if (id) used[id] = true; });
    var repaired = 0;
    for (var i = 0; i < rows.length; i++) {
      if ((!rows[i][1] && !rows[i][2]) || String(rows[i][8] || '').trim()) continue;
      var id;
      do { id = 'MA-LEGACY-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase(); } while (used[id]);
      sheet.getRange(i + 2, onlineOrderColumn_(sheet, 9)).setValue(id);
      used[id] = true;
      repaired++;
    }
    console.log('ADMIN_ORDER_ID_REPAIR ' + JSON.stringify({ repaired: repaired }));
    return { ok: true, repaired: repaired };
  } finally { lock.releaseLock(); }
}

// ── Auto-block & manual orders ──

/** একই নম্বরে এতগুলো Fake অর্ডার হলে নম্বরটি স্বয়ংক্রিয়ভাবে Blocked শিটে যায়। */
var ADM_AUTO_BLOCK_FAKE_COUNT = 2;

function admAutoBlockRepeatFake_(sheet, phoneRaw) {
  var phone = normalizePhone_(phoneRaw);
  if (!/^01\d{9}$/.test(phone)) return 'SKIPPED';
  var h = admHistoryForPhone_(admReadHistory_(sheet), phone, '');
  if (h.stats.fake < ADM_AUTO_BLOCK_FAKE_COUNT) return 'BELOW_THRESHOLD';
  if (Object.prototype.hasOwnProperty.call(admBlockedMap_(), phone)) return 'ALREADY_BLOCKED';
  appendRow_(admBlockedSheet_(), [phone, 'স্বয়ংক্রিয়: ' + h.stats.fake + 'টি Fake অর্ডার', new Date(), 'auto']);
  return 'BLOCKED';
}

/**
 * WhatsApp/ফোনে পাওয়া অর্ডার অ্যাডমিন প্যানেল থেকে যোগ করা। বিদ্যমান
 * submitWhatsappMiniOrder ব্যবহার করে: Order ID, তারিখ ও ডেলিভারি চার্জ নিজে বসে।
 */
function adminManualOrderCreate_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (/^01\d{9}$/.test(phone) && Object.prototype.hasOwnProperty.call(admBlockedMap_(), phone) &&
      String(param_(e, 'AllowBlocked') || '') !== '1') {
    return { ok: false, error: 'PHONE_BLOCKED', message: 'এই নম্বরটি Blocked তালিকায় আছে। নিশ্চিত হলে আবার চেষ্টা করুন।' };
  }
  var notes = admCellText_(param_(e, 'Notes'), 300);
  var by = String(v.email || v.phone || v.name || 'admin');
  var res = submitWhatsappMiniOrder({
    name: admCellText_(param_(e, 'Name'), 80),
    phone: phone,
    district: admCellText_(param_(e, 'District'), 60),
    address: admCellText_(param_(e, 'Address'), 400),
    design: admCellText_(param_(e, 'Design'), 1000),
    qty: param_(e, 'Qty'),
    total: param_(e, 'Total'),
    payment: admCellText_(param_(e, 'Payment'), 40) || 'Cash On Delivery',
    txn: admCellText_(param_(e, 'Txn'), 80),
    notes: (notes ? notes + ' | ' : '') + 'যোগ করেছেন: ' + by,
    sendCourierNow: false
  });
  if (!res || !res.ok) return { ok: false, error: 'INVALID_ORDER', message: (res && res.message) || 'অর্ডার যোগ করা যায়নি।' };
  return { ok: true, orderId: res.orderId, row: res.row };
}

/* ───────────── Full "Add new order" page (admin-order-new.html), WooCommerce-style ───────────── */

var ADM_CREATE_STATUSES = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
var ADM_SOURCES = ['Website', 'Facebook', 'WhatsApp', 'Phone', 'Instagram', 'TikTok', 'Walk-in', 'Other'];

/** Items from the page: [{id,name,size,type,price,qty,category}] → validated cart items (same shape as the website cart). */
function admParseCreateItems_(raw) {
  var list;
  try { list = JSON.parse(String(raw || '[]')); } catch (err) { list = null; }
  if (!Array.isArray(list) || !list.length) throw new Error('NO_ITEMS');
  if (list.length > 30) throw new Error('TOO_MANY_ITEMS');
  return list.map(function (it) {
    var name = String(it && it.name || '').replace(/\s+/g, ' ').trim().slice(0, 150);
    var qty = Number(it && it.qty);
    var price = Number(it && it.price);
    if (!name) throw new Error('ITEM_NAME');
    if (!isFinite(qty) || qty < 1 || qty > 100 || Math.floor(qty) !== qty) throw new Error('ITEM_QTY');
    if (!isFinite(price) || price < 0 || price > 1000000) throw new Error('ITEM_PRICE');
    return {
      id: String(it && it.id || '').trim().slice(0, 80) || ('CUSTOM-' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 30)),
      name: name,
      qty: qty,
      price: Math.round(price * 100) / 100,
      size: String(it && it.size || '').trim().slice(0, 160),
      // The page writes the colour in the name, as website orders do; stock rows such as "BLACK · 48" need it by itself.
      color: ((/\[Color:\s*([^\]]+)\]/.exec(name) || [])[1] || '').trim().slice(0, 80),
      productType: String(it && it.type || '').trim().slice(0, 80),
      category: String(it && it.category || '').trim().slice(0, 80)
    };
  });
}

/** One line per item, in the same style as website orders. */
function admCreateDesignText_(items) {
  return items.map(function (it, i) {
    var extra = [it.productType, it.size].filter(Boolean).join(' · ');
    return (i + 1) + '. ' + it.name + (extra ? ' (' + extra + ')' : '') + ' × ' + it.qty + ' = ৳' + Math.round(it.price * it.qty).toLocaleString('en-US');
  }).join('\n');
}

/** 'yyyy-mm-dd' + 'HH:mm' (Dhaka) → { stamp: 'dd-MM-yyyy HH:mm:ss', ymd: 'yyyyMMdd' }; defaults to now. */
function admCreateTimestamp_(dateStr, timeStr, nowMs) {
  var now = Number(nowMs) || Date.now();
  var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  var t = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || '').trim());
  if (!d) {
    var dh = new Date(now + 6 * 3600000).toISOString();
    d = [null, dh.slice(0, 4), dh.slice(5, 7), dh.slice(8, 10)];
    if (!t) t = [null, dh.slice(11, 13), dh.slice(14, 16)];
  }
  if (!t) t = [null, '00', '00'];
  var y = +d[1], mo = +d[2], da = +d[3], h = +t[1], mi = +t[2];
  var check = new Date(Date.UTC(y, mo - 1, da));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da || h > 23 || mi > 59) throw new Error('INVALID_DATE');
  var whenMs = Date.UTC(y, mo - 1, da, h, mi) - 6 * 3600000;
  if (whenMs > now + 24 * 3600000) throw new Error('FUTURE_DATE');
  if (whenMs < now - 400 * 24 * 3600000) throw new Error('TOO_OLD_DATE');
  function p2(n) { return ('0' + n).slice(-2); }
  return { stamp: p2(da) + '-' + p2(mo) + '-' + y + ' ' + p2(h) + ':' + p2(mi) + ':00', ymd: '' + y + p2(mo) + p2(da) };
}

function admCreateError_(code) {
  var m = {
    NO_ITEMS: 'অন্তত একটি পণ্য যোগ করুন।', TOO_MANY_ITEMS: 'একটি অর্ডারে সর্বোচ্চ ৩০টি পণ্য।', ITEM_NAME: 'প্রতিটি পণ্যের নাম দিন।',
    ITEM_QTY: 'পরিমাণ ১–১০০-এর মধ্যে পূর্ণ সংখ্যা দিন।', ITEM_PRICE: 'পণ্যের দাম সঠিক দিন।', INVALID_DATE: 'তারিখ বা সময় সঠিক নয়।',
    FUTURE_DATE: 'ভবিষ্যতের তারিখ দেওয়া যাবে না।', TOO_OLD_DATE: 'এক বছরের বেশি পুরোনো তারিখ দেওয়া যাবে না।', INVALID_AMOUNT: 'চার্জ, ডিসকাউন্ট ও অ্যাডভান্সে শূন্য বা ধনাত্মক সংখ্যা দিন।'
  };
  return { ok: false, error: code, message: m[code] || code };
}

function adminOrderCreateFull_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  return admOrderCreate_(e, String(v.name || v.email || v.phone || 'admin'));
}

/** The order itself, after the caller has been checked: the admin page above, or a summary sent in a chat (ChatOrder.gs). */
function admOrderCreate_(e, by) {
  var name = String(param_(e, 'Name') || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: 'INVALID_NAME', message: 'ক্রেতার সঠিক নাম দিন।' };
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01\d{9}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ১১ ডিজিট মোবাইল নম্বর দিন।' };
  var address = String(param_(e, 'Address') || '').replace(/\s+/g, ' ').trim();
  if (address.length < 8 || address.length > 400) return { ok: false, error: 'INVALID_ADDRESS', message: 'সম্পূর্ণ ঠিকানা দিন (কমপক্ষে ৮ অক্ষর)।' };
  var district = admCellText_(String(param_(e, 'District') || '').trim(), 60);
  var status = String(param_(e, 'Status') || 'Pending').trim();
  if (ADM_CREATE_STATUSES.indexOf(status) === -1) return { ok: false, error: 'INVALID_STATUS', message: 'অবৈধ স্ট্যাটাস।' };
  var source = String(param_(e, 'Source') || 'Phone').trim();
  if (ADM_SOURCES.indexOf(source) === -1) source = 'Other';

  if (String(param_(e, 'AllowBlocked') || '') !== '1') {
    var blocked = admBlockedMap_();
    if (blocked[phone] !== undefined) return { ok: false, error: 'PHONE_BLOCKED', message: 'এই নম্বরটি Blocked তালিকায় আছে।' };
  }

  var items, when, charge, discount, advance;
  try {
    items = admParseCreateItems_(param_(e, 'ItemsJSON'));
    when = admCreateTimestamp_(param_(e, 'Date'), param_(e, 'Time'));
    charge = admMoneyParam_(e, 'Charge', 0);
    discount = admMoneyParam_(e, 'Discount', 0);
    advance = admMoneyParam_(e, 'Advance', 0);
  } catch (inputErr) {
    return admCreateError_(String(inputErr && inputErr.message || inputErr));
  }
  // A size typed by hand, or one with no stock row: the admin may still sell it. Such a line is marked so that no stock
  // is reserved now nor when the order is confirmed, delivered or cancelled. Counted sizes always use the stock.
  var uncounted = [];
  if (String(param_(e, 'AllowUntracked') || '') === '1') {
    var stockRows = ensureStockVariantsSheet_().getDataRange().getValues();
    items.forEach(function (it) {
      if (!untrackedStockVariantLabels_([it], stockRows).length) return;
      it.noStock = true; uncounted.push(it.name.slice(0, 50) + (it.size ? ' · ' + it.size : ''));
    });
  }
  var qty = items.reduce(function (s, it) { return s + it.qty; }, 0);
  var subtotal = items.reduce(function (s, it) { return s + it.price * it.qty; }, 0);
  var couponCode = String(param_(e, 'CouponCode') || '').trim().toUpperCase();
  var coupon = { discount: 0, rowIndex: null };
  if (couponCode) {
    var c = validateCouponCode_(couponCode, subtotal);
    if (!c.ok) return { ok: false, error: 'COUPON_' + (c.error || 'INVALID'), message: c.message || 'কুপন প্রযোজ্য নয়।' };
    coupon = { discount: Number(c.discount) || 0, rowIndex: c.rowIndex };
  }
  var total = Math.max(0, Math.round((subtotal + charge - discount - coupon.discount) * 100) / 100);
  if (total < 1) return { ok: false, error: 'INVALID_TOTAL', message: 'মোট টাকা শূন্যের বেশি হতে হবে।' };
  if (advance > total) return { ok: false, error: 'INVALID_ADVANCE', message: 'অ্যাডভান্স মোট টাকার বেশি হতে পারে না।' };

  var payment = admCellText_(String(param_(e, 'Payment') || 'Cash On Delivery').trim() || 'Cash On Delivery', 60);
  var txn = admCellText_(param_(e, 'Txn'), 80);
  var customerNote = admCellText_(param_(e, 'CustomerNote'), 300);
  var adminNote = admCellText_([String(param_(e, 'AdminNote') || '').trim(), uncounted.length ? 'স্টক থেকে কমেনি: ' + uncounted.join('; ') : '', 'যোগ করেছেন: ' + by].filter(Boolean).join(' | '), 500);
  var courierNote = admCellText_(param_(e, 'CourierNote'), 300);
  var email = String(param_(e, 'Email') || '').trim().toLowerCase().slice(0, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) email = '';
  var design = admCreateDesignText_(items);

  var sheet = admGetSheet_();
  ensureOnlineOrderHeaders_(sheet);
  ensureOnlineOrderImageHeaders_(sheet);
  ensureOnlineOrderMetaFieldHeaders_(sheet);
  ensureCouponMetaHeaders_(sheet);
  ensureOnlineOrderStockStageHeader_(sheet);
  ensureOnlineOrderSourceHeader_(sheet);
  ensureOnlineOrderTrackingEventIdHeader_(sheet);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var row = 0, reserved = 0, orderId = '', stockNote = '';
  try {
    for (var t = 0; t < 20 && (!orderId || admFindRow_(sheet, orderId)); t++) orderId = 'MA-' + when.ymd + '-' + (Math.floor(Math.random() * 9000) + 1000);
    try {
      reserved = reserveStockForOrderItems_(items, orderId, 'admin:' + by);
    } catch (stockErr) {
      var sm = String(stockErr && stockErr.message || stockErr);
      if (sm.indexOf('OUT_OF_STOCK:') === 0) return { ok: false, error: 'OUT_OF_STOCK', message: 'পর্যাপ্ত স্টক নেই: ' + sm.slice(13) };
      if (sm.indexOf('VARIANT_NOT_TRACKED:') === 0) return { ok: false, error: 'VARIANT_NOT_TRACKED', message: 'এই পণ্যের নির্বাচিত সাইজের স্টক সেটআপ করা নেই। সাইজ ঠিক করুন বা স্টক প্যানেলে সাইজটি যোগ করুন।' };
      throw stockErr;
    }
    row = appendOnlineOrderRowLocked_(sheet, [
      when.stamp, admCellText_(name, 80), phone, qty, charge, admCellText_(address, 400), design, String(total), orderId,
      'Pending', '', '', '', district, payment, txn, customerNote
    ], formatOnlineOrderSizes_(items, design));
    sheet.getRange(row, 3).setNumberFormat('@');
    sheet.getRange(row, onlineOrderColumn_(sheet, 30), 1, 3).setValues([[email, '', '']]);
    sheet.getRange(row, onlineOrderColumn_(sheet, 33), 1, 6).setValues([[
      JSON.stringify(items), couponCode, coupon.discount, reserved > 0 ? 'RESERVED' : 'NEW', source, 'admin_' + orderId
    ]]);
    sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE), 1, ADM_LAST_COL - ADM_COL_ADMIN_NOTE + 1).setValues([[
      adminNote, courierNote, advance, discount, '', source, 'Steadfast'
    ]]);
    if (status !== 'Pending') {
      try {
        if (typeof applyStockLifecycleForStatusChangeLocked_ === 'function') applyStockLifecycleForStatusChangeLocked_(sheet, row, status);
        sheet.getRange(row, onlineOrderColumn_(sheet, 10)).setValue(status);
      } catch (lifeErr) {
        stockNote = 'স্ট্যাটাস Pending রাখা হয়েছে: স্টক আপডেট করা যায়নি (' + String(lifeErr && lifeErr.message || lifeErr).slice(0, 80) + ')';
        status = 'Pending';
      }
    }
  } catch (err) {
    if (row) { try { sheet.getRange(row, 1, 1, sheet.getLastColumn()).clearContent(); } catch (clearErr) {} }
    if (reserved > 0) { try { releaseStockForOrderItems_(items, orderId, 'admin-create-rollback'); } catch (relErr) {} }
    throw err;
  } finally {
    lock.releaseLock();
  }

  try { flagNewOrderRisk_(sheet, row, phone, orderId); } catch (riskErr) {}
  try { formatOnlineOrderProductCell_(sheet, row, design); } catch (fmtErr) {}
  try { setupOrderStatusDropdown_(sheet); } catch (ddErr) {}
  if (coupon.rowIndex != null) { try { incrementCouponUsage_(coupon.rowIndex); } catch (incErr) {} }
  var hooks = {};
  if (status === 'Confirmed') { try { hooks = admRunConfirmedHooks_(sheet, row) || {}; } catch (hookErr) {} }
  else if (isPurchaseStatus_(status)) { try { var cr = maybeSendConfirmedPurchaseCapiForRow_(sheet, row); hooks = { capi: cr && cr.code }; } catch (hookErr2) {} }
  return { ok: true, orderId: orderId, row: row, total: total, status: status, stockNote: stockNote, hooks: hooks };
}

/** Customer search by phone: last name/address/district/email from earlier orders, plus history and block status. */
function adminCustomerLookup_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01\d{9}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক মোবাইল নম্বর দিন।' };
  var sheet = admGetSheet_();
  var rows = admReadAll_(sheet);
  var last = null;
  for (var i = rows.length - 1; i >= 0; i--) {
    if (normalizePhone_(rows[i][2]) === phone && String(rows[i][1] || '').trim()) { last = rows[i]; break; }
  }
  var hist = admHistoryForPhone_(rows, phone, '');
  var blocked = admBlockedMap_();
  return {
    ok: true, found: !!last, phone: phone,
    name: last ? String(last[1] || '') : '', address: last ? String(last[5] || '') : '', district: last ? String(last[13] || '') : '',
    email: last ? String(last[29] || '') : '',
    stats: hist.stats, risk: hist.risk, successRate: hist.successRate, recent: (hist.recent || []).slice(0, 5),
    blocked: blocked[phone] !== undefined
  };
}

/** Coupon preview for the page (does not count a use). */
function adminCouponCheck_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var res = validateCouponCode_(param_(e, 'Code'), parseFloat(param_(e, 'Subtotal')) || 0);
  return res.ok ? { ok: true, discount: res.discount, message: res.message } : { ok: false, error: res.error, message: res.message };
}

/** Cash the courier collects for an order (0 when fully paid online). Old rows may write COD as "COD". */
function admCourierCashDue_(o) {
  var payment = String(o.payment || '').trim();
  var due = Math.max(0, Number(o.due) || 0); // total minus the recorded advance
  if (!payment || /cash\s*on\s*delivery|\bcod\b/i.test(payment)) return due;
  return (Number(o.advance) || 0) > 0 ? due : 0;
}

/**
 * Cash the courier must collect. COD orders: total minus any advance already recorded.
 * Online-paid orders with a recorded advance (partial plans): the rest. Online-paid orders
 * with no advance recorded (older full-payment orders): 0, as before.
 */
function courierCodAmount_(payment, total, advance) {
  var t = Math.max(0, parseFloat(total) || 0);
  var a = Math.max(0, parseFloat(advance) || 0);
  if (/cash\s*on\s*delivery/i.test(String(payment || 'Cash On Delivery'))) return Math.max(0, t - a);
  return a > 0 ? Math.max(0, t - a) : 0;
}
