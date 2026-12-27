// Product Manager: colour names follow the photos on every upload, and a name that does not match its photo is
// asked about before saving (order MA-20261224-5993: a pink dress was sold under the name "Blue").
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const zlib = require('node:zlib');

async function stub(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null}};' }));
}

async function withPublisher(page, fail) {
  await page.evaluate((fail) => { window.__published = null; window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => fail ? Promise.reject(new Error('offline')) : (window.__published = files, Promise.resolve({ ok: true })) }); }, fail);
}

/** A plain-coloured PNG: a garment in the middle of a white studio picture. */
function png(rgb, w = 200, h = 260) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = x > 55 && x < 145 && y > 25 && y < 240 ? (typeof rgb === 'function' ? rgb(x, y) : rgb) : [252, 252, 252], i = y * (w * 3 + 1) + 1 + x * 3;
    raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
  }
  const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** A light fabric with checks: colour a across, b down. */
const check = (a, b) => (x, y) => [236, 234, 230].map((v, i) => (y % 10 < 3 && x % 10 < 3 ? (a[i] + b[i]) >> 1 : y % 10 < 3 ? a[i] : x % 10 < 3 ? b[i] : v));
const COLOURS = { blue: [40, 100, 200], royal: [44, 89, 177], sky: [158, 188, 242], denim: [99, 128, 159], pink: [245, 150, 180], olive: [85, 95, 40], black: [20, 20, 20],
  mint: [170, 225, 200], peachcheck: check([238, 190, 165], [190, 210, 232]), mintcheck: check([150, 220, 212], [240, 185, 210]), lilaccheck: check([238, 190, 165], [215, 180, 225]) };
const file = (c) => ({ name: c + '-shot.png', mimeType: 'image/png', buffer: png(COLOURS[c]) });
const real = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');

/** Opens the edit screen of a test product: main photo /images/uploads/t-<main>.png and the given colour rows. */
async function openProduct(page, { main, gallery = [], rows, extra = '' }) {
  const url = (c) => '/images/uploads/t-' + c + '.png';
  const label = rows.map((r) => r[0]).join(', ');
  const product = `{
      id: "COLOUR-TEST",
      name: "Colour Test Dress",
      image: "${url(main)}",
      images: ${JSON.stringify(gallery.map(url))},
      price: 900,
      color: "${rows.map((r) => r[0].toLowerCase()).join('-')}",
      colorLabel: "${label}",
      sizes: ["48"],
      colorVariants: ${JSON.stringify(rows.map(([l, c]) => ({ color: l.toLowerCase().replace(/ /g, '-'), colorLabel: l, image: c ? url(c) : '' })))},
      ${extra}
      category: "abaya"
    },
    `;
  const at = real.indexOf('{', real.indexOf('abaya: ['));
  const catalog = real.slice(0, at) + product + real.slice(at);
  await stub(page);
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: catalog }));
  // This file gives main photos by position in the category; the extra test product would shift them.
  await page.route(/\/product-links-data\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.PRODUCT_LINKS_DATA = {};' }));
  await page.route(/\/images\/uploads\/t-(\w+)\.png/, (r) => r.fulfill({ contentType: 'image/png', body: png(COLOURS[/t-(\w+)\.png/.exec(r.request().url())[1]]) }));
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await withPublisher(page, false);
  await page.locator('#pmAllRows tr').filter({ hasText: 'COLOUR-TEST' }).first().locator('.pm-row-title').click();
}
const names = (page) => page.evaluate(() => [...document.querySelectorAll('.pm-color-variation-row [data-color-field="label"]')].map((x) => x.value));
async function saved(page) {
  await expect.poll(() => page.evaluate(() => !!window.__published)).toBe(true);
  const text = await page.evaluate(() => window.__published.find((f) => f.path === 'category-products.js').content);
  const at = text.indexOf('id: "COLOUR-TEST"');
  const block = text.slice(at, text.indexOf('\n    }', at));
  return { block, rows: JSON.parse(/colorVariants: (\[.*\])/.exec(block)[1]), label: /colorLabel: "([^"]*)"/.exec(block)[1], image: /\bimage: "([^"]*)"/.exec(block)[1] };
}

