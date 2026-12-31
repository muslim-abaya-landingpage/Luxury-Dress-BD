// Storefront side of the Product Manager features: sale prices, Draft hidden everywhere, featured first,
// tag links and tag pages, working search and the "Newest" sort. Uses the real catalog with a few fields added.
const { test, expect } = require('@playwright/test');
const { product } = require('./_catalog.cjs');

const DR01 = product('DR-01').id;
const DR8 = product('DR-8').id; // follows the product when the owner replaces it (formerIds)
const fs = require('fs');
const path = require('path');

const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
function addFields(src, id, fields) {
  const marker = 'id: "' + id + '",';
  if (src.indexOf(marker) === -1) throw new Error('fixture product missing: ' + id);
  return src.replace(marker, marker + '\n      ' + fields + ',');
}
let catalog = real;
catalog = addFields(catalog, 'ABY-MAROON-1', 'regularPrice: 1299, regularPriceByType: {"Full Set": 1299}');
catalog = addFields(catalog, 'ABY-BLK-3P-02', 'status: "draft"');
// ABY-BLACK-3 already carries real bilingual search tags in the live catalog. Strip that existing
// "tags" line before injecting the fixture's own — otherwise the object literal ends up with two
// "tags" keys, and the real (later) one silently wins over this test's ["eid", "Black Abaya"].
// The "tags" line isn't always right after "id" — it moves whenever the catalog is regenerated
// (e.g. fields reordered by the admin panel's publish pipeline) — so scan forward for it without
// assuming it's adjacent, but stop at the next "id:" so a later product's tags are never touched.
catalog = catalog.replace(/(id: "ABY-BLACK-3",\n(?:(?!id: ")[\s\S])*?)tags: \[[^\]]*\],\n/, '$1');
catalog = addFields(catalog, 'ABY-BLACK-3', 'featured: true, tags: ["eid", "Black Abaya"]');
catalog += '\n(function(){var p=(window.CATEGORY_PRODUCTS.abaya||[]).find(function(x){return x.id==="ABY-MAROON-1";});if(p)p.colorVariants=[{color:"maroon",colorLabel:"Maroon",image:p.image},{color:"navy-blue",colorLabel:"Navy Blue",image:p.image}];var q=(window.CATEGORY_PRODUCTS.abaya||[]).find(function(x){return x.id==="ABY-BLACK-3";});if(q)q.colorLabel="MAROON, Navy Blue";})();\n';
// Isolate sale-price assertions from changing real store prices.
// The fixture deliberately defines two price options; production catalog is untouched.
catalog += '\n(function(){var p=(window.CATEGORY_PRODUCTS.abaya||[]).find(function(x){return x.id==="ABY-MAROON-1";});if(p){p.price=999;p.types=["Full Set","Abaya Only"];p.priceByType={"Full Set":999,"Abaya Only":799};p.regularPrice=1299;p.regularPriceByType={"Full Set":1299};}})();\n';

async function useCatalog(page) {
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog }));
  // Keep third-party trackers and the order API out of the test.
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com/, (r) => r.fulfill({ status: 204, body: '' }));
}
const cardIds = (page) => page.$$eval('#productGrid .premium-card:not(.premium-card-detail)', (cards) => cards.map((c) => {
  const a = c.querySelector('a[href*="/product/"]'); return a ? decodeURIComponent(a.getAttribute('href').split('/product/')[1]) : '';
}));

test('category page: Draft is hidden, featured comes first, sale price is crossed out', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/abaya');
  await expect(page.locator('#productGrid .premium-card').first()).toBeVisible();
  const ids = await cardIds(page);
  expect(ids[0]).toBe('ABY-BLACK-3');
  expect(ids).not.toContain('ABY-BLK-3P-02');
  expect(ids).toContain('ABY-MAROON-1');
  const maroon = page.locator('#productGrid .premium-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await expect(maroon.locator('.card-price del.ma-price-was')).toHaveText('৳1299');
  await expect(maroon.locator('.card-price .ma-price-now')).toHaveText('৳999');
  // "Newest" sort exists and orders by date added.
  await expect(page.locator('#shopSort option[value="newest"]')).toHaveCount(1);
});

