// The order check sent to the customer on WhatsApp: clear, one block per product, the same for every category.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const box = { module: { exports: {} } }; vm.runInNewContext(read('admin-order-tools.js'), box); const tools = box.module.exports;
const two = { name: 'Test Customer', phone: '01700000000', orderId: 'MA-20270101-0001', total: 2050, charge: 150, due: 2050, district: 'ঢাকার বাইরে', address: 'House 1, Test Road, Test Town.',
  size: '1. Body 46 · Length 52\n2. Body 52 · Length 46',
  items: ['Dubai Abaya [Color: Classic Black] (Only Abaya · Body 46 · Length 52) × 1 = ৳1,050', 'CY Set [Color: Grey] (Full Set Abaya · Body 52 · Length 46) × 1 = ৳850'],
  cartItems: [{ id: 'A', name: 'Dubai Abaya', qty: 1, price: 1050, size: 'Body 46 · Length 52', color: 'black', productType: 'Only Abaya' }, { id: 'B', name: 'CY Set', qty: 1, price: 850, size: 'Body 52 · Length 46', color: 'grey', productType: 'Full Set Abaya' }] };

test('two products: each with its own type, colour, size and price; no delivery zone in the address', () => {
  const m = tools.confirmMessage(two);
  if (process.env.SHOW) console.log(m);
  assert.match(m, /\*1\) Dubai Abaya\*\n▪ ধরন: \*শুধু আবায়া\* \(ফুল সেট নয়\)\n▪ রং: Classic Black\n▪ মাপ: বডি 46 · লম্বা 52\n▪ পরিমাণ: 1টি\n▪ দাম: ৳1,050/);
  assert.match(m, /\*2\) CY Set\*\n▪ ধরন: \*ফুল সেট\* \(Full Set Abaya\)/);
  assert.match(m, /পণ্যের দাম: ৳1,900\nডেলিভারি চার্জ: ৳150\n\*মোট: ৳2,050\*\n\*পার্সেল পেয়ে দেবেন: ৳2,050\*/);
  assert.match(m, /\*ঠিকানা:\* House 1, Test Road, Test Town\n/); assert.doesNotMatch(m, /ঢাকার বাইরে/);
  assert.ok(m.length < 1024, 'fits a message with buttons: ' + m.length);
});

test('other categories, old and hand-written orders', () => {
  const kurti = tools.confirmMessage({ orderId: 'MA-2', total: 330, charge: 80, items: ['Purple Kurti [Color: Purple] (38) × 1 = ৳250'], cartItems: [{ id: 'K', name: 'Purple Kurti', qty: 1, price: 250, size: '38' }], address: 'Gazipur', district: 'গাজীপুর' });
  assert.match(kurti, /\*Purple Kurti\*\n▪ রং: Purple\n▪ মাপ: 38\n▪ পরিমাণ: 1টি\n━/); assert.doesNotMatch(kurti, /ধরন:/); assert.match(kurti, /Gazipur, গাজীপুর/);
  const old = tools.confirmMessage({ orderId: 'MA-3', total: 700, charge: 150, items: ['Royal Blue Golden (1টি)'] });
  assert.match(old, /\*Royal Blue Golden\*\n▪ পরিমাণ: 1টি/);
  const two = tools.confirmMessage({ orderId: 'MA-4', total: 1000, advance: 200, discount: 50, charge: 0, items: ['A × 2 = ৳900', 'B × 1 = ৳100'] });
  assert.match(two, /ছাড়: −৳50/); assert.match(two, /অগ্রিম পেয়েছি: ৳200\n\*পার্সেল পেয়ে দেবেন: ৳800\*/); assert.match(two, /চার্জ: ফ্রি/);
  assert.doesNotMatch(two, /▪ দাম/, 'prices that do not add up are left out');
  const two2 = tools.confirmMessage({ orderId: 'MA-5', total: 840, charge: 80, items: ['Set (Body 48 · Length 44 · Palazzo 40) × 1 = ৳760'], cartItems: [{ id: 'T', name: 'Set', qty: 1, price: 760, size: 'Body 48 · Length 44 · Palazzo 40' }] });
  assert.match(two2, /বডি 48 · লম্বা 44 · পালাজো 40/);
  assert.match(tools.confirmMessage({ name: '*x*' }), /আসসালামু আলাইকুম \*x\*,/);
});

test('the server copy is current and gives the same text', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-order-message.mjs'), '--check']);
  const c = {}; vm.createContext(c); vm.runInContext(read('apps-script/OrderMessage.gs'), c);
  assert.equal(c.orderMessageText(two), tools.confirmMessage(two));
  assert.match(read('apps-script/WhatsAppConfirm.gs'), /open \? orderMessageText\(o,/);
});

test('our own message in a chat is not read as a new order', () => {
  const c = { console }; vm.createContext(c); vm.runInContext(read('apps-script/ChatOrderCore.gs'), c);
  const api = c.MaOrderPaste || (c.module && c.module.exports); assert.ok(api);
  const r = api.parse(tools.confirmMessage(two), {});
  assert.ok(r.siteOrder, 'the order number marks it as an existing order');
});
