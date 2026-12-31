// WordPress-style Media Library in the product manager: one window with "Upload files" and "Media Library",
// newest photos first, attachment details, several photos at once for the gallery, uploads straight to R2,
// and no deleting of a photo a product still uses.
const { test, expect } = require('@playwright/test');
const { pinFirst } = require('./_catalog.cjs');

const H = (c) => c.repeat(20);
const NEW_URL = 'https://images.muslimabaya.com/images/uploads/new-' + H('b') + '.webp';
const NEW_CARD = 'https://images.muslimabaya.com/images/uploads/new-card-' + H('c') + '.webp';
const OLD_URL = 'https://images.muslimabaya.com/images/uploads/old-' + H('a') + '.webp';
// A tiny valid PNG so <img> loads offline.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

async function open(page) {
  await pinFirst(page, 'ABY-MAROON-1');
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}};' }));
  await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/media-manifest.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 1, items: [{ path: 'images/site-photo.webp', date: Date.UTC(2026, 5, 1) }] }) }));
  const calls = [];
  await page.route('**/api/media-library', async (r) => {
    const body = JSON.parse(r.request().postData());
    calls.push(body);
    if (body.action === 'list') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, items: [
      { key: 'images/uploads/new-' + H('b') + '.webp', url: NEW_URL, card: NEW_CARD, size: 120000, uploaded: Date.UTC(2026, 10, 10), sourcePath: 'images/uploads/new.webp' },
      { key: 'images/uploads/old-' + H('a') + '.webp', url: OLD_URL, size: 90000, uploaded: Date.UTC(2026, 9, 1), sourcePath: 'images/uploads/old.webp' },
    ] }) });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, deleted: [body.key] }) });
  });
  await page.goto('/product-manager.html');
  await page.locator('#pmAllRows tr').first().locator('.pm-row-title').click(); // ABY-MAROON-1
  await expect(page.locator('.pm-wp-edit .pm-wp-title')).toHaveText('Edit product');
  return calls;
}

test('set product image from the library: newest first, details panel, single choice', async ({ page }) => {
  await open(page);
  await page.click('#pmImgEdit');
  const modal = page.locator('#maMediaModal');
  await expect(modal.locator('.mam-head h1')).toHaveText('Product image');
  await expect(modal.locator('.mam-item')).toHaveCount(3);
  const titles = await modal.locator('.mam-item').evaluateAll((els) => els.map((e) => e.getAttribute('title')));
  expect(titles).toEqual(['new.webp', 'old.webp', 'site-photo.webp']);
  await expect(modal.locator('.mam-go')).toBeDisabled();
  // Tiles are squares and rows never overlap, even with many photos (live bug: rows collapsed into strips).
  await page.evaluate(() => { const s = window.MaMediaLibrary._state; for (let i = 0; i < 40; i++) s.items.push(Object.assign({}, s.items[2], { id: 'x' + i, name: 'x' + i + '.webp' })); });
  await modal.locator('#mamSearch').fill('.webp');
  const boxes = await modal.locator('.mam-item').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
  expect(boxes.length).toBeGreaterThan(20);
  boxes.forEach(([, w, h]) => expect(Math.abs(w - h)).toBeLessThanOrEqual(1));
  const rowsTop = [...new Set(boxes.map((b) => b[0]))];
  for (let i = 1; i < rowsTop.length; i++) expect(rowsTop[i] - rowsTop[i - 1]).toBeGreaterThanOrEqual(boxes[0][2]);
  await modal.locator('#mamSearch').fill('');
  await modal.locator('.mam-item').first().click();
  await expect(modal.locator('.mam-side')).toContainText('new.webp');
  await expect(modal.locator('.mam-side')).toContainText('Not used by any product');
  await expect(modal.locator('.mam-go')).toHaveText('Set product image');
  // Single choice: clicking another photo replaces the selection.
  await modal.locator('.mam-item').nth(1).click();
  await expect(modal.locator('.mam-item.is-sel')).toHaveCount(1);
  await modal.locator('.mam-item').first().click();
  await modal.locator('.mam-go').click();
  await expect(modal).toBeHidden();
  await expect(page.locator('#pmImgView img')).toHaveAttribute('src', NEW_URL);
  const p = await page.evaluate(() => { const u = document.querySelector('.pm-wp-hidden-uploader [data-f="image"]'); return u && u.value; });
  expect(p).toBe(NEW_URL);
});