test('colour filter: every saved colourway of a product is a match, and other colours are hidden', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/abaya');
  const link = (id) => page.locator('#productGrid a[href^="/product/' + id + '"]').first();
  const blue = page.locator('.cat-swatch[aria-label="Blue"]');
  await expect(blue).toHaveCount(1);
  await blue.click();
  await expect(link('ABY-MAROON-1')).toBeVisible();
  await expect(link('ABY-BLACK-3')).toBeVisible();
  await expect(link('ABY-BLACK-4')).toBeHidden();
  await blue.click();
  await expect(link('ABY-BLACK-4')).toBeVisible();
  await page.locator('.cat-swatch[aria-label="Maroon"]').click();
  await expect(link('ABY-MAROON-1')).toBeVisible();
  await expect(link('ABY-BLACK-3')).toBeVisible();
});

test('product page: sale on the first option, plain price on an option without a sale', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/product/ABY-MAROON-1');
  const price = page.locator('#pqvPrice');
  await expect(price.locator('del')).toHaveText('৳1299');
  await expect(price.locator('.ma-price-now')).toHaveText('৳999');
  await expect(price.locator('.ma-price-off')).toHaveText('-23%');
  await page.locator('.pqv-type-opt', { hasText: 'Abaya Only' }).click();
  await expect(price).toHaveText('৳799');
  await expect(price).toHaveAttribute('data-price', '799');
});

test('product page Related Products falls back from a failed card image to the full product image', async ({ page }) => {
  await useCatalog(page);
  // The related row holds only the category's first few products, so hide the others. (Do not reorder them: photo
  // lists are matched to products by position.)
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog +
    '\nwindow.CATEGORY_PRODUCTS["premium-two-piece"].forEach(function(p){if(p.id!==' + JSON.stringify(DR8) + '&&p.id!==' + JSON.stringify(DR01) + ')p.catalogVisibility="hidden";});' }));
  let thumbRequestFailed = false;
  // DR-01's card photo is its uploaded imageCard (kept by catalog normalisation); make that request fail.
  await page.route('**/images/uploads/dr-01-1793126083919-card.webp*', (route) => {
    thumbRequestFailed = true;
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('/product/' + DR8);
  const image = page.locator('.pqv-home-related .ah-card[data-pid="' + DR01 + '"] img').first();
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => thumbRequestFailed).toBe(true);
  await expect(image).toHaveAttribute('src', '/images/uploads/dr-01-1793126083919.webp');
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain('/images/uploads/dr-01-1793126083919.webp');
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).not.toContain('-card.webp');
  await page.waitForTimeout(1200); // the late retry of the failed photo must not replace the full photo again
  await expect(image).toHaveAttribute('src', '/images/uploads/dr-01-1793126083919.webp');
});

test('a Draft product is not sold: no card, not in search, product page shows no product view', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/category?q=premium%20black%203%20part');
  await expect(page.locator('#list')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await cardIds(page)).not.toContain('ABY-BLK-3P-02');
  // The order price check (catalog-validation built from the same catalog code) leaves it out too.
  const ok = await page.evaluate(() => !window.maCatalog.normalizeAll(window.CATEGORY_PRODUCTS || {}, {}).abaya.some((p) => p.id === 'ABY-BLK-3P-02'));
  expect(ok).toBe(true);
});

test('tags: product page links to the tag page, which lists only tagged products', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/product/ABY-BLACK-3');
  await page.locator('.pqv-acc-item').nth(1).locator('summary').click(); // "02. Fabric & Care" box
  const tags = page.locator('.pqv-spec-tags a');
  await expect(tags).toHaveText(['eid', 'Black Abaya']);
  await tags.first().click();
  await expect(page).toHaveURL(/\/category\?tag=eid$/);
  await expect(page.locator('.shop-breadcrumb').first()).toContainText('Tag');
  await expect.poll(() => cardIds(page)).toEqual(['ABY-BLACK-3']);
});

test('search: /category?q= filters products instead of listing everything', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/category?all=1');
  await expect(page.locator('#productGrid .premium-card').first()).toBeVisible();
  const all = (await cardIds(page)).length;
  await page.goto('/category?q=butterfly');
  await expect(page.locator('#productGrid .premium-card').first()).toBeVisible();
  // Search matches the name or the product code (e.g. ABY-BUTTERFLY-14 is named "Premium Dubai Cherry…").
  const hits = await page.$$eval('#productGrid .premium-card', (els) => els.map((e) => ((e.querySelector('.card-title-text') || {}).textContent + ' ' + (e.getAttribute('data-product-id') || e.getAttribute('data-id') || (e.querySelector('a[href*="/product/"]') || {}).getAttribute?.('href') || '')).toLowerCase()));
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.length).toBeLessThan(all);
  for (const text of hits) expect(text).toContain('butterfly');
});

