// Create Order: the admin may sell a size that has no stock row; it never touches stock, and counted sizes always do.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');

function world() {
  const stock = [['Product ID', 'Product Name', 'Category', 'Variant', 'Tracked', 'Available', 'Reserved'], ['silk', 'Silk Shirt', 'x', 'BLACK · 48', true, 5, 0]];
  const saved = [], moves = [];
  const cell = { setNumberFormat() {}, setValue() {}, setValues: (v) => { saved.push(v[0]); }, getValue: () => '', clearContent() {} };
  const sheet = { getRange: () => cell, getLastRow: () => 1, getLastColumn: () => 47 };
  const ctx = { console, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) } };
  vm.createContext(ctx);
  vm.runInContext(read('apps-script/Code.gs') + '\n' + read('apps-script/AdminOrders.gs'), ctx);
  Object.assign(ctx, { ensureStockVariantsSheet_: () => ({ getDataRange: () => ({ getValues: () => stock }) }), ensureStockSheet_: () => ({ getDataRange: () => ({ getValues: () => [['id']] }) }),
    mutateStockVariant_: (m) => moves.push([m.productId, m.variant, m.deltaAvailable]), admGetSheet_: () => sheet, admBlockedMap_: () => ({}), admFindRow_: () => 0,
    appendOnlineOrderRowLocked_: () => 2, onlineOrderColumn_: (s, c) => c, formatOnlineOrderSizes_: () => '', flagNewOrderRisk_() {}, formatOnlineOrderProductCell_() {}, setupOrderStatusDropdown_() {}, isPurchaseStatus_: (s) => s === 'Confirmed' });
  for (const n of ['ensureOnlineOrderHeaders_', 'ensureOnlineOrderImageHeaders_', 'ensureOnlineOrderMetaFieldHeaders_', 'ensureCouponMetaHeaders_', 'ensureOnlineOrderStockStageHeader_', 'ensureOnlineOrderSourceHeader_', 'ensureOnlineOrderTrackingEventIdHeader_']) ctx[n] = () => {};
  const make = (item, allow) => ctx.admOrderCreate_({ parameter: { Name: 'Rima', Phone: '01711111111', Address: 'House 3, Dhanmondi', Charge: '80', AllowUntracked: allow ? '1' : '', ItemsJSON: JSON.stringify([{ id: 'silk', price: 900, qty: 1, ...item }]) } }, 'Admin');
  const cart = () => JSON.parse(saved.map((v) => v.find((x) => typeof x === 'string' && x.startsWith('[{'))).find(Boolean));
  return { ctx, stock, moves, saved, make, cart };
}

test('an uncounted size is refused first, then saved without touching stock, also when it is confirmed later', () => {
  const w = world(), item = { name: 'Silk Shirt [Color: Royal Blue]', size: '44' };
  assert.equal(w.make(item).error, 'VARIANT_NOT_TRACKED');
  const res = w.make(item, true); assert.equal(res.ok, true, res.message); assert.equal(w.moves.length, 0);
  const cart = w.cart(); assert.equal(cart[0].noStock, true); assert.equal(cart[0].size, '44');
  assert.ok(w.saved.some((v) => v.some((x) => /স্টক থেকে কমেনি: .*44/.test(String(x)))));
  assert.doesNotThrow(() => w.ctx.reserveStockForOrderItems_(cart, 'MA-1', 'system')); assert.equal(w.moves.length, 0);
});
test('a counted colour and size takes the stock even when uncounted sizes are allowed', () => {
  const w = world(); assert.ok(w.make({ name: 'Silk Shirt [Color: BLACK]', size: '48' }, true).ok);
  assert.deepEqual(w.moves, [['silk', 'BLACK · 48', -1]]); assert.equal(w.cart()[0].noStock, undefined);
  w.stock[1][5] = 0; assert.equal(w.make({ name: 'Silk Shirt [Color: BLACK]', size: '48' }, true).error, 'OUT_OF_STOCK');
});
test('a plain 48 uses the "Body 48" stock row, only for products whose sizes are body sizes', () => {
  const box = {}; box.window = box; vm.createContext(box); vm.runInContext(read('admin-order-paste.js'), box);
  const size = box.MaOrderPaste.stockSize, silk = { sizes: ['44', '48'], bodySizes: ['44', '48'], dressLengths: ['48'], sleeveSizes: ['18'], palazzoLengths: ['40', '44'] };
  assert.equal(size(silk, '48'), 'Body 48 · Length 48 · Sleeve 18');
  assert.equal(size({ sizes: ['44'], bodySizes: ['52'], dressLengths: ['44'] }, '44'), '', 'here 44 is the length');
  assert.equal(size({ sizes: ['50', '52'], bodySizes: ['52'] }, '52'), ''); assert.equal(size({ sizes: ['48'] }, '48'), ''); assert.equal(size(silk, 'XL'), '');
  const w = world(), item = { name: 'Silk Shirt [Color: BLACK]', size: '48', stockSize: size(silk, '48') };
  w.stock[1][3] = 'BLACK · Body 48';
  assert.equal(w.make(item).ok, true); assert.deepEqual(w.moves, [['silk', 'BLACK · Body 48', -1]]); assert.equal(w.cart()[0].size, '48');
  assert.equal(w.make({ ...item, name: 'Silk Shirt [Color: Royal Blue]' }).error, 'VARIANT_NOT_TRACKED', 'another colour never takes the black pieces');
});
