'use strict';
// Courier record from the shop's own Steadfast and Pathao accounts (apps-script/CourierHistory.gs) and how the card reads it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');

const SF = { status: 200, score: null, total_reports: 0, delivery_ratio: 92, cancellation_ratio: 7, volume_range: '25+', delivered_count: null, cancelled_count: null };
const PA = { code: 200, data: { show_count: true, customer: { successful_delivery: 3, total_delivery: 4 } } };

function run({ sf = [200, SF], pa = [200, PA], keys = true, pathao = true, smart = null } = {}) {
  const calls = [], cache = {};
  const ctx = {
    JSON, Math, Object, String, Number, Array, Date, isFinite,
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    Utilities: { base64EncodeWebSafe: () => 'hash', computeDigest: () => [], DigestAlgorithm: {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'SMARTPOS_FRAUD_API_KEY' && smart ? 'k' : '') }) },
    getSteadfastKeys_: () => (keys ? { apiKey: 'AK', secretKey: 'SK' } : {}),
    pathaoProps_: () => (pathao ? { clientId: 'a', clientSecret: 'b', username: 'c', password: 'd', baseUrl: 'https://api-hermes.pathao.com' } : {}),
    pathaoAccessToken_: () => 'TOK', smartposCheckPhone_: () => smart,
    UrlFetchApp: { fetch: (url, opt) => { calls.push({ url, opt }); const a = /packzy/.test(url) ? sf : typeof pa === 'function' ? pa(url) : pa; return { getResponseCode: () => a[0], getContentText: () => (typeof a[1] === 'string' ? a[1] : JSON.stringify(a[1])) }; } },
  };
  vm.createContext(ctx);
  vm.runInContext(read('apps-script/CourierHistory.gs'), ctx);
  return { calls, cache, ask: () => JSON.parse(JSON.stringify(ctx.courierCheckPhone_('01712345678'))) };
}
const box = { module: { exports: {} } };
vm.createContext(box);
vm.runInContext(read('admin-order-courier-check.js'), box);
const card = (res) => { const s = box.module.exports.summarize(null, res); return [s.total, s.success, s.cancelled, s.successRate, s.risk]; };

test('uses the live score address (never the retired one), keys in headers, and one call each', () => {
  const h = run(), r = h.ask();
  assert.deepEqual(h.calls.map((c) => c.url), ['https://portal.packzy.com/api/v1/fraud_check/score/01712345678', 'https://api-hermes.pathao.com/aladdin/api/v1/user/success']);
  assert.equal(h.calls[0].opt.headers['Api-Key'], 'AK');
  assert.equal(h.calls[1].opt.payload, '{"phone":"01712345678"}');
  assert.doesNotMatch(JSON.stringify(r) + Object.keys(h.cache).join(), /AK|SK|TOK|01712345678/);
  h.ask();
  assert.equal(h.calls.length, 2, 'a second press within six hours uses the cache');
});

test('a range is shown as told; no totals are made up, and the lower rate is used', () => {
  const r = run().ask();
  assert.equal(r.totalParcel, null);
  assert.equal(r.successRate, 75);
  assert.deepEqual(card(r), [null, null, null, 75, 'medium']);
  const rows = box.module.exports.courierRows(r);
  assert.equal(rows[0].total, '25+');
  assert.equal(rows[0].success, null);
  assert.equal(rows[1].cancelled, 1);
});

test('nobody knows the number → new customer; one courier failing → not called new', () => {
  const none = [200, { status: 200, delivery_ratio: 0, cancellation_ratio: 0, volume_range: '0', total_reports: 0 }], fresh = [200, { data: { show_count: false, customer_rating: 'new_customer' } }];
  assert.deepEqual(card(run({ sf: none, pa: fresh }).ask()), [0, 0, 0, null, 'new']);
  const r = run({ sf: none, pa: [500, '<html>'] }).ask();
  assert.equal(r.risk, 'unknown');
  assert.equal(card(r)[4], 'unknown');
  assert.match(r.problems[0], /^Pathao: .*HTTP 500/);
});

test('reports and a fraud rating raise the risk', () => {
  assert.equal(run({ sf: [200, { ...SF, total_reports: 2 }], pa: [200, { data: { show_count: true, customer: { successful_delivery: 9, total_delivery: 10 } } }] }).ask().risk, 'medium');
  assert.equal(run({ pa: [200, { data: { show_count: false, customer_rating: 'fraud_customer' } }] }).ask().risk, 'high');
});

test('limit, wrong key and missing keys give a plain reason; a wrong key is tried once', () => {
  const h = run({ sf: [401, {}], pathao: false }), r = h.ask();
  assert.equal(r.ok, false);
  assert.match(r.message, /key গ্রহণ করেনি/);
  assert.equal(h.calls.length, 1);
  assert.match(run({ sf: [429, { error: 'Rate limit', limit: 18 }] }).ask().problems[0], /সীমা শেষ \(18টি\)/);
  assert.match(run({ keys: false }).ask().problems[0], /key সেট করা নেই/);
});

test('Pathao falls back to the merchant address, and SmartPOS only adds the other couriers', () => {
  const h = run({ pa: (u) => (/merchant/.test(u) ? [200, PA] : [404, {}]) });
  assert.equal(h.ask().couriers[1].total, 4);
  const r = run({ smart: { ok: true, couriers: [{ courier: 'RedX', total: 2, success: 2, cancelled: 0, successRate: 100 }, { courier: 'Steadfast', total: 30, success: 27, cancelled: 3 }], communityReports: 0 } }).ask();
  assert.deepEqual(r.couriers.map((c) => [c.courier, c.total]), [['Steadfast', 30], ['Pathao', 4], ['RedX', 2]]);
  assert.equal(r.totalParcel, 36);
});
