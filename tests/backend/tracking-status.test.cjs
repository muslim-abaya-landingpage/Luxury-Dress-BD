const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/TrackingStatus.gs'), 'utf8');
const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const grab = (s, name) => s.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm'))[0];

function box(props = {}) {
  const store = Object.assign({}, props);
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => store[k] || null, setProperty: (k, v) => { store[k] = v; } }) },
    verifyAdminSession_: () => ({ ok: true }), requireOwnerAdmin_: () => null, param_: (e, k) => e.parameter[k],
  };
  vm.runInNewContext(src + '\n' + grab(code, 'isOwnTestPhone_'), ctx);
  return { ctx, store };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test('each sale row gets its Meta state from the notes; own numbers are marked, not counted as missing', () => {
  const { ctx } = box();
  assert.deepEqual(plain(ctx.trackingRowMetaState_('x | CAPI_OK | META_PURCHASE_SENT', '01711111111')), { state: 'sent' });
  assert.deepEqual(plain(ctx.trackingRowMetaState_('CAPI_FAIL:190', '01711111111')), { state: 'failed', code: '190' });
  assert.deepEqual(plain(ctx.trackingRowMetaState_('', '01971642683')), { state: 'own' });
  assert.deepEqual(plain(ctx.trackingRowMetaState_('', '01711111111')), { state: 'pending' });
  assert.equal(ctx.trackingRowTiktokState_('TIKTOK_PURCHASE_SENT'), 'sent');
  assert.equal(ctx.trackingMask_('EAAB1234567890wxyz'), 'EAAB…wxyz');
});

test('own numbers: only valid BD mobiles, de-duplicated, max 10, saved for the Purchase filter', () => {
  const { ctx, store } = box();
  const r = plain(ctx.adminTrackingOwnPhonesSave_({ parameter: { Token: 't', Phones: '01811111111, +8801811111111 abc 0123, 01911-222333' } }));
  assert.deepEqual(r, { ok: true, ownPhones: ['01811111111', '01911222333'] });
  assert.equal(store.OWN_PHONES, '01811111111,01911222333');
  assert.equal(ctx.isOwnTestPhone_('8801911222333'), true);
  assert.equal(plain(ctx.adminTrackingOwnPhonesSave_({ parameter: { Token: 't', Phones: 'nothing' } })).error, 'EMPTY');
});

test('the four admin tracking actions are routed', () => {
  for (const t of ['AdminTrackingStatus', 'AdminTrackingTokenCheck', 'AdminTrackingRetry', 'AdminTrackingOwnPhonesSave']) {
    assert.match(code, new RegExp("type === '" + t + "'"));
  }
});
