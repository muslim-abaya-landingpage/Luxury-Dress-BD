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
