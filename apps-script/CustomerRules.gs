/**
 * Customer payment rule: who pays the delivery charge in advance and who gets full cash on delivery.
 * Decided here from the order sheet when a website order is saved, so no browser field can change it.
 * Design: docs/superpowers/specs/2027-01-01-customer-payment-rule-design.md
 *
 * State of one order (column "Advance Rule", read in AdminOrders.gs): DUE:<taka> | CLAIMED:<taka> | REJECTED:<taka> | PAID:<taka> | WAIVED | COURIER_OK | REVIEW | CHECK | empty (COD, or not decided yet)
 */
var CR_SHEET_ = 'Customer Rules';
var CR_ON_KEY_ = 'CUSTOMER_RULE_ON';
var CR_FAIL_LIMIT_ = 2;

function customerRuleOn_() {
  return PropertiesService.getScriptProperties().getProperty(CR_ON_KEY_) === '1';
}

/** Any way of writing a Bangladesh mobile number → 01XXXXXXXXX, else ''. */
function customerRulePhone_(value) {
  var d = String(value == null ? '' : value).replace(/[০-৯]/g, function (c) { return String(c.charCodeAt(0) - 0x09E6); }).replace(/\D/g, '');
  d = d.replace(/^0+(?=880)/, '');
  if (d.indexOf('880') === 0) d = d.slice(3);
  d = '0' + d.replace(/^0+/, '');
  return /^01[3-9]\d{8}$/.test(d) ? d : '';
}

/** 'ok' = delivered, 'bad' = refused/returned/fake, '' = says nothing (open, or cancelled before it was sent). */
function customerRuleOutcome_(row) {
  var st = String(row[9] || '').trim().toLowerCase(), cs = String(row[12] || '').trim().toLowerCase();
  if (st === 'fake') return 'bad';
  if (st === 'delivered') return 'ok';
  if (/return/.test(cs)) return 'bad';
  var sent = !!(String(row[10] || '').trim() || String(row[11] || '').trim());
  if (st === 'cancelled' || /cancel/.test(cs)) return sent ? 'bad' : '';
  return cs === 'delivered' ? 'ok' : '';
}

/** { phone: { ok, bad } } of all orders; skipOrderId leaves the order being decided out. */
function customerRuleCounts_(rows, skipOrderId) {
  var out = {};
  rows.forEach(function (r) {
    if (skipOrderId && String(r[8] || '').trim() === skipOrderId) return;
    var phone = customerRulePhone_(r[2]), res = phone && customerRuleOutcome_(r);
    if (!res) return;
    if (!out[phone]) out[phone] = { ok: 0, bad: 0 };
    out[phone][res]++;
  });
  return out;
}

/** 'cod' | 'advance' | 'review'. */
function customerRuleDecide_(counts, mode) {
  if (mode === 'cod' || mode === 'advance') return mode;
  var ok = (counts && counts.ok) || 0, bad = (counts && counts.bad) || 0;
  if (bad >= CR_FAIL_LIMIT_ && ok < bad) return 'review';
  return ok > 0 ? 'cod' : 'advance';
}

/** A customer who is new here and never refused a parcel here: what the couriers know from other shops may waive the advance. */
function customerRuleCourier_(phone, counts, mode) {
  if (mode === 'cod' || mode === 'advance' || (counts && (counts.ok || counts.bad)) || typeof courierRecordForRule_ !== 'function') return null;
  return courierRecordForRule_(phone);
}

function customerRuleSheet_() {
  return ensureSheet_(CR_SHEET_, ['Phone', 'Mode', 'Note', 'ChangedAt', 'ChangedBy']);
}

/** { phone: { mode, note, at, by, row } } set by the owner. */
function customerRuleOverrides_() {
  var sh = customerRuleSheet_(), last = sh.getLastRow(), out = {};
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r, i) {
    var phone = customerRulePhone_(r[0]), mode = String(r[1] || '').trim().toLowerCase();
    if (phone && (mode === 'cod' || mode === 'advance')) out[phone] = { mode: mode, note: String(r[2] || ''), at: formatCell_(r[3]), by: String(r[4] || ''), row: i + 2 };
  });
  return out;
}

