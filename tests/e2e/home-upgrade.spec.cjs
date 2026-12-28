// Homepage: logo name, search with photo + price, arrangement of the sections, shared row for small categories, footer links.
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

test('small categories share one row; no category row has fewer than three products', async ({ page }) => {
  await noThirdParty(page);
  await page.goto('/');
  const more = page.locator('.home-section[data-cat="more"]');
  await expect(more).toHaveCount(1);
  const counts = await page.locator('#homeSections .home-section').evaluateAll((s) => s.map((x) => x.querySelectorAll('.ah-card').length));
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
});

test('no video listed: no empty video block on the homepage', async ({ page }) => {
  await noThirdParty(page);
  await page.route('**/video-config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.SITE_VIDEOS=[];' }));
  await page.goto('/');
  await expect(page.locator('#homeSections .home-section .ah-card').first()).toBeAttached();
  await expect(page.locator('#main-video-section')).toBeHidden();
});

test('homepage arrangement: slim header, two strips, video after the third row, reviews then the account strip, no extra blocks', async ({ page }) => {
  await noThirdParty(page);
  await page.route('**/video-config.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.SITE_VIDEOS=[{videoId:"ABCDEFGHIJK",title:"Test"}];' }));
  await page.goto('/');
  await expect(page.locator('.header-top-bar')).toBeHidden();
  await expect(page.locator('.header-announcement-bar')).toBeHidden();
  expect((await page.locator('.abaya-main-header').boundingBox()).height).toBeLessThan(80);
  await expect(page.locator('#homeSections .home-section .ah-card').first()).toBeAttached();
  const order = await page.locator('#homeSections > section').evaluateAll((s) => s.map((x) => x.id || 'row'));
  expect(order.slice(0, 4)).toEqual(['row', 'row', 'row', 'main-video-section']);
  await expect(page.locator('#main-video-section .lux-video-card')).toHaveCount(1);
  await expect(page.locator('#main-video-section')).toBeVisible();
  // rendering the rows again (stock refresh) keeps the one video block in its place
  await page.evaluate(() => window.__homeRefreshCatalog({}));
  await expect(page.locator('#main-video-section')).toHaveCount(1);
  expect((await page.locator('#homeSections > section').evaluateAll((s) => s.map((x) => x.id || 'row'))).indexOf('main-video-section')).toBe(3);
  await expect(page.locator('.home-trust, .home-budget, .home-faq, #premium-collection, #homeBestSellers, #homeRecentlyViewed')).toHaveCount(0);
  const cards = page.locator('#homeSections .home-row').first().locator('.ah-card');
  const a = await cards.nth(0).boundingBox(); const row = await page.locator('#homeSections .home-row').first().boundingBox();
  expect(Math.round(row.width / a.width)).toBe(4);
  await page.locator('.home-account').scrollIntoViewIfNeeded();
  await expect(page.locator('#ma-customer-reviews-mount .ma-review-shot').first()).toBeAttached();
  expect(await page.evaluate(() => document.getElementById('ma-customer-reviews-mount').compareDocumentPosition(document.querySelector('.home-account')) & 4)).toBe(4);
});

for (const width of [1280, 390, 320]) {
  test(`header and footer fit at ${width}px`, async ({ page }) => {
    await noThirdParty(page);
    await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg(100, 100) }));
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/');
    const mark = await page.locator('.brand-logo-img').boundingBox();
    const name = await page.locator('.brand-logo-name').boundingBox();
    expect(name.x).toBeGreaterThanOrEqual(mark.x + mark.width - 1); // beside the symbol, not under it
    await expect(page.locator('footer a[href$="/success"]')).toHaveCount(0);
    await expect(page.locator('footer a[href$="/order-track"]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
