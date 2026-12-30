// Many orders at the same moment: none is lost, refused, doubled or written over another.
// The real order intake (Code.gs) runs here against a pretend sheet whose writes, like Google's, are only seen by
// other runs after flush(); the real Worker queue runs against SQLite.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const code = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
const { default: worker } = await import(path.join(root, 'cloudflare-worker/worker.js'));
const TARGET = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO/exec';
const COL_ID = 9, COL_EVENT = 38;

function google() {
  const g = { rows: [Array(46).fill('h')], cache: {}, lockFree: true, onRelease: null, failFlush: 0 };
  g.saved = () => g.rows.slice(1).filter((r) => r[1]);
  // One script run = one context with its own unsent writes.
  g.run = (order, tweak) => {
    let pending = [];
    const flush = () => { if (g.failFlush > 0) { g.failFlush--; pending = []; throw new Error('Service Spreadsheets failed while accessing document'); }
      for (const [r, c, v] of pending) { while (g.rows.length < r) g.rows.push(Array(46).fill('')); g.rows[r - 1][c - 1] = v; } pending = []; };
    const peek = (r, c) => { for (let i = pending.length - 1; i >= 0; i--) if (pending[i][0] === r && pending[i][1] === c) return pending[i][2]; return g.rows[r - 1]?.[c - 1] ?? ''; };
    const range = (r, c, h = 1, w = 1) => new Proxy({
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => peek(r + i, c + j))),
      getValue: () => peek(r, c),
      setValues(v) { v.forEach((row, i) => row.forEach((x, j) => pending.push([r + i, c + j, x]))); return this; },
      setValue(v) { pending.push([r, c, v]); return this; },
      clearContent() { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) pending.push([r + i, c + j, '']); return this; }
    }, { get: (t, k) => t[k] || function () { return this; } });
    const sheet = { getLastRow: () => Math.max(g.rows.length, ...pending.map((p) => p[0])), getLastColumn: () => 46, getRange: range };
    const cache = { get: (k) => g.cache[k] || null, put: (k, v) => { g.cache[k] = v; }, remove: (k) => { delete g.cache[k]; } };
    const ctx = {
      console: { error() {}, log() {} },
      CacheService: { getScriptCache: () => cache },
      PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) },
      LockService: { getScriptLock: () => ({
        waitLock() { if (!g.lockFree) throw new Error('Lock timeout: another process was holding the lock for too long.'); },
        tryLock: () => true, releaseLock() { const f = g.onRelease; g.onRelease = null; if (f) f(); } }) },
      SpreadsheetApp: { flush, getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, getActiveSheet: () => sheet }) },
      Utilities: { base64EncodeWebSafe: (s) => Buffer.from(String(s)).toString('base64url'), formatDate: () => '31-12-2026 04:00:00', sleep() {} },
      ContentService: { MimeType: {}, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) }
    };
    vm.createContext(ctx);
    vm.runInContext(code, ctx);
    for (const name of Object.keys(ctx)) if (/^(ensure|setup|selfHeal|format|append(AutoCourier)|setOrderProduct|maybeAuto|markCart|smsOrder|flagNew|saveOnlineOrderT)/.test(name)) ctx[name] = () => '';
    Object.assign(ctx, {
      onlineOrderHasSizeColumn_: () => false, onlineOrderColumn_: (_s, c) => c,
      validateOrderInput_: (e) => ({ name: e.parameter.Name, phone: e.parameter.Phone, address: 'Test road, Dhaka', qty: 1, total: 1000, design: 'Abaya', cartItems: [{ id: 'A', qty: 1, price: 1000 }], slotItems: [] }),
      assertLiveStockAvailable_() {}, isPhoneBlocked_: () => false, opsDeliveryCharge_: () => 0, opsAllVirtual_: () => false,
      opsVerifiedPricing_: () => ({ subtotal: 1000, couponDiscountVal: 0, catalogOk: true, hasItems: true, unverifiedIds: [] }),
      orderAdvancePlan_: () => ({ plan: 'cod', advance: 0 }), untrackedStockVariantLabels_: () => [], ensureStockVariantsSheet_: () => sheet,
      reserveStockForOrderItems_: () => 0, releaseStockForOrderItems_() {}, smsOrderReceived_() {}
    });
    if (tweak) tweak(ctx);
    const answer = ctx.doPost({ parameter: order }).t;
    flush();
    return answer;
  };
  return g;
}
const order = (n) => ({ RecordType: 'Order', EventID: 'order_179' + String(1000000000 + n) + '_x' + n, Name: 'Customer ' + n, Phone: '017' + String(10000000 + n), Total: '1000' });
const ids = (g) => g.saved().map((r) => r[COL_ID - 1]);

