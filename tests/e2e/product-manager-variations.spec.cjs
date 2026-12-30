// Product Manager → Edit product: WooCommerce-style product type, Attributes and Variations panels.
const { test, expect } = require('@playwright/test');

async function stub(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.__stockCommits=[];window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},cached:function(){return null},' +
      'getStockVariants:function(){return Promise.resolve({ok:true,items:[{productId:"ABY-MAROON-1",variant:"Length 54",tracked:true,available:7}]})},' +
      'commitStockCsv:function(rows){window.__stockCommits.push(rows);return Promise.resolve({ok:true,applied:rows.length,skipped:0})}};'
  }));
}

async function openMaroon(page, answers, beforeNavigation) {
  await stub(page);
  page.on('dialog', (d) => {
    const m = d.message();
    const hit = Object.keys(answers || {}).find((k) => m.indexOf(k) !== -1);
    d.accept(hit ? answers[hit] : undefined);
  });
  if (beforeNavigation) await beforeNavigation();
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true, publish: (files) => { window.__published = files; return Promise.resolve({ ok: true }); } }); });
  // By search: the owner's newest product is at the top of the list.
  await page.locator('#pmAllSearch').fill('ABY-MAROON-1');
  await expect(async () => {
    await page.locator('#pmAllRows tr .pm-row-title').first().click();
    await expect(page.locator('.pm-wp-name')).toHaveValue('Maroon Abaya Set', { timeout: 1500 });
  }).toPass();
}

async function publishedBlock(page) {
  await expect.poll(() => page.evaluate(() => !!window.__published)).toBe(true);
  const file = await page.evaluate(() => window.__published.find((f) => f.path === 'category-products.js').content);
  const start = file.indexOf('"ABY-MAROON-1"');
  return file.slice(start, file.indexOf('\n    }', start));
}

