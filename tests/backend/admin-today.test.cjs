'use strict';
// Admin → আজকের কাজ (admin-today.js): which order waits for what.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const box = { module: { exports: {} } };
require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'admin-today.js'), 'utf8'), box);
const T = box.module.exports;

const NOW = Date.UTC(2026, 11, 31, 0, 0); // 31 Dec 2026, 06:00 in Dhaka
const DAY = 86400000;
const at = (days) => { const s = new Date(NOW - days * DAY + 6 * 3600000).toISOString(); return s.slice(8, 10) + '-' + s.slice(5, 7) + '-' + s.slice(0, 4) + ' ' + s.slice(11, 19); };
let n = 0;
const order = (o) => Object.assign({ orderId: 'MA-' + ++n, phone: '0170000' + String(1000 + n), status: 'Pending', time: at(0.5), district: 'ঢাকা', adminNote: '', items: [] }, o);
const ids = (rows) => Array.from(rows, (r) => r.order.orderId);

test('each order lands in one list only', () => {
  const o = [order({ orderId: 'new' }), order({ orderId: 'older', time: at(3) }), order({ orderId: 'ready', status: 'Confirmed', time: at(1) }), order({ orderId: 'packing', status: 'Processing', time: at(2) }),
    order({ orderId: 'done', status: 'Delivered', tracking: 'T' }), order({ orderId: 'no', status: 'Cancelled' }), order({ orderId: 'test', isTestOrder: true }),
    order({ orderId: 'ancient', time: at(31) }), order({ orderId: 'legacy', oldRecord: true }), order({ orderId: 'undated', time: '' })];
  const r = T.build(o, NOW);
  assert.deepEqual(ids(r.call), ['new', 'older', 'undated'], 'newest first; no date is still shown');
  assert.deepEqual(ids(r.send), ['packing', 'ready'], 'oldest first');
  assert.deepEqual(ids(r.old).sort(), ['ancient', 'legacy']);
  assert.deepEqual([r.late.length, r.later.length], [0, 0]);
});

test('an order booked with a courier is never offered for a call or a second booking', () => {
  const r = T.build([order({ tracking: 'T1' }), order({ status: 'Confirmed', consignmentId: 'C1' })], NOW);
  assert.deepEqual([r.call.length, r.send.length], [0, 0]);
});

test('late parcels: 5 days in Dhaka, 7 outside, hold at once; finished ones never', () => {
  const s = (id, days, x) => order(Object.assign({ orderId: id, status: 'Shipped', tracking: 'T', time: at(days), courierStatus: 'in_review' }, x));
  const r = T.build([s('d4', 4.5), s('d5', 5.1), s('o6', 6.5, { district: 'ঢাকার বাইরে' }), s('o7', 7.1, { district: 'ঢাকার বাইরে' }), s('hold', 1, { courierStatus: 'hold' }),
    s('delivered', 9, { courierStatus: 'delivered_approval_pending' }), s('back', 9, { courierStatus: 'cancelled' }), s('partial', 9, { courierStatus: 'partial_delivered' }), s('forgotten', 91)], NOW);
  assert.deepEqual(ids(r.late), ['hold', 'o7', 'd5']);
});

test('an unanswered call: one mark counted up, the note is kept, back after three hours', () => {
  let note = T.addCall("'কাপড় মোটা চাই", NOW);
  assert.equal(note, '📞 ফোন ধরেনি ×1 (31-12-2026 06:00) | কাপড় মোটা চাই');
  note = T.addCall(note, NOW + 5 * 3600000);
  assert.equal(note, '📞 ফোন ধরেনি ×2 (31-12-2026 11:00) | কাপড় মোটা চাই');
  assert.ok(T.addCall('x'.repeat(500), NOW).startsWith('📞 ফোন ধরেনি ×1'), 'a full note cannot push the mark out');
  const o = [order({ orderId: 'a', status: 'No Response', adminNote: note }), order({ orderId: 'b', status: 'No Response' })];
  const soon = T.build(o, NOW + 7 * 3600000), after = T.build(o, NOW + 8.1 * 3600000);
  assert.deepEqual([ids(soon.call), ids(soon.later)], [['b'], ['a']]);
  assert.deepEqual([after.call.length, after.later.length], [2, 0]);
  assert.equal(after.call.find((r) => r.order.orderId === 'a').calls.count, 2);
});

test('two open orders of one number are pointed out', () => {
  const r = T.build([order({ phone: '01711111111' }), order({ phone: '01711111111', status: 'Confirmed' }), order({ phone: '01711111111', status: 'Delivered' })], NOW);
  assert.deepEqual([r.call[0].sameNumber, r.send[0].sameNumber], [2, 2]);
});

test('saving reads the order again: a change made elsewhere is not overwritten', async () => {
  const sent = [];
  const admin = (fresh) => ({ call: async (type, f) => { if (type === 'AdminOrderGet') return { order: fresh }; sent.push(f); return { order: Object.assign({}, fresh, f), hooks: {} }; } });
  let r = await T.change(admin({ orderId: 'x', status: 'Cancelled' }), 'x', T.toCall, () => ({ Status: 'Confirmed' }));
  assert.equal(r.result, 'changed'); assert.equal(sent.length, 0);
  r = await T.change(admin({ orderId: 'x', status: 'Pending', adminNote: 'new note' }), 'x', T.toCall, (o) => ({ Status: 'No Response', AdminNote: T.addCall(o.adminNote, NOW) }));
  assert.equal(r.result, 'saved');
  assert.match(sent[0].AdminNote, / \| new note$/);
});

test('the page is in the menu, needs the order permission and loads what it uses', () => {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('admin-navigation.json'), /"href": "admin-today\.html"/);
  assert.match(read('admin-guard.js'), /"admin-today\.html": \["orders\.view"\]/);
  const html = read('admin-today.html');
  for (const f of ['admin-order-tools.js', 'admin-dashboard-cancel.js', 'admin-page-shell.js', 'admin-today.css']) assert.ok(html.includes(f), f);
  assert.match(html, /noindex/);
});
