'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'apps-script/SmartPosFraud.gs'), 'utf8');

function harness(opts) {
  opts = opts || {};
  const props = Object.assign({}, opts.props || {});
  const calls = [];
  let response = opts.response || { code: 200, body: { phone: '01712345678', score: 25, status: 'High Risk', total_parcel: 8, success_parcel: 2, cancel_parcel: 6, response: { steadfast: { data: { total: 8, success: 2, cancel: 6, deliveredPercentage: 25, returnPercentage: 75 }, status: true, message: 'Successful.' } }, community_reports: [{ title: 'customer report', phone: '01999999999' }], unresolved_reports: 1 } };
  let quotaResponse = opts.quotaResponse || { code: 200, body: { status: 'success', data: { type: 'merchant_monthly', total: 1000, used: 24, remaining: 976, resets_at: '2026-11-30T23:59:59+06:00' } } };
  let today = opts.today || '2026-12-05';
  const context = {
    verifyAdminSession_: token => token === 'valid' ? { ok: true, role: opts.sessionRole || 'admin' } : { ok: false, error: 'INVALID_TOKEN' },
    requireOwnerAdmin_: user => user.role === 'admin' ? null : { ok: false, error: 'OWNER_ONLY' },
    param_: (e, key) => e && e.parameter ? e.parameter[key] : '',
    adminOrderGet_: e => {
      if (opts.orderError) return opts.orderError;
      return { ok: true, order: Object.assign({ orderId: 'MA-1001', status: 'Confirmed', phone: '01712345678', tracking: '', consignmentId: '' }, opts.order || {}) };
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: name => props[name] || '',
      setProperty: (name, value) => { props[name] = value; }
    }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { formatDate: () => today },
    UrlFetchApp: { fetch: (url, options) => {
      calls.push({ url, options });
      const selected = /\/quota$/.test(url) ? quotaResponse : response;
      const current = typeof selected === 'function' ? selected(url, options) : selected;
      return { getResponseCode: () => current.code, getContentText: () => JSON.stringify(current.body) };
    } },
    Date,
    JSON,
    Object,
    String,
    Number,
    Array,
    isFinite
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, calls, props, setResponse: value => { response = value; }, setQuotaResponse: value => { quotaResponse = value; }, setToday: value => { today = value; } };
}

const event = (fields) => ({ parameter: Object.assign({ Token: 'valid' }, fields || {}) });

test('key is validated with quota only and stored server-side without returning the secret', () => {
  const h = harness();
  const secret = 'smartpos_test_secret_123456789';
  const res = h.context.saveSmartPosFraudApiKey_(event({ ApiKey: secret }));
  assert.equal(res.ok, true);
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /\/api\/v1\/quota$/);
  assert.equal(h.calls[0].options.method, 'get');
  assert.equal(h.calls[0].options.headers['X-API-KEY'], secret);
  assert.equal(h.calls[0].options.payload, undefined);
  assert.equal(h.props.SMARTPOS_FRAUD_API_KEY, secret);
  assert.equal(res.quota.remaining, 976);
  assert.equal(res.quota.limit, 1000);
  assert.equal(JSON.stringify(res).includes(secret), false);
});

test('quota widget status returns provider quota and this-site daily attempts without sending a phone or key', () => {
  const key = 'stored_smartpos_secret_123456';
  const h = harness({ props: { SMARTPOS_FRAUD_API_KEY: key, SMARTPOS_DAILY_CHECK_DATE: '2026-12-05', SMARTPOS_DAILY_CHECK_COUNT: '6' } });
  const res = h.context.getSmartPosQuotaStatus_(event());
  assert.equal(res.ok, true);
  assert.equal(res.configured, true);
  assert.equal(res.providerOk, true);
  assert.equal(res.dailyUsage.count, 6);
  assert.equal(res.dailyUsage.freePlanLimit, 20);
  assert.equal(res.dailyUsage.remainingEstimate, 14);
  assert.equal(res.quota.used, 24);
  assert.equal(res.quota.remaining, 976);
  assert.equal(res.quota.limit, 1000);
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /\/api\/v1\/quota$/);
  assert.equal(h.calls[0].options.method, 'get');
  assert.equal(h.calls[0].options.payload, undefined);
  assert.equal(JSON.stringify(res).includes(key), false);
  assert.equal(JSON.stringify(res).includes('01712345678'), false);
});

