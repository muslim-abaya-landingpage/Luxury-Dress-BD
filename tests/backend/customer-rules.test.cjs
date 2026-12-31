// Customer payment rule (apps-script/CustomerRules.gs): decided from the order sheet, held at every courier route.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const TOKEN = 'bot-token';

function sheet(name, rows, max = 60) {
  const s = {
    rows, getName: () => name, getLastRow: () => rows.length, getMaxColumns: () => max, insertColumnsAfter: (_, n) => { max += n; },
    getLastColumn: () => Math.max(...rows.map((r) => r.reduce((n, v, i) => (v === '' || v === undefined ? n : i + 1), 0))),
    appendRow: (r) => { rows.push(r.slice()); }, deleteRow: (n) => { rows.splice(n - 1, 1); },
    getRange(r, c, h = 1, w = 1) {
      if (c + w - 1 > max) throw new Error('Those columns are out of bounds.');
      return {
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => { const v = (rows[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })),
        getValue() { return this.getValues()[0][0]; },
        setValues: (vals) => { vals.forEach((line, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; line.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; }); }); },
        setValue(v) { this.setValues([[v]]); }, setNumberFormat() { return this; }
      };
    }
  };
  return s;
}
// logical columns: 1 name, 2 phone, 7 total, 8 id, 9 status, 10 tracking, 11 consignment, 12 courier status, 14 payment, 15 txn, 37 event
const order = (id, phone, status, more = {}) => {
  const r = Array(60).fill('');
  r[1] = 'Rina'; r[2] = phone; r[5] = 'Dhanmondi 5'; r[7] = 1250; r[8] = id; r[9] = status; r[14] = 'Cash On Delivery';
  for (const k in more) r[k] = more[k];
  return r;
};
function load(orders = [], { on = true, role = 'admin' } = {}) {
  const head = Array(60).fill(''); head[39] = 'Admin Note';
  const os = sheet('Online Order', [head, ...orders]), cr = sheet('Customer Rules', [['Phone', 'Mode', 'Note', 'ChangedAt', 'ChangedBy']]);
  const props = { TELEGRAM_BOT_TOKEN: TOKEN, CUSTOMER_RULE_ON: on ? '1' : '0' }, sent = [];
  const ctx = {
    console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: () => os }) },
    Utilities: { formatDate: () => '2027-01-01', base64EncodeWebSafe: (v) => Buffer.from(String(v)).toString('base64url'), Charset: { UTF_8: 'utf8' }, computeHmacSha256Signature: (raw, key) => [...crypto.createHmac('sha256', key).update(raw, 'utf8').digest()] }
  };
  vm.createContext(ctx);
  vm.runInContext(read('Code.gs') + '\n' + read('AdminOrders.gs') + '\n' + read('CustomerRules.gs'), ctx);
  ctx.param_ = (e, k) => e[k];
  ctx.verifyAdminSession_ = () => ({ ok: true, role, email: 'o@x' });
  ctx.ensureSheet_ = () => cr;
  ctx.admGetSheet_ = () => os;
  ctx.onlineOrderHasSizeColumn_ = () => false;
  ctx.opsDeliverySettings_ = () => ({ dhaka: 80, outside: 150, freeQty: 3 });
  ctx.sendTelegramText_ = (t) => { sent.push(t); return { ok: true }; };
  ctx.isPhoneBlocked_ = () => false;
  ctx.isOwnTestPhone_ = () => false;
  return { ctx, os, cr, props, sent, state: (row) => os.rows[row - 1][47] };
}
const signed = (purpose, p) => { const Payload = JSON.stringify(Object.assign({ at: Date.now() }, p)); return { Payload, Signature: 'sha256=' + crypto.createHmac('sha256', TOKEN).update(purpose + '|' + Payload, 'utf8').digest('hex') }; };
const place = (t, row, more = {}) => t.ctx.customerRuleOnNewOrder_(t.os, row, Object.assign({ orderId: t.os.rows[row - 1][8], phone: t.os.rows[row - 1][2], district: 'ঢাকা', total: 1250, advance: 0 }, more));

