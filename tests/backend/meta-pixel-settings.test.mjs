// Meta Pixel Settings in the Worker: the on/off switch and the Conversions API token (encrypted in D1, never returned).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

const worker = (await import('../../cloudflare-worker/worker.js')).default;
const TOKEN = 'EAAB' + 'n'.repeat(90);
const SITE = 'https://muslimabaya.com';

function setup({ role = 'admin', metaAnswer = () => new Response('{"events_received":1}') } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '')");
  db.exec(`CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, created_at INTEGER, updated_at INTEGER, status TEXT, attempts INTEGER, next_at INTEGER, target TEXT, payload TEXT, name TEXT, phone TEXT, total TEXT, order_id TEXT, last_response TEXT)`);
  const stmt = (sql, a = []) => ({ bind: (...x) => stmt(sql, x), first: async () => db.prepare(sql).get(...a) || null, all: async () => ({ results: db.prepare(sql).all(...a) }), run: async () => { db.prepare(sql).run(...a); return {}; } });
  const env = { DB: { prepare: (sql) => stmt(sql) }, META_CAPI_TOKEN: 'server-token', TIKTOK_EAPI_TOKEN: 'tt', TRACKING_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const calls = [];
  const fetchStub = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push({ host: url.hostname, url: String(url), body: init && typeof init.body === 'string' ? init.body : '', headers: input instanceof Request ? input.headers : new Headers(init && init.headers) });
    if (url.hostname === 'graph.facebook.com') return metaAnswer();
    if (url.hostname === 'script.google.com') return new Response(JSON.stringify({ ok: true, role, email: 'owner@example.com' }));
    if (url.hostname === 'www.googletagmanager.com') return new Response('fbq("init","1141629002088045");');
    if (url.hostname === 'shop.muslimabaya.com') return new Response('Success|MA-1', { headers: { 'X-MA-Lead-Value': '1330' } });
    return new Response('{"code":0}');
  };
  const run = async (request) => {
    const real = globalThis.fetch, waits = [];
    globalThis.fetch = fetchStub;
    try { const res = await worker.fetch(request, env, { waitUntil: (p) => waits.push(p) }); const text = await res.text(); await Promise.all(waits); return { status: res.status, headers: res.headers, text }; }
    finally { globalThis.fetch = real; }
  };
  const save = async (body) => { const r = await run(new Request(SITE + '/_ma/admin/settings', { method: 'POST', body: JSON.stringify({ token: 'session', ...body }) })); return { status: r.status, text: r.text, ...JSON.parse(r.text) }; };
  const event = () => run(new Request(SITE + '/_ma/e', { method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify({ event_name: 'ViewContent', event_id: 'e1', tt_event_id: 't1', custom_data: { value: 10 } }) }));
  const to = (host) => calls.filter((c) => c.host === host);
  return { db, env, calls, run, save, event, to };
}

test('switch off: Meta gets nothing from the site, TikTok still does, and the pixel script never loads', async () => {
  const s = setup();
  await s.event();
  assert.equal(s.to('graph.facebook.com').length, 1);
  assert.ok(!(await s.run(new Request(SITE + '/gtm.js?id=GTM-X'))).text.startsWith('window.fbq='));
  assert.equal((await s.save({ meta_tracking: 'off' })).ok, true);
  s.calls.length = 0;
  await s.event();
  assert.equal(s.to('graph.facebook.com').length, 0);
  assert.equal(s.to('business-api.tiktok.com').length, 1);
  const gtm = (await s.run(new Request(SITE + '/gtm.js?id=GTM-X'))).text;
  const window = {};
  new Function('window', gtm.split('\n')[0])(window);
  assert.ok(window.fbq && window.fbq.getState(), 'the GTM pixel tag skips loading fbevents.js when this exists');
  assert.equal((await s.save({ meta_tracking: 'on' })).ok, true);
  await s.event();
  assert.equal(s.to('graph.facebook.com').length, 1);
  assert.equal((await s.save({ meta_tracking: 'maybe' })).error, 'INVALID_META_TRACKING');
});

