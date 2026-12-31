'use strict';
// A parcel on its way back: shown as "ফেরত আসছে", its pieces stay reserved until it is in hand, and only the money
// really paid counts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const { returnState } = (() => { const s = { module: { exports: {} } }; vm.runInNewContext(read('admin-order-status.js'), s); return s.module.exports; })();
const RECEIVED = 'ফেরত বুঝে পাওয়া গেছে (পুরো ফেরত, অবস্থা: ভালো) 2027-01-03';

function shop(over = {}) {
  const sheets = {}, calls = [];
  const sheet = (rows) => ({ rows, getLastRow: () => rows.length, getDataRange: () => ({ getValues: () => rows }),
    getRange: (r, c, h = 1, w = 1) => ({
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
      getValue: () => (rows[r - 1] || [])[c - 1] ?? '', setNumberFormat() { return this; },
      setValue(v) { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; return this; },
      setValues(v) { v.forEach((x, i) => { while (rows.length < r + i) rows.push([]); x.forEach((y, j) => { rows[r - 1 + i][c - 1 + j] = y; }); }); return this; } }) });
  const order = Object.assign(Array(48).fill(''), { 0: '30-12-2026 17:50:00', 1: 'Test', 2: '01700000000', 3: 1, 4: 80, 7: '980', 8: 'MA-1', 9: 'Shipped', 10: 'T1', 11: 'C1', 12: 'partial_delivered', 13: 'ঢাকা', 14: 'Cash On Delivery', 32: JSON.stringify([{ id: 'S', qty: 1, price: 900 }]), 35: 'RESERVED' }, over);
  sheets['Online Order'] = sheet([Array(48).fill(''), order]);
  const c = { console: { log() {}, error() {} },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet([])) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) } };
  vm.createContext(c);
  ['Code.gs', 'AdminOrders.gs', 'PartialDelivery.gs', 'ProductProfit.gs', 'ServerConversions.gs'].forEach((f) => vm.runInContext(read('apps-script/' + f), c));
  const main = sheets['Online Order'];
  Object.assign(c, { verifyAdminSession_: () => ({ ok: true, name: 'Owner' }), param_: (e, k) => e[k] ?? '', admHasParam_: (e, k) => k in e, admGetSheet_: () => main, admFindRow_: () => 2,
    readOnlineOrderRows_: (s, r, n) => (r ? s.rows.slice(r - 1, r - 1 + n).map((x) => x.slice()) : s.rows), onlineOrderColumn_: (_s, col) => col, admIsTestOrderRow_: () => false,
    ensureOnlineOrderStockStageHeader_() {}, admCourierSettlementData_: () => [], appendStockLedger_: (x) => calls.push(x.changeType),
    releaseStockForOrderItems_: (i) => { if (over.fail) throw new Error('STOCK_LEDGER_MISMATCH:x'); calls.push('back ' + i.map((x) => x.id + x.qty)); } });
  return { c, order: main.rows[1], rows: main.rows, calls };
}

test('which orders are on their way back', () => {
  const o = { tracking: 'T', status: 'Shipped' };
  assert.equal(returnState({ ...o, courierStatus: 'partial_delivered' }), 'amount');
  assert.equal(returnState({ ...o, courierStatus: 'partial_delivered', adminNote: RECEIVED }), 'amount', 'in hand, but the money is still not entered');
  assert.equal(returnState({ ...o, status: 'Cancelled', courierStatus: 'cancelled' }), 'coming');
  assert.equal(returnState({ ...o, status: 'Cancelled', courierStatus: 'cancelled', adminNote: RECEIVED }), 'received');
  assert.equal(returnState({ ...o, status: 'Delivered', courierStatus: 'partial_delivered' }), 'items');
  for (const x of [{ status: 'Cancelled' }, { ...o, courierStatus: 'in_review' }, { ...o, status: 'Delivered', courierStatus: 'delivered' }, { ...o, status: 'Fake', courierStatus: 'cancelled' }]) assert.equal(returnState(x), '');
});