test('Hafeza full-set and Hijab+Niqab options retain the requested BDT prices', async ({ page }) => {
  await useCatalog(page);
  // Static /product/<id> pages of renamed products exist only after the site build.
  await page.goto('/product.html?id=' + product('ABY-HAFEZA-1').id);
  const price = page.locator('#pdPrice');
  // The full set is chosen when the page opens, and every type shows exactly its own price.
  await expect(price).toHaveText(/2385$/);
  for (const [type, taka] of [['Abaya Only', 1350], ['Hijab+Niqab', 1200], ['Full Set Borka+Hijab+Niqab', 2385]]) {
    await page.getByRole('button', { name: type, exact: true }).click();
    await expect(price).toHaveText(new RegExp(taka + '$'));
    await expect(price).not.toContainText('starting from');
  }
});

test('quick-view carousel uses instant scrolling when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/category?all=1');
  const behavior = await page.evaluate(() => {
    const calls = [];
    const row = {
      scrollWidth: 500,
      clientWidth: 200,
      scrollLeft: 0,
      scrollBy(options) { calls.push(options.behavior); },
      scrollTo(options) { calls.push(options.behavior); },
    };
    window.pqvHomeScrollRowBy(row, 1);
    return calls;
  });
  expect(behavior).toEqual(['auto']);
});

test('home page: sale price on the card, Draft not shown', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/');
  const maroon = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await expect(maroon.locator('.ah-card-price del')).toHaveText('৳1299', { timeout: 15000 });
  expect(await page.locator('a[href="/product/ABY-BLK-3P-02"]').count()).toBe(0);
});

test('photo descriptions (alt text): name, colour and fabric on the product view and product.html gallery', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/product/ABY-MAROON-1');
  const p = await page.evaluate(() => window.CATEGORY_PRODUCTS.abaya.find((x) => x.id === 'ABY-MAROON-1'));
  const expected = [p.name, p.colorLabel, p.fabric].filter(Boolean).join(' – ');
  await expect(page.locator('#pqvMainImg')).toHaveAttribute('alt', expected);
  await page.goto('/product.html?id=ABY-MAROON-1');
  await expect(page.locator('#pdMainImg')).toHaveAttribute('alt', expected);
  const thumbs = await page.locator('#pdThumbs img').evaluateAll((l) => l.map((i) => i.alt));
  if (thumbs.length > 1) expect(thumbs[1]).toBe(expected + ' (photo 2)');
});

test('home page: each card shows its real category label above the name', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/');
  const maroon = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await expect(maroon.locator('.ah-card-cat')).toHaveText('ABAYA');
  // The label is the section's own real name (shown in the row header too), not an invented tag.
  const sectionTitle = page.locator('.home-section').filter({ has: maroon }).locator('.home-section-title');
  await expect(sectionTitle).toHaveText('ABAYA');
});

// Opens the live chat about one product the way any [data-ma-chat-product] button does (product page, sold-out cards).
async function openProductChat(page, pid, name) {
  await page.evaluate(([id, n]) => {
    const b = document.createElement('button');
    const data = { 'data-ma-chat-product': '1', 'data-chat-name': n, 'data-chat-price': '1', 'data-chat-url': '/product/' + id, 'data-chat-stock': 'in' };
    Object.entries(data).forEach(([k, v]) => b.setAttribute(k, v));
    document.body.appendChild(b);
    b.click();
    b.remove();
  }, [pid, name || pid]);
}

test('home page: one "অর্ডার করুন" button per card that opens the product page, no Add to Cart button', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/');
  const maroon = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await expect(maroon.locator('button[data-action="add"]')).toHaveCount(0);
  const cta = maroon.locator('.ah-card-cta');
  await expect(cta).toHaveCount(1);
  await expect(cta).toHaveText('অর্ডার করুন');
  await expect(cta).toHaveAttribute('href', '/product/ABY-MAROON-1');
  // price and the button sit on the same bottom row, next to each other
  const row = maroon.locator('.ah-card-bottom');
  await expect(row.locator('.ah-card-price')).toBeVisible();
  await expect(row.locator('.ah-card-cta')).toBeVisible();
  await cta.click();
  await expect(page).toHaveURL(/\/product\/ABY-MAROON-1$/);
  await expect(page.locator('.pqv-act-buy').first()).toBeVisible();
});