test('gallery: several photos at once; search and filter', async ({ page }) => {
  await open(page);
  const before = await page.locator('#pmGalView .pm-wp-gallery li').count();
  await page.click('#pmGalAdd');
  const modal = page.locator('#maMediaModal');
  await expect(modal.locator('.mam-head h1')).toHaveText('গ্যালারিতে ছবি যোগ করুন');
  await expect(modal.locator('.mam-item')).toHaveCount(3);
  await modal.locator('#mamFilter').selectOption('site');
  await expect(modal.locator('.mam-item')).toHaveCount(1);
  await modal.locator('#mamFilter').selectOption('all');
  await modal.locator('#mamSearch').fill('old');
  await expect(modal.locator('.mam-item')).toHaveCount(1);
  await modal.locator('#mamSearch').fill('');
  await modal.locator('.mam-item').nth(0).click();
  await modal.locator('.mam-item').nth(2).click();
  await expect(modal.locator('.mam-count')).toContainText('2 selected');
  await modal.locator('.mam-go').click();
  await expect(page.locator('#pmGalView .pm-wp-gallery li')).toHaveCount(before + 2);
});

test('delete: blocked for a photo in use, allowed (after confirm) for an unused upload', async ({ page }) => {
  const calls = await open(page);
  page.on('dialog', (d) => d.accept());
  // Put the new photo on this product first, so it is "in use".
  await page.click('#pmImgEdit');
  const modal = page.locator('#maMediaModal');
  await modal.locator('.mam-item').first().click();
  await modal.locator('.mam-go').click();
  await page.click('#pmImgEdit');
  await modal.locator('.mam-item').first().click();
  await expect(modal.locator('.mam-side')).toContainText('Used by: Maroon Abaya Set');
  // In use: the reason is shown on screen (phones have no hover tooltip) and clicking deletes nothing.
  await expect(modal.locator('.mam-del-why')).toContainText('Maroon Abaya Set');
  await modal.locator('.mam-del').click();
  await expect(modal.locator('.mam-note')).toContainText("Can't delete");
  expect(calls.some((c) => c.action === 'delete')).toBe(false);
  await modal.locator('.mam-item').nth(1).click();
  await expect(modal.locator('.mam-del-why')).toHaveCount(0);
  await modal.locator('.mam-del').click();
  await expect(modal.locator('.mam-item')).toHaveCount(2);
  expect(calls.some((c) => c.action === 'delete' && c.key === 'images/uploads/old-' + H('a') + '.webp')).toBe(true);
});

test('upload files tab: photos go to R2 and come back selected in the library', async ({ page }) => {
  await open(page);
  const uploads = [];
  await page.route('**/api/image-upload', async (r) => {
    const body = JSON.parse(r.request().postData());
    uploads.push(body.path);
    const key = body.path.replace(/\.webp$/, '-' + H('d') + '.webp');
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, key, url: 'https://images.muslimabaya.com/' + key, bytes: 500 }) });
  });
  await page.evaluate(() => { window.MaImageTools.resizeToWebp = () => Promise.resolve(new Blob(['RIFF0000WEBP'], { type: 'image/webp' })); });
  await page.click('#pmImgEdit');
  const modal = page.locator('#maMediaModal');
  await modal.locator('.mam-tab', { hasText: 'Upload files' }).click();
  await expect(modal.locator('.mam-drop')).toContainText('Drop files to upload');
  await modal.locator('#mamFiles').setInputFiles({ name: 'my photo.png', mimeType: 'image/png', buffer: PNG });
  await expect(modal.locator('.mam-tab[aria-selected="true"]')).toHaveText('Media Library');
  await expect(modal.locator('.mam-item')).toHaveCount(4);
  await expect(modal.locator('.mam-item').first()).toHaveClass(/is-sel/);
  expect(uploads).toHaveLength(2);
  expect(uploads.some((p) => /^images\/uploads\/aby-maroon-1-\d+-0\.webp$/.test(p))).toBe(true);
  expect(uploads.some((p) => /-card\.webp$/.test(p))).toBe(true);
  await modal.locator('.mam-go').click();
  await expect(page.locator('#pmImgView img')).toHaveAttribute('src', /aby-maroon-1-\d+-0-d{20}\.webp$/);
});