test('product type, attributes with "Used for variations", generate, edit variation cards and publish', async ({ page }) => {
  await openMaroon(page, { 'regular prices by': '10%' });
  // Simple product: no Variations tab, like WooCommerce.
  await expect(page.locator('#pmProductType')).toHaveValue('simple');
  await expect(page.locator('[data-etab="variations"]')).toHaveCount(0);
  await page.selectOption('#pmProductType', 'variable');
  await expect(page.locator('[data-etab="variations"]')).toBeVisible();
  await expect(page.locator('[data-epanel="attributes"]')).toBeVisible();

  // Attributes: one box per attribute; Long values edited with "|", Option not used for variations.
  const mount = page.locator('#pmAttrMount');
  await expect(mount.locator('.pmw-box-head:not(.pmw-global-attributes-head) b')).toHaveText(['Option', 'Color', 'Body', 'Abaya Length']);
  await expect(mount.locator('[data-pa="used"][data-id="body"]')).not.toBeChecked();
  await expect(mount.locator('[data-pa="used"][data-id="length"]')).toBeChecked();
  await mount.locator('[data-pa="values"][data-id="length"]').fill('50 | 52 | 54 | 56');
  await mount.locator('[data-pa="used"][data-id="type"]').uncheck();
  await mount.locator('[data-pa="save"]').click();
  await expect(page.locator('[data-ef="sizes"]')).toHaveValue('50, 52, 54, 56');

  // Variations: generate one per Long value (4), WooCommerce cards.
  await page.click('[data-etab="variations"]');
  const vars = page.locator('[data-epanel="variations"] .pmw-var');
  await expect(page.locator('.pmw-empty')).toContainText('Abaya Length');
  await page.click('[data-pv="generate"]');
  await expect(vars).toHaveCount(4);
  await expect(vars.nth(0).locator('.pmw-id')).toHaveText('#1');
  await expect(vars.nth(0).locator('[data-pv="attr"]')).toHaveValue('Length 50');
  await expect(vars.nth(0).locator('[data-pv="attr"] option').first()).toHaveText('Any Abaya Length…');

  await vars.nth(0).locator('[data-pv="edit"]').click();
  const c1 = vars.nth(0);
  await c1.locator('[data-pv="regular"]').fill('1800');
  await c1.locator('[data-pv="regular"]').blur();
  await c1.locator('[data-pv="sale"]').fill('1650');
  await c1.locator('[data-pv="sale"]').blur();
  // Variation Schedule: own sale dates.
  await c1.locator('[data-pv="sched"]').click();
  await c1.locator('[data-pv="sfrom"]').fill('2030-02-01');
  await c1.locator('[data-pv="sto"]').fill('2030-02-05');
  await c1.locator('[data-pv="sto"]').blur();
  await expect(c1.locator('[data-pv="nosched"]')).toBeVisible();
  // Variation image like WooCommerce: the image button on the row opens the Media Library.
  await page.route('**/media-manifest.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 1, items: [{ path: 'images/variation-photo.webp', date: 1 }] }) }));
  await page.route('**/api/media-library', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, items: [] }) }));
  const galleryBefore = await page.locator('#pmGalView .pm-wp-gallery li').count();
  await c1.locator('.pmw-img').click();
  const lib = page.locator('#maMediaModal');
  await expect(lib.locator('.mam-head h1')).toHaveText('Variation image #1');
  await expect(lib.locator('#mamFilter')).toHaveValue('mine'); // opens on this product's photos
  await lib.locator('#mamFilter').selectOption('all');
  await lib.locator('.mam-item[title="variation-photo.webp"]').click();
  await lib.locator('.mam-go').click();
  await expect(lib).toBeHidden();
  await expect(vars.nth(0).locator('.pmw-img img')).toHaveAttribute('src', /variation-photo\.webp/);
  // The website shows a variation photo from the gallery, so it was added there too.
  await expect(page.locator('#pmGalView .pm-wp-gallery li')).toHaveCount(galleryBefore + 1);

  await vars.nth(1).locator('[data-pv="edit"]').click();
  await vars.nth(1).locator('[data-pv="enabled"]').uncheck();
  await expect(vars.nth(1)).toHaveClass(/is-off/);

  // Counted stock loads into Manage stock; another variation can switch to Out of stock.
  await vars.nth(2).locator('[data-pv="edit"]').click();
  await expect(vars.nth(2).locator('[data-pv="manage"]')).toBeChecked();
  await expect(vars.nth(2).locator('[data-pv="stock"]')).toHaveValue('7');
  await vars.nth(3).locator('[data-pv="edit"]').click();
  await vars.nth(3).locator('[data-pv="status"]').selectOption('outofstock');
  await expect(vars.nth(3).locator('.pmw-var-head')).toContainText('Out of stock');
  await vars.nth(3).locator('[data-pv="manage"]').check();
  await vars.nth(3).locator('[data-pv="stock"]').fill('5');

  // Bulk: increase regular prices by 10% (the first variation 1800 → 1980, keeping its 1650 sale).
  await page.selectOption('[data-pv="bulk"]', 'regular-up');
  await expect(vars.nth(0).locator('[data-pv="regular"]')).toHaveValue('1980');
  await expect(vars.nth(0).locator('[data-pv="sale"]')).toHaveValue('1650');

  await page.click('#pmEditUpdate');
  const block = await publishedBlock(page);
  await expect(page.locator('#pmEditNote')).toContainText('Stock saved for 1');
  expect(block).toContain('variations: [');
  expect(block).toMatch(/"size":"Length 50"[^}]*"price":1650,"regularPrice":1980/);
  expect(block).toMatch(/"size":"Length 50"[^}]*"saleFrom":"2030-02-01","saleTo":"2030-02-05"/);
  expect(block).toMatch(/"size":"Length 52"[^}]*"enabled":false/);
  expect(block).toMatch(/"size":"Length 56"[^}]*"stockStatus":"outofstock"/);
  expect(block).toContain('variationAttributes: ["length"]');
  expect(block).toContain('productType: "variable"');
  const commits = await page.evaluate(() => window.__stockCommits);
  expect(commits).toEqual([[{ productId: 'ABY-MAROON-1', productName: 'Maroon Abaya Set', category: 'abaya', variant: 'Length 56', qty: 5, reason: 'Product Manager variations' }]]);
});

