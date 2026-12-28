// Inbox: order details already in the chat, earlier orders, and voice messages (recorded from Chrome's fake microphone).
const { test, expect } = require('@playwright/test');
const PAGE_ID = '381729145014885';
const IMG = 'data:,';
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) } });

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
        if (type === 'InboxVoice') return ok({});
        if (type === 'AdminCustomerLookup') return f.Phone === '01712345678' ? ok({ found:true, stats:{ total:3, delivered:2, cancelled:1 }, recent:[{ orderId:'MA-OLD-1', time:'01-11-2026 10:00', status:'Delivered', courierStatus:'', total:1250 }] }) : ok({ stats:{ total:0 }, recent:[] });
        if (type === 'InboxAds') return ok({ ads: ADS });
        if (type === 'InboxAdProduct') { var a = ADS.filter(function (x) { return x.id === f.AdId; })[0]; a.productIds = f.ProductIds.split(',').filter(Boolean); return ok({ ad: a }); }
        var c = f && C.filter(function (x) { return x.psid === f.PSID; })[0];
        if (type === 'InboxReply') { c.followUp = false; c.lastSeenMs = Date.now(); return ok({}); }
        if (type === 'InboxUpdate') { if (f.FollowUpDone) c.followUp = false; return ok({ contact: c }); }
        if (type === 'InboxThread' || type === 'InboxProfile') return ok({ contact:c, messages:(window.__said || []).concat([{ direction:'in', text:'price', timeMs:now-4*H, mid:'m_1', time:'x' }, { direction:'out', by:'Hasan', text:'৯৯০ টাকা', timeMs:now-3*H, mid:'m_2', time:'x' }]) });
        var list = f && f.FollowUp ? C.filter(function (x) { return x.followUp; }) : C;
        return ok({ pages:[{ id:P, name:'Muslimabaya.com', connected:true }], statuses:['নতুন'], team:[], contacts:list, stats:{ total:3, unread:0, fromAd:2, confirmed:0, ordered:1, followUp:C.filter(function (x) { return x.followUp; }).length, byPage:{} } });
      } };` }));
  await page.goto('/admin-inbox.html');
  await expect(page.locator('#ibxList .ibx-item')).toHaveCount(3);
}
const last = (page, type) => page.evaluate((t) => window.__calls.filter((c) => c[0] === t).pop()?.[1], type);
const say = (page, texts) => page.addInitScript((t) => { window.__said = t.map((text, i) => ({ direction: 'in', text, timeMs: Date.now() - 9e6 + i, mid: 'm_s' + i, time: 'x' })); }, texts);

test('details: found ones ticked, only the missing asked for, earlier orders listed', async ({ page }) => {
  await say(page, ['সুমি আক্তার\n০১৭১২৩৪৫৬৭৮']);
  await open(page);
  await page.locator('.ibx-item[data-psid="b"]').click();
  const strip = page.locator('#ibxOrderStrip');
  await expect(strip).toContainText('✓ সুমি আক্তার');
  await expect(strip).toContainText('✓ 01712345678');
  await expect(strip).toContainText('○ সাইজ');
  await expect(strip).toContainText('৩টি অর্ডার · ডেলিভারি ২ · বাতিল/ফেরত ১');
  await page.locator('[data-info="hist"]').click();
  await expect(page.locator('#ibxHist a')).toHaveAttribute('href', /admin-order\.html\?id=MA-OLD-1/);
  if (process.env.SHOT) { await page.setViewportSize({ width: 1280, height: 850 }); await page.screenshot({ path: process.env.SHOT }); }
  await page.locator('[data-info="ask"]').click();
  await expect(page.locator('#ibxText')).toHaveValue(/আপনার পূর্ণ ঠিকানা ও সাইজ লিখে দিন/);
});

test('nothing is shown when the customer has only asked the price', async ({ page }) => {
  await open(page);
  await page.locator('.ibx-item[data-psid="b"]').click();
  await expect(page.locator('.ibx-line')).toHaveCount(2);
  await expect(page.locator('#ibxOrderStrip')).toBeHidden();
});

test('"অর্ডার তৈরি" hands the address over without putting it in the link', async ({ page }) => {
  await say(page, ['Sumi, 01612345678, House 5 Road 3 Mirpur Dhaka, size 44']);
  await open(page);
  await page.locator('.ibx-item[data-psid="b"]').click();
  await page.route('**/admin-order-new.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<p>new</p>' }));
  await page.locator('[data-info="order"]').click();
  await page.waitForURL(/admin-order-new\.html\?inbox=/);
  expect(page.url()).not.toContain('Mirpur');
  const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ma_inbox_order')));
  expect(kept).toEqual({ page: PAGE_ID, psid: 'b', name: 'Sumi', address: 'House 5 Road 3 Mirpur Dhaka', size: '44' });
});

test('voice: record, listen, send as MP3; cancel sends nothing', async ({ page }) => {
  await open(page);
  let up = null;
  await page.route('**/api/inbox-photo', (r) => { up = JSON.parse(r.request().postData()); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: 'https://images.muslimabaya.com/inbox/202612/' + 'a'.repeat(24) + '.mp3' }) }); });
  await page.locator('.ibx-item[data-psid="b"]').click();
  await expect(page.locator('.ibx-line')).toHaveCount(2);
  await page.locator('#ibxVoiceBtn').click();
  await expect(page.locator('#ibxVoice')).toContainText('রেকর্ড হচ্ছে');
  await page.getByRole('button', { name: 'বাতিল' }).click();
  await expect(page.locator('#ibxVoice')).toHaveCount(0);
  await page.locator('#ibxVoiceBtn').click();
  await expect(page.locator('#ibxVoice')).toContainText('০:০২');
  await page.getByRole('button', { name: '■ থামান' }).click();
  await expect(page.locator('#ibxVoice audio')).toBeVisible();
  expect(up).toBeNull();
  await expect.poll(() => page.locator('#ibxVoice audio').evaluate((a) => a.duration)).toBeGreaterThan(1.5);
  await page.getByRole('button', { name: 'পাঠান', exact: true }).last().click();
  await expect(page.locator('#ibxNote')).toContainText('ভয়েস মেসেজ পাঠানো হয়েছে');
  const mp3 = Buffer.from(up.content, 'base64');
  expect(up.kind).toBe('audio');
  expect([mp3[0], mp3[1] & 0xe6]).toEqual([0xff, 0xe2]);
  expect((await last(page, 'InboxVoice')).Url).toContain('.mp3');
});
