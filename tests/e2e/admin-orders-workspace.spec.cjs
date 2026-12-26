const { test, expect } = require('@playwright/test');

const sampleOrders = [
  { orderId: 'MA-1001', row: 1, time: '27-11-2026 10:30', name: 'রহিমা আক্তার', phone: '01711111111', total: 1450, items: ['কালো আবায়া × 1'], status: 'Pending', courier: '', source: 'Website', assignedTo: '', customerProfile: { type: 'returning', previous: 1, delivered: 1, failed: 0 } },
  { orderId: 'MA-1002', row: 2, time: '27-11-2026 09:10', name: 'করিমা বেগম', phone: '01822222222', total: 2250, items: ['নেভি আবায়া × 1'], status: 'Delivered', courier: 'Steadfast', courierStatus: 'delivered', tracking: 'SF123', source: 'Website', assignedTo: 'Rafi', customerProfile: { type: 'new' } },
  { orderId: 'MA-LEGACY-AAAA00000001', row: 3, time: '21-05-2026 09:10', name: 'পুরনো ক্রেতা', phone: '01833333333', total: 700, items: ['আবায়া × 1'], status: 'Pending', courier: '', source: '', assignedTo: '', oldRecord: true }
];

async function stubOrderPage(page) {
  await page.route('**/admin-guard.js*', route => route.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', route => route.fulfill({ contentType: 'application/javascript', body: `
    window.MaAdmin={cached:function(){return null;},call:async function(type){if(type==="AdminOrderList")return {orders:${JSON.stringify(sampleOrders)},counts:{all:3,Pending:2,Delivered:1},oldCounts:{all:1,Pending:1},statuses:["Pending","Delivered"],nextCursor:0};return {ok:true};}};
  ` }));
  await page.route('**/admin-panel.js*', route => route.fulfill({ contentType: 'application/javascript', body: `
    window.MaPanel={esc:function(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});},money:function(v){return "৳"+Number(v||0).toLocaleString("en-US");},statusClass:function(v){return String(v||"pending").toLowerCase().replace(/[^a-z]/g,"")||"pending";},init:function(){return Promise.resolve(true);},toast:function(){}};
  ` }));
  await page.route('**/admin-order-insights.js*', route => route.fulfill({ contentType: 'application/javascript', body: `
    window.MaOrderInsights={labels:{missing_phone:"ফোন নেই"},dateKey:function(v){var m=/^(\\d{1,2})-(\\d{1,2})-(\\d{4})/.exec(String(v||""));return m?m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"):"";},dhakaToday:function(){return "2026-11-27";},amount:function(v){return v==null||String(v).trim()===""?null:Number(v);},analyze:function(list){return {totalValue:list.reduce(function(s,o){return s+(Number(o.total)||0);},0),flagged:0,invalidAmounts:0,rows:[],groups:{delivered:{count:1,value:2250},active:{count:1,value:1450},cancelled:{count:0,value:0},fake:{count:0,value:0},returned:{count:0,value:0},unknown:{count:0,value:0}}};}};
  ` }));
  await page.route('**/admin-order-tools.js*', route => route.fulfill({ contentType: 'application/javascript', body: '/* order actions covered by existing workflow tests */' }));
  await page.route('**/admin-manual-order.js*', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/admin-invoice.js*', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
}

test('admin orders: Bengali status filters, customer name and phone search', async ({ page }) => {
  await stubOrderPage(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin-orders.html');
  // The page opens on the orders still to be worked on; delivered ones have their own tab.
  await expect(page.locator('#ordTabs .active')).toHaveText(/চলমান \(1\)/);
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(1);
  await expect(page.locator('#ordTabs')).toContainText('অপেক্ষমাণ');
  await expect(page.locator('#ordBody')).toContainText('রহিমা আক্তার');
  await expect(page.locator('#ordBody .ma-cust-badge')).toHaveText('পুরনো কাস্টমার · 1টি সফল ডেলিভারি');
  await page.locator('#ordTabs [data-f="all"]').click();
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(3);
  await page.locator('#ordTabs [data-f="old"]').click();
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(1);
  await expect(page.locator('#ordBody')).toContainText('পুরনো ক্রেতা');
  await page.locator('#ordTabs [data-f="Delivered"]').click();
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(1);
  await expect(page.locator('#ordBody')).toContainText('ডেলিভারি সম্পন্ন');
  await expect(page.locator('#ordBody .ma-cust-badge')).toHaveCount(0);
  await page.locator('#ordTabs [data-f="active"]').click();
  await page.locator('#ordSearch').fill('01822222222');
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(1);
  await expect(page.locator('#ordBody')).toContainText('করিমা বেগম');
});

test('admin orders: mobile uses full-width order cards without page overflow', async ({ page }) => {
  await stubOrderPage(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin-orders.html');
  await page.locator('#ordTabs [data-f="all"]').click();
  await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(3);
  const layout = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    pageWidth: document.documentElement.scrollWidth,
    rows: [...document.querySelectorAll('#ordBody tr[data-id]')].map(el => Math.round(el.getBoundingClientRect().width)),
    cardDisplay: getComputedStyle(document.querySelector('#ordBody tr[data-id]')).display
  }));
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewport);
  expect(layout.cardDisplay).toBe('grid');
  expect(layout.rows.every(w => w > 300 && w <= layout.viewport)).toBe(true);
  await expect(page.locator('#ordBody tr[data-id]').first()).toContainText('01711111111');
});

test('admin orders: the preview downloads the PDF invoice under the customer name', async ({ page }) => {
  await stubOrderPage(page);
  await page.unroute('**/admin-invoice.js*');
  await page.goto('/admin-orders.html');
  await page.locator('[data-preview-id]').first().click();
  const name = await page.locator('#ordPreviewContent .qp-cust strong').innerText();
  const id = await page.locator('#ordPreviewContent .qp-subid span').first().innerText();
  const wait = page.waitForEvent('download');
  await page.click('#ordPreviewPdf');
  expect((await wait).suggestedFilename()).toBe(name + ' - ' + id + '.pdf');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.locator('.qp-foot').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('preview.png') });
});

test('admin login: the eye button shows and hides the password', async ({ page }) => {
  await page.route('**/admin-api.js*', route => route.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={verifySession:function(){return Promise.resolve(null);},login:function(){return Promise.reject(new Error("NOT_FOUND"));}};' }));
  await page.goto('/admin-login.html');
  const pass = page.locator('#adm-pass'), eye = page.locator('#admPassEye');
  await page.fill('#adm-login', 'a@example.com');
  await pass.fill('example-only');
  await expect(pass).toHaveAttribute('type', 'password');
  await eye.click();
  await expect(pass).toHaveAttribute('type', 'text');
  await expect(pass).toHaveValue('example-only');
  await page.screenshot({ path: test.info().outputPath('login.png') });
  await eye.click();
  await expect(pass).toHaveAttribute('type', 'password');
  await eye.click();
  await page.click('#admSubmit');
  await expect(page.locator('#admMsg')).toContainText('Invalid email or password');
  await expect(pass).toHaveAttribute('type', 'password');
});

for (const width of [1272, 1366, 1920]) {
  test(`admin orders: every column fits at ${width}px`, async ({ page }) => {
    await stubOrderPage(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin-orders.html');
    await page.locator('#ordTabs [data-f="all"]').click();
    await expect(page.locator('#ordBody tr[data-id]')).toHaveCount(3);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/orders-${width}.png` });
    const wrap = page.locator('.wc-table-wrap');
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const spill = await wrap.evaluate((el) => [...el.querySelectorAll('tbody td, thead th')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.className));
    expect(spill).toEqual([]);
  });
}
