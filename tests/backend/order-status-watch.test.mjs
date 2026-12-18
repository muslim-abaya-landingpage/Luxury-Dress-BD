// The Worker answers "Success" after 1.5 s while the Apps Script is still checking the order. These tests
// make sure a later rejection reaches the customer: /_ma/order-status reports it, and order-status-watch.js
// shows the notice (and stays quiet for saved orders).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workerSrc = fs.readFileSync(path.join(root, 'cloudflare-worker/worker.js'), 'utf8');

function loadStatusFn() {
  const start = workerSrc.indexOf('function orderStatusFromRow(row)');
  const end = workerSrc.indexOf('async function handleOrderStatus');
  assert.ok(start > 0 && end > start, 'orderStatusFromRow is in the Worker');
  const ctx = {};
  vm.runInNewContext(workerSrc.slice(start, end) + '\nthis.f = orderStatusFromRow;', ctx);
  return ctx.f;
}

test('worker routes /_ma/order-status', () => {
  assert.match(workerSrc, /path === '\/_ma\/order-status'/);
  assert.match(workerSrc, /SELECT status, last_response, order_id FROM order_inbox WHERE event_id = \?/);
});

test('order status mapping', () => {
  const f = loadStatusFn();
  assert.equal(f(null).state, 'unknown');
  assert.deepEqual(JSON.parse(JSON.stringify(f({ status: 'saved', order_id: 'MA-1' }))), { state: 'saved', orderId: 'MA-1' });
  assert.equal(f({ status: 'sending' }).state, 'pending');
  assert.equal(f({ status: 'retry', last_response: 'HTTP 500' }).state, 'pending');
  const rej = f({ status: 'needs_attention', last_response: 'Error|পণ্য, সাইজ বা দাম নতুন করে যাচাই প্রয়োজন। (INVALID_SIZE)' });
  assert.equal(rej.state, 'rejected');
  assert.equal(rej.message, 'পণ্য, সাইজ বা দাম নতুন করে যাচাই প্রয়োজন।');
  assert.equal(f({ status: 'needs_attention', last_response: 'Error|একই অর্ডার ইতিমধ্যে পাঠানো হয়েছে। (DUPLICATE_ORDER)' }).state, 'check');
  assert.equal(f({ status: 'failed', last_response: 'HTTP 502' }).state, 'check');
});

function runWatcher(answers) {
  const calls = [];
  let appended = null;
  const timers = [];
  const store = {};
  const ctx = {
    location: { reload() {} },
    sessionStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    document: {
      getElementById: () => appended,
      createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, remove() { appended = null; } }),
      body: { appendChild: (el) => { appended = el; } },
      addEventListener() {}
    },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    fetch: (url) => { calls.push(url); const a = answers.shift() || { state: 'saved' }; return Promise.resolve({ ok: true, json: () => Promise.resolve(a) }); },
    Date
  };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'order-status-watch.js'), 'utf8'), ctx);
  return { ctx, calls, timers, shown: () => appended };
}

async function drain(w, rounds) {
  for (let i = 0; i < rounds; i++) {
    const fn = w.timers.shift();
    if (!fn) break;
    fn();
    await new Promise((r) => setImmediate(r));
  }
}

test('watcher shows the notice when the order is rejected', async () => {
  const w = runWatcher([{ state: 'pending' }, { state: 'rejected', message: 'সাইজ যাচাই প্রয়োজন।' }]);
  w.ctx.maWatchOrder('order_1797626037057_2v40h9');
  await drain(w, 6);
  assert.equal(w.calls.length, 2);
  assert.match(w.calls[0], /^\/_ma\/order-status\?id=order_1797626037057_2v40h9$/);
  assert.ok(w.shown(), 'notice shown');
  assert.match(w.shown().innerHTML, /অর্ডারটি সেভ হয়নি/);
  assert.match(w.shown().innerHTML, /সাইজ যাচাই প্রয়োজন।/);
});

test('watcher stays quiet for a saved order and ignores bad ids', async () => {
  const w = runWatcher([{ state: 'pending' }, { state: 'saved', orderId: 'MA-1' }]);
  w.ctx.maWatchOrder('order_1797626037057_2v40h9');
  w.ctx.maWatchOrder('bad id');
  await drain(w, 6);
  assert.equal(w.calls.length, 2);
  assert.equal(w.shown(), null);
});

test('popup and checkout page start the watcher', () => {
  const popup = fs.readFileSync(path.join(root, 'checkout-popup.js'), 'utf8');
  assert.match(popup, /onSuccess\(v, oid\);\s*watchOrderOutcome\(state\.eventId\);/);
  const checkout = fs.readFileSync(path.join(root, 'checkout.html'), 'utf8');
  assert.match(checkout, /sessionStorage\.setItem\('ma_watch_order', eventId \+ '\|' \+ Date\.now\(\)\)/);
  const thanks = fs.readFileSync(path.join(root, 'thank-you.html'), 'utf8');
  assert.match(thanks, /order-status-watch\.js/);
});
