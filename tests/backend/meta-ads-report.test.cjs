'use strict';
// Meta Ads ROAS report (apps-script/MetaAds.gs) and the page's totals (admin-ads.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/MetaAds.gs'), 'utf8');

function setup(opts = {}) {
  const props = Object.assign({ MSGR_SYSTEM_TOKEN: 'SYS_SECRET_TOKEN' }, opts.props || {});
  const calls = [];
  const ctx = {
    JSON, String, Number, Object, Array, Math, Date, encodeURIComponent, isNaN,
    verifyAdminSession_: (t) => (t === 'good' ? { ok: true } : { ok: false, error: 'BAD' }),
    requireOwnerAdmin_: () => (opts.staff ? { ok: false, error: 'OWNER_ONLY' } : null),
    param_: (e, k) => (e.parameter || {})[k],
    admGetSheet_: () => ({}),
    readOnlineOrderRows_: () => [['header']].concat(opts.rows || []),
    admNum_: (v) => Number(v) || 0,
    dayKeyFromCell_: (v) => String(v),
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null) }) },
    UrlFetchApp: { fetch: (url, o) => {
      calls.push({ url, auth: o.headers.Authorization });
      const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
      if (url.includes('debug_token')) return reply(200, { data: { is_valid: true, scopes: opts.scopes || ['pages_messaging', 'ads_read'] } });
      if (url.includes('me/adaccounts')) return reply(200, { data: opts.accounts || [{ account_id: '111', name: 'Muslim Abaya', currency: 'USD', account_status: 1 }, { account_id: '222', name: 'Off', currency: 'USD', account_status: 2 }] });
      if (url.includes('level=campaign')) return reply(200, { data: [{ campaign_name: 'Small', spend: '2' }, { campaign_name: 'Big', spend: '8', actions: [{ action_type: 'purchase', value: '3' }] }] });
      if (url.includes('/insights')) return reply(200, { data: [{ spend: '10.5', clicks: '40', ctr: '1.5', cpc: '0.26',
        actions: [{ action_type: 'link_click', value: '40' }, { action_type: 'purchase', value: '4' }, { action_type: 'omni_purchase', value: '5' }],
        action_values: [{ action_type: 'omni_purchase', value: '52.5' }], purchase_roas: [{ action_type: 'omni_purchase', value: '5' }] }] });
      return reply(404, {});
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, calls };
}
const ev = (p) => ({ parameter: Object.assign({ Token: 'good' }, p) });

test('reports ads with ads_read, only active accounts, campaigns sorted by spend, no token in output', () => {
  const h = setup();
  const r = h.ctx.adminMetaAdsReport_(ev({ Preset: 'last_7d' }));
  assert.equal(r.permission.ok, true);
  assert.equal(r.accounts.length, 1);
  assert.equal(r.accounts[0].total.spend, 10.5);
  assert.equal(r.accounts[0].total.purchases, 5, 'omni_purchase preferred over purchase');
  assert.equal(r.accounts[0].total.roas, 5);
  assert.equal(JSON.stringify(r.accounts[0].campaigns.map((c) => c.name)), '["Big","Small"]');
  assert.ok(h.calls.every((c) => c.auth === 'Bearer SYS_SECRET_TOKEN'));
  assert.ok(h.calls.some((c) => /act_111\/insights\?fields=.*date_preset=last_7d/.test(c.url)));
  assert.equal(JSON.stringify(r).includes('SYS_SECRET_TOKEN'), false);
});

test('without ads_read it stops after the permission check and lists the scopes it found', () => {
  const h = setup({ scopes: ['pages_messaging', 'pages_show_list'] });
  const r = h.ctx.adminMetaAdsReport_(ev({}));
  assert.equal(r.permission.ok, false);
  assert.equal(JSON.stringify(r.permission.scopes), '["pages_messaging","pages_show_list"]');
  assert.match(r.permission.message, /ads_read/);
  assert.equal(h.calls.length, 1);
});

