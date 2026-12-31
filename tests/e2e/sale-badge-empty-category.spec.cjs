// "Sale" only with a real discount; a category that is completely sold out leaves the menus and comes back when
// restocked; an abaya listed under another main category is shown as Abaya on its page with its own sizes.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const photo = '/images/Baby-Pink-Floral-Print-Muslim-Abaya.jpeg';
async function shop(page, extra) {
  await page.route(/googletagmanager|script\.google\.com|connect\.facebook|\/api\//, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route(/RecordType=StockStatus/, (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true,"items":{}}' }));
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: real + '\n' + extra }));
  await page.route(/\/product-config\.js(\?.*)?$/, async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()) + '\nwindow.SITE_LINKS.hideOutOfStock = true;' });
  });
}
const kaftans = (list) => 'window.CATEGORY_PRODUCTS.kaftan = ' + JSON.stringify(list) + ';';
const item = (id, more) => Object.assign({ id, name: 'Test ' + id, price: 550, image: photo, sizes: ['38'], colorLabel: 'Pink' }, more);

test('category cards: Sale badge only next to a higher old price', async ({ page }) => {
  await shop(page, kaftans([item('plain'), item('same', { regularPrice: 550 }), item('deal', { regularPrice: 700 })]));
  await page.goto('/kaftan.html');
  const card = (n) => page.locator('#productGrid .premium-card').nth(n);
  await expect(card(2).locator('.product-sale-badge')).toHaveText('Sale');
  await expect(card(0).locator('.product-sale-badge')).toHaveCount(0);
  await expect(card(1).locator('.product-sale-badge')).toHaveCount(0);
  // Live stock: Sold Out appears on a card that had no badge, and goes away again.
  await page.evaluate(() => {
    const p = window.CATEGORY_PRODUCTS.kaftan[0]; p.stock = 0; p.inStock = false;
    window.dispatchEvent(new CustomEvent('ma:stock-updated'));
  });
  await expect(card(0).locator('.product-sale-badge')).toHaveText('Sold Out');
  await page.evaluate(() => {
    const p = window.CATEGORY_PRODUCTS.kaftan[0]; p.stock = 5; p.inStock = true;
    window.dispatchEvent(new CustomEvent('ma:stock-updated'));
  });
  await expect(card(0).locator('.product-sale-badge')).toHaveCount(0);
});

for (const width of [360, 1280]) {
  test('category cards: the badge sits at the bottom of the photo, never over the face, at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await shop(page, kaftans([item('deal', { regularPrice: 700 })]));
    await page.goto('/kaftan.html');
    const badge = page.locator('#productGrid .premium-card .product-sale-badge').first();
    await expect(badge).toBeVisible();
    const gap = await badge.evaluate((e) => {
      const b = e.getBoundingClientRect(), photo = e.closest('.img-wrap').getBoundingClientRect();
      return { left: b.left - photo.left, bottom: photo.bottom - b.bottom, top: (b.top - photo.top) / photo.height };
    });
    expect(gap.left).toBeCloseTo(8, 0);
    expect(gap.bottom).toBeCloseTo(8, 0);
    expect(gap.top).toBeGreaterThan(0.75);
  });
}

for (const width of [320, 360, 390, 768, 1024, 1280]) {
  test('category cards: a sale shows the old price crossed out before the new one, nothing cut off, at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await shop(page, kaftans([item('deal', { price: 1450, regularPrice: 1650 }), item('plain')]));
    await page.goto('/kaftan.html');
    const row = page.locator('#productGrid .premium-card', { hasText: 'Test deal' }).locator('.card-bottom-row');
    await expect(row.locator('.ma-price-was')).toBeVisible();
    await expect(row.locator('.ma-price-was')).toHaveText('\u09F31650');
    const r = await row.evaluate((e) => {
      const box = (s) => e.querySelector(s).getBoundingClientRect();
      const was = box('.ma-price-was'), now = box('.ma-price-now'), price = e.querySelector('.card-price'), cta = box('.card-cta'), all = e.getBoundingClientRect();
      return { before: was.bottom <= now.top + 1 || was.right <= now.left + 1,
        cut: price.scrollWidth > price.clientWidth + 1 || price.scrollHeight > price.clientHeight + 1,
        fits: Math.max(was.right, now.right) <= cta.left + 1 && cta.right <= all.right + 1 };
    });
    expect(r).toEqual({ before: true, cut: false, fits: true });
  });
}

