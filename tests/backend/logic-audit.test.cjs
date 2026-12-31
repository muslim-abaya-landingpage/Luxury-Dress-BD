'use strict';
// Sales and profit figures that were wrong (31 Dec 2026): partial delivery, cancelled/fake orders in the daily summary,
// test and returned orders in the ads report, courier cost, Processing orders, doubled products in Top selling.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

function gas(files, extra) {
  const ctx = Object.assign({ console: { log() {}, error() {} } }, extra);
  vm.createContext(ctx);
  files.forEach((f) => vm.runInContext(read('apps-script/' + f), ctx));
  return ctx;
}
const row = (o) => Object.assign(Array(48).fill(''), o);

test('partial delivery is not a full sale: it waits as Shipped, and never reopens a closed order', () => {
  const c = gas(['Code.gs']);
  assert.equal(c.sheetOrderStatusFromCourier_('partial_delivered', 'Shipped'), 'Shipped');
  assert.equal(c.sheetOrderStatusFromCourier_('partial_delivered', 'Delivered'), 'Delivered', 'already settled: a repeated webhook changes nothing');
  assert.equal(c.sheetOrderStatusFromCourier_('partial_delivered', 'Fake'), 'Fake');
  assert.equal(c.sheetOrderStatusFromCourier_('delivered', 'Shipped'), 'Delivered');
});

function partial(opts = {}) {
  const sheets = {}, calls = [];
  const sheet = (rows) => ({ rows,
    getLastRow: () => rows.length, getDataRange: () => ({ getValues: () => rows }),
    getRange: (r, c, h = 1, w = 1) => ({
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
      getValue: () => (rows[r - 1] || [])[c - 1] ?? '',
      setValue(v) { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; return this; },
      setValues(v) { v.forEach((x, i) => { while (rows.length < r + i) rows.push([]); x.forEach((y, j) => { rows[r - 1 + i][c - 1 + j] = y; }); }); return this; } }) });
  const cart = [{ id: 'A', name: 'Abaya', qty: 2, price: 1000 }, { id: 'B', name: 'Hijab', qty: 1, price: 300 }];
  sheets['Online Order'] = sheet([row({}), row(Object.assign({ 0: '30-12-2026 10:00:00', 1: 'N', 2: '01700000000', 3: 3, 4: 100, 7: '2400', 8: 'MA-1', 9: 'Shipped', 10: 'T1', 12: 'partial_delivered', 32: JSON.stringify(cart), 35: 'RESERVED', 39: 'old note', 41: 100 }, opts.row))]);
  const c = gas(['Code.gs', 'AdminOrders.gs', 'PartialDelivery.gs'], {
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sheet([])) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }
  });
  Object.assign(c, { verifyAdminSession_: () => ({ ok: true, name: 'Owner' }), param_: (e, k) => e[k] ?? '', admGetSheet_: () => sheets['Online Order'], admFindRow_: (_s, id) => (id === 'MA-1' ? 2 : 0),
    readOnlineOrderRows_: (s, r, n) => (r ? s.rows.slice(r - 1, r - 1 + n) : s.rows), onlineOrderColumn_: (_s, col) => col, admIsTestOrderRow_: () => false,
    ensureStockVariantsSheet_: () => sheet([]), reservedStockRequirements_: () => [], assertStockRequirementsReserved_: () => { if (opts.stockFails) throw new Error('STOCK_LEDGER_MISMATCH:x'); },
    finalizeSoldStockForOrderItems_: (i) => calls.push(['sold', i.map((x) => x.id + x.qty).join()]), releaseStockForOrderItems_: (i) => calls.push(['back', i.map((x) => x.id + x.qty).join()]),
    finalizeSoldDirectStockForOrderItems_: (i) => calls.push(['direct', i.map((x) => x.id + x.qty).join()]), appendStockLedger_: (x) => calls.push([x.changeType]) });
  return { c, order: () => sheets['Online Order'].rows[1], log: () => (sheets['Partial Deliveries'] || { rows: [] }).rows, calls, save: (Kept, Collected) => c.adminPartialDeliverySave_({ OrderId: 'MA-1', Kept: JSON.stringify(Kept), Collected: String(Collected) }) };
}