async function addNewPhotoToGallery(page) {
  const modal = page.locator('#maMediaModal');
  await page.click('#pmGalAdd');
  await modal.locator('.mam-item').first().click();   // the newest upload (new-bbb…)
  await modal.locator('.mam-go').click();
  await page.click('#pmGalAdd');
  await modal.locator('.mam-item').first().click();
  await expect(modal.locator('.mam-side')).toContainText('Used by: Maroon Abaya Set');
  return modal;
}

test('remove from product & delete: takes the photo off the product, publishes, then deletes the file', async ({ page }) => {
  const calls = await open(page);
  await page.evaluate(() => {
    window.__published = [];
    window.MaCatalogPublisher = { isReady: () => true, publish: (files) => { window.__published.push(files); return Promise.resolve({}); } };
  });
  page.on('dialog', (d) => d.accept());
  const modal = await addNewPhotoToGallery(page);
  await modal.locator('.mam-detach').click();
  await expect(modal.locator('.mam-note')).toContainText('(published) and deleted');
  const published = await page.evaluate(() => window.__published);
  expect(published.length).toBe(1);
  const productsFile = published[0].find((f) => f.path === 'category-products.js').content;
  expect(productsFile).not.toContain('new-' + 'b'.repeat(20));
  expect(productsFile).toContain('Maroon Abaya Set...jpeg'); // the main photo stays
  expect(calls.some((c) => c.action === 'delete' && c.key === 'images/uploads/new-' + 'b'.repeat(20) + '.webp')).toBe(true);
});

test('remove from product & delete: a failed publish deletes nothing and puts the photo back', async ({ page }) => {
  const calls = await open(page);
  await page.evaluate(() => { window.MaCatalogPublisher = { isReady: () => true, publish: () => Promise.reject(new Error('GitHub busy')) }; });
  page.on('dialog', (d) => d.accept());
  const modal = await addNewPhotoToGallery(page);
  await modal.locator('.mam-detach').click();
  await expect(modal.locator('.mam-note')).toContainText('GitHub busy');
  expect(calls.some((c) => c.action === 'delete')).toBe(false);
  await page.keyboard.press('Escape');
  if (await modal.isVisible()) await modal.locator('[data-mam="close"]').first().click();
  await page.click('#pmGalAdd');
  await modal.locator('.mam-item').first().click();
  await expect(modal.locator('.mam-side')).toContainText('Used by: Maroon Abaya Set');
});

test('remove from product & delete: a product\'s only photo can be deleted; the product becomes a Draft', async ({ page }) => {
  const calls = await open(page);
  await page.evaluate(() => { window.__published = []; window.MaCatalogPublisher = { isReady: () => true, publish: (files) => { window.__published.push(files); return Promise.resolve({}); } }; });
  let answer = false; const asked = [];
  page.on('dialog', (d) => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  const modal = page.locator('#maMediaModal');
  // Replace the main photo with the new one; the product then has no other photo.
  await page.click('#pmImgEdit');
  await modal.locator('.mam-item').first().click();
  await modal.locator('.mam-go').click();
  await page.click('#pmImgEdit');
  await modal.locator('.mam-item').first().click();
  // Cancel: nothing happens.
  await modal.locator('.mam-detach').click();
  expect(asked[0]).toContain('একমাত্র ছবি: Maroon Abaya Set');
  expect(asked[0]).toContain('Draft');
  expect(await page.evaluate(() => window.__published.length)).toBe(0);
  expect(calls.some((c) => c.action === 'delete')).toBe(false);
  // OK: published without the photo, hidden, then the file is deleted.
  answer = true;
  await modal.locator('.mam-detach').click();
  await expect(modal.locator('.mam-note')).toContainText('is now a Draft');
  expect(calls.some((c) => c.action === 'delete')).toBe(true);
  const text = await page.evaluate(() => window.__published[0].find((f) => f.path === 'category-products.js').content);
  const p = await page.evaluate((t) => { const w = {}; new Function('window', t)(w); return Object.values(w.CATEGORY_PRODUCTS).flat().find((x) => x.name === 'Maroon Abaya Set'); }, text);
  expect(p.status).toBe('draft');
  expect(p.image || '').toBe('');
  expect(text).not.toContain('new-' + 'b'.repeat(20));
});

test('delete refused by the server because the removal is not published yet: says to publish first', async ({ page }) => {
  await open(page);
  await page.route('**/api/media-library', async (r) => {
    const body = JSON.parse(r.request().postData());
    if (body.action === 'list') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, items: [{ key: 'images/uploads/old-' + 'a'.repeat(20) + '.webp', url: OLD_URL, size: 90000, uploaded: Date.UTC(2026, 9, 1) }] }) });
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'IN_USE', message: 'এই ছবি এখনো কোনো পণ্যে ব্যবহার হচ্ছে, তাই মোছা হয়নি।' }) });
  });
  page.on('dialog', (d) => d.accept());
  await page.click('#pmGalAdd');
  const modal = page.locator('#maMediaModal');
  await modal.locator('.mam-item').first().click();
  await expect(modal.locator('.mam-side')).toContainText('Not used by any product');
  await modal.locator('.mam-del').click();
  await expect(modal.locator('.mam-note')).toContainText('Publish');
});

