/**
 * Public order tracking (order-track page, support chat) and the customer's own change / cancel request.
 *   GET  RecordType=OrderTrack          Phone, OrderId?            → { ok, orders: [...] }
 *   POST RecordType=OrderChangeRequest  Phone, OrderId, Kind, Text → { ok, message }
 *
 * Privacy: a phone number alone is known to many people, so it only shows how far each order has come.
 * Product, price, tracking number and the request buttons need the order ID as well.
 */
var ORDER_TRACK_DAYS_ = { inside: [2, 3], outside: [3, 5], unknown: [2, 5] };

/** Order time → epoch ms. Orders are saved as "dd-MM-yyyy HH:mm:ss" text in Bangladesh time; new Date() reads that
 *  month-first (6 Dec → 12 June) or not at all (27-12-2026 → "Invalid time value"). 0 when there is no usable time. */
function orderTimeMs_(cell) {
  if (Object.prototype.toString.call(cell) === '[object Date]') return cell.getTime() || 0;
  var text = String(cell || '').trim();
  if (!text) return 0;
  var m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (m) {
    if (+m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return 0;
    return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0) - 6, +(m[5] || 0), +(m[6] || 0));
  }
  return new Date(text).getTime() || 0;
}

function orderTimeIso_(cell) {
  var ms = orderTimeMs_(cell);
  return ms ? new Date(ms).toISOString() : '';
}

/** Bangla digits as 0-9. */
function orderTrackDigits_(text) {
  return String(text || '').replace(/[০-৯]/g, function (d) { return String(d.charCodeAt(0) - 0x9E6); });
}

