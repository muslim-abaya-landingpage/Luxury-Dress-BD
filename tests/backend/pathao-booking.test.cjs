// Pathao: booking from the admin panel and status sync use the same words as Steadfast.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/PathaoCourier.gs'), 'utf8');
const ctx = {};
vm.runInNewContext(src + '\nthis.m = pathaoStatusToCourierStatus_; this.ph = pathaoLocalPhone_; this.err = pathaoErrorText_;', ctx);

test('Pathao status labels map to the courier statuses the order sheet uses', () => {
  assert.equal(ctx.m('Delivered'), 'delivered');
  assert.equal(ctx.m('Partial_Delivery'), 'partial_delivered');
  assert.equal(ctx.m('Return'), 'cancelled');
  assert.equal(ctx.m('Returned'), 'cancelled');
  assert.equal(ctx.m('Pickup_Cancelled'), 'cancelled');
  assert.equal(ctx.m('Delivery_Failed'), 'hold');
  assert.equal(ctx.m('On_Hold'), 'hold');
  assert.equal(ctx.m('In_Transit'), 'pending');
  assert.equal(ctx.m('Out_For_Delivery'), 'pending');
  assert.equal(ctx.m('Assigned_for_Delivery'), 'pending');
  assert.equal(ctx.m('Assigned for Delivery'), 'pending');
  assert.equal(ctx.m(''), '');
});

test('phone numbers are sent as 11-digit local numbers', () => {
  assert.equal(ctx.ph('+8801712345678'), '01712345678');
  assert.equal(ctx.ph('8801712345678'), '01712345678');
  assert.equal(ctx.ph('01712345678'), '01712345678');
  assert.equal(ctx.ph('1712345678'), '01712345678');
});

test('Pathao validation errors are shown', () => {
  assert.equal(ctx.err({ message: 'Invalid', errors: { recipient_address: ['too short'] } }), 'Invalid · recipient_address: too short');
});

test('admin booking accepts a Courier choice and sync routes Pathao orders to Pathao', () => {
  const adm = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
  assert.match(adm, /adminSendCourierCore_\(param_\(e, 'OrderId'\), param_\(e, 'Courier'\)\)/);
  assert.match(adm, /pathaoCreateOrder_\(\{/);
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.match(code, /pathaoOrderStatus_\(cid \|\| tracking\)/);
  const page = fs.readFileSync(path.join(__dirname, '../../admin-order.html'), 'utf8');
  assert.match(page, /AdminSendCourier", \{ OrderId: orderId, Courier: courierPick \}/);
});

test('tracking uses the documented order info endpoint', () => {
  assert.match(src, /\/aladdin\/api\/v1\/orders\/\{id\}\/info/);
});

function saveHarness(opts) {
  opts = opts || {};
  const props = {}, calls = [];
  const c = { JSON, Date, Number, String, Math, Array, Object, isFinite,
    param_: (e, k) => e.parameter[k] || '',
    verifyAdminSession_: (t) => t === 'owner' ? { ok: true, role: 'admin' } : t === 'staff' ? { ok: true, role: 'staff' } : { ok: false, error: 'INVALID_TOKEN' },
    requireOwnerAdmin_: (u) => u.role === 'admin' ? null : { ok: false, error: 'OWNER_ONLY' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    UrlFetchApp: { fetch: (url, o) => {
      calls.push({ url, method: o.method });
      const r = /issue-token$/.test(url) ? (opts.login || { code: 200, body: { access_token: 'tok', expires_in: 432000 } })
        : (opts.stores || { code: 200, body: { data: { data: [{ store_id: 1234, store_name: 'Test Store' }], last_page: 1 } } });
      return { getResponseCode: () => r.code, getContentText: () => JSON.stringify(r.body) };
    } } };
  vm.createContext(c);
  vm.runInContext(src, c);
  const save = (over) => c.savePathaoConfig_({ parameter: Object.assign({ Token: 'owner', ClientId: 'cid', ClientSecret: 'sec-ret', Username: 'a@b.c', Password: 'pa-ss', StoreId: '1234' }, over) });
  return { save, props, calls };
}

test('Setup form saves Pathao only after login and Store ID are verified, without an order or an echoed secret', () => {
  const h = saveHarness();
  const res = h.save();
  assert.equal(res.ok, true);
  assert.match(res.message, /Test Store/);
  assert.doesNotMatch(JSON.stringify(res), /sec-ret|pa-ss|tok"/);
  assert.equal(h.props.PATHAO_STORE_ID, '1234');
  assert.equal(h.props.PATHAO_PASSWORD, 'pa-ss');
  assert.equal(h.props.PATHAO_ACCESS_TOKEN, 'tok');
  assert.equal(h.calls.some((x) => /orders/.test(x.url)), false);
});

test('Setup form saves nothing when a check fails', () => {
  const cases = [
    [saveHarness({ login: { code: 401, body: {} } }), {}, 'PATHAO_LOGIN_FAILED'],
    [saveHarness({ stores: { code: 500, body: {} } }), {}, 'PATHAO_STORES_FAILED'],
    [saveHarness(), { StoreId: '999' }, 'PATHAO_STORE_NOT_FOUND'],
    [saveHarness(), { StoreId: 'abc' }, 'INVALID_PATHAO_CONFIG'],
    [saveHarness(), { Token: 'staff' }, 'OWNER_ONLY'],
    [saveHarness(), { Token: 'x' }, 'INVALID_TOKEN']
  ];
  for (const [h, over, error] of cases) {
    assert.equal(h.save(over).error, error);
    assert.deepEqual(h.props, {});
  }
});
