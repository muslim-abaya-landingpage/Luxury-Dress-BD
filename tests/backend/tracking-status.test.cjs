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

function cfgBox(props = {}, opts = {}) {
  const store = Object.assign({ FB_ACCESS_TOKEN: 'EAABtokentoken1234' }, props);
  const mails = [];
  const triggers = opts.triggers || [];
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = String(v); }, deleteProperty: (k) => { delete store[k]; } }) },
    ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (h) => ({ timeBased: () => ({ everyHours: () => ({ create: () => triggers.push({ getHandlerFunction: () => h }) }) }) }) },
    verifyAdminSession_: () => ({ ok: true }), requireOwnerAdmin_: () => null, param_: (e, k) => e.parameter[k],
    metaCapiTokenCheck_: opts.tokenCheck || (() => ({ ok: true })),
    retryRefusedMetaPurchases_: () => ({ sent: 0, failed: 0 }),
    monitorNotify_: (subject, body) => mails.push({ subject, body }),
    getAdminNotifyEmails_: () => ['owner@example.com'],
  };
  vm.runInNewContext(src + '\n' + grab(code, 'getFacebookCapiConfig_') + '\n' + grab(code, 'metaTrackingOff_') + '\nfunction trackingStats_(){return STATS;}\nvar STATS={last30:{metaFailed:0,metaPending:0,lastError:""},failedIds:[],pendingIds:[]};', ctx);
  return { ctx, store, mails, triggers };
}

test('order Purchases follow the pixel saved on the admin page (default stays the old one)', () => {
  const { ctx, store } = cfgBox();
  assert.equal(ctx.getFacebookCapiConfig_().pixelId, '1141629002088045');
  const r = plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaPixel: '2222333344445555' } }));
  assert.equal(r.pixelId, '2222333344445555');
  assert.equal(store.META_PIXEL_ID_ADMIN, '2222333344445555');
  assert.equal(plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaPixel: '12ab' } })).error, 'INVALID_PIXEL');
});

test('test code: on for 2 hours, off on request, untouched when not asked', () => {
  const { ctx, store } = cfgBox();
  const on = plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', TestAction: 'on', TestCode: 'TEST777' } }));
  assert.equal(on.test.code, 'TEST777');
  assert.ok(on.test.until > Date.now() + 119 * 60 * 1000 && on.test.until <= Date.now() + 120 * 60 * 1000);
  assert.equal(ctx.trackingActiveTestCode_(), 'TEST777');
  ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaPixel: '2222333344445555' } });
  assert.equal(ctx.trackingActiveTestCode_(), 'TEST777', 'saving the pixel keeps the test code');
  ctx.adminTrackingConfigSave_({ parameter: { Token: 't', TestAction: 'off' } });
  assert.equal(ctx.trackingActiveTestCode_(), '');
  store.META_TEST_CODE_ADMIN = JSON.stringify({ code: 'OLD1', until: Date.now() - 1 });
  assert.equal(ctx.trackingActiveTestCode_(), '', 'expired code is ignored');
});

test('alert: one message per problem (repeat once a day), one when fixed', () => {
  let tokenOk = false;
  const { ctx, mails, store } = cfgBox({}, { tokenCheck: () => (tokenOk ? { ok: true } : { ok: false, message: 'Session has expired' }) });
  let r = plain(ctx.trackingHealthCheck());
  assert.equal(r.ok, false);
  assert.equal(mails.length, 1);
  assert.match(mails[0].body, /Session has expired/);
  ctx.trackingHealthCheck();
  assert.equal(mails.length, 1, 'same problem within a day is not repeated');
  store.TRACKING_ALERT_LAST_SENT = String(Date.now() - 25 * 3600 * 1000);
  ctx.trackingHealthCheck();
  assert.equal(mails.length, 2, 'still broken a day later: reminded once');
  tokenOk = true;
  r = plain(ctx.trackingHealthCheck());
  assert.equal(r.ok, true);
  assert.equal(mails.length, 3);
  assert.match(mails[2].subject, /আবার/);
  ctx.trackingHealthCheck();
  assert.equal(mails.length, 3, 'all quiet when nothing is wrong');
});

test('alert trigger is switched on once by default and can be turned off for good', () => {
  const { ctx, store, triggers } = cfgBox();
  ctx.trackingEnsureAlertTrigger_(); ctx.trackingEnsureAlertTrigger_();
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].getHandlerFunction(), 'trackingHealthCheck');
  ctx.adminTrackingAlert_({ parameter: { Token: 't', On: '0' } });
  assert.equal(triggers.length, 0);
  assert.equal(store.TRACKING_ALERT_DISABLED, '1');
  ctx.trackingEnsureAlertTrigger_();
  assert.equal(triggers.length, 0, 'opening the page does not turn it back on');
  assert.equal(plain(ctx.adminTrackingAlert_({ parameter: { Token: 't', On: '1' } })).alert.on, true);
});

