// A new upload in its extra categories: first, but never ahead of featured products or a lower Menu order.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const w = { location: { origin: 'https://muslimabaya.com', protocol: 'https:', pathname: '/', search: '' }, addEventListener() {}, console };
w.window = w; w.document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], readyState: 'complete' };
vm.createContext(w);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../product-utils.js'), 'utf8'), w);
const P = (id, extra) => Object.assign({ id, name: 'Dress ' + id, price: 900, image: '/images/' + id + '.webp', sizes: ['48'] }, extra);
const order = (hijab) => w.maCatalog.normalizeAll({ abaya: [P('NEW', { addedAt: 2e12, extraCategories: ['hijab'] })], hijab }, {}).hijab.map((p) => p.id);

test('a new upload leads its extra category', () => {
  assert.deepEqual([...order([P('A'), P('B')])], ['NEW', 'A', 'B']);
  assert.deepEqual([...order([P('NEWER', { addedAt: 3e12 }), P('B')])], ['NEWER', 'NEW', 'B']);
});
test('featured products and a lower Menu order stay ahead of it', () => {
  assert.deepEqual([...order([P('F', { featured: true }), P('LOW', { menuOrder: -5 }), P('B')])], ['F', 'LOW', 'NEW', 'B']);
});
test('upload time: exact time, else the date in Bangladesh, else 0', () => {
  assert.equal(w.maCatalog.addedTime({ addedAt: 5, dateAdded: '2026-01-01' }), 5);
  assert.equal(w.maCatalog.addedTime({ dateAdded: '2026-01-01' }), Date.parse('2025-12-31T18:00:00Z'));
  assert.equal(w.maCatalog.addedTime({}), 0);
});
