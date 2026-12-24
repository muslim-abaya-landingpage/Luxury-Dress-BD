// "Change price" on a phone: a big button per product, − / + steps, saved at once, put back if saving fails.
const { test, expect } = require('@playwright/test');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function open(page, fail) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}};' }));
  await page.goto('/product-manager.html');
  await expect(page.locator('#pmAllRows tr').first()).toBeVisible();
  await page.evaluate((fail) => { window.__published = null; window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => fail ? Promise.reject(new Error('offline')) : (window.__published = JSON.stringify(files), Promise.resolve({ ok: true })) }); }, fail);
}

test('raise and lower the price with the buttons, then save', async ({ page }) => {
  await open(page, false);
  const button = page.locator('#pmAllRows .pm-row-price').first();
  const box = await button.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThan(180);
  await button.tap();
  const sheet = page.locator('#pmPriceSheet');
  await expect(sheet).toBeVisible();
  const b = await sheet.boundingBox();
  expect(b.x).toBe(0); expect(Math.round(b.width)).toBe(390); expect(Math.round(b.y + b.height)).toBe(844);
  await expect(sheet.getByRole('button', { name: 'Save price' })).toBeInViewport();
  const input = sheet.locator('[data-price-now]').first();
  const from = Number(await input.inputValue());
  await sheet.locator('[data-step="-1"]').first().tap();
  await sheet.locator('[data-step="-1"]').first().tap();
  await expect(input).toHaveValue(String(from - 100));
  await expect(sheet.locator('.pm-price-diff').first()).toContainText('100 less');
  await sheet.locator('[data-step="1"]').first().tap();
  await sheet.getByRole('button', { name: 'Save price' }).tap();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__published && window.__published.length > 0)).toBe(true);
  await page.locator('#pmAllRows .pm-row-price').first().tap();
  await expect(input).toHaveValue(String(from - 50));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('wrong prices are refused and a failed save changes nothing', async ({ page }) => {
  await open(page, true);
  const listed = await page.locator('#pmAllRows tr').first().locator('.pm-row-meta').textContent();
  await page.locator('#pmAllRows .pm-row-price').first().tap();
  const sheet = page.locator('#pmPriceSheet'), save = sheet.getByRole('button', { name: 'Save price' });
  const input = sheet.locator('[data-price-now]').first(), from = await input.inputValue();
  await input.fill('0'); await save.tap();
  await expect(sheet.locator('.pm-price-msg')).toContainText('above 0');
  await input.fill('900'); await sheet.locator('[data-price-was]').first().fill('800'); await save.tap();
  await expect(sheet.locator('.pm-price-msg')).toContainText('higher than the new price');
  await sheet.locator('[data-price-was]').first().fill('1100'); await save.tap();
  await expect(sheet.locator('.pm-price-msg')).toContainText('Not saved: offline');
  await sheet.getByRole('button', { name: 'Cancel' }).tap();
  await expect(page.locator('#pmAllRows tr').first().locator('.pm-row-meta')).toHaveText(listed);
  await page.locator('#pmAllRows .pm-row-price').first().tap();
  await expect(input).toHaveValue(from);
});

test('colours and sizes that cost the same change together with the product price', async ({ page }) => {
  // One more size with a different price, added before the page copies the catalog.
  await page.addInitScript(() => {
    let data;
    Object.defineProperty(window, 'CATEGORY_PRODUCTS', { configurable: true, get() { return data; }, set(v) {
      const p = Object.values(v || {}).flat().find((x) => x && x.id === 'KURTI-01');
      if (p) { p.price = 990; delete p.regularPrice; p.variations = [{ size: '38', price: 990, regularPrice: 1050 }, { size: '40', price: 990, regularPrice: 1050 }, { size: '60', price: 1300 }]; }
      data = v;
    } });
  });
  await open(page, false);
  await page.locator('#pmAllSearch').fill('KURTI-01');
  await page.locator('#pmAllRows tr').first().locator('.pm-row-price').tap();
  const sheet = page.locator('#pmPriceSheet');
  await expect(sheet.locator('.pm-price-row')).toHaveCount(2);
  await expect(sheet.locator('.pm-price-row').nth(1)).toContainText('60 price');
  await expect(sheet.locator('[data-price-was]').first()).toHaveValue('1050');
  await sheet.locator('[data-price-now]').first().fill('941');
  await sheet.getByRole('button', { name: 'Save price' }).tap();
  await expect(sheet).toHaveCount(0);
  const out = await page.evaluate(() => window.__published);
  expect((out.match(/price(?:\\")?:\s*941\b/g) || []).length).toBe(3); // the product and its two sizes
  expect(out).toMatch(/price(?:\\")?:\s*1300\b/);
});