test('settling a partial delivery: total, quantity, cart, stock and status follow what was kept; the old order is kept', () => {
  const h = partial();
  assert.equal(plain(h.c.admReturnList_({})).pending[0].needsAmount, true);
  assert.equal(plain(h.c.admCourierSettlementList_({ })).orders.length, 0);
  const r = h.save([1, 0], 1100);
  assert.deepEqual(plain(r), { ok: true, orderId: 'MA-1', total: 1200, keptQty: 1, returnedQty: 2, stock: 'OK' });
  const o = h.order();
  assert.deepEqual([o[3], o[7], o[9], o[35]], [1, '1200', 'Delivered', 'SOLD'], 'total = 1100 collected + 100 advance');
  assert.deepEqual(JSON.parse(o[32]).map((x) => [x.id, x.qty]), [['A', 1]]);
  assert.match(o[39], /^old note \| আংশিক ডেলিভারি: রেখেছে 1 পিস/);
  assert.deepEqual(h.calls, [['sold', 'A1'], ['back', 'A1,B1']]);
  assert.equal(JSON.parse(h.log()[1][8]).length, 2, 'the full cart is in the log');
  assert.equal(h.save([1, 0], 1100).error, 'ALREADY_SETTLED');
  const list = plain(h.c.admReturnList_({}));
  assert.equal(list.pending[0].needsAmount, undefined, 'only receiving the parcel is left');
});

test('settling refuses wrong input and changes nothing when the stock does not match', () => {
  for (const [kept, amount, error] of [[[3, 0], 100, 'INVALID_KEPT'], [[1], 100, 'INVALID_KEPT'], [[0, 0], 0, 'NOTHING_KEPT'], [[1, 0], 2301, 'AMOUNT_TOO_HIGH'], [[1, 0], '', 'INVALID_AMOUNT'], [[1, 0], -5, 'INVALID_AMOUNT']]) {
    const h = partial(), before = JSON.stringify(h.order());
    assert.equal(h.save(kept, amount).error, error);
    assert.equal(JSON.stringify(h.order()), before);
  }
  const bad = partial({ stockFails: true }), before = JSON.stringify(bad.order());
  assert.equal(bad.save([1, 0], 1100).error, 'STOCK_UPDATE_FAILED');
  assert.equal(JSON.stringify(bad.order()), before);
  assert.deepEqual(bad.calls, []);
  assert.equal(partial({ row: { 12: 'delivered' } }).save([1, 0], 100).error, 'NOT_PARTIAL');
  const sold = partial({ row: { 9: 'Delivered', 35: 'SOLD' } });
  assert.equal(sold.save([1, 1], 1300).stock, 'REVIEW', 'counted as sold in full before: stock is for a person to correct');
  assert.deepEqual(sold.calls, [['RETURN_REVIEW_NEEDED']]);
  const old = partial({ row: { 32: '', 35: '' } });
  assert.equal(old.save([2], 1600).keptQty, 2, 'an old order without a cart: pieces only');
});

test('ads report: test, returned, cancelled and fake orders are not sales', () => {
  const c = gas(['Code.gs', 'AdminOrders.gs', 'MetaAds.gs']);
  const d = '31-12-2026 02:00:00', T = c.ADM_COL_TEST_ORDER - 1;
  const rows = [row({}), row({ 0: d, 1: 'A', 7: 1000, 9: 'Delivered' }), row({ 0: d, 1: 'T', 7: 5000, 9: 'Delivered', [T]: 'TEST' }), row({ 0: d, 1: 'R', 7: 700, 9: 'Returned' }), row({ 0: d, 1: 'F', 7: 900, 9: 'Fake' })];
  c.admGetSheet_ = () => 1; c.readOnlineOrderRows_ = () => rows;
  const s = c.adsSiteSales_({ from: '2026-12-31', to: '2027-01-01' });
  assert.deepEqual([s.orders, s.revenue, s.deliveredRevenue, s.cancelled], [1, 1000, 1000, 2]);
});