test('replacing the main photo renames its colour, and the real blue photo can then be added as Blue', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['olive'], rows: [['Blue', 'blue'], ['Olive', 'olive']], extra: 'variations: [{color: "blue", price: 950}, {color: "olive", price: 900}],' });
  await page.locator('.pm-wp-hidden-uploader input[type="file"]').first().setInputFiles(file('pink'));
  await expect.poll(() => names(page)).toEqual(['Pink', 'Olive']);
  await page.locator('#pmGalHidden .pm-gallery-file-input').setInputFiles(file('blue'));
  await expect.poll(() => names(page)).toEqual(['Pink', 'Olive', 'Blue']);
  await page.click('#pmEditUpdate');
  const p = await saved(page);
  await expect(page.locator('#pmColorCheck')).toHaveCount(0);
  expect(p.label).toBe('Pink, Olive, Blue');
  expect(p.rows[0]).toMatchObject({ color: 'pink', image: p.image });
  expect(p.block).toMatch(/"color":\s*"pink"/);
  expect(p.block).not.toMatch(/variations: .*"blue"/);
});

test('a better photo of the same colour keeps the owner\'s own name', async ({ page }) => {
  await openProduct(page, { main: 'olive', rows: [['Dark Olive', 'olive']] });
  await page.locator('.pm-wp-hidden-uploader input[type="file"]').first().setInputFiles(file('olive'));
  await page.waitForTimeout(1500);
  expect(await names(page)).toEqual(['Dark Olive']);
});

test('saving a wrong name asks first: Go back saves nothing, Fix saves the right name', async ({ page }) => {
  await openProduct(page, { main: 'pink', gallery: ['olive'], rows: [['Blue', 'pink'], ['Olive', 'olive']] });
  await page.click('#pmEditUpdate');
  const box = page.locator('#pmColorCheck');
  await expect(box).toContainText('Name: Blue');
  await expect(box).toContainText('Pink');
  await expect(box.locator('li')).toHaveCount(1);
  await box.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('#pmEditNote')).toContainText('Not saved');
  expect(await page.evaluate(() => !!window.__published)).toBe(false);
  await page.click('#pmEditUpdate');
  await box.getByRole('button', { name: 'Fix names and save' }).click();
  expect((await saved(page)).label).toBe('Pink, Olive');
});

test('"Keep my names" saves them and does not ask again for the same photo', async ({ page }) => {
  await openProduct(page, { main: 'pink', rows: [['Blue', 'pink']] });
  await page.click('#pmEditUpdate');
  await page.locator('#pmColorCheck').getByRole('button', { name: 'Keep my names and save' }).click();
  expect((await saved(page)).label).toBe('Blue');
  await page.evaluate(() => { window.__published = null; });
  await expect(page.locator('#pmEditUpdate')).toBeEnabled();
  await page.click('#pmEditUpdate');
  await saved(page);
  await expect(page.locator('#pmColorCheck')).toHaveCount(0);
});

test('several shades of blue uploaded together are each set up as a colour', async ({ page }) => {
  await openProduct(page, { main: 'royal', rows: [['Blue', 'royal']] });
  await page.locator('#pmGalHidden .pm-gallery-file-input').setInputFiles([file('sky'), file('denim'), file('sky'), file('pink')]);
  await expect.poll(() => names(page)).toEqual(['Blue', 'Sky Blue', 'Denim Blue', 'Pink']);
  await page.click('#pmEditUpdate');
  expect((await saved(page)).label).toBe('Blue, Sky Blue, Denim Blue, Pink');
});