test('quota widget status is owner-only and local daily count resets at Dhaka midnight', () => {
  const staff = harness({ sessionRole: 'staff' });
  assert.equal(staff.context.getSmartPosQuotaStatus_(event()).error, 'OWNER_ONLY');
  assert.equal(staff.calls.length, 0);
  const h = harness({ props: { SMARTPOS_DAILY_CHECK_DATE: '2026-12-04', SMARTPOS_DAILY_CHECK_COUNT: '19' } });
  h.setToday('2026-12-05');
  const res = h.context.getSmartPosQuotaStatus_(event());
  assert.equal(res.configured, false);
  assert.equal(res.dailyUsage.count, 0);
  assert.equal(res.dailyUsage.remainingEstimate, 20);
  assert.equal(res.dailyUsage.resetsAt, '2026-12-05 00:00 Asia/Dhaka');
  assert.equal(h.calls.length, 0);
});

test('quota widget preserves local usage when SmartPOS quota is unavailable and sanitizes provider failure details', () => {
  const h = harness({
    props: { SMARTPOS_FRAUD_API_KEY: 'stored_smartpos_secret_123456', SMARTPOS_DAILY_CHECK_DATE: '2026-12-05', SMARTPOS_DAILY_CHECK_COUNT: '3' },
    quotaResponse: { code: 503, body: { status: 'error', message: 'stored_smartpos_secret_123456 01712345678' } }
  });
  const res = h.context.getSmartPosQuotaStatus_(event());
  assert.equal(res.ok, true);
  assert.equal(res.configured, true);
  assert.equal(res.providerOk, false);
  assert.equal(res.dailyUsage.count, 3);
  assert.equal(res.quota, null);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.payload, undefined);
  assert.doesNotMatch(JSON.stringify(res), /stored_smartpos_secret|01712345678/);
});

test('invalid quota response never replaces the stored key and returns no provider detail', () => {
  const h = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'old-secret' }, quotaResponse: { code: 401, body: { status: 'error', message: 'secret echoed' } } });
  const res = h.context.saveSmartPosFraudApiKey_(event({ ApiKey: 'smartpos_test_secret_123456789' }));
  assert.equal(res.ok, false);
  assert.equal(h.props.SMARTPOS_FRAUD_API_KEY, 'old-secret');
  assert.doesNotMatch(JSON.stringify(res), /secret echoed|smartpos_test/);
});

test('credential replacement is owner-only and never calls SmartPOS for staff or invalid sessions', () => {
  const h = harness({ sessionRole: 'staff' });
  const staff = h.context.saveSmartPosFraudApiKey_({ parameter: { Token: 'valid', ApiKey: 'smartpos_test_secret_123456789' }, role: 'staff' });
  assert.equal(staff.ok, false);
  assert.equal(staff.error, 'OWNER_ONLY');
  assert.equal(h.calls.length, 0);
  const invalid = h.context.saveSmartPosFraudApiKey_({ parameter: { Token: 'bad', ApiKey: 'smartpos_test_secret_123456789' } });
  assert.equal(invalid.error, 'INVALID_TOKEN');
  assert.equal(h.calls.length, 0);
});

test('explicit check reads phone from authenticated stored order, not request phone, and returns sanitized metrics', () => {
  const h = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-smartpos-secret' } });
  const res = h.context.checkSmartPosFraudForOrder_({ parameter: { Token: 'valid', OrderId: 'MA-1001', Phone: '01999999999' } });
  assert.equal(res.ok, true);
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /\/api\/v1\/fraud-check$/);
  assert.equal(JSON.parse(h.calls[0].options.payload).phone, '01712345678');
  assert.equal(res.score, 25);
  assert.equal(res.risk, 'high');
  assert.equal(res.totalParcel, 8);
  assert.equal(res.successParcel, 2);
  assert.equal(res.cancelParcel, 6);
  assert.equal(res.couriers[0].courier, 'Steadfast');
  assert.equal(res.couriers[0].successRate, 25);
  assert.equal(res.dailyUsage.count, 1);
  assert.equal(h.props.SMARTPOS_DAILY_CHECK_COUNT, '1');
  assert.equal(h.props.SMARTPOS_DAILY_CHECK_DATE, '2026-12-05');
  assert.equal(res.unresolvedReports, 1);
  assert.equal(JSON.stringify(res).includes('01712345678'), false);
  assert.equal(JSON.stringify(res).includes('01999999999'), false);
  assert.equal(JSON.stringify(res).includes('stored-smartpos-secret'), false);
});

