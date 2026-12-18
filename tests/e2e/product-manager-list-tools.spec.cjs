// Product list (Dec 2026): one save rule, fewer duplicate filters, Screen Options, restock / incomplete views,
// units sold in the last 30 days, remembered filters, and rarely used WooCommerce fields folded away.
const { test, expect } = require('@playwright/test');

async function stub(page, opts = {}) {
  const profit = opts.profit === undefined ? 'null' : JSON.stringify(opts.profit);
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body:
    'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}' +
    (opts.profitAll ? ',getProductProfit:function(){var all=[];Object.keys(window.CATEGORY_PRODUCTS).forEach(function(k){(window.CATEGORY_PRODUCTS[k]||[]).forEach(function(p){all.push({productId:p.id,qty:' + opts.profitAll + '});});});return Promise.resolve({ok:true,products:all});}' :
     opts.profit === undefined ? '' : ',getProductProfit:function(){var r=' + profit + ';return r?Promise.resolve(r):Promise.reject(new Error("OWNER_ONLY"));}') + '};' }));
  if (opts.noImageFor) {
    // Remove one product's photo as the catalog script assigns window.CATEGORY_PRODUCTS.
    await page.addInitScript((id) => {
      let data;
      Object.defineProperty(window, 'CATEGORY_PRODUCTS', {
        configurable: true,
        get() { return data; },
        set(v) { Object.keys(v || {}).forEach((k) => (v[k] || []).forEach((p) => { if (p && p.id === id) p.image = ''; })); data = v; }
      });
    }, opts.noImageFor);
  }
}
async function withPublisher(page, fail) {
  await page.evaluate((fail) => { window.__published = null; window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => fail ? Promise.reject(new Error('offline')) : (window.__published = files, Promise.resolve({ ok: true })) }); }, fail);
}

test('duplicate filters are gone: no stock dropdown, no Filter button, product type has only Simple / Variable', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await expect(page.locator('#pmAllRows tr').first()).toBeVisible();
  await expect(page.locator('#pmOverviewStock')).toHaveCount(0);
  await expect(page.locator('#pmFilterBtn')).toHaveCount(0);
  await expect(page.locator('#pmOverviewType option')).toHaveText(['Filter by product type', 'Simple product', 'Variable product']);
  // the stock tabs still filter
  await page.click('[data-overview-stock="out"]');
  const marks = await page.locator('#pmAllRows tr .column-stock mark').allTextContents();
  expect(marks.length).toBeGreaterThan(0);
  expect(marks.every((m) => m === 'Out of stock')).toBe(true);
});

test('Featured star saves at once; a failed save puts it back', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  const star = () => page.locator('#pmAllRows tr').nth(1).locator('.pm-star');
  const before = await star().getAttribute('aria-pressed');
  await withPublisher(page, true);
  await star().click();
  await expect(page.locator('body')).toContainText('Featured not saved');
  await expect(star()).toHaveAttribute('aria-pressed', before);

  await withPublisher(page, false);
  await star().click();
  await expect.poll(() => page.evaluate(() => !!window.__published)).toBe(true);
  await expect(star()).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
});

test('Restock tab lists out-of-stock first, then the lowest quantity', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await page.click('[data-overview-stock="restock"]');
  const count = Number((await page.locator('[data-overview-stock="restock"] .count').textContent()).replace(/\D/g, ''));
  expect(count).toBeGreaterThan(0);
  const marks = await page.locator('#pmAllRows tr .column-stock mark').allTextContents();
  expect(marks.every((m) => m === 'Out of stock' || m === 'Low stock')).toBe(true);
  const firstLow = marks.indexOf('Low stock');
  if (firstLow !== -1) expect(marks.slice(firstLow).every((m) => m === 'Low stock')).toBe(true);
});

test('Restock tab suggests how many to order from the last 30 days of sales', async ({ page }) => {
  await stub(page, { profitAll: 5 }); // every product sold 5 in 30 days
  await page.goto('/product-manager.html');
  await page.click('[data-overview-stock="restock"]');
  const first = page.locator('#pmAllRows tr').first();
  await expect(first.locator('.column-stock mark')).toHaveText('Out of stock');
  await expect(first.locator('.pm-restock-hint')).toHaveText('Order ~5'); // 5 sold, 0 in stock
  // the suggestion shows only on the Restock tab
  await page.click('[data-overview-stock="out"]');
  await expect(page.locator('#pmAllRows .pm-restock-hint')).toHaveCount(0);
});

