// Operations.gs opsCatalog_: a failed catalog fetch is retried once, then the last good catalog is used,
// so a short outage between Google and the site does not reject real orders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(store, status) {
  let calls = 0;
  const ctx = { console: { warn() {}, log() {} }, JSON, Math, Date, Number, String, Object, Array, RegExp, Error, parseInt,
    CacheService: { getScriptCache: () => ({ get: (k) => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; } }) },
    UrlFetchApp: { fetch: () => { calls++; return { getResponseCode: () => status, getContentText: () => '{}' }; }, fetchAll: () => [] },
    Utilities: { sleep() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../apps-script/Operations.gs'), 'utf8'), ctx);
  return { ctx, calls: () => calls };
}

test('catalog fetch failure falls back to the last good catalog after one retry', () => {
  const good = { version: 1, products: [{ id: 'DR-01', price: 1710 }] };
  const { ctx, calls } = load({ ops_catalog_last_good: JSON.stringify(good) }, 503);
  assert.equal(ctx.opsCatalog_().products[0].price, 1710);
  assert.equal(calls(), 2);
});

test('with no good copy the catalog error still stands', () => {
  const { ctx } = load({}, 503);
  assert.throws(() => ctx.opsCatalog_(), /CATALOG_UNAVAILABLE/);
});

test('the re-check error message now carries its code so rejected orders can be diagnosed', () => {
  const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
  assert.match(code, /friendly\.indexOf\('WhatsApp'\) === -1 \|\| \/\^\(UNKNOWN_PRODUCT\|[^/]*CATALOG_\|PRICE_CHANGED/);
});
