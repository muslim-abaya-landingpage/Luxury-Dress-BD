// Paid WhatsApp OTP in the browser: when the Worker answers "NeedsOtp|", the order forms ask for the code and send the
// same order again; without a code the order still goes through. Everything is answered here, nothing reaches the live site.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

async function shop(page, { sendOk = true, noModule = false } = {}) {
  const seen = { orders: [], sends: [] };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'muslimabaya.com') return route.abort();
    const body = route.request().postData() || '';
    if (url.pathname === '/_ma/order') {
      const get = (k) => (new RegExp('name="' + k + '"\\r\\n\\r\\n([^\\r]*)').exec(body) || [])[1] || '';
      seen.orders.push({ id: get('EventID'), ui: get('OtpUi'), token: get('OtpToken'), skip: get('OtpSkip') });
      return route.fulfill({ body: get('OtpToken') || get('OtpSkip') ? 'Success|MA-1' : 'NeedsOtp|' + get('EventID') });
    }
    if (url.pathname === '/_ma/otp/send') { seen.sends.push(Object.fromEntries(new URLSearchParams(body))); return route.fulfill({ status: sendOk ? 200 : 503, json: sendOk ? { ok: true } : { ok: false, message: 'কোড পাঠানো যায়নি' } }); }
    if (url.pathname === '/_ma/otp/verify') return route.fulfill({ json: /Code=123456/.test(body) ? { ok: true, token: 'a.b.c' } : { ok: false, message: 'কোড মেলেনি' } });
    if (url.pathname === '/blank') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><script>function getSiteApiUrl(){return "https://script.google.com/x"}</script><script src="/checkout-popup.js"></script>' });
    if (noModule && url.pathname === '/order-otp.js') return route.abort();
    const file = path.join(root, url.pathname);
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  return seen;
}

async function popupOrder(page) {
  await page.goto('https://muslimabaya.com/blank');
  await page.evaluate(() => window.maCheckoutPopup.open({ id: 'T1', name: 'Test', price: 1500, quantity: 1, size: 'M', image: '' }, {}));
  const form = page.locator('.ma-cop');
  await form.locator('#ma-cop-name').fill('Test Buyer');
  await form.locator('#ma-cop-phone').fill('01712345678');
  await form.locator('#ma-cop-address').fill('House 1, Road 2, Dhanmondi, Dhaka');
  await form.locator('[data-cop-go]').click();
}

test('popup: wrong code, then the right one, sends the same order again', async ({ page }) => {
  const seen = await shop(page);
  await popupOrder(page);
  const modal = page.locator('#maOtpModal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('[data-otp-status]')).toHaveText('WhatsApp-এ কোড পাঠানো হয়েছে।');
  await expect(modal.locator('[data-otp-skip]')).toBeHidden();
  if (process.env.OTP_SHOT) await page.screenshot({ path: process.env.OTP_SHOT });
  await modal.locator('[data-otp-code]').fill('000000');
  await modal.locator('[data-otp-verify]').click();
  await expect(modal.locator('[data-otp-error]')).toHaveText('কোড মেলেনি');
  await modal.locator('[data-otp-code]').fill('১২৩৪৫৬');
  await modal.locator('[data-otp-verify]').click();
  await expect(modal).toHaveCount(0);
  await expect.poll(() => seen.orders.length).toBe(2);
  expect(seen.orders[1]).toMatchObject({ id: seen.orders[0].id, ui: '1', token: 'a.b.c' });
  expect(seen.sends[0]).toMatchObject({ Phone: '01712345678', EventID: seen.orders[0].id });
  await expect(page.locator('.ma-cop')).toContainText('MA-1');
});

test('popup: the code could not be sent, so the customer sends the order without one', async ({ page }) => {
  const seen = await shop(page, { sendOk: false });
  await popupOrder(page);
  await page.locator('[data-otp-skip]').click();
  await expect.poll(() => seen.orders.length).toBe(2);
  expect(seen.orders[1]).toMatchObject({ id: seen.orders[0].id, skip: '1', token: '' });
  await expect(page.locator('.ma-cop')).toContainText('MA-1');
});

test('popup: order-otp.js does not load, the order still goes through', async ({ page }) => {
  const seen = await shop(page, { noModule: true });
  await popupOrder(page);
  await expect.poll(() => seen.orders.length).toBe(2);
  expect(seen.orders[1].skip).toBe('1');
});

test('checkout page: the code sends the same order again', async ({ page }) => {
  const seen = await shop(page);
  await page.goto('https://muslimabaya.com/checkout.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.finishCheckoutSuccess = function () { window.__done = [].slice.call(arguments); };
    const fd = new FormData();
    fd.append('EventID', 'order_1766890000000_test');
    postOrderToSheet(fd, 'Test', '01712345678', '', 1500, null, '');
  });
  await page.locator('[data-otp-code]').fill('123456');
  await page.locator('[data-otp-verify]').click();
  await expect.poll(() => page.evaluate(() => window.__done && window.__done[4])).toBe('MA-1');
  expect(seen.orders.map((o) => [o.id, o.token])).toEqual([['order_1766890000000_test', ''], ['order_1766890000000_test', 'a.b.c']]);
});

test('order settings: the switch says free, paid, or paid but not connected', async ({ page }) => {
  await shop(page);
  let paid = false; const ready = false; let saved = null;
  await page.route('**/_ma/admin/order-settings*', (route) => {
    if (route.request().method() === 'POST') { saved = route.request().postDataJSON().settings; paid = saved.mobileVerification; }
    return route.fulfill({ json: { ok: true, settings: { mobileVerification: paid, duplicateWindowMinutes: 10, courierSuccessRatio: 50, codAllowed: true, advancePercent: 30 }, integrations: { whatsappOtp: ready } } });
  });
  await page.route('**/admin-guard.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({token:"t",name:"A"})}};' }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('https://muslimabaya.com/admin-order-settings.html');
  await expect(page.locator('#otpStatus')).toContainText('ফ্রি উপায় চালু');
  if (process.env.SET_SHOT) await page.screenshot({ path: process.env.SET_SHOT });
  await page.evaluate(() => { document.querySelector('[name="mobileVerification"]').checked = true; });
  await page.locator('#osSave').click();
  await expect(page.locator('#otpStatus')).toContainText('সংযুক্ত নয়');
  expect(saved.mobileVerification).toBe(true);
});
