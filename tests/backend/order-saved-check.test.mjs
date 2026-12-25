// A late Apps Script answer (Cloudflare stops background work 30 s after the response) no longer leaves a saved
// order "sending" for minutes: the Worker asks the script whether the order is in the sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { default: worker, orderOutcome } = await import(path.join(root, 'cloudflare-worker/worker.js'));
const code = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
const TARGET = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO/exec';
const PAIRS = [['RecordType', 'Order'], ['EventID', 'order_late_1'], ['Phone', '01712345678'], ['Name', 'Test'], ['Total', '100']];

let checkAnswer, sent;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (new URL(String(url)).hostname !== 'script.google.com') return new Response('{}');
  const type = opts.body.get('RecordType');
  sent.push(type);
  return new Response(type === 'OrderSavedCheck' ? checkAnswer : 'Success|MA-20261226-0002');
};
test.after(() => { globalThis.fetch = realFetch; });
test.beforeEach(() => { sent = []; });
const never = () => new Promise(() => {});

test('while waiting: "saved" settles the order; the order\'s own answer wins when it comes first', async () => {
  checkAnswer = '{"ok":true,"state":"saved","orderId":"MA-20261226-0001"}';
  assert.deepEqual(await orderOutcome(TARGET, PAIRS, never(), [5]), { kind: 'success', text: 'Success|MA-20261226-0001', orderId: 'MA-20261226-0001' });
  sent = [];
  assert.equal((await orderOutcome(TARGET, PAIRS, Promise.resolve({ kind: 'rejected', text: 'Error|x' }), [20])).kind, 'rejected');
  assert.deepEqual(sent, []);
});

test('while waiting: anything but "saved" keeps waiting for the real answer', async () => {
  for (const a of ['{"ok":true,"state":"working"}', '{"ok":true,"state":"none"}', '{"ok":false,"error":"UNKNOWN_TYPE"}', '<html>', '{"ok":true,"state":"saved","orderId":""}']) {
    checkAnswer = a;
    const late = new Promise((r) => setTimeout(() => r({ kind: 'rejected', text: 'Error|late' }), 60));
    assert.equal((await orderOutcome(TARGET, PAIRS, late, [5, 5])).text, 'Error|late', a);
  }
});

function cronEnv(ageMs, target = TARGET) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL DEFAULT 0, target TEXT NOT NULL, payload TEXT NOT NULL, name TEXT, phone TEXT, total TEXT, order_id TEXT, last_response TEXT)`);
  db.exec(fs.readFileSync(path.join(root, 'cloudflare-worker/schema-ip.sql'), 'utf8'));
  const t = Date.now() - ageMs;
  db.prepare("INSERT INTO order_inbox (event_id, created_at, updated_at, status, target, payload) VALUES ('order_late_1', ?, ?, 'sending', ?, ?)").run(t, t, target, JSON.stringify(PAIRS));
  const prep = (sql) => { let a = []; const api = { bind(...x) { a = x; return api; }, async first() { return db.prepare(sql).get(...a) || null; }, async all() { return { results: db.prepare(sql).all(...a) }; }, async run() { db.prepare(sql).run(...a); return {}; } }; return api; };
  return { IS_PREVIEW: '1', DB: { prepare: prep }, row: () => db.prepare('SELECT * FROM order_inbox').get() };
}
async function cron(env) { const p = []; await worker.scheduled({}, env, { waitUntil: (x) => p.push(Promise.resolve(x).catch(() => {})) }); await Promise.all(p); }

test('cron: an order that is already in the sheet is marked saved and not sent again', async () => {
  checkAnswer = '{"ok":true,"state":"saved","orderId":"MA-20261226-0001"}';
  const env = cronEnv(70000);
  await cron(env);
  assert.deepEqual([env.row().status, env.row().order_id], ['saved', 'MA-20261226-0001']);
  assert.deepEqual(sent, ['OrderSavedCheck']);
});

test('cron: an order that never arrived is sent at once; one still running or unclear waits for 5 minutes as before', async () => {
  checkAnswer = '{"ok":true,"state":"none"}';
  const lost = cronEnv(70000);
  await cron(lost);
  assert.deepEqual(sent, ['OrderSavedCheck', 'Order']);
  assert.deepEqual([lost.row().status, lost.row().order_id], ['saved', 'MA-20261226-0002']);
  for (const a of ['{"ok":true,"state":"working"}', '{"ok":false,"error":"UNKNOWN_TYPE"}']) {
    checkAnswer = a; sent = [];
    const busy = cronEnv(70000);
    await cron(busy);
    assert.equal(busy.row().status, 'sending');
    assert.deepEqual(sent, ['OrderSavedCheck']);
    const old = cronEnv(301000);
    await cron(old);
    assert.equal(old.row().status, 'saved');
  }
  sent = [];
  const fresh = cronEnv(20000);
  await cron(fresh);
  assert.deepEqual([fresh.row().status, sent], ['sending', []]);
});

test('Apps Script: working, saved and refused orders are told apart, and the check changes nothing', () => {
  const store = {};
  const cache = { get: (k) => store[k] || null, put: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; } };
  const ctx = { console: { error() {} }, CacheService: { getScriptCache: () => cache }, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    Utilities: { base64EncodeWebSafe: (s) => Buffer.from(String(s)).toString('base64url') } };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  Object.assign(ctx, { selfHealSteadfastBaseUrl_() {}, selfHealAutoCourierSetup_() {}, jsonOut_: (x) => x, ContentService: { MimeType: {}, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) } });
  const e = (type) => ({ parameter: { RecordType: type, EventID: 'order_late_1', Phone: '01712345678' } });
  const ask = () => JSON.parse(JSON.stringify(ctx.doPost(e('OrderSavedCheck'))));
  assert.deepEqual(ask(), { ok: true, state: 'none' });
  let during;
  ctx.handleOnlineOrderPost_ = (ev) => { during = ask(); ctx.rememberSavedOrderForEvent_('order_late_1', '01712345678', 'MA-20261226-0001'); return 'done'; };
  ctx.doPost(e('Order'));
  assert.deepEqual(during, { ok: true, state: 'working' });
  assert.deepEqual(ask(), { ok: true, state: 'saved', orderId: 'MA-20261226-0001' });
  for (const k of Object.keys(store)) delete store[k];
  ctx.handleOnlineOrderPost_ = () => { throw new Error('PRICE_CHANGED'); };
  ctx.doPost(e('Order'));
  assert.deepEqual(ask(), { ok: true, state: 'none' });
  assert.equal(ctx.doPost({ parameter: { RecordType: 'OrderSavedCheck', EventID: 'x', Phone: '1' } }).ok, false);
});
