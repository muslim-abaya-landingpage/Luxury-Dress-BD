// New-order alert: no button after every refresh, the customer's name is spoken, one tab speaks, nothing is lost.
const { test, expect } = require('@playwright/test');

async function stub(context, opts = {}) {
  await context.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,token:"t",role:"admin",name:"Owner"});}};' }));
  const order = JSON.stringify(opts.order === undefined ? { name: 'Ayesha Akter', total: 1250, orderId: 'MA-1' } : opts.order);
  await context.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body:
    'window.MaAdmin=new Proxy({},{get:function(t,k){if(k==="then")return undefined;if(k==="getSession")return function(){return {token:"t",role:"admin",name:"Owner"};};if(k==="isLoggedIn")return function(){return true;};if(k==="cached")return function(){return null;};' +
    'if(k==="getAnalyticsV2")return function(){return Promise.resolve({ok:true,summary:{totalOrders:Number(localStorage.getItem("test_count")||0)}});};' +
    'if(k==="call")return function(type){return type==="AdminOrderList"?Promise.resolve({ok:true,orders:[' + (order === 'null' ? '' : '{name:"Test",isTestOrder:true},' + order) + ']}):new Promise(function(){});};' +
    'return function(){return new Promise(function(){});};}});' }));
  await context.route(/googletagmanager|connect\.facebook|script\.google\.com|images\.muslimabaya|graph\.facebook|fonts\.g/, (r) => r.abort());
  // Records what is spoken and which recordings are fetched. window.__voices: voices this "device" has.
  await context.addInitScript((langs) => {
    window.__said = [];
    const voices = langs.map((lang) => ({ lang, name: lang }));
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, cancel() {}, addEventListener() {}, speak(u) { window.__said.push([u.lang, u.text]); setTimeout(() => { u.onstart && u.onstart(); u.onend && u.onend(); }, 20); } } });
  }, opts.voices || []);
  const clips = [];
  context.on('request', (q) => { const m = /order-voice\/([\w-]+)\.mp3/.exec(q.url()); if (m) clips.push(m[1]); });
  return clips;
}
const PAGE = '/admin-links.html';
// The page checks for orders 8 seconds after it opens.
async function orderArrives(page) {
  await page.evaluate(() => { const day = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); localStorage.setItem('ma_order_seen', day + '|4'); localStorage.setItem('ma_order_poll_at', '0'); localStorage.setItem('test_count', '5'); });
}

test('the sound button is shown once per device, not again after a refresh', async ({ page, context }) => {
  await stub(context);
  await page.goto(PAGE);
  await expect(page.locator('#maSoundPill')).toBeVisible();
  await page.mouse.click(5, 5); // any click turns sound on
  await expect(page.locator('#maSoundPill')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => MaAdminApp.soundReady())).toBe(true);
  await page.reload();
  await page.waitForTimeout(2000);
  await expect(page.locator('#maSoundPill')).toHaveCount(0);
});

test('device with a Bangla voice: the whole sentence with name and amount is spoken, once', async ({ page, context }) => {
  const clips = await stub(context, { voices: ['en-US', 'bn-IN', 'bn-BD'] });
  await page.goto(PAGE);
  await orderArrives(page);
  await page.mouse.click(5, 5);
  await expect(page.locator('#maOrderToast')).toContainText('Ayesha Akter', { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => window.__said.length)).toBe(1);
  const [lang, text] = await page.evaluate(() => window.__said[0]);
  expect(lang).toBe('bn-BD');
  expect(text).toContain('আক্তার। মোট মূল্য এক হাজার দুইশো পঞ্চাশ টাকা।');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__said.length)).toBe(1);
  expect(clips).toEqual([]);
});

test('no Bangla voice: the recordings are played in order', async ({ page, context }) => {
  const clips = await stub(context, { voices: ['en-US'] });
  await page.goto(PAGE);
  await orderArrives(page);
  await page.mouse.click(5, 5);
  await expect.poll(() => clips.length, { timeout: 15000 }).toBeGreaterThan(5);
  expect(clips).toEqual(['p-new', 'p-by', 'n-ayesha', 'n-akter', 'p-total', 't-1', 'a-250']);
  expect(await page.evaluate(() => window.__said)).toEqual([]);
});

test('a name without a recording is read by the Hindi voice between the recordings', async ({ page, context }) => {
  const clips = await stub(context, { voices: ['en-US', 'hi-IN'], order: { name: 'হৃদিতা', total: 900 } });
  await page.goto(PAGE);
  await orderArrives(page);
  await page.mouse.click(5, 5);
  await expect.poll(() => page.evaluate(() => window.__said), { timeout: 20000 }).toEqual([['hi-IN', 'हृदिता']]);
  expect(clips).toContain('p-new');
});

test('an order that arrives before any click after a refresh is spoken at the first click, even after another refresh', async ({ page, context }) => {
  await stub(context, { voices: ['bn-BD'] });
  await page.goto(PAGE);
  await orderArrives(page);
  await expect(page.locator('#maOrderToast')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => window.__said.length)).toBe(0);
  await page.reload();
  await page.waitForTimeout(500);
  await page.mouse.click(5, 5);
  await expect.poll(() => page.evaluate(() => window.__said.length)).toBe(1);
  await page.reload();
  await page.mouse.click(5, 5);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.__said.length)).toBe(0); // heard once, never repeated
});

test('two open admin tabs: only one speaks', async ({ page, context }) => {
  await stub(context, { voices: ['bn-BD'] });
  const second = await context.newPage();
  await page.goto(PAGE); await second.goto(PAGE);
  await second.mouse.click(5, 5); await page.mouse.click(5, 5);
  await orderArrives(page);
  const said = async () => (await page.evaluate(() => window.__said.length)) + (await second.evaluate(() => window.__said.length));
  await expect.poll(said, { timeout: 15000 }).toBe(1);
  await page.waitForTimeout(2500);
  expect(await said()).toBe(1);
});

test('two tabs checking in the same instant: one check, one voice; the next order is spoken too', async ({ page, context }) => {
  test.setTimeout(90_000);
  await stub(context, { voices: ['bn-BD'] });
  const second = await context.newPage();
  await page.goto(PAGE); await second.goto(PAGE);
  await second.mouse.click(5, 5); await page.mouse.click(5, 5);
  const said = async () => (await page.evaluate(() => window.__said.length)) + (await second.evaluate(() => window.__said.length));
  await orderArrives(page);
  await expect.poll(said, { timeout: 15000 }).toBe(1);
  await page.waitForTimeout(2500);
  expect(await said()).toBe(1);
  // One more order: both tabs notice it by themselves, whichever checks first.
  await page.evaluate(() => { localStorage.setItem('test_count', '6'); localStorage.setItem('ma_order_poll_at', '0'); });
  await expect.poll(said, { timeout: 40000 }).toBe(2);
  await page.waitForTimeout(1500);
  expect(await said()).toBe(2);
});

test('voice off: no speech; order list not available: a general sentence', async ({ page, context }) => {
  await stub(context, { voices: ['bn-BD'], order: null });
  await page.goto(PAGE);
  await page.mouse.click(5, 5);
  await page.evaluate(() => { MaAdminApp.setVoice(false); MaAdminApp.test(); });
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.__said.length)).toBe(0);
  await page.evaluate(() => MaAdminApp.setVoice(true));
  await orderArrives(page);
  await expect.poll(() => page.evaluate(() => window.__said.map((x) => x[1])), { timeout: 15000 }).toEqual(['আপনার একটি নতুন অর্ডার এসেছে।']);
});