test('every way of writing a number is the same number', () => {
  const { ctx } = load();
  for (const p of ['01712345678', '+8801712345678', '8801712345678', '008801712345678', '+880 1712-345678', '1712345678', '+88001712345678', '০১৭১২৩৪৫৬৭৮', '+৮৮০১৭১২৩৪৫৬৭৮', 1712345678]) assert.equal(ctx.customerRulePhone_(p), '01712345678', String(p));
  for (const p of ['', null, '0171234567', '01212345678', '017123456789', 'abc']) assert.equal(ctx.customerRulePhone_(p), '');
});

test('what counts: delivered is good; refused after sending, returned and fake are bad; cancelled before sending is nothing', () => {
  const { ctx } = load();
  const o = (s, m) => ctx.customerRuleOutcome_(order('x', '01712345678', s, m));
  assert.equal(o('Delivered'), 'ok');
  assert.equal(o('Shipped', { 12: 'delivered' }), 'ok');
  assert.equal(o('Fake', { 12: 'delivered' }), 'bad');
  assert.equal(o('Cancelled', { 11: 'C1', 12: 'cancelled' }), 'bad');
  assert.equal(o('Shipped', { 12: 'returned' }), 'bad');
  assert.equal(o('Cancelled'), '');
  assert.equal(o('Pending'), '');
  assert.equal(o('Shipped', { 12: 'partial_delivered' }), '');
});

test('new customer owes the zone fee, a delivered one is COD, whatever format the number has', () => {
  const t = load([order('A1', '8801712345678', 'Delivered'), order('A2', '+880 1712-345678', 'Pending'), order('B1', '01812345678', 'Pending'), order('B2', '01812345678', 'Pending')]);
  assert.equal(place(t, 3), '');
  assert.equal(t.state(3), '');
  assert.match(place(t, 4), /অগ্রিম ৳80 বাকি/);
  assert.equal(t.state(4), 'DUE:80');
  place(t, 5, { district: 'ঢাকার বাইরে' });
  assert.equal(t.state(5), 'DUE:150', 'an undelivered earlier order does not make a customer known');
});

test('two bad parcels and under half delivered go to review; mostly delivered stays COD', () => {
  const bad = (id, p) => order(id, p, 'Cancelled', { 11: 'C' });
  const t = load([order('A1', '01712345678', 'Delivered'), bad('A2', '01712345678'), bad('A3', '01712345678'), order('A4', '01712345678', 'Pending'),
    order('B1', '01812345678', 'Delivered'), order('B2', '01812345678', 'Delivered'), bad('B3', '01812345678'), bad('B4', '01812345678'), order('B5', '01812345678', 'Pending')]);
  assert.match(place(t, 5), /যাচাই/);
  assert.equal(t.state(5), 'REVIEW');
  place(t, 10);
  assert.equal(t.state(10), '');
});

test('an advance the customer says is paid still waits for the owner; switched off changes nothing; a failed read marks the order', () => {
  const t = load([order('A1', '01712345678', 'Pending')]);
  place(t, 2, { advance: 375 });
  assert.equal(t.state(2), 'CLAIMED:375');
  const off = load([order('A1', '01712345678', 'Pending'), order('A2', '01712345678', 'Pending', { 15: '9ABC12XYZ', 41: 375 })], { on: false });
  assert.equal(place(off, 2), '');
  assert.equal(off.state(2), '');
  // A TrxID typed at checkout is not money, also while the rule is off.
  assert.match(place(off, 3, { advance: 375, txn: '9ABC12XYZ' }), /মিলিয়ে নিন/);
  assert.equal(off.state(3), 'CLAIMED:375');
  assert.equal(off.os.rows[2][41], 0);
  off.os.rows.push(order('A3', '01812345678', 'Pending', { 15: '9abc12xyz', 41: 375 }));
  assert.match(place(off, 4, { advance: 375, txn: '9abc12xyz' }), /আগেও ব্যবহার হয়েছে \(A2\)/);
  assert.equal(off.state(4), 'REJECTED:375');
  const broken = load([order('A1', '01712345678', 'Pending')]);
  broken.ctx.admReadHistory_ = () => { throw new Error('quota'); };
  assert.match(place(broken, 2), /দেখা যায়নি/);
  assert.equal(broken.state(2), 'CHECK');
});