test('Add manually, remove, and switching back to a simple product removes the variations', async ({ page }) => {
  await openMaroon(page);
  await page.selectOption('#pmProductType', 'variable');
  await page.click('[data-etab="variations"]');
  await page.click('[data-pv="generate"]');
  const vars = page.locator('[data-epanel="variations"] .pmw-var');
  await expect(vars).toHaveCount(14); // 2 options × 7 lengths (Body is off for abaya)
  await vars.nth(0).locator('[data-pv="del"]').click();
  await expect(vars).toHaveCount(13);
  await page.click('[data-pv="add"]');
  await expect(vars).toHaveCount(14);
  await expect(vars.nth(13).locator('[data-pv="attr"]').first()).toHaveValue('');
  await page.selectOption('#pmProductType', 'simple');
  await expect(page.locator('[data-etab="variations"]')).toHaveCount(0);
  await page.click('#pmEditUpdate');
  const block = await publishedBlock(page);
  expect(block).not.toContain('variations');
});

test('ticks changed on Attributes are kept when opening Variations without pressing Save attributes', async ({ page }) => {
  await openMaroon(page);
  await page.selectOption('#pmProductType', 'variable');
  const mount = page.locator('#pmAttrMount');
  await mount.locator('[data-pa="used"][data-id="type"]').uncheck();
  await mount.locator('[data-pa="values"][data-id="length"]').fill('50 | 52');
  await page.click('[data-etab="variations"]');
  await expect(page.locator('[data-epanel="variations"]')).toBeVisible();
  await expect(page.locator('#pmEditNote')).toContainText('Attributes saved automatically');
  await page.click('[data-pv="generate"]');
  await expect(page.locator('[data-epanel="variations"] .pmw-var')).toHaveCount(2); // Long 50, 52 only
});

test('variation image remains attached to the same photo after gallery reorder', async ({ page }) => {
  await openMaroon(page, undefined, async () => {
    await page.route('**/category-products.js*', async (route) => {
      const response = await route.fetch();
      // Whatever the Maroon set's main photo is today (the owner can change it from the panel).
      const body = (await response.text()).replace(
        /(image: "[^"]*Maroon[^"]*",)/,
        '$1 images: ["/images/e2e-photo-a.webp", "/images/e2e-photo-b.webp"],'
      );
      await route.fulfill({ response, body });
    });
  });
  await page.selectOption('#pmProductType', 'variable');
  await page.locator('[data-etab="variations"]').click();
  await page.locator('[data-pv="generate"]').click();
  const variation = page.locator('[data-epanel="variations"] .pmw-var').first();
  await page.route('**/media-manifest.json*', (r) => r.fulfill({ contentType: 'application/json', body: '{"version":1,"items":[]}' }));
  await page.route('**/api/media-library', (r) => r.fulfill({ contentType: 'application/json', body: '{"ok":true,"items":[]}' }));
  await variation.locator('[data-pv="edit"]').click();
  // The Media Library opens on "This product's photos"; choose photo B.
  await variation.locator('.pmw-img').click();
  const lib = page.locator('#maMediaModal');
  await expect(lib.locator('#mamFilter')).toHaveValue('mine');
  await lib.locator('.mam-item[title="e2e-photo-b.webp"]').click();
  await lib.locator('.mam-go').click();
  await expect(variation.locator('.pmw-img img')).toHaveAttribute('src', '/images/e2e-photo-b.webp');

  // Reorder gallery photos through the same UI controls used by administrators.
  await page.locator('[data-etab="general"]').click();
  const rightArrow = page.locator('.pm-gallery-move[data-gi="0"][data-dir="1"]');
  if (await rightArrow.count()) await rightArrow.evaluate((button) => button.click());
  await page.locator('[data-etab="variations"]').click();
  await expect(page.locator('[data-epanel="variations"] .pmw-var').first().locator('.pmw-img img'))
    .toHaveAttribute('src', '/images/e2e-photo-b.webp');
});

