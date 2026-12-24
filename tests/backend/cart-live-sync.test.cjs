// cart-drawer.js keeps cart lines in step with the live catalog (price by the server's rules, name, photo).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../cart-drawer.js'), 'utf8');
const block = src.slice(src.indexOf('// ── Keep the cart in step with the live catalog'));

function setup(cart, catalog) {
  let stored = JSON.parse(JSON.stringify(cart));
  const events = [];
  const win = {
    loadStoreCart: () => JSON.parse(JSON.stringify(stored)),
    persistStoreCart: (lines) => { stored = JSON.parse(JSON.stringify(lines)); return stored; },
    afterCartMutation: (lines) => events.push(lines),
    updateCartDrawerUI: () => {},
    maServerUnitPrice: (line, p) => p.price,
    CATEGORY_PRODUCTS: { 'premium-two-piece': [{ id: 'TP-6', image: '/new.webp' }] },
    dispatchEvent: () => {}, addEventListener: () => {},
  };
  const doc = { readyState: 'loading', visibilityState: 'visible', addEventListener: () => {}, head: { appendChild: () => {} } };
  const ctx = { window: win, document: doc, CustomEvent: function () {}, setTimeout, Date, Promise, Object, JSON, String, isFinite, Math, parseInt,
    fetch: async () => ({ ok: true, json: async () => catalog }) };
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  return { win, events, get stored() { return stored; } };
}

test('an old price, name and photo in the cart are replaced by the live ones', async () => {
  const s = setup([{ id: 'TP-6', name: 'Old name', price: 1485, quantity: 2, image: '/old.jpg', size: 'Body 46' }],
    { products: [{ id: 'TP-6', name: ' China Popcorn Two-Piece Set for Women', price: 1200 }] });
  assert.equal(await s.win.maSyncCartWithCatalog(true), true);
  assert.equal(s.stored[0].price, 1200);
  assert.equal(s.stored[0].name, 'China Popcorn Two-Piece Set for Women');
  assert.equal(s.stored[0].image, '/new.webp');
  assert.equal(s.stored[0].quantity, 2);
  assert.equal(s.events.length, 1, 'the bag and badge are redrawn once');
});

test('nothing is saved when the cart already matches, and unknown products are left alone', async () => {
  const s = setup([{ id: 'XX-1', name: 'Gone', price: 500, quantity: 1, image: '/x.jpg' }],
    { products: [{ id: 'TP-6', name: 'China Popcorn', price: 1200 }] });
  assert.equal(await s.win.maSyncCartWithCatalog(true), false);
  assert.equal(s.stored[0].price, 500);
  assert.equal(s.events.length, 0);
});

test('a catalog that cannot be read changes nothing', async () => {
  const s = setup([{ id: 'TP-6', name: 'Old', price: 1485, quantity: 1 }], null);
  assert.equal(await s.win.maSyncCartWithCatalog(true), false);
  assert.equal(s.stored[0].price, 1485);
});

test('a line under an old link of a renamed product moves to the current ID', async () => {
  const s = setup([{ id: 'TP-6', name: 'Old', price: 1485, quantity: 1, image: '/old.jpg' }],
    { products: [{ id: 'china-popcorn', formerIds: ['TP-6'], name: 'China Popcorn', price: 1200 }] });
  assert.equal(await s.win.maSyncCartWithCatalog(true), true);
  assert.equal(s.stored[0].id, 'china-popcorn');
  assert.equal(s.stored[0].price, 1200);
});

test('a colour line keeps its colour photo; a plain line takes the product photo', async () => {
  const s = setup([{ id: 'TP-6', name: 'China Popcorn', price: 1200, quantity: 1, image: '/main.webp', color: 'olive' }],
    { products: [{ id: 'TP-6', name: 'China Popcorn', price: 1200 }] });
  s.win.CATEGORY_PRODUCTS = { x: [{ id: 'TP-6', image: '/main.webp', colorVariants: [{ color: 'black', image: '/black.webp' }, { color: 'olive', image: '/olive.webp' }] }] };
  await s.win.maSyncCartWithCatalog(true);
  assert.equal(s.stored[0].image, '/olive.webp');
});

test('a several-colour product without a photo per colour keeps the photo the customer chose', async () => {
  const s = setup([{ id: 'TP-6', name: 'China Popcorn', price: 1200, quantity: 1, color: 'peach', image: '/peach.webp' }],
    { products: [{ id: 'TP-6', name: 'China Popcorn', price: 1200 }] });
  s.win.CATEGORY_PRODUCTS['premium-two-piece'][0].colorLabel = 'Blue, Peach';
  await s.win.maSyncCartWithCatalog(true);
  assert.equal(s.stored[0].image, '/peach.webp');
});