test('token: checked with Meta, kept encrypted, used for events, never sent back', async () => {
  const s = setup();
  const r = await s.save({ meta_capi_token: TOKEN });
  assert.equal(r.ok, true);
  assert.ok(!r.text.includes(TOKEN));
  assert.equal(JSON.parse(s.to('graph.facebook.com')[0].body).test_event_code, 'TOKENCHECK');
  const stored = s.db.prepare("SELECT value FROM site_settings WHERE key = 'meta_capi_token'").get().value;
  assert.match(stored, /^v1\./);
  assert.ok(!stored.includes(TOKEN) && !r.text.includes(stored));
  s.calls.length = 0;
  await s.event();
  assert.ok(s.to('graph.facebook.com')[0].url.includes('access_token=' + TOKEN));
  const shown = await s.run(new Request(SITE + '/_ma/admin/settings?token=session'));
  assert.ok(!shown.text.includes(TOKEN) && !shown.text.includes(stored) && !shown.text.includes('server-token'));
  assert.equal(JSON.parse(shown.text).meta_capi_token_from_admin, true);
  s.db.exec("UPDATE site_settings SET value = 'v1.broken' WHERE key = 'meta_capi_token'");
  s.calls.length = 0;
  await s.event();
  assert.ok(s.to('graph.facebook.com')[0].url.includes('access_token=server-token'), 'an unreadable copy falls back to the server token');
});

test('token: refused by Meta, badly copied, or no encryption key = nothing saved', async () => {
  const s = setup({ metaAnswer: () => new Response(JSON.stringify({ error: { message: 'Malformed access token ' + TOKEN } }), { status: 400 }) });
  const refused = await s.save({ meta_capi_token: TOKEN });
  assert.deepEqual([refused.status, refused.error], [400, 'TOKEN_REFUSED']);
  assert.ok(!refused.text.includes(TOKEN));
  assert.equal((await s.save({ meta_capi_token: 'EAAB' })).error, 'INVALID_TOKEN_FORMAT');
  const k = setup(); delete k.env.TRACKING_ENCRYPTION_KEY;
  assert.equal((await k.save({ meta_capi_token: TOKEN })).error, 'TOKEN_ENCRYPTION_UNAVAILABLE');
  for (const x of [s, k]) assert.equal(x.db.prepare('SELECT COUNT(*) n FROM site_settings').get().n, 0);
});

test('only the owner may use the switch or change the token', async () => {
  const s = setup({ role: 'staff' });
  for (const body of [{ meta_tracking: 'off' }, { meta_capi_token: TOKEN }]) assert.deepEqual([(await s.save(body)).status, (await s.save(body)).error], [403, 'OWNER_ONLY']);
  assert.equal(s.to('graph.facebook.com').length, 0);
});

const order = () => new Request('https://shop.muslimabaya.com/api/order', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'UA', 'CF-Connecting-IP': '198.51.100.9', Cookie: 'ma_vid=abc' },
  body: new URLSearchParams({ Name: 'Test', Phone: '01712345678', Total: '99', EventID: 'shop_1', EventSourceUrl: 'https://shop.muslimabaya.com/?a=1' }) });

test('shop order: one Lead from the Worker with the checked value, and none while the switch is off', async () => {
  const s = setup();
  const r = await s.run(order());
  assert.equal(r.text, 'Success|MA-1');
  assert.equal(r.headers.get('X-MA-Lead-Value'), null);
  assert.equal(s.to('shop.muslimabaya.com')[0].headers.get('X-MA-Meta'), 'worker');
  const leads = s.to('graph.facebook.com').map((c) => JSON.parse(c.body).data[0]);
  assert.equal(leads.length, 1);
  assert.deepEqual([leads[0].event_name, leads[0].event_id, leads[0].custom_data.value], ['Lead', 'shop_1', 1330]);
  assert.ok(!JSON.stringify(leads).includes('1712345678'));
  const off = setup();
  await off.save({ meta_tracking: 'off' });
  assert.equal((await off.run(order())).text, 'Success|MA-1');
  assert.equal(off.to('graph.facebook.com').length, 0);
});
