/**
 * WhatsApp approval gate for risky orders before they're sent to courier.
 *
 * adminSendCourierCore_ (AdminOrders.gs) checks the same phone-history fraud risk the admin
 * panel already warns about (admHistoryForPhone_ — medium/high risk). When risk is medium/high
 * and this order hasn't already been decided, the order is held and a WhatsApp message goes to
 * the owner's own number describing the order; courier dispatch waits until the owner replies
 * "APPROVE <orderId>" or "REJECT <orderId>" from that same number. Those replies are recognized
 * in waRelayHandleStaff_ (WhatsAppRelay.gs), before the normal customer auto-reply pipeline, via
 * courierApprovalHandleInboundIfOwner_.
 *
 * Sheet: "CourierApprovals" — one row per request (append-only; the latest row for an order wins).
 */

var COURIER_APPROVAL_SHEET_ = 'CourierApprovals';
var COURIER_APPROVAL_OWNER_PHONE_ = '01551642683'; // normalizePhone_ form — compared against the inbound WhatsApp sender
var COURIER_APPROVAL_OWNER_TO_ = '8801551642683'; // WhatsApp Cloud API recipient form (intl digits, no +)

function courierApprovalSheet_() {
  return ensureSheet_(COURIER_APPROVAL_SHEET_, ['OrderId', 'RequestedAt', 'Risk', 'SuccessRate', 'Status', 'DecidedAt', 'Note']);
}

/** Latest approval row for an order (by append order), or null if none exists yet. */
function courierApprovalLatest_(orderId) {
  var sheet = courierApprovalSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return null;
  var data = sheet.getRange(2, 1, last - 1, 7).getValues();
  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][0] || '').trim() === orderId) {
      return {
        row: i + 2, orderId: orderId, requestedAt: data[i][1], risk: String(data[i][2] || ''),
        successRate: data[i][3], status: String(data[i][4] || ''), decidedAt: data[i][5], note: String(data[i][6] || '')
      };
    }
  }
  return null;
}

/** This order's phone-history risk ('new'/'unknown'/'low'/'medium'/'high'), same check the admin panel warns with. */
function courierApprovalRiskForOrder_(order) {
  var rows = admReadHistory_(admGetSheet_());
  return admHistoryForPhone_(rows, normalizePhone_(order.phone), order.orderId);
}

/**
 * Sends the owner the approve/reject request. Records a 'pending' row ONLY when the WhatsApp
 * send actually succeeds — a failed send leaves no row, so the next attempt (a later courier-send
 * click, or the next auto-courier run) retries the notification instead of seeing a stale
 * "pending" row and just waiting forever for a message that was never delivered.
 */
function courierApprovalRequest_(order, hist) {
  var riskLabelBn = hist.risk === 'high' ? 'উচ্চ' : 'মাঝারি';
  var lines = [
    '⚠️ ঝুঁকিপূর্ণ অর্ডার — কুরিয়ারে পাঠানোর আগে অনুমোদন দরকার',
    '',
    'অর্ডার: ' + order.orderId,
    'গ্রাহক: ' + order.name + ' (' + order.phone + ')',
    'ঠিকানা: ' + order.address,
    'পণ্য: ' + ((order.items || []).join('\n') || order.design) + (order.qty ? ' × ' + order.qty : ''),
    'মোট: ৳' + order.due + ' (' + (order.payment || 'Cash On Delivery') + ')',
    'ঝুঁকি: ' + riskLabelBn + ' (সফল ডেলিভারি ' + (hist.successRate == null ? '—' : hist.successRate + '%') + ', আগের অর্ডার ' + hist.stats.total + 'টি)',
    '',
    'পাঠাতে রিপ্লাই দিন: APPROVE ' + order.orderId,
    'বাতিল করতে রিপ্লাই দিন: REJECT ' + order.orderId
  ];
  var sent = sendWhatsAppText_(COURIER_APPROVAL_OWNER_TO_, lines.join('\n'));
  if (sent && sent.ok) {
    appendRow_(courierApprovalSheet_(), [order.orderId, new Date(), hist.risk, hist.successRate == null ? '' : hist.successRate, 'pending', '', '']);
  }
  return sent;
}

/**
 * Called from adminSendCourierCore_ (and tryAutoCourierForOrder_) right before placing the
 * courier order. Returns { gate: 'proceed' } (low/new/unknown risk and no standing decision, or
 * already approved), { gate: 'hold', message } (a request is pending — just sent, or sent
 * earlier, or this send attempt failed), or { gate: 'rejected', message } (owner already
 * rejected this order over WhatsApp).
 *
 * A standing decision (approved/rejected) is checked FIRST, before the current risk level —
 * risk is recomputed from live order history, so it can drift (e.g. a rejected customer's risk
 * later reads as 'low' once other orders are recorded); that must never silently un-reject or
 * re-require approval for an order the owner already decided on.
 */
