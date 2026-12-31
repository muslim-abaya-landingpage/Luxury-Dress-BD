// Customer payment rule in the browser: the note before ordering, the "how to pay" box after it, and the owner's pages.
// Everything is answered here; nothing reaches the live site.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp' };
const BLANK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><script>function getSiteApiUrl(){return "https://script.google.com/macros/s/AAAAAAAAAAAAAAAAAAAAAAAA/exec"}</script><script src="/cart-utils.js"></script><script src="/checkout-popup.js"></script>';

async function shop(page, { advance = true, refused = false, good = false } = {}) {
  const seen = { claims: [], repeats: [], orders: 0 };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()), body = route.request().postData() || '';
    if (url.hostname !== 'muslimabaya.com') return route.abort();
    if (url.pathname === '/_ma/repeat') { seen.repeats.push(url.searchParams.get('phone')); return route.fulfill({ json: advance ? { ok: true, repeat: false, advance: true, dhaka: 80, outside: 150 } : { ok: true, repeat: true } }); }
    if (url.pathname === '/_ma/order') { seen.orders++; return route.fulfill({ body: 'Success|MA-1' }); }
    if (url.pathname === '/_ma/advance' && !refused && advance) {
      if (url.searchParams.get('wait') !== '1') return route.fulfill({ json: { ok: true, required: false, checking: true } });
      if (good) { await new Promise((r) => setTimeout(r, 400)); return route.fulfill({ json: { ok: true, required: false } }); }
    }
    if (url.pathname === '/_ma/advance') return route.fulfill({ json: advance ? { ok: true, required: true, amount: 80, orderId: 'MA-1', claimed: false, refused } : { ok: true, required: false } });
    if (url.pathname === '/_ma/advance/claim') { seen.claims.push(Object.fromEntries(new URLSearchParams(body))); return seen.claims.length === 1 ? route.fulfill({ status: 409, json: { ok: false, error: 'TRX_USED', message: 'এই TrxID আগেই ব্যবহার করা হয়েছে' } }) : route.fulfill({ json: { ok: true } }); }
    if (url.pathname.startsWith('/_ma/')) return route.fulfill({ json: { ok: true, state: 'saved' } });
    if (url.pathname === '/blank') return route.fulfill({ contentType: 'text/html', body: BLANK });
    const file = path.join(root, ['/thank-you', '/order-track'].includes(url.pathname) ? url.pathname + '.html' : url.pathname);
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  return seen;
}
async function fill(page) {
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => window.maCheckoutPopup.open({ id: 'T1', name: 'Test', price: 1500, quantity: 1, size: 'M', image: '' }, {}));
  await page.locator('#ma-cop-name').fill('Test Buyer');
  await page.locator('#ma-cop-phone').fill('+880 1712-345678');
  await page.locator('#ma-cop-address').fill('House 1, Road 2, Dhanmondi, Dhaka');
}

for (const width of [320, 390]) {
  test('new customer at ' + width + 'px: told before ordering, pays after the order is saved', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const seen = await shop(page);
    await fill(page);
    await expect(page.locator('[data-ma-advance-hint]')).toContainText('ঢাকায় ৳80, বাইরে ৳150');
    expect(seen.repeats).toEqual(['01712345678']);
    if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-before-' + width + '.png' });
    await page.locator('[data-cop-go]').click();
    const box = page.locator('[data-ma-advance]');
    await expect(box).toContainText('01551642683');
    await expect(box.locator('[data-a-amount]')).toHaveText('৳80');
    expect(await box.locator('img[alt=bKash]').evaluate((i) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0);
    await expect(box.locator('[data-a-steps]')).toBeHidden();
    await box.locator('[data-a-open]').click();
    await expect(box.locator('[data-a-steps]')).toContainText('Send Money');
    await expect(box.locator('[data-a-copy]')).toContainText('কপি হয়েছে');
    expect(seen.orders).toBe(1);
    expect(await page.locator('.ma-cop__body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-after-' + width + '.png' });
    await box.locator('[data-a-trx]').fill('12');
    await box.locator('button[type=submit]').click();
    await expect(box.locator('[data-a-msg]')).toContainText('সঠিক TrxID');
    expect(seen.claims).toHaveLength(0);
    await box.locator('[data-a-trx]').fill('9abc 12xyz');
    await box.locator('button[type=submit]').click();
    await expect(box.locator('[data-a-msg]')).toContainText('আগেই ব্যবহার করা হয়েছে');
    await box.locator('[data-a-trx]').fill('8NEW12XYZ');
    await box.locator('button[type=submit]').click();
    await expect(box).toContainText('পেমেন্ট যাচাই চলছে');
    expect(seen.claims.map((c) => c.Trx)).toEqual(['9ABC12XYZ', '8NEW12XYZ']);
    expect(seen.claims[0].EventID).toMatch(/^order_/);
  });
}