test('no courier route sends an order whose advance is not confirmed', () => {
  const t = load([order('A1', '01712345678', 'Pending')]);
  place(t, 2);
  let booked = 0;
  t.ctx.steadfastPlaceOrder_ = () => { booked++; return { consignment: { tracking_code: 'T', consignment_id: 'C' } }; };
  t.ctx.getSteadfastKeys_ = () => ({ apiKey: 'a', secretKey: 'b' });
  t.ctx.courierApprovalGate_ = () => ({ gate: 'proceed' });
  t.ctx.orderNeedsCallCheck_ = () => false;
  assert.equal(t.ctx.adminSendCourierCore_('A1', 'Steadfast', 'ask').error, 'ADVANCE_DUE');
  assert.equal(t.ctx.adminSendCourierCore_('A1', 'Pathao', 'yes').error, 'ADVANCE_DUE');
  assert.equal(t.ctx.adminSendCourierByOrderId_('A1').error, 'ADVANCE_DUE');
  assert.equal(t.ctx.tryAutoCourierForOrder_({ sheet: t.os, row: 2, orderId: 'A1', phone: '01712345678', name: 'R', address: 'D', total: 1250 }).reason, 'ADVANCE_HOLD');
  assert.equal(booked, 0);
  // The money came: only the rest is collected.
  assert.equal(t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'received' }).ok, true);
  assert.equal(t.state(2), 'PAID:80');
  assert.equal(t.os.rows[1][41], 80);
  let cod = null;
  t.ctx.steadfastPlaceOrder_ = (p) => { cod = p.cod_amount; return { consignment: { tracking_code: 'T', consignment_id: 'C' } }; };
  t.ctx.buildCourierItemDescription_ = () => 'x';
  assert.equal(t.ctx.adminSendCourierCore_('A1', 'Steadfast', 'ask').ok, true);
  assert.equal(cod, 1170);
});

test('review orders wait for a person, not for ever; sending without the advance collects everything', () => {
  const t = load([order('A1', '01712345678', 'Pending', { 14: 'bKash', 41: 375, 47: 'CLAIMED:375' }), order('A2', '01812345678', 'Pending', { 47: 'REVIEW' })]);
  t.os.rows[0][47] = 'Advance Rule';
  assert.notEqual(t.ctx.customerRuleHold_(t.os, 3, true), '');
  assert.equal(t.ctx.customerRuleHold_(t.os, 3, false), '');
  const r = t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'waive' });
  assert.equal(r.ok, true);
  assert.equal(t.ctx.courierCodAmount_(t.os.rows[1][14], 1250, t.os.rows[1][41]), 1250);
  assert.equal(t.ctx.customerRuleHold_(t.os, 2, true), '');
  assert.equal(t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'received' }).error, 'NOTHING_DUE');
});

test('TrxID: needs the signature, a used one is refused, a new one marks the order once', () => {
  const t = load([order('A0', '01912345678', 'Delivered', { 15: 'bKash 9ABC12XYZ' }), order('A1', '01712345678', 'Pending', { 37: 'order_1_abc' })]);
  place(t, 3);
  const p = { eventId: 'order_1_abc', phone: '01712345678', trx: '7new45abc' };
  assert.equal(t.ctx.customerRuleClaim_({ Payload: JSON.stringify(p), Signature: 'sha256=' + '0'.repeat(64) }).error, 'FORBIDDEN');
  assert.equal(t.ctx.customerRuleClaim_(signed('advance-claim', Object.assign({}, p, { at: Date.now() - 3600000 }))).error, 'FORBIDDEN');
  assert.equal(t.ctx.customerRuleClaim_(signed('advance-claim', Object.assign({}, p, { phone: '01812345678' }))).error, 'NOT_FOUND');
  assert.equal(t.ctx.customerRuleClaim_(signed('advance-claim', Object.assign({}, p, { trx: '9abc12xyz' }))).error, 'TRX_USED');
  assert.equal(t.ctx.customerRuleClaim_(signed('advance-claim', Object.assign({}, p, { trx: '01712345678' }))).error, 'INVALID_TRX');
  assert.equal(t.state(3), 'DUE:80');
  assert.equal(t.sent.length, 0);
  assert.deepEqual(plain(t.ctx.customerRuleClaim_(signed('advance-claim', p))), { ok: true, state: 'CLAIMED' });
  assert.equal(t.state(3), 'CLAIMED:80');
  assert.equal(t.os.rows[2][15], 'bKash 7NEW45ABC');
  assert.equal(t.os.rows[2][41], '', 'a claim is not money');
  for (const part of ['A1', '01712345678', '৳80', '7NEW45ABC']) assert.ok(t.sent[0].includes(part), part);
  t.ctx.customerRuleClaim_(signed('advance-claim', p));
  assert.equal(t.sent.length, 1);
});

