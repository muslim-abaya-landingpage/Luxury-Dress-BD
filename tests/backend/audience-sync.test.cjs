// Weekly Meta audience sync (apps-script/AudienceSync.gs) against a simulated Graph API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function orderRow(day, name, phone, status) {
  const r = new Array(13).fill('');
  r[0] = day; r[1] = name; r[2] = phone; r[7] = 1000; r[9] = status;
  return r;
}

function setup({ scopes = ['ads_management', 'pages_messaging'], accounts = [{ account_id: '111', name: 'Muslim Abaya' }], token = 'SYS', props = {}, orders = null, adsets = [], checkError = null, debugRefused = false, permissions = null } = {}) {
  const store = Object.assign({}, token ? { MSGR_SYSTEM_TOKEN: token } : {}, props);
  const calls = [];
  const audiences = {};
  let next = 900;
  const triggers = [];
  const ctx = {
    String, Number, Object, Array, Math, Date, parseInt, isFinite, JSON, encodeURIComponent,
    Utilities: {
      formatDate: (d) => d.toISOString().slice(0, 10),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_a, text) => Array.from(crypto.createHash('sha256').update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = String(v); }, deleteProperty: (k) => { delete store[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !store.LOCKED, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(), deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      WeekDay: { SATURDAY: 'SAT' },
      newTrigger: (fn) => ({ timeBased: () => ({ onWeekDay: () => ({ atHour: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) }) }),
    },
    UrlFetchApp: {
      fetch: (url, opt) => {
        const p = url.replace('https://graph.facebook.com/v25.0/', '');
        const body = opt.payload ? JSON.parse(opt.payload) : null;
        calls.push({ method: opt.method, path: p, body, auth: opt.headers.Authorization });
        const reply = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
        if (p.startsWith('debug_token')) return debugRefused ? reply(400, { error: { message: 'needs app token', code: 100 } }) : reply(200, { data: { scopes } });
        if (p === 'me/permissions') return permissions ? reply(200, { data: permissions }) : reply(400, { error: { message: 'no' } });
        if (p.startsWith('me/adaccounts')) return reply(200, { data: accounts });
        if (/^act_\d+\/customaudiences$/.test(p)) { const id = String(next++); audiences[id] = body.name; return reply(200, { id }); }
        if (/^\d+\?fields=id$/.test(p)) { const id = p.split('?')[0]; return audiences[id] ? reply(200, { id }) : reply(400, { error: checkError || { message: 'gone', code: 100, error_subcode: 33 } }); }
        if (/^act_\d+\/adsets\?/.test(p)) return reply(200, { data: adsets });
        const set = adsets.find((x) => x.id === p);
        if (set && opt.method === 'post') { set.targeting = body.targeting; return reply(200, { success: true }); }
        if (/^\d+\/usersreplace$/.test(p)) return reply(200, { num_received: body.payload.data.length });
        return reply(404, { error: { message: 'unexpected ' + p } });
      },
    },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n !== 'Online Order' ? null : { getLastRow: () => 4 }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(read('AdminOrders.gs'), ctx);
  vm.runInContext(read('AdminAudience.gs'), ctx);
  vm.runInContext(read('AudienceSync.gs'), ctx);
  Object.assign(ctx, {
    verifyAdminSession_: (t) => (t === 'tok' ? { ok: true, role: 'admin' } : { ok: false, error: 'INVALID_TOKEN' }),
    requireOwnerAdmin_: (v) => (v.role === 'admin' ? null : { ok: false, error: 'OWNER_ONLY' }),
    param_: (e, k) => (e.parameter[k] == null ? '' : e.parameter[k]),
    normalizePhone_: (p) => String(p || '').replace(/\D/g, '').slice(-11),
    dayKeyFromCell_: (v) => String(v || '').slice(0, 10),
    readOnlineOrderRows_: () => orders || [
      orderRow(new Date().toISOString(), 'Rina Akter', '01711111111', 'Delivered'),
      orderRow(new Date().toISOString(), 'Faker', '01733333333', 'Fake'),
      orderRow(new Date().toISOString(), 'Nusrat', '01744444444', 'Pending'),
    ],
    admBlockedMap_: () => ({}),
    ensureAbandonedCartsSheet_: () => ({ getDataRange: () => ({ getValues: () => [['Phone']] }) }),
  });
  const call = (fn, params = {}) => JSON.parse(JSON.stringify(ctx[fn]({ parameter: Object.assign({ Token: 'tok' }, params) })));
  return { ctx, store, calls, audiences, triggers, call };
}

test('status explains what is missing and never returns the token', () => {
  const noAds = setup({ scopes: ['pages_messaging'] }).call('adminAudienceSyncStatus_');
  assert.equal(noAds.ready, false);
  assert.match(noAds.message, /ads_management/);
  assert.ok(!JSON.stringify(noAds).includes('SYS'));
  const noToken = setup({ token: '' }).call('adminAudienceSyncStatus_');
  assert.equal(noToken.ready, false);
  const ok = setup().call('adminAudienceSyncStatus_');
  assert.equal(ok.ready, true);
  assert.deepEqual(ok.accounts, [{ id: '111', name: 'Muslim Abaya' }]);
});

test('save only accepts a reachable ad account and manages the weekly trigger', () => {
  const s = setup();
  assert.equal(s.call('adminAudienceSyncSave_', { Account: '999', Weekly: '1' }).error, 'BAD_ACCOUNT');
  assert.equal(s.call('adminAudienceSyncSave_', { Account: 'act_111', Weekly: '1' }).ok, true);
  assert.equal(s.store.AUDIENCE_SYNC_ACCOUNT, '111');
  assert.equal(s.triggers.length, 1);
  s.call('adminAudienceSyncSave_', { Account: '111', Weekly: '0' });
  assert.equal(s.triggers.length, 0);
});

test('run creates the audiences once and replaces members with hashed phone, name and country', () => {
  const s = setup({ props: { AUDIENCE_SYNC_ACCOUNT: '111' } });
  const r = s.call('adminAudienceSyncRun_');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.last.counts, { buyers: 1, repeat: 0, all: 2, abandoned: 0, leads: 0, exclude: 1 });
  assert.equal(Object.keys(s.audiences).length, 6);
  const buyers = s.calls.find((c) => c.path.endsWith('/usersreplace') && c.body.payload.data.length === 1 && c.body.payload.data[0][0] === sha('8801711111111'));
  assert.ok(buyers, 'buyers upload');
  assert.deepEqual(buyers.body.payload.schema, ['PHONE', 'FN', 'COUNTRY']);
  assert.deepEqual(buyers.body.payload.data[0], [sha('8801711111111'), sha('rina'), sha('bd')]);
  assert.ok(s.calls.every((c) => c.auth === 'Bearer SYS'));
  assert.ok(!s.calls.some((c) => JSON.stringify(c.body || {}).includes('01711111111')), 'no plain phone sent');
  // Second run reuses the same audiences; empty lists are not uploaded.
  s.call('adminAudienceSyncRun_');
  assert.equal(s.calls.filter((c) => /customaudiences$/.test(c.path)).length, 6);
});

test('an audience deleted in Ads Manager is made again on the next run', () => {
  const s = setup({ props: { AUDIENCE_SYNC_ACCOUNT: '111', AUDIENCE_SYNC_IDS: JSON.stringify({ buyers: '555' }) } });
  s.call('adminAudienceSyncRun_');
  const ids = JSON.parse(s.store.AUDIENCE_SYNC_IDS);
  assert.notEqual(ids.buyers, '555');
});

const buyers = (n) => Array.from({ length: n }, (_, i) => orderRow(new Date().toISOString(), 'B' + i, '017' + String(10000000 + i), 'Delivered'));
const lookalikes = (s) => s.calls.filter((c) => c.body && c.body.subtype === 'LOOKALIKE');

test('a passing Meta error never makes a second copy of an audience', () => {
  const s = setup({ checkError: { message: 'try later', code: 2 }, props: { AUDIENCE_SYNC_ACCOUNT: '111', AUDIENCE_SYNC_IDS: JSON.stringify({ buyers: '555', lookalike: '556' }) } });
  assert.equal(s.call('adminAudienceSyncRun_').ok, false);
  assert.equal(JSON.parse(s.store.AUDIENCE_SYNC_IDS).buyers, '555');
  assert.equal(JSON.parse(s.store.AUDIENCE_SYNC_IDS).lookalike, '556');
  assert.equal(lookalikes(s).length, 0);
});

test('the lookalike waits for 100 real buyers, then is made once from the buyers list', () => {
  const few = setup({ orders: buyers(99), props: { AUDIENCE_SYNC_ACCOUNT: '111' } });
  const r = few.call('adminAudienceSyncRun_');
  assert.equal(r.ok, true);
  assert.equal(r.last.lookalike.state, 'waiting');
  assert.equal(lookalikes(few).length, 0);
  const s = setup({ orders: buyers(100), props: { AUDIENCE_SYNC_ACCOUNT: '111' } });
  assert.equal(s.call('adminAudienceSyncRun_').last.lookalike.state, 'created');
  const made = lookalikes(s)[0].body;
  assert.equal(made.origin_audience_id, JSON.parse(s.store.AUDIENCE_SYNC_IDS).buyers);
  assert.deepEqual(JSON.parse(made.lookalike_spec), { country: 'BD', ratio: 0.01 });
  assert.equal(s.call('adminAudienceSyncRun_').last.lookalike.state, 'ready');
  assert.equal(lookalikes(s).length, 1);
});

test('the exclude list is added to running ad sets once, only when the owner ticked it, keeping other targeting', () => {
  const sets = () => [{ id: '80', name: 'Another client', promoted_object: { page_id: '9' }, targeting: { age_min: 22 } },
    { id: '81', name: 'Another shop', promoted_object: { pixel_id: '222' }, targeting: { age_min: 22 } },
    { id: '70', name: 'Women', promoted_object: { pixel_id: '1141629002088045' }, targeting: { page_types: ['mobilefeed'], effective_device_platforms: ['mobile'], age_min: 20, geo_locations: { countries: ['BD'] }, excluded_custom_audiences: [{ id: '5', name: 'Old' }] } }];
  const off = setup({ adsets: sets(), props: { AUDIENCE_SYNC_ACCOUNT: '111' } });
  off.call('adminAudienceSyncRun_');
  assert.ok(!off.calls.some((c) => c.path === '70'), 'not ticked: ad set untouched');
  const s = setup({ adsets: sets() });
  assert.equal(s.call('adminAudienceSyncSave_', { Account: '111', Weekly: '1', ExcludeFake: '1' }).ok, true);
  assert.equal(s.call('adminAudienceSyncStatus_').excludeFake, true);
  assert.equal(s.call('adminAudienceSyncRun_').last.exclusion.added, 1);
  s.call('adminAudienceSyncRun_');
  const edits = s.calls.filter((c) => c.path === '70');
  assert.equal(edits.length, 1, 'edited once');
  assert.ok(!s.calls.some((c) => c.path === '80' || c.path === '81'), 'ads of other businesses are never touched');
  assert.deepEqual(edits[0].body, { targeting: { age_min: 20, geo_locations: { countries: ['BD'] }, excluded_custom_audiences: [{ id: '5' }, { id: JSON.parse(s.store.AUDIENCE_SYNC_IDS).exclude }] } });
});

test('the account cannot be changed while a sync is running', () => {
  const s = setup({ props: { LOCKED: '1', AUDIENCE_SYNC_ACCOUNT: '5', AUDIENCE_SYNC_IDS: '{"buyers":"555"}' } });
  assert.equal(s.call('adminAudienceSyncSave_', { Account: '111', Weekly: '1' }).error, 'BUSY');
  assert.equal(s.store.AUDIENCE_SYNC_ACCOUNT, '5');
  assert.equal(s.store.AUDIENCE_SYNC_IDS, '{"buyers":"555"}');
});

test('a System User token that debug_token refuses is checked with me/permissions instead', () => {
  const granted = setup({ debugRefused: true, permissions: [{ permission: 'ads_management', status: 'granted' }] }).call('adminAudienceSyncStatus_');
  assert.equal(granted.ready, true);
  const declined = setup({ debugRefused: true, permissions: [{ permission: 'ads_management', status: 'declined' }] }).call('adminAudienceSyncStatus_');
  assert.equal(declined.ready, false);
  assert.equal(declined.hasAdsPermission, false);
  const unknown = setup({ debugRefused: true }).call('adminAudienceSyncStatus_');
  assert.equal(unknown.ready, true, 'when Meta will not list permissions, the run reports the real error instead');
});

test('the weekly run tells the owner on Telegram only when it fails', () => {
  const ok = setup({ props: { AUDIENCE_SYNC_ACCOUNT: '111' } }), bad = setup({ scopes: ['pages_messaging'], props: { AUDIENCE_SYNC_ACCOUNT: '111' } });
  for (const s of [ok, bad]) { s.sent = []; s.ctx.sendTelegramText_ = (t) => s.sent.push(t); s.ctx.audienceSyncWeekly(); }
  assert.equal(ok.sent.length, 0);
  assert.equal(bad.sent.length, 1);
  assert.match(bad.sent[0], /ads_management/);
});