test('two orders at the same moment take two rows', () => {
  const g = google();
  let second;
  g.onRelease = () => { second = g.run(order(2)); }; // starts the instant the first one lets go of the lock
  assert.match(g.run(order(1)), /^Success\|MA-/);
  assert.match(second, /^Success\|MA-/);
  assert.deepEqual(g.saved().map((r) => r[1]).sort(), ['Customer 1', 'Customer 2']);
});

test('sheet busy: the order is asked to come again, and then it is saved, not called a duplicate', () => {
  const g = google();
  g.lockFree = false;
  for (let i = 0; i < 8; i++) assert.match(g.run(order(1)), /^Busy\|/); // more tries than the 6 orders a phone may place
  assert.equal(g.saved().length, 0);
  g.lockFree = true;
  assert.match(g.run(order(1)), /^Success\|MA-/);
  assert.equal(g.saved().length, 1);
});

test('Google fails while writing: nothing half-written stays, the next try saves it', () => {
  const g = google();
  g.failFlush = 1;
  assert.match(g.run(order(1)), /^Busy\|/);
  assert.match(g.run(order(1)), /^Success\|MA-/);
  assert.equal(g.saved().length, 1);
});

test('the row is written but a later step breaks: the next try gives the same order number', () => {
  const g = google();
  assert.match(g.run(order(1), (ctx) => { ctx.setupOrderStatusDropdown_ = () => { throw new TypeError('x is not a function'); }; }), /^Busy\|/);
  assert.equal(g.run(order(1)), 'Success|' + ids(g)[0]);
  assert.equal(g.saved().length, 1);
});

test('the same order sent twice at once, or again after Google emptied its cache, stays one row', () => {
  const g = google();
  let twin;
  const first = g.run(order(1), (ctx) => {
    const lock = ctx.LockService.getScriptLock();
    ctx.LockService = { getScriptLock: () => ({ ...lock, waitLock() { if (!twin) twin = g.run(order(1)); } }) };
  });
  assert.equal(first, twin);
  g.cache = {};
  assert.equal(g.run(order(1)), first);
  assert.equal(g.saved().length, 1);
  assert.equal(g.saved()[0][COL_EVENT - 1], order(1).EventID);
});

test('real refusals and real duplicates are still refused', () => {
  for (const codeName of ['OUT_OF_STOCK:Abaya', 'PRICE_CHANGED', 'ORDER_BLOCKED', 'INVALID_PHONE', 'UNKNOWN_PRODUCT', 'VARIATION_UNAVAILABLE', 'EXPIRED', 'SPAM', 'CATALOG_PRICE_INVALID']) {
    assert.match(google().run(order(1), (ctx) => { ctx.assertLiveStockAvailable_ = () => { throw new Error(codeName); }; }), /^Error\|/, codeName);
  }
  for (const problem of ['CATALOG_UNAVAILABLE', 'CATALOG_OUTDATED', 'Exception: Service invoked too many times', 'Lock timeout: x']) {
    assert.match(google().run(order(1), (ctx) => { ctx.assertLiveStockAvailable_ = () => { throw new Error(problem); }; }), /^Busy\|/, problem);
  }
  const g = google();
  g.run(order(1));
  assert.match(g.run({ ...order(1), EventID: 'order_1799999999999_other' }), /^Error\|.*DUPLICATE_ORDER/);
  assert.equal(g.saved().length, 1);
});

