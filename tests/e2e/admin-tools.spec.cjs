const { test, expect } = require('@playwright/test');

const GUARD = 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner"});}};';
async function stub(page, api) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: GUARD }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `window.__calls=[];window.MaAdmin=Object.assign({
    getSession:function(){return{token:'t',role:'admin',name:'Owner'};},verifySession:function(){return Promise.resolve(this.getSession());},
    cached:function(){return null;},logout:function(){},fetchOrders:function(){return Promise.resolve({ok:true,orders:[]});},
    call:function(){return Promise.resolve({ok:true,orders:[],items:[]});},inboxCall:function(){return Promise.resolve({ok:true,contacts:[]});},
    getStockVariants:function(){return Promise.resolve({ok:true,items:[]});}},${api});` }));
}
const summary = (n) => `{ok:true,range:o.range,from:'2026-11-01',to:'2026-11-06',undatedOrderCount:0,salesByMonth:[],topProducts:[],sourceBreakdown:[],
  summary:{totalOrders:${n},totalOrderValue:${n * 1000},deliveredCount:2,cancelledCount:1,returnedCount:1,pendingCount:3,customerCount:${n - 1},repeatCustomerCount:1}}`;

test('dashboard range picker fills the top cards from the server report for that range', async ({ page }) => {
  await stub(page, `{getAnalyticsV2:function(o){window.__calls.push(o.range);return Promise.resolve(o.range==='today'?${summary(4)}:${summary(40)});}}`);
  await page.goto('/admin-dashboard.html');
  await expect(page.locator('#admOverviewOrders')).toHaveText('40');
  await page.locator('#dzRange').selectOption('today');
  await expect(page.locator('#admOverviewOrders')).toHaveText('4');
  await expect(page.locator('#admOverviewCustomers')).toHaveText('3');
  await expect(page.locator('#dvStatus .dv-legend li', { hasText: 'Pending' }).locator('b')).toHaveText('3');
  await expect(page.locator('#dvStatus .dv-legend li', { hasText: 'Cancelled' }).locator('b')).toHaveText('2');
  await expect(page.locator('#dzRange')).toHaveValue('today');
  await expect(page.locator('#admReportRange')).toHaveValue('today');
});

test('dashboard: totals compare with the period before, 30-day chart, best sellers fall back to all time, courier balance', async ({ page }) => {
  await stub(page, `{getAnalyticsV2:function(o){
      var all=o.range==='all';var act=[];for(var i=0;i<30;i++)act.push({day:new Date(Date.UTC(2026,10,1+i)).toISOString().slice(0,10),orders:i===27?4:i%3,sales:i*100});
      return Promise.resolve({ok:true,range:o.range,from:'2026-11-30',to:'2026-11-30',undatedOrderCount:0,salesByMonth:[],sourceBreakdown:[],topProducts:all?[{productId:'zz',name:'Old Winner · Body 42 (Free size) × 1 pcs = ৳550',qty:9}]:[],
        activity:act,statusCounts:{pending:1,'no response':2,shipped:1,fake:1},previous:all?null:{totalOrders:8,netOrderValue:2000,itemCount:0,customerCount:4},
        summary:{totalOrders:4,totalOrderValue:3000,netOrderValue:3000,itemCount:5,pendingCount:3,customerCount:4,deliveredCount:0,cancelledCount:0,returnedCount:0}});},
    call:function(t){window.__calls.push(t);return Promise.resolve(t==='AdminCourierBalance'?{ok:true,courier:'Steadfast',balance:1250}:{ok:true,orders:[],items:[]});}}`);
  await page.goto('/admin-dashboard.html');
  await page.locator('#dzRange').selectOption('today');
  await expect(page.locator('#dvCmpOrders')).toHaveText('▼ −50% vs yesterday');
  await expect(page.locator('#dvCmpSales')).toHaveText('▲ +50% vs yesterday');
  await expect(page.locator('#dvItems')).toHaveText('5');
  await expect(page.locator('#dvCmpItems')).toHaveText('▲ Was 0 · vs yesterday');
  await expect(page.locator('#dvCmpCustomers')).toHaveText('Same vs yesterday');
  await expect(page.locator('#dvActivity .dv-bar')).toHaveCount(30);
  await expect(page.locator('#dvActivityFacts')).toContainText('Best 4');
  await page.locator('#dvActivity .dv-bar').nth(27).hover();
  await expect(page.locator('.dv-tip')).toContainText('4 orders');
  await expect(page.locator('#dvStatus .dv-legend li')).toHaveCount(4);
  await expect(page.locator('#dvStatus .dv-legend li').nth(1)).toContainText('No Response');
  await expect(page.locator('#dvTopScope')).toHaveText('All time');
  await expect(page.locator('#admOverviewTopProducts .dv-name')).toHaveText('Old Winner');
  expect(await page.evaluate(() => window.__calls.includes('AdminCourierBalance'))).toBe(false);
  await page.locator('#dvBalance').click();
  await expect(page.locator('#dvBalance')).toHaveText('Steadfast ৳1,250');
});

