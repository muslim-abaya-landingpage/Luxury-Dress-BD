// Visitors from an ad: tracking starts once the page has painted, without waiting for "load + 3 s".
// Everyone else keeps the later start. (On this local host GTM itself is never requested; only the start is checked.)
const { test, expect } = require('@playwright/test');

async function openWithSlowPhoto(page, url) {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  // A photo that never finishes keeps the window "load" event from firing, like a slow phone connection.
  await page.route('**/__slow.png', () => {});
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { const i = new Image(); i.src = '/__slow.png'; document.body.appendChild(i); });
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__maGtmScheduled === true);
}

test('an ad click starts tracking before the page has finished loading', async ({ page }) => {
  await openWithSlowPhoto(page, '/premium-two-piece.html?fbclid=test123');
  await page.waitForFunction(() => window.__maGtmLoaded === true, null, { timeout: 5000 });
  expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
});

test('other visits still wait for the page', async ({ page }) => {
  await openWithSlowPhoto(page, '/premium-two-piece.html?fbclid=');
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => !!window.__maGtmLoaded)).toBe(false);
});
