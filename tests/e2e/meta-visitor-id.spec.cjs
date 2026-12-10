// Meta match quality: anonymous visitors get one stable first-party external_id; a known phone wins.
const { test, expect } = require('@playwright/test');

test('anonymous visitor keeps the same external_id across events and page loads; a phone replaces it', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html');
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  const first = await page.evaluate(() => { localStorage.removeItem('secured_customer_identity'); return window.applyMetaTrackingFields({ event: 'view_item' }).external_id; });
  expect(first).toMatch(/^v\.[a-f0-9]{24}$/);
  const again = await page.evaluate(() => window.applyMetaTrackingFields({ event: 'add_to_cart' }).external_id);
  expect(again).toBe(first);
  await page.reload();
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  expect(await page.evaluate(() => window.applyMetaTrackingFields({}).external_id)).toBe(first);
  expect(await page.evaluate(() => document.cookie)).toContain('_ma_vid=' + first);
  const withPhone = await page.evaluate(() => window.applyMetaTrackingFields({ user_phone: '01711111111' }).external_id);
  expect(withPhone).not.toBe(first);
  expect(withPhone).toContain('1711111111');
});

test('the visitor ID reaches eventModel.user_data, which the GTM Conversions API tag sends to /_ma/e', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html');
  await page.waitForFunction(() => typeof window.applyMetaTrackingFields === 'function');
  const out = await page.evaluate(() => { localStorage.removeItem('secured_customer_identity'); return window.applyMetaTrackingFields({ event: 'view_item', value: 100 }); });
  expect(out.eventModel.user_data.external_id).toMatch(/^v\.[a-f0-9]{24}$/);
});

test('after an order the customer phone is kept for the GTM pixel and later events use it', async ({ page }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/checkout.html');
  await page.waitForFunction(() => typeof window.saveOrderTracking === 'function');
  const later = await page.evaluate(() => {
    localStorage.removeItem('ma_customer'); localStorage.removeItem('ma_meta_identity');
    window.saveOrderTracking({ event: 'purchase', user_phone: '01712345678', first_name: 'Rina Akter', value: 1250 });
    return { saved: JSON.parse(localStorage.getItem('ma_meta_identity')), next: window.applyMetaTrackingFields({ event: 'view_item' }) };
  });
  expect(later.saved.phone).toBe('8801712345678');
  expect(later.saved.name).toBe('Rina');
  expect(later.next.user_phone).toContain('1712345678');
  expect(later.next.external_id).toContain('1712345678');
});
