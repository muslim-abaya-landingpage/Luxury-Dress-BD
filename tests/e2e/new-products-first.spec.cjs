// A newly uploaded product is shown first: in its category, on the All page, in the homepage deck and in the admin
// list, however it was added. Editing an older product never moves it.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

async function stub(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}};' }));
}

async function withPublisher(page, fail) {
  await page.evaluate((fail) => { window.__published = null; window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => fail ? Promise.reject(new Error('offline')) : (window.__published = files, Promise.resolve({ ok: true })) }); }, fail);
}

const PHOTO = path.join(__dirname, '../../images/uploads/tp-6-1793221122854.webp');
const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
const file = (page, name) => page.evaluate((n) => (window.__published || []).find((f) => f.path === n).content, name);
function page_eval(text) { const w = {}; new Function('window', text)(w); return w.CATEGORY_PRODUCTS; }
async function published(page) { await expect.poll(() => page.evaluate(() => !!window.__published)).toBe(true); }

/** + Add product → name, price, photo. */
async function addProduct(page, name) {
  await page.click('#pmHeaderAdd');
  await page.fill('#pmWooTitle', name);
  await page.locator('[data-ef="regularPrice"], .pm-opt-row .pm-opt-regular').first().fill('990');
  await page.locator('.pm-wp-hidden-uploader input[type="file"]').first().setInputFiles(PHOTO);
  await expect(page.locator('#pmImgView img')).toBeVisible();
  await page.waitForTimeout(1200);
}

test('+ Add product, then Publish: first in its category, on the All page, in the homepage deck and in the admin list', async ({ page }) => {
  await stub(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await withPublisher(page, true);
  await addProduct(page, 'Zebra First Test');
  await page.click('#pmEditUpdate');
  await expect(page.locator('#pmEditNote')).toContainText('Not saved');
  // A failed save, then a good one: still published once, at the top.
  await withPublisher(page, false);
  await page.evaluate(() => { window.__published = null; });
  await page.click('#pmEditUpdate');
  await published(page);
  const text = await file(page, 'category-products.js'), links = await file(page, 'product-links-data.js');
  const all = page_eval(text), cat = Object.keys(all).find((k) => all[k].some((p) => p.name === 'Zebra First Test'));
  const old = page_eval(real);
  expect(all[cat][0].name).toBe('Zebra First Test');
  expect(all[cat].slice(1).map((p) => p.id)).toEqual(old[cat].map((p) => p.id));
  expect(all[cat][0].neverPublished).toBeUndefined();
  expect(all[cat][0].addedAt).toBeGreaterThan(Date.now() - 60000);
  await page.click('#pmEditBack');
  await expect(page.locator('#pmAllRows tr').first()).toContainText('Zebra First Test');

  // The website with the saved files.
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: text }));
  await page.route(/\/product-links-data\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: links }));
  await page.route(/\/images\/uploads\/zebra.*|\/images\/uploads\/new-product.*/, (r) => r.fulfill({ contentType: 'image/webp', body: fs.readFileSync(PHOTO) }));
  await page.goto('/' + cat + '.html');
  await expect(page.locator('#productGrid .premium-card').first()).toContainText('Zebra First Test');
  await page.goto('/category.html?all=1');
  await expect(page.locator('#productGrid .premium-card').first()).toContainText('Zebra First Test');
  await page.selectOption('#shopSort', 'newest');
  await expect(page.locator('#productGrid .premium-card').first()).toContainText('Zebra First Test');
  await page.goto('/index.html');
  await expect(page.locator('.ms-card').first()).toContainText('Zebra First Test');
});

