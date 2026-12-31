const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const helpers = source.match(/function bdIsValidDateKey_[\s\S]*?function bdRangeBounds_\([\s\S]*?\n\}/m);
assert.ok(helpers, 'Could not locate analytics date-bound helpers in Code.gs');
const signedAmount = source.match(/function parseSignedOrderAmount_\([\s\S]*?\n\}/m);
assert.ok(signedAmount, 'Could not locate signed amount parser in Code.gs');
const fixedNow = Date.UTC(2026, 9, 18, 0, 30, 0);
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [fixedNow])); }
  static UTC(...args) { return Date.UTC(...args); }
}
function formatDhaka(date) {
  const shifted = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  const pad = value => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}
const sandbox = {
  Date: FixedDate,
  Number,
  String,
  Math,
  Utilities: { formatDate: formatDhaka }
};
vm.runInNewContext(helpers[0] + '\n' + signedAmount[0] + '\nthis.bdRangeBounds_ = bdRangeBounds_; this.bdIsValidDateKey_ = bdIsValidDateKey_; this.parseSignedOrderAmount_ = parseSignedOrderAmount_;', sandbox);
const today = formatDhaka(new FixedDate());

test('all range covers the full dated history through Bangladesh today', () => {
  const result = sandbox.bdRangeBounds_('all', '', '');
  assert.equal(result.all, true);
  assert.equal(result.fromKey, '');
  assert.equal(result.toKey, today);
});

test('custom range accepts valid inclusive date keys and rejects malformed dates', () => {
  const valid = sandbox.bdRangeBounds_('custom', '2026-10-01', '2026-10-18');
  assert.equal(valid.ok, undefined);
  assert.equal(valid.fromKey, '2026-10-01');
  assert.equal(valid.toKey, '2026-10-18');
  assert.equal(sandbox.bdRangeBounds_('custom', '2026-02-30', '2026-03-02').error, 'INVALID_DATE_RANGE');
  assert.equal(sandbox.bdRangeBounds_('custom', '2026-10-19', '2026-10-18').error, 'INVALID_DATE_RANGE');
});

test('unknown range keeps the legacy today fallback', () => {
  const result = sandbox.bdRangeBounds_('unknown', '', '');
  assert.equal(result.fromKey, today);
  assert.equal(result.toKey, today);
  assert.equal(result.all, false);
});

test('signed amount parser preserves refunds and Bangla numerals', () => {
  assert.equal(sandbox.parseSignedOrderAmount_('৳ -1,250'), -1250);
  assert.equal(sandbox.parseSignedOrderAmount_('৳ ১,২৫০.৫০'), 1250.5);
  assert.equal(sandbox.parseSignedOrderAmount_('invalid'), 0);
});

test('analytics response includes monthly sales and undated-order disclosure fields', () => {
  assert.match(source, /salesByMonth:\s*salesByMonth/);
  assert.match(source, /undatedOrderCount:\s*undatedOrderCount/);
});

