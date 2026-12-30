'use strict';
// Reports worked out from the order list, the invoice barcode, and the Coupons page's server side.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const NOW = Date.parse('2026-12-30T09:00:00Z');

const box = { module: { exports: {} }, document: {} };
vm.runInNewContext(read('admin-reports.js'), box);
const R = box.module.exports;
const order = (o) => ({ phone: '01700000001', name: 'A', status: 'Delivered', time: '30-12-2026 10:00:00', source: 'Website', district: 'ঢাকা', total: 1400, subtotal: 1250, items: ['Maroon Abaya Set × 1 pcs = ৳1,250'], cartItems: [], ...o });

test('customer report: new, repeated and all-time counts; fake and test orders make no customer', () => {
  const list = [
    order({}), order({ time: '01-11-2026 10:00:00' }),
    order({ phone: '01700000002', time: '29-12-2026 10:00:00', source: 'Facebook' }),
    order({ phone: '01700000003', time: '01-10-2026 10:00:00' }),
    order({ phone: '01700000004', status: 'Fake' }), order({ phone: '01700000005', isTestOrder: true })
  ];
  const r = plain(R.customerReport(list, '7d', NOW));
  assert.deepEqual([r.total, r.active, r.fresh, r.repeated], [3, 2, 1, 1]);
  assert.deepEqual(r.sources, [{ name: 'Facebook', count: 1 }, { name: 'Website', count: 1 }]);
  assert.equal(R.customerReport(list, 'all', NOW).active, 3);
});

test('product report: sold and revenue count delivered orders only, and lines match the catalogue by ID or name', () => {
  const catalog = [{ id: 'ABY-1', name: 'Maroon Abaya Set', price: 1250, image: 'a.webp' }];
  const r = plain(R.productReport([
    order({}), order({ status: 'Shipped', cartItems: [{ id: 'ABY-1', name: 'Old name', qty: 2 }], items: ['Old name × 2 pcs = ৳2,500'] }),
    order({ status: 'Cancelled' }), order({ status: 'Fake' }), order({ time: '01-01-2026 10:00:00' })
  ], '30d', catalog, NOW));
  assert.equal(r.length, 1);
  const { name, orders, items, sold, revenue, value, failed, confirmed, shipped, soldOrders, success } = r[0];
  assert.deepEqual({ name, orders, items, sold, revenue, value, failed, confirmed, shipped, soldOrders, success },
    { name: 'Maroon Abaya Set', orders: 3, items: 4, sold: 1, revenue: 1250, value: 5000, failed: 1, confirmed: 2, shipped: 2, soldOrders: 1, success: 50 });
});

test('product report: views and cart adds join by product ID, also for a product nobody ordered', () => {
  const catalog = [{ id: 'ABY-1', name: 'Maroon Abaya Set', price: 1250 }, { id: 'ABY-2', name: 'Other', price: 900 }];
  const r = plain(R.productReport([order({})], '30d', catalog, NOW, { 'ABY-1': { views: 9, carts: 3 }, 'ABY-2': { views: 4, carts: 0 }, GONE: { views: 5, carts: 5 } }));
  assert.deepEqual(r.map((x) => [x.name, x.views, x.carts, x.orders]), [['Maroon Abaya Set', 9, 3, 1], ['Other', 4, 0, 0]]);
});

test('invoice barcode is valid Code 128 and reads back as the order number', () => {
  const win = {};
  vm.runInNewContext(read('admin-invoice.js'), { window: win, document: {} });
  const id = 'MA-20261229-4558', svg = win.MaInvoice.barcode(id);
  const bars = [...svg.matchAll(/M(\d+) 0h(\d+)v/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const total = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
  assert.equal(total, 11 * (id.length + 2) + 13);
  let bits = '';
  for (const [x, w] of bars) bits = bits.padEnd(x, '0') + '1'.repeat(w);
  const table = /var C128 = "([^"]+)"/.exec(read('admin-invoice.js'))[1].split(' ');
  assert.equal(new Set(table).size, 103);
  const code = (w) => [...w].map((n, i) => (i % 2 ? '0' : '1').repeat(Number(n))).join('');
  const values = [];
  for (let i = 1; i < id.length + 2; i++) values.push(table.findIndex((w) => code(w) === bits.slice(i * 11, i * 11 + 11)));
  const check = values.pop();
  assert.equal(values.map((v) => String.fromCharCode(v + 32)).join(''), id);
  assert.equal(check, values.reduce((n, v, i) => n + v * (i + 1), 104) % 103);
  assert.equal(win.MaInvoice.barcode(''), '');
  assert.match(win.MaInvoice.html({ orderId: id, design: 'x', total: 1 }), /class="bc"/);
});

