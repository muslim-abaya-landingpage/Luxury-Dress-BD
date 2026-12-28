// The floating order bar on phones (product page): real taps on Add to Cart / অর্ডার করুন / Send Message must do
// the same as the page's own buttons, and the bar mirrors the chosen colour, size, price and stock.
// Before those buttons are reached (first screen) the bar is one slim line: price + অর্ডার করুন.
// Regression (Dec 2026): all three did nothing — scripted clicks were ignored and the chat button had no target.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.use({ viewport: { width: 400, height: 820 }, hasTouch: true, isMobile: true });

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const catalog = (stock) => real + '\n(function(){var p=(window.CATEGORY_PRODUCTS.abaya||[]).find(function(x){return x.id==="ABY-MAROON-1";});if(p){' +
  'p.colorLabel="Maroon, Navy";p.color="maroon";p.colorVariants=[{color:"maroon",colorLabel:"Maroon",image:p.image},{color:"navy",colorLabel:"Navy",image:(window.CATEGORY_PRODUCTS.abaya.find(function(x){return x.id==="ABY-BLACK-3";})||{}).image}];' +
  'p.images=[p.colorVariants[1].image];delete p.stock;p.stockVariants=' + JSON.stringify(stock || {}) + ';}})();\n';
const productConfig = fs.readFileSync(path.join(__dirname, '../../product-config.js'), 'utf8');

const bar = (page) => page.locator('#stickyOrderBar');
const cartLines = (page) => page.evaluate(() => (window.loadStoreCart ? window.loadStoreCart({ readOnly: true }) : []));

async function open(page, stock) {
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog(stock) }));
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com|\/api\/stock/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.goto('/product/ABY-MAROON-1');
  await expect(page.locator('.pqv-act-buy')).toBeVisible();
}
// One jump, like a fast flick that never paints the buttons on the way.
async function scrollPast(page) {
  await page.evaluate(() => {
    const row = document.querySelector('.pqv-actions-row');
    window.scrollTo({ top: row.getBoundingClientRect().bottom + window.scrollY + 300, behavior: 'instant' });
  });
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).not.toHaveClass(/is-compact/);
}

test('Add to Cart in the bar adds the chosen size and opens the bag', async ({ page }) => {
  await open(page);
  await page.locator('.pqv-body-opt', { hasText: '44' }).click();
  await page.locator('.pqv-length-opt', { hasText: '52' }).click();
  await scrollPast(page);
  await expect(bar(page).locator('.sob-pick')).toContainText('Maroon · Body 44 · Length 52');
  await expect(bar(page).locator('.sob-price')).toHaveText((await page.locator('#pqvPrice').innerText()).trim());
  await bar(page).locator('.sob-cart').tap();
  await expect(page.locator('body')).toHaveClass(/cart-drawer-open/);
  await expect(bar(page)).toBeHidden();
  const lines = await cartLines(page);
  expect(lines).toHaveLength(1);
  expect(lines[0].size).toBe('Body 44 · Length 52');
  expect(lines[0].quantity).toBe(1);
});

test('অর্ডার করুন in the bar opens the order form and leaves the bag alone', async ({ page }) => {
  await open(page);
  await page.locator('.pqv-length-opt', { hasText: '52' }).click();
  await scrollPast(page);
  await bar(page).locator('.sob-buy').tap();
  await expect(page.locator('html')).toHaveClass(/ma-cop-lock/);
  await expect(page.getByText('ক্যাশ অন ডেলিভারি').first()).toBeVisible();
  expect(await cartLines(page)).toHaveLength(0);
});

test('Send Message in the bar opens the live chat with this product', async ({ page }) => {
  await open(page);
  await scrollPast(page);
  await bar(page).locator('.sob-msg').tap();
  await expect(page.locator('#maChatPanel')).toHaveClass(/is-open/);
  await expect(page.locator('#maChatPanel')).toContainText('Maroon Abaya Set');
});

test('a sold-out colour: no ordering from the bar, chat stays; the product line leads back to the choices', async ({ page }) => {
  await open(page, { 'maroon · 52': { tracked: true, available: 3 }, 'navy · 52': { tracked: true, available: 0 } });
  await page.locator('.pqv-color-opt[data-color-label="Navy"]').click();
  await scrollPast(page);
  await expect(bar(page).locator('.sob-cart')).toBeDisabled();
  await expect(bar(page).locator('.sob-buy')).toBeHidden();
  await expect(bar(page).locator('.sob-msg')).toBeVisible();
  await expect(bar(page).locator('.sob-pick')).toHaveClass(/is-missing/);
  await bar(page).locator('.sob-info').tap();
  await expect(page.locator('.pqv-color-opt').first()).toBeInViewport();
  await expect(bar(page)).toBeHidden();
  await page.locator('.pqv-color-opt[data-color-label="Maroon"]').click();
  await scrollPast(page);
  await expect(bar(page).locator('.sob-cart')).toBeEnabled();
  await expect(bar(page).locator('.sob-buy')).toBeVisible();
});