test('lifetime analytics includes all dated and undated orders and groups valid dates by month', () => {
  const analytics = source.match(/function getAdminAnalyticsV2_\(e\)[\s\S]*?^\}/m);
  assert.ok(analytics, 'Could not locate getAdminAnalyticsV2_');
  const makeRow = ({ time, name, phone, total, status, cart, sourceName }) => {
    const row = Array(37).fill('');
    row[0] = time; row[1] = name; row[2] = phone; row[7] = String(total); row[9] = status;
    row[32] = cart ? JSON.stringify(cart) : ''; row[36] = sourceName || '';
    return row;
  };
  const rows = [Array(37).fill('header'),
    makeRow({ time: '15-12-2025 10:00:00', name: 'A', phone: '01000000001', total: 1000, status: 'Confirmed', cart: [{ id: 'p1', name: 'Abaya', qty: 1 }] }),
    makeRow({ time: '17-10-2026 11:00:00', name: 'B', phone: '01000000002', total: 1200, status: 'delivered', cart: [{ id: 'p1', name: 'Abaya', qty: 2 }], sourceName: 'Facebook' }),
    makeRow({ time: '', name: 'C', phone: '01000000003', total: 500, status: 'Pending' }),
    makeRow({ time: '19-10-2026 11:00:00', name: 'Future', phone: '01000000004', total: 900, status: 'Pending' }),
    makeRow({ time: '17-10-2026 11:00:00', name: '', phone: '', total: 400, status: 'Pending' }),
    makeRow({ time: '17-10-2026 12:00:00', name: 'Refund', phone: '01000000005', total: -100, status: 'Cancelled' })
  ];
  const testSandbox = {
    Date: FixedDate,
    Number,
    String,
    Math,
    Utilities: { formatDate: formatDhaka },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({}) }) },
    param_: (event, key) => event[key] || '',
    verifyAdminSession_: () => ({ ok: true }),
    readOnlineOrderRows_: () => rows,
    dayKeyFromCell_: value => {
      const match = String(value || '').match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
      return match ? `${match[3]}-${String(match[2]).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}` : '';
    },
    isReturnKeywordStatus_: value => /return|ফেরত|refund/i.test(String(value || '')),
    isPlainCancelStatus_: value => /cancel|বাতিল/i.test(String(value || '')),
    ensureStockVariantsSheet_: () => ({ getDataRange: () => ({ getValues: () => [['Product ID']] }) }),
    STOCK_LOW_DEFAULT_THRESHOLD_: 5,
    normalizePhone_: value => String(value || '').replace(/\D/g, '')
  };
  vm.runInNewContext(helpers[0] + '\n' + signedAmount[0] + '\n' + source.match(/function partialAmountUnknown_\(r\)[\s\S]*?^\}/m)[0] + '\n' + analytics[0] + '\nthis.runAnalytics = getAdminAnalyticsV2_;', testSandbox);
  const result = testSandbox.runAnalytics({ Token: 'valid', Range: 'all' });
  assert.equal(result.ok, true);
  assert.equal(result.summary.totalOrders, 4);
  assert.equal(result.summary.totalOrderValue, 2600);
  assert.equal(result.summary.deliveredCount, 1);
  assert.equal(result.summary.deliveredSalesValue, 1200);
  assert.equal(result.undatedOrderCount, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(result.statusCounts)), { confirmed: 1, delivered: 1, pending: 1, cancelled: 1 });
  assert.equal(result.previous, null, 'all time has nothing to compare with');
  assert.equal(result.activity.length, 30);
  assert.equal(result.activity[29].day, today);
  assert.deepEqual(JSON.parse(JSON.stringify(result.activity[28])), { day: '2026-10-17', orders: 2, sales: 1200 }, 'cancelled counts as an order, not as sales');
  // Today against yesterday; this month against the same dates last month; "No Response" is still to confirm; Fake never counts.
  rows.push(makeRow({ time: '18-10-2026 05:00:00', name: 'D', phone: '01000000006', total: 700, status: 'No Response' }), makeRow({ time: '18-10-2026 05:10:00', name: 'E', phone: '01000000007', total: 9000, status: 'Fake' }));
  rows[rows.length - 2][3] = 2;
  const day = testSandbox.runAnalytics({ Token: 'valid', Range: 'today' });
  assert.deepEqual([day.summary.totalOrders, day.summary.pendingCount, day.summary.itemCount, day.summary.fakeCount], [1, 1, 2, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(day.previous)), { from: '2026-10-17', to: '2026-10-17', totalOrders: 2, netOrderValue: 1200, itemCount: 0, customerCount: 2 });
  // The shop's own test orders are in no total.
  testSandbox.admIsTestOrderDataRow_ = (r) => String(r[2]).endsWith('01000000006');
  const noTest = testSandbox.runAnalytics({ Token: 'valid', Range: 'today' });
  delete testSandbox.admIsTestOrderDataRow_;
  assert.deepEqual([noTest.summary.totalOrders, noTest.summary.customerCount, noTest.activity[29].orders], [0, 0, 0]);
  const month = testSandbox.runAnalytics({ Token: 'valid', Range: 'month' });
  assert.deepEqual([month.previous.from, month.previous.to], ['2026-09-01', '2026-09-18']);
  const week = testSandbox.runAnalytics({ Token: 'valid', Range: '7d' });
  assert.deepEqual([week.previous.from, week.previous.to], ['2026-10-05', '2026-10-11']);
  assert.deepEqual(Array.from(result.salesByMonth, row => row.month), ['2025-12', '2026-10']);
  assert.equal(result.salesByMonth[1].deliveredOrders, 1);
  assert.equal(result.summary.pendingCount, 1);
  assert.equal(result.summary.customerCount, 4);
  assert.equal(result.summary.repeatCustomerCount, 0);
});