test('known customer: nothing about an advance, before or after', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shop(page, { advance: false });
  await fill(page);
  await expect(page.locator('#ma-cop-repeat')).toBeVisible();
  await page.locator('[data-cop-go]').click();
  await expect(page.locator('[data-cop-success]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-ma-advance-hint], [data-ma-advance]')).toHaveCount(0);
});

test('new here, good record at the couriers: told that no advance is needed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shop(page, { good: true });
  await fill(page);
  await expect(page.locator('[data-ma-advance-hint]')).toContainText('রেকর্ড ভালো হলে লাগবে না');
  await page.locator('[data-cop-go]').click();
  await expect(page.locator('[data-ma-advance-wait]')).toContainText('দেখা হচ্ছে');
  await expect(page.locator('[data-ma-advance-wait]')).toContainText('অগ্রিম কিছু দিতে হবে না');
  await expect(page.locator('[data-ma-advance]')).toHaveCount(0);
  if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-good.png' });
});

test('thank-you page after /checkout shows how to pay', async ({ page }) => {
  await shop(page);
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => { sessionStorage.setItem('ma_last_event_id', 'order_1_abc'); sessionStorage.setItem('ma_last_order_id', 'MA-1'); });
  await page.goto('https://muslimabaya.com/thank-you');
  await expect(page.locator('#advanceBox [data-ma-advance]')).toContainText('৳80');
});

test('order tracking on the same phone: a refused TrxID can be sent again', async ({ page }) => {
  await shop(page, { refused: true });
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => localStorage.setItem('ma_track_order', JSON.stringify({ phone: '01712345678', event: 'order_1_abc', id: 'MA-1', at: Date.now() })));
  await page.goto('https://muslimabaya.com/order-track');
  await expect(page.locator('#advanceBox [data-a-msg]')).toContainText('আগের TrxID মেলেনি');
});

test('Android: the button opens the bKash app', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile' });
  const page = await context.newPage();
  await shop(page);
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => sessionStorage.setItem('ma_last_event_id', 'order_1_abc'));
  await page.goto('https://muslimabaya.com/thank-you');
  await expect(page.locator('[data-a-open]')).toHaveAttribute('href', /^intent:.*package=com\.bKash\.customerapp;end$/);
  await page.locator('[data-a-open]').click();
  await expect(page.locator('[data-a-steps]')).toContainText('অ্যাপ না খুললে');
  await context.close();
});

const SESSION = { token: 't', role: 'admin', name: 'Owner', email: 'o@x' };
async function admin(page, handler) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve(' + JSON.stringify(SESSION) + ');}};' }));
  await page.route('**/_ma/**', (r) => r.fulfill({ json: { ok: true, settings: {} } }));
  await page.route('**/api/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.exposeFunction('__admin', handler);
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return ' + JSON.stringify(SESSION) + '},isLoggedIn:function(){return true},logout:function(){},cached:function(){return null},call:function(t,f){return window.__admin(t,f||{}).then(function(r){if(r&&r.ok===false)throw new Error(r.message||r.error);return r;});}};' }));
}

test('order settings: the switch asks first; one number can be looked up and changed', async ({ page }) => {
  const calls = []; let on = false, mode = 'auto';
  await admin(page, (type, f) => {
    if (type.indexOf('AdminCustomerRule') !== 0) return { ok: true };
    calls.push([type, f]);
    if (f.On) on = f.On === '1';
    if (f.Mode) mode = f.Mode;
    return { ok: true, on, list: mode === 'auto' ? [] : [{ phone: '01712345678', mode, note: '' }], customer: f.Phone ? { courier: 'Pathao: 12টি পার্সেল, 92% সফল', phone: '01712345678', delivered: 0, failed: 0, mode, auto: 'advance', rule: mode === 'auto' ? 'advance' : mode } : undefined };
  });
  await page.goto('/admin-order-settings.html');
  await expect(page.locator('#crState')).toContainText('বন্ধ আছে');
  page.once('dialog', (d) => d.dismiss());
  await page.locator('label.os-switch:has(#crOn)').click();
  await expect(page.locator('#crOn')).not.toBeChecked();
  expect(calls.some((c) => c[1].On)).toBe(false);
  page.once('dialog', (d) => d.accept());
  await page.locator('label.os-switch:has(#crOn)').click();
  await expect(page.locator('#crState')).toContainText('চালু আছে');
  await page.fill('#crPhone', '+8801712345678');
  await page.click('#crFind');
  await expect(page.locator('#crResult')).toContainText('ডেলিভারি চার্জ অগ্রিম');
  await expect(page.locator('#crResult')).toContainText('Pathao: 12টি পার্সেল, 92% সফল');
  await page.selectOption('#crMode', 'cod');
  await page.click('#crSave');
  await expect(page.locator('#crList')).toContainText('পুরো ক্যাশ অন ডেলিভারি');
  if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-settings.png', fullPage: true });
});

