// "WhatsApp-এ কনফার্ম": the copied photo is of the ordered colour, and is read from our own domain.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const box = { console };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(root, 'admin-order-photo.js'), 'utf8'), box);
const P = box.MaOrderPhoto, plain = (v) => JSON.parse(JSON.stringify(v));
const idx = P.buildIndex({ a: [
  { id: 'set-1', name: 'Linen Set', image: '/images/multi.webp', colorVariants: [{ color: 'multi', colorLabel: 'Multi', image: '/images/multi.webp' }, { color: 'navy-white', colorLabel: 'Navy & White', image: '/images/navy.webp' }] },
  { id: 'plain', name: 'Plain', image: '/images/plain.webp' }] });

test('photos follow the ordered colour; a missing colour gives no photo; repeats are joined', () => {
  assert.deepEqual(plain(P.orderPhotos(idx, { items: ['1. Linen Set [Color: Navy & White]', 'Plain × 2', 'Plain'] })),
    { lines: 3, missing: 0, urls: ['/images/navy.webp', '/images/plain.webp'] });
  assert.deepEqual(plain(P.orderPhotos(idx, { items: ['Linen Set [Color: Red]', 'Unknown'] })), { lines: 2, missing: 2, urls: [] });
  assert.deepEqual(plain(P.orderPhotos(idx, { cartItems: [{ id: 'set-1', name: 'x', color: 'navy-white' }], items: ['y'] })).urls, ['/images/navy.webp']);
});
test('the chosen type after the name keeps the ordered colour; both spellings of য় match', () => {
  assert.equal(P.findPhoto(idx, '', 'Linen Set (Full Set A+B) [Color: Navy & White]', ''), '/images/navy.webp');
  assert.equal(P.findPhoto(idx, '', 'Linen Set (Full Set A+B) [Color: Red]', ''), '');
  const one = P.buildIndex({ a: [{ id: 'x', name: 'প্রিমি\u09dfাম', image: '/images/x.webp' }] });
  assert.equal(P.findPhoto(one, '', 'প্রিমি\u09af\u09bcাম', ''), '/images/x.webp');
});
test('the JPEG copy on our domain comes first; other sites are refused', () => {
  assert.deepEqual(plain(P.sources('/images/a b.webp')), ['/images/wa/images/a%20b.webp.jpg', '/images/a%20b.webp']);
  assert.deepEqual(plain(P.sources('https://images.muslimabaya.com/images/u/x.webp')), ['/images/wa/r2/images/u/x.webp.jpg', 'https://images.muslimabaya.com/images/u/x.webp']);
  assert.deepEqual(plain(P.sources('https://evil.example/x.webp')), []);
});
test('same photo as the order popup, for every product and colour in the live catalog', () => {
  const html = fs.readFileSync(path.join(root, 'admin-orders.html'), 'utf8');
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'category-products.js'), 'utf8'), { window: w, document: { addEventListener() {} }, console });
  const ctx = { window: w, Promise, String, Array, Object, Math, Date };
  vm.runInNewContext(html.slice(html.indexOf('var qpCatalog=null;'), html.indexOf('function qpFillPhotos(')) + ';this.load=qpLoadCatalog;this.find=qpFindPhoto;', ctx);
  const mine = P.buildIndex(w.CATEGORY_PRODUCTS);
  return ctx.load().then((theirs) => {
    let n = 0;
    Object.values(w.CATEGORY_PRODUCTS).flat().forEach((p) => [''].concat((p.colorVariants || []).map((v) => v.colorLabel), 'no such colour').forEach((c) => {
      const name = p.name + (c ? ' [Color: ' + c + ']' : '');
      assert.equal(P.findPhoto(mine, '', name, ''), ctx.find(theirs, '', name, '')); n++;
      assert.equal(P.findPhoto(mine, p.id, p.name, c), ctx.find(theirs, p.id, p.name, c));
    }));
    assert.ok(n > 50);
  });
});