test('a draft stays where it is until it is published; editing an older product does not move it', async ({ page }) => {
  await stub(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await withPublisher(page, false);
  await addProduct(page, 'Draft Test');
  await page.click('#pmSaveDraft');
  await published(page);
  let all = page_eval(await file(page, 'category-products.js'));
  const cat = Object.keys(all).find((k) => all[k].some((p) => p.name === 'Draft Test'));
  expect(all[cat][all[cat].length - 1].name).toBe('Draft Test');
  await expect(page.locator('#pmEditUpdate')).toBeEnabled();
  await page.click('#pmEditBack');

  const second = page_eval(real).abaya[1];
  await page.evaluate(() => { window.__published = null; });
  await page.locator('#pmAllRows tr').filter({ hasText: second.name }).first().locator('.pm-row-title').click();
  await page.fill('#pmWooTitle', second.name + ' Edited');
  await page.click('#pmEditUpdate');
  const keep = page.locator('#pmColorCheck [data-cc="keep"]');
  await Promise.race([keep.click().catch(() => {}), published(page)]);
  await published(page);
  all = page_eval(await file(page, 'category-products.js'));
  expect(all.abaya[1].id).toBe(second.id);
  expect(all.abaya[1].name).toContain('Edited');
});

test('Quick / bulk upload: a new product goes first, an updated one keeps its place', async ({ page }) => {
  await stub(page);
  await page.route(/\/product-bulk-upload\.js/, (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaProductBulkUpload={mount:function(o){window.__bulk=o;},open:function(){}};' }));
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await withPublisher(page, false);
  await page.locator('#pmHeaderBulkUpload').first().evaluate((b) => b.click());
  await expect.poll(() => page.evaluate(() => !!window.__bulk)).toBe(true);
  const old = page_eval(real).panjabi;
  await page.evaluate((p) => {
    window.__bulk.stageMany([
      { category: 'panjabi', product: Object.assign({}, p, { price: 777, dateAdded: '2030-01-01' }) },
      { category: 'panjabi', product: { id: 'QUICK-NEW', name: 'Quick New', price: 500, image: '/images/x.webp', sizes: ['42'] } }
    ]);
  }, old[1]);
  await page.evaluate(() => document.getElementById('pmSave').click());
  await published(page);
  const list = page_eval(await file(page, 'category-products.js')).panjabi;
  expect(list.map((p) => p.id)).toEqual(['QUICK-NEW'].concat(old.map((p) => p.id)));
  expect(list[2].price).toBe(777);
  expect(list[2].dateAdded).toBe(old[1].dateAdded);
  expect(list[2].addedAt).toBeUndefined();
});

test('Sorting → Newest first puts a category in upload-date order; same-day products keep theirs', async ({ page }) => {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => { window.__published = files; return Promise.resolve({ ok: true }); } }); });
  const read = (text) => { const w = {}; new Function('window', text)(w); return w.CATEGORY_PRODUCTS; };
  const before = await page.evaluate(() => window.MA_RAW_CATEGORY_PRODUCTS || window.CATEGORY_PRODUCTS);
  await page.click('#pmSortingLink');
  // Start from a wrong order, whatever the catalog holds today.
  await page.selectOption('#pmSortCat', 'tops-kurti');
  await page.click('[data-sort-down="0"]');
  await page.click('#pmSortNewest');
  await expect(page.locator('#pmSortMsg')).toContainText('Order changed');
  await page.click('#pmSortSave');
  await expect(page.locator('#pmSortMsg')).toContainText('Order saved');
  const after = read(await page.evaluate(() => window.__published.find((f) => f.path === 'category-products.js').content));
  const time = (p) => Number(p.addedAt) || Date.parse(String(p.dateAdded || '').slice(0, 10) + 'T00:00:00+06:00') || 0;
  const times = after['tops-kurti'].map(time);
  expect(times).toEqual(times.slice().sort((a, b) => b - a));
  expect(after['tops-kurti'].map((p) => p.id).sort()).toEqual(before['tops-kurti'].map((p) => p.id).sort());
  expect(after.abaya.map((p) => p.id)).toEqual(before.abaya.map((p) => p.id));
});

test('a new main photo puts an older product first; a failed save undoes it; reordering its own photos does not', async ({ page }) => {
  await stub(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  const all = page_eval(real), at = all['premium-two-piece'].findIndex((p, i) => i > 1 && (p.images || []).length);
  const old = all['premium-two-piece'][at];
  await page.evaluate(() => { window.openMediaLibrary = function (cb) { cb(window.__nextPhoto, {}); }; });
  const save = async (photo, fail) => {
    await withPublisher(page, fail);
    await page.evaluate((u) => { window.__nextPhoto = u; }, photo);
    await page.locator('#pmImgEdit').evaluate((b) => b.click()); // its remote photo may not load in tests
    await page.locator('#pmEditUpdate').click();
    await expect(page.locator('#pmEditNote')).toContainText(fail ? 'Not saved' : /Saved/, { timeout: 15000 });
  };
  await page.locator('#pmAllSearch').fill(old.id);
  await expect(async () => {
    await page.locator('#pmAllRows tr .pm-row-title').first().click();
    await expect(page.locator('#pmWooTitle')).toHaveValue(old.name, { timeout: 1500 });
  }).toPass();
  // One of its own gallery photos as the main photo: same product, same place.
  await save(old.images[0], false);
  let list = page_eval(await file(page, 'category-products.js'))['premium-two-piece'];
  expect(list[at].id).toBe(old.id);
  await save('/images/e2e-new-dress.webp', true);
  await save('/images/e2e-new-dress.webp', false);
  list = page_eval(await file(page, 'category-products.js'))['premium-two-piece'];
  expect(list[0].id).toBe(old.id);
  expect(list[0].dateAdded).toBe(old.dateAdded);
  expect(Date.now() - list[0].addedAt).toBeLessThan(60000);
  expect(list.length).toBe(all['premium-two-piece'].length);
});