test('the owner can fix one number either way; staff cannot; the export holds only numbers and the decision', () => {
  const t = load([order('A1', '01712345678', 'Delivered'), order('A2', '01812345678', 'Pending')]);
  assert.equal(t.ctx.adminCustomerRuleSave_({ Phone: '+8801812345678', Mode: 'cod', Note: 'বোন' }).list.length, 1);
  place(t, 3);
  assert.equal(t.state(3), '');
  t.ctx.adminCustomerRuleSave_({ Phone: '01712345678', Mode: 'advance' });
  assert.equal(t.ctx.adminCustomerRuleGet_({ Phone: '8801712345678' }).customer.rule, 'advance');
  assert.deepEqual(plain(t.ctx.customerRuleExport_(signed('customer-rules', {}))).rows.sort(), [['01712345678', 'advance'], ['01812345678', 'cod']]);
  assert.equal(t.ctx.customerRuleExport_({ Payload: '{}', Signature: '' }).error, 'FORBIDDEN');
  t.ctx.adminCustomerRuleSave_({ Phone: '01712345678', Mode: 'auto' });
  assert.equal(t.ctx.adminCustomerRuleGet_({ Phone: '01712345678' }).customer.rule, 'cod');
  assert.equal(load([], { role: 'staff' }).ctx.adminCustomerRuleSave_({ On: '1' }).error, 'FORBIDDEN');
});

test('new here but good at the couriers: full COD; a bad, unknown or failed answer keeps the advance', () => {
  const go = (record, orders) => {
    const t = load(orders || [order('A1', '01712345678', 'Pending', { 37: 'order_1_abc' })]); t.asked = [];
    t.ctx.courierRecordForRule_ = (p) => { t.asked.push([p, t.state(t.os.rows.length)]); return record; };
    t.line = place(t, t.os.rows.length);
    t.now = t.state(t.os.rows.length);
    return t;
  };
  const good = go({ verdict: 'good', text: 'Pathao: 12টি পার্সেল, 92% সফল' });
  assert.deepEqual(good.asked, [['01712345678', 'CHECK']], 'held while the couriers are asked');
  assert.equal(good.now, 'COURIER_OK');
  assert.match(good.line, /92% সফল.*পুরো COD/);
  assert.equal(good.ctx.customerRuleHold_(good.os, 2, true), '');
  const say = (t) => plain(t.ctx.customerRuleState_(signed('advance-state', { eventId: 'order_1_abc', phone: '01712345678' })));
  assert.deepEqual(say(good), { ok: true, state: 'COURIER_OK', amount: 0 });
  for (const v of ['bad', '']) { const t = go({ verdict: v, text: 'Pathao: x' }); assert.equal(t.now, 'DUE:80'); assert.match(t.line, /📦 Pathao: x/); assert.deepEqual(say(t), { ok: true, state: 'DUE', amount: 80 }); }
  assert.equal(go({ verdict: 'good', text: '' }, [order('A0', '01712345678', 'Fake'), order('A1', '01712345678', 'Pending')]).now, 'DUE:80', 'refused here once: other shops do not count');
  const known = go({ verdict: 'bad', text: '' }, [order('A0', '01712345678', 'Delivered'), order('A1', '01712345678', 'Pending')]);
  assert.deepEqual([known.now, known.asked], ['', []], 'known here: nobody is asked');
  const undecided = load([order('A1', '01712345678', 'Pending', { 37: 'order_1_abc' })]);
  assert.equal(say(undecided).state, 'PENDING');
  assert.equal(undecided.ctx.customerRuleState_({ Payload: '{}', Signature: '' }).error, 'FORBIDDEN');
  assert.equal(good.ctx.adminCustomerRuleGet_({ Phone: '01712345678' }).customer.rule, 'cod');
});

