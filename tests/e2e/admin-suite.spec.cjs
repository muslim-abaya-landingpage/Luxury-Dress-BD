const { test, expect } = require('@playwright/test');
const orders = [
  { row: 9, orderId: 'MA-1', status: 'Shipped', name: 'A', phone: '01700000001', time: '29-12-2026 10:00:00', total: 1000, tracking: 'T1', courierStatus: 'in_review', items: ['X × 1 pcs = ৳900'] },
  { row: 8, orderId: 'MA-2', status: 'Delivered', name: 'B', phone: '01700000002', time: '28-12-2026 10:00:00', total: 1000, tracking: 'T2', courierStatus: 'partial_delivered', items: ['X × 1 pcs = ৳900'] },
  { row: 7, orderId: 'MA-3', status: 'Confirmed', name: 'C', phone: '01700000003', time: '27-12-2026 10:00:00', total: 1000, advance: 200, items: ['X × 1 pcs = ৳900'] }
];
async function stub(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:()=>Promise.resolve({token:"t",role:"admin",name:"Owner"})};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `window.__calls=[];window.MaAdmin={getSession:()=>({token:'t',role:'admin'}),cached:()=>null,logout(){},inboxCall:async()=>({ok:true}),getAnalyticsV2:async()=>({ok:true,summary:{}}),call:async(t,f)=>{window.__calls.push([t,f]);
    if(t==='AdminOrderList')return{ok:true,orders:f&&f.OrderView==='archive'?[]:${JSON.stringify(orders)},counts:{real:3,all:3}};
    if(t==='AdminFraudCheck')return{ok:true,phone:f.Phone,risk:'low',successRate:86,stats:{total:7,delivered:6,cancelled:1,fake:0,returned:0},recent:[{orderId:'MA-0',time:'01-12-2026',status:'Delivered',total:900}]};
    if(t==='AdminSmartPosPhoneCheck')return{ok:true,totalParcel:9,successParcel:8,cancelParcel:1,couriers:[{courier:'Pathao',total:9,success:8,cancelled:1}]};
    if(t==='AdminCouponList')return{ok:true,coupons:[{code:'EID10',type:'percent',value:10,minOrder:0,expiry:'',limit:0,used:2,active:true,state:'active'}]};
    return{ok:true,orders:[],items:[]};}};` }));
}

test('courier page shows one part at a time and the menu follows it', async ({ page }) => {
  await stub(page);
  await page.goto('/courier-management.html');
  await expect(page.locator('#cmRows')).toBeVisible();
  await expect(page.locator('#cmZonesList')).toBeHidden();
  await page.locator('#cmViews a', { hasText: 'Courier fee' }).click();
  await expect(page.locator('#cmZonesList')).toBeVisible();
  await expect(page.locator('#cmRows')).toBeHidden();
  await expect(page.locator('.adm-nav-child.is-current')).toHaveText('Courier fee');
});

test('orders: courier and advance tabs only filter the list', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-orders.html');
  for (const [tab, id] of [['c:transit', 'MA-1'], ['c:partial', 'MA-2'], ['advance', 'MA-3']]) {
    await page.locator(`#ordTabs [data-f="${tab}"]`).click();
    await expect(page.locator('#ordBody tr')).toHaveCount(1);
    await expect(page.locator('#ordBody')).toContainText(id);
  }
  await page.locator('#ordTabs [data-f="c:lost"]').click();
  await expect(page.locator('#ordBody')).toContainText('No orders found');
});

test('fraud window: own history first, other couriers only when asked', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-order-new.html');
  await expect(page.locator('#noFraud')).toBeDisabled();
  await page.fill('#noPhone', '01711111111');
  await page.click('#noFraud');
  const box = page.locator('.ms-dialog');
  await expect(box).toContainText('86%');
  await expect(box).toContainText('MA-0');
  expect(await page.evaluate(() => window.__calls.some((c) => c[0] === 'AdminSmartPosPhoneCheck'))).toBe(false);
  await box.locator('[data-couriers]').click();
  await expect(box.locator('table').first()).toContainText('Pathao');
  await box.locator('.ms-close').click();
  await expect(box).toBeHidden();
});

test('coupons page adds a coupon and turns one off', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-coupons.html');
  await expect(page.locator('#cpRows')).toContainText('EID10');
  await page.click('#cpNew');
  await page.fill('#cpCode', 'flat50'); await page.selectOption('#cpType', 'fixed'); await page.fill('#cpValue', '50');
  await page.click('#cpSave');
  await expect(page.locator('#cpPanel')).toBeHidden();
  await page.locator('#cpRows [data-toggle]').click();
  await expect.poll(() => page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminCouponSave').map((c) => [c[1].Code, c[1].Active, c[1].New]))).toEqual([['FLAT50', '1', '1'], ['EID10', '0', '']]);
});

test('an ordinary order does not carry the TEST ORDER mark', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-order.html?id=MA-1');
  await expect(page.locator('#oTestOrderBadge')).toBeHidden();
});