/** The normal delivery fee of the zone, also when this order's delivery is free (3+ pieces). */
function customerRuleAmount_(district, total) {
  var fees = opsDeliverySettings_();
  return Math.min(Math.max(0, Math.round(Number(total) || 0)), String(district || '').trim() === 'ঢাকা' ? fees.dhaka : fees.outside);
}

function customerRuleWrite_(sheet, row, state, amount) {
  sheet.getRange(row, customerRuleColumn_(sheet, true)).setValue(state + (amount ? ':' + amount : ''));
}

/**
 * Called once for every new website order, before any courier step. ctx: { orderId, phone, district, total, advance, txn }.
 * An advance the customer says is paid (checkout page) always waits for the owner, also while the rule is off.
 * Returns the line for the owner's alert ('' = full COD or the rule is off). A failure never loses the order: it is
 * marked CHECK and is not sent to the courier by itself.
 */
function customerRuleOnNewOrder_(sheet, row, ctx) {
  if (ctx.advance > 0) return customerRuleOnClaimedOrder_(sheet, row, ctx);
  if (!customerRuleOn_()) return '';
  var line = '', state = 'CHECK', amount = 0;
  try {
    var phone = customerRulePhone_(ctx.phone);
    var set = customerRuleOverrides_()[phone];
    var counts = customerRuleCounts_(admReadHistory_(sheet), ctx.orderId)[phone];
    var rule = phone ? customerRuleDecide_(counts, set && set.mode) : 'review';
    if (rule === 'cod') return '';
    if (rule === 'review') {
      state = 'REVIEW';
      line = '🔎 আগে একাধিক পার্সেল ফেরত/ফেক (' + ((counts && counts.bad) || 0) + 'টি) — যাচাই করে সিদ্ধান্ত নিন';
    } else {
      // Until the couriers have answered the order is marked CHECK, so nothing sends it if this run is cut off.
      customerRuleWrite_(sheet, row, 'CHECK', 0);
      SpreadsheetApp.flush();
      var record = customerRuleCourier_(phone, counts, set && set.mode);
      if (record && record.verdict === 'good') {
        customerRuleWrite_(sheet, row, 'COURIER_OK', 0);
        return '✅ আপনার দোকানে নতুন, কিন্তু কুরিয়ারে রেকর্ড ভালো (' + record.text + ') — অগ্রিম লাগেনি, পুরো COD';
      }
      state = 'DUE';
      amount = customerRuleAmount_(ctx.district, ctx.total);
      line = '💳 প্রথম অর্ডার: অগ্রিম ৳' + amount + ' বাকি — নিশ্চিত না করা পর্যন্ত কুরিয়ারে যাবে না' + (record && record.text ? '\n📦 ' + record.text : '');
    }
  } catch (err) {
    state = 'CHECK'; amount = 0;
    line = '🔎 ক্রেতার আগের ইতিহাস দেখা যায়নি — যাচাই করে কুরিয়ারে পাঠান';
    console.error('CUSTOMER_RULE_FAILED ' + String(err && err.message || err));
  }
  customerRuleWrite_(sheet, row, state, amount);
  return line;
}

/** A TrxID typed at checkout is only a claim: no money is counted until the owner has checked it. */
function customerRuleOnClaimedOrder_(sheet, row, ctx) {
  var amount = Math.round(ctx.advance), used = customerRuleTrxUsed_(sheet, row, ctx.txn);
  sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADVANCE)).setValue(0);
  customerRuleWrite_(sheet, row, used.length ? 'REJECTED' : 'CLAIMED', amount);
  return used.length ? '⛔ TrxID আগেও ব্যবহার হয়েছে (' + used.slice(0, 3).join(', ') + ') — অগ্রিম ৳' + amount + ' ধরা হয়নি'
    : '💳 অগ্রিম ৳' + amount + ' পাঠিয়েছেন বলেছেন — bKash/Nagad-এ মিলিয়ে নিন, তার আগে কুরিয়ারে যাবে না';
}