function workerEnv(n) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE order_inbox (event_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL DEFAULT 0, target TEXT NOT NULL, payload TEXT NOT NULL, name TEXT, phone TEXT, total TEXT, order_id TEXT, last_response TEXT)`);
  db.exec(fs.readFileSync(path.join(root, 'cloudflare-worker/schema-ip.sql'), 'utf8'));
  const t = Date.now() - 1000;
  for (let i = 1; i <= n; i++) db.prepare("INSERT INTO order_inbox (event_id, created_at, updated_at, status, attempts, target, payload) VALUES (?, ?, ?, 'retry', 1, ?, ?)").run(order(i).EventID, t + i, t, TARGET, JSON.stringify(Object.entries(order(i))));
  const prep = (sql) => { let a = []; const api = { bind(...x) { a = x; return api; }, async first() { return db.prepare(sql).get(...a) || null; }, async all() { return { results: db.prepare(sql).all(...a) }; }, async run() { db.prepare(sql).run(...a); return {}; } }; return api; };
  return { IS_PREVIEW: '1', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', DB: { prepare: prep }, db };
}
async function cron(env) { const p = []; await worker.scheduled({}, env, { waitUntil: (x) => p.push(Promise.resolve(x).catch(() => {})) }); await Promise.all(p); }
async function withNet(script, fn) {
  const real = globalThis.fetch, tg = [];
  globalThis.fetch = async (url, opts) => {
    const host = new URL(String(url)).hostname;
    if (host === 'script.google.com') { await new Promise((r) => setTimeout(r, 2)); return new Response(script(Object.fromEntries(opts.body.entries()))); }
    if (host === 'api.telegram.org' && String(url).includes('/sendMessage')) tg.push(JSON.parse(opts.body).text);
    return new Response('{}');
  };
  try { await fn(tg); } finally { globalThis.fetch = real; }
}

test('50 queued orders, two queue runs at the same time, a sheet that is busy now and then: all 50 saved once', async () => {
  const g = google(), env = workerEnv(50);
  let calls = 0;
  await withNet((o) => { g.lockFree = ++calls % 3 !== 0; return g.run(o); }, async (tg) => {
    for (let i = 0; i < 20; i++) {
      env.db.exec("UPDATE order_inbox SET next_at = 0 WHERE status = 'retry'"); // time passes
      await Promise.all([cron(env), cron(env)]);
    }
    assert.equal(env.db.prepare("SELECT COUNT(*) n FROM order_inbox WHERE status = 'saved'").get().n, 50);
    assert.equal(g.saved().length, 50);
    assert.equal(new Set(ids(g)).size, 50);
    assert.deepEqual(tg.filter((x) => /ঢোকেনি|মিলিয়ে/.test(x)), []);
  });
});

test('two queue runs at the same time send an order once', async () => {
  const env = workerEnv(3), sent = [];
  await withNet((o) => { sent.push(o.EventID); return 'Success|MA-20261231-0001'; }, async () => { await Promise.all([cron(env), cron(env)]); });
  assert.equal(sent.length, 3);
});

test('an order that keeps failing: the owner hears of it once early, and again when the tries are used up', async () => {
  const env = workerEnv(1);
  await withNet(() => 'Busy|x', async (tg) => {
    for (let i = 0; i < 12; i++) { env.db.exec('UPDATE order_inbox SET next_at = 0'); await cron(env); }
    assert.equal(tg.filter((x) => /দেরি হচ্ছে/.test(x)).length, 1);
    assert.equal(tg.length, 2);
    assert.equal(env.db.prepare('SELECT status FROM order_inbox').get().status, 'needs_attention');
  });
});
