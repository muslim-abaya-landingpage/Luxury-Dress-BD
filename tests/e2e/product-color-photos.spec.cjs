// Choosing a colour on the product page shows that colour's own photo, even when the owner set the
// colour photo in Product Manager but did not add it to the product's photo list; the cart keeps it.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const marker = 'id: "ABY-MAROON-1",';
if (real.indexOf(marker) === -1) throw new Error('fixture product missing');
const BLACK = '/images/uploads/tp-6-1793221122854.webp';
const OLIVE = '/images/uploads/tp-6-1793227689173-g6.webp';
const catalog = real.replace(marker, marker + '\n      colorVariants: [{color: "maroon", colorLabel: "Maroon", image: "/images/Maroon Abaya Set...jpeg"}, {color: "black", colorLabel: "Black", image: "' + BLACK + '"}, {color: "olive", colorLabel: "Olive", image: "' + OLIVE + '"}],');

test('every colour shows its own photo and the cart keeps the chosen colour and photo', async ({ page }) => {
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog }));
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.goto('/product/ABY-MAROON-1');
  const root = page.locator('.pqv-muslim-abaya').first();
  const main = page.locator('#pqvMainImg');
  for (const [label, photo] of [['Olive', OLIVE], ['Black', BLACK]]) {
    await root.locator('.pqv-color-opt[data-color-label="' + label + '"]').first().click();
    await expect(main).toHaveAttribute('src', photo);
    await expect(page.locator('.pqv-thumb.is-active')).toHaveAttribute('data-src', photo);
  }
  await root.locator('.pqv-length-opt').first().click();
  await root.locator('.pqv-act-cart[data-product-idx]:not(.pqv-wholesale-add)').first().click();
  await expect.poll(async () => (await page.evaluate(() => window.loadStoreCart({ readOnly: true }))).length).toBe(1);
  const line = (await page.evaluate(() => window.loadStoreCart({ readOnly: true })))[0];
  expect(line.color).toBe('black');
  expect(String(line.image)).toContain('tp-6-1793221122854');
});
