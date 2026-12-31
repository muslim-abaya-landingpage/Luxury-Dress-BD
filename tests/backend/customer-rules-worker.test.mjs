// Customer payment rule in the Worker: the D1 copy, what the browser is told, and the TrxID hand-over.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { rulePhone, advanceFor, syncCustomerRules, handleAdvanceStatus, handleAdvanceClaim } from '../../cloudflare-worker/customer-rules.js';

const API = 'https://sheet.test/exec';
function makeEnv() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER, updated_by TEXT); CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, status TEXT, order_id TEXT, payload TEXT, phone TEXT, total TEXT)');
  const prepare = (sql) => {
    let args = [];
    const api = {
      bind(...a) { args = a; return api; },
      async first() { return db.prepare(sql).get(...args) || null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; }
    };
    return api;
  };
  return { TELEGRAM_BOT_TOKEN: 'bot', DB: { raw: db, prepare, batch: async (list) => { for (const s of list) await s.run(); } } };
}
const answer = (rows, on = true) => async () => ({ json: async () => ({ ok: true, on, dhaka: 80, outside: 150, rows }) });
const addOrder = (env, id, phone, more = {}) => env.DB.raw.prepare('INSERT INTO order_inbox VALUES (?, ?, ?, ?, ?, ?)')
  .run(id, more.status || 'saved', 'MA-1', JSON.stringify({ pairs: [['District', more.district || 'ঢাকা'], ['PaymentPlanChecked', more.plan || 'cod']] }), phone, '1250');
const status = async (env, id) => (await handleAdvanceStatus(env, new URL('https://muslimabaya.com/_ma/advance?event=' + id))).json();

test('the same number in every format', () => {
  for (const p of ['01712345678', '+8801712345678', '8801712345678', '008801712345678', '1712345678', '০১৭১২৩৪৫৬৭৮']) assert.equal(rulePhone(p), '01712345678');
  assert.equal(rulePhone('01212345678'), '');
});

test('sync: signed request, whole list replaced, then answers for new, known and risky numbers', async () => {
  const env = makeEnv(); let sent;
  const f = async (url, o) => { sent = o.body; return answer([['01712345678', 'cod'], ['01812345678', 'review'], ['01612345678', 'advance'], ['bad', 'cod']])(); };
  assert.equal(await syncCustomerRules(env, API, { fetch: f }), 'synced');
  assert.equal(sent.get('Signature'), 'sha256=' + crypto.createHmac('sha256', 'bot').update('customer-rules|' + sent.get('Payload')).digest('hex'));
  assert.equal((await advanceFor(env, '+8801712345678')).advance, false);
  assert.equal((await advanceFor(env, '01812345678')).advance, false, 'a risky customer is not told anything');
  assert.equal((await advanceFor(env, '01612345678')).advance, true);
  assert.deepEqual(await advanceFor(env, '01912345678'), { advance: true, dhaka: 80, outside: 150 });
  assert.equal(await syncCustomerRules(env, API, { fetch: f }), 'fresh');
  await syncCustomerRules(env, API, { fetch: answer([]), now: Date.now() + 3600000 });
  assert.equal((await advanceFor(env, '01712345678')).advance, true);
});

test('an unchanged list is not written again', async () => {
  const env = makeEnv(), rows = [['01712345678', 'cod'], ['01812345678', 'review']];
  await syncCustomerRules(env, API, { fetch: answer(rows) });
  let writes = 0; const prepare = env.DB.prepare;
  env.DB.prepare = (sql) => { if (/customer_rules/.test(sql) && /^(DELETE|INSERT)/.test(sql)) writes++; return prepare(sql); };
  await syncCustomerRules(env, API, { fetch: answer(rows.slice().reverse()), now: Date.now() + 3600000 });
  assert.equal(writes, 0);
  await syncCustomerRules(env, API, { fetch: answer(rows.slice(1)), now: Date.now() + 7200000 });
  assert.equal(writes, 2);
});

test('switched off, old or failed copy: nobody is asked for money', async () => {
  const env = makeEnv();
  assert.equal((await advanceFor(env, '01912345678')).advance, false);
  await syncCustomerRules(env, API, { fetch: answer([]) });
  assert.equal((await advanceFor(env, '01912345678', Date.now() + 7 * 3600000)).advance, false);
  await assert.rejects(syncCustomerRules(env, API, { now: Date.now() + 3600000, fetch: async () => ({ json: async () => ({ ok: false, error: 'FORBIDDEN' }) }) }));
  assert.equal((await advanceFor(env, '01912345678')).advance, true, 'a failed refresh keeps the last copy');
  await syncCustomerRules(env, API, { fetch: answer([], false), now: Date.now() + 3600000 });
  assert.equal((await advanceFor(env, '01912345678')).advance, false);
});

test('after ordering: amount by zone, nothing for a paid plan, a rejected or an unknown order', async () => {
  const env = makeEnv();
  await syncCustomerRules(env, API, { fetch: answer([['01712345678', 'cod']]) });
  addOrder(env, 'e1', '01912345678'); addOrder(env, 'e2', '01912345678', { district: 'ঢাকার বাইরে' });
  addOrder(env, 'e3', '01912345678', { plan: 'percent' }); addOrder(env, 'e4', '01912345678', { status: 'rejected' }); addOrder(env, 'e5', '8801712345678');
  assert.deepEqual(await status(env, 'e1'), { ok: true, required: true, amount: 80, orderId: 'MA-1', claimed: false, refused: false });
  assert.equal((await status(env, 'e2')).amount, 150);
  for (const id of ['e3', 'e4', 'e5', 'nope', "x' OR 1=1"]) assert.equal((await status(env, encodeURIComponent(id))).required, false);
});