test('on a phone the photo grid scrolls to the last photo and Select stays within reach', async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.click('#pmImgEdit');
  const modal = page.locator('#maMediaModal');
  await expect(modal.locator('.mam-item')).toHaveCount(3);
  await page.evaluate(() => { const s = window.MaMediaLibrary._state; for (let i = 0; i < 60; i++) s.items.push(Object.assign({}, s.items[2], { id: 'x' + i, name: 'x' + i + '.webp' })); });
  await modal.locator('#mamSearch').fill('.webp');
  const grid = modal.locator('#mamGrid'), last = modal.locator('.mam-item').last();
  expect(await grid.evaluate((g) => g.scrollHeight > g.clientHeight + 200)).toBe(true);
  const footTop = (await modal.locator('.mam-foot').boundingBox()).y;
  const g = await grid.boundingBox();
  expect(g.y + g.height).toBeLessThanOrEqual(footTop + 1);
  await expect(modal.locator('.mam-go')).toBeInViewport({ ratio: 1 });
  await last.scrollIntoViewIfNeeded();
  const before = await grid.evaluate((el) => el.scrollTop);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/media1.png' });
  await last.click();
  await expect(modal.locator('.mam-item').last()).toHaveClass(/is-sel/);
  expect(await grid.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(before - 5); // no jump back to the top
  await expect(modal.locator('.mam-item').last()).toBeInViewport({ ratio: 0.9 });
  await expect(modal.locator('.mam-go')).toBeEnabled();
  await expect(modal.locator('.mam-go')).toBeInViewport({ ratio: 1 });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/media2.png' });
  await modal.locator('[data-tab=upload]').click();
  await expect(modal.locator('.mam-pick')).toBeInViewport({ ratio: 1 });
});

test.describe('removing on a phone (no mouse pointer)', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const big = async (loc) => { await expect(loc).toBeVisible(); const b = await loc.boundingBox(); expect(b.width).toBeGreaterThanOrEqual(40); expect(b.height).toBeGreaterThanOrEqual(40); };

  test('each product in the list has a real Trash button', async ({ page }) => {
    await open(page);
    await page.goto('/product-manager.html');
    const row = page.locator('#pmAllRows tr').first();
    await row.scrollIntoViewIfNeeded();
    const trash = row.locator('[data-status-action=trash]');
    await big(trash);
    await expect(trash).toHaveCSS('border-top-style', 'solid');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/list.png' });
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await trash.tap();
    expect(asked).toContain('Move 1 product(s) to Trash');
  });

  test('gallery photos show their × without hovering, and it removes the photo', async ({ page }) => {
    await open(page);
    await page.locator('#pmGalEdit, #pmGalAdd, .pm-wp-gal-add').or(page.getByText('Add product gallery images')).first().tap();
    const modal = page.locator('#maMediaModal');
    await expect(modal.locator('.mam-item')).toHaveCount(3);
    await modal.locator('.mam-item').nth(0).tap();
    await modal.locator('.mam-item').nth(1).tap();
    await modal.locator('.mam-go').tap();
    const del = page.locator('.pm-wp-gallery .pm-wp-gal-del');
    await expect(del).toHaveCount(2);
    await del.first().scrollIntoViewIfNeeded();
    await expect(del.first()).toHaveCSS('opacity', '1');
    await big(del.first());
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/gal.png' });
    await del.first().tap();
    await expect(del).toHaveCount(1);
    await big(page.locator('#pmEditTrash'));
    await big(page.locator('#pmImgRemove'));
  });

  test('a photo that a product uses: "Remove from product & delete" is finger-sized', async ({ page }) => {
    await open(page);
    const modal = await addNewPhotoToGallery(page);
    const detach = modal.locator('.mam-detach');
    await detach.scrollIntoViewIfNeeded();
    await big(detach);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/detach.png' });
  });
});