test('renaming a color updates the selected variation key before publish', async ({ page }) => {
  await openMaroon(page);
  await page.locator('[data-etab="attributes"]').click();
  await page.evaluate(() => { const d = document.getElementById('pmMoreDetails'); if (d) d.open = true; }); // "More details" box
  await page.locator('#pmColorAdd').click();
  const secondColor = page.locator('#pmColorVariationList [data-color-row]:last-child');
  await secondColor.locator('[data-color-field="label"]').fill('Black');
  await secondColor.locator('[data-color-photo]').first().click();
  await page.selectOption('#pmProductType', 'variable');
  await page.locator('[data-etab="variations"]').click();
  await page.locator('[data-pv="generate"]').click();
  const first = page.locator('[data-epanel="variations"] .pmw-var').first();
  await first.locator('[data-pv="edit"]').click();

  // Change the product's color label (the editor derives its variation key from that label).
  await page.locator('[data-etab="attributes"]').click();
  const colorLabel = page.locator('#pmColorVariationList [data-color-field="label"]').first();
  await colorLabel.fill('Deep Maroon');
  await colorLabel.dispatchEvent('change');
  await page.locator('[data-etab="variations"]').click();

  const colorSelects = page.locator('[data-epanel="variations"] .pmw-var [data-pv="attr"][data-attr="color"]');
  await expect(colorSelects.first().locator('option[value="deep-maroon"]')).toHaveCount(1);
  for (let i = 0; i < await colorSelects.count(); i++) {
    if (await colorSelects.nth(i).inputValue() === 'maroon') await colorSelects.nth(i).selectOption('deep-maroon');
  }
  await page.locator('#pmEditUpdate').click();
  // "Black" was given a maroon photo above, so the colour check asks; the owner keeps the names.
  await page.locator('#pmColorCheck [data-cc="keep"]').click();
  const block = await publishedBlock(page);
  expect(block).toContain('"color":"deep-maroon"');
  expect(block).not.toContain('"color":"maroon"');
});

test('assigns saved Global Attribute terms to a product without changing variation or stock fields', async ({ page }) => {
  await openMaroon(page);
  await page.route('**/api/global-attributes', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, revision: 1, attributes: [
      { id: 'fabric-type', name: 'Fabric Type', terms: [{ id: 'cotton', name: 'Cotton' }, { id: 'linen', name: 'Linen' }], variation: true, visible: true }
    ] })
  }));
  const before = await page.evaluate(() => {
    const products = Object.values(window.CATEGORY_PRODUCTS || {}).flat();
    const product = products.find((item) => item && item.id === 'ABY-MAROON-1');
    return product ? { productType: product.productType || '', variations: product.variations || null, variationAttributes: product.variationAttributes || null, stock: product.stock, stockVariants: product.stockVariants || null } : null;
  });
  await page.locator('[data-etab="attributes"]').click();
  const mount = page.locator('#pmAttrMount');
  await expect(mount.locator('[data-pga-enable="fabric-type"]')).toBeVisible();
  await mount.locator('[data-pga-enable="fabric-type"]').check();
  await mount.locator('[data-pga-term="fabric-type"][data-term-id="cotton"]').check();
  await page.locator('#pmEditUpdate').click();
  const block = await publishedBlock(page);
  expect(block).toContain('globalAttributes: [{"id":"fabric-type","name":"Fabric Type","terms":[{"id":"cotton","name":"Cotton"}],"variation":true,"visible":true}]');
  const after = await page.evaluate(() => {
    const products = Object.values(window.CATEGORY_PRODUCTS || {}).flat();
    const product = products.find((item) => item && item.id === 'ABY-MAROON-1');
    return product ? { productType: product.productType || '', variations: product.variations || null, variationAttributes: product.variationAttributes || null, stock: product.stock, stockVariants: product.stockVariants || null } : null;
  });
  expect(after).toEqual(before);
});

