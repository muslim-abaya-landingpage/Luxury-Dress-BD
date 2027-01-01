// 1 Jan 2027: an order for two abayas was refused (INVALID_SIZE) because the checkout page replaced the body size
// with the site default "46 [Free size]" when the length was changed, and one of the products has body 52 only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.resolve(__dirname, '../..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const P52 = { id: 'P52', name: 'Body 52 abaya', category: 'abaya', kind: 'abaya', price: 850, bodySizes: ['52'], bodyLabel: '46 [Free size]', lengths: ['50', '52'], custom: [] };

test('server keeps an order with the site-filled body size, with a note; a wrong chosen size is still refused', () => {
  const c = { console }; vm.createContext(c); vm.runInContext(read('apps-script/Operations.gs'), c);
  c.opsCatalog_ = () => ({ products: [JSON.parse(JSON.stringify(P52))] });
  const price = (size) => c.opsVerifiedPricing_([{ id: 'P52', qty: 1, size }], 0, '');
  const r = price('Body 46 [Free size] · Length 52');
  assert.equal(r.subtotal, 850);
  assert.equal(r.sizeNotes.length, 1);
  assert.match(r.sizeNotes[0], /অর্ডারে 46, পণ্যের তালিকায় 52/);
  assert.equal(price('Body 52 · Length 52').sizeNotes.length, 0);
  assert.throws(() => price('Body 46 · Length 52'), /INVALID_SIZE/);
  assert.throws(() => price('Body 46 [Free size] · Length 99'), /INVALID_SIZE/);
  assert.match(read('apps-script/Code.gs'), /pricing\.sizeNotes/);
});

test('store: changing the length keeps the chosen body size, and a product never gets a body size it lacks', () => {
  const w = { console, setTimeout, clearTimeout }; w.window = w; w.self = w; w.globalThis = w; vm.createContext(w);
  for (const f of ['product-config.js', 'product-utils.js']) vm.runInContext(read(f), w, { filename: f });
  w.CATEGORY_PRODUCTS = { abaya: [P52] };
  assert.equal(w.abayaCartSizeWithLength({ id: 'P52', size: 'Body 52 · Length 50' }, '52'), 'Body 52 · Length 52');
  assert.equal(w.abayaCartSizeWithLength({ id: 'X', size: 'Body 44 · Length 50 · Hip: 40' }, '54'), 'Body 44 · Length 54 · Hip: 40');
  assert.equal(w.abayaCartSizeWithLength({ id: 'P52' }, '52'), 'Body 52 · Length 52');
  assert.equal(w.getAbayaSizeConfig({ bodySizes: ['52'], bodySizeLabel: '46 [Free size]' }).bodySizeLabel, '52');
  assert.equal(w.getAbayaSizeConfig({ bodySizes: ['44', '46'], bodySizeLabel: '46 [Free size]' }).bodySizeLabel, '46 [Free size]');
  assert.equal(w.getAbayaSizeConfig().bodySizeLabel, '46 [Free size]');
  w.CATEGORY_PRODUCTS.abaya.push({ id: 'L46', bodySizes: ['52'], lengthSizes: ['46'] });
  assert.deepEqual(Array.from(w.getCartAbayaSizeConfig({ id: 'L46' }).lengthSizes), ['46']);
  assert.ok(w.getCartAbayaSizeConfig({ id: 'gone' }).lengthSizes.length > 1);
});

test('checkout page uses the helper instead of the default body size', () => {
  const html = read('checkout.html');
  assert.doesNotMatch(html, /formatAbayaCartSize\((nextLength|len)\)/);
  assert.match(html, /abayaCartSizeWithLength\(cart\[idx\], nextLength\)/);
});
