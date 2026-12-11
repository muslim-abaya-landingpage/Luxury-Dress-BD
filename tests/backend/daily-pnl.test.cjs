// Day-by-day profit and loss: Delivered sales minus buying price and that day's expenses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/ProductProfit.gs'), 'utf8');
const ctx = { dayKeyFromCell_: (v) => String(v).slice(0, 10), bdIsValidDateKey_: (k) => /^\d{4}-\d{2}-\d{2}$/.test(k) };
vm.runInNewContext(src + '\nthis.f = dailyPnlFromRows_;', ctx);

const row = (date, status, total, items) => { const r = new Array(40).fill(''); r[0] = date; r[1] = 'N'; r[2] = '017'; r[7] = total; r[9] = status; r[32] = JSON.stringify(items); return r; };

test('sales, buying price, expenses and net per day; non-delivered orders ignored', () => {
  const rows = [[],
    row('2026-12-10', 'Delivered', 2500, [{ id: 'A', qty: 1, price: 2380 }]),
    row('2026-12-10', 'Delivered', 1300, [{ id: 'B', qty: 1, price: 1180 }]),
    row('2026-12-10', 'Pending', 9999, [{ id: 'A', qty: 1 }]),
    row('2026-12-11', 'Delivered', 2500, [{ id: 'A', qty: 2, price: 1190 }]),
  ];
  const res = ctx.f(rows, { fromKey: '2026-12-01', toKey: '2026-12-31' }, '30d', { A: 1000 }, [{ date: '2026-12-10', amount: 300 }, { date: '2026-11-30', amount: 50 }]);
  const d10 = res.days.find((d) => d.date === '2026-12-10');
  assert.deepEqual([d10.orders, d10.sales, d10.productCost, d10.expense, d10.net, d10.uncostedOrders], [2, 3800, 1000, 300, 2500, 1]);
  const d11 = res.days.find((d) => d.date === '2026-12-11');
  assert.deepEqual([d11.sales, d11.productCost, d11.net], [2500, 2000, 500]);
  assert.equal(res.days[0].date, '2026-12-11', 'newest first');
  assert.equal(res.totals.net, 3000);
  assert.equal(res.totals.expense, 300, 'out-of-range expense ignored');
});

test('AdminDailyPnl is routed and owner-only', () => {
  assert.match(src, /function adminDailyPnl_\(e\)[\s\S]*?requireOwnerAdmin_\(v\)/);
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.match(code, /type === 'AdminDailyPnl'\) \{\s*return jsonOut_\(adminDailyPnl_\(e\)\);/);
});