test('a product saved without any colour gets its colours from its photos', async ({ page }) => {
  await openProduct(page, { main: 'olive', gallery: ['pink'], rows: [] });
  await page.click('#pmEditUpdate');
  expect((await saved(page)).label).toBe('Olive, Pink');
});

test('a colour the owner removed does not come back with the next photo', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['olive', 'pink'], rows: [['Blue', 'blue'], ['Olive', 'olive']] });
  await page.locator('#pmGalHidden .pm-gallery-file-input').setInputFiles(file('black'));
  await expect.poll(() => names(page)).toEqual(['Blue', 'Olive', 'Black']);
});

test('making a gallery photo the main photo adds its colour', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['pink'], rows: [['Blue', 'blue']] });
  await page.evaluate(() => document.querySelector('#pmGalHidden .pm-gallery-set-main').click());
  await expect.poll(() => names(page)).toEqual(['Blue', 'Pink']);
});

test('Quick Edit in the list: a colour name that does not match the photo is asked about; Go back changes nothing', async ({ page }) => {
  await openProduct(page, { main: 'pink', rows: [['Pink', 'pink']] });
  await page.click('#pmEditBack');
  const row = page.locator('#pmAllRows tr').filter({ hasText: 'COLOUR-TEST' }).first();
  await row.hover();
  await row.locator('[data-qe-cat]').click();
  await page.fill('.pm-qe [data-qe="colorLabel"]', 'Blue');
  await page.click('.pm-qe [data-qe-save]');
  await expect(page.locator('#pmColorCheck')).toContainText('Name: Blue');
  await page.locator('#pmColorCheck [data-cc="back"]').click();
  await expect(page.locator('.pm-qe-msg')).toContainText('nothing was changed');
  expect(await page.evaluate(() => !!window.__published)).toBe(false);
  await page.click('.pm-qe [data-qe-save]');
  await page.locator('#pmColorCheck [data-cc="keep"]').click();
  const p = await saved(page);
  expect(p.label).toBe('Blue');
  expect(p.rows[0].colorLabel).toBe('Blue');
});

for (const [used, ok] of [['blue', false], ['pink', true]]) test('bulk update without a colour, product with a ' + used + ' variation: ' + (ok ? 'name comes from the photo' : 'asks for the colour, publishes nothing'), async ({ page }) => {
  const root = path.join(__dirname, '../..');
  await page.setContent('<!doctype html><html><body></body></html>');
  for (const f of ['product-csv.js', 'product-publish-utils.js', 'product-color-detect.js', 'product-bulk-upload.js']) await page.addScriptTag({ path: path.join(root, f) });
  await page.evaluate((color) => {
    window.__batch = [];
    window.MaCatalogPublisher = { isReady: () => true, enqueue: () => {} };
    window.MaImageTools = { resizeToWebp: async () => new Blob(['x'], { type: 'image/webp' }) };
    window.MaProductBulkUpload.mount({ sections: () => [{ key: 'hijab', menu: 'Hijab', menuBn: 'Hijab' }],
      products: () => ({ hijab: [{ id: 'HJ-1', name: 'Silk Hijab', price: 500, variations: [{ color, price: 550 }] }] }),
      stageMany: (rows) => window.__batch.push(...rows), publish: async () => {} });
    window.MaProductBulkUpload.open();
  }, used);
  await page.locator('#pbuCsv').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('category,name,sku,price,abaya_only_price,color,fabric,sizes,body,sleeve,dress,palazzo,description,photos\nhijab,Silk Hijab,HJ-1,500,,,Silk,Free Size,,,,,x,') });
  await page.locator('#pbuImages').setInputFiles([{ name: 'HJ-1.png', mimeType: 'image/png', buffer: png(COLOURS.pink) }]);
  await expect(page.locator('#pbuPublish')).toBeEnabled();
  await page.locator('#pbuPublish').click();
  if (ok) {
    await expect.poll(() => page.evaluate(() => window.__batch.map((r) => r.product.colorLabel))).toEqual(['Pink']);
  } else {
    await expect(page.locator('#pbuNote')).toContainText('blue');
    expect(await page.evaluate(() => window.__batch.length)).toBe(0);
  }
});

