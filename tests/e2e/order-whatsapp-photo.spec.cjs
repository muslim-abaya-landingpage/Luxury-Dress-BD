const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const ORIGIN = 'https://muslimabaya.com';
const HAFEZA = '1. Premium Black Hafeza Set – প্রিমিয়াম হাফেজা সেট (Full Set Borka+Hijab+Niqab) [Color: Black]';

async function open(page, context, items, admin) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === ORIGIN && u.pathname === '/t') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif">
      <div class="pn-head"></div><div class="pn-actions-row" style="display:flex;flex-wrap:wrap;gap:8px;max-width:560px"><a id="btnMap" href="#">map</a></div><input id="fName" value="Edited Name"><input id="fAddress" value="Teknaf">
      <select id="fStatus"><option>Pending</option></select><textarea id="fAdminNote"></textarea>` });
    if (u.hostname === 'wa.me') return route.fulfill({ contentType: 'text/html', body: 'wa' });
    const f = path.join(root, decodeURIComponent(u.pathname));
    if (u.origin === ORIGIN && fs.existsSync(f)) return route.fulfill({ path: f });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(ORIGIN + '/t');
  if (admin) await page.evaluate(admin);
  await page.addScriptTag({ path: path.join(root, 'admin-invoice.js') });
  await page.addScriptTag({ path: path.join(root, 'admin-order-photo.js') });
  await page.addScriptTag({ path: path.join(root, 'admin-order-tools.js') });
  await page.evaluate((list) => document.dispatchEvent(new CustomEvent('ma-order-rendered', { detail: { orderId: 'MA-1', name: 'Edited Name', address: 'Teknaf', phone: '01711111111', total: 10, items: list, status: 'Pending' } })), items);
}
const copied = (page) => page.evaluate(async () => {
  const item = (await navigator.clipboard.read())[0], b = await createImageBitmap(await item.getType('image/png'));
  return [b.width, b.height];
});

test('one click copies the ordered photo and opens the chat with the current text', async ({ page, context }) => {
  await open(page, context, [HAFEZA]);
  await expect(page.locator('#otWaPhoto')).toContainText('Ctrl+V');
  const [chat] = await Promise.all([context.waitForEvent('page'), page.locator('#otWaConfirm').click()]);
  await chat.waitForURL(/wa\.me\/8801711111111/);
  expect(new URL(chat.url()).searchParams.get('text')).toContain('Edited Name');
  await page.bringToFront();
  await expect(page.locator('#otWaPhoto')).toContainText('ছবি কপি হয়েছে');
  const [w, h] = await copied(page);
  expect(Math.min(w, h)).toBeGreaterThan(300);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});
test('two products become one picture', async ({ page, context }) => {
  await open(page, context, [HAFEZA, '2. Premium Cotton Three Piece [Color: Maroon]']);
  await expect(page.locator('#otWaPhoto')).toContainText('Ctrl+V');
  await Promise.all([context.waitForEvent('page'), page.locator('#otWaConfirm').click()]);
  await page.bringToFront();
  expect(await copied(page)).toEqual([1212, 800]);
});
test('no photo, or a refused clipboard: the chat still opens with the text', async ({ page, context }) => {
  await open(page, context, ['Hand typed product']);
  await expect(page.locator('#otWaPhoto')).toContainText('শুধু লেখা যাবে');
  const [a] = await Promise.all([context.waitForEvent('page'), page.locator('#otWaConfirm').click()]);
  await a.waitForURL(/wa\.me/); await a.close();
  await page.evaluate((i) => { navigator.clipboard.write = () => Promise.reject(new Error('no'));
    document.dispatchEvent(new CustomEvent('ma-order-rendered', { detail: { orderId: 'MA-2', name: 'A', phone: '01711111111', total: 10, items: [i], status: 'Pending' } })); }, HAFEZA);
  await expect(page.locator('#otWaPhoto')).toContainText('Ctrl+V');
  const [b] = await Promise.all([context.waitForEvent('page'), page.locator('#otWaConfirm').click()]);
  await b.waitForURL(/wa\.me/);
  await expect(page.locator('#otWaPhoto')).toContainText('কপি করা যায়নি');
});

test('auto send: one click, asks before a second send, says why when it cannot', async ({ page, context }) => {
  await open(page, context, [HAFEZA], () => {
    window.calls = []; window.next = [{ ok: true, photo: true }];
    window.MaAdmin = { call: (t, f) => { window.calls.push([t, f]); const r = window.next.shift(); return r.ok ? Promise.resolve(r) : Promise.reject(Object.assign(new Error(r.message), { code: r.code })); } };
  });
  const btn = page.locator('#otWaAuto'), msg = page.locator('#otWaAutoMsg');
  await btn.click(); await expect(msg).toContainText('ছবিসহ কনফার্ম মেসেজ পাঠানো হয়েছে');
  expect(await page.evaluate(() => window.calls[0])).toEqual(['AdminWaConfirmSend', { OrderId: 'MA-1', Photos: '/images/aby-versace-8-1790394099554-g2.webp', Again: '' }]);
  await page.evaluate(() => { window.next = [{ code: 'ALREADY_SENT', message: 'আগেই' }, { ok: true, photo: true }]; });
  page.once('dialog', (d) => d.accept()); await btn.click();
  await expect.poll(() => page.evaluate(() => window.calls.length)).toBe(3);
  expect(await page.evaluate(() => window.calls[2][1].Again)).toBe('true');
  await expect(btn).toBeEnabled();
  await page.evaluate(() => { window.next = [{ code: 'WINDOW_CLOSED', message: 'ফ্রিতে পাঠানো যাবে না।' }]; });
  await btn.click(); await expect(msg).toContainText('WhatsApp সহকারী');
  await page.fill('#fAddress', 'New'); await btn.click(); await expect(msg).toContainText('সেভ করুন');
  expect(await page.evaluate(() => window.calls.length)).toBe(4);
});

test('invoice: shared as a PDF without saving, or sent straight to the customer', async ({ page, context }) => {
  await open(page, context, [HAFEZA], () => {
    window.calls = []; window.shared = [];
    navigator.canShare = (d) => d.files[0].type === 'application/pdf';
    navigator.share = async (d) => { const f = d.files[0]; if (window.refuse) { window.refuse = false; throw new DOMException('x', 'NotAllowedError'); } window.shared.push([f.name, (await f.text()).slice(0, 5), f.size]); };
    window.MaAdmin = { call: (t, f) => { window.calls.push([t, f]); return window.fail ? Promise.reject(Object.assign(new Error('মেসেজ দেননি।'), { code: 'WINDOW_CLOSED' })) : Promise.resolve({ ok: true }); } };
  });
  const share = page.locator('#otInvoiceShare'), auto = page.locator('#otInvoiceAuto'), msg = page.locator('#otInvoiceMsg');
  await share.click(); await expect.poll(() => page.evaluate(() => window.shared.length)).toBe(1);
  const [name, head, size] = await page.evaluate(() => window.shared[0]);
  expect(name).toMatch(/MA-1\.pdf$/); expect(head).toBe('%PDF-'); expect(size).toBeGreaterThan(5000); expect(size).toBeLessThan(2000000);
  await page.evaluate(() => { window.refuse = true; }); await share.click(); await expect(msg).toContainText('আরেকবার চাপুন');
  page.once('dialog', (d) => d.dismiss()); await auto.click(); expect(await page.evaluate(() => window.calls.length)).toBe(0);
  page.on('dialog', (d) => d.accept()); await auto.click(); await expect(msg).toContainText('পাঠানো হয়েছে');
  expect(await page.evaluate(() => [window.calls[0][0], window.calls[0][1].OrderId, window.calls[0][1].Pdf.slice(0, 6)])).toEqual(['AdminWaInvoiceSend', 'MA-1', 'JVBERi']);
  await page.evaluate(() => { window.fail = true; }); await auto.click(); await expect(msg).toContainText('ইনভয়েস শেয়ার');
});