/** Order IDs of OTHER orders that already carry this TrxID (also a rejected one: a made-up TrxID stays used). */
function customerRuleTrxUsed_(sheet, row, trx) {
  var want = String(trx || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), last = sheet.getLastRow(), out = [];
  if (want.length < 6 || last < 2) return out;
  var col = onlineOrderColumn_(sheet, 9);
  sheet.getRange(2, col, last - 1, onlineOrderColumn_(sheet, 16) - col + 1).getValues().forEach(function (r, i) {
    if (i + 2 !== row && String(r[r.length - 1] || '').toUpperCase().split(/[^A-Z0-9]+/).indexOf(want) !== -1) out.push(String(r[0] || 'row ' + (i + 2)));
  });
  return out;
}

/** Why this order may not go to the courier now, or ''. automatic = nobody has looked at the order. */
function customerRuleHold_(sheet, row, automatic) {
  var s = customerRuleRead_(sheet, row);
  if (s.state === 'DUE') return 'অগ্রিম ৳' + s.amount + ' এখনো আসেনি। টাকা পেলে অর্ডারে "টাকা পেয়েছি" চাপুন, অথবা "অগ্রিম ছাড়াই পাঠান" বেছে নিন।';
  if (s.state === 'CLAIMED') return 'কাস্টমার অগ্রিম ৳' + s.amount + ' পাঠিয়েছেন বলেছেন। bKash/Nagad-এ মিলিয়ে "টাকা পেয়েছি" চাপুন।';
  if (s.state === 'REJECTED') return 'পেমেন্ট বাতিল করা হয়েছে, অগ্রিম ৳' + s.amount + ' এখনো বাকি।';
  if (automatic && (s.state === 'REVIEW' || s.state === 'CHECK')) return 'কাস্টমারকে যাচাই করা বাকি।';
  return '';
}

// ── Requests from the Worker (signed with the alert bot's token, like WhatsAppRelay.gs) ──

function customerRuleSigned_(e, purpose) {
  var raw = String(param_(e, 'Payload') || ''), token = String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN') || '');
  if (!raw || raw.length > 5000 || !token || !hmacSha256Matches_(purpose + '|' + raw, token, param_(e, 'Signature'))) return null;
  var p = null;
  try { p = JSON.parse(raw); } catch (err) { return null; }
  return p && Math.abs(Date.now() - Number(p.at)) < 600000 ? p : null;
}

/** What was decided for one saved order, for the customer's own browser. PENDING = not saved or not decided yet. */
function customerRuleState_(e) {
  var p = customerRuleSigned_(e, 'advance-state');
  if (!p) return { ok: false, error: 'FORBIDDEN' };
  var sheet = admGetSheet_(), id = findSavedOrderInSheet_(sheet, p.eventId, p.phone), row = id ? admFindRow_(sheet, id) : 0;
  var s = row ? customerRuleRead_(sheet, row) : { state: 'PENDING', amount: 0 };
  return { ok: true, state: !s.state || s.state === 'CHECK' ? 'PENDING' : s.state, amount: s.amount };
}

/** Counts per phone for the Worker's copy. Nothing about orders, names or money. */
function customerRuleExport_(e) {
  if (!customerRuleSigned_(e, 'customer-rules')) return { ok: false, error: 'FORBIDDEN' };
  var rejected = customerRuleRejected_(admGetSheet_());
  if (!customerRuleOn_()) return { ok: true, on: false, rows: [], rejected: rejected };
  var counts = customerRuleCounts_(admReadHistory_(admGetSheet_()), ''), set = customerRuleOverrides_();
  Object.keys(set).forEach(function (p) { if (!counts[p]) counts[p] = { ok: 0, bad: 0 }; });
  var fees = opsDeliverySettings_();
  return {
    ok: true, on: true, rejected: rejected, dhaka: fees.dhaka, outside: fees.outside,
    rows: Object.keys(counts).map(function (p) { return [p, customerRuleDecide_(counts[p], set[p] && set[p].mode)]; })
  };
}