test('setup page lists jobs and turns one on with a click', async ({ page }) => {
  await stub(page, `{getSetupStatus:function(){var on=!!window.__on;return Promise.resolve({ok:true,checkedAt:'2026-11-06 10:00',connections:[{label:'Telegram নোটিফিকেশন',ok:false,help:'set token'}],
    jobs:[{label:'প্রতিদিন সকাল ৮টায় বিক্রির সারাংশ',on:on,duplicates:0,action:'installDailySummary'}]});},
    runSetupAction:function(a){window.__calls.push(a);window.__on=true;return Promise.resolve({ok:true,message:'চালু হয়েছে।'});}}`);
  await page.goto('/admin-setup.html');
  await expect(page.locator('#stScore')).toHaveText('0/2');
  await page.locator('[data-action="installDailySummary"]').click();
  await expect(page.locator('#stJobResult')).toContainText('চালু হয়েছে');
  await expect(page.locator('#stScore')).toHaveText('1/2');
  expect(await page.evaluate(() => window.__calls)).toEqual(['installDailySummary']);
});

test('profit page saves only the changed buying price', async ({ page }) => {
  await stub(page, `{getProductProfit:function(o){return Promise.resolve({ok:true,orders:2,from:'2026-10-08',to:'2026-11-06',totals:{qty:3,sales:4500,costedSales:3000,profit:1000,missingCost:1},
    products:[{productId:'A',name:'Abaya',qty:2,sales:3000,cost:1000,totalCost:2000,profit:1000,margin:33.3,unpricedQty:0},{productId:'B',name:'Hijab',qty:1,sales:1500,cost:null,totalCost:null,profit:null,margin:null,unpricedQty:0}]});},
    saveProductCosts:function(c){window.__calls.push(c);return Promise.resolve({ok:true,saved:1,removed:0});}}`);
  await page.goto('/admin-profit.html');
  await expect(page.locator('#pfProfit')).toHaveText('৳1,000');
  await page.locator('.pf-cost[data-id="B"]').fill('900');
  await page.locator('#pfSave').click();
  await expect(page.locator('#pfResult')).toContainText('সেভ হয়েছে');
  expect(await page.evaluate(() => window.__calls)).toEqual([{ B: { cost: 900, name: 'Hijab' } }]);
});

test('quick search: Ctrl+K, a phone number opens the customer profile', async ({ page }) => {
  await stub(page, `{lookupCustomer:function(p){return Promise.resolve({ok:true,found:true,phone:p,name:'Fatema',stats:{total:2,delivered:1},risk:'low',successRate:100,recent:[],blocked:false});}}`);
  await page.goto('/admin-setup.html');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('+880 1711-223344');
  await expect(page.locator('.maqs-list li').first()).toContainText('কাস্টমার প্রোফাইল: 01711223344');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/admin-customers\.html\?phone=01711223344/);
  await expect(page.locator('#cuName')).toHaveText('Fatema');
  await expect(page.locator('#cuNewOrder')).toHaveAttribute('href', 'admin-order-new.html?phone=01711223344');
});

test('dashboard to-do strip mirrors the action counts and links to the right place', async ({ page }) => {
  await stub(page, `{getAnalyticsV2:function(o){return Promise.resolve(${summary(10)});}}`);
  await page.goto('/admin-dashboard.html');
  await page.evaluate(() => {
    document.getElementById('admTaskPendingCount').textContent = '3';
    document.getElementById('admInboxAlertCount').textContent = '0';
  });
  const pending = page.locator('#dzTodo [data-src="admTaskPendingCount"]');
  await expect(pending.locator('b')).toHaveText('3');
  await expect(pending).toHaveClass(/is-hot/);
  await expect(pending).toHaveAttribute('href', 'admin-orders.html?status=Pending');
  await expect(page.locator('#dzTodo [data-src="admInboxAlertCount"]')).toHaveClass(/is-clear/);
  await expect(page.locator('a[href="admin-order-new.html"]', { hasText: 'Create Order' })).toBeVisible();
});
