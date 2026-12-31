// Customer payment rule in the browser: the note before ordering, the "how to pay" box after it, and the owner's pages.
// Everything is answered here; nothing reaches the live site.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const BLANK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><script>function getSiteApiUrl(){return "https://script.google.com/macros/s/AAAAAAAAAAAAAAAAAAAAAAAA/exec"}</script><script src="/cart-utils.js"></script><script src="/checkout-popup.js"></script>';

async function shop(page, { advance = true } = {}) {
  const seen = { claims: [], repeats: [], orders: 0 };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()), body = route.request().postData() || '';
    if (url.hostname !== 'muslimabaya.com') return route.abort();
    if (url.pathname === '/_ma/repeat') { seen.repeats.push(url.searchParams.get('phone')); return route.fulfill({ json: advance ? { ok: true, repeat: false, advance: true, dhaka: 80, outside: 150 } : { ok: true, repeat: true } }); }
    if (url.pathname === '/_ma/order') { seen.orders++; return route.fulfill({ body: 'Success|MA-1' }); }
    if (url.pathname === '/_ma/advance') return route.fulfill({ json: advance ? { ok: true, required: true, amount: 80, orderId: 'MA-1', claimed: false } : { ok: true, required: false } });
    if (url.pathname === '/_ma/advance/claim') { seen.claims.push(Object.fromEntries(new URLSearchParams(body))); return route.fulfill({ json: { ok: true } }); }
    if (url.pathname.startsWith('/_ma/')) return route.fulfill({ json: { ok: true, state: 'saved' } });
    if (url.pathname === '/blank') return route.fulfill({ contentType: 'text/html', body: BLANK });
    const file = path.join(root, url.pathname === '/thank-you' ? '/thank-you.html' : url.pathname);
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
    await expect(box).toContainText('৳80 অগ্রিম দিন');
    await expect(box).toContainText('01551642683');
    expect(seen.orders).toBe(1);
    expect(await page.locator('.ma-cop__body').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.RULE_SHOT) await page.screenshot({ path: process.env.RULE_SHOT + '-after-' + width + '.png' });
    await box.locator('[data-a-trx]').fill('12');
    await box.locator('button[type=submit]').click();
    await expect(box.locator('[data-a-msg]')).toContainText('সঠিক TrxID');
    expect(seen.claims).toHaveLength(0);
    await box.locator('input[value=Nagad]').check();
    await box.locator('[data-a-trx]').fill('9ABC 12XYZ');
    await box.locator('button[type=submit]').click();
    await expect(box).toContainText('TrxID পেয়েছি');
    expect(seen.claims[0]).toMatchObject({ Trx: '9ABC12XYZ', Method: 'Nagad' });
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

test('thank-you page after /checkout shows how to pay', async ({ page }) => {
  await shop(page);
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => { sessionStorage.setItem('ma_last_event_id', 'order_1_abc'); sessionStorage.setItem('ma_last_order_id', 'MA-1'); });
  await page.goto('https://muslimabaya.com/thank-you');
  await expect(page.locator('#advanceBox [data-ma-advance]')).toContainText('৳80 অগ্রিম দিন');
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
    return { ok: true, on, list: mode === 'auto' ? [] : [{ phone: '01712345678', mode, note: '' }], customer: f.Phone ? { phone: '01712345678', delivered: 0, failed: 0, mode, auto: 'advance', rule: mode === 'auto' ? 'advance' : mode } : undefined };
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