test('homepage cards: every Sale badge has a crossed-out price', async ({ page }) => {
  await shop(page, '');
  await page.goto('/');
  await expect(page.locator('.ah-card').first()).toBeAttached();
  const wrong = await page.locator('.ah-card').evaluateAll((els) => els.filter((e) => {
    const b = e.querySelector('.ah-card-badge:not(.ah-card-badge-oos)');
    return !!b !== !!e.querySelector('.ma-price-was') && !e.classList.contains('ah-card-oos');
  }).map((e) => e.dataset.pid));
  expect(wrong).toEqual([]);
});

for (const [name, width] of [['desktop', 1280], ['phone', 390]]) {
  test('a sold-out category leaves menu, footer and tiles and returns with new stock on ' + name, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await shop(page, kaftans([item('k1', { stock: 0, inStock: false })]));
    await page.goto('/abaya.html');
    await expect(page.locator('.cat-tile[href*="abaya"]').first()).toBeVisible();
    const tile = page.locator('.cat-tile[href*="kaftan"]');
    await expect(tile).toBeHidden();
    const hidden = (sel) => page.locator(sel).evaluateAll((els) => els.length > 0 && els.every((e) => [e, e.closest('li') || e].some((x) => getComputedStyle(x).display === 'none')));
    await expect.poll(() => hidden('#site-footer-mount a[href*="kaftan"]')).toBe(true);
    expect(await hidden('.desktop-menu a[href*="kaftan"]')).toBe(true);
    if (width === 1280) await expect(page.locator('.desktop-menu a[href*="abaya"]').first()).toBeVisible();
    // Pages without product data follow the last known state.
    await page.goto('/help.html');
    await expect.poll(() => hidden('.desktop-menu a[href*="kaftan"]')).toBe(true);
    await page.waitForTimeout(1500);
    expect(await hidden('.desktop-menu a[href*="kaftan"]')).toBe(true);
    await page.goto('/category.html');
    await expect(page.locator('.ch-page a[href*="abaya"]').first()).toBeVisible();
    await expect(page.locator('.ch-page a[href*="kaftan"]')).toBeHidden();
    await page.goto('/abaya.html');
    await expect(tile).toBeHidden();
    await page.evaluate(() => {
      const p = window.CATEGORY_PRODUCTS.kaftan[0]; p.stock = 4; p.inStock = true;
      window.dispatchEvent(new CustomEvent('ma:stock-updated'));
    });
    await expect(tile).toBeVisible();
    expect(await hidden('.desktop-menu a[href*="kaftan"]')).toBe(false);
  });
}

test('every category sold out: nothing is hidden (a stock-data problem, not an empty shop)', async ({ page }) => {
  await shop(page, 'Object.keys(window.CATEGORY_PRODUCTS).forEach(function(k){window.CATEGORY_PRODUCTS[k].forEach(function(p){p.stock=0;p.inStock=false;delete p.stockVariants;p.backorders="no";});});');
  await page.goto('/abaya.html');
  await expect(page.locator('.cat-tile').first()).toBeVisible();
  expect(await page.evaluate(() => window.maCatalog.soldOutCategories())).toEqual([]);
});

test('display category: only an abaya that is also listed in Abaya changes', async ({ page }) => {
  await shop(page, '');
  await page.goto('/abaya.html');
  await expect(page.locator('.cat-tile').first()).toBeVisible();
  expect(await page.evaluate(() => {
    const d = window.maCatalog.displayCategory;
    return [d({ name: 'Long Abaya', extraCategories: ['abaya'] }, 'premium-two-piece'), d({ name: 'Long Abaya' }, 'premium-two-piece'),
      d({ name: 'Linen Set', extraCategories: ['abaya'] }, 'premium-two-piece'), d({ name: 'Long Abaya' }, 'abaya')];
  })).toEqual(['abaya', 'premium-two-piece', 'premium-two-piece', 'abaya']);
});
