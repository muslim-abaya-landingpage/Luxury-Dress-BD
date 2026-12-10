// Automatic stock-based product visibility: with the "Hide out-of-stock products" store setting on, a sold-out
// product is left out of shop lists, search, related products and sliders (maCatalog.listable), comes back by
// itself when restocked, never overrides the owner's own Catalog visibility, and cannot be ordered from a
// direct link (catalog-validation soldOut + Apps Script assertLiveStockAvailable_).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function load(products, hide) {
  const ctx = { window: {}, console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('product-config.js'), ctx);
  if (hide) ctx.window.SITE_LINKS.hideOutOfStock = true; else delete ctx.window.SITE_LINKS.hideOutOfStock;
  vm.runInContext(read('product-utils.js'), ctx);
  ctx.window.CATEGORY_PRODUCTS = JSON.parse(JSON.stringify(products));
  ctx.window.PRODUCT_LINKS_DATA = {};
  vm.runInContext(read('product-catalog-sync.js'), ctx);
  vm.runInContext(read('catalog-validation-core.js'), ctx);
  return ctx.window;
}

const P = (id, extra) => Object.assign({ id, name: 'Product ' + id, image: '/images/' + id + '.webp', price: 1000, sizes: ['M'] }, extra || {});
const products = {
  abaya: [
    P('IN'),
    P('OFF', { inStock: false }),
    P('ZERO', { stock: 0 }),
    P('BACK', { stock: 0, backorders: 'yes' }),
    P('VAR-ALL-OUT', { variations: [{ size: 'M', stockStatus: 'outofstock' }, { size: 'L', enabled: false }] }),
    P('VAR-ONE-LEFT', { variations: [{ size: 'M', stockStatus: 'outofstock' }, { size: 'L' }] }),
    P('HIDDEN-OUT', { inStock: false, catalogVisibility: 'hidden' }),
    P('HIDDEN-IN', { catalogVisibility: 'hidden' }),
    P('SEARCH-ONLY', { catalogVisibility: 'search' })
  ]
};
const byId = (w, id) => w.CATEGORY_PRODUCTS.abaya.find((p) => p.id === id);

test('switch off: sold-out products stay listed (old behaviour)', () => {
  const w = load(products, false);
  for (const id of ['OFF', 'ZERO', 'VAR-ALL-OUT']) assert.equal(w.maCatalog.listable(byId(w, id), 'shop'), true, id);
});

test('switch on: sold-out products leave shop lists and search; in-stock ones stay', () => {
  const w = load(products, true);
  const shop = (id) => w.maCatalog.listable(byId(w, id), 'shop');
  const search = (id) => w.maCatalog.listable(byId(w, id), 'search');
  assert.equal(shop('IN'), true);
  assert.equal(search('IN'), true);
  for (const id of ['OFF', 'ZERO', 'VAR-ALL-OUT']) {
    assert.equal(shop(id), false, id + ' shop');
    assert.equal(search(id), false, id + ' search');
  }
  assert.equal(shop('BACK'), true, 'backorder can still be ordered, so it stays');
  assert.equal(shop('VAR-ONE-LEFT'), true, 'one variation still available');
});

test('restock brings the product back by itself, and stock-out hides it again', () => {
  const w = load(products, true);
  const p = byId(w, 'OFF');
  assert.equal(w.maCatalog.listable(p, 'shop'), false);
  p.inStock = true; p.stock = 5; // live stock update (stock-sync.js) or Product Manager restock
  assert.equal(w.maCatalog.listable(p, 'shop'), true);
  p.inStock = false;
  assert.equal(w.maCatalog.listable(p, 'shop'), false);
});

test('variable product: all variations sold out or off = out of stock; a chosen option is checked on its own', () => {
  const w = load(products, true);
  assert.equal(w.maCatalog.isInStock(byId(w, 'VAR-ALL-OUT')), false);
  assert.equal(w.maCatalog.isInStock(byId(w, 'VAR-ONE-LEFT')), true);
  assert.equal(w.maCatalog.getStockStatus(byId(w, 'VAR-ALL-OUT')).badge, 'Sold Out');
});

test('manual Catalog visibility is respected and never changed by the automatic rule', () => {
  const w = load(products, true);
  const hiddenIn = byId(w, 'HIDDEN-IN');
  assert.equal(w.maCatalog.listable(hiddenIn, 'shop'), false, 'Hidden stays hidden even when in stock');
  const hiddenOut = byId(w, 'HIDDEN-OUT');
  hiddenOut.inStock = true; // restocked
  assert.equal(w.maCatalog.listable(hiddenOut, 'shop'), false, 'restock does not un-hide a manually hidden product');
  assert.equal(hiddenOut.catalogVisibility, 'hidden');
  assert.equal(w.maCatalog.listable(byId(w, 'SEARCH-ONLY'), 'shop'), false);
  assert.equal(w.maCatalog.listable(byId(w, 'SEARCH-ONLY'), 'search'), true);
});

test('product data is not touched: the product stays published with its SKU, photos, variations and SEO', () => {
  const w = load(products, true);
  const p = byId(w, 'VAR-ALL-OUT');
  assert.equal(w.maCatalog.isPublishedProduct(p), true);
  assert.equal(p.variations.length, 2);
  assert.equal(p.image.indexOf('VAR-ALL-OUT') !== -1, true);
});

test('order check data marks catalog sold-out products (direct link / old cart cannot buy them)', () => {
  const w = load(products, false); // the order check does not depend on the hide switch
  const rows = w.__maBuildValidationProducts(w);
  const sold = JSON.parse(JSON.stringify(rows.filter((r) => r.soldOut).map((r) => r.id).sort()));
  assert.deepEqual(sold, ['HIDDEN-OUT', 'OFF', 'VAR-ALL-OUT', 'ZERO']);
});

test('Apps Script order intake refuses catalog sold-out products unless the live "In stock" switch is on', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(read('apps-script/LiveStock.gs'), ctx);
  let live = {};
  ctx.liveStockOverrides_ = () => live;
  ctx.opsCatalog_ = () => ({ products: [{ id: 'OFF', name: 'Off product', soldOut: true }, { id: 'IN', name: 'In product' }] });
  const order = (id) => () => ctx.assertLiveStockAvailable_([{ id, qty: 1 }]);
  assert.doesNotThrow(order('IN'));
  assert.throws(order('OFF'), /OUT_OF_STOCK:Off product/);
  live = { OFF: true };
  assert.doesNotThrow(order('OFF'), 'admin switched it back to In stock');
  live = { IN: false };
  assert.throws(order('IN'), /OUT_OF_STOCK/, 'live Out of stock switch');
  ctx.opsCatalog_ = () => { throw new Error('CATALOG_UNAVAILABLE'); };
  live = {};
  assert.doesNotThrow(order('OFF'), 'catalog unreadable: the price check handles it');
});

test('category grid asks with ignoreStock: keeps sold-out cards for CSS hiding, still obeys Catalog visibility', () => {
  const w = load(products, true);
  assert.equal(w.maCatalog.listable(byId(w, 'OFF'), 'shop', { ignoreStock: true }), true);
  assert.equal(w.maCatalog.listable(byId(w, 'HIDDEN-IN'), 'shop', { ignoreStock: true }), false);
});
