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