test('Quick Edit: renaming a colour keeps its own price; a new colour on such a product tells the owner its price', async ({ page }) => {
  await openProduct(page, { main: 'pink', gallery: ['olive'], rows: [['Blue', 'pink'], ['Olive', 'olive']], extra: 'variations: [{color: "blue", price: 950}, {color: "olive", price: 900}],' });
  await page.locator('#pmGalHidden .pm-gallery-file-input').setInputFiles(file('black'));
  await expect(page.locator('#pmEditNote')).toContainText('Black: sold at the product price (৳900)');
  await page.reload();
  await page.waitForTimeout(500);
  await withPublisher(page, false);
  const row = page.locator('#pmAllRows tr').filter({ hasText: 'COLOUR-TEST' }).first();
  await row.hover();
  await row.locator('[data-qe-cat]').click();
  await page.fill('.pm-qe [data-qe="colorLabel"]', 'Pink, Olive');
  await page.click('.pm-qe [data-qe-save]');
  const p = await saved(page);
  expect(p.label).toBe('Pink, Olive');
  expect(p.block).toMatch(/variations: .*"pink"/);
  expect(p.block).not.toMatch(/variations: .*"blue"/);
});

test('light checked fabrics: every new photo of another check becomes its own colour', async ({ page }) => {
  await openProduct(page, { main: 'peachcheck', rows: [['Peach Check', 'peachcheck']] });
  const add = page.locator('#pmGalHidden .pm-gallery-file-input');
  await add.setInputFiles(file('mintcheck'));
  await expect.poll(() => names(page)).toHaveLength(2);
  await add.setInputFiles(file('lilaccheck'));
  await expect.poll(() => names(page)).toHaveLength(3);
  const all = await names(page);
  expect(new Set(all).size).toBe(3);
  for (const n of all) expect(n).toMatch(/ Check$/);
});

test('an older product: a photo without a colour button gets one on Update, wrong names are asked about, variations follow', async ({ page }) => {
  await openProduct(page, { main: 'peachcheck', gallery: ['mintcheck', 'lilaccheck'], rows: [['Pink', 'peachcheck'], ['White', 'mintcheck']],
    extra: 'productType: "variable", variations: [{color: "pink", price: 990}, {color: "white", price: 1050}], defaultAttributes: {"color":"white"},' });
  await page.click('#pmEditUpdate');
  const box = page.locator('#pmColorCheck');
  await expect(box).toContainText('Name: White');
  await expect(box.locator('li')).toHaveCount(1);
  await box.locator('[data-cc="fix"]').click();
  const p = await saved(page);
  expect(p.rows.map((r) => r.image)).toEqual(['peachcheck', 'mintcheck', 'lilaccheck'].map((c) => '/images/uploads/t-' + c + '.png'));
  expect(p.rows[0].colorLabel).toBe('Pink');
  expect(p.rows[1].colorLabel).toMatch(/ Check$/);
  expect(p.block).toContain('"color":"' + p.rows[1].color + '"');
  expect(p.block).not.toMatch(/"color":\s*"white"/);
});

test('Update gives a photo without a colour button its colour without asking; removed, it stays removed', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['pink'], rows: [['Blue', 'blue']] });
  await page.click('#pmEditUpdate');
  expect((await saved(page)).label).toBe('Blue, Pink');
  await expect(page.locator('#pmColorCheck')).toHaveCount(0);
  await expect(page.locator('#pmEditUpdate')).toBeEnabled();
  await page.locator('[data-color-remove="1"]').evaluate((b) => b.click());
  // Another visit to the panel: the product is saved again with the photo still in the gallery.
  await openProduct(page, { main: 'blue', gallery: ['pink'], rows: [['Blue', 'blue']] });
  await page.click('#pmEditUpdate');
  expect((await saved(page)).label).toBe('Blue');
});

