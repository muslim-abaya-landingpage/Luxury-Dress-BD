// Homepage: logo name, search with photo + price, trust strip, budget links, best sellers, recently viewed,
// shared row for small categories, FAQ, chat bubble size and footer links.
const { test, expect } = require('@playwright/test');
const noThirdParty = (page) => page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|clarity/, (r) => r.abort());
const svg = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}"/></svg>`;

test('a symbol-only uploaded logo keeps the store name, before and after search', async ({ page }) => {
  await noThirdParty(page);
  await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg(100, 100) }));
  await page.goto('/');
  await expect(page.locator('.brand-logo-img')).toHaveAttribute('src', /brand-logo-/);
  await expect(page.locator('.brand-logo-name')).toBeVisible();
  await page.click('#navSearchOpen');
  await page.click('#siteSearchClose');
  await expect(page.locator('.brand-logo-name')).toBeVisible();
  await expect(page.locator('.brand-logo-name')).toHaveCount(1);
});

test('a wide uploaded logo is shown alone; a missing one leaves the full default logo', async ({ page }) => {
  await noThirdParty(page);
  await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg(400, 80) }));
  await page.goto('/');
  await expect(page.locator('.brand-logo-img')).toHaveAttribute('src', /brand-logo-/);
  await expect(page.locator('.brand-logo-name')).toHaveCount(0);
  await page.unroute(/images\.muslimabaya\.com/);
  await page.route(/images\.muslimabaya\.com/, (r) => r.abort());
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.locator('.brand-logo-img')).toHaveAttribute('src', /logo-muslim-abaya\.svg/);
});

test('search shows photo and price and opens the product; nothing found says so', async ({ page }) => {
  await noThirdParty(page);
  await page.goto('/');
  await page.click('#navSearchOpen');
  await page.fill('#siteSearchInput', 'abaya');
  const first = page.locator('#siteSearchResults li a').first();
  await expect(first).toHaveAttribute('href', /\/product\//);
  await expect(first.locator('img')).toHaveCount(1);
  await expect(first.locator('.site-search-price')).toContainText('৳');
  await expect(page.locator('.site-search-more')).toBeVisible();
  await page.fill('#siteSearchInput', 'zzzqqq<b>');
  await expect(page.locator('.site-search-empty')).toContainText('zzzqqq<b>');
});

test('best sellers appear only with enough real data; recently viewed follows opened products', async ({ page }) => {
  await noThirdParty(page);
  let ids = ['DR-05', 'KURTI-01'];
  await page.route('**/api/best-sellers', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, ids }) }));
  await page.goto('/product/ABY-MAROON-1');
  await page.goto('/');
  await expect(page.locator('#homeRecentlyViewed .ah-card')).toHaveCount(1);
  await expect(page.locator('#homeRecentlyViewed .ah-card')).toHaveAttribute('data-pid', 'ABY-MAROON-1');
  await Promise.all([page.waitForResponse('**/api/best-sellers'), page.mouse.wheel(0, 300)]);
  await expect(page.locator('#homeBestSellers')).toBeHidden(); // two are not enough for a row
  ids = await page.evaluate(() => ['NOT-A-PRODUCT'].concat([...document.querySelectorAll('#homeSections .ah-card:not(.ah-card-oos)')].slice(0, 5).map((c) => c.dataset.pid).reverse()));
  await page.reload();
  await expect(page.locator('#homeRecentlyViewed .ah-card')).toHaveCount(1);
  await page.mouse.wheel(0, 300);
  await expect(page.locator('#homeBestSellers .ah-card')).toHaveCount(5);
  expect(await page.locator('#homeBestSellers .ah-card').evaluateAll((c) => c.map((x) => x.dataset.pid))).toEqual(ids.slice(1));
});

test('small categories share one row with links; no category row has fewer than three products', async ({ page }) => {
  await noThirdParty(page);
  await page.goto('/');
  const more = page.locator('.home-section[data-cat="more"]');
  await expect(more).toHaveCount(1);
  await expect(more.locator('.home-more-links a[href="/borka"]')).toHaveCount(1);
  const counts = await page.locator('#homeSections .home-section').evaluateAll((s) => s.map((x) => x.querySelectorAll('.ah-card').length));
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
});

test('budget link opens all products with that price range', async ({ page }) => {
  await noThirdParty(page);
  await page.goto('/');
  await expect(page.locator('.home-budget-row a').nth(1)).toHaveAttribute('href', '/category?all=1&min=500&max=1000');
  await page.locator('.home-budget-row a').nth(1).click();
  await expect(page.locator('#shopCount')).toContainText('৳500 – 1000');
  const prices = await page.locator('#productGrid .premium-card:not(.is-hidden)').evaluateAll((c) => c.map((x) => Number(x.dataset.price)));
  expect(prices.length).toBeGreaterThan(0);
  prices.forEach((p) => { expect(p).toBeGreaterThanOrEqual(500); expect(p).toBeLessThanOrEqual(1000); });
  await page.locator('.cat-clear').click();
  await expect(page.locator('#productGrid .premium-card.is-hidden')).toHaveCount(0);
});

for (const width of [1280, 390, 320]) {
  test(`trust strip, FAQ and footer fit at ${width}px`, async ({ page }) => {
    await noThirdParty(page);
    await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg(100, 100) }));
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/');
    await expect(page.locator('.home-trust li')).toHaveCount(4);
    const mark = await page.locator('.brand-logo-img').boundingBox();
    const name = await page.locator('.brand-logo-name').boundingBox();
    expect(name.x).toBeGreaterThanOrEqual(mark.x + mark.width - 1); // beside the symbol, not under it
    await page.locator('.home-faq summary').nth(2).click();
    await expect(page.locator('#homeFaqDelivery')).toContainText('৳৮০');
    await expect(page.locator('footer a[href$="/success"]')).toHaveCount(0);
    await expect(page.locator('footer a[href$="/order-track"]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
