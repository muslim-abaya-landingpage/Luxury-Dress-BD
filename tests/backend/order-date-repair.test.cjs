'use strict';
// Order date repair (apps-script/OrderDateRepair.gs) and the campaign filter (MetaAds.gs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, extra) {
  const ctx = Object.assign({ JSON, String, Number, Object, Array, Math, Date, isNaN }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../apps-script/' + file), 'utf8'), ctx);
  return ctx;
}
// A sheet Date for a Dhaka wall time.
const dhaka = (y, mo, d, h, mi) => new Date(Date.UTC(y, mo - 1, d, h, mi) - 6 * 3600000);

test('fixes only a plain day/month swap that matches the order ID', () => {
  const R = load('OrderDateRepair.gs');
  const fix = R.odrCheck_(dhaka(2026, 6, 12, 2, 20), 'MA-20261206-1234');
  assert.equal(JSON.stringify(fix), JSON.stringify({ orderId: 'MA-20261206-1234', from: '12-06-2026', to: '06-12-2026 02:20:00' }));
  assert.equal(R.odrCheck_(dhaka(2026, 12, 6, 2, 20), 'MA-20261206-1234'), null, 'already right');
  assert.equal(R.odrCheck_('06-12-2026 02:20:00', 'MA-20261206-1234'), null, 'text cells were never parsed');
  assert.equal(R.odrCheck_(dhaka(2026, 6, 13, 2, 20), 'MA-20261206-1234'), null, 'not a swap');
  assert.equal(R.odrCheck_(dhaka(2026, 6, 12, 2, 20), 'WA-123'), null, 'no date in ID');
});

test('preview changes nothing; apply writes text dates; owner only', () => {
  const cells = {};
  const sheet = {
    getLastRow: () => 4,
    getRange: (r, c, n) => n ? { getValues: () => (c === 1
      ? [[dhaka(2026, 6, 12, 2, 20)], ['19-02-2026 23:51:00'], [dhaka(2026, 4, 11, 3, 9)]]
      : [['MA-20261206-1111'], ['MA-20260219-2222'], ['MA-20261104-3333']]) }
      : { setNumberFormat: (f) => { cells[r + ':f'] = f; }, setValue: (v) => { cells[r] = v; } },
  };
  const base = { verifyAdminSession_: () => ({ ok: true }), param_: (e, k) => e.parameter[k], admGetSheet_: () => sheet, onlineOrderColumn_: (s, c) => c,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) } };
  let R = load('OrderDateRepair.gs', Object.assign({ requireOwnerAdmin_: () => null }, base));
  const pre = R.adminOrderDateRepair_({ parameter: {} });
  assert.equal(pre.count, 2); assert.equal(Object.keys(cells).length, 0);
  const app = R.adminOrderDateRepair_({ parameter: { Apply: 'yes' } });
  assert.equal(app.applied, true);
  assert.equal(cells[2], '06-12-2026 02:20:00'); assert.equal(cells['2:f'], '@');
  assert.equal(cells[4], '04-11-2026 03:09:00');
  assert.equal(cells[3], undefined);
  R = load('OrderDateRepair.gs', Object.assign({ requireOwnerAdmin_: () => ({ ok: false, error: 'OWNER_ONLY' }) }, base));
  assert.equal(R.adminOrderDateRepair_({ parameter: { Apply: 'yes' } }).error, 'OWNER_ONLY');
});

test('campaign filter: words match case-insensitively and totals are summed from kept campaigns', () => {
  const props = { ADS_CAMPAIGN_EXCLUDE: 'Furniture, koroi' };
  const A = load('MetaAds.gs', { PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) } });
  const words = A.adsExcludeWords_();
  assert.equal(JSON.stringify(words), '["furniture","koroi"]');
  assert.equal(A.adsIsExcluded_('FURNITURE_Sales_Nov', words), true);
  assert.equal(A.adsIsExcluded_('Premium Two-Piece Sales', words), false);
  const t = A.adsSumRows_([{ spend: 1.2, impressions: 1000, clicks: 50, purchases: 2, purchaseValue: 6 }, { spend: 0.8, impressions: 1000, clicks: 30, purchases: 1, purchaseValue: 0 }]);
  assert.equal(JSON.stringify([t.spend, t.clicks, t.purchases, t.purchaseValue, t.ctr, t.cpc, t.roas]), '[2,80,3,6,4,0.03,3]');
});

test('include mode keeps only matching campaigns; saving stores the mode', () => {
  const props = {};
  const A = load('MetaAds.gs', {
    verifyAdminSession_: () => ({ ok: true }), requireOwnerAdmin_: () => null, param_: (e, k) => e.parameter[k],
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
  });
  const r = A.adminMetaAdsFilterSave_({ parameter: { Exclude: 'premium two-piece', Mode: 'include' } });
  assert.equal(r.filterMode, 'include');
  assert.equal(A.adsFilterMode_(), 'include');
  A.adminMetaAdsFilterSave_({ parameter: { Exclude: 'x', Mode: 'anything' } });
  assert.equal(A.adsFilterMode_(), 'exclude');
});

test('date repair reads the order ID through onlineOrderColumn_ (the size column H shifts it to J)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../apps-script/OrderDateRepair.gs'), 'utf8');
  require('node:assert/strict').match(src, /sheet\.getRange\(2, onlineOrderColumn_\(sheet, 9\), last - 1, 1\)/);
});
