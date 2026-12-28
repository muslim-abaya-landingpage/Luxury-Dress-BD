// Inbox: the ad's product in the chat, the follow-up strip and filter, orders counted.
const { test, expect } = require('@playwright/test');
const PAGE_ID = '381729145014885';
const IMG = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="60" height="80"%3E%3Crect width="60" height="80" fill="%232b4fb3"/%3E%3C/svg%3E';

async function open(page, undo = 0) {
  const now = Date.now();
  await page.addInitScript((n) => { window.MA_INBOX_UNDO_SECONDS = n; }, undo);
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner"});}};' }));
  await page.route('https://graph.facebook.com/**', (r) => r.abort());
  await page.route('**/meta-product-feed.csv', (r) => r.fulfill({ contentType: 'text/csv', body: 'id,title,availability,price,link,image_link\nTP-9,Royal Blue Striped Kurti,in stock,990 BDT,https://muslimabaya.com/product/TP-9,"' + IMG.replace(/"/g, '""') + '"\nABY-1,Maroon Abaya,in stock,1250 BDT,https://muslimabaya.com/product/ABY-1,\n' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    window.__calls = [];
    var P='${PAGE_ID}', now=${now}, H=3600000;
    var mk = function (id, name, o) { return Object.assign({ pageId:P, pageName:'Muslimabaya.com', psid:id, name:name, lastSeenMs:now-3*H, lastInMs:now-4*H, lastMessage:'৯৯০ টাকা', lastDirection:'out', unread:0, status:'নতুন', fromAd:true, adId:'111111', followUp:true }, o); };
    var C = [mk('a','Sumi',{}), mk('b','Aysha',{ adId:'222222', followUp:false, lastDirection:'in', lastSeenMs:now-60000, lastInMs:now-60000, lastMessage:'price' }), mk('c','Jannat',{ adId:'', orderId:'MA-20261229-1', orderAuto:true, followUp:false })];
    var ADS = [{ id:'111111', title:'মার্জিত টু-পিস', photo:'', productIds:['TP-9'] }, { id:'222222', title:'নতুন কালেকশন', photo:'', productIds:[] }];
    window.MaAdmin = { cached:function(){return null;}, logout:function(){}, getSession:function(){return {token:'t'};},
      inboxCall:function (type, f) {
        window.__calls.push([type, f]);
        var ok = function (o) { return Promise.resolve(JSON.parse(JSON.stringify(Object.assign({ ok:true }, o)))); };
        if (type === 'InboxQuickGet') return ok({ replies:[] });
        if (type === 'InboxAds') return ok({ ads: ADS });
        if (type === 'InboxAdProduct') { var a = ADS.filter(function (x) { return x.id === f.AdId; })[0]; a.productIds = f.ProductIds.split(',').filter(Boolean); return ok({ ad: a }); }
        var c = f && C.filter(function (x) { return x.psid === f.PSID; })[0];
        if (type === 'InboxReply') { c.followUp = false; c.lastSeenMs = Date.now(); return ok({}); }
        if (type === 'InboxUpdate') { if (f.FollowUpDone) c.followUp = false; return ok({ contact: c }); }
        if (type === 'InboxThread' || type === 'InboxProfile') return ok({ contact:c, messages:[{ direction:'in', text:'price', timeMs:now-4*H, mid:'m_1', time:'x' }, { direction:'out', by:'Hasan', text:'৯৯০ টাকা', timeMs:now-3*H, mid:'m_2', time:'x' }] });
        var list = f && f.FollowUp ? C.filter(function (x) { return x.followUp; }) : C;
        return ok({ pages:[{ id:P, name:'Muslimabaya.com', connected:true }], statuses:['নতুন'], team:[], contacts:list, stats:{ total:3, unread:0, fromAd:2, confirmed:0, ordered:1, followUp:C.filter(function (x) { return x.followUp; }).length, byPage:{} } });
      } };` }));
  await page.goto('/admin-inbox.html');
  await expect(page.locator('#ibxList .ibx-item')).toHaveCount(3);
}
const last = (page, type) => page.evaluate((t) => window.__calls.filter((c) => c[0] === t).pop()?.[1], type);

test('the ad\'s product is shown in the chat; its price can be written or changed', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('#ibxAdStrip')).toContainText('Royal Blue Striped Kurti');
  await expect(page.locator('#ibxAdStrip')).toContainText('৳990');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator('[data-ad="price"]').click();
  await expect(page.locator('#ibxText')).toHaveValue(/Royal Blue Striped Kurti — দাম ৳990\nhttps:\/\/muslimabaya\.com\/product\/TP-9/);
});

test('an ad without a product: chosen once, shown at once', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="b"]').click();
  await expect(page.locator('#ibxAdStrip')).toContainText('ঠিক করা নেই');
  await page.locator('[data-ad="pick"]').click();
  await page.locator('#ibxAdPick input').fill('maroon');
  await expect(page.locator('#ibxAdPick [data-pick]')).toHaveCount(1);
  await page.locator('[data-pick="ABY-1"]').click();
  await page.locator('#ibxAdPick [data-save]').click();
  await expect(page.locator('#ibxAdStrip')).toContainText('Maroon Abaya');
  expect(await last(page, 'InboxAdProduct')).toEqual({ AdId: '222222', ProductIds: 'ABY-1' });
  await expect(page.locator('#ibxFollowStrip')).toBeHidden(); // the customer wrote last
});

test('follow-up: filter, one press to send, typed text stays, and it leaves the list', async ({ page }) => {
  await open(page);
  await expect(page.locator('#fFollow')).toContainText('(১)');
  await page.locator('#fFollow').click();
  await expect(page.locator('#ibxList .ibx-item')).toHaveCount(1);
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('#ibxFollowStrip')).toContainText('৩ ঘণ্টা ধরে কাস্টমার চুপ');
  await page.locator('#ibxText').fill('খসড়া');
  await page.locator('[data-follow="send"]').click();
  await expect.poll(() => last(page, 'InboxReply')).toBeTruthy();
  expect((await last(page, 'InboxReply')).Text).toContain('Royal Blue Striped Kurti (৳990) অর্ডারটি কি কনফার্ম করব?');
  await expect(page.locator('#ibxText')).toHaveValue('খসড়া');
  await expect(page.locator('#ibxFollowStrip')).toBeHidden();
  await expect(page.locator('#ibxList')).toContainText('ফলো-আপ করার দরকার নেই');
});

test('"দরকার নেই" sets it aside without sending; orders are counted and marked', async ({ page }) => {
  await open(page);
  await expect(page.locator('#stWon')).toHaveText('1');
  await expect(page.locator('.ibx-item[data-psid="c"]')).toContainText('অর্ডার আছে');
  await page.locator('.ibx-item[data-psid="a"]').click();
  await page.locator('[data-follow="skip"]').click();
  await expect(page.locator('#ibxFollowStrip')).toBeHidden();
  expect(await last(page, 'InboxReply')).toBeUndefined();
  await page.locator('.ibx-item[data-psid="c"]').click();
  await expect(page.locator('#ibxNote')).toContainText('MA-20261229-1');
});

test('phone: strips fit, the reply box stays reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('.ibx-item[data-psid="a"]').click();
  await expect(page.locator('#ibxAdStrip')).toBeVisible();
  await expect(page.locator('#ibxFollowStrip')).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-phone.png') });
  const box = await page.locator('#ibxCompose').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(845);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