test('daily summary: cancelled orders are not sales and fake orders are not orders', () => {
  const src = read('apps-script/Code.gs'), at = src.indexOf('function sendDailySummaryEmail_('), sent = [];
  const c = { console: { log() {} }, Utilities: { formatDate: () => 'Y' }, SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({}) }) }, getAdminNotifyEmails_: () => [],
    sendTelegramText_: (t) => { sent.push(t); return { ok: true }; }, dayKeyFromCell_: () => 'Y', parseSignedOrderAmount_: Number,
    readOnlineOrderRows_: () => [[], ...[['Pending', 1000], ['Cancelled', 700], ['Fake', 5000], ['Delivered', 500]].map(([s, t]) => row({ 7: t, 9: s }))] };
  vm.createContext(c);
  vm.runInContext(src.slice(at, src.indexOf('\n}\n', at) + 3), c);
  c.sendDailySummaryEmail_();
  assert.match(sent[0], /মোট অর্ডার: 3\n/); assert.match(sent[0], /মোট বিক্রি: ৳1,500/); assert.match(sent[0], /Fake: 1/); assert.match(sent[0], /ফেরত: 1/);
});

test('profit: Processing counts as confirmed; courier cost is taken from the rates, once', () => {
  const c = gas(['Code.gs', 'AdminOrders.gs', 'ProductProfit.gs']);
  const d = '31-12-2026 02:00:00', b = { fromKey: '2026-12-01', toKey: '2026-12-31' }, cart = '[{"id":"P","qty":1,"price":900}]';
  assert.equal(c.productProfitFromRows_([row({}), row({ 0: d, 1: 'A', 9: 'Processing', 32: cart })], b, '30d', 'confirmed', { P: 500 }).orders, 1);
  const rates = { steadfastInside: 80, steadfastOutside: 150, pathaoInside: '' };
  const rows = [row({}), row({ 0: d, 1: 'A', 7: 1000, 9: 'Delivered', 10: 'T', 13: 'ঢাকা', 32: cart }), row({ 0: d, 1: 'B', 7: 900, 9: 'Cancelled', 10: 'T', 12: 'cancelled', 13: 'ঢাকার বাইরে' }),
    row({ 0: d, 1: 'C', 7: 900, 9: 'Cancelled' }), row({ 0: d, 1: 'D', 7: 500, 9: 'Delivered', 13: 'ঢাকা', 32: cart }), row({ 0: d, 1: 'E', 7: 100, 9: 'Delivered', 10: 'T', 13: 'Dhaka', 45: 'Pathao' })];
  const t = c.dailyPnlFromRows_(rows, b, '30d', { P: 500 }, [], rates).totals;
  assert.deepEqual([t.orders, t.sales, t.productCost, t.courier, t.net, t.unratedParcels], [3, 1600, 1000, 230, 370, 1]);
  const own = c.dailyPnlFromRows_(rows, b, '30d', { P: 500 }, [{ date: '2026-12-20', amount: 300, category: 'Courier/Shipping' }], rates).totals;
  assert.deepEqual([own.courier, own.expense, own.net], [0, 300, 300]);
});

test('top selling: old name, earlier ID and new ID of one product are one row', () => {
  const box = { module: { exports: {} } };
  vm.runInNewContext(read('admin-dashboard-overview.js'), box);
  const O = box.module.exports;
  const find = O.productFinder({ a: [{ id: 'DR-02', name: 'Baby Pink Floral Print Set' }, { id: 'N', name: 'China Popcorn', formerIds: ['TP-6'] }] });
  const rows = O.mergeRows([{ productId: 'x', name: 'Black Polka Dot', qty: 3 }, { productId: 'DR-02', name: 'Baby Pink Floral Print Set', qty: 2 }, { productId: 'legacy', name: 'Baby Pink', qty: 2 }, { productId: 'TP-6', name: 'a', qty: 1 }, { productId: 'N', name: 'b', qty: 1 }, { productId: 'y', name: 'কুর্তি ড্রেস', qty: 1 }], find);
  assert.deepEqual(plain(rows).map((r) => r.qty), [4, 3, 2, 1]);
});

test('accounting: the expense date is the Bangladesh date', () => {
  assert.match(read('admin-accounting.js'), /acExpDate'\)\.value = new Date\(Date\.now\(\) \+ 6 \* 3600000\)/);
});
