// Automatic stock-based product visibility on real pages (store setting "Hide out-of-stock products" is on in
// product-config.js): sold-out products are not shown on the homepage rows/slider, category grid or Related
// Products; a sold-out product page cannot be bought; a stock change updates Related Products without a reload.
const { test, expect } = require('@playwright/test');

async function block(page) {
  // Live stock API and remote photos are not needed: the published catalog decides here.
  await page.route(/script\.google\.com|images\.muslimabaya\.com|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
}

function soldOutIds() {
  const out = [];
  Object.values(window.CATEGORY_PRODUCTS || {}).forEach((l) => l.forEach((x) => { if (x && !window.maCatalog.isInStock(x)) out.push(String(x.id)); }));
  return out;
}

test('homepage rows and slider show no sold-out product', async ({ page }) => {
  await block(page);
  await page.goto('/index.html');
  await expect(page.locator('.home-row .ah-card').first()).toBeAttached();
  const r = await page.evaluate(`(${soldOutIds})()`);
  expect(r.length).toBeGreaterThan(0);
  await expect(page.locator('html')).toHaveClass(/ma-hide-oos/);
  const visibleSoldOut = await page.evaluate((ids) => [...document.querySelectorAll('.home-row .ah-card, #msBoard .ms-card')]
    .filter((c) => c.offsetParent !== null && ids.some((id) => c.dataset.pid === id || (c.getAttribute('href') || '').endsWith('/' + encodeURIComponent(id)))).length, r);
  expect(visibleSoldOut).toBe(0);
});

test('category grid hides sold-out cards', async ({ page }) => {
  await block(page);
  await page.goto('/premium-two-piece.html');
  await expect(page.locator('.product-grid > .premium-card').first()).toBeAttached();
  const n = await page.evaluate(() => [...document.querySelectorAll('.product-grid > .premium-card.is-oos')].filter((c) => c.offsetParent !== null).length);
  expect(n).toBe(0);
});

test('sold-out product page: cannot be bought; Related Products follow live stock changes', async ({ page }) => {
  await block(page);
  await page.goto('/index.html');
  await expect(page.locator('.home-row .ah-card').first()).toBeAttached();
  const pid = await page.evaluate(() => {
    let id = '';
    Object.values(window.CATEGORY_PRODUCTS).some((l) => l.some((x) => { if (!window.maCatalog.isInStock(x) && window.maCatalog.isPublishedProduct(x)) { id = x.id; return true; } return false; }));
    return id;
  });
  expect(pid).toBeTruthy();
  await page.goto('/product.html?id=' + encodeURIComponent(pid));
  await expect(page.locator('#pdAddCart')).toBeDisabled();
  await expect(page.locator('#pdBuyNow')).toBeDisabled();
  const ids = await page.evaluate(`(${soldOutIds})()`);
  const related = page.locator('#pdRelatedRow .pd-rel-card');
  await expect(related.first()).toBeAttached();
  const relIds = await related.evaluateAll((as) => as.map((a) => decodeURIComponent(a.getAttribute('href').split('/').pop())));
  expect(relIds.filter((id) => ids.includes(id))).toEqual([]);

  // Live stock update: a related product sells out (leaves the row), then is restocked (comes back).
  const id = relIds[0];
  const setStock = (inStock) => page.evaluate(([id, inStock]) => {
    Object.values(window.CATEGORY_PRODUCTS).forEach((l) => l.forEach((x) => {
      if (String(x.id) !== id) return;
      if (inStock) { delete x.inStock; x.stock = 3; } else { x.inStock = false; }
    }));
    window.dispatchEvent(new CustomEvent('ma:stock-updated', { detail: { productIds: [id] } }));
  }, [id, inStock]);
  const card = page.locator(`#pdRelatedRow .pd-rel-card[href$="/${encodeURIComponent(id)}"]`);
  await setStock(false);
  await expect(card).toHaveCount(0);
  await setStock(true);
  await expect(card).toHaveCount(1);
});

test('category grid keeps sold-out cards in the page (hidden), so a live restock shows them at once', async ({ page }) => {
  await block(page);
  await page.goto('/index.html');
  await expect(page.locator('.home-row .ah-card').first()).toBeAttached();
  // Whichever category has a sold-out product today, by the storefront's own stock and publish rules.
  const category = await page.evaluate(() => Object.keys(window.CATEGORY_PRODUCTS).find((c) =>
    window.CATEGORY_PRODUCTS[c].some((x) => x && !window.maCatalog.isInStock(x) && window.maCatalog.isPublishedProduct(x))) || '');
  test.skip(!category, 'nothing in the catalog is sold out right now');
  await page.goto('/' + category + '.html');
  await expect(page.locator('.product-grid > .premium-card').first()).toBeAttached();
  const idx = await page.evaluate(() => {
    const c = document.querySelector('.product-grid > .premium-card.is-oos');
    return c ? c.getAttribute('data-product-idx') : null;
  });
  expect(idx).not.toBeNull();
  const card = page.locator(`.product-grid > .premium-card[data-product-idx="${idx}"]`);
  await expect(card).toBeHidden();
  // The live stock refresh (category-renderer refreshVisibleShopStockCards) toggles is-oos on the card.
  const flip = (oos) => page.evaluate(([idx, oos]) => document.querySelector(`.product-grid > .premium-card[data-product-idx="${idx}"]`).classList.toggle('is-oos', oos), [idx, oos]);
  await flip(false);
  await expect(card).toBeVisible();
  await flip(true);
  await expect(card).toBeHidden();
});