function couponServer(rows, owner = true) {
  const code = read('apps-script/Code.gs');
  const fn = (name) => { const at = code.indexOf('function ' + name + '('); let d = 0; for (let i = code.indexOf('{', at); ; i++) { if (code[i] === '{') d++; if (code[i] === '}' && --d === 0) return code.slice(at, i + 1); } };
  const sheet = {
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }), getLastRow: () => rows.length,
    getRange: (r, c) => ({ setNumberFormat() {}, setValue(v) { (rows[r - 1] = rows[r - 1] || [])[c - 1] = v; }, setValues(v) { v[0].forEach((x, i) => { rows[r - 1][c - 1 + i] = x; }); } })
  };
  const ctx = { Date, param_: (e, k) => e[k], verifyAdminSession_: () => ({ ok: true }), requireOwnerAdmin_: () => (owner ? null : { ok: false, error: 'OWNER_ONLY' }), getCouponsSheet_: () => sheet,
    Utilities: { formatDate: (d) => new Date(d.getTime() + 6 * 3600000).toISOString().slice(0, 10) }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) } };
  vm.runInNewContext(['adminCouponList_', 'adminCouponSave_', 'validateCouponCode_', 'appendRow_', 'writeRowAt_'].map(fn).join('\n'), ctx);
  return ctx;
}
const HEAD = ['Code', 'Type', 'Value', 'MinOrder', 'ExpiryDate', 'UsageLimit', 'UsedCount', 'Active'];

test('coupons: add, edit without touching the used count, turn off, and checkout agrees', () => {
  const rows = [HEAD.slice(), ['OLD', 'percent', 5, 0, '', 0, 7, true]], S = couponServer(rows);
  assert.equal(S.adminCouponSave_({ Code: 'eid10', CouponType: 'percent', Value: '10', MinOrder: '1000', Expiry: '2099-01-31', Limit: '5', Active: '1', New: '1' }).ok, true);
  assert.equal(S.validateCouponCode_('EID10', 2000).discount, 200);
  assert.equal(rows[2][4].toISOString(), '2099-01-31T17:59:59.000Z', 'the last day itself still counts');
  assert.equal(S.adminCouponSave_({ Code: 'EID10', CouponType: 'fixed', Value: '50', Active: '1', New: '1' }).error, 'EXISTS');
  assert.equal(S.adminCouponSave_({ Code: 'OLD', CouponType: 'fixed', Value: '50', Active: '0' }).ok, true);
  assert.equal(rows[1][6], 7);
  assert.equal(S.validateCouponCode_('OLD', 2000).error, 'INACTIVE');
  assert.deepEqual(plain(S.adminCouponList_({}).coupons.map((c) => [c.code, c.state, c.expiry])), [['EID10', 'active', '2099-01-31'], ['OLD', 'off', '']]);
});

test('coupons: bad values are refused, unknown codes are not created by an edit, and only the owner may use it', () => {
  const rows = [HEAD.slice()], S = couponServer(rows);
  assert.equal(S.adminCouponSave_({ Code: 'A B', Value: '5', New: '1' }).error, 'INVALID_CODE');
  assert.equal(S.adminCouponSave_({ Code: 'BIG', CouponType: 'percent', Value: '101', New: '1' }).error, 'INVALID_VALUE');
  assert.equal(S.adminCouponSave_({ Code: 'NOPE', CouponType: 'percent', Value: '5' }).error, 'NOT_FOUND');
  assert.equal(rows.length, 1);
  assert.equal(couponServer(rows, false).adminCouponSave_({ Code: 'EID', Value: '5', New: '1' }).error, 'OWNER_ONLY');
  assert.equal(couponServer(rows, false).adminCouponList_({}).error, 'OWNER_ONLY');
});