test('a variation price set through its Edit panel saves and publishes', async ({ page }) => {
  await openMaroon(page);
  await page.selectOption('#pmProductType', 'variable');
  await page.click('[data-etab="variations"]');
  await page.click('[data-pv="generate"]');
  const vars = page.locator('[data-epanel="variations"] .pmw-var');
  await vars.first().locator('[data-pv="edit"]').click();
  await vars.first().locator('[data-pv="regular"]').fill('1777');
  await vars.first().locator('[data-pv="regular"]').blur();
  await page.click('#pmEditUpdate');
  const block = await publishedBlock(page);
  expect(block).toContain('"price":1777');
});

test('Attributes: Bangla names like "কামিজ লং" work, one-click buttons, and extras folded into More details', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await page.click('#pmHeaderAdd');
  await page.check('[data-cat-check="premium-two-piece"]');
  await page.uncheck('[data-cat-check="abaya"]');
  await page.click('[data-etab="attributes"]');
  // The optional size/colour section is folded away on a new product.
  await expect(page.locator('#pmMoreDetails')).not.toHaveAttribute('open', '');
  await expect(page.locator('#pmMeasures')).toBeHidden();
  const mount = page.locator('#pmAttrMount');
  await mount.locator('[data-pa="new"]').click();
  await expect(mount.locator('[data-pa="add-quick"]').first()).toBeVisible();
  await mount.locator('[data-pa="new-name"]').fill('কামিজ লং');
  await mount.locator('[data-pa="add-selected"]').click();
  await expect(mount.locator('[data-attr="length"]')).toBeVisible();
  // One-click button for another attribute.
  await mount.locator('[data-pa="new"]').click();
  await mount.locator('[data-pa="add-quick"][data-id="body"]').click();
  await expect(mount.locator('[data-attr="body"]')).toBeVisible();
  // An unknown name explains what can be used, in English and Bangla.
  await mount.locator('[data-pa="new"]').click();
  await mount.locator('[data-pa="new-name"]').fill('ওড়না');
  await mount.locator('[data-pa="add-selected"]').click();
  await expect(mount).toContainText('is not an attribute of this product');
  await expect(mount).toContainText('Dress Length (জামার লং)');
  // Dress and pajama lengths have their own, clearly named boxes.
  await expect(mount.locator('[data-attr="length"] .pmw-box-head b')).toHaveText('Dress Length');
  await expect(mount.locator('[data-attr="length"] .pmw-hint-what')).toContainText('dress / kameez only');
  await mount.locator('[data-pa="new-name"]').fill('পায়জামার লং');
  await mount.locator('[data-pa="add-selected"]').click();
  await expect(mount.locator('[data-attr="palazzo"] .pmw-box-head b')).toHaveText('Pajama Length');
});

test('Color attribute: type any colour names; renaming keeps the photo; a colour without a photo can be published', async ({ page }) => {
  await stub(page);
  await page.goto('/product-manager.html');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.__published = null;
    window.MaCatalogPublisher = Object.assign({}, window.MaCatalogPublisher, { isReady: () => true,
      publish: (files) => { window.__published = files; return Promise.resolve({ ok: true }); } });
  });
  // P-197025F0B8FF4107: Navy Blue, Maroon, Olive — each with a photo.
  await expect(page.locator('#pmAllRows tr').first()).toBeVisible(); // list loaded before searching
  const row = page.locator('#pmAllRows tr').filter({ hasText: 'P-197025F0B8FF4107' }).first();
  await expect(async () => {
    await page.fill('#pmAllSearch', 'P-197025F0B8FF4107');
    await page.click('#pmAllSearchBtn');
    await expect(row).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  await row.locator('.pm-row-title').click();
  await page.click('[data-etab="attributes"]');
  const mount = page.locator('#pmAttrMount');
  await expect(mount.locator('[data-pa="new"]')).toBeVisible(); // attributes box has loaded
  if (!(await mount.locator('[data-pa="values"][data-id="color"]').count())) {
    await mount.locator('[data-pa="new"]').click();
    await mount.locator('[data-pa="add-quick"][data-id="color"]').click();
  }
  const box = mount.locator('[data-pa="values"][data-id="color"]');
  await expect(box).toBeEditable();
  await expect(box).toHaveValue('Navy Blue | Maroon | Olive');
  // Rename Olive → Mint Green (keeps its photo), keep the others, add a new colour without a photo.
  await box.fill('Navy Blue | Maroon | Mint Green | Peach Pink');
  await mount.locator('[data-pa="save"]').click();
  await page.click('[data-etab="attributes"]');
  await expect(page.locator('#pmColorVariationList [data-color-field="label"]')).toHaveCount(4);
  await page.click('#pmEditUpdate');
  await expect.poll(() => page.evaluate(() => !!window.__published)).toBe(true);
  const file = await page.evaluate(() => window.__published.find((f) => f.path === 'category-products.js').content);
  const at = file.indexOf('id: "P-197025F0B8FF4107"'), entry = file.slice(at, file.indexOf('\n    }', at));
  const rows = JSON.parse(/colorVariants: (\[.*\])/.exec(entry)[1]);
  expect(rows.map((r) => r.colorLabel)).toEqual(['Navy Blue', 'Maroon', 'Mint Green', 'Peach Pink']);
  expect(rows[2].image).not.toBe('');   // renamed colour kept Olive's photo
  expect(rows[3].image).toBe('');       // new colour: no photo, still published
  expect(rows.map((r) => r.color)).toEqual(['navy-blue', 'maroon', 'mint-green', 'peach-pink']);
});

