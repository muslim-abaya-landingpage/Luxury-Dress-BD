// /borka: borka sets from several categories on their own page (borka-page.js, borkaSets in product-utils.js).
const { test, expect } = require('@playwright/test');

test('borka page lists borka sets, shows its heading without an intro block, and links to product pages', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/borka.html');
  await expect(page.locator('h1.shop-title')).toHaveText('বোরকা কালেকশন (Borka)');
  const cards = page.locator('#productGrid .premium-card');
  await expect(cards.first()).toBeVisible();
  const ids = await page.evaluate(() => window.CATEGORY_PRODUCTS.borka.map((p) => p.id));
  expect(ids.length).toBeGreaterThan(5);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain('ABY-White-7');
  expect(ids).not.toContain('premium-long-zafran-abaya');
  expect(await page.locator('#productGrid a[href*="ABY-White-7"]').count()).toBeGreaterThan(0);
  await expect(page.locator('#maCatIntro')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('menu links from the borka page open the full page, and Back returns to the borka sets', async ({ page }) => {
  await page.goto('/borka.html');
  await expect(page.locator('h1.shop-title')).toHaveText('বোরকা কালেকশন (Borka)');
  await page.locator('.cat-chip', { hasText: /^ABAYA$/ }).click();
  await expect(page.locator('h1.shop-title')).toHaveText('ABAYA');
  await expect(page).toHaveTitle(/আবায়া|Abaya/);
  await page.goBack();
  await expect(page.locator('h1.shop-title')).toHaveText('বোরকা কালেকশন (Borka)');
});