test('order page: advance still due, then "money received" clears it and lowers what the courier collects', async ({ page }) => {
  const order = { row: 5, time: '01-01-2027 12:29', name: 'Rina', phone: '01712345678', qty: 1, charge: 80, address: 'House 12', design: '1. Kurti × 1', size: '', items: ['Kurti × 1'], total: 1580, subtotal: 1500,
    couponDiscount: 0, discount: 0, advance: 0, due: 1580, orderId: 'MA-1', status: 'Pending', tracking: '', consignmentId: '', courierStatus: '', district: 'ঢাকা', payment: 'Cash On Delivery', txn: 'bKash 9ABC12XYZ',
    customerNote: '', adminNote: '', courierNote: '', assignedTo: '', source: 'Website', courier: 'Steadfast', advanceRule: { state: 'CLAIMED', amount: 80 } };
  const decisions = [];
  await admin(page, (type, f) => {
    if (type === 'AdminOrderGet') return { ok: true, order, prevId: '', nextId: '', history: { stats: { total: 0 }, recent: [] }, statuses: ['Pending', 'Confirmed'], couriers: ['Steadfast'] };
    if (type === 'AdminAdvanceDecision') { decisions.push(f.Decision); return { ok: true, order: Object.assign({}, order, { advance: 80, due: 1500, advanceRule: { state: 'PAID', amount: 80 } }) }; }
    return { ok: true, staff: [] };
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/admin-order.html?id=MA-1');
  const box = page.locator('#oAdvanceRule');
  await expect(box).toContainText('9ABC12XYZ');
  if (process.env.RULE_SHOT) await page.locator('.wo-pricing-card').screenshot({ path: process.env.RULE_SHOT + '-order.png' });
  await box.locator('[data-advance=received]').click();
  await expect(box).toContainText('৳80 পাওয়া গেছে');
  await expect(box.locator('button')).toHaveCount(0);
  await expect(page.locator('#sDue')).toHaveText('৳1,500');
  await expect(page.locator('#btnSave')).not.toHaveClass(/wo-save-dirty/);
  expect(decisions).toEqual(['received']);
});

test('order page: reject keeps the advance due; the list shows and filters payments to verify', async ({ page }) => {
  const order = { row: 5, time: '01-01-2027 12:29', name: 'Rina', phone: '01712345678', qty: 1, charge: 80, address: 'House 12', design: 'Kurti', size: '', items: ['Kurti × 1'], total: 1580, subtotal: 1500, couponDiscount: 0, discount: 0, advance: 0, due: 1580,
    orderId: 'MA-1', status: 'Pending', tracking: '', consignmentId: '', courierStatus: '', district: 'ঢাকা', payment: 'Cash On Delivery', txn: 'bKash 9ABC12XYZ', customerNote: '', adminNote: '', courierNote: '', assignedTo: '', source: 'Website', courier: '', advanceRule: { state: 'CLAIMED', amount: 80 } };
  const decisions = [];
  await admin(page, (type, f) => {
    if (type === 'AdminOrderList') return { ok: true, orders: [order, Object.assign({}, order, { row: 4, orderId: 'MA-2', txn: '', advanceRule: { state: '', amount: 0 } })], counts: { Pending: 2 }, oldCounts: {}, statuses: ['Pending', 'Confirmed'], nextCursor: 0, limit: 200 };
    if (type === 'AdminOrderGet') return { ok: true, order, prevId: '', nextId: '', history: { stats: { total: 0 }, recent: [] }, statuses: ['Pending', 'Confirmed'], couriers: ['Steadfast'] };
    if (type === 'AdminAdvanceDecision') { decisions.push(f.Decision); return { ok: true, order: Object.assign({}, order, { advanceRule: { state: 'REJECTED', amount: 80 } }) }; }
    return { ok: true, staff: [] };
  });
  page.on('dialog', (d) => d.accept());
  await page.goto('/admin-order.html?id=MA-1');
  const box = page.locator('#oAdvanceRule');
  for (const t of ['Pending Payment Verification', 'MA-1', '01712345678', '৳80', '9ABC12XYZ']) await expect(box).toContainText(t);
  if (process.env.RULE_SHOT) await box.screenshot({ path: process.env.RULE_SHOT + '-verify.png' });
  await box.locator('[data-advance=reject]').click();
  await expect(box).toContainText('Payment rejected');
  expect(decisions).toEqual(['reject']);
  await page.goto('/admin-orders.html');
  await expect(page.locator('tbody')).toContainText('MA-2');
  if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-list.png' });
  await page.getByText(/^Pending Payment Verification/).first().click();
  await expect(page.locator('tbody')).toContainText('MA-1');
  await expect(page.locator('tbody')).toContainText('9ABC12XYZ');
  await expect(page.locator('tbody')).not.toContainText('MA-2');
});
