// Product page size choices: Body | Dress length | Palazzo length in one row of equal cards (max 3),
// with Custom Size and Size Chart on their own line below.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Products are added and removed from the admin panel, so pick a live two-piece that has all three size
// lists instead of a fixed product code (DR-9 was removed from the catalog in Dec 2026).
function twoPieceWithSizes(bodies) {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8'), { window: win });
  const list = (win.CATEGORY_PRODUCTS && win.CATEGORY_PRODUCTS['premium-two-piece']) || [];
  const hit = list.find((p) => p && p.status !== 'draft' && p.status !== 'trash' && p.isImageView !== true &&
    Array.isArray(p.bodySizes) && p.bodySizes.length === bodies && p.dressLengths && p.dressLengths.length === 1 && p.palazzoLengths && p.palazzoLengths.length === 1 &&
    Array.isArray(p.dressLengths) && p.dressLengths.length && Array.isArray(p.palazzoLengths) && p.palazzoLengths.length);
  if (!hit) throw new Error('No two-piece product with ' + bodies + ' body size(s), dress length and palazzo sizes in category-products.js');
  return hit.id;
}
// Up to three body sizes fit on one line next to the two lengths, also on a phone.
const CASES = [[1280, 1], [390, 1], [1280, 3], [390, 3], [360, 3]];

for (const [width, bodies] of CASES) {
  const PRODUCT_ID = twoPieceWithSizes(bodies);
  test('two-piece size cards share one row at ' + width + 'px, body sizes: ' + bodies, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook/, (r) => r.fulfill({ status: 204, body: '' }));
    await page.goto('/product/' + encodeURIComponent(PRODUCT_ID));
    const cards = page.locator('.pqv-size-grid > .pqv-field');
    await expect(cards).toHaveCount(3);
    await expect(page.locator('.pqv-size-grid > .pqv-field .pqv-field-label')).toHaveText(['Body Size', 'Dress Length', 'Palazzo Length']);
    const boxes = await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
    expect(Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width))).toBeLessThan(2);
    const pills = await page.locator('.pqv-size-grid > .pqv-field .pqv-opt-btn').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(pills).size).toBe(1);
    const tools = await page.locator('.pqv-size-tools').boundingBox();
    expect(tools.y).toBeGreaterThan(Math.max(...boxes.map((b) => b.bottom)) - 1);
    await expect(page.locator('.pqv-size-tools [data-pqv-custom-size]')).toBeVisible();
    await expect(page.locator('.pqv-size-tools [data-pqv-size-chart]')).toBeVisible();
  });
}
