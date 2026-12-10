const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const sc = fs.readFileSync(path.join(__dirname, '../../apps-script/ServerConversions.gs'), 'utf8');
const grab = (src, name) => src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm'))[0];
const isPurchaseStatus = new Function(grab(sc, 'isPurchaseStatus_') + '; return isPurchaseStatus_;')();
const isRecent = new Function(grab(sc, 'scOrderIsRecent_') + '; return scOrderIsRecent_;')();

test('Purchase is reported for Confirmed and every later sale status, never for pending or lost orders', () => {
  for (const s of ['Confirmed', 'processing', ' Shipped ', 'DELIVERED']) assert.equal(isPurchaseStatus(s), true, s);
  for (const s of ['Pending', 'Cancelled', 'Fake', 'Returned', '', null]) assert.equal(isPurchaseStatus(s), false, String(s));
});

test('catch-up only for orders from the last 6 days, reading the sheet date in Bangladesh time', () => {
  const bd = (msAgo) => {
    const d = new Date(Date.now() + 6 * 3600e3 - msAgo);
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getUTCDate()) + '-' + p(d.getUTCMonth() + 1) + '-' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':00';
  };
  assert.equal(isRecent(bd(3600e3), 6), true);
  assert.equal(isRecent(bd(5 * 86400e3), 6), true);
  assert.equal(isRecent(bd(8 * 86400e3), 6), false);
  assert.equal(isRecent(new Date(Date.now() - 86400e3), 6), true);
  assert.equal(isRecent('not a date', 6), false);
});

test('the admin status change and the 15-minute job both send a missed Purchase', () => {
  const adm = fs.readFileSync(path.join(__dirname, '../../apps-script/AdminOrders.gs'), 'utf8');
  assert.match(adm, /else if \(isPurchaseStatus_\(newStatus\) && prevStatus !== newStatus\)/);
  assert.match(sc, /maybeSendConfirmedPurchaseCapiForRow_\(sheet, first \+ p\)/);
  assert.match(code, /if \(!isPurchaseStatus_\(vals\[9\]\)\) return \{ ok: false, code: 'NOT_CONFIRMED' \}/);
});
