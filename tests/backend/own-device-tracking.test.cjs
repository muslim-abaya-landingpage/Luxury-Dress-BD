// The owner's own device (admin login, or ?notrack=1) sends no Meta/TikTok/GTM events,
// unless 60-minute test tracking is on. Real visitors are unaffected.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const cartSrc = fs.readFileSync(path.join(root, 'cart-utils.js'), 'utf8');

function run({ store = {}, search = '', host = 'muslimabaya.com' } = {}) {
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const win = {
    location: { hostname: host, search, href: 'https://' + host + '/' + search },
    localStorage: ls, sessionStorage: ls, dataLayer: [],
    addEventListener() {}, setTimeout() {},
  };
  win.window = win;
  const ctx = Object.assign(win, { URLSearchParams, JSON, Date, Math, console, document: { cookie: '', readyState: 'loading', getElementById: () => null, addEventListener() {}, createElement: () => ({}), getElementsByTagName: () => [], head: { appendChild() {} } } });
  vm.createContext(ctx);
  vm.runInContext(cartSrc, ctx);
  return { win: ctx, store };
}

const adminSession = JSON.stringify({ token: 't', role: 'admin', expires: Date.now() + 3600e3 });

test('a normal visitor is tracked', () => {
  const { win } = run();
  win.pushTrackingEvent('InitiateCheckout', { value: 1 });
  assert.equal(win.dataLayer.filter((e) => e.event === 'InitiateCheckout').length, 1);
  assert.equal(win.MaTrackGuard.blocked(), false);
});

test('a browser with admin login is not tracked and is remembered as own device', () => {
  const { win, store } = run({ store: { ma_admin_session: adminSession } });
  win.pushTrackingEvent('InitiateCheckout', { value: 1 });
  win.pushPurchaseCompleteEvent({ transaction_id: 'x1' });
  assert.equal(win.dataLayer.length, 0);
  assert.equal(store.ma_internal_device, '1');
});

test('own device stays untracked after logout', () => {
  const { win } = run({ store: { ma_internal_device: '1' } });
  win.pushTrackingEvent('AddToCart', {});
  assert.equal(win.dataLayer.length, 0);
});

test('test switch turns tracking on for 60 minutes, then it is off again', () => {
  const { win, store } = run({ store: { ma_internal_device: '1' } });
  win.MaTrackGuard.startTest();
  const until = Number(store.ma_track_test_until);
  assert.ok(until - Date.now() > 59 * 60e3 && until - Date.now() <= 60 * 60e3);
  win.pushTrackingEvent('AddToCart', {});
  assert.equal(win.dataLayer.length, 1);
  store.ma_track_test_until = String(Date.now() - 1);
  win.pushTrackingEvent('AddToCart', {});
  assert.equal(win.dataLayer.length, 1, 'expired test time blocks events again');
});

test('URL switches: ?notrack=1 marks, ?track=1 tests, ?testorder=1 blocks even during test tracking', () => {
  assert.equal(run({ search: '?notrack=1' }).win.MaTrackGuard.blocked(), true);\n  assert.equal(run({ search: '?testorder=1' }).win.MaTrackGuard.testOrderMode(), false, 'test order mode is owner-device only');
  assert.equal(run({ store: { ma_internal_device: '1' }, search: '?track=1' }).win.MaTrackGuard.blocked(), false);
  const testOrder = run({ store: { ma_internal_device: '1', ma_track_test_until: String(Date.now() + 60e3) }, search: '?testorder=1' });
  assert.equal(testOrder.win.MaTrackGuard.testOrderMode(), true);
  assert.equal(testOrder.win.MaTrackGuard.blocked(), true);
  testOrder.win.pushPurchaseCompleteEvent({ transaction_id: 'test-order-1' });
  assert.equal(testOrder.win.dataLayer.length, 0, 'test order must not push a browser purchase');
  const r = run({ store: { ma_internal_device: '1', ma_track_test_until: '9' }, search: '?notrack=0' });
  assert.equal(r.win.MaTrackGuard.blocked(), false);
  assert.equal(r.store.ma_internal_device, undefined);
});

test('checkout page inline GTM loader honours the same rule', () => {
  const html = fs.readFileSync(path.join(root, 'checkout.html'), 'utf8');
  const m = html.match(/<head><script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'inline GTM loader found');
  function loads(store, search) {
    let inserted = 0;
    const ls = { getItem: (k) => (k in store ? store[k] : null) };
    const doc = { getElementsByTagName: () => [{ parentNode: { insertBefore() { inserted++; } } }], createElement: () => ({}) };
    vm.runInNewContext(m[1], { window: {}, document: doc, localStorage: ls, location: { hostname: 'muslimabaya.com', search }, JSON, Date });
    return inserted === 1;
  }
  assert.equal(loads({}, ''), true);
  assert.equal(loads({ ma_admin_session: adminSession }, ''), false);
  assert.equal(loads({ ma_internal_device: '1' }, ''), false);
  assert.equal(loads({}, '?notrack=1'), false);
  assert.equal(loads({ ma_internal_device: '1', ma_track_test_until: String(Date.now() + 60e3) }, ''), true);
  assert.equal(loads({ ma_internal_device: '1' }, '?track=1'), true);
  assert.equal(loads({ ma_internal_device: '1', ma_track_test_until: String(Date.now() + 60e3) }, '?testorder=1'), false, 'test order mode overrides the 60-minute tracking test');
});
