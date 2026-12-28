// product-merge.js: a change made elsewhere joins the owner's own unsaved change; the same field twice is reported.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
require(path.join(__dirname, '../../product-merge.js')); // sets globalThis.MaProductMerge
const { plan, apply } = globalThis.MaProductMerge;

const clone = (v) => JSON.parse(JSON.stringify(v));
const base = () => ({
  sections: [{ key: 'a', menu: 'A' }, { key: 'b', menu: 'B' }],
  products: { a: [{ id: 'p1', name: 'One', price: 100, image: '1.webp' }, { id: 'p2', name: 'Two', price: 200 }, { id: 'p3', name: 'Three', price: 300 }], b: [{ id: 'q1', name: 'Q', price: 5 }] },
  config: { defaults: { byCategory: { a: { price: 1 }, b: { price: 2 } } }, order: { whatsapp: 'x' } },
});
function join(theirs, mine) {
  const b = base(), t = base(), m = base(); theirs(t); mine(m);
  const before = clone([b, t, m]), r = plan(b, t, m);
  assert.deepEqual([b, t, m], before, 'plan changes nothing');
  const touched = apply(r, m.sections, m.products);
  return { m, r, touched, ids: (c) => m.products[c].map((p) => p.id), clashes: r.clashes.map((c) => c.what + '/' + c.field) };
}

test('different products, and different fields of one product, are joined', () => {
  const x = join((t) => { t.products.a[1].price = 222; t.products.a[0].image = 'new.webp'; delete t.products.a[2].price; }, (m) => { m.products.a[0].price = 111; });
  assert.deepEqual(x.clashes, []);
  assert.deepEqual(x.m.products.a, [{ id: 'p1', name: 'One', price: 111, image: 'new.webp' }, { id: 'p2', name: 'Two', price: 222 }, { id: 'p3', name: 'Three' }]);
  assert.deepEqual(x.touched.sort(), ['p1', 'p2', 'p3']);
});
test('the same field changed on both sides is reported and mine stays; the same value is not a clash', () => {
  const x = join((t) => { t.products.a[0].price = 150; t.products.a[1].price = 9; }, (m) => { m.products.a[0].price = 111; m.products.a[1].price = 9; });
  assert.deepEqual(x.clashes, ['One/price']); assert.equal(x.m.products.a[0].price, 111);
});
test('added, deleted, moved and sorted products elsewhere', () => {
  const x = join((t) => { t.products.a.unshift({ id: 'n', name: 'New', price: 1 }); t.products.a = t.products.a.filter((p) => p.id !== 'p3'); t.products.b.push(t.products.a.pop()); }, (m) => { m.products.a[0].price = 111; m.products.a.unshift({ id: 'mine', name: 'Mine' }); });
  assert.deepEqual(x.clashes, []); assert.deepEqual(x.ids('a').sort(), ['mine', 'n', 'p1']); assert.deepEqual(x.ids('b'), ['q1', 'p2']);
  assert.equal(x.m.products.b[1].category, 'b');
  assert.deepEqual(join((t) => t.products.a.reverse(), (m) => { m.products.a[0].price = 1; }).ids('a'), ['p3', 'p2', 'p1']);
});
test('deleting against changing is reported, both ways round, and mine stays', () => {
  const gone = join((t) => { t.products.a.shift(); }, (m) => { m.products.a[0].price = 111; });
  assert.deepEqual(gone.clashes, ['One/deleted elsewhere, changed here']); assert.ok(gone.ids('a').includes('p1'));
  const mine = join((t) => { t.products.a[0].price = 111; }, (m) => { m.products.a.shift(); });
  assert.equal(mine.clashes.length, 1); assert.ok(!mine.ids('a').includes('p1'));
  assert.equal(join((t) => { t.products.a.push({ id: 'n', name: 'X' }); }, (m) => { m.products.a.push({ id: 'n', name: 'Y' }); }).clashes.length, 1);
});
test('categories and settings: a new category keeps its products; settings join by name', () => {
  const x = join((t) => { t.sections.push({ key: 'c', menu: 'C' }); t.products.c = [{ id: 'c1', name: 'C1' }]; t.config.defaults.byCategory.b.price = 20; t.config.order.whatsapp = 'y'; },
    (m) => { m.sections[0].menu = 'AA'; m.config.defaults.byCategory.a.price = 10; m.config.order.whatsapp = 'z'; });
  assert.deepEqual(x.m.sections.map((s) => s.menu), ['AA', 'B', 'C']); assert.deepEqual(x.ids('c'), ['c1']);
  assert.deepEqual(x.r.config, { defaults: { byCategory: { a: { price: 10 }, b: { price: 20 } } }, order: { whatsapp: 'z' } });
  assert.deepEqual(x.clashes, ['Store settings/order › whatsapp']);
});
test('two products with one ID: refused, not guessed', () => {
  const b = base(), t = base(); t.products.b.push({ id: 'p1', name: 'copy' });
  assert.throws(() => plan(b, t, base()), /same ID/);
});