test('after ordering the sheet decides: first "looking", then its answer; no answer keeps the advance', async () => {
  const env = makeEnv(); addOrder(env, 'e1', '01912345678');
  await syncCustomerRules(env, API, { fetch: answer([]) });
  const ask = async (more, states) => {
    let n = 0, sent = [];
    const f = async (u, o) => { sent.push(JSON.parse(o.body.get('Payload'))); const s = states[Math.min(n++, states.length - 1)]; if (s === 'down') throw new Error('down'); return { json: async () => ({ ok: true, state: s, amount: s === 'DUE' ? 60 : 0 }) }; };
    const r = await (await handleAdvanceStatus(env, new URL('https://muslimabaya.com/_ma/advance?event=e1' + more), API, { fetch: f, pauseMs: 1 })).json();
    return { r, n, sent };
  };
  const first = await ask('', ['DUE']);
  assert.deepEqual([first.r, first.n], [{ ok: true, required: false, checking: true }, 0]);
  const good = await ask('&wait=1', ['PENDING', 'COURIER_OK']);
  assert.deepEqual([good.r, good.n, good.sent[0].eventId, good.sent[0].phone], [{ ok: true, required: false }, 2, 'e1', '01912345678']);
  assert.equal((await ask('&wait=1', ['DUE'])).r.amount, 60);
  assert.equal((await ask('&wait=1', ['WAIVED'])).r.required, false);
  for (const s of ['down', 'PENDING']) { const x = await ask('&wait=1', [s]); assert.deepEqual([x.r.required, x.r.amount, x.n], [true, 80, 4]); }
});

test('TrxID: checked, stored once, sent again by the cron until the sheet has the order', async () => {
  const env = makeEnv(); addOrder(env, 'e1', '01912345678');
  await syncCustomerRules(env, API, { fetch: answer([]) });
  const jobs = []; const ctx = { waitUntil: (p) => jobs.push(p) }; let calls = 0;
  const post = (b, origin = 'https://muslimabaya.com') => handleAdvanceClaim(new Request('https://muslimabaya.com/_ma/advance/claim', { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams(b).toString() }), env, ctx, API, { fetch: async () => { calls++; return { json: async () => ({ ok: false, error: 'NOT_FOUND' }) }; } });
  assert.equal((await post({ EventID: 'e1', Trx: '12' })).status, 400);
  assert.equal((await post({ EventID: 'e1', Trx: '01712345678' })).status, 400, 'a phone number is not a TrxID');
  assert.equal((await post({ EventID: 'zzz', Trx: '9ABC12XYZ' })).status, 404);
  assert.equal((await post({ EventID: 'e1', Trx: '9ABC12XYZ' }, 'https://evil.example')).status, 403);
  assert.equal((await post({ EventID: 'e1', Trx: '9abc 12xyz' })).status, 200);
  assert.equal((await post({ EventID: 'e1', Trx: 'OTHER12345' })).status, 200);
  await Promise.all(jobs);
  assert.equal(calls, 1);
  assert.deepEqual({ ...env.DB.raw.prepare('SELECT trx, method, sent FROM advance_claims').get() }, { trx: '9ABC12XYZ', method: 'bKash', sent: 0 });
  assert.equal((await status(env, 'e1')).claimed, true);
  await syncCustomerRules(env, API, { fetch: async () => ({ json: async () => ({ ok: true }) }) });
  assert.equal(env.DB.raw.prepare('SELECT sent FROM advance_claims').get().sent, 1);
});

test('a used TrxID is refused, a rejected payment opens the form again, and a slow sheet never blocks the customer', async () => {
  const env = makeEnv(); for (const id of ['e1', 'e2']) addOrder(env, id, '01912345678');
  // The table as it already exists on the live site.
  env.DB.raw.exec('CREATE TABLE advance_claims (event_id TEXT PRIMARY KEY, phone TEXT NOT NULL, method TEXT NOT NULL, trx TEXT NOT NULL, created_at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0)');
  await syncCustomerRules(env, API, { fetch: answer([]) });
  let sheet = async () => ({ json: async () => ({ ok: true }) });
  const post = (id, trx, opt) => handleAdvanceClaim(new Request('https://muslimabaya.com/_ma/advance/claim', { method: 'POST', body: new URLSearchParams({ EventID: id, Trx: trx }).toString() }), env, { waitUntil() {} }, API, { fetch: () => sheet(), ...opt });
  assert.equal((await post('e1', '9ABC12XYZ')).status, 200);
  const dup = await post('e2', '9ABC12XYZ');
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error, 'TRX_USED');
  // Used on an order that only the sheet knows.
  sheet = async () => ({ json: async () => ({ ok: false, error: 'TRX_USED' }) });
  assert.equal((await post('e2', 'OLD12345X')).status, 409);
  assert.deepEqual([(await status(env, 'e2')).claimed, (await status(env, 'e2')).refused], [false, true]);
  // The owner rejects e1: the form opens again for another TrxID only.
  const rejected = async () => ({ json: async () => ({ ok: true, on: true, dhaka: 80, outside: 150, rows: [], rejected: ['e1'] }) });
  await syncCustomerRules(env, API, { fetch: rejected, now: Date.now() + 3600000 });
  assert.equal((await status(env, 'e1')).refused, true);
  assert.equal((await post('e1', '9ABC12XYZ')).status, 409);
  sheet = () => new Promise(() => {});
  assert.equal((await post('e1', 'NEW12345X', { waitMs: 10 })).status, 200);
  assert.equal((await status(env, 'e1')).claimed, true);
});
