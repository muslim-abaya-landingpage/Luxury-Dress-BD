'use strict';
// Public order tracking and the customer's change / cancel request (apps-script/OrderTrack.gs, order-track.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const NOW = Date.UTC(2026, 11, 28, 19);

function pick(source, name) {
  const s = source.indexOf('function ' + name + '(');
  assert.ok(s !== -1, name);
  let depth = 0;
  for (let i = source.indexOf('{', s); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(s, i + 1);
  }
}
function row(over) {
  const r = new Array(47).fill('');
  Object.assign(r, { 0: '27-12-2026 15:58:06', 1: 'Test Buyer', 2: '01711111111', 3: 1, 5: 'Old address', 6: '1. Linen Set', 7: 910, 8: 'MA-20261227-2964', 9: 'Confirmed', 13: 'ঢাকা',
    32: JSON.stringify([{ id: 'set-1', name: 'Linen Set', qty: 1, size: '44', color: 'navy' }]) }, over);
  return r;
}
function load(rows, opts = {}) {
  const sent = [], writes = [];
  const code = read('apps-script/Code.gs');
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
  const ctx = {
    console: { error() {} }, ADM_COL_ADMIN_NOTE: 40, Date: FakeDate,
    param_: (e, k) => (e.parameter[k] == null ? '' : e.parameter[k]),
    rateLimit_: () => { if (opts.limited) throw new Error('RATE_LIMIT'); }, windowRateLimit_: () => { if (opts.limited) throw new Error('RATE_LIMIT'); },
    readOnlineOrderRows_: () => { if (opts.broken) throw new Error('secret internal text'); return [['header'], ...rows]; }, onlineOrderColumn_: (_, c) => c + 1,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => '29-12 01:00' },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ getRange: (r, c) => ({ getValue: () => opts.note || '', setValue: (v) => writes.push([r, c, v]) }) }) }) },
    sendTelegramText_: (m) => { sent.push(m); return { ok: !opts.telegramDown }; },
  };
  vm.createContext(ctx);
  vm.runInContext([pick(code, 'normalizePhone_'), pick(code, 'normalizeSteadfastDeliveryStatus_'), pick(code, 'sheetOrderStatusFromCourier_'),
    pick(read('apps-script/AdminOrders.gs'), 'admCartItems_'), read('apps-script/OrderTrack.gs')].join('\n'), ctx);
  const track = (p) => plain(ctx.getOrderTrackStatus_({ parameter: p }));
  const ask = (p) => plain(ctx.orderChangeRequest_({ parameter: { Phone: '01711111111', OrderId: 'MA-20261227-2964', ...p } }));
  return { ctx, sent, writes, track, ask };
}

test('order times are read day-first in Bangladesh time', () => {
  const { ctx } = load([]);
  assert.equal(ctx.orderTimeIso_('27-12-2026 15:58:06'), '2026-12-27T09:58:06.000Z');
  assert.equal(ctx.orderTimeIso_('06-12-2026 02:20:00'), '2026-12-05T20:20:00.000Z', '6 Dec, not 12 June');
  assert.equal(ctx.orderTimeIso_(new Date('2026-12-01T10:00:00Z')), '2026-12-01T10:00:00.000Z');
  for (const bad of ['', 'abc', '45-13-2026', null]) assert.equal(ctx.orderTimeIso_(bad), '');
});

test('one order with an unreadable time does not hide the others', () => {
  const r = load([row({ 0: 'not a time', 8: 'MA-1-1' }), row()]).track({ Phone: '01711111111' });
  assert.equal(r.ok, true);
  assert.equal(r.orders.length, 2);
  assert.equal(r.orders[1].date, '');
});

test('phone alone shows progress only; the order ID opens the details', () => {
  const f = load([row(), row({ 2: '01999999999', 8: 'MA-20261227-1111' })]);
  const part = f.track({ Phone: '01711111111' });
  assert.equal(part.orders.length, 1);
  assert.deepEqual(Object.keys(part.orders[0]).sort(), ['courierText', 'date', 'eta', 'full', 'orderId', 'stage', 'state', 'status', 'statusText']);
  assert.equal(part.orders[0].orderId, 'MA-20261227-••••');
  assert.ok(!JSON.stringify(part).includes('2964'));
  const full = f.track({ Phone: '+880 ১৭১১-১১১১১১', OrderId: ' #ma-২০২৬১২২৭-2964 ' }).orders[0];
  assert.equal(full.orderId, 'MA-20261227-2964');
  assert.equal(full.items[0].color, 'navy');
  assert.equal(full.canRequest, true);
  assert.equal(f.track({ Phone: '01711111111', OrderId: 'MA-20261227-1111' }).orders.length, 0, "another customer's order");
});

test('bad number, rate limit and internal errors give Bangla messages without internals', () => {
  assert.equal(load([]).track({ Phone: '123' }).error, 'INVALID_PHONE');
  assert.equal(load([], { limited: true }).track({ Phone: '01711111111' }).error, 'RATE_LIMIT');
  const broken = load([], { broken: true }).track({ Phone: '01711111111' });
  assert.equal(broken.ok, false);
  assert.doesNotMatch(broken.message, /[a-z]/i);
});

