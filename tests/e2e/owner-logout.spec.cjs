// Setup page: "logout from all devices" asks first, tells the server, and signs this browser out.
const { test, expect } = require('@playwright/test');

test('logout from all devices', async ({ page }) => {
  const sent = [];
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('t')) {
      sessionStorage.setItem('t', '1');
      localStorage.setItem('ma_admin_session', JSON.stringify({ token: 'tok', email: 'o@x.com', role: 'admin', expires: Date.UTC(2099, 11, 31) }));
    }
  });
  await page.route(/script\.google\.com|\/api\//, (r) => {
    const body = new URLSearchParams(r.request().postData() || '');
    sent.push(body.get('RecordType'));
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, role: 'admin', isOwner: true, token: 'tok', email: 'o@x.com', expires: Date.UTC(2099, 11, 31), removed: 1 }) });
  });
  await page.goto('/admin-setup.html');
  let answer = false;
  page.on('dialog', (d) => (answer ? d.accept() : d.dismiss()));
  await page.click('#stLogoutAll');
  expect(sent).not.toContain('AdminLogoutAll');
  answer = true;
  await page.click('#stLogoutAll');
  await page.waitForURL(/admin-login/);
  expect(sent).toContain('AdminLogoutAll');
  expect(await page.evaluate(() => localStorage.getItem('ma_admin_session'))).toBeNull();
});
