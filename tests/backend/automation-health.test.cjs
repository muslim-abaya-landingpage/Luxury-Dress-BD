// Automation health: short Google outages that the next sync recovers from do not fail verification.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/OrderSync.gs'), 'utf8');
const fn = src.match(/function summarizeAutomationHealth_\([\s\S]*?\n\}/)[0];
const ctx = { Date, String, Math };
vm.runInNewContext(fn + '\nthis.f = summarizeAutomationHealth_;', ctx);
const now = Date.parse('2026-12-10T04:00:00Z');
const at = (min) => new Date(now - min * 60000);
const head = [['Timestamp', 'Type', 'Status']];

test('a sync error followed by successful syncs is recovered: check passes', () => {
  const r = ctx.f(head.concat([[at(200), 'SYNC', 'OK'], [at(185), 'SYNC', 'ERROR'], [at(170), 'SYNC', 'OK'], [at(100), 'BACKUP', 'OK'], [at(10), 'SYNC', 'OK']]), now - 864e5, now);
  assert.equal(r.ok, true);
  assert.equal(r.syncError, 1);
  assert.equal(r.syncErrorRecovered, 1);
});

test('the latest sync failing, no recent success, or a failed backup fails the check', () => {
  assert.equal(ctx.f(head.concat([[at(30), 'SYNC', 'OK'], [at(10), 'SYNC', 'ERROR']]), now - 864e5, now).ok, false);
  assert.equal(ctx.f(head.concat([[at(120), 'SYNC', 'OK']]), now - 864e5, now).ok, false);
  assert.equal(ctx.f(head.concat([[at(10), 'SYNC', 'OK'], [at(5), 'BACKUP', 'ERROR']]), now - 864e5, now).ok, false);
});

test('syncs run one at a time and transient errors are retried with longer waits', () => {
  assert.match(src, /LockService\.getScriptLock\(\)/);
  assert.match(src, /ORDERSYNC_MAX_ATTEMPTS_ = 4;/);
});

test('back-filled or old orders are copied without a "new order" alert', () => {
  const f2 = src.match(/function orderSyncIsFreshOrder_\([\s\S]*?\n\}/)[0];
  const c2 = { Date, String, isFinite };
  vm.runInNewContext(f2 + '\nthis.g = orderSyncIsFreshOrder_;', c2);
  const now = Date.parse('2026-12-12T00:00:00Z');
  const row = (when, id) => { const r = new Array(12).fill(''); r[0] = when; r[9] = id; return r; };
  assert.equal(c2.g(row('11-12-2026 20:15:00', 'MA-20261211-1234'), 9, now), true);
  assert.equal(c2.g(row(new Date(now - 3600e3), 'MA-20261211-1'), 9, now), true);
  assert.equal(c2.g(row('19-02-2026 23:51:50', 'MA-20260219-1'), 9, now), false);
  assert.equal(c2.g(row('11-12-2026 20:15:00', 'MA-LEGACY-ABC123'), 9, now), false);
  assert.equal(c2.g(row('', 'MA-20261211-9'), 9, now), true);
});