test('each status is shown as what it means', () => {
  const v = (s, c, d) => { const x = load([]).ctx.orderTrackView_(s, c, d || 1); return x.state + x.stage; };
  assert.equal(v('Pending', ''), 'active0');
  assert.equal(v('Confirmed', ''), 'active1');
  assert.equal(v('Processing', ''), 'active2');
  assert.equal(v('Shipped', 'pending'), 'active3');
  assert.equal(v('Shipped', 'hold'), 'hold3');
  assert.equal(v('Delivered', 'delivered'), 'delivered4');
  assert.equal(v('Cancelled', 'returned'), 'returned3');
  assert.equal(v('Cancelled', ''), 'cancelled0');
  assert.equal(v('Fake', ''), 'checking0');
  assert.equal(v('', '', 200), 'old0');
  assert.equal(load([]).ctx.orderTrackView_('Shipped', 'unknown', 1).courierText, '', 'no raw courier word');
});

test('expected delivery: 2-3 days in Dhaka, 3-5 outside, counted from the booking day, never before confirmation', () => {
  const eta = (over) => load([row(over)]).track({ Phone: '01711111111' }).orders[0].eta;
  assert.deepEqual(eta({}), { days: [2, 3], from: '2026-12-29', to: '2026-12-30', late: false });
  assert.deepEqual(eta({ 13: 'ঢাকার বাইরে' }), { days: [3, 5], from: '2026-12-30', to: '2027-01-01', late: false });
  assert.deepEqual(eta({ 9: 'Pending' }), { days: [2, 3], from: '', to: '', late: false });
  assert.equal(eta({ 0: '20-12-2026 10:00:00', 9: 'Shipped', 10: 'SFR261227ST9FF2B4EBD' }).from, '2026-12-29');
  assert.equal(eta({ 0: '20-12-2026 10:00:00', 9: 'Shipped' }).late, true);
  assert.equal(eta({ 9: 'Delivered' }), null);
});

test('courier "hold" keeps the order open; a closed order stays closed', () => {
  const f = load([]).ctx.sheetOrderStatusFromCourier_;
  assert.equal(f('hold', 'Shipped'), 'Shipped');
  assert.equal(f('hold', 'Cancelled'), 'Cancelled');
  assert.equal(f('hold', 'Fake'), 'Fake');
  assert.equal(f('cancelled', 'Shipped'), 'Cancelled');
  assert.equal(f('delivered', 'Shipped'), 'Delivered');
});

test('a request is saved in the right order\'s admin note and sent to Telegram; the status is untouched', () => {
  const f = load([row({ 8: 'MA-OTHER-1' }), row(), row({ 2: '01999999999' })], { note: 'আগের নোট' });
  assert.equal(f.ask({ Kind: 'address', Text: 'House 5,\nRoad 2, Mirpur, Dhaka' }).ok, true);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.writes[0].slice(0, 2), [3, 41]);
  assert.match(f.writes[0][2], /^\[কাস্টমারের অনুরোধ .*House 5, Road 2, Mirpur, Dhaka \| আগের নোট$/);
  assert.match(f.sent[0], /MA-20261227-2964[\s\S]*Old address[\s\S]*House 5/);
  const down = load([row()], { telegramDown: true });
  assert.equal(down.ask({ Kind: 'cancel' }).ok, true, 'already saved in the note');
});

test('no request without the right phone + ID, after booking, for closed orders, or without an address', () => {
  const err = (over, p, o) => { const f = load([row(over)], o); const r = f.ask({ Kind: 'cancel', ...p }); assert.equal(f.writes.length + f.sent.length, 0); return r.error; };
  assert.equal(err({}, { Phone: '01999999999' }), 'NOT_FOUND');
  assert.equal(err({}, { OrderId: '' }), 'INVALID_REQUEST');
  assert.equal(err({}, { Kind: 'delete' }), 'INVALID_REQUEST');
  assert.equal(err({ 10: 'SFR1' }), 'TOO_LATE');
  assert.equal(err({ 9: 'Delivered' }), 'TOO_LATE');
  assert.equal(err({}, { Kind: 'address', Text: 'x' }), 'ADDRESS_REQUIRED');
  assert.equal(err({}, {}, { limited: true }), 'RATE_LIMIT');
});

test('page: Bangla digits, ordered colour photo only, escaped text', () => {
  const ctx = { URLSearchParams };
  vm.createContext(ctx);
  vm.runInContext(read('order-track.js'), ctx);
  const m = ctx.MAOrderTrack;
  assert.equal(m.cleanPhone('০১৯৭১৬৪২৬৮৩'), '01971642683');
  assert.equal(m.cleanPhone('+880 1971-642683'), '01971642683');
  assert.equal(m.cleanPhone('0197164268'), '');
  assert.equal(m.cleanId('#ma-২০২৬১২২৭-2964'), 'MA-20261227-2964');
  assert.equal(m.dayText('2026-12-30'), '৩০ ডিসেম্বর');
  assert.equal(m.dayText('2026-12-27T20:00:00Z'), '২৮ ডিসেম্বর', 'the day in Bangladesh');
  const cat = { a: [{ id: 'set-1', name: 'Linen Set', image: 'multi.webp', colorVariants: [{ color: 'navy', colorLabel: 'Navy Blue', image: 'navy.webp' }] }] };
  assert.equal(m.itemInfo({ id: 'set-1', color: 'navy' }, cat).photo, '/navy.webp');
  assert.equal(m.itemInfo({ id: 'set-1', color: 'red' }, cat).photo, '', 'no photo rather than another colour');
  assert.equal(m.itemInfo({ id: 'OLD-ID', name: 'Linen Set', color: 'navy' }, cat).photo, '/navy.webp');
  const html = m.cardHtml({ full: true, state: 'active', stage: 1, orderId: '<img src=x onerror=1>', items: [{ name: '<b>x</b>' }] }, cat);
  assert.doesNotMatch(html, /<img src=x|<b>x/);
});