/** Event IDs of the latest orders whose payment the owner rejected, so the customer can send the right TrxID. */
function customerRuleRejected_(sheet) {
  var col = customerRuleColumn_(sheet, false), last = sheet.getLastRow();
  if (!col || last < 2) return [];
  var n = Math.min(300, last - 1), first = last - n + 1, ev = sheet.getRange(first, onlineOrderColumn_(sheet, 38), n, 1).getValues();
  return sheet.getRange(first, col, n, 1).getValues().map(function (r, i) { return /^REJECTED:/.test(String(r[0])) ? String(ev[i][0] || '') : ''; }).filter(Boolean);
}

/** The customer sent a TrxID after ordering. It is only a claim: the owner still confirms the money. */
function customerRuleClaim_(e) {
  var p = customerRuleSigned_(e, 'advance-claim');
  if (!p) return { ok: false, error: 'FORBIDDEN' };
  var trx = String(p.trx || '').toUpperCase();
  if (!/^(?!01\d{9}$)[A-Z0-9]{8,12}$/.test(trx)) return { ok: false, error: 'INVALID_TRX' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var id = '', amount = 0, phone = '', name = '';
  try {
    var sheet = admGetSheet_();
    id = findSavedOrderInSheet_(sheet, p.eventId, p.phone);
    var row = id ? admFindRow_(sheet, id) : 0;
    if (!row) return { ok: false, error: 'NOT_FOUND' };
    var s = customerRuleRead_(sheet, row);
    if (s.state !== 'DUE' && s.state !== 'REJECTED') return { ok: true, state: s.state };
    var cell = sheet.getRange(row, onlineOrderColumn_(sheet, 16));
    // Used on another order, or the one the owner has just rejected on this order.
    if (customerRuleTrxUsed_(sheet, row, trx).length || (s.state === 'REJECTED' && String(cell.getValue() || '').toUpperCase().indexOf(trx) !== -1)) return { ok: false, error: 'TRX_USED' };
    amount = s.amount;
    name = String(sheet.getRange(row, 2).getValue() || '');
    phone = normalizePhone_(sheet.getRange(row, 3).getValue());
    cell.setValue('bKash ' + trx);
    customerRuleWrite_(sheet, row, 'CLAIMED', amount);
  } finally { lock.releaseLock(); }
  try {
    sendTelegramText_('💳 bKash পেমেন্ট যাচাই বাকি\nOrder ID: ' + id + '\nকাস্টমার: ' + name + ' · ' + phone + '\nপরিমাণ: ৳' + amount + '\nTrxID: ' + trx +
      '\nbKash-এ টাকা এসেছে কি না দেখে সিদ্ধান্ত দিন: https://muslimabaya.com/admin-order.html?id=' + encodeURIComponent(id));
  } catch (alertErr) {}
  return { ok: true, state: 'CLAIMED' };
}

// ── Admin ──

/** Decision=received (the money came), reject (this TrxID brought no money) or waive (send without an advance). */
function adminAdvanceDecision_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var decision = String(param_(e, 'Decision') || '');
  if (['received', 'reject', 'waive'].indexOf(decision) === -1) return { ok: false, error: 'INVALID_DECISION' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = admGetSheet_(), row = admFindRow_(sheet, param_(e, 'OrderId'));
    if (!row) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
    var s = customerRuleRead_(sheet, row);
    if (decision === 'reject' ? s.state !== 'CLAIMED' : ['DUE', 'CLAIMED', 'REJECTED', 'REVIEW', 'CHECK'].indexOf(s.state) === -1) return { ok: false, error: 'NOTHING_DUE', message: 'এই অর্ডারে সিদ্ধান্ত নেওয়ার কিছু বাকি নেই।' };
    if (decision === 'received' && !s.amount) return { ok: false, error: 'NOTHING_DUE', message: 'এই অর্ডারে অগ্রিম চাওয়া হয়নি।' };
    var cell = sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADVANCE));
    if (decision === 'received') {
      if (admNum_(cell.getValue()) < s.amount) cell.setValue(s.amount); // the courier then collects only the rest
      customerRuleWrite_(sheet, row, 'PAID', s.amount);
    } else if (decision === 'reject') {
      cell.setValue(0);
      customerRuleWrite_(sheet, row, 'REJECTED', s.amount);
    } else {
      if (s.state === 'CLAIMED' || s.state === 'REJECTED') { // the money never came: collect all of it on delivery
        cell.setValue(0);
        sheet.getRange(row, onlineOrderColumn_(sheet, 15)).setValue('Cash On Delivery');
      }
      customerRuleWrite_(sheet, row, 'WAIVED', 0);
    }
    var order = admRowToOrder_(readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0], row);
    order.advanceRule = customerRuleRead_(sheet, row);
    return { ok: true, order: order };
  } finally { lock.releaseLock(); }
}