test('a required size not chosen yet: the bar says so, and ordering moves to that field', async ({ page }) => {
  const templates = { t1: { id: 't1', name_bn: '', name_en: 'Own', fields: [
    { key: 'chest', label_bn: 'বুকের মাপ', label_en: 'Chest', required: true, enabled: true, allowCustom: true, default: '', legacy: [], options: [] },
  ] } };
  const products = { 'ABY-MAROON-1': { enabled: true, template: 't1', useTemplate: true } };
  await page.route(/\/product-config\.js(\?.*)?$/, (r) => r.fulfill({
    contentType: 'application/javascript',
    body: productConfig + '\n;window.MA_SIZE_CONFIG = ' + JSON.stringify({ version: 7, categories: { abaya: { template: 't1', enabled: true } }, templates, products }).replace(/</g, '\\u003c') + ';\n',
  }));
  await open(page);
  await expect(page.locator('.ma-sz-field')).toHaveCount(1);
  await scrollPast(page);
  await expect(bar(page).locator('.sob-pick')).toHaveText('সাইজ বেছে নিন');
  await bar(page).locator('.sob-buy').tap();
  await expect(page.locator('.ma-sz-field.is-invalid').first()).toBeInViewport();
  await expect(page.locator('html')).not.toHaveClass(/ma-cop-lock/);
});

test('a sale product: old price crossed out, current price alone in bold', async ({ page }) => {
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com|\/api\/stock/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript',
    body: real + '\n(function(){var p=window.CATEGORY_PRODUCTS.kaftan.find(function(x){return x.id==="premium-linen-kaftan";});p.price=1080;p.regularPrice=1200;delete p.stock;delete p.stockVariants;})();\n' }));
  await page.goto('/product/premium-linen-kaftan');
  await expect(page.locator('#pqvPrice .ma-price-was')).toBeVisible();
  await scrollPast(page);
  await expect(bar(page).locator('.sob-now')).toHaveText('৳1080');
  await expect(bar(page).locator('.sob-was')).toHaveText('৳1200');
  await expect(bar(page).locator('.sob-price')).not.toContainText('%');
});

test('first screen: price and order button are there before any scroll; the bar gives way to the page buttons', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(bar(page)).toHaveClass(/is-compact/);
  await expect(bar(page).locator('.sob-now')).toBeInViewport();
  await expect(bar(page).locator('.sob-buy')).toBeInViewport();
  await expect(bar(page).locator('.sob-cart')).toBeHidden();
  expect((await bar(page).boundingBox()).height).toBeLessThan(75);
  const nav = await page.locator('#mobile-bottom-nav').boundingBox();
  const box = await bar(page).boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 1);
  await page.locator('.pqv-actions-row').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(bar(page)).toBeHidden();
});

test('first screen order: several colours/sizes are shown first, the next tap opens the form', async ({ page }) => {
  await open(page);
  await bar(page).locator('.sob-buy').tap();
  await expect(page.locator('.pqv-color-opt').first()).toBeInViewport();
  await expect(page.locator('html')).not.toHaveClass(/ma-cop-lock/);
  // Back at the top the choices were already seen: the tap orders.
  await expect(page.locator('.pqv-length-opt').first()).toBeInViewport();
  await page.waitForTimeout(700);
  const cover = await page.evaluate(() => document.querySelector('.pqv-config').getBoundingClientRect().top - document.querySelector('#site-header-mount').getBoundingClientRect().bottom);
  expect(cover).toBeGreaterThanOrEqual(0); // the first choice is not under the header
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(bar(page)).toHaveClass(/is-compact/);
  await bar(page).locator('.sob-buy').tap();
  await expect(page.locator('html')).toHaveClass(/ma-cop-lock/);
});

test('first screen order: a product with one size and one colour opens the form at once', async ({ page }) => {
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com|\/api\/stock/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: real }));
  await page.goto('/product/DR-4');
  await expect(bar(page)).toHaveClass(/is-compact/);
  await bar(page).locator('.sob-buy').tap();
  await expect(page.locator('html')).toHaveClass(/ma-cop-lock/);
});

test('a sold-out product: no order button on the first screen, chat instead', async ({ page }) => {
  const body = catalog({ 'maroon · 52': { tracked: true, available: 0 }, 'navy · 52': { tracked: true, available: 0 } });
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body }));
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com|\/api\/stock/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.goto('/product/ABY-MAROON-1');
  await expect(bar(page)).toHaveClass(/is-compact/);
  await expect(bar(page).locator('.sob-buy')).toBeHidden();
  await expect(bar(page).locator('.sob-msg')).toBeVisible();
});

test('the review section makes no uncalculated rating or customer-count claim', async ({ page }) => {
  await open(page);
  await page.locator('#site-footer-mount').scrollIntoViewIfNeeded();
  await expect(page.locator('.ma-reviews-wrap')).toBeAttached();
  await expect(page.locator('.ma-reviews-wrap')).not.toContainText(/4\.9|2,400|\d+\+? reviews/i);
});