test('shipped orders and unsupported phone numbers are rejected before any phone is sent', () => {
  const shipped = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-secret' }, order: { tracking: 'TRK-1' } });
  assert.equal(shipped.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' })).error, 'ORDER_NOT_READY');
  assert.equal(shipped.calls.length, 0);
  const courierAccepted = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-secret' }, order: { courierStatus: 'in_review' } });
  assert.equal(courierAccepted.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' })).error, 'ORDER_NOT_READY');
  assert.equal(courierAccepted.calls.length, 0);
  const blocked = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-secret' }, order: { blocked: true } });
  assert.equal(blocked.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' })).error, 'ORDER_NOT_READY');
  assert.equal(blocked.calls.length, 0);
  const badPhone = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-secret' }, order: { phone: '123' } });
  assert.equal(badPhone.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' })).error, 'INVALID_ORDER_PHONE');
  assert.equal(badPhone.calls.length, 0);
});

test('absence of key and provider failures are generic and never log or expose request values', () => {
  const unconfigured = harness();
  assert.equal(unconfigured.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' })).error, 'SMARTPOS_NOT_CONFIGURED');
  assert.equal(unconfigured.calls.length, 0);
  const failed = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'secret-key' }, response: { code: 429, body: { status: 'error', message: '01712345678 secret-key' } } });
  const res = failed.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' }));
  assert.equal(res.error, 'SMARTPOS_CHECK_FAILED');
  assert.doesNotMatch(JSON.stringify(res), /01712345678|secret-key/);
});

test('phone normalization accepts Bangladesh local/international and Bengali digits', () => {
  const h = harness();
  assert.equal(h.context.smartposPhone_('+8801712345678'), '01712345678');
  assert.equal(h.context.smartposPhone_('০১৭১২৩৪৫৬৭৮'), '01712345678');
});

test('unknown provider status uses documented success-score thresholds without persisting the result', () => {
  const h = harness({ props: { SMARTPOS_FRAUD_API_KEY: 'stored-smartpos-secret' }, response: { code: 200, body: { status: 'Result', score: 39, total_parcel: 1, success_parcel: 0, cancel_parcel: 1 } } });
  const res = h.context.checkSmartPosFraudForOrder_(event({ OrderId: 'MA-1001' }));
  assert.equal(res.ok, true);
  assert.equal(res.risk, 'high');
  assert.equal(JSON.stringify(h.props).includes('Result'), false);
});

test('activity log whitelist never includes the SmartPOS API key field', () => {
  const activity = fs.readFileSync(path.join(root, 'apps-script/ActivityLog.gs'), 'utf8');
  const fields = activity.match(/var ADMIN_ACTIVITY_FIELDS_ = \[([\s\S]*?)\];/);
  assert.ok(fields);
  assert.doesNotMatch(fields[1], /ApiKey|SMARTPOS_FRAUD_API_KEY/);
});

test('Add order page phone check sends only the normalised phone and needs a signed-in admin or staff', () => {
  const key = 'stored_smartpos_secret_123456';
  const h = harness({ props: { SMARTPOS_FRAUD_API_KEY: key }, sessionRole: 'staff' });
  const res = h.context.checkSmartPosFraudForPhone_(event({ Phone: '+880 1712-345678' }));
  assert.equal(res.ok, true);
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /\/fraud-check$/);
  assert.deepEqual(JSON.parse(h.calls[0].options.payload), { phone: '01712345678' });
  assert.equal(res.couriers[0].courier, 'Steadfast');
  assert.equal(res.couriers[0].total, 8);
  assert.equal(res.orderId, undefined);
  assert.equal(JSON.stringify(res).includes(key), false);

  const bad = h.context.checkSmartPosFraudForPhone_(event({ Phone: '12345' }));
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'INVALID_PHONE');
  const noAuth = h.context.checkSmartPosFraudForPhone_({ parameter: { Token: 'nope', Phone: '01712345678' } });
  assert.equal(noAuth.ok, false);
  assert.equal(h.calls.length, 1);
});

test('phone check without a saved key makes no network call', () => {
  const h = harness();
  const res = h.context.checkSmartPosFraudForPhone_(event({ Phone: '01712345678' }));
  assert.equal(res.error, 'SMARTPOS_NOT_CONFIGURED');
  assert.equal(h.calls.length, 0);
});
