// The admin panel on a phone: every page can reach the menu, fits the screen, and shows wide tables as cards.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const PAGES = fs.readdirSync(root).filter((f) => /^(admin-.*|product-manager|product-links|product-attributes|stock-analytics|courier-management)\.html$/.test(f) &&
  !/^admin-(login|forgot-password|support-reset|support-inbox|home-benefits)/.test(f));

async function stub(page) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,token:"t",role:"admin",name:"Owner"});}};' }));
  // Data never arrives: only the page itself is checked here.
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin=new Proxy({},{get:function(t,k){if(k==="then")return undefined;if(k==="getSession")return function(){return {token:"t",role:"admin",name:"Owner"};};if(k==="isLoggedIn")return function(){return true;};if(k==="cached")return function(){return null;};return function(){return new Promise(function(){});};}});' }));
  await page.route(/googletagmanager|connect\.facebook|script\.google\.com|images\.muslimabaya|graph\.facebook|fonts\.g/, (r) => r.abort());
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

for (const file of PAGES) {
  test(`${file}: menu within reach and nothing wider than the phone`, async ({ page }) => {
    await stub(page);
    await page.goto('/' + file);
    await expect(page.locator('#maMobileNav')).toBeVisible();
    await expect(page.locator('#maMobileMenu')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    const side = page.locator('#admSidebar, #pnSide');
    if (!(await side.count())) return; // small pages: the button goes to the page list instead
    const own = page.locator('#admMenuBtn, #pnMenuBtn');
    if (await own.count()) {
      const box = await own.first().boundingBox();
      expect(box && box.width >= 40 && box.height >= 40).toBe(true);
    }
    await page.locator('#maMobileMenu').click();
    await expect(side.first()).toHaveClass(/is-open/);
    await expect(side.locator('a[href^="admin-orders.html"]').first()).toBeInViewport();
  });
}

test('a wide table becomes cards with column names, also for rows added later', async ({ page }) => {
  await stub(page);
  await page.goto('/admin-links.html');
  await page.evaluate(() => {
    const t = document.createElement('table'); t.className = 'adm-table'; t.id = 'demo'; t.style.minWidth = '900px';
    t.innerHTML = '<thead><tr><th></th><th>নাম</th><th>ফোন</th><th>মোট</th></tr></thead><tbody><tr><td>1</td><td>Ayesha</td><td>017</td><td>৳900</td></tr></tbody>';
    (document.querySelector('.adm-main') || document.body).prepend(t);
  });
  await expect(page.locator('#demo.ma-cards')).toHaveCount(1);
  await page.evaluate(() => { document.querySelector('#demo tbody').insertAdjacentHTML('beforeend', '<tr><td>2</td><td>Karim</td><td>018</td><td>৳500</td></tr><tr><td colspan="4">শেষ</td></tr>'); });
  await expect(page.locator('#demo tbody tr:nth-child(2) td:nth-child(3)')).toHaveAttribute('data-label', 'ফোন');
  await expect(page.locator('#demo tbody tr:nth-child(3) td')).toHaveClass(/ma-full/);
  expect((await page.locator('#demo').boundingBox()).width).toBeLessThanOrEqual(390);
});

test('the bottom bar steps aside while typing and does not exist on a computer', async ({ page, browser }) => {
  await stub(page);
  await page.goto('/admin-orders.html');
  await page.locator('input[type=search], input[type=text]').first().focus();
  await expect(page.locator('#maMobileNav')).toBeHidden();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  const desk = await ctx.newPage(); await stub(desk);
  await desk.goto(new URL('/admin-orders.html', page.url()).href);
  await expect(desk.locator('#maMobileNav')).toBeHidden();
  await ctx.close();
});
