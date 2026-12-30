// Orders list → quick preview: the product photo is the colour the customer ordered, never another colour.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.resolve(__dirname, '../../admin-orders.html'), 'utf8');
const src = html.slice(html.indexOf('var qpCatalog=null;'), html.indexOf('function qpFillPhotos('));

function finder(catalog) {
  const ctx = { window: { CATEGORY_PRODUCTS: catalog }, Promise, String, Array, Object, Math, Date };
  vm.runInNewContext(src + ';this.load=qpLoadCatalog;this.find=qpFindPhoto;', ctx);
  return ctx.load().then((idx) => (id, name, colour) => ctx.find(idx, id, name, colour));
}
const set = { id: 'set-1', name: 'Linen Set', image: 'multi.webp', colorVariants: [
  { color: 'multicolor', colorLabel: 'Multicolor', image: 'multi.webp' },
  { color: 'navy-blue-white', colorLabel: 'Navy Blue & White', image: 'navy.webp' }] };

test('the ordered colour decides the photo, by ID, by slug and by the name in the sheet', async () => {
  const find = await finder({ a: [set, { id: 'plain', name: 'Plain', image: 'plain.webp' }] });
  assert.equal(find('set-1', 'Linen Set', 'navy-blue-white'), 'navy.webp');
  assert.equal(find('', '1. Linen Set [Color: Navy Blue & White]', ''), 'navy.webp');
  assert.equal(find('set-1', 'Linen Set', 'Navy Blue & White'), 'navy.webp');
  // Orders made in the admin panel write the size after the colour, the type before or after it.
  assert.equal(find('', '1. Linen Set [Color: Navy Blue & White] (44) × 1 = ৳900', ''), 'navy.webp');
  assert.equal(find('', '1. Linen Set [Color: Navy Blue & White] (Full Set · 42 (Free size)) × 2 = ৳1,800', ''), 'navy.webp');
  assert.equal(find('', 'Linen Set (Full Set) [Color: Navy Blue & White]', ''), 'navy.webp', 'the ordered colour, not the main photo');
  assert.equal(find('', '1. Plain (42 (Free size)) × 1 = ৳900', ''), 'plain.webp');
  assert.equal(find('set-1', 'Linen Set', 'red'), '', 'unknown colour: no photo rather than a wrong one');
  assert.equal(find('set-1', 'Linen Set', ''), 'multi.webp');
  assert.equal(find('plain', 'Plain', 'black'), 'plain.webp');
});

test('every colour with a photo in the live catalog is found by its label and its slug', async () => {
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../category-products.js'), 'utf8'), { window: w, document: { addEventListener() {} }, console });
  const find = await finder(w.CATEGORY_PRODUCTS);
  let checked = 0; const wrong = [];
  const seen = new Set();
  Object.values(w.CATEGORY_PRODUCTS).flat().forEach((p) => {
    if (!p || !p.id || seen.has(p.id)) return; seen.add(p.id);
    const first = {};
    (p.colorVariants || []).forEach((v) => {
      if (!v.image || !v.colorLabel || first[v.colorLabel]) return; first[v.colorLabel] = 1; checked++;
      if (find(p.id, p.name, v.colorLabel) !== v.image) wrong.push(p.id + ' / ' + v.colorLabel);
    });
  });
  assert.ok(checked > 20);
  assert.deepEqual(wrong, []);
  // The same by the name written in the order sheet, for every product whose name is used once.
  const all = [...new Map(Object.values(w.CATEGORY_PRODUCTS).flat().filter((p) => p && p.id).map((p) => [p.id, p])).values()];
  let named = 0; const wrongByName = [];
  all.filter((p) => all.filter((q) => q.name === p.name).length === 1).forEach((p) => {
    const first = {};
    (p.colorVariants || []).forEach((v) => {
      if (!v.image || !v.colorLabel || first[v.colorLabel]) return; first[v.colorLabel] = 1; named++;
      if (find('', '1. ' + p.name + ' [Color: ' + v.colorLabel + ']', '') !== v.image) wrongByName.push(p.id + ' / ' + v.colorLabel);
    });
  });
  assert.ok(named > 20);
  assert.deepEqual(wrongByName, []);
});