test('Global Attributes marked for variations generate purchasable term-specific variation rows', async ({ page }) => {
  await openMaroon(page);
  await page.route('**/api/global-attributes', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, revision: 2, attributes: [
      { id: 'fabric-type', name: 'Fabric Type', terms: [{ id: 'cotton', name: 'Cotton' }, { id: 'linen', name: 'Linen' }], variation: true, visible: true }
    ] })
  }));
  await page.selectOption('#pmProductType', 'variable');
  await page.locator('[data-etab="attributes"]').click();
  const mount = page.locator('#pmAttrMount');
  await mount.locator('[data-pga-enable="fabric-type"]').check();
  await mount.locator('[data-pga-term="fabric-type"][data-term-id="cotton"]').check();
  await mount.locator('[data-pga-term="fabric-type"][data-term-id="linen"]').check();
  // Isolate the custom global attribute from the product's legacy Option/Color/Size dimensions.
  for (const checkbox of await mount.locator('[data-pa="used"]').all()) {
    if (await checkbox.isChecked()) await checkbox.uncheck();
  }
  await mount.locator('[data-pa="save"]').click();
  await page.locator('[data-etab="variations"]').click();
  await expect(page.locator('[data-epanel="variations"]')).toBeVisible();
  await expect(page.locator('[data-pv="generate"]')).toBeEnabled();
  await page.locator('[data-pv="generate"]').click();
  const rows = page.locator('[data-epanel="variations"] .pmw-var');
  await expect(rows).toHaveCount(2);
  const selectors = page.locator('[data-epanel="variations"] [data-pv="attr"][data-attr="global:fabric-type"]');
  await expect(selectors).toHaveCount(2);
  await expect(selectors.nth(0)).toHaveValue('cotton');
  await expect(selectors.nth(1)).toHaveValue('linen');
  await rows.nth(0).locator('[data-pv="edit"]').click();
  await rows.nth(0).locator('[data-pv="regular"]').fill('1200');
  await rows.nth(0).locator('[data-pv="regular"]').blur();
  await rows.nth(1).locator('[data-pv="edit"]').click();
  await rows.nth(1).locator('[data-pv="regular"]').fill('1400');
  await rows.nth(1).locator('[data-pv="regular"]').blur();
  await page.locator('#pmEditUpdate').click();
  const block = await publishedBlock(page);
  expect(block).toContain('"variation":true');
  expect(block).toContain('"id":"fabric-type","termId":"cotton"');
  expect(block).toContain('"id":"fabric-type","termId":"linen"');
  expect(block).toContain('"price":1200');
  expect(block).toContain('"price":1400');
});

