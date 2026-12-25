// Tracking settings: sales-to-Meta health, token check, pixel mismatch warning, own numbers.
const { test, expect } = require('@playwright/test');

async function open(page, status, settings) {
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin",name:"Owner",token:"t"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: `window.__calls=[];window.MaAdmin={logout:function(){},getSession:function(){return{token:'t'}},
    call:function(t,f){window.__calls.push([t,f]);
      if(t==='AdminTrackingStatus')return Promise.resolve(${JSON.stringify(status)});
      if(t==='AdminTrackingTokenCheck')return Promise.reject(Object.assign(new Error('Error validating access token: Session has expired'),{code:'TOKEN_REFUSED'}));
      if(t==='AdminTrackingOwnPhonesSave')return Promise.resolve({ok:true,ownPhones:['01811111111']});
      if(t==='AdminTrackingConfigSave')return Promise.resolve({ok:true,pixelId:f.MetaPixel||'1141629002088045',metaOn:f.MetaTracking!=='off',tokenSaved:!!f.MetaToken,test:f.TestAction==='on'?{code:f.TestCode,until:Date.now()+7200000}:null});
      return Promise.resolve({ok:true});}};` }));
  await page.route('**/_ma/admin/settings*', (r) => {
    if (r.request().method() === 'POST') { page.__posts = (page.__posts || []).concat([JSON.parse(r.request().postData())]); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, meta_test_event_until: Date.now() + 7200000 }) }); }
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(settings) });
  });
  await page.goto('/admin-tracking-settings.html');
}

const failing = { ok: true, meta: { pixelId: '1141629002088045', tokenSet: true, tokenMask: 'EAAB…wxyz' }, tiktok: { pixelCode: 'D6FK9GBC77UC649NNCP0', tokenSet: false },
  ownPhones: ['01971642683', '01551642683'], alert: { on: true, to: ['owner@example.com'], lastCheck: '' }, last30: { sales: 4, metaSent: 1, metaFailed: 2, metaPending: 0, own: 1, lastError: '190' },
  recent: [{ orderId: 'MA-20261210-1001', status: 'Confirmed', meta: 'failed', code: '190' }, { orderId: 'MA-20261209-1000', status: 'Delivered', meta: 'sent', via: 'business_messaging', trace: 'AbC123xyz', sentAt: '2026-12-09 14:00:00' }] };

test('shows refused sales with the reason, tests the token, and warns when site and sales pixels differ', async ({ page }) => {
  await open(page, failing, { ok: true, meta_pixel_id: '999999999999999', tiktok_pixel_id: 'D6FK9GBC77UC649NNCP0' });
  await expect(page.locator('#trkHealthBody .trk-alert.bad')).toContainText('২টি বিক্রি Meta নেয়নি');
  await expect(page.locator('#trkHealthBody .trk-alert.bad')).toContainText('190');
  await expect(page.locator('#trkHealthBody .trk-table')).toContainText('MA-20261210-1001');
  await expect(page.locator('#trkHealthBody .trk-table')).toContainText('WhatsApp বিজ্ঞাপন');
  await expect(page.locator('#trkHealthBody .trk-table')).toContainText('রসিদ: AbC123xyz');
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
  await open(page, ok, { ok: true, meta_pixel_id: '1141629002088045', meta_capi_token_set: true });
  await expect(page.locator('#trkCapi')).toContainText('সার্ভারে গোপনে সেভ আছে');
  await expect(page.locator('#trkHealthBody .trk-alert.good')).toBeVisible();
  await expect(page.locator('#trkPixelMismatch')).toBeHidden();
  await expect(page.locator('#trkRetry')).toBeDisabled();
});

test('pixel mismatch can be fixed with one button; test mode and the alert switch call the right actions', async ({ page }) => {
  await open(page, failing, { ok: true, meta_pixel_id: '999999999999999' });
  await expect(page.locator('#trkHealthBody')).toContainText('স্বয়ংক্রিয় সতর্কবার্তা');
  await expect(page.locator('#trkHealthBody')).toContainText('owner@example.com');
  await page.locator('#trkPixelSync').click();
  await expect(page.locator('#trkMsg')).toContainText('999999999999999');
  let calls = await page.evaluate(() => window.__calls);
  expect(calls.some(([t, f]) => t === 'AdminTrackingConfigSave' && f.MetaPixel === '999999999999999')).toBe(true);

  await page.locator('#trkTestCode').fill('bad code');
  await page.locator('#trkTestOn').click();
  await expect(page.locator('#trkTestMsg')).toContainText('সঠিক Test Event Code');
  await page.locator('#trkTestCode').fill('TEST12345');
  await page.locator('#trkTestOn').click();
  await expect(page.locator('#trkTestMsg')).toContainText('টেস্ট মোড চালু');
  expect(page.__posts.some((b) => b.meta_test_event_code === 'TEST12345')).toBe(true);
  calls = await page.evaluate(() => window.__calls);
  expect(calls.some(([t, f]) => t === 'AdminTrackingConfigSave' && f.TestAction === 'on' && f.TestCode === 'TEST12345')).toBe(true);
  expect(await page.evaluate(() => document.cookie)).toContain('ma_own_device=1');
  await page.locator('#trkTestOff').click();
  await expect(page.locator('#trkTestMsg')).toContainText('টেস্ট মোড বন্ধ');
  expect(page.__posts.some((b) => b.meta_test_event_code === '')).toBe(true);

  await page.locator('#trkAlertToggle').click();
  calls = await page.evaluate(() => window.__calls);
  expect(calls.some(([t, f]) => t === 'AdminTrackingAlert' && f.On === '0')).toBe(true);
});

for (const viewport of [{ width: 375, height: 812 }, { width: 1366, height: 860 }]) {
  test('Meta on/off reaches the website and the order sheet; a token is sent once and never kept on the page: ' + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport);
    const settings = { ok: true, meta_pixel_id: '1141629002088045', meta_tracking_on: true, meta_capi_token_set: true };
    await open(page, { ...failing, metaOn: true }, settings);
    const sw = page.locator('#trkMetaSwitch');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#trkMetaState')).toHaveText('Meta ট্র্যাকিং চালু');
    page.once('dialog', (d) => d.dismiss());
    await sw.click();
    expect(page.__posts || []).toEqual([]);
    page.once('dialog', (d) => d.accept());
    await sw.click();
    await expect(page.locator('#trkMetaState')).toHaveText('Meta ট্র্যাকিং বন্ধ');
    expect(page.__posts).toEqual([{ token: 't', meta_tracking: 'off' }]);
    expect(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'AdminTrackingConfigSave'))).toEqual([['AdminTrackingConfigSave', { MetaTracking: 'off' }]]);
    await sw.click();
    await expect(page.locator('#trkMetaState')).toHaveText('Meta ট্র্যাকিং চালু');

    await page.fill('#trkToken', 'short');
    await page.click('#trkTokenSave');
    await expect(page.locator('#trkTokenMsg')).toContainText('পুরো আসেনি');
    const token = 'EAAB' + 'x'.repeat(80);
    await expect(page.locator('#trkToken')).toHaveAttribute('type', 'password');
    await page.fill('#trkToken', token);
    await page.click('#trkTokenSave');
    await expect(page.locator('#trkTokenMsg')).toContainText('দুটোতেই সেভ হয়েছে');
    await expect(page.locator('#trkToken')).toHaveValue('');
    expect(page.__posts.at(-1)).toEqual({ token: 't', meta_capi_token: token });
    expect(await page.content()).not.toContain(token);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.LP_SHOTS) await page.screenshot({ path: process.env.LP_SHOTS + '/pixel-' + viewport.width + '.png', fullPage: true });
  });
}

test('when only one side saved, the page says which one and does not claim success', async ({ page }) => {
  await open(page, { ...failing, metaOn: false }, { ok: true, meta_pixel_id: '1141629002088045', meta_tracking_on: true, meta_capi_token_set: true });
  await expect(page.locator('#trkMetaState')).toContainText('আংশিক চালু: ওয়েবসাইট চালু');
  await page.route('**/_ma/admin/settings*', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"ok":false,"error":"TOKEN_REFUSED","message":"Invalid OAuth access token"}' }) : r.fallback()));
  await page.fill('#trkToken', 'EAAB' + 'x'.repeat(80));
  await page.click('#trkTokenSave');
  await expect(page.locator('#trkTokenMsg')).toContainText('ওয়েবসাইট: Invalid OAuth access token');
  await expect(page.locator('#trkTokenMsg')).toHaveClass(/err/);
});
