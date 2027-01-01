// 1 Jan 2027: the admin did not show whether the customer ordered the full set or only the abaya.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.resolve(__dirname, '../..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const pick = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && !--d) break; } return src.slice(i, j + 1); };
const box = { module: { exports: {} } }; vm.runInNewContext(read('admin-order-tools.js'), box); const tools = box.module.exports;
const cart = [
  { id: 'A', name: 'Dubai Abaya', qty: 1, price: 1050, size: 'Body 46 · Length 52', color: 'black', productType: 'Only Abaya' },
  { id: 'B', name: 'CY Set', qty: 2, price: 1150, size: 'Body 52 · Length 46', color: 'grey', productType: 'Full Set Abaya' }];
const gs = () => { const c = { String, Number, Math, JSON, Array }; vm.createContext(c);
  vm.runInContext([pick(read('apps-script/AdminOrders.gs'), 'admCartItems_'), pick(read('apps-script/AdminOrders.gs'), 'admItemLines_'), pick(read('apps-script/Code.gs'), 'formatOnlineOrderSizes_'), pick(read('apps-script/Code.gs'), 'orderAlertProductText_')].join('\n'), c); return c; };

test('each ordered line says type, its own size, quantity and price', () => {
  const c = gs(), saved = c.admCartItems_(JSON.stringify(cart));
  assert.equal(saved[0].productType, 'Only Abaya'); assert.equal(saved[1].price, 1150);
  const lines = c.admItemLines_(['Dubai Abaya [Color: Black]', 'CY Set [Color: Grey]'], saved);
  assert.equal(lines[0], 'Dubai Abaya [Color: Black] (Only Abaya · Body 46 · Length 52) × 1 = ৳1,050');
  assert.equal(lines[1], 'CY Set [Color: Grey] (Full Set Abaya · Body 52 · Length 46) × 2 = ৳2,300');
  const manual = ['X (44) × 1 = ৳900'];
  assert.equal(c.admItemLines_(manual, [saved[0]])[0], manual[0]);
  assert.equal(c.admItemLines_(['one line'], saved)[0], 'one line');
  assert.equal(tools.parseItems(lines[1])[0].qty, 2);
});

test('new order alert names the type', () => {
  const c = gs();
  assert.match(c.orderAlertProductText_({ design: '1. Dubai Abaya\n2. CY Set', cartItems: cart }), /^1\. Dubai Abaya \(Only Abaya · .*\n2\. CY Set \(Full Set Abaya · /);
  assert.match(c.orderAlertProductText_({ design: '1. Dubai Abaya\n2. CY Set', cartItems: [cart[0]] }), /সাইজ:/);
  for (const f of ['apps-script/OrderSync.gs', 'cloudflare-worker/worker.js']) assert.match(read(f), /ধরন: /);
});

test('badge: full set, only abaya, other parts, no type; escaped', () => {
  assert.equal(tools.typeLabel('Full Set Borka+Hijab+Niqab').full, true);
  assert.match(tools.typeLabel('Abaya Only').text, /শুধু আবায়া/); assert.match(tools.typeLabel('Only Abaya').text, /শুধু আবায়া/);
  assert.equal(tools.typeLabel('Hijab+Niqab').text, 'Hijab+Niqab'); assert.equal(tools.typeLabel(''), null); assert.equal(tools.typeBadge(undefined), '');
  assert.doesNotMatch(tools.typeBadge('<img src=x>'), /<img/);
  const list = read('admin-orders.html'), page = read('admin-order.html');
  assert.match(list, /typeBadge\(v\.type\)/); assert.match(list, /listTypes\(o\)/); assert.match(page, /badge\(c\.productType\)/);
});

test('customer confirmation message does not repeat the sizes', () => {
  const m = tools.confirmMessage({ orderId: 'MA-1', total: 100, items: ['A (Only Abaya · Body 46 · Length 52) × 1', 'B (Body 52 · Length 46) × 1'], size: '1. Body 46 · Length 52\n2. Body 52 · Length 46' });
  assert.doesNotMatch(m, /সাইজ:/); assert.match(m, /Only Abaya/);
});