test('lifetime best sellers include legacy Design lines and Processing orders', () => {
  const analytics = source.match(/function getAdminAnalyticsV2_\(e\)[\s\S]*?^\}/m);
  assert.ok(analytics, 'Could not locate getAdminAnalyticsV2_');
  const makeRow = ({ time, name, phone, total, status, qty, design, cart }) => {
    const row = Array(37).fill('');
    row[0] = time; row[1] = name; row[2] = phone; row[3] = qty || 1;
    row[6] = design || ''; row[7] = String(total || 0); row[9] = status;
    row[32] = cart ? JSON.stringify(cart) : '';
    return row;
  };
  const rows = [Array(37).fill('header'),
    makeRow({ time: '17-10-2026 11:00:00', name: 'Legacy buyer', phone: '01000000001', total: 1800, status: 'Delivered', qty: 3, design: 'Black Polka Dot(2), Royal Blue Plain(1)' }),
    makeRow({ time: '17-10-2026 12:00:00', name: 'New buyer', phone: '01000000002', total: 2400, status: 'Processing', qty: 2, cart: [{ id: 'P-1', name: 'Navy Abaya', qty: 2 }] }),
    makeRow({ time: '17-10-2026 13:00:00', name: 'Pending buyer', phone: '01000000003', total: 500, status: 'Pending', qty: 1, design: 'Should Not Count(1)' })
  ];
  const testSandbox = {
    Date: FixedDate, Number, String, Math,
    Utilities: { formatDate: formatDhaka },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({}) }) },
    param_: (event, key) => event[key] || '',
    verifyAdminSession_: () => ({ ok: true }),
    readOnlineOrderRows_: () => rows,
    dayKeyFromCell_: value => {
      const match = String(value || '').match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
      return match ? `${match[3]}-${String(match[2]).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}` : '';
    },
    isReturnKeywordStatus_: value => /return|ফেরত|refund/i.test(String(value || '')),
    isPlainCancelStatus_: value => /cancel|বাতিল/i.test(String(value || '')),
    ensureStockVariantsSheet_: () => ({ getDataRange: () => ({ getValues: () => [['Product ID']] }) }),
    STOCK_LOW_DEFAULT_THRESHOLD_: 5,
    normalizePhone_: value => String(value || '').replace(/\D/g, '')
  };
  vm.runInNewContext(helpers[0] + '\n' + signedAmount[0] + '\n' + source.match(/function partialAmountUnknown_\(r\)[\s\S]*?^\}/m)[0] + '\n' + analytics[0] + '\nthis.runAnalytics = getAdminAnalyticsV2_;', testSandbox);
  const result = testSandbox.runAnalytics({ Token: 'valid', Range: 'all' });
  const quantities = Object.fromEntries(result.topProducts.map(product => [product.name, product.qty]));
  assert.equal(quantities['Black Polka Dot'], 2);
  assert.equal(quantities['Royal Blue Plain'], 1);
  assert.equal(quantities['Navy Abaya'], 2);
  assert.equal(quantities['Should Not Count'], undefined);
});

test('this-month range starts on the 1st of the Bangladesh month', () => {
  const result = sandbox.bdRangeBounds_('month', '', '');
  assert.equal(result.fromKey, today.slice(0, 8) + '01');
  assert.equal(result.toKey, today);
});
