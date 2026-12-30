'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const box = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../admin-dashboard-overview.js'), 'utf8'), box);
const O = box.module.exports;
const src = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');

function balanceSource() {
  const at = src.indexOf('function adminCourierBalance_');
  assert.ok(at > 0);
  let depth = 0, end = at;
  for (let i = src.indexOf('{', at); i < src.length; i += 1) { if (src[i] === '{') depth += 1; if (src[i] === '}' && --depth === 0) { end = i + 1; break; } }
  return src.slice(at, end);
}

test('dashboard axis always has round steps that hold the highest day', () => {
  for (const max of [0, 1, 3, 12, 49, 260]) {
    const a = O.axis(max);
    assert.ok(a[a.length - 1] >= Math.max(1, max) && a.length <= 6, `${max} -> ${a}`);
  }
});

test('trend text: change, no change, nothing before, all time', () => {
  assert.deepEqual({ ...O.compare(4, 8, 'today') }, { dir: 'down', text: '−50% vs yesterday' });
  assert.equal(O.compare(4, 4, 'today').text, 'Same vs yesterday');
  assert.equal(O.compare(5, 0, 'today').text, 'Was 0 · vs yesterday');
  assert.equal(O.compare(5, 0, 'all').text, 'All time');
});

test('courier balance is read only and never writes to the order sheet', () => {
  const code = balanceSource();
  assert.match(code, /get_balance/);
  assert.doesNotMatch(code, /setValue|appendRow|create_order|method:\s*['"]post/i);
  new vm.Script(code);
});

test('top products: short names of old orders find their product, a doubtful one finds none', () => {
  const find = O.productFinder({
    a: [{ id: 'DR-02', name: "Baby Pink Floral Print Women's Two-Piece Set" }, { id: 'DR-4', name: "Black White Polka Dot Women's Two-Piece Set" },
      { id: 'DR-5', name: "Royal Blue Golden Floral Print Women's Two-Piece Set" }, { id: 'new-id', name: 'China Popcorn', formerIds: ['TP-6'] }],
    b: [{ id: 'X1', name: 'Premium Linen Floral Set' }, { id: 'X2', name: 'Premium Linen Kaftan' }] });
  const id = (name, productId) => (find({ name, productId: productId || name }) || {}).id;
  assert.equal(id('Baby Pink · Body 42 · Length 50 × 1 pcs = ৳550'), 'DR-02');
  assert.equal(id('Black White Polka'), 'DR-4');
  assert.equal(id('Royal Blue Golden Floral'), 'DR-5');
  assert.equal(id('Old name', 'TP-6'), 'new-id');
  assert.equal(id('anything', 'X2'), 'X2');
  for (const none of ['Black Polka Dot', 'Royal Blue Plain', 'কুর্তি ড্রেস', 'Premium Linen', 'Black', '']) assert.equal(id(none), undefined, none);
});