test('a product without a photo is marked incomplete and has its own tab', async ({ page }) => {
  await stub(page, { noImageFor: 'ABY-MAROON-1' });
  await page.goto('/product-manager.html');
  await expect(page.locator('[data-overview-stock="incomplete"] .count')).toHaveText('(1)');
  await page.click('[data-overview-stock="incomplete"]');
  await expect(page.locator('#pmAllRows tr')).toHaveCount(1);
  await expect(page.locator('#pmAllRows tr .pm-incomplete')).toContainText('Incomplete: no photo');
});

test('units sold in the last 30 days: shown, sortable, and a dash when the data is not available', async ({ page }) => {
  await stub(page, { profit: { ok: true, products: [{ productId: 'ABY-BLACK-3', qty: 9 }, { productId: 'ABY-MAROON-1', qty: 4 }] } });
  await page.goto('/product-manager.html');
  const maroon = page.locator('#pmAllRows tr').filter({ hasText: 'ABY-MAROON-1' }).first();
  await expect(maroon.locator('.column-sold')).toHaveText('4');
  await page.locator('thead [data-sort="sold"]').click(); // ascending
  await page.locator('thead [data-sort="sold"]').click(); // descending
  await expect(page.locator('#pmAllRows tr').first().locator('.column-sold')).toHaveText('9');

  const other = await page.context().newPage();
  await stub(other, { profit: null }); // e.g. a staff account (owner-only report)
  await other.goto('/product-manager.html');
  await expect(other.locator('#pmAllRows tr').first().locator('.column-sold')).toHaveText('–');
});

test('Screen Options hides columns and sets rows per page; columns and page size are remembered, filters are not', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await expect(page.locator('#pmScreenOptsPanel')).toBeHidden();
  await page.click('#pmScreenOpts');
  await page.uncheck('[data-col-toggle="tags"]');
  await expect(page.locator('#pmAllRows tr').first().locator('.column-tags')).toBeHidden();
  await page.selectOption('#pmPerPage', '50');
  await expect(page.locator('#pmAllRows tr')).toHaveCount(50);
  await page.selectOption('#pmOverviewCategory', 'abaya');
  // A filter that hides products says so, with a one-click way back to every product.
  await expect(page.locator('.pm-filter-warn').first()).toContainText('filter on: category');
  await expect(page.locator('[data-pm-show-all]').first()).toBeVisible();

  // The list always reopens on all products in every category (an old filter used to hide products).
  await page.reload();
  await expect(page.locator('#pmOverviewCategory')).toHaveValue('');
  await expect(page.locator('#pmAllRows tr')).toHaveCount(50);
  await expect(page.locator('.pm-filter-warn')).toHaveCount(0);
  await expect(page.locator('#pmAllRows tr').first().locator('.column-tags')).toBeHidden();
  await expect(page.locator('#pmPerPage')).toHaveValue('50');

  // "Show all products" clears a filter set in this visit.
  await page.selectOption('#pmOverviewCategory', 'abaya');
  await page.locator('[data-pm-show-all]').first().click();
  await expect(page.locator('#pmOverviewCategory')).toHaveValue('');

  // A search link starts from a clean list.
  await page.goto('/product-manager.html?q=maroon');
  await expect(page.locator('#pmOverviewCategory')).toHaveValue('');
});

test('editor: rarely used WooCommerce fields are folded away; "Show all options" shows them and is remembered', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await page.locator('#pmAllRows tr').first().locator('.pm-row-title').click();
  await expect(page.locator('[data-etab="shipping"]')).toBeHidden();
  await expect(page.locator('[data-etab="linked"]')).toBeHidden();
  await expect(page.locator('input[data-ef="virtual"]')).toBeHidden();
  await expect(page.locator('[data-etab="inventory"]')).toBeVisible();
  await page.click('[data-etab="inventory"]');
  await expect(page.locator('[data-ef="gtin"]')).toBeHidden();
  await expect(page.locator('[data-ef="sku"]')).toBeVisible();
  await page.check('#pmAdvToggle');
  await expect(page.locator('[data-ef="gtin"]')).toBeVisible();
  await expect(page.locator('[data-etab="shipping"]')).toBeVisible();
  await page.reload();
  await page.locator('#pmAllRows tr').first().locator('.pm-row-title').click();
  await expect(page.locator('[data-etab="shipping"]')).toBeVisible();
});
