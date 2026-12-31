const { test, expect } = require('@playwright/test');

async function open(page, width) {
  await page.setViewportSize({ width, height: 860 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/admin-api\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: `
    (function () {
      var t = function (d) { var s = new Date(Date.now() - d * 86400000 + 6 * 3600000).toISOString(); return s.slice(8, 10) + '-' + s.slice(5, 7) + '-' + s.slice(0, 4) + ' ' + s.slice(11, 19); };
      var o = function (id, x) { return Object.assign({ orderId: id, name: 'Customer ' + id, phone: '0170000000' + id.slice(-1), address: 'House 12, Road 4, Mirpur, Dhaka', district: 'ঢাকা', status: 'Pending', time: t(0.2), total: 1450, due: 1450, charge: 80, adminNote: '', items: ['Premium Black Hafeza Set (Body 42) × 1'], courier: 'Steadfast', courierStatus: '' }, x); };
      window.__db = [o('MA-1'), o('MA-2', { risk: 'high' }), o('MA-3', { status: 'Confirmed', time: t(2) }), o('MA-4', { status: 'Shipped', tracking: 'T4', courierStatus: 'hold', time: t(3) }), o('MA-5', { time: t(60) })];
      window.__calls = [];
      window.MaAdmin = new Proxy({
        getSession: function () { return { token: 't', name: 'Owner' }; },
        call: function (type, f) {
          window.__calls.push([type, f]);
          var row = window.__db.find(function (x) { return x.orderId === f.OrderId; });
          if (type === 'AdminOrderList') return Promise.resolve({ ok: true, orders: window.__db, nextCursor: 0 });
          if (type === 'AdminReturnList') return Promise.resolve({ ok: true, received: [], pending: [{ orderId: 'MA-9', customer: 'Partial', total: 2400, kind: 'partial', needsAmount: true, courier: 'Steadfast' }] });
          if (type === 'AdminOrderGet') return Promise.resolve({ ok: true, order: row });
          if (type === 'AdminOrderUpdate') { if (f.Status) row.status = f.Status; if (f.AdminNote) row.adminNote = f.AdminNote; return Promise.resolve({ ok: true, order: Object.assign({}, row), hooks: {} }); }
          if (type === 'AdminSendCourier') { if (window.__refuse) { var e = new Error('Steadfast ব্যালেন্স নেই'); e.code = 'COURIER_FAIL'; return Promise.reject(e); } row.status = 'Shipped'; row.tracking = 'NEW1'; return Promise.resolve({ ok: true, tracking: 'NEW1', order: Object.assign({}, row) }); }
          return Promise.resolve({ ok: true });
        }
      }, { get: function (a, k) { return k in a ? a[k] : function () { return Promise.resolve({ ok: true, orders: [], items: [] }); }; } });
    })();` }));
  await page.route(/admin-guard\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({token:"t",name:"Owner"})}};' }));
  await page.goto('/admin-today.html');
  await expect(page.locator('#tdCount-call')).toHaveText('২');
  return errors;
}
const count = (page, k) => page.locator('#tdCount-' + k);

for (const [name, width] of [['phone', 390], ['desktop', 1280]]) {
  test('today: call, confirm, send and cancel from one page: ' + name, async ({ page }) => {
    const errors = await open(page, width);
    await expect(count(page, 'send')).toHaveText('১');
    await expect(count(page, 'late')).toHaveText('১');
    await expect(count(page, 'back')).toHaveText('১');
    await expect(page.locator('#tdOldCount')).toHaveText('১');
    await expect(page.locator('[data-card="MA-1"] .td-tel')).toHaveAttribute('href', 'tel:01700000001');
    await expect(page.locator('[data-card="MA-2"]')).toContainText('ঝুঁকি বেশি');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    for (const b of await page.locator('#tdPanel-call .td-acts .adm-btn').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: '/tmp/today-' + name + '.png' });

    await page.locator('[data-card="MA-1"] [data-act="missed"]').click();
    await expect(count(page, 'call')).toHaveText('১');
    await expect(page.locator('#tdLaterCount')).toHaveText('১');
    expect(await page.evaluate(() => window.__db[0].adminNote)).toMatch(/^📞 ফোন ধরেনি ×1/);

    await page.locator('[data-card="MA-2"] [data-act="confirm"]').click();
    await expect(count(page, 'call')).toHaveText('০');
    await expect(count(page, 'send')).toHaveText('২');

    await page.locator('#tdTab-send').click();
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await page.locator('[data-card="MA-3"] [data-act="send"]').click();
    expect(asked).toContain('MA-3'); expect(asked).toContain('৳1,450');
    expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminSendCourier').length), 'nothing is sent without a yes').toBe(0);
    await page.evaluate(() => { window.__refuse = true; });
    page.once('dialog', (d) => d.accept());
    await page.locator('[data-card="MA-3"] [data-act="send"]').click();
    await expect(page.locator('[data-card="MA-3"] .td-msg')).toHaveText('Steadfast ব্যালেন্স নেই');
    await page.evaluate(() => { window.__refuse = false; });
    page.once('dialog', (d) => d.accept());
    await page.locator('[data-card="MA-3"] [data-act="send"]').click();
    await expect(count(page, 'send')).toHaveText('১');
    await expect(page.locator('#tdToast')).toContainText('NEW1');

    await page.locator('[data-card="MA-2"] [data-act="cancel"]').click();
    await page.locator('.adm-cancel-dialog [data-reason]').first().click();
    if (name === 'phone') await page.screenshot({ path: '/tmp/today-cancel.png' });
    await page.locator('.adm-cancel-dialog [data-go]').click();
    await expect(count(page, 'send')).toHaveText('০');
    expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminOrderUpdate').pop()[1].OnlyIfNotSent)).toBe('1');

    await page.locator('#tdTab-back').click();
    await expect(page.locator('#tdList-back a.adm-btn')).toHaveAttribute('href', 'courier-management.html#returns');
    expect(errors).toEqual([]);
  });
}
