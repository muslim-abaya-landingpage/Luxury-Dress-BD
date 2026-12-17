// Website orders: when the Apps Script is slow, the Worker answers "Success|MA-…" after FAST_ORDER_WAIT_MS and
// finishes forwarding in the background (cloudflare-worker/worker.js settleBackgroundOrder).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const worker = (await import(path.join(root, 'cloudflare-worker/worker.js'))).default;
const INBOX_SQL = `CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, target TEXT NOT NULL,
  payload TEXT NOT NULL, name TEXT, phone TEXT, total TEXT, order_id TEXT, last_response TEXT)`;
function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(INBOX_SQL);
  db.exec(fs.readFileSync(path.join(root, 'cloudflare-worker/schema-ip.sql'), 'utf8'));
  const prep = (sql) => { let a = []; const api = { bind(...x) { a = x.map((v) => (v === undefined ? null : v)); return api; },
    async first() { return db.prepare(sql).get(...a) || null; }, async all() { return { results: db.prepare(sql).all(...a) }; },
    async run() { db.prepare(sql).run(...a); return { success: true }; } }; return api; };
  return { prepare: prep, raw: db };
}
const TARGET = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO/exec';
function orderRequest(eventId) {
  const fd = new FormData();
  [['RecordType', 'Order'], ['EventID', eventId], ['Name', 'Test Buyer'], ['Phone', '01712345678'], ['Total', '1650'], ['_ma_target', TARGET]].forEach(([k, v]) => fd.append(k, v));
  const req = new Request('https://muslimabaya.com/_ma/order', { method: 'POST', body: fd, headers: { Origin: 'https://muslimabaya.com', 'CF-Connecting-IP': '103.4.5.6', 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) Chrome/130 Mobile' } });
  Object.defineProperty(req, 'cf', { value: { country: 'BD', asn: 24389, asOrganization: 'Grameenphone' } });
  return req;
}
let reply = 'Success|MA-20261217-0001', delayMs = 0, lastScriptBody = '';
const alerts = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const host = new URL(String(url)).hostname;
  if (host === 'script.google.com') { lastScriptBody = opts && opts.body; await new Promise((r) => setTimeout(r, delayMs)); return new Response(reply, { status: 200 }); }
  if (host === 'api.telegram.org') { alerts.push(String(opts && opts.body)); return new Response('{}'); }
  return new Response('{}');
};
test.after(() => { globalThis.fetch = realFetch; });
const env = () => ({ DB: makeD1(), TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' });
const ctx = () => { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; };
const row = (e, id) => e.DB.raw.prepare('SELECT * FROM order_inbox WHERE event_id = ?').get(id);

test('a quick Apps Script answer is passed through as before', async () => {
  delayMs = 0; reply = 'Success|MA-20261217-0001';
  const e = env(), c = ctx();
  const r = await worker.fetch(orderRequest('order_fast_1'), e, c); await c.done();
  assert.equal(await r.text(), 'Success|MA-20261217-0001');
  assert.equal(row(e, 'order_fast_1').status, 'saved');
});

test('a slow Apps Script: customer gets Success in about 1.5 s, the order is saved in the background', async () => {
  delayMs = 2600; reply = 'Success|MA-20261217-0002';
  const e = env(), c = ctx();
  const t0 = Date.now();
  const r = await worker.fetch(orderRequest('order_slow_2'), e, c);
  const took = Date.now() - t0;
  assert.ok(took < 2400, 'answered in ' + took + ' ms');
  assert.equal(r.headers.get('X-MA-Queued'), '1');
  const shown = (await r.text()).replace(/^Success\|/, '');
  // The customer sees an ID in the sheet's own format, and the Apps Script is asked to save the order under it.
  assert.match(shown, /^MA-\d{8}-\d{4}$/);
  assert.equal((typeof lastScriptBody.get === 'function' ? lastScriptBody : new URLSearchParams(String(lastScriptBody))).get('PreferredOrderId'), shown);
  assert.equal(row(e, 'order_slow_2').status, 'sending');
  await c.done();
  assert.equal(row(e, 'order_slow_2').status, 'saved');
  assert.equal(row(e, 'order_slow_2').order_id, 'MA-20261217-0002');
});

test('a slow rejection after "Success" becomes needs_attention with an alert to call the customer', async () => {
  delayMs = 2600; reply = 'Error|দুঃখিত, এই পণ্যটি স্টকে নেই।';
  alerts.length = 0;
  const e = env(), c = ctx();
  const r = await worker.fetch(orderRequest('order_slow_3'), e, c);
  assert.match(await r.text(), /^Success\|MA-/);
  await c.done();
  assert.equal(row(e, 'order_slow_3').status, 'needs_attention');
  assert.ok(alerts.some((a) => /ফোন করুন/.test(a)), 'owner alerted');
});

test('the shown order ID is the same for every retry of one order, and uses the Dhaka date of the EventID', async () => {
  delayMs = 2600; reply = 'Success|MA-20261217-0009';
  const id = 'order_1797509636472_ac24rz'; // 2026-12-17 11:33 UTC = 17:33 Dhaka
  const a = await (await worker.fetch(orderRequest(id), env(), ctx())).text();
  const b = await (await worker.fetch(orderRequest(id), env(), ctx())).text();
  assert.equal(a, b);
  assert.match(a, /^Success\|MA-20261217-\d{4}$/);
});
