const { test, expect } = require('@playwright/test');

const base = { qty: 1, charge: 70, address: 'Mirpur, Dhaka', design: '1. Premium Black Hafeza Set × 1', total: '1230', district: 'ঢাকা', payment: 'Cash On Delivery', tracking: '', consignmentId: '', courierStatus: '' };
const ORDERS = [
  { ...base, orderId: 'MA-1', name: 'Pending One', phone: '01711111111', time: '26-12-2026 10:00:00', status: 'Pending' },
  { ...base, orderId: 'MA-2', name: 'Cancelled One', phone: '01711111112', time: '26-12-2026 09:00:00', status: 'Cancelled' },
  { ...base, orderId: 'MA-3', name: 'Shipped One', phone: '01711111113', time: '25-12-2026 09:00:00', status: 'Shipped', tracking: 'T1', courierStatus: 'pending' },
  { ...base, orderId: 'MA-4', name: 'Fake One', phone: '01711111114', time: '25-12-2026 08:00:00', status: 'Fake' },
];

async function stub(page, session = { token: 't', role: 'admin', name: 'Owner' }) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve(window.MaAdmin.getSession());}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    window.SHEET = ${JSON.stringify(ORDERS)}; window.updates = []; window.loads = 0;
    var copy = function (v) { return JSON.parse(JSON.stringify(v)); };
    window.MaAdmin = {
      getSession: function () { return ${JSON.stringify(session)}; },
      cached: function () { return null; }, logout: function () {},
      fetchOrders: function () { window.loads++; return Promise.resolve({ ok: true, orders: copy(SHEET) }); },
      getStockVariants: function () { return Promise.resolve({ ok: true, items: [] }); },
      inboxCall: function () { return Promise.resolve({ ok: true, stats: { unread: 0 }, contacts: [] }); },
      getAnalyticsV2: function (o) { return Promise.resolve({ ok: true, range: o && o.range, summary: {}, salesByMonth: [], topProducts: [], sourceBreakdown: [] }); },
      call: function (type, f) {
        var o = SHEET.filter(function (x) { return f && x.orderId === f.OrderId; })[0];
        if (type === 'AdminOrderGet') return Promise.resolve({ ok: true, order: copy(o) });
        if (type === 'AdminOrderUpdate') { updates.push(copy(f)); o.status = f.Status; o.adminNote = f.AdminNote || o.adminNote; return Promise.resolve({ ok: true, order: copy(o) }); }
        return Promise.resolve({ ok: true, orders: copy(SHEET), counts: { all: SHEET.length } });
      }
    };` }));
}
const row = (page, id) => page.locator(`.adm-recent-order-row[data-order-id="${id}"]`);

for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`${name}: cancel an order from the list and bring it back`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await stub(page);
    await page.goto('/admin-dashboard.html');
    const cancel = row(page, 'MA-1').getByRole('button', { name: 'বাতিল করুন' });
    await expect(cancel).toBeVisible();
    await expect(row(page, 'MA-3').locator('[data-order-action]')).toHaveCount(0);
    await expect(row(page, 'MA-4').locator('[data-order-action]')).toHaveCount(0);
    await expect(row(page, 'MA-3').locator('.dz-chip')).toHaveClass(/shipped/);
    if (process.env.SHOT) await page.locator('#secOrders').screenshot({ path: `${process.env.SHOT}/${name}-list.png` });

    // Every button is reachable without scrolling the table sideways.
    expect(await page.locator('.adm-recent-table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

    // Going back changes nothing.
    await cancel.click();
    const box = page.locator('.adm-cancel-dialog');
    await expect(box).toContainText('MA-1');
    await box.getByRole('button', { name: 'ফিরে যান' }).click();
    await expect(box).toBeHidden();
    expect(await page.evaluate(() => window.updates.length)).toBe(0);

    await cancel.click();
    await box.getByRole('button', { name: 'টেস্ট অর্ডার' }).click();
    const fit = await box.evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
    expect(fit).toBe(true);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}-dialog.png` });
    await box.getByRole('button', { name: 'হ্যাঁ, বাতিল করুন' }).click();
    await expect(box).toBeHidden();
    await expect(row(page, 'MA-1').locator('.dz-chip')).toHaveText('বাতিল');
    await expect(page.locator('#admOrderActionNote')).toContainText('#MA-1 বাতিল হয়েছে');
    expect(await page.evaluate(() => window.updates)).toEqual([{ OrderId: 'MA-1', Status: 'Cancelled', OnlyIfNotSent: '1', AdminNote: '[কারণ: টেস্ট অর্ডার]' }]);
    expect(await page.evaluate(() => window.loads)).toBeGreaterThan(1);

    await row(page, 'MA-1').getByRole('button', { name: 'ফিরিয়ে আনুন' }).click();
    await box.getByRole('button', { name: 'হ্যাঁ, চালু করুন' }).click();
    await expect(row(page, 'MA-1').locator('.dz-chip')).toHaveText('অপেক্ষমাণ');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('an order sent to the courier meanwhile is not cancelled', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-dashboard.html');
  await row(page, 'MA-1').getByRole('button', { name: 'বাতিল করুন' }).click();
  await page.evaluate(() => { SHEET[0].status = 'Shipped'; SHEET[0].tracking = 'T9'; });
  await page.locator('.adm-cancel-dialog [data-go]').click();
  await expect(page.locator('.adm-cancel-msg')).toContainText('কিছু বদলানো হয়নি');
  await expect(row(page, 'MA-1').locator('.dz-chip')).toHaveText('কুরিয়ারে পাঠানো');
  expect(await page.evaluate(() => window.updates.length)).toBe(0);
});

