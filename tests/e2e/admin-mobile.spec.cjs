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

test('stock and courier lists use short cards, and small tables scroll inside their own box', async ({ page }) => {
  await stub(page);
  await page.goto('/stock-analytics.html');
  await page.waitForLoadState('load'); await page.waitForTimeout(1500); // the page's own first drawing
  await page.evaluate(() => {
    const cell = (h) => '<td style="padding:6px">' + h + '</td>';
    document.getElementById('saStockBody').innerHTML = '<tr>' + ['<button type="button" class="sa-expand-btn" id="tExp">▸</button>', '<img style="width:36px;height:36px">', '<strong>Maroon Abaya Set with a rather long product name</strong><br><span>abaya</span>', 'ABY-MAROON-1', '3 টি', '4', '0', '<span class="sa-badge">OK</span>', '25/12/2026 10:00:00', '<button type="button" class="pl-btn">বিক্রি/রিস্টক</button>'].map(cell).join('') + '</tr>' +
      '<tr id="tVar" class="sa-variant-row" style="display:none"><td></td><td colspan="9"><table style="width:100%"><tr>' + ['Black / 52 / XL', 'Available: 4', 'Reserved: 0', 'OK', '25/12/2026 10:00:00', '<button>বিক্রি/রিস্টক</button>'].map(cell).join('') + '</tr></table></td></tr>';
  });
  await expect(page.locator('#saStockBody > tr:first-child > td:nth-child(4)')).toHaveAttribute('data-label', 'Product ID');
  expect((await page.locator('#saStockBody tr').first().boundingBox()).height).toBeLessThan(310);
  await expect(page.locator('#tVar')).toBeHidden();
  await page.evaluate(() => { document.getElementById('tVar').style.display = ''; });
  await expect(page.locator('#tVar')).toBeVisible();
  await page.locator('#tExp').click({ trial: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if(process.env.SHOT) await page.locator('#saStockTable').screenshot({ path: '/tmp/s/stock.png' });

  await page.goto('/courier-management.html');
  await page.evaluate(() => {
    document.getElementById('cmRows').innerHTML = '<tr>' + ['<input type="checkbox" class="cm-bulk-check" id="tTick">', '<strong>MA-1001</strong><small>25/12/2026</small>', 'Ayesha<small>01700000000</small>', 'House 1, Road 2, Mirpur, Dhaka', '৳1,520', 'Steadfast<small>123456</small>', '<span class="cm-badge">Pending</span>', '<div class="cm-action-group"><button class="cm-action cm-send" type="button">Steadfast-এ পাঠান</button><button class="cm-action cm-smartpos" type="button">SmartPOS check</button></div>'].map((h) => '<td>' + h + '</td>').join('') + '</tr>';
  });
  await expect(page.locator('#cmRows td:nth-child(4)')).toHaveAttribute('data-label', 'ঠিকানা');
  expect((await page.locator('#cmRows tr').boundingBox()).height).toBeLessThan(360);
  await page.locator('#tTick').click();
  await expect(page.locator('#tTick')).toBeChecked();
  if(process.env.SHOT) await page.locator('.cm-orders-table').screenshot({ path: '/tmp/s/courier.png' });
});

test('WhatsApp page: free is on, and the paid way needs approval, a question and one tap', async ({ page }) => {
  await stub(page);
  await page.unroute('**/admin-api.js*');
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    var W={always:false,sent:120,paid:0,freeLimit:1000,template:{status:'NONE'},phones:[{phone:'01971642683',openUntil:0},{phone:'01551642683',openUntil:Date.now()+3600000}]};window.calls=[];
    window.MaAdmin={logout:function(){},call:function(t,p){calls.push(t+':'+(p.On||''));if(t==='AdminWaTemplateCreate')W.template.status='APPROVED';if(t==='AdminWaAlwaysSet')W.always=p.On==='true';return Promise.resolve({ok:true,toggles:{},whatsapp:JSON.parse(JSON.stringify(W))});}};` }));
  await page.goto('/admin-whatsapp-assistant.html');
  await expect(page.locator('#waNow')).toContainText('01971642683: ⏸ বন্ধ');
  await expect(page.locator('#waNow')).toContainText('01551642683: ✅ চালু');
  await expect(page.locator('#waFree .wa-badge')).toBeVisible(); await expect(page.locator('#waPaid .wa-badge')).toBeHidden();
  await expect(page.locator('#waPaidBtn')).toBeDisabled();
  await expect(page.locator('#waFreeBtn')).toBeHidden();
  if (process.env.SHOT) await page.locator('#waWays').screenshot({ path: '/tmp/s/ways.png' });
  await page.locator('#waTplBtn').click();
  await expect(page.locator('#waTpl')).toContainText('অনুমোদিত');
  page.once('dialog', (d) => d.dismiss()); await page.locator('#waPaidBtn').click();
  expect(await page.evaluate(() => window.calls.includes('AdminWaAlwaysSet:true'))).toBe(false);
  page.once('dialog', (d) => d.accept()); await page.locator('#waPaidBtn').click();
  await expect(page.locator('#waPaid .wa-badge')).toBeVisible();
  await page.locator('#waFreeBtn').click(); await expect(page.locator('#waFree .wa-badge')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('WhatsApp page: the paid order confirmation needs approval and a yes', async ({ page }) => {
  await stub(page);
  await page.unroute('**/admin-api.js*');
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `
    var C={paid:false,template:{status:'NONE'}};window.calls=[];
    window.MaAdmin={logout:function(){},call:function(t,p){calls.push(t+':'+(p.On||''));if(t==='AdminWaConfirmTemplate')C.template.status='APPROVED';if(t==='AdminWaConfirmSet')C.paid=p.On==='true';return Promise.resolve({ok:true,toggles:{},confirm:JSON.parse(JSON.stringify(C))});}};` }));
  await page.goto('/admin-whatsapp-assistant.html');
  await expect(page.locator('#wcFree .wa-badge')).toBeVisible();
  // Only the way that is on says so.
  await expect(page.locator('#wcPaid .wa-badge')).toBeHidden();
  await expect(page.locator('#wcFreeBtn')).toBeHidden();
  await expect(page.locator('#wcPaidBtn')).toBeDisabled();
  if (process.env.SHOT) await page.locator('#waConfirm').screenshot({ path: process.env.SHOT + '/confirm.png' });
  await page.locator('#wcTplBtn').click(); await expect(page.locator('#wcTpl')).toContainText('অনুমোদিত');
  page.once('dialog', (d) => d.dismiss()); await page.locator('#wcPaidBtn').click();
  expect(await page.evaluate(() => window.calls.includes('AdminWaConfirmSet:true'))).toBe(false);
  page.once('dialog', (d) => d.accept()); await page.locator('#wcPaidBtn').click();
  await expect(page.locator('#wcPaid .wa-badge')).toBeVisible();
  await expect(page.locator('#wcFree .wa-badge')).toBeHidden();
  await page.locator('#wcFreeBtn').click(); await expect(page.locator('#wcFree .wa-badge')).toBeVisible();
});

for (const width of [320, 360, 412]) {
  for (const file of ['admin-orders.html', 'admin-order-new.html', 'admin-operations.html', 'admin-sizes.html']) {
    test(`${file} at ${width}px: the page title is not covered by the buttons`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await stub(page);
      await page.goto('/' + file);
      await expect(page.locator('.pn-head .maqs-btn')).toBeVisible();
      await page.waitForLoadState('load');
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/head-${file}-${width}.png` });
      // Measured on the words themselves: the text used to run out of its narrow box, under the search button.
      const hits = await page.locator('.pn-head').evaluate((head) => {
        const range = document.createRange(); range.selectNodeContents(head.querySelector('h1'));
        const boxes = [['title', range.getBoundingClientRect()], ...[...head.querySelectorAll('a,button')].filter((b) => b.getClientRects().length).map((b) => [b.id || b.className, b.getBoundingClientRect()])];
        const out = [];
        boxes.forEach(([an, a], i) => boxes.slice(i + 1).forEach(([bn, b]) => {
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(an + ' / ' + bn);
        }));
        return out;
      });
      expect(hits).toEqual([]);
    });
  }
}