test('switched off: no courier is asked', () => {
  const t = load([order('A1', '01712345678', 'Pending')], { on: false });
  t.ctx.courierRecordForRule_ = () => { throw new Error('asked'); };
  assert.equal(place(t, 2), '');
  assert.equal(t.state(2), '');
});

test('rejected payment: no money, still held, the same TrxID is refused, a new one waits again', () => {
  const t = load([order('A1', '01712345678', 'Pending', { 15: 'bKash 9ABC12XYZ', 37: 'order_1_abc', 47: 'CLAIMED:80' })], { on: false });
  t.os.rows[0][47] = 'Advance Rule';
  assert.equal(t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'reject' }).order.advanceRule.state, 'REJECTED');
  assert.equal(t.os.rows[1][41], 0);
  assert.notEqual(t.ctx.customerRuleHold_(t.os, 2, false), '');
  assert.deepEqual(plain(t.ctx.customerRuleExport_(signed('customer-rules', {}))).rejected, ['order_1_abc']);
  assert.equal(t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'reject' }).error, 'NOTHING_DUE');
  const claim = (trx) => t.ctx.customerRuleClaim_(signed('advance-claim', { eventId: 'order_1_abc', phone: '01712345678', trx }));
  assert.equal(claim('9ABC12XYZ').error, 'TRX_USED');
  assert.equal(claim('8NEW12XYZ').state, 'CLAIMED');
  assert.equal(t.state(2), 'CLAIMED:80');
});

test('an order waiting for payment verification cannot be confirmed; it can be cancelled, and confirmed after approval', () => {
  const t = load([order('A1', '01712345678', 'Pending', { 47: 'CLAIMED:80' })]);
  t.os.rows[0][47] = 'Advance Rule';
  const set = (Status) => t.ctx.adminOrderUpdate_({ OrderId: 'A1', Status, CallVerified: '1' });
  t.ctx.admHasParam_ = (e, k) => k in e;
  for (const s of ['Confirmed', 'Processing', 'Shipped']) assert.equal(set(s).error, 'PAYMENT_NOT_VERIFIED');
  assert.equal(t.os.rows[1][9], 'Pending');
  t.ctx.adminAdvanceDecision_({ OrderId: 'A1', Decision: 'received' });
  assert.notEqual((set('Confirmed') || {}).error, 'PAYMENT_NOT_VERIFIED');
});

test('the owner\'s own column after ours is left alone: ours goes last and is found by its name', () => {
  // The live sheet: 49 columns with the size column, and "QA Check" where this column was expected.
  const t = load([order('A1', '01712345678', 'Pending'), order('A2', '01812345678', 'Pending')]);
  t.ctx.onlineOrderHasSizeColumn_ = () => true;
  const rows = t.os.rows.map((r) => { const x = r.slice(0, 46); x.splice(7, 0, ''); while (x.length < 49) x.push(''); return x; });
  rows[0][47] = 'Size auto'; rows[0][48] = 'QA Check'; rows[1][48] = 'ADDRESS missing';
  const live = sheet('Online Order', rows, 49);
  assert.equal(t.ctx.customerRuleColumn_(live, false), 0);
  assert.equal(t.ctx.customerRuleHold_(live, 2, false), '', 'orders can be confirmed and sent');
  assert.deepEqual(plain(t.ctx.customerRuleRejected_(live)), []);
  t.ctx.customerRuleWrite_(live, 2, 'DUE', 80);
  t.ctx.customerRuleWrite_(live, 3, 'DUE', 150);
  assert.deepEqual([rows[0][48], rows[0][49], rows[1][48], rows[1][49], rows[2][49]], ['QA Check', 'Advance Rule', 'ADDRESS missing', 'DUE:80', 'DUE:150']);
  assert.equal(t.ctx.customerRuleRead_(live, 3).amount, 150);
});
