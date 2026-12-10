const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const adminOrders = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
function grab(src, name) {
  const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm'));
  assert.ok(m, 'missing ' + name);
  return m[0];
}
const sandbox = { Math, Number, String, parseInt, parseFloat, isFinite };
vm.runInNewContext([grab(code, 'orderAdvancePlan_'), grab(adminOrders, 'courierCodAmount_'),
  'this.plan = orderAdvancePlan_; this.cod = courierCodAmount_;'].join('\n'), sandbox);
const plain = (v) => JSON.parse(JSON.stringify(v));

test('advance plans: amounts from the verified total and delivery charge', () => {
  assert.deepEqual(plain(sandbox.plan('cod', '', 'Cash On Delivery', '30', 1250, 60)), { plan: 'cod', percent: 0, advance: 0, due: 1250, label: 'ক্যাশ অন ডেলিভারি' });
  assert.equal(sandbox.plan('delivery', '', 'bKash', '30', 1250, 60).advance, 60);
  const p = sandbox.plan('percent', '', 'bKash', '30', 1250, 60);
  assert.equal(p.advance, 375);
  assert.equal(p.due, 875);
  assert.equal(sandbox.plan('percent', '', 'bKash', '33', 1001, 60).advance, 331); // rounded up
  assert.equal(sandbox.plan('full', '', 'Nagad', '30', 1250, 60).due, 0);
});

test('advance plans: unknown keys and bad percents fall back safely', () => {
  assert.equal(sandbox.plan('', 'percent', 'bKash', '95', 1000, 60).advance, 300); // percent clamped to default 30
  assert.equal(sandbox.plan('', 'Full payment advance', 'bKash', '', 1000, 60).plan, 'full');
  assert.equal(sandbox.plan('', '', 'Cash On Delivery', '', 1000, 60).plan, 'cod');
  assert.equal(sandbox.plan('delivery', '', 'bKash', '30', 40, 60).advance, 40); // never above the total
});

test('courier collects only what is still due', () => {
  assert.equal(sandbox.cod('Cash On Delivery', 1250, 0), 1250);
  assert.equal(sandbox.cod('Cash On Delivery', 1250, 60), 1190);
  assert.equal(sandbox.cod('bKash', 1250, 375), 875);
  assert.equal(sandbox.cod('bKash', 1250, 1250), 0);
  assert.equal(sandbox.cod('bKash', 1250, 0), 0); // older full-payment orders: unchanged
});