function courierApprovalGate_(order) {
  var existing = courierApprovalLatest_(order.orderId);
  if (existing && existing.status === 'rejected') {
    return { gate: 'rejected', message: 'এই অর্ডারটি আগে WhatsApp-এ রিজেক্ট করা হয়েছে, তাই কুরিয়ারে পাঠানো হয়নি।' };
  }
  if (existing && existing.status === 'approved') return { gate: 'proceed' };
  if (existing && existing.status === 'pending') {
    return { gate: 'hold', message: 'ঝুঁকিপূর্ণ অর্ডার — আপনার WhatsApp-এ (' + COURIER_APPROVAL_OWNER_PHONE_ + ') অনুমোদনের অনুরোধ আগেই পাঠানো হয়েছে, উত্তরের অপেক্ষায়।' };
  }

  var hist;
  try { hist = courierApprovalRiskForOrder_(order); } catch (e) { return { gate: 'proceed' }; } // never block courier on a lookup failure
  if (hist.risk !== 'high' && hist.risk !== 'medium') return { gate: 'proceed' };

  var sent = courierApprovalRequest_(order, hist);
  var message = (sent && sent.ok)
    ? 'ঝুঁকিপূর্ণ অর্ডার — আপনার WhatsApp-এ (' + COURIER_APPROVAL_OWNER_PHONE_ + ') অনুমোদনের অনুরোধ পাঠানো হয়েছে। অনুমোদন পেলে স্বয়ংক্রিয়ভাবে কুরিয়ারে পাঠানো হবে।'
    : 'ঝুঁকিপূর্ণ অর্ডার — WhatsApp অনুমোদনের অনুরোধ পাঠাতে সমস্যা হয়েছে (' + ((sent && sent.message) || 'অজানা ত্রুটি') + ')। একটু পর আবার চেষ্টা করুন।';
  return { gate: 'hold', message: message };
}

function courierApprovalSetStatus_(row, status) {
  courierApprovalSheet_().getRange(row, 5, 1, 2).setValues([[status, new Date()]]);
}

/** True only once the order actually has a courier tracking/consignment number — the real
 * source of truth for "already sent", independent of this sheet's own 'approved' status. */
function courierApprovalOrderShipped_(orderId) {
  try {
    var sheet = admGetSheet_();
    var row = admFindRow_(sheet, orderId);
    if (!row) return false;
    var vals = readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0];
    var o = admRowToOrder_(vals, row);
    return !!(o.tracking || o.consignmentId);
  } catch (e) {
    return false;
  }
}

/** Marks the approval decision and, on approve, actually sends the order to courier. Returns a
 * reply line for the owner. A prior 'approved' decision whose courier send failed (no tracking
 * number on the order yet) can be retried with another "APPROVE <orderId>" reply.
 * Re-checking that the order is still eligible (not Cancelled/Fake since the request went out —
 * it could have been while this approval was pending) happens inside adminSendCourierCore_
 * itself (AdminOrders.gs), which both this path and the admin-panel path call through, so that
 * check never needs duplicating here. */
function courierApprovalDecide_(orderId, approve) {
  var existing = courierApprovalLatest_(orderId);
  if (!existing) return '⚠️ অর্ডার ' + orderId + '-এর জন্য কোনো অপেক্ষমাণ অনুমোদনের অনুরোধ পাওয়া যায়নি।';

  if (existing.status === 'approved') {
    if (courierApprovalOrderShipped_(orderId)) {
      return 'ℹ️ অর্ডার ' + orderId + ' ইতিমধ্যে অনুমোদিত হয়ে কুরিয়ারে পাঠানো হয়ে গেছে।';
    }
    if (!approve) {
      courierApprovalSetStatus_(existing.row, 'rejected');
      return '❌ অর্ডার ' + orderId + ' রিজেক্ট করা হলো — কুরিয়ারে পাঠানো হয়নি।';
    }
    // Approved earlier but never actually shipped (the courier attempt failed) — retry below.
  } else {
    courierApprovalSetStatus_(existing.row, approve ? 'approved' : 'rejected');
    if (!approve) return '❌ অর্ডার ' + orderId + ' রিজেক্ট করা হলো — কুরিয়ারে পাঠানো হয়নি।';
  }

  var res;
  try { res = adminSendCourierByOrderId_(orderId); } catch (e) {
    return '⚠️ অনুমোদন সংরক্ষণ হয়েছে, কিন্তু কুরিয়ারে পাঠাতে গিয়ে সমস্যা হয়েছে: ' + String(e && e.message || e).slice(0, 150) + ' আবার "APPROVE ' + orderId + '" পাঠিয়ে চেষ্টা করতে পারেন।';
  }
  if (res && res.ok) {
    return '✅ অর্ডার ' + orderId + ' অনুমোদিত হলো এবং কুরিয়ারে পাঠানো হয়েছে। Tracking: ' + (res.tracking || res.consignmentId || '—');
  }
  return '⚠️ অনুমোদিত হলো, কিন্তু কুরিয়ারে পাঠানো যায়নি: ' + ((res && res.message) || 'অজানা ত্রুটি') + ' আবার "APPROVE ' + orderId + '" পাঠিয়ে রিট্রাই করতে পারেন।';
}

/**
 * Recognizes an owner-only WhatsApp command ("APPROVE <orderId>" / "REJECT <orderId>", from the
 * owner's own number only) and handles it. Returns the reply text to send back, or '' if this
 * message isn't such a command (caller should fall through to the normal smart-reply pipeline).
 */
function courierApprovalHandleInboundIfOwner_(fromPhoneRaw, rawText) {
  if (normalizePhone_(fromPhoneRaw) !== COURIER_APPROVAL_OWNER_PHONE_) return '';
  var m = /^(APPROVE|REJECT)\s+(\S+)/i.exec(String(rawText || '').trim());
  if (!m) return '';
  return courierApprovalDecide_(m[2].trim(), m[1].toUpperCase() === 'APPROVE');
}
