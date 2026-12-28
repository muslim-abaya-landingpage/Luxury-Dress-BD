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
  await expect(page.locator('h1')).toHaveText('Add new order');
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
