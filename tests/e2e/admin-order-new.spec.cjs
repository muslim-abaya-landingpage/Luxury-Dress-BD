const { test, expect } = require('@playwright/test');

/** The first catalogue product may come in several colours; one must then be chosen. */
async function pickFirstColour(page) {
  if (await page.locator('#noColourWrap').isVisible()) await page.locator('#noColour').selectOption({ index: (await page.locator('#noColour option').count()) - 1 });
}

async function stubAdmin(page, calls) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/admin-panel.js*', (r) => r.fulfill({ contentType: 'application/javascript', body:
    'window.MaPanel={init:function(){return Promise.resolve({ok:true});},toast:function(m,b){window.__toast=m;},esc:function(s){return String(s);}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    window.MaAdmin = { call: function (type, f) {
      window.__calls.push([type, JSON.parse(JSON.stringify(f || {}))]);
      if (type === 'AdminOrderList') return Promise.resolve({ orders: [{ phone: '01711111111', name: 'Rahima Akter', address: 'House 3, Road 2, Mirpur 10', district: 'ঢাকা' }] });
      if (type === 'AdminCouponCheck') return Promise.resolve({ ok: true, discount: 100 });
      if (type === 'AdminOrderCreate') return Promise.resolve({ ok: true, orderId: 'MA-20261021-1234', row: 60, status: 'Confirmed' });
      if (type === 'AdminOrderGet') return Promise.resolve({ ok: true, order: { orderId: 'MA-20261021-1234', total: 1080 } });
      if (type === 'AdminSendCourier') return Promise.resolve({ ok: true });
      return Promise.resolve({ ok: true });
    } }; window.MaAdmin.inboxCall = window.MaAdmin.call; window.__calls = [];` }));
}

test('new order page: customer lookup, add item, coupon, create + send to courier', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'EID10' : undefined));
  await stubAdmin(page);
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/admin-order-new.html');
  await expect(page.locator('h1')).toHaveText('Create Order');
  await expect(page.locator('#noBillView')).toContainText('No billing address set.');

  // pick an existing customer → billing + shipping filled, Dhaka charge 80
  await expect.poll(() => page.locator('#noCustList option').count()).toBe(1);
  await page.fill('#noCustomer', 'Rahima Akter · 01711111111');
  await page.locator('#noCustomer').dispatchEvent('change');
  await expect(page.locator('#noBillView')).toContainText('01711111111');
  await expect(page.locator('#noShipView')).toContainText('Mirpur 10');
  await expect(page.locator('#noShipping')).toHaveValue('80');

  // add a catalogue product
  await page.click('#noAddBtn');
  const label = await page.locator('#noProdList option').first().getAttribute('value');
  await page.fill('#noProdSearch', label);
  await page.locator('#noProdSearch').dispatchEvent('change');
  await expect(page.locator('#noProdPick')).toBeVisible();
  await page.locator('#noSize').selectOption({ index: 1 });
  await page.fill('#noItemPrice', '1000');
  await pickFirstColour(page);
  await page.click('#noAddPicked');
  await expect(page.locator('#noItems tr')).toHaveCount(1);
  await expect(page.locator('#noSub')).toHaveText('৳1,000');

  await page.click('#noCouponBtn');
  await expect(page.locator('#noCouponRow')).toBeVisible();
  await page.fill('#noAdvance', '200');
  await page.locator('#noAdvance').dispatchEvent('input');
  await expect(page.locator('#noTotal')).toHaveText('৳980');
  await expect(page.locator('#noDue')).toHaveText('৳780');
  await page.screenshot({ path: 'test-results/new-order-page.png', fullPage: true });

  await page.selectOption('#noStatus', 'Confirmed');
  await page.selectOption('#noAction', 'courier');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  const calls = await page.evaluate(() => window.__calls.map((c) => c[0]));
  expect(calls.filter((c) => /Create|Update|Courier/.test(c))).toEqual(['AdminOrderCreate', 'AdminSendCourier']);
  const create = await page.evaluate(() => window.__calls.find((c) => c[0] === 'AdminOrderCreate')[1]);
  expect([create.Charge, create.Phone, create.Status, create.Advance, create.CouponCode]).toEqual([80, '01711111111', 'Confirmed', 200, 'EID10']);
  const items = JSON.parse(create.ItemsJSON);
  expect(items.length).toBe(1);
  expect(items[0].price).toBe(1000);
  expect(items[0].id).not.toBe('');
  expect(errors).toEqual([]);
});

test('new order page refuses to create without required details', async ({ page }) => {
  await stubAdmin(page);
  await page.goto('/admin-order-new.html');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('নাম');
  expect(await page.evaluate(() => window.__calls.some((c) => c[0] === 'AdminOrderCreate'))).toBe(false);
});

test('new order date field stays usable across desktop and mobile layouts', async ({ page }) => {
  await stubAdmin(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin-order-new.html');

  const desktopDateWidth = await page.locator('#noDate').evaluate((el) => el.getBoundingClientRect().width);
  const desktopGeneralWidth = await page.locator('.no-col').first().evaluate((el) => el.getBoundingClientRect().width);
  const desktopCardWidth = await page.locator('.no-card').first().evaluate((el) => el.getBoundingClientRect().width);
  expect(desktopDateWidth).toBeGreaterThanOrEqual(120);
  expect(desktopGeneralWidth).toBeGreaterThan(desktopCardWidth * 0.9);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileDateWidth = await page.locator('#noDate').evaluate((el) => el.getBoundingClientRect().width);
  const mobileScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const mobileItemsWidth = await page.locator('.no-table').evaluate((el) => el.getBoundingClientRect().width);
  const mobileItemsCardWidth = await page.locator('.no-items-card').evaluate((el) => el.getBoundingClientRect().width);
  expect(mobileDateWidth).toBeGreaterThanOrEqual(120);
  expect(mobileScrollWidth).toBeLessThanOrEqual(390);
  expect(mobileItemsWidth).toBeLessThanOrEqual(mobileItemsCardWidth + 1);

  await page.setViewportSize({ width: 320, height: 740 });
  const narrowDateWidth = await page.locator('#noDate').evaluate((el) => el.getBoundingClientRect().width);
  const narrowScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(narrowDateWidth).toBeGreaterThanOrEqual(120);
  expect(narrowScrollWidth).toBeLessThanOrEqual(320);
});

test('order opened from an inbox chat: name and phone prefilled, and the chat is marked confirmed with the order', async ({ page }) => {
  await stubAdmin(page);
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/admin-order-new.html?inbox=381729145014885&psid=abc123&name=Ayesha%20Rahman&phone=01711111111');
  await expect(page.locator('#noPhone')).toHaveValue('01711111111');
  await expect(page.locator('#noName')).not.toHaveValue('');
  await page.click('#noAddBtn');
  const label = await page.locator('#noProdList option').first().getAttribute('value');
  await page.fill('#noProdSearch', label);
  await page.locator('#noProdSearch').dispatchEvent('change');
  await page.locator('#noSize').selectOption({ index: 1 });
  await page.fill('#noItemPrice', '1000');
  await pickFirstColour(page);
  await page.click('#noAddPicked');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('চ্যাটে অর্ডারটি যুক্ত হয়েছে');
  const upd = await page.evaluate(() => window.__calls.find((c) => c[0] === 'InboxUpdate')[1]);
  expect(upd).toMatchObject({ PageId: '381729145014885', PSID: 'abc123', Status: 'অর্ডার কনফার্ম', OrderId: 'MA-20261021-1234', OrderValue: '1080' });
});

test('new order page: a product in several colours needs a colour, and its photo and order text follow it', async ({ page }) => {
  await stubAdmin(page);
  await page.goto('/admin-order-new.html');
  await page.click('#noAddBtn');
  await expect.poll(() => page.locator('#noProdList option').count()).toBeGreaterThan(0);
  const pick = await page.evaluate(() => {
    const p = Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => new Set((x.colorVariants || []).filter((v) => v.image).map((v) => v.colorLabel)).size > 1);
    const v = p.colorVariants.filter((x) => x.image && x.image !== p.image)[0];
    return { label: p.name + ' · ' + p.id, colour: v.colorLabel, image: v.image };
  });
  await page.fill('#noProdSearch', pick.label);
  await page.locator('#noProdSearch').dispatchEvent('change');
  await page.fill('#noItemPrice', '760');
  await page.click('#noAddPicked');
  await expect(page.locator('#noItems .no-empty')).toHaveCount(1);
  await page.selectOption('#noColour', pick.colour);
  await expect(page.locator('#noProdImg img')).toHaveAttribute('src', pick.image);
  await page.click('#noAddPicked');
  await expect(page.locator('#noItems')).toContainText('Color: ' + pick.colour);
  await expect(page.locator('#noItems img')).toHaveAttribute('src', pick.image);
});

test('opened from a chat: the address written there wins over the old order\'s, and only for that chat', async ({ page }) => {
  await stubAdmin(page);
  const chat = { page: '381729145014885', psid: 'b', name: 'Sumi', address: 'House 5 Road 3 Uttara Dhaka', size: '44' };
  await page.addInitScript((c) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('ma_inbox_order', JSON.stringify(c)); } }, chat);
  await page.goto('/admin-order-new.html?inbox=381729145014885&psid=b&phone=01711111111');
  await expect(page.locator('#noShipView')).toContainText('House 5 Road 3 Uttara Dhaka');
  await expect(page.locator('#noNote')).toHaveValue(/সাইজ: 44/);
  await page.goto('/admin-order-new.html?inbox=381729145014885&psid=zz&phone=01711111111');
  await expect(page.locator('#noShipView')).toContainText('Mirpur 10');
});

/** Pastes like a person does: the browser sends a paste event with the clipboard text. */
async function pasteInto(page, text) {
  await expect.poll(() => page.locator('#noDistrict option').count()).toBeGreaterThan(60);
  await page.locator('#noAddress').evaluate((el, t) => {
    el.focus(); const dt = new DataTransfer(); dt.setData('text/plain', t);
    if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))) { el.setRangeText(t, el.selectionStart, el.selectionEnd, 'end'); el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true })); }
  }, text);
}

test('a WhatsApp message pasted in the address box fills customer, product, price and delivery charge, and can be undone', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await stubAdmin(page);
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/admin-order-new.html');
  const p = await page.evaluate(() => Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => !(x.colorVariants || []).length && !x.priceByType && (x.sizes || []).includes('40') && x.price > 0));
  await pasteInto(page, 'নাম: সুমি আক্তার\nমোবাইল: ০১৭১১-১১১১১১\nঠিকানা: বাসা ৫, রোড ৩\nমিরপুর ১০, ঢাকা\n' + p.name + '\nসাইজ ৪০, ২ পিস');
  await expect(page.locator('#noName')).toHaveValue('সুমি আক্তার');
  await expect(page.locator('#noPhone')).toHaveValue('01711111111');
  await expect(page.locator('#noAddress')).toHaveValue('বাসা ৫, রোড ৩, মিরপুর ১০, ঢাকা');
  await expect(page.locator('#noDistrict')).toHaveValue('ঢাকা');
  await expect(page.locator('#noShipping')).toHaveValue('80');
  await expect(page.locator('#noSource')).toHaveValue('WhatsApp');
  await expect(page.locator('#noItems')).toContainText(p.name);
  const total = '৳' + (p.price * 2 + 80).toLocaleString('en-US');
  await expect(page.locator('#noTotal')).toHaveText(total);
  await page.screenshot({ path: 'test-results/order-paste-desktop.png' });
  await page.locator('#noItems [data-k=qty]').fill('3'); // three pieces ship free, as in the shop
  await expect(page.locator('#noShipping')).toHaveValue('0');
  await page.fill('#noShipping', '60'); await page.locator('#noItems [data-k=qty]').fill('2');
  await expect(page.locator('#noShipping')).toHaveValue('60');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  const create = await page.evaluate(() => window.__calls.find((c) => c[0] === 'AdminOrderCreate')[1]);
  expect([create.Name, create.Phone, create.Charge, create.Source]).toEqual(['সুমি আক্তার', '01711111111', 60, 'WhatsApp']);
  expect(JSON.parse(create.ItemsJSON)[0]).toMatchObject({ id: p.id, size: '40', price: p.price, qty: 2 });
  expect(errors).toEqual([]);
});

test('pasted message without a product: the picker opens with the written size, a second paste replaces the first customer, undo restores', async ({ page }) => {
  await stubAdmin(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin-order-new.html');
  await pasteInto(page, 'রাবেয়া বেগম\n01811111111\nফেনী সদর\nসাইজ ৪০');
  await expect(page.locator('#noShipping')).toHaveValue('150');
  await expect(page.locator('#noItems .no-empty')).toHaveCount(1);
  await page.locator('#noPasteBox').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/order-paste-mobile.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.click('[data-paste=pick]');
  const label = await page.evaluate(() => { const x = Object.values(window.CATEGORY_PRODUCTS).flat().find((y) => !(y.colorVariants || []).length && !y.priceByType && (y.sizes || []).includes('40')); return x.name + ' · ' + x.id; });
  await page.fill('#noProdSearch', label); await page.locator('#noProdSearch').dispatchEvent('change');
  await expect(page.locator('#noSize')).toHaveValue('40');
  await page.click('#noAddPicked');
  await expect(page.locator('[data-paste=pick]')).toHaveCount(0);
  await pasteInto(page, 'Name: Rima\nAddress: House 3, Dhanmondi, Dhaka');
  await expect(page.locator('#noName')).toHaveValue('Rima');
  await expect(page.locator('#noPhone')).toHaveValue(''); // never the earlier customer's number
  await page.click('[data-paste=undo]');
  await expect(page.locator('#noName')).toHaveValue('রাবেয়া বেগম');
  await expect(page.locator('#noPhone')).toHaveValue('01811111111');
});

test('a plain address pasted alone stays as it is', async ({ page }) => {
  await stubAdmin(page);
  await page.goto('/admin-order-new.html');
  await pasteInto(page, 'বাসা ৫, মিরপুর ১০, ঢাকা');
  await expect(page.locator('#noAddress')).toHaveValue('বাসা ৫, মিরপুর ১০, ঢাকা');
  await expect(page.locator('#noPasteBox')).toBeHidden();
});

test('a message with only a total: the name is read, products at that price are offered, and any other product can be fitted to the total', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await stubAdmin(page);
  await page.setViewportSize({ width: 1366, height: 1100 });
  await page.goto('/admin-order-new.html');
  const p = await page.evaluate(() => Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => !(x.colorVariants || []).length && !x.priceByType && (x.sizes || []).includes('44') && x.price > 0));
  const msg = (total) => 'শ্যামলী\n01711111111\nSize- 44\nবাসা ৪/১সি, সেনপাড়া\nমিরপুর ১০\nTotal = ' + total + ' taka';
  await pasteInto(page, msg(p.price + 80));
  await expect(page.locator('#noName')).toHaveValue('শ্যামলী');
  await expect(page.locator('#noAddress')).toHaveValue('বাসা ৪/১সি, সেনপাড়া, মিরপুর ১০');
  await expect(page.locator('#noPasteBox')).toContainText('পণ্যের দাম ৳' + p.price);
  await page.screenshot({ path: 'test-results/order-paste-total.png' });
  await page.locator('[data-paste=offer]', { hasText: p.name }).first().click();
  await expect(page.locator('#noItems [data-k=size]')).toHaveValue('44');
  await expect(page.locator('#noTotal')).toHaveText('৳' + (p.price + 80).toLocaleString('en-US'));
  await expect(page.locator('[data-paste=fit], [data-paste=offer], [data-paste=pick]')).toHaveCount(0);
  // the same product sold at another price: one tap makes the total match
  await page.click('[data-paste=undo]');
  await page.selectOption('#noSource', 'Other');
  await pasteInto(page, msg(p.price + 80 + 37));
  await page.click('[data-paste=pick]');
  await page.fill('#noProdSearch', p.name + ' · ' + p.id); await page.locator('#noProdSearch').dispatchEvent('change');
  await page.click('#noAddPicked');
  await page.click('[data-paste=fit]');
  await expect(page.locator('#noTotal')).toHaveText('৳' + (p.price + 117).toLocaleString('en-US'));
  await expect(page.locator('[data-paste=fit]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Add products: a search shows each colour with its photo, and the chosen product shows its whole gallery to pick from', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await stubAdmin(page);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/admin-order-new.html');
  const p = await page.evaluate(() => { const x = Object.values(window.CATEGORY_PRODUCTS).flat().find((y) => { const f = window.MaNewOrder.photosOf(y); return f.filter((z) => z.colour && z.src).length > 1 && f.some((z) => !z.colour); }); const f = window.MaNewOrder.photosOf(x); return { name: x.name, photos: f, last: f.filter((z) => z.colour && z.src).pop(), extra: f.find((z) => !z.colour) }; });
  await page.click('#noAddBtn');
  await page.fill('#noProdSearch', p.name);
  await expect(page.locator('#noProdGrid [data-colour="' + p.last.colour + '"] img').first()).toHaveAttribute('src', p.last.src);
  await page.screenshot({ path: 'test-results/order-photos-grid.png' });
  await page.locator('#noProdGrid [data-colour="' + p.last.colour + '"]').first().click();
  await expect(page.locator('#noColour')).toHaveValue(p.last.colour);
  await expect(page.locator('#noPhotos [data-photo]')).toHaveCount(p.photos.length);
  await expect(page.locator('#noPhotos .is-on')).toContainText(p.last.colour);
  const first = p.photos[0];
  await page.locator('#noPhotos [data-photo="0"]').click();
  await expect(page.locator('#noColour')).toHaveValue(first.colour);
  await page.screenshot({ path: 'test-results/order-photos-pick.png' });
  await page.locator('#noPhotos .no-photo', { hasText: 'ছবি 1' }).click(); // a photo without a colour name
  await expect(page.locator('#noProdImg img')).toHaveAttribute('src', p.extra.src);
  if (await page.locator('#noSize option').count() > 1) await page.locator('#noSize').selectOption({ index: 1 });
  await page.click('#noAddPicked');
  await expect(page.locator('#noItems img')).toHaveAttribute('src', p.extra.src);
  await expect(page.locator('#noItems')).toContainText('গ্যালারির ছবি 1');
  await page.fill('#noName', 'Rima'); await page.fill('#noPhone', '01711111111'); await page.fill('#noAddress', 'House 3, Dhanmondi');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  const create = await page.evaluate(() => window.__calls.find((c) => c[0] === 'AdminOrderCreate')[1]);
  expect(create.AdminNote).toContain('গ্যালারির ছবি 1');
  expect(JSON.parse(create.ItemsJSON)[0].name).toContain('[Color: ' + first.colour + ']');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});

test('any size: typed in the window, changed later in the list, and an uncounted size asks before the order is made', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  let asked = ''; page.on('dialog', (d) => { asked = d.message(); d.accept(); });
  await stubAdmin(page);
  await page.goto('/admin-order-new.html');
  const p = await page.evaluate(() => Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => !(x.colorVariants || []).length && !x.priceByType && (x.sizes || []).includes('40') && !(x.sizes || []).includes('42')));
  await pasteInto(page, 'নাম: রিমা\nমোবাইল: 01711111111\nঠিকানা: বাসা ৫, মিরপুর ১০, ঢাকা\nসাইজ: ৪২');
  await page.click('[data-paste=pick]');
  await page.fill('#noProdSearch', p.name + ' · ' + p.id); await page.locator('#noProdSearch').dispatchEvent('change');
  await expect(page.locator('#noSizeOwn')).toHaveValue('42'); // the size the customer wrote, though not in the list
  await page.click('#noAddPicked');
  await expect(page.locator('#noItems [data-k=size]')).toHaveValue('42');
  await page.fill('#noItems [data-k=size]', '44');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#noItems').scrollIntoViewIfNeeded(); await page.screenshot({ path: 'test-results/order-own-size.png' });
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  const sent = await page.evaluate(() => window.__calls.find((c) => c[0] === 'AdminOrderCreate')[1]);
  expect(sent.AllowUntracked).toBe('1'); expect(JSON.parse(sent.ItemsJSON)[0].size).toBe('44'); expect(asked).toBe('');
  // a listed size without a stock row: the page asks once, then makes the order
  await page.goto('/admin-order-new.html');
  await page.evaluate(() => { const old = window.MaAdmin.call; window.MaAdmin.call = (t, f) => (t === 'AdminOrderCreate' && f.AllowUntracked !== '1') ? (window.__calls.push([t, f]), Promise.reject(Object.assign(new Error('স্টক নেই'), { code: 'VARIANT_NOT_TRACKED' }))) : old(t, f); });
  await pasteInto(page, 'নাম: রিমা\nমোবাইল: 01711111111\nঠিকানা: বাসা ৫, মিরপুর ১০, ঢাকা\n' + p.id + ' সাইজ ৪০');
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  expect(asked).toContain('স্টক');
  expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminOrderCreate').map((c) => c[1].AllowUntracked))).toEqual(['', '1']);
  expect(errors).toEqual([]);
});

test('a body size is sent with its stock-panel name, so a counted "Body 48" row is used', async ({ page }) => {
  await stubAdmin(page);
  await page.goto('/admin-order-new.html');
  const p = await page.evaluate(() => Object.values(window.CATEGORY_PRODUCTS).flat().find((x) => !(x.lengthSizes || []).length && !x.priceByType && x.price > 0 && (x.colorVariants || []).length && (x.sizes || []).length && window.MaOrderPaste.stockSize(x, x.sizes[0])));
  const size = p.sizes[0], colour = p.colorVariants[0].colorLabel || p.colorVariants[0].color;
  await pasteInto(page, 'নাম: রিমা\nমোবাইল: 01711111111\nঠিকানা: বাসা ৫, মিরপুর ১০, ঢাকা\nপণ্য: ' + p.id + '\nকালার: ' + colour + '\nসাইজ: ' + size);
  await expect(page.locator('#noItems [data-k=size]')).toHaveValue(size);
  await page.click('#noCreate');
  await expect(page.locator('#noStatusMsg')).toContainText('MA-20261021-1234');
  const item = await page.evaluate(() => JSON.parse(window.__calls.find((c) => c[0] === 'AdminOrderCreate')[1].ItemsJSON)[0]);
  expect(item.size).toBe(size); expect(item.stockSize).toContain('Body ' + size);
});