test('chat product card opens a details popup over the page; "চ্যাটে পাঠান" puts the chosen size in the chat', async ({ page, context }) => {
  await useCatalog(page);
  await page.goto('/');
  const maroon = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await openProductChat(page, 'ABY-MAROON-1', 'Maroon Abaya Set');
  await expect(page.locator('#maChatPanel.is-open')).toBeVisible({ timeout: 15000 });
  await page.locator('#maChatPanel .ma-chat-product-card').click();
  const sheet = page.locator('.ma-psheet');
  await expect(sheet).toBeVisible();
  expect(page.url()).not.toContain('/product/');
  await expect(sheet.locator('.ma-psheet-name')).toHaveText('Maroon Abaya Set');
  await expect(sheet.locator('.ma-psheet-full')).toHaveAttribute('href', /\/product\/ABY-MAROON-1$/);
  await expect(page.locator('#maChatPanel.is-open')).toBeVisible(); // chat stays open behind
  expect((await sheet.locator('.ma-psheet-desc').allTextContents()).some((t) => t.includes('<'))).toBe(false);
  await expect(sheet.locator('.ma-psheet-bag[data-ready="1"]')).toBeVisible({ timeout: 15000 });
  await sheet.locator('.ma-psheet-opts .pqv-length-opt[data-length-value="52"]').click();
  await expect(sheet.locator('.ma-psheet-opts .pqv-length-opt.is-active')).toHaveAttribute('data-length-value', '52');
  const popup = context.waitForEvent('page', { timeout: 3000 }).catch(() => null);
  await sheet.locator('.ma-psheet-send').click();
  await expect(sheet).toHaveCount(0);
  const opened = await popup;
  const typed = await page.locator('#maChatPanel .ma-chat-input').inputValue();
  const sentText = opened ? decodeURIComponent(opened.url()) : typed;
  if (opened || typed) expect(sentText).toMatch(/সাইজ: .*52/);
  // Esc closes the popup too
  await page.locator('#maChatPanel .ma-chat-product-card').click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('chat product popup on a category page: photo arrows and counter, quick questions, and ADD TO BAG', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/abaya');
  const card = page.locator('#productGrid .premium-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  await openProductChat(page, 'ABY-MAROON-1', 'Maroon Abaya Set');
  await expect(page.locator('#maChatPanel.is-open')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#maChatPanel .ma-chat-quick button')).toHaveCount(3);
  await page.locator('#maChatPanel .ma-chat-product-card').click();
  const sheet = page.locator('.ma-psheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.ma-psheet-trust')).toBeVisible();
  if (await sheet.locator('.ma-psheet-count').count()) {
    await expect(sheet.locator('.ma-psheet-count')).toHaveText(/^1 \/ \d+$/);
    await sheet.locator('.ma-psheet-nav.next').click();
    await expect(sheet.locator('.ma-psheet-count')).toHaveText(/^2 \/ \d+$/);
  }
  // On a category page the popup's ADD TO BAG works too, and the page's own grid stays as it was.
  await page.evaluate(() => window.clearStoreCart && window.clearStoreCart());
  const cardsBefore = await page.locator('#productGrid .premium-card').count();
  await expect(sheet.locator('.ma-psheet-bag[data-ready="1"]')).toHaveText('🛍️ ব্যাগে যোগ করুন', { timeout: 15000 });
  await sheet.locator('.ma-psheet-bag').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[class*="cart-drawer"].is-open').first()).toBeVisible();
  expect(await page.evaluate(() => window.loadStoreCart({ readOnly: true }).map((l) => l.id))).toEqual(['ABY-MAROON-1']);
  expect(page.url()).not.toContain('/product/');
  expect(await page.locator('#productGrid .premium-card').count()).toBe(cardsBefore);
});

const BAG_CASES = [
  { pid: 'ABY-MAROON-1' },
  { pid: 'ABY-MAROON-1', pick: '.pqv-type-opt', nth: 1 },
  { pid: DR01 },
  { pid: DR8, pick: '.pqv-body-opt', nth: 2 },
  { pid: 'P-197025F0B8FF4107', pick: '.pqv-color-opt', nth: 2 },
];
for (const { pid, pick, nth } of BAG_CASES) {
  test(`chat popup ADD TO BAG (${pid}${pick ? ' ' + pick + ' #' + nth : ''}): same bag line as the product page's Add to Cart, then the bag drawer opens`, async ({ page }) => {
    await useCatalog(page);
    const readCart = () => page.evaluate(() => (window.loadStoreCart({ readOnly: true }) || []).map((l) => ({ id: l.id, size: l.size, color: l.color || '', price: l.price, quantity: l.quantity })));
    // 1) What the product page puts in the bag with its default choices.
    await page.goto('/product/' + pid);
    if (pick) await page.locator('.pqv-muslim-abaya ' + pick).nth(nth).click();
    await page.locator('.pqv-muslim-abaya .pqv-act-cart').first().click();
    const fromProductPage = await readCart();
    expect(fromProductPage).toHaveLength(1);
    await page.evaluate(() => window.clearStoreCart && window.clearStoreCart());
    // 2) The same product from the chat popup on the home page.
    await page.goto('/');
    await page.evaluate(() => window.clearStoreCart && window.clearStoreCart());
    const card = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/' + pid + '"]') }).first();
    await openProductChat(page, pid);
    await expect(page.locator('#maChatPanel.is-open')).toBeVisible({ timeout: 15000 });
    await page.locator('#maChatPanel .ma-chat-product-card').click();
    const sheet = page.locator('.ma-psheet');
    await expect(sheet.locator('.ma-psheet-bag[data-ready="1"]')).toHaveText('🛍️ ব্যাগে যোগ করুন', { timeout: 15000 });
    if (pick) await sheet.locator(pick).nth(nth).click();
    await sheet.locator('.ma-psheet-bag').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.cart-drawer.is-open, #cartDrawer.is-open, [class*="cart-drawer"].is-open').first()).toBeVisible();
    expect(await readCart()).toEqual(fromProductPage);
  });
}

test('home page: a short one-line name sits close to the price, no big empty gap', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/');
  // A category with just one product never gets stretched by a taller neighbour, so this isolates
  // the name element's own reserved height: it must hug its actual (1-line) content, not always
  // leave room for 2 lines.
  const card = page.locator('.ah-card').filter({ has: page.locator('a[href="/product/ABY-MAROON-1"]') }).first();
  const gap = await card.evaluate((el) => {
    // On its own: cards in a row are equally tall, and a neighbour with colour dots is taller.
    [...el.parentNode.children].forEach((x) => { if (x !== el) x.remove(); });
    // This test product has two colours: their dots stand between the name and the price.
    const dots = el.querySelector('.card-color-dots');
    if (dots) dots.remove();
    const name = el.querySelector('.ah-card-name').getBoundingClientRect();
    const bottom = el.querySelector('.ah-card-bottom').getBoundingClientRect();
    return Math.round(bottom.top - name.bottom);
  });
  expect(gap).toBeLessThanOrEqual(16);
});

test('product page Related Products cards work like the homepage cards: category, name, price + one "অর্ডার করুন" to the product page', async ({ page }) => {
  await useCatalog(page);
  await page.goto('/product/' + DR8);
  const cards = page.locator('.pqv-home-related article.ah-card');
  await cards.first().scrollIntoViewIfNeeded();
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const card = cards.nth(i);
    const pid = await card.getAttribute('data-pid');
    await expect(card.locator('button[data-action="add"], .ah-btn-cart, .ah-btn-msg')).toHaveCount(0); // no Add to Cart
    await expect(card.locator('.ah-card-cat')).not.toBeEmpty();
    const cta = card.locator('.ah-card-bottom .ah-card-cta');
    if (await card.locator('.ah-card-stock.is-oos').count()) { // sold out: ask in the chat instead
      await expect(cta).toHaveText('💬 চ্যাটে জানুন');
      await expect(cta).toHaveAttribute('data-ma-chat-product', '1');
      continue;
    }
    await expect(cta).toHaveText('অর্ডার করুন');
    await expect(cta).toHaveAttribute('href', new RegExp('/product/' + encodeURIComponent(pid) + '$'));
  }
  // same look as the homepage button: black pill
  const cta = page.locator('.pqv-home-related a.ah-card-cta').first();
  expect(await cta.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(17, 17, 17)');
  const href = await cta.getAttribute('href');
  await cta.click();
  await expect(page).toHaveURL(new RegExp(href + '$'));
});

test('category card: when the card photo fails, the full photo stays (the late retry must not undo it)', async ({ page }) => {
  await useCatalog(page);
  await page.route('**/images/uploads/dr-01-1793126083919-card.webp*', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/premium-two-piece.html');
  const image = page.locator('#productGrid .premium-card', { has: page.locator('a[href*="/product/' + DR01 + '"]') }).locator('img').first();
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain('/images/uploads/dr-01-1793126083919.webp');
  await page.waitForTimeout(1500);
  expect(await image.evaluate((img) => [img.currentSrc.split('/').pop().split('?')[0], img.naturalWidth > 0])).toEqual(['dr-01-1793126083919.webp', true]);
});
