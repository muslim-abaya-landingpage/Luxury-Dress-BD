// Category pages: photo tiles for the categories and one line of colour / price filters, all worked out from the
// catalog (category-renderer.js SECTION 10), so a newly uploaded product needs no setup.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const make = (id, price, colors, extra) => Object.assign({
  id, name: 'Test ' + id, price, image: '/images/Baby-Pink-Floral-Print.jpeg', sizes: ['38'], colorLabel: colors.join(', '),
  colorVariants: colors.map((c, i) => ({ color: c.toLowerCase(), colorLabel: c, image: i ? '/images/Black-White-Polka-Dots.jpeg' : '/images/Baby-Pink-Floral-Print.jpeg' }))
}, extra);

/** Serves the shop with this list of kaftans, as after a save in Product Manager. */
async function withKaftans(page, products) {
  await page.route(/googletagmanager|script\.google\.com|connect\.facebook|\/api\//, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({
    contentType: 'application/javascript', body: real + '\nwindow.CATEGORY_PRODUCTS.kaftan = ' + JSON.stringify(products) + ';'
  }));
  // The shop's real photo list is matched to products by position; without this the first test kaftan gets the real one's photo.
  const links = fs.readFileSync(path.join(__dirname, '../../product-links-data.js'), 'utf8');
  await page.route(/\/product-links-data\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: links + '\nwindow.PRODUCT_LINKS_DATA.kaftan = [];' }));
}
const colors = (page) => page.locator('.cat-swatch').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const cards = (page) => page.locator('#productGrid .premium-card:visible');

test('new products bring their own colours and price steps; different names of one colour share a circle', async ({ page }) => {
  await withKaftans(page, [make('k1', 550, ['Classic Black']), make('k2', 700, ['BLACK']), make('k3', 1100, ['White / Lilac']),
    make('k4', 1200, ['Charcoal Black']), make('k5', 1900, ['Zanzibar']), make('k6', 2100, ['কালো'])]);
  await page.goto('/kaftan.html');
  await expect(cards(page)).toHaveCount(6);
  expect(await colors(page)).toEqual(['Black', 'White', 'Purple', 'Other colors']);
  await expect(page.locator('.cat-price')).toHaveText(['Under ৳1000', '৳1000 – 1499', '৳1500 & above']);
  await page.locator('.cat-swatch[aria-label="Black"]').click();
  await expect(cards(page)).toHaveCount(4);
  await page.locator('.cat-price').first().click();
  await expect(cards(page)).toHaveCount(2);
  await expect(page.locator('#shopCount')).toHaveText('2 products · Black · Under ৳1000');
  await expect(page.locator('.cat-swatch[aria-label="White"]')).toBeDisabled();
  await page.locator('.cat-clear').click();
  await expect(cards(page)).toHaveCount(6);
  await expect(page.locator('.cat-clear')).toBeHidden();
});

test('a chosen colour shows the product in that colour and links to it; Clear brings the first photo back', async ({ page }) => {
  await withKaftans(page, [make('k1', 550, ['Maroon', 'Pink']), make('k2', 700, ['Black'])]);
  await page.goto('/kaftan.html');
  const card = cards(page).first(), photo = card.locator('.card-img-primary');
  await expect(photo).toHaveAttribute('src', /Baby-Pink-Floral-Print/);
  await page.locator('.cat-swatch[aria-label="Pink"]').click();
  await expect(cards(page)).toHaveCount(1);
  await expect(photo).toHaveAttribute('src', /Black-White-Polka-Dots/);
  await expect(card.locator('a.card-cta')).toHaveAttribute('href', /color=pink/);
  await page.locator('.cat-clear').click();
  await expect(photo).toHaveAttribute('src', /Baby-Pink-Floral-Print/);
});

test('one product: no empty filter, no sort', async ({ page }) => {
  await withKaftans(page, [make('k1', 550, ['Maroon', 'Pink', 'Black'])]);
  await page.goto('/kaftan.html');
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator('#shopCount')).toHaveText('1 product');
  await expect(page.locator('.cat-swatch, .cat-price, #shopSort')).toHaveCount(0);
});

test('sold-out products hidden from the shop leave the colours, prices and count too', async ({ page }) => {
  await withKaftans(page, [make('k1', 550, ['Maroon']), make('k2', 700, ['Black']), make('k3', 800, ['Yellow'], { stock: 0, trackStock: true, inStock: false, stockStatus: 'outofstock' })]);
  await page.goto('/kaftan.html');
  await expect(page.locator('#productGrid .premium-card')).toHaveCount(3);
  await page.evaluate(() => {
    document.documentElement.classList.add('ma-hide-oos');
    window.dispatchEvent(new CustomEvent('ma:stock-updated'));
  });
  const soldOut = await page.locator('#productGrid .premium-card.is-oos').count();
  expect(soldOut).toBe(1);
  await expect(page.locator('#shopCount')).toHaveText('2 products');
  expect(await colors(page)).toEqual(['Black', 'Maroon']);
});

for (const [name, width] of [['phone', 360], ['desktop', 1280]]) {
  test('every category has a tile with a photo; switching keeps the filter working on ' + name, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width, height: 800 });
    // Prices and stock change from the admin panel: give the kurtis two prices, all in stock, so there is a price to choose.
    await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: real +
      "\nwindow.CATEGORY_PRODUCTS['tops-kurti'].forEach(function(p,i){delete p.inStock;p.stock=9;p.price=i%2?250:350;});" }));
    await page.goto('/abaya.html');
    await expect(page.locator('.cat-tile.is-active')).toHaveText('Abaya');
    const tiles = await page.locator('.cat-tile').count();
    expect(tiles).toBeGreaterThan(3);
    await expect(page.locator('.cat-tile img')).toHaveCount(tiles);
    await page.locator('.cat-swatch').first().click();
    await page.locator('.cat-tile', { hasText: 'Tops/Kurti' }).click();
    await expect(page.locator('.cat-tile.is-active')).toHaveText('Tops/Kurti');
    await expect(page.locator('.cat-swatch[aria-pressed="true"]')).toHaveCount(0);
    const all = await cards(page).count();
    const price = page.locator('.cat-price').first();
    await expect(price).toBeInViewport();
    await price.click();
    expect(await cards(page).count()).toBeLessThan(all);
    await page.selectOption('#shopSort', 'price-desc');
    const shown = await cards(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-price'))));
    expect(shown).toEqual(shown.slice().sort((a, b) => b - a));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('search and the full catalogue use the same bar', async ({ page }) => {
  await page.goto('/category.html?all=1');
  await expect(cards(page).first()).toBeVisible();
  await expect(page.locator('.cat-swatch').first()).toBeVisible();
  await expect(page.locator('.cat-tile').first()).toBeVisible();
});
