// Views and cart adds per product per day, the TikTok settings, and who may read the numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const worker = (await import(path.join(root, 'cloudflare-worker/worker.js'))).default;
function makeD1() {
  const db = new DatabaseSync(':memory:');
  return { raw: db, prepare: (sql) => {
    let args = [];
    const api = { bind(...a) { args = a; return api; }, async first() { return db.prepare(sql).get(...args) || null; }, async all() { return { results: db.prepare(sql).all(...args) }; }, async run() { db.prepare(sql).run(...args); return { success: true }; } };
    return api;
  } };
}
const count = (DB, body, headers = {}) => worker.fetch(new Request('https://muslimabaya.com/_ma/count', { method: 'POST', headers: { Origin: 'https://muslimabaya.com', 'User-Agent': 'Mozilla/5.0', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), { DB }, {});
const asAdmin = async (answer, run) => { const real = globalThis.fetch; globalThis.fetch = async () => new Response(JSON.stringify(answer)); try { return await run(); } finally { globalThis.fetch = real; } };

test('counts add up per product; the table is made on first use; nothing about the visitor is kept', async () => {
  const DB = makeD1();
  for (const kind of ['view', 'view', 'cart']) assert.equal((await count(DB, { kind, id: 'ABY-1' })).status, 204);
  const rows = DB.raw.prepare('SELECT * FROM product_daily').all();
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['carts', 'day', 'product_id', 'views']);
  assert.deepEqual([rows[0].views, rows[0].carts], [2, 1]);
});

test('other sites, bots and malformed calls are not counted', async () => {
  const DB = makeD1();
  assert.equal((await count(DB, { kind: 'view', id: 'A' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await count(DB, { kind: 'buy', id: 'A' })).status, 400);
  assert.equal((await count(DB, { kind: 'view', id: '<b>' })).status, 400);
  assert.equal((await count(DB, 'nope')).status, 400);
  await count(DB, { kind: 'view', id: 'A' }, { 'User-Agent': 'Googlebot/2.1' });
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'product_daily'").get().n, 0);
});

test('the report needs an admin login, and staff need the reports permission', async () => {
  const DB = makeD1();
  await count(DB, { kind: 'view', id: 'ABY-1' });
  const read = (q = '') => worker.fetch(new Request('https://muslimabaya.com/_ma/admin/product-stats?token=t' + q), { DB }, {});
  assert.equal((await asAdmin({ ok: false, error: 'INVALID_TOKEN' }, () => read())).status, 401);
  assert.equal((await asAdmin({ ok: true, role: 'staff', staffRole: 'x', permissions: ['orders.view'] }, () => read())).status, 403);
  const ok = await (await asAdmin({ ok: true, role: 'admin' }, () => read())).json();
  assert.deepEqual(ok.products, { 'ABY-1': { views: 1, carts: 0 } });
  assert.match(ok.since, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual((await (await asAdmin({ ok: true, role: 'admin' }, () => read('&from=2999-01-01'))).json()).products, {});
});

test('a real TikTok pixel ID (letters and digits) can be saved', async () => {
  const DB = makeD1();
  DB.raw.exec('CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER, updated_by TEXT)');
  const save = (body) => asAdmin({ ok: true, role: 'admin' }, () => worker.fetch(new Request('https://muslimabaya.com/_ma/admin/settings', { method: 'POST', headers: { Origin: 'https://muslimabaya.com' }, body: JSON.stringify({ token: 't', ...body }) }), { DB }, {}));
  assert.equal((await save({ tiktok_pixel_id: 'D6FK9GBC77UC649NNCP0' })).status, 200);
  assert.equal((await save({ tiktok_pixel_id: '"><script>' })).status, 400);
});