function customerRuleOwnerOnly_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (v.ok && String(v.role || '').toLowerCase() === 'staff') return { ok: false, error: 'FORBIDDEN', message: 'শুধু মালিক এই নিয়ম বদলাতে পারবেন।' };
  return v;
}

/** The switch, the owner's list and, with Phone, what the rule says about that number. */
function adminCustomerRuleGet_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var set = customerRuleOverrides_(), out = { ok: true, on: customerRuleOn_(), list: Object.keys(set).map(function (p) { return { phone: p, mode: set[p].mode, note: set[p].note, at: set[p].at, by: set[p].by }; }) };
  if (String(param_(e, 'Phone') || '').trim()) {
    var phone = customerRulePhone_(param_(e, 'Phone'));
    if (!phone) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক মোবাইল নম্বর দিন।' };
    var c = customerRuleCounts_(admReadHistory_(admGetSheet_()), '')[phone] || { ok: 0, bad: 0 }, mode = (set[phone] && set[phone].mode) || 'auto';
    var auto = customerRuleDecide_(c, ''), record = customerRuleCourier_(phone, c, '');
    if (record && record.verdict === 'good') auto = 'cod';
    out.customer = { phone: phone, delivered: c.ok, failed: c.bad, mode: mode, auto: auto, rule: mode === 'auto' ? auto : mode, courier: record ? record.text : '' };
  }
  return out;
}

/** On=1|0 changes the switch; Phone + Mode (auto|cod|advance) changes one customer. */
function adminCustomerRuleSave_(e) {
  var v = customerRuleOwnerOnly_(e);
  if (!v.ok) return v;
  var on = String(param_(e, 'On') || '');
  if (on === '1' || on === '0') {
    PropertiesService.getScriptProperties().setProperty(CR_ON_KEY_, on);
    return adminCustomerRuleGet_(e);
  }
  var phone = customerRulePhone_(param_(e, 'Phone')), mode = String(param_(e, 'Mode') || '');
  if (!phone) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক মোবাইল নম্বর দিন।' };
  if (['auto', 'cod', 'advance'].indexOf(mode) === -1) return { ok: false, error: 'INVALID_MODE' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = customerRuleSheet_(), cur = customerRuleOverrides_()[phone];
    if (mode === 'auto') { if (cur) sh.deleteRow(cur.row); }
    else {
      var line = ["'" + phone, mode, sanitizeCellText_(param_(e, 'Note') || '', 200), new Date(), String(v.email || v.name || 'admin')];
      if (cur) sh.getRange(cur.row, 1, 1, 5).setValues([line]); else sh.appendRow(line);
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return adminCustomerRuleGet_(e);
}
