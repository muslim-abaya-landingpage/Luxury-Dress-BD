// Meta match quality: use an opaque stable external_id and keep phone/email as separate match fields.
const { test, expect } = require('@playwright/test');

test('anonymous visitor keeps an opaque external_id across events and page loads; a phone never replaces it', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  const first = await page.evaluate(() => { localStorage.removeItem('secured_customer_identity'); return window.applyMetaTrackingFields({ event: 'view_item' }).external_id; });
  expect(first).toMatch(/^v\.[a-f0-9]{24}$/);
  const again = await page.evaluate(() => window.applyMetaTrackingFields({ event: 'add_to_cart' }).external_id);
  expect(again).toBe(first);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  expect(await page.evaluate(() => window.applyMetaTrackingFields({}).external_id)).toBe(first);
  expect(await page.evaluate(() => document.cookie)).toContain('_ma_vid=' + first);
  const withPhone = await page.evaluate(() => window.applyMetaTrackingFields({ user_phone: '01711111111' }));
  expect(withPhone.external_id).toBe(first);
  expect(withPhone.user_phone).toBe('8801711111111');
  expect(withPhone.eventModel.user_data.external_id).toBe(first);
  expect(withPhone.eventModel.user_data.ph).toBe('8801711111111');
});

test('the visitor ID reaches eventModel.user_data, which the GTM Conversions API tag sends to /_ma/e', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  const out = await page.evaluate(() => { localStorage.removeItem('secured_customer_identity'); return window.applyMetaTrackingFields({ event: 'view_item', value: 100 }); });
  expect(out.eventModel.user_data.external_id).toMatch(/^v\.[a-f0-9]{24}$/);
});

test('after an order the customer contact data is kept for later GTM events without becoming external_id', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.saveOrderTracking === 'function');
  const later = await page.evaluate(() => {
    localStorage.removeItem('ma_customer'); localStorage.removeItem('ma_meta_identity');
    window.saveOrderTracking({ event: 'purchase', user_phone: '01712345678', first_name: 'Rina Akter', user_email: 'Buyer@Example.com', value: 1250 });
    return { saved: JSON.parse(localStorage.getItem('ma_meta_identity')), next: window.applyMetaTrackingFields({ event: 'view_item' }) };
  });
  expect(later.saved.phone).toBe('8801712345678');
  expect(later.saved.name).toBe('Rina');
  expect(later.next.user_phone).toContain('1712345678');
  expect(later.next.user_email).toBe('buyer@example.com');
  expect(later.next.eventModel.user_data.ph).toBe('8801712345678');
  expect(later.next.eventModel.user_data.em).toBe('buyer@example.com');
  expect(later.next.external_id).toMatch(/^v\.[a-f0-9]{24}$/);
  expect(later.next.external_id).not.toContain('1712345678');
});

test('InitiateCheckout sends valid entered name and normalized phone (checkout has no email field)', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.dataLayer = []; });
  await page.evaluate(() => {
    window.pushTrackingEvent = function (eventName, data) {
      window.__capturedCheckoutEvent = window.applyMetaTrackingFields(Object.assign({ event: eventName }, data || {}));
      return window.__capturedCheckoutEvent;
    };
  });
  await page.locator('#userName').fill('Rina Akter');
  await page.locator('#userPhone').fill('01712345678');
  // The owner removed the optional email field from checkout (18 Dec 2026); phone is the contact key.
  await expect(page.locator('#userEmail')).toHaveCount(0);
  await page.locator('#userPhone').dispatchEvent('input');
  await expect.poll(async () => page.evaluate(() => {
    return window.__capturedCheckoutEvent || null;
  }), { timeout: 5000 }).not.toBeNull();
  const event = await page.evaluate(() => window.__capturedCheckoutEvent);
  expect(event.user_first_name).toBe('Rina');
  expect(event.user_last_name).toBe('Akter');
  expect(event.user_phone).toBe('8801712345678');
  expect(event.user_email).toBeUndefined();
  expect(event.eventModel.user_data.ph).toBe('8801712345678');
  expect(event.eventModel.user_data.em).toBeUndefined();
  expect(event.external_id).toMatch(/^v\.[a-f0-9]{24}$/);
  expect(event.external_id).not.toContain('1712345678');
});
