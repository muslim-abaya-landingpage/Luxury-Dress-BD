// Product Manager → edit product: gallery photos are dragged into order, in every category, with a mouse and a finger.
const { test, expect } = require('@playwright/test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// The first published product of each category gets four known photos, so every category has something to sort.
const CATALOG = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const SETUP = `
;(function () {
  var cats = window.CATEGORY_PRODUCTS, real = function (x) { return x && x.id && x.name && x.image && x.isImageView !== true && (!x.status || x.status === 'publish'); };
  var photos = Array.from(new Set(Object.values(cats).flat().filter(real).map(function (x) { return x.image; }))).filter(function (u) { return !/^https?:/.test(u); }).slice(0, 4);
  window.__picks = [];
  Object.keys(cats).forEach(function (cat) {
    var p = cats[cat].find(real);
    if (!p) return;
    p.image = photos[0]; p.images = photos.slice(1); delete p.colorVariants;
    window.__picks.push({ cat: cat, id: p.id, photos: photos });
  });
})();`;

async function open(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}};' }));
  await page.route(/\/category-products\.js/, (r) => r.fulfill({ contentType: 'application/javascript', body: CATALOG + SETUP }));
  // the separate main-photo list must not put the shop's own main photos back over the four known ones
  await page.route(/\/product-links-data\.js/, (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.PRODUCT_LINKS_DATA = {};' }));
  await page.goto('/product-manager.html');
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, enqueue: () => {}, publish: (f) => { window.__published = f; return Promise.resolve({ ok: true }); } }); });
}
async function edit(page, pick) {
  await page.fill('#pmAllSearch', pick.id);
  await page.click('#pmAllSearchBtn');
  await page.locator('#pmAllRows tr').filter({ hasText: pick.id }).first().locator('.pm-row-title').click();
  await expect(page.locator('#pmGalView .pm-wp-gallery li')).toHaveCount(3);
}
const picksOf = (page) => page.evaluate(() => window.__picks);
/** The photos on screen: the product image, then the gallery. */
const now = (page, pick) => page.evaluate((photos) => [...document.querySelectorAll('#pmImgView img, #pmGalView .pm-wp-gallery img')].map((im) => photos.find((u) => decodeURI(im.src).includes(u.replace(/^.*\//, '').replace(/\.\w+$/, ''))) || im.src), pick.photos);
async function drag(page, from, to) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox(), b = await to.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.move(b.x + (b.x > a.x ? b.width - 4 : 4), b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

test('drag, ★ and arrow keys order the photos and are saved, in every category', async ({ page }) => {
  test.setTimeout(150_000);
  page.on('dialog', (d) => d.accept());
  await open(page);
  const picks = await picksOf(page);
  expect(picks.length).toBeGreaterThan(3);
  for (const pick of picks) {
    await open(page);
    await edit(page, pick);
    const [m, a, b, c] = pick.photos, li = page.locator('#pmGalView .pm-wp-gallery li');
    await drag(page, li.nth(0), li.nth(2));
    expect(await now(page, pick), pick.cat).toEqual([m, b, c, a]);
    await expect(page.locator('#pmEditNote')).toContainText('Unsaved');
    await drag(page, li.nth(2), li.nth(0));
    expect(await now(page, pick), pick.cat).toEqual([m, a, b, c]);
    await li.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    expect(await now(page, pick), pick.cat).toEqual([m, b, a, c]);
    // onto the product image: it becomes the main photo, the old one stays first in the gallery
    await drag(page, li.nth(2), page.locator('#pmImgView img'));
    expect(await now(page, pick), pick.cat).toEqual([c, m, b, a]);
    await li.nth(0).hover();
    await li.nth(0).locator('.pm-wp-gal-main').click();
    expect(await now(page, pick), pick.cat).toEqual([m, c, b, a]);
    await page.click('#pmEditUpdate');
    // the borrowed photo can differ from the product's colour name; the colour check then asks first
    const keep = page.getByRole('button', { name: 'Keep my names and save' });
    await expect.poll(async () => { if (await keep.isVisible()) await keep.click(); return page.evaluate(() => !!window.__published); }).toBe(true);
    const text = await page.evaluate(() => window.__published.find((f) => f.path === 'category-products.js').content);
    const ctx = { window: {} };
    vm.runInNewContext(text, ctx);
    const saved = ctx.window.CATEGORY_PRODUCTS[pick.cat].find((p) => p.id === pick.id);
    expect([saved.image, ...saved.images], pick.cat).toEqual([m, c, b, a]);
    const links = await page.evaluate(() => window.__published.find((f) => f.path === 'product-links-data.js').content);
    vm.runInNewContext(links, ctx);
    expect(ctx.window.PRODUCT_LINKS_DATA[pick.cat][ctx.window.CATEGORY_PRODUCTS[pick.cat].indexOf(saved)], pick.cat).toBe(m);
  }
});

test('Escape puts the photo back', async ({ page }) => {
  await open(page);
  const pick = (await picksOf(page))[0];
  await edit(page, pick);
  const li = page.locator('#pmGalView .pm-wp-gallery li');
  await li.nth(0).scrollIntoViewIfNeeded();
  const a = await li.nth(0).boundingBox(), b = await li.nth(2).boundingBox();
  await page.mouse.move(a.x + 20, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 4, b.y + 20, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await now(page, pick)).toEqual(pick.photos);
  await expect(page.locator('.pm-wp-gal-ghost')).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('hold and drag orders the photos; a quick swipe only scrolls', async ({ page }) => {
    await open(page);
    const pick = (await picksOf(page))[0];
    await edit(page, pick);
    const li = page.locator('#pmGalView .pm-wp-gallery li');
    await li.nth(0).scrollIntoViewIfNeeded();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const a = await li.nth(0).boundingBox(), b = await li.nth(2).boundingBox();
    const y = a.y + a.height / 2, x = a.x + a.width / 2;
    await touch('touchStart', x, y);
    for (let i = 1; i <= 5; i++) await touch('touchMove', x, y - i * 12);
    await touch('touchEnd');
    expect(await now(page, pick)).toEqual(pick.photos);
    await li.nth(0).scrollIntoViewIfNeeded();
    const a2 = await li.nth(0).boundingBox(), y2 = a2.y + a2.height / 2;
    await touch('touchStart', x, y2);
    await page.waitForTimeout(400);
    for (let i = 1; i <= 8; i++) await touch('touchMove', x + (b.x + b.width - 5 - x) * i / 8, y2);
    await touch('touchEnd');
    const [m, p1, p2, p3] = pick.photos;
    expect(await now(page, pick)).toEqual([m, p2, p3, p1]);
  });
});