/** "#ma-20261227-২৯৬৪ " → "MA-20261227-2964" */
function orderTrackId_(raw) {
  return orderTrackDigits_(raw).replace(/[#\s]/g, '').toUpperCase().slice(0, 60);
}

/** What the customer should read: { state, stage 0-4, statusText, courierText }. */
function orderTrackView_(status, courierStatus, ageDays) {
  var st = String(status || '').trim().toLowerCase();
  var cs = String(courierStatus || '').trim().toLowerCase();
  var courier = {
    in_review: 'কুরিয়ার পার্সেলটি যাচাই করছে', pending: 'পার্সেলটি কুরিয়ারের কাছে আছে, ডেলিভারির পথে',
    delivered: 'ডেলিভারি হয়েছে', partial_delivered: 'আংশিক ডেলিভারি হয়েছে',
    delivered_approval_pending: 'ডেলিভারি হয়েছে, কুরিয়ার নিশ্চিত করছে',
    partial_delivered_approval_pending: 'আংশিক ডেলিভারি হয়েছে, কুরিয়ার নিশ্চিত করছে',
    hold: 'পার্সেলটি কুরিয়ারে আপাতত আটকে আছে', holded: 'পার্সেলটি কুরিয়ারে আপাতত আটকে আছে',
    returned: 'পার্সেলটি ফেরত এসেছে'
  }[cs] || '';
  var out = function (state, stage, text) {
    return { state: state, stage: stage, statusText: text, courierText: /^(cancelled|old|delivered|returned)$/.test(state) ? '' : courier };
  };
  if (st === 'delivered') return out('delivered', 4, cs.indexOf('partial') === 0 ? 'আংশিক ডেলিভারি হয়েছে' : 'ডেলিভারি সম্পন্ন');
  if (st.indexOf('return') !== -1 || (st.indexOf('cancel') === 0 && cs === 'returned')) return out('returned', 3, 'ফেরত এসেছে');
  if (st.indexOf('cancel') === 0) return out('cancelled', 0, 'বাতিল');
  if (st === 'fake') return out('checking', 0, 'যাচাইয়ের অপেক্ষায়');
  if (st === 'shipped') return cs.indexOf('hold') === 0 ? out('hold', 3, 'কুরিয়ারে আটকে আছে') : out('active', 3, 'কুরিয়ারে পাঠানো হয়েছে');
  if (st === 'processing') return out('active', 2, 'প্যাকিং চলছে');
  if (st === 'confirmed') return out('active', 1, 'অর্ডার কনফার্ম হয়েছে');
  if (!st && ageDays > 60) return out('old', 0, 'পুরোনো অর্ডার');
  if (st === 'no response') return out('active', 0, 'আপনার ফোন কলের অপেক্ষায়');
  return out('active', 0, 'অর্ডার পেয়েছি');
}

/** Expected delivery: { days: [2,3], from: 'yyyy-mm-dd', to: 'yyyy-mm-dd', late }. No dates before confirmation. */
function orderTrackEta_(view, district, orderedMs, tracking, nowMs) {
  if (view.state !== 'active') return null;
  var place = String(district || '').trim();
  var days = ORDER_TRACK_DAYS_[!place ? 'unknown' : place === 'ঢাকা' ? 'inside' : 'outside'];
  var eta = { days: days, from: '', to: '', late: false };
  if (view.stage < 1 || !orderedMs) return eta;
  // A Steadfast code starts with the day the parcel was booked: SFR261225ST…
  var start = orderedMs, m = /^SFR(\d{2})(\d{2})(\d{2})ST/i.exec(String(tracking || ''));
  if (m) {
    var booked = Date.UTC(2000 + (+m[1]), +m[2] - 1, +m[3], -6);
    if (booked > orderedMs - 86400000 && booked <= nowMs) start = Math.max(booked, orderedMs);
  }
  var day = function (n) { return new Date(start + n * 86400000 + 6 * 3600000).toISOString().slice(0, 10); };
  eta.from = day(days[0]);
  eta.to = day(days[1]);
  eta.late = eta.to < new Date(nowMs + 6 * 3600000).toISOString().slice(0, 10);
  return eta;
}

/** A change is possible only while the parcel is still with us. */
function orderTrackCanRequest_(r) {
  return /^(pending|no response|confirmed|processing|)$/i.test(String(r[9] || '').trim()) &&
    !String(r[10] || '').trim() && !String(r[11] || '').trim();
}

function orderTrackPublic_(r, full, nowMs) {
  var orderedMs = orderTimeMs_(r[0]);
  var view = orderTrackView_(r[9], r[12], orderedMs ? (nowMs - orderedMs) / 86400000 : 0);
  var id = String(r[8] || '').trim();
  var out = {
    full: full,
    orderId: full ? id : id.replace(/[^-]+$/, '••••'),
    date: orderedMs ? new Date(orderedMs).toISOString() : '',
    status: String(r[9] || 'Pending'),
    state: view.state, stage: view.stage, statusText: view.statusText, courierText: view.courierText,
    eta: orderTrackEta_(view, r[13], orderedMs, r[10], nowMs)
  };
  if (!full) return out;
  out.product = String(r[6] || '');
  out.size = String(r.orderSizeText_ || '');
  out.qty = r[3] || '';
  out.total = r[7] || '';
  out.tracking = String(r[10] || '');
  out.courierStatus = String(r[12] || '');
  out.items = typeof admCartItems_ === 'function' ? admCartItems_(r[32]) : [];
  out.canRequest = view.state === 'active' && orderTrackCanRequest_(r);
  return out;
}

function getOrderTrackStatus_(e) {
  try {
    var phone = normalizePhone_(orderTrackDigits_(param_(e, 'Phone')));
    var orderId = orderTrackId_(param_(e, 'OrderId'));
    if (!/^01\d{9}$/.test(phone)) {
      return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (01XXXXXXXXX)।' };
    }
    try {
      rateLimit_('track_' + phone);
    } catch (rl) {
      return { ok: false, error: 'RATE_LIMIT', message: 'অনেকবার চেষ্টা করা হয়েছে। ১০ মিনিট পর আবার চেষ্টা করুন।' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
    if (!sheet) return { ok: true, orders: [] };
    var data = readOnlineOrderRows_(sheet), now = Date.now(), orders = [];
    for (var i = data.length - 1; i >= 1 && orders.length < 15; i--) {
      var r = data[i];
      if (normalizePhone_(r[2]) !== phone) continue;
      if (orderId && String(r[8] || '').trim().toUpperCase() !== orderId) continue;
      orders.push(orderTrackPublic_(r, !!orderId, now));
    }
    return { ok: true, orders: orders };
  } catch (err) {
    console.error('ORDER_TRACK_FAILED: ' + String(err && err.message || err));
    return { ok: false, error: 'ORDER_TRACK_FAILED', message: 'এখন অর্ডারের তথ্য আনা যাচ্ছে না। একটু পর আবার চেষ্টা করুন।' };
  }
}

/** The customer asks to change the address or cancel. Nothing changes by itself: staff see it in the order's
 *  admin note and on Telegram, and decide. */
function orderChangeRequest_(e) {
  try {
    var phone = normalizePhone_(orderTrackDigits_(param_(e, 'Phone')));
    var orderId = orderTrackId_(param_(e, 'OrderId'));
    var kind = String(param_(e, 'Kind') || '').trim();
    var text = String(param_(e, 'Text') || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 250);
    if (!/^01\d{9}$/.test(phone) || !orderId || (kind !== 'address' && kind !== 'cancel')) {
      return { ok: false, error: 'INVALID_REQUEST', message: 'অনুরোধটি বোঝা যায়নি। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।' };
    }
    if (kind === 'address' && text.length < 10) {
      return { ok: false, error: 'ADDRESS_REQUIRED', message: 'নতুন ঠিকানা পুরোটা লিখুন (বাসা, এলাকা, থানা, জেলা)।' };
    }
    try {
      windowRateLimit_('rl_', 'ordreq_' + phone, 4);
    } catch (rl) {
      return { ok: false, error: 'RATE_LIMIT', message: 'কয়েকবার অনুরোধ পাঠানো হয়েছে। ১০ মিনিট পর আবার চেষ্টা করুন, অথবা WhatsApp-এ জানান।' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
    var lock = LockService.getScriptLock(), order = null;
    lock.waitLock(15000);
    try {
      var data = sheet ? readOnlineOrderRows_(sheet) : [];
      for (var i = data.length - 1; i >= 1 && !order; i--) {
        if (String(data[i][8] || '').trim().toUpperCase() === orderId && normalizePhone_(data[i][2]) === phone) order = data[i];
      }
      if (!order) return { ok: false, error: 'NOT_FOUND', message: 'এই নম্বর ও অর্ডার আইডি মেলেনি।' };
      if (!orderTrackCanRequest_(order)) {
        return { ok: false, error: 'TOO_LATE', message: 'অর্ডারটি এখন আর এখান থেকে বদলানো যাবে না। WhatsApp-এ আমাদের জানান।' };
      }
      var line = '[কাস্টমারের অনুরোধ ' + Utilities.formatDate(new Date(), 'GMT+6', 'dd-MM HH:mm') + '] ' +
        (kind === 'cancel' ? 'অর্ডার বাতিল' + (text ? ': ' + text : '') : 'নতুন ঠিকানা: ' + text);
      var cell = sheet.getRange(i + 2, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE));
      var existing = String(cell.getValue() || '');
      cell.setValue(existing ? line + ' | ' + existing : line);
    } finally {
      lock.releaseLock();
    }
    // The note above is already saved, so a Telegram problem must not make the customer send it again.
    var sent = sendTelegramText_((kind === 'cancel' ? '🛑 কাস্টমার অর্ডার বাতিল করতে চান' : '📍 কাস্টমার ঠিকানা বদলাতে চান') +
      '\nঅর্ডার: ' + String(order[8]) + ' (' + String(order[9] || 'Pending') + ')' +
      '\nনাম: ' + String(order[1] || '') + '\nমোবাইল: ' + phone +
      (kind === 'cancel' ? (text ? '\nকারণ: ' + text : '') : '\nআগের ঠিকানা: ' + String(order[5] || '') + '\nনতুন ঠিকানা: ' + text) +
      '\n\nঅর্ডার নিজে থেকে বদলায়নি। কাস্টমারকে কল করে অ্যাডমিন প্যানেলে আপডেট করুন।');
    if (!sent.ok) console.error('ORDER_REQUEST_TELEGRAM_FAILED: ' + sent.error);
    return { ok: true, message: 'অনুরোধ পেয়েছি। আমাদের টিম কল করে নিশ্চিত করবে।' };
  } catch (err) {
    console.error('ORDER_REQUEST_FAILED: ' + String(err && err.message || err));
    return { ok: false, error: 'ORDER_REQUEST_FAILED', message: 'অনুরোধটি পাঠানো যায়নি। আবার চেষ্টা করুন, অথবা WhatsApp-এ জানান।' };
  }
}