test('variation rows keep Edit and Remove on screen at normal zoom, with five attributes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openMaroon(page, {});
  await page.route('**/api/global-attributes', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, revision: 2, attributes: [
      { id: 'fabric-type', name: 'Fabric Type', terms: [{ id: 'cotton', name: 'Cotton' }], variation: true, visible: true },
      { id: 'sleeve', name: 'Sleeve', terms: [{ id: 'full', name: 'Full' }], variation: true, visible: true },
      { id: 'palazzo', name: 'Palazzo', terms: [{ id: '38', name: '38' }], variation: true, visible: true }
    ] })
  }));
  await page.selectOption('#pmProductType', 'variable');
  const mount = page.locator('#pmAttrMount');
  await mount.locator('[data-pa="values"][data-id="body"]').fill('48 | 50');
  await mount.locator('[data-pa="used"][data-id="body"]').check();
  await mount.locator('[data-pa="used"][data-id="length"]').check();
  await mount.locator('[data-pa="used"][data-id="type"]').uncheck();
  for (const [id, term] of [['fabric-type', 'cotton'], ['sleeve', 'full'], ['palazzo', '38']]) {
    await mount.locator(`[data-pga-enable="${id}"]`).check();
    await mount.locator(`[data-pga-term="${id}"][data-term-id="${term}"]`).check();
  }
  await mount.locator('[data-pa="save"]').click();
  await page.click('[data-etab="variations"]');
  await page.click('[data-pv="add"]');
  const row = page.locator('[data-epanel="variations"] .pmw-var').first();
  await expect(row.locator('[data-pv="attr"]')).toHaveCount(5);
  for (const width of [1920, 1536, 1366, 1280, 1100, 1024, 853, 768, 390]) {
    await page.setViewportSize({ width, height: 860 });
    const out = await row.evaluate((el) => {
      const panel = el.closest('[data-epanel]').getBoundingClientRect();
      const right = Math.min(panel.right, document.documentElement.clientWidth) + 1;
      return Array.from(el.querySelectorAll('.pmw-var-head select, [data-pv="edit"], [data-pv="del"]'))
        .map((n) => ({ what: n.getAttribute('aria-label') || n.textContent, r: n.getBoundingClientRect() }))
        .filter((x) => x.r.right > right || x.r.left < panel.left || x.r.width < 30)
        .map((x) => x.what + ' ' + Math.round(x.r.left) + '-' + Math.round(x.r.right) + ' panel ends ' + Math.round(right));
    });
    if (process.env.SHOT) { await row.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}-${width}.png` }); console.log(width, out); }
    else expect(out, 'cut off at ' + width + 'px').toEqual([]);
  }
});

test('a product can be moved to every category: its own category data follows and it saves', async ({ page }) => {
  await openMaroon(page);
  const keys = await page.$$eval('[data-taxpanel="cat-all"] [data-cat-check]', (els) => els.map((e) => e.getAttribute('data-cat-check')));
  expect(keys.length).toBeGreaterThan(3);
  let from = 'abaya';
  for (const key of keys.filter((k) => k !== 'abaya')) {
    await page.evaluate(() => { window.__published = null; });
    await page.locator(`[data-taxpanel="cat-all"] [data-cat-check="${key}"]`).check();
    await page.locator(`[data-taxpanel="cat-all"] [data-cat-check="${from}"]`).uncheck();
    await page.locator('.pm-wp-edit button', { hasText: /^Update$/ }).first().click();
    const block = await publishedBlock(page);
    expect(block, key).toContain(`category: "${key}"`);
    // First in its new category.
    const first = await page.evaluate((k) => {
      const w = {}; new Function('window', window.__published.find((f) => f.path === 'category-products.js').content)(w);
      const p = w.CATEGORY_PRODUCTS[k][0];
      return [p.id, p.dateAdded, Date.now() - p.addedAt < 60000];
    }, key);
    expect(first, key).toEqual(['ABY-MAROON-1', '2026-05-28', true]);
    await expect(page.locator('.pm-wp-edit')).toContainText(/Saved/);
    from = key;
  }
});
