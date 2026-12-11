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

test('staff-typed sales (no browser user agent) go to Meta as "other", website sales stay "website"', () => {
  assert.match(code, /var actionSource = cleanCtwaClid \? 'business_messaging' : \(userAgent \? 'website' : 'other'\);/);
  assert.match(code, /if \(actionSource === 'business_messaging'\) eventEntry\.messaging_channel = 'whatsapp';\s*else if \(actionSource === 'website'\) eventEntry\.event_source_url = sourceUrl;/);
});

test('a sale Meta refused with HTTP 400 is retried once, then left alone', () => {
  assert.match(sc, /var retry400 = pNotes\.indexOf\('CAPI_FAIL:META_HTTP_400'\) !== -1 && pNotes\.indexOf\('CAPI_RETRY'\) === -1;/);
  assert.match(sc, /if \(pNotes\.indexOf\('CAPI_'\) !== -1 && !retry400\) continue;/);
  assert.match(sc, /if \(retry400\) \{ appendAutoCourierNote_\(sheet, first \+ p, 'CAPI_RETRY'\); purchaseRetry\+\+; \}/);
});

test('catch-up also trusts the day inside the order ID when the date cell is wrong', () => {
  const idRecent = new Function(grab(sc, 'scOrderIdIsRecent_') + '; return scOrderIdIsRecent_;')();
  const day = (msAgo) => { const d = new Date(Date.now() + 6 * 3600e3 - msAgo); return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0'); };
  assert.equal(idRecent('MA-' + day(0) + '-7359', 6), true);
  assert.equal(idRecent('MA-' + day(5 * 86400e3) + '-1234', 6), true);
  assert.equal(idRecent('MA-' + day(9 * 86400e3) + '-1234', 6), false);
  assert.equal(idRecent('', 6), false);
  assert.equal(idRecent('MA-ROW-12', 6), false);
  assert.match(sc, /if \(!scOrderIsRecent_\(rows\[p\]\[0\], 6\) && !scOrderIdIsRecent_\(rows\[p\]\[8\], 6\)\) \{ if \(retry400\) purchaseTooOld\+\+; continue; \}/);
});

test("the shop's own phone numbers are never reported as a Purchase", () => {
  const props = {};
  const isOwn = new Function('PropertiesService', grab(code, 'isOwnTestPhone_') + '; return isOwnTestPhone_;')({ getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) });
  assert.equal(isOwn('01971642683'), true);
  assert.equal(isOwn('+8801551642683'), true);
  assert.equal(isOwn('01711111111'), false);
  assert.equal(isOwn(''), false);
  props.OWN_PHONES = '01811111111';
  assert.equal(isOwn('01971642683'), false);
  assert.equal(isOwn('8801811111111'), true);
  // Own numbers: skipped, or (only while the owner's Test Event Code is on) sent to Test events only, never marked as a real sale.
  const fn = grab(code, 'maybeSendConfirmedPurchaseCapiForRow_');
  const own = fn.slice(fn.indexOf('if (isOwnTestPhone_(vals[2])) {'), fn.indexOf("// GA4 Purchase"));
  assert.match(own, /if \(!ownTestCode \|\| notes\.indexOf\('META_TEST_SENT'\) !== -1\) return \{ ok: false, code: 'SKIP_OWN_PHONE' \}/);
  assert.match(own, /TestEventCode: ownTestCode/);
  assert.doesNotMatch(own, /META_PURCHASE_SENT|sendToTikTokCAPI|sendGa4/);
  assert.match(own, /return \{ ok: false, code: 'SKIP_OWN_PHONE', test:/);
});

test('the 15-minute job reads up to the last row holding an order, not the formatted sheet end', () => {
  assert.match(sc, /var last = typeof lastOnlineOrderDataRow_ === 'function' \? lastOnlineOrderDataRow_\(sheet\) : sheet\.getLastRow\(\);/);
});

test('sheet menu can save a new Meta token only after Meta accepts it, then resends refused sales', () => {
  assert.match(code, /\.addItem\('Meta Conversions API — নতুন টোকেন বসান', 'setMetaCapiTokenFromMenu'\)/);
  const fn = grab(code, 'setMetaCapiTokenFromMenu');
  assert.ok(fn.indexOf('metaCapiTokenCheck_(token, pixel)') < fn.indexOf("props.setProperty('FB_ACCESS_TOKEN', token)"));
  assert.doesNotMatch(fn, /console\.log|Logger\.log/);
  assert.match(grab(code, 'retryRefusedMetaPurchases_'), /scOrderIdIsRecent_\(rows\[i\]\[8\], 6\)/);
});
