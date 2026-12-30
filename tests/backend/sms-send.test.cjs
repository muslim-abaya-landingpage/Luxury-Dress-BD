'use strict';
// Sending SMS: off by default, a daily limit, each request once, and the key never leaves the server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '../../apps-script/SetupStatus.gs'), 'utf8');

function load(saved, answer) {
  const props = saved ? { SMS_GATEWAY_SETTINGS_JSON: JSON.stringify(saved) } : {}, cache = {}, calls = [], log = [];
  const ctx = {
    console: { warn() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => '2026-12-30' },
    UrlFetchApp: { fetch: (url, o) => { calls.push([url, o.payload]); const a = answer ? answer(o.payload) : { error: 0 }; return { getContentText: () => (typeof a === 'string' ? a : JSON.stringify(a)), getResponseCode: () => 200 }; } },
    ensureSheet_: () => ({}), appendRow_: (_s, row) => log.push(row),
    verifyAdminSession_: (t) => (t ? { ok: true, role: t } : { ok: false, error: 'NOT_LOGGED_IN' }),
    requireOwnerAdmin_: (v) => (v.role === 'owner' ? null : { ok: false, error: 'OWNER_ONLY' }),
    param_: (e, k) => e[k], admCellText_: (v, n) => String(v == null ? '' : v).slice(0, n)
  };
  vm.runInNewContext(src, ctx);
  return { ctx, calls, log, props };
}
const ON = { enabled: true, provider: 'Alpha SMS', apiKey: 'secretkey1', dailyLimit: 2 };
const send = (t, over) => t.ctx.adminSmsSend_({ Token: 'owner', Text: 'Order {order}', RequestId: 'sms-request-1', People: JSON.stringify([{ phone: '01711111111', orderId: 'MA-1' }]), ...over });

test('nothing is sent until gateway, key and switch are all there', () => {
  for (const s of [null, { ...ON, enabled: false }, { ...ON, apiKey: '' }, { ...ON, provider: 'Other' }, { ...ON, provider: 'BulkSMSBD' }]) {
    const t = load(s);
    assert.equal(send(t).error, 'SMS_NOT_READY');
    t.ctx.smsOrderReceived_({ phone: '01711111111', orderId: 'MA-1', total: 5 });
    assert.equal(t.calls.length, 0);
  }
});

test('Alpha SMS: number, text and log; the same request is never sent twice; staff are refused', () => {
  const t = load(ON);
  assert.equal(send(t, { Token: 'staff' }).error, 'OWNER_ONLY');
  const r = send(t);
  assert.equal(r.sent, 1);
  assert.deepEqual({ ...t.calls[0][1] }, { api_key: 'secretkey1', msg: 'Order MA-1', to: '8801711111111' });
  assert.equal(t.log[0][4], 'Sent');
  assert.equal(send(t).error, 'ALREADY_SENT');
  assert.equal(t.calls.length, 1);
});

test('daily limit stops sending, bad numbers cost nothing, and a refusal is reported without the key', () => {
  const t = load(ON, () => ({ error: 417, msg: 'Insufficient balance for secretkey1' }));
  const r = send(t, { People: JSON.stringify([{ phone: '123' }, { phone: '01711111111' }, { phone: '01711111112' }, { phone: '01711111113' }]) });
  assert.equal(r.sent, 0);
  assert.equal(t.calls.length, 2);
  assert.match(r.results[3].message, /সীমা/);
  assert.doesNotMatch(JSON.stringify(r), /secretkey1/);
  assert.equal(load(ON, () => '<html>').ctx.adminSmsSend_({ Token: 'owner', Text: 'x', RequestId: 'sms-request-2', People: '[{"phone":"01711111111"}]' }).sent, 0, 'an unreadable answer is not success');
});

test('order SMS: only when its own switch is on, and once per number', () => {
  const off = load(ON); off.ctx.smsOrderReceived_({ phone: '01711111111', orderId: 'MA-1', total: 1500 });
  assert.equal(off.calls.length, 0);
  const t = load({ ...ON, confirmOrders: true });
  for (let i = 0; i < 2; i++) t.ctx.smsOrderReceived_({ phone: '01711111111', orderId: 'MA-1', total: 1500 });
  assert.equal(t.calls.length, 1);
  assert.match(t.calls[0][1].msg, /MA-1.*1500/);
});

test('BulkSMSBD: Bangla goes as unicode and only code 202 is success', () => {
  const t = load({ ...ON, provider: 'BulkSMSBD', senderId: '8809600000000' }, () => ({ response_code: 202 }));
  assert.equal(send(t, { Text: 'অর্ডার {order}' }).sent, 1);
  assert.equal(t.calls[0][1].type, 'unicode');
  assert.equal(send(load({ ...ON, provider: 'BulkSMSBD', senderId: '1' }, () => ({ response_code: 1032 }))).sent, 0);
});

test('message cost: 160 plain, 70 with Bangla; number list is cleaned', () => {
  const box = { module: { exports: {} }, document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../admin-sms-settings.js'), 'utf8'), box);
  const { parts, phones } = box.module.exports;
  assert.deepEqual([160, 161].map((n) => parts('a'.repeat(n)).sms), [1, 2]);
  assert.deepEqual([70, 71].map((n) => parts('ক'.repeat(n)).sms), [1, 2]);
  const p = phones('০১৭১১১১১১১১, +8801711111111\n12345');
  assert.deepEqual([[...p.good], [...p.bad]], [['01711111111'], ['12345']]);
});