test('a mint check next to a plain mint dress becomes its own colour', async ({ page }) => {
  await openProduct(page, { main: 'mint', gallery: ['mintcheck'], rows: [['Mint', 'mint']] });
  await page.click('#pmEditUpdate');
  const p = await saved(page);
  expect(p.rows).toHaveLength(2);
  expect(p.rows[1].colorLabel).toMatch(/ Check$/);
});

test('a colour without a photo gets the gallery photo that shows it, without a question', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['olive'], rows: [['Blue', 'blue'], ['Dark Olive', '']] });
  await page.click('#pmEditUpdate');
  const p = await saved(page);
  await expect(page.locator('#pmColorCheck')).toHaveCount(0);
  expect(p.rows.map((r) => r.image)).toEqual(['/images/uploads/t-blue.png', '/images/uploads/t-olive.png']);
});

test('an automatically added colour the owner removes is not added again on Update', async ({ page }) => {
  await openProduct(page, { main: 'blue', rows: [['Blue', 'blue']] });
  await page.locator('#pmGalHidden .pm-gallery-file-input').setInputFiles(file('pink'));
  await expect.poll(() => names(page)).toEqual(['Blue', 'Pink']);
  await page.evaluate(() => { const r = document.querySelectorAll('.pm-color-variation-row')[1]; r.querySelector('[data-color-remove],[data-remove-color],.pm-color-remove,button[title*="emove"],button[aria-label*="emove"]').click(); });
  await expect.poll(() => names(page)).toEqual(['Blue']);
  await page.click('#pmEditUpdate');
  expect((await saved(page)).label).toBe('Blue');
  await expect(page.locator('#pmColorCheck')).toHaveCount(0);
});

test('a photo deleted from the gallery is not kept by its colour or by a variation', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['pink'], rows: [['Blue', 'blue'], ['Pink', 'pink']],
    extra: 'productType: "variable", variations: [{size: "Body 48", price: 900, image: "/images/uploads/t-pink.png"}],' });
  await page.locator('.pm-wp-gal-del').first().click();
  await page.click('#pmEditUpdate');
  const p = await saved(page);
  expect(p.rows.map((r) => [r.colorLabel, r.image])).toEqual([['Blue', '/images/uploads/t-blue.png'], ['Pink', '']]);
  expect(p.block).not.toContain('t-pink.png');
  expect(p.block).toContain('Body 48'); // the variation itself stays
  await expect(page.locator('body')).toContainText('No photo for: Pink');
});

test('colours that still point to photos deleted earlier: the new gallery photo takes the place, the old ones go', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['olive'], rows: [['Blue', 'blue'], ['Olive', 'denim'], ['Pink', 'pink']] });
  await page.click('#pmEditUpdate');
  const p = await saved(page);
  expect(p.rows.map((r) => r.image)).toEqual(['/images/uploads/t-blue.png', '/images/uploads/t-olive.png', '']);
  expect(p.block).not.toMatch(/t-(denim|pink)\.png/);
});

test('choosing a photo that another colour already has asks first', async ({ page }) => {
  await openProduct(page, { main: 'blue', gallery: ['pink'], rows: [['Blue', 'blue'], ['Pink', 'pink']] });
  const photo = () => page.locator('.pm-color-variation-row').nth(0).locator('[data-color-field="image"]').inputValue();
  const pick = () => page.locator('.pm-color-variation-row').nth(0).locator('.pm-color-photo-opt').nth(1).evaluate((b) => b.click());
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await pick();
  expect(asked).toContain('Pink');
  expect(await photo()).toBe('/images/uploads/t-blue.png');
  page.once('dialog', (d) => d.accept());
  await pick();
  expect(await photo()).toBe('/images/uploads/t-pink.png');
});
