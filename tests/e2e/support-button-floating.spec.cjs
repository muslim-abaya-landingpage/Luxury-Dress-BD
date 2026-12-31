// Floating support button: on computers the words and the logo are two separate pieces with a gap, always shown,
// and the green online lights spread. Tablets/phones keep only the round logo.
const { test, expect } = require('@playwright/test');
const { product } = require('./_catalog.cjs');

async function load(page) {
  await page.route('https://cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto('/index.html');
  await page.waitForSelector('#maChatFab', { state: 'attached', timeout: 20000 });
}

test('computer: words pill and logo circle float separately and both lights spread', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await load(page);
  const label = page.locator('.ma-chat-fab-label');
  const badge = page.locator('.ma-chat-fab-badge');
  await expect(label).toBeVisible();
  await expect(label).toHaveText('CUSTOMER SUPPORT');
  const l = await label.boundingBox();
  const b = await badge.boundingBox();
  expect(b.x - (l.x + l.width)).toBeCloseTo(10, 0);
  expect(b.width).toBeCloseTo(b.height, 0);
  expect(await page.locator('#maChatFab').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  for (const sel of ['.ma-chat-fab-live', '#maChatFab .ma-chat-dot']) {
    expect(await page.locator(sel).evaluate((e) => getComputedStyle(e).animationName)).toBe('ma-chat-light');
  }
  await label.click();
  await expect(page.locator('#maChatPanel')).toHaveClass(/is-open/);
});

test('phone: the words pill stays hidden so it does not cover the order buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await load(page);
  await expect(page.locator('.ma-chat-fab-label')).toBeHidden();
});

test('visitors who turned motion off see still lights', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await load(page);
  expect(await page.locator('.ma-chat-fab-live').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
});

test('product page on a computer: only the round logo; the words come out on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('https://cdn.jsdelivr.net/**', (r) => r.abort());
  await page.goto('/product/' + product('DR-8').id);
  await page.waitForSelector('.pqv-act-buy');
  await page.waitForSelector('#maChatFab', { state: 'attached', timeout: 20000 });
  await expect(page.locator('.ma-chat-fab-badge')).toBeVisible();
  await expect(page.locator('.ma-chat-fab-label')).toBeHidden();
  expect((await page.locator('#maChatFab').boundingBox()).width).toBeLessThan(60);
  await page.locator('#maChatFab').hover();
  await expect(page.locator('.ma-chat-fab-label')).toBeVisible();
  await page.mouse.move(100, 100);
  await expect(page.locator('.ma-chat-fab-label')).toBeHidden();
});