test('owner only; ADS_ACCESS_TOKEN wins; ADS_ACCOUNT_IDS limits the accounts; bad preset falls back', () => {
  assert.equal(setup({ staff: true }).ctx.adminMetaAdsReport_(ev({})).error, 'OWNER_ONLY');
  const h = setup({ props: { ADS_ACCESS_TOKEN: 'OWN', ADS_ACCOUNT_IDS: 'act_222' } });
  const r = h.ctx.adminMetaAdsReport_(ev({ Preset: 'forever' }));
  assert.equal(r.preset, 'last_7d');
  assert.equal(r.permission.source, 'ADS_ACCESS_TOKEN');
  assert.equal(JSON.stringify(r.accounts.map((a) => a.id)), '["222"]');
  assert.ok(h.calls.every((c) => c.auth === 'Bearer OWN'));
});

test('site sales count the date range and leave out cancelled and fake orders', () => {
  const h = setup({ rows: [
    ['2026-12-01', '', '', '', '', '', '', 1000, 'A', 'Delivered', '', '', ''],
    ['2026-12-02', '', '', '', '', '', '', 500, 'B', 'Pending', '', '', ''],
    ['2026-12-02', '', '', '', '', '', '', 900, 'C', 'Cancelled', '', '', ''],
    ['2026-12-07', '', '', '', '', '', '', 700, 'D', 'Confirmed', '', '', ''],
  ] });
  const s = h.ctx.adsSiteSales_({ from: '2026-12-01', to: '2026-12-07' });
  assert.deepEqual([s.orders, s.revenue, s.delivered, s.deliveredRevenue, s.cancelled], [2, 1500, 1, 1000, 1]);
  const range = h.ctx.adsRange_('last_7d', new Date('2026-12-06T20:00:00Z')); // 02:00 on 7 Dec in Dhaka
  assert.deepEqual([range.from, range.to], ['2026-11-30', '2026-12-07']);
  assert.deepEqual(Object.assign({}, h.ctx.adsRange_('today', new Date('2026-12-06T20:00:00Z'))), { from: '2026-12-07', to: '2026-12-08' });
});

test('page totals: real ROAS needs a USD rate; BDT accounts need none', () => {
  const box = { module: { exports: {} } };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../admin-ads.js'), 'utf8'), box);
  const A = box.module.exports;
  const report = { site: { revenue: 24000 }, accounts: [
    { currency: 'USD', total: { spend: 10, purchases: 3, purchaseValue: 40, roas: 4 } },
    { currency: 'BDT', total: { spend: 800, purchases: 1, purchaseValue: 1600, roas: 2 } },
  ] };
  assert.equal(A.totals(report, '').realRoas, null);
  const t = A.totals(report, 120);
  assert.equal(t.spendBdt, 2000);
  assert.equal(t.realRoas, 12);
  assert.equal(t.purchases, 4);
  assert.equal(A.spendBdt(5, 'EUR', 120), null);
});

test('ads token box saves only a valid token with ads_read, never echoes it, and empty removes it', () => {
  const props = {};
  const mk = (scopes, valid = true) => {
    const ctx = {
      JSON, String, Number, Object, Array, Math, Date, encodeURIComponent,
      verifyAdminSession_: () => ({ ok: true }), requireOwnerAdmin_: () => null,
      param_: (e, k) => (e.parameter || {})[k],
      Utilities: { formatDate: () => '2027-01-01' },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
      UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: { is_valid: valid, scopes, expires_at: 0 } }) }) },
    };
    vm.createContext(ctx); vm.runInContext(src, ctx); return ctx;
  };
  const tok = 'EAA_new_ads_token_1234567890';
  let r = mk(['pages_messaging']).adminMetaAdsTokenSave_({ parameter: { AdsToken: tok } });
  assert.equal(r.error, 'NO_ADS_READ'); assert.equal(props.ADS_ACCESS_TOKEN, undefined);
  r = mk(['ads_read'], false).adminMetaAdsTokenSave_({ parameter: { AdsToken: tok } });
  assert.equal(r.error, 'TOKEN_INVALID');
  r = mk(['ads_read']).adminMetaAdsTokenSave_({ parameter: { AdsToken: tok } });
  assert.equal(r.ok, true); assert.equal(props.ADS_ACCESS_TOKEN, tok);
  assert.equal(JSON.stringify(r).includes(tok), false);
  r = mk(['ads_read']).adminMetaAdsTokenSave_({ parameter: { AdsToken: '' } });
  assert.equal(r.removed, true); assert.equal(props.ADS_ACCESS_TOKEN, undefined);
});