test('every Purchase send leaves a receipt row (how it was sent + Meta fbtrace_id) that the status page shows', () => {
  const rows = [];
  const sheet = {
    getRange: (r, c, nr, nc) => ({ setValues: () => {}, getValues: () => rows.slice(r - 2, r - 2 + nr) }),
    setFrozenRows: () => {}, appendRow: (row) => rows.push(row), getLastRow: () => rows.length + 1, deleteRows: () => {},
  };
  let made = false;
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (made ? sheet : null), insertSheet: () => { made = true; return sheet; } }) },
    Utilities: { formatDate: () => '2026-12-11 18:00:00' },
  };
  vm.runInNewContext(src, ctx);
  ctx.trackingLogMetaPurchase_('MA-20261211-1', 'purchase_MA-20261211-1', '2450', { ok: true, pixelId: '1141629002088045', actionSource: 'business_messaging', eventsReceived: 1, fbtraceId: 'AbC123xyz' });
  assert.deepEqual(plain(rows[0].slice(1, 9)), ['MA-20261211-1', 'purchase_MA-20261211-1', "'1141629002088045", 'business_messaging', '2450', 'OK', '1', 'AbC123xyz']);
  const map = plain(ctx.trackingPurchaseLogMap_());
  assert.deepEqual(map['MA-20261211-1'], { at: '2026-12-11 18:00:00', via: 'business_messaging', result: 'OK', trace: 'AbC123xyz', test: false });
  assert.match(code, /trackingLogMetaPurchase_\(orderId, eventID, data\.Total, meta\)/);
  assert.match(code, /fbtraceId: String\(\(parsed && parsed\.fbtrace_id\) \|\| ''\)/);
});

test('Meta switch: saved, reported, and no alert while it is off', () => {
  const { ctx, store, mails } = cfgBox({}, { tokenCheck: () => ({ ok: false, message: 'expired' }) });
  assert.equal(plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaTracking: 'off' } })).metaOn, false);
  assert.equal(store.META_TRACKING, 'off');
  assert.equal(plain(ctx.trackingHealthCheck()).off, true);
  assert.equal(mails.length, 0);
  assert.equal(plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaPixel: '2222333344445555' } })).metaOn, false, 'another save leaves the switch alone');
  assert.equal(plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaTracking: 'on' } })).metaOn, true);
  ctx.trackingHealthCheck();
  assert.equal(mails.length, 1);
});

test('new token: saved only when Meta accepts it, and never in the answer', () => {
  const token = 'EAAB' + 'n'.repeat(90);
  const bad = cfgBox({}, { tokenCheck: (t) => ({ ok: false, message: 'Malformed access token ' + t }) });
  const refused = plain(bad.ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaToken: token } }));
  assert.equal(refused.error, 'TOKEN_REFUSED');
  assert.equal(bad.store.FB_ACCESS_TOKEN, 'EAABtokentoken1234');
  assert.ok(!JSON.stringify(refused).includes(token));
  assert.equal(plain(bad.ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaToken: 'EAAB' } })).error, 'INVALID_TOKEN_FORMAT');
  const good = cfgBox();
  const saved = plain(good.ctx.adminTrackingConfigSave_({ parameter: { Token: 't', MetaToken: token.slice(0, 40) + '\n ' + token.slice(40) } }));
  assert.equal(saved.tokenSaved, true);
  assert.equal(good.store.FB_ACCESS_TOKEN, token);
  assert.ok(!JSON.stringify(saved).includes(token));
});

test('nothing goes to Meta while the switch is off, and a waiting sale gets no failure note', () => {
  let calls = 0;
  const ctx = { PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'META_TRACKING' ? 'off' : 'x') }) }, UrlFetchApp: { fetch: () => { calls++; } } };
  vm.runInNewContext(['metaTrackingOff_', 'sendToFacebookCAPI', 'sendMessengerPurchase_'].map((n) => grab(code, n)).join('\n'), ctx);
  assert.equal(plain(ctx.sendToFacebookCAPI({}, 'e1')).code, 'TRACKING_OFF');
  assert.equal(plain(ctx.sendMessengerPurchase_('p', 100, 'o', 'pg')).code, 'TRACKING_OFF');
  assert.equal(calls, 0);
  assert.match(code, /if \(!metaSent && metaTrackingOff_\(\)\) metaCode = 'TRACKING_OFF';\s+else if \(!metaSent\)/);
});

test('staff cannot use the switch or change the token, and nothing is saved', () => {
  const { ctx, store } = cfgBox();
  ctx.requireOwnerAdmin_ = () => ({ ok: false, error: 'OWNER_ONLY' });
  for (const p of [{ MetaTracking: 'off' }, { MetaToken: 'EAAB' + 'n'.repeat(90) }]) assert.equal(plain(ctx.adminTrackingConfigSave_({ parameter: { Token: 't', ...p } })).error, 'OWNER_ONLY');
  assert.equal(store.META_TRACKING, undefined);
  assert.equal(store.FB_ACCESS_TOKEN, 'EAABtokentoken1234');
});
