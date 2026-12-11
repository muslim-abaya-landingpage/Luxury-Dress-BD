// Tracking settings: sales-to-Meta health, token check, pixel mismatch warning, own numbers.
const { test, expect } = require('@playwright/test');

async function open(page, status, settings) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner",token:"t"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `window.__calls=[];window.MaAdmin={logout:function(){},getSession:function(){return{token:'t'}},
    call:function(t,f){window.__calls.push([t,f]);
      if(t==='AdminTrackingStatus')return Promise.resolve(${JSON.stringify(status)});
      if(t==='AdminTrackingTokenCheck')return Promise.reject(Object.assign(new Error('Error validating access token: Session has expired'),{code:'TOKEN_REFUSED'}));
      if(t==='AdminTrackingOwnPhonesSave')return Promise.resolve({ok:true,ownPhones:['01811111111']});
      return Promise.resolve({ok:true});}};` }));
  await page.route('**/_ma/admin/settings*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(settings) }));
  await page.goto('/admin-tracking-settings.html');
}

const failing = { ok: true, meta: { pixelId: '1141629002088045', tokenSet: true, tokenMask: 'EAAB…wxyz' }, tiktok: { pixelCode: 'D6FK9GBC77UC649NNCP0', tokenSet: false },
  ownPhones: ['01971642683', '01551642683'], last30: { sales: 4, metaSent: 1, metaFailed: 2, metaPending: 0, own: 1, lastError: '190' },
  recent: [{ orderId: 'MA-20261210-1001', status: 'Confirmed', meta: 'failed', code: '190' }, { orderId: 'MA-20261209-1000', status: 'Delivered', meta: 'sent' }] };

test('shows refused sales with the reason, tests the token, and warns when site and sales pixels differ', async ({ page }) => {
  await open(page, failing, { ok: true, meta_pixel_id: '999999999999999', tiktok_pixel_id: 'D6FK9GBC77UC649NNCP0' });
  await expect(page.locator('#trkHealthBody .trk-alert.bad')).toContainText('২টি বিক্রি Meta নেয়নি');
  await expect(page.locator('#trkHealthBody .trk-alert.bad')).toContainText('190');
  await expect(page.locator('#trkHealthBody .trk-table')).toContainText('MA-20261210-1001');
  await expect(page.locator('#trkPixelMismatch')).toBeVisible();
  await expect(page.locator('#trkPixelMismatch')).toContainText('999999999999999');
  await page.locator('#trkTokenCheck').click();
  await expect(page.locator('#trkHealthMsg')).toContainText('Session has expired');
  await expect(page.locator('#trkOwnPhones')).toHaveValue('01971642683, 01551642683');
  await page.locator('#trkOwnPhones').fill('01811111111');
  await page.locator('#trkOwnPhonesSave').click();
  await expect(page.locator('#trkOwnPhonesMsg')).toContainText('সেভ হয়েছে');
  await page.screenshot({ path: test.info().outputPath('tracking.png'), fullPage: true });
});

test('all sales delivered and same pixel: green, no warning, retry disabled', async ({ page }) => {
  const ok = JSON.parse(JSON.stringify(failing));
  Object.assign(ok.last30, { sales: 3, metaSent: 2, metaFailed: 0, own: 1, lastError: '' });
  await open(page, ok, { ok: true, meta_pixel_id: '1141629002088045' });
  await expect(page.locator('#trkHealthBody .trk-alert.good')).toBeVisible();
  await expect(page.locator('#trkPixelMismatch')).toBeHidden();
  await expect(page.locator('#trkRetry')).toBeDisabled();
});
