// Meta Purchase at order placement (cart-utils.js pushPurchaseCompleteEvent): the browser Pixel
// and the server copy (/_ma/e) carry the order's event_id, once per order, never on own devices.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(opts) {
  const o = opts || {};
  const st = o.store || {};
  const ss = {};
  const fbq = [];
  const beacons = [];
  const win = { location: { search: o.search || '', hostname: o.host || 'muslimabaya.com', href: 'https://' + (o.host || 'muslimabaya.com') + '/thank-you' }, addEventListener() {}, removeEventListener() {}, dataLayer: [] };
  win.window = win;
  Object.assign(win, {
    document: { referrer: '', cookie: '', readyState: 'complete', addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return { setAttribute() {}, style: {} }; }, head: { appendChild() {} } },
    localStorage: { getItem: (k) => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); }, removeItem: (k) => { delete st[k]; } },
    sessionStorage: { getItem: (k) => (k in ss ? ss[k] : null), setItem: (k, v) => { ss[k] = String(v); }, removeItem: (k) => { delete ss[k]; } },
    navigator: { sendBeacon: (url, blob) => { beacons.push({ url, blob }); return true; } },
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    URLSearchParams, URL, console, setTimeout() {}, Date, JSON, Math
  });
  if (o.withFbq !== false) win.fbq = (...args) => fbq.push(args);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../cart-utils.js'), 'utf8'), vm.createContext(win));
  return { win, fbq, beacons };
}

const order = { transaction_id: 'order_1765_abc', event_id: 'order_1765_abc', value: 1100, phone: '01712345678', first_name: 'Fatema Akter',
  contents: [{ id: 'DR-02', quantity: 2, item_price: 550 }] };

test('placing an order sends one browser Purchase and one server Purchase with the order event_id', () => {
  const { win, fbq, beacons } = load();
  win.saveOrderTracking(order);
  win.pushPurchaseCompleteEvent({});
  const purchases = fbq.filter((a) => a[0] === 'track' && a[1] === 'Purchase');
  assert.equal(purchases.length, 1);
  assert.equal(purchases[0][3].eventID, 'order_1765_abc');
  assert.equal(purchases[0][2].value, 1100);
  assert.equal(purchases[0][2].currency, 'BDT');
  assert.deepEqual(Array.from(purchases[0][2].content_ids), ['DR-02']);
  assert.equal(purchases[0][2].num_items, 2);
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0].url, '/_ma/e');
  const body = JSON.parse(beacons[0].blob.text);
  assert.equal(body.event_name, 'Purchase');
  assert.equal(body.event_id, 'order_1765_abc');
  assert.equal(body.custom_data.value, 1100);
  assert.ok(body.user_data.ph, 'phone is sent for matching (the Worker hashes it)');
  // checkout page then thank-you page: still one Purchase
  win.pushPurchaseCompleteEvent({});
  assert.equal(fbq.filter((a) => a[1] === 'Purchase').length, 1);
  assert.equal(beacons.length, 1);
});

test('own device (tracking off) sends no Purchase', () => {
  const { win, fbq, beacons } = load({ search: '?notrack=1' });
  win.saveOrderTracking(order);
  win.pushPurchaseCompleteEvent({});
  assert.equal(fbq.filter((a) => a[1] === 'Purchase').length, 0);
  assert.equal(beacons.length, 0);
});

test('other hosts (local copies, previews) send nothing', () => {
  const { win, fbq, beacons } = load({ host: 'localhost' });
  win.saveOrderTracking(order);
  win.pushPurchaseCompleteEvent({});
  assert.equal(fbq.length, 0);
  assert.equal(beacons.length, 0);
});