test('nothing kept, 80 paid: cancelled with 80, stock held, then released once when the parcel is received', () => {
  const h = shop();
  const r = plain(h.c.adminPartialDeliverySave_({ OrderId: 'MA-1', Kept: '[0]', Collected: '80' }));
  assert.deepEqual(r, { ok: true, orderId: 'MA-1', total: 80, keptQty: 0, returnedQty: 1, stock: 'HELD' });
  assert.deepEqual([h.order[3], h.order[7], h.order[9], h.order[35]], [1, '80', 'Cancelled', 'RESERVED']);
  assert.deepEqual(h.calls, []);
  const back = plain(h.c.admReturnList_({})).pending[0];
  assert.deepEqual([back.kind, back.needsAmount], ['full', undefined]);
  assert.equal(plain(h.c.admCourierSettlementList_({})).orders[0].codDue, 80, 'the courier still owes the 80');
  const pnl = () => h.c.dailyPnlFromRows_(h.rows, { fromKey: '2026-12-01', toKey: '2026-12-31' }, '30d', {}, [], { steadfastInside: 60 }, h.c.partialRefused_()).totals;
  assert.deepEqual([pnl().orders, pnl().sales, pnl().courier], [0, 80, 60]);
  assert.equal(h.c.adminOrderUpdate_({ OrderId: 'MA-1', AdminNote: h.order[39] + ' | ' + RECEIVED }).ok, true);
  assert.deepEqual([h.calls, h.order[35], h.order[7]], [['back S1'], 'RELEASED', '80']);
  h.c.adminOrderUpdate_({ OrderId: 'MA-1', AdminNote: h.order[39] });
  assert.deepEqual(h.calls, ['back S1'], 'never released twice');
});

test('the courier cancels a parcel: stock waits for the parcel; an unsent or Fake order releases at once', () => {
  const h = shop({ 12: 'pending' });
  h.c.applySteadfastStatusToRow_(h.c.admGetSheet_(), 2, { delivery_status: 'cancelled' });
  assert.deepEqual([h.order[9], h.order[35], h.calls], ['Cancelled', 'RESERVED', []]);
  h.c.adminOrderUpdate_({ OrderId: 'MA-1', Status: 'Cancelled', AdminNote: RECEIVED });
  assert.deepEqual([h.order[35], h.calls], ['RELEASED', ['back S1']]);
  const scan = shop();
  scan.c.adminOrderUpdate_({ OrderId: 'MA-1', Status: 'Cancelled', AdminNote: RECEIVED });
  assert.deepEqual(scan.calls, ['back S1'], 'status and receipt in one save');
  const unsent = shop({ 9: 'Confirmed', 10: '', 11: '', 12: '' });
  unsent.c.adminOrderUpdate_({ OrderId: 'MA-1', Status: 'Cancelled' });
  assert.deepEqual(unsent.calls, ['back S1']);
  const fake = shop({ 12: 'pending' });
  fake.c.applyStockLifecycleForStatusChangeLocked_(fake.c.admGetSheet_(), 2, 'Fake');
  assert.deepEqual(fake.calls, ['back S1']);
});

test('receiving is refused, and nothing is saved, when the stock does not match', () => {
  const h = shop({ 9: 'Cancelled', 12: 'cancelled', fail: true }), before = JSON.stringify(h.order);
  assert.equal(h.c.adminOrderUpdate_({ OrderId: 'MA-1', AdminNote: RECEIVED }).error, 'STOCK_LEDGER_MISMATCH');
  assert.equal(JSON.stringify(h.order), before);
});

test('an order already in the released stage is not released again when received', () => {
  const h = shop({ 9: 'Cancelled', 12: 'cancelled', 35: 'RELEASED' });
  assert.equal(h.c.adminOrderUpdate_({ OrderId: 'MA-1', AdminNote: RECEIVED }).ok, true);
  assert.deepEqual(h.calls, []);
});

test('a partial delivery without its amount is not a sale in reports', () => {
  const { c } = shop(), r = (st, cs) => Object.assign([], { 9: st, 12: cs });
  assert.equal(c.partialAmountUnknown_(r('Shipped', 'partial_delivered')), true);
  assert.equal(c.partialAmountUnknown_(r('Delivered', 'partial_delivered')), false);
  assert.equal(c.partialAmountUnknown_(r('Shipped', 'in_review')), false);
});