test('status tabs filter the loaded orders; staff without order rights get no button', async ({ page }) => {
  await stub(page, { token: 't', role: 'staff', staffRole: 'r1', name: 'S', permissions: ['orders.view'] });
  await page.goto('/admin-dashboard.html');
  await expect(row(page, 'MA-1')).toBeVisible();
  await expect(page.locator('[data-order-action]')).toHaveCount(0);
  await page.locator('#admRecentGroups [data-group="cancelled"]').click();
  await expect(page.locator('.adm-recent-order-row')).toHaveCount(2); // cancelled + fake
  await page.locator('#admRecentGroups [data-group="delivered"]').click();
  await expect(page.locator('#admOrdersBody')).toContainText('মিল পাওয়া যায়নি');
});

for (const width of [1100, 1272, 1366, 1920]) {
  test(`recent orders: nothing is cut off on the right at ${width}px with long real-world rows`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await stub(page);
    await page.goto('/admin-dashboard.html');
    await expect(row(page, 'MA-1')).toBeVisible();
    await page.evaluate(() => {
      const o = { ...SHEET[1], orderId: 'MA-20261226-9278', name: 'ছান মিয়া মেম্বার', time: '26-12-2026 14:07:07', design: "1. Premium Linen Floral Women's Two-Piece Set [Color: Multicolor]", district: 'ঢাকার বাইরে' };
      SHEET.splice(0, SHEET.length, o, { ...o, orderId: 'MA-LEGACY-8AD8D26D549F' }, { ...o, orderId: 'MA-20261226-9070', status: 'Pending' });
    });
    await page.locator('#admRefresh').click();
    await expect(row(page, 'MA-20261226-9278')).toBeVisible();
    if (process.env.SHOT) await page.locator('#secOrders').screenshot({ path: `${process.env.SHOT}/dash-${width}.png` });
    const cut = await page.locator('.adm-recent-table-wrap').evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return [el.scrollWidth - el.clientWidth, ...[...el.querySelectorAll('.dz-row-actions > *')].map((b) => Math.round(b.getBoundingClientRect().right - right))].filter((n) => n > 1);
    });
    expect(cut).toEqual([]);
  });
}
