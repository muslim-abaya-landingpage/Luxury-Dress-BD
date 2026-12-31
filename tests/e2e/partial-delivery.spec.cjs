const { test, expect } = require('@playwright/test');

test('Returned parcels: a partial delivery is settled with what was kept and paid (phone size)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/admin-api\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.__calls = [];
    var settled = false;
    window.MaAdmin = new Proxy({
      getSession: () => ({ token: 't', name: 'Owner' }), getToken: () => 't', isLoggedIn: () => true,
      call: (type, p) => { window.__calls.push([type, p]);
        if (type === 'AdminPartialDeliverySave') { settled = true; return Promise.resolve({ ok: true, stock: 'OK' }); }
        if (type === 'AdminReturnList') return Promise.resolve({ ok: true, summary: { pending: settled ? 0 : 1, received: 0 }, received: [], pending: settled ? [] : [{ orderId: 'MA-1', date: '30-12-2026', customer: 'Test', phone: '01700000000', courier: 'Steadfast', kind: 'partial', courierStatus: 'partial_delivered', status: 'Shipped', total: 2400, qty: 3, advance: 100, needsAmount: true, lines: [{ name: 'Abaya', size: '52', qty: 2, price: 1000 }, { name: 'Hijab', size: '', qty: 1, price: 300 }] }] });
        return Promise.resolve({ ok: true, orders: [], recent: [], summary: {}, zones: [], couriers: [] }); }
    }, { get: (t, k) => k in t ? t[k] : () => Promise.resolve({ ok: true, orders: [], zones: [], items: [] }) });` }));
  await page.route(/admin-guard\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.MaAdminGuard = { require: () => Promise.resolve({ token: "t", name: "Owner" }) };' }));
  await page.goto('/courier-management.html#returns');
  await page.locator('[data-partial="MA-1"]').click();
  const dialog = page.locator('#cmPartialDialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-kept]')).toHaveCount(2);
  const box = await dialog.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await page.locator('#cmPartialSave').click();
  expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminPartialDeliverySave').length), 'empty boxes are not taken as zero').toBe(0);
  await dialog.locator('[data-kept="0"]').fill('1');
  await dialog.locator('[data-kept="1"]').fill('0');
  await page.locator('#cmPartialAmount').fill('1100');
  await page.screenshot({ path: '/tmp/partial.png' });
  await page.locator('#cmPartialSave').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-partial]')).toHaveCount(0);
  const sent = await page.evaluate(() => window.__calls.find((c) => c[0] === 'AdminPartialDeliverySave')[1]);
  expect(sent).toEqual({ OrderId: 'MA-1', Kept: '[1,0]', Collected: '1100' });
  expect(errors).toEqual([]);
});

test('Dashboard: a parcel on its way back has its own tab and label, not "sent"', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const o = (id, x) => ({ orderId: id, time: '30-12-2026 17:50', name: 'Customer ' + id, phone: '01700000000', design: '1. Dubai Silk Shirt × 1', total: 980, payment: 'Cash On Delivery', district: 'ঢাকা', ...x });
  const orders = [o('P', { status: 'Shipped', tracking: 'T1', courierStatus: 'partial_delivered' }), o('C', { status: 'Cancelled', tracking: 'T2', courierStatus: 'cancelled' }),
    o('R', { status: 'Cancelled', tracking: 'T3', courierStatus: 'cancelled', adminNote: 'ফেরত বুঝে পাওয়া গেছে (পুরো ফেরত)' }), o('S', { status: 'Shipped', tracking: 'T4', courierStatus: 'in_review' }), o('X', { status: 'Cancelled' })];
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `var O=${JSON.stringify(orders)};window.MaAdmin=new Proxy({getSession:()=>({token:'t',role:'admin',name:'Owner'}),cached:()=>null,fetchOrders:()=>Promise.resolve({ok:true,orders:O,count:O.length})},{get:(t,k)=>k in t?t[k]:()=>Promise.resolve({ok:true,orders:O,items:[],contacts:[],stats:{},summary:{},counts:{all:O.length}})});` }));
  await page.goto('/admin-dashboard.html');
  const row = (id) => page.locator('tr[data-order-id="' + id + '"]');
  await expect(row('P').locator('.dz-chip')).toHaveText('ফেরত আসছে');
  await expect(row('P')).toContainText('কত টাকা আদায় হয়েছে লেখা বাকি');
  await expect(row('C').locator('.dz-chip')).toHaveText('ফেরত আসছে');
  await expect(row('R').locator('.dz-chip')).toHaveText('ফেরত');
  await expect(row('S').locator('.dz-chip')).toHaveText('কুরিয়ারে পাঠানো');
  await expect(row('X').locator('.dz-chip')).toHaveText('বাতিল');
  await page.locator('.adm-recent-table').screenshot({ path: '/tmp/dash.png' });
  const tab = page.locator('[data-group="returning"]');
  await expect(tab).toContainText('2');
  await tab.click();
  await expect(page.locator('#admOrdersBody tr')).toHaveCount(2);
  await expect(row('P').getByRole('link', { name: 'হিসাব মেলান' })).toHaveAttribute('href', 'courier-management.html#returns');
  expect(errors).toEqual([]);
});
