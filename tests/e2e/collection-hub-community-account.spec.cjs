// /category collection hub, /community feed and /account page (phone + desktop). The Apps Script API and
// the community feed are mocked, so no real customer data is used.
const { test, expect } = require('@playwright/test');

const PHOTO = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';

test.describe('collection hub', () => {
  for (const width of [390, 1280]) {
    test(`/category shows photo cards then text cards @${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/category.html');
      const cards = page.locator('.ch-grid .ch-card');
      await expect(cards.first()).toBeVisible();
      expect(await cards.count()).toBeGreaterThanOrEqual(3);
      await expect(cards.first().locator('.ch-card-title')).toHaveText(/\S/);
      await expect(cards.first()).toHaveAttribute('href', /\/[a-z-]+/);
      await expect(page.locator('.ch-more-title')).toHaveText('আরও দেখুন');
      await expect(page.locator('.ch-text-all')).toHaveAttribute('href', /category\?all=1/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
  test('?all=1 still lists every product with filters', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/category.html?all=1');
    await expect(page.locator('.product-grid > .card').first()).toBeVisible();
    await expect(page.locator('.ch-grid')).toHaveCount(0);
  });
});

test.describe('community feed', () => {
  test('shows only posts from the feed, with filters', async ({ page }) => {
    await page.route('**/api/community-feed', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, posts: [
      { productId: 'ABY-1', productName: 'Maroon Abaya', name: 'Sumaiya', rating: 5, comment: 'খুব সুন্দর', photos: [PHOTO], verifiedPurchase: true, date: '01 Dec 2026' },
      { productId: 'KUR-1', productName: 'Kurti', name: 'Nadia', rating: 4, comment: 'ভালো মান', photos: [], verifiedPurchase: false, date: '02 Dec 2026' },
    ] }) }));
    await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: '' }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/community.html');
    await expect(page.locator('.cf-post')).toHaveCount(2);
    await page.locator('[data-cf-filter="photos"]').click();
    await expect(page.locator('.cf-post')).toHaveCount(1);
    await page.locator('[data-cf-filter="verified"]').click();
    await expect(page.locator('.cf-post')).toHaveCount(1);
    await expect(page.locator('.cf-post .cf-who')).toContainText('Sumaiya');
    await expect(page.locator('#mobile-bottom-nav [data-mbn-route="community"]')).toHaveClass(/is-active/);
  });
  test('empty feed says so (no sample posts)', async ({ page }) => {
    await page.route('**/api/community-feed', (r) => r.fulfill({ contentType: 'application/json', body: '{"ok":true,"posts":[]}' }));
    await page.goto('/community.html');
    await expect(page.locator('#cfStatus')).toContainText('এখনো কোনো পোস্ট');
    await expect(page.locator('.cf-post')).toHaveCount(0);
  });
});

test.describe('account page', () => {
  test('signed-out visitors go to sign-in', async ({ page }) => {
    await page.goto('/account.html');
    await page.waitForURL(/\/signin/);
    expect(page.url()).toContain('next=%2Faccount');
  });

  test('signed-in: details, orders, vouchers, addresses and profile save', async ({ page }) => {
    const calls = [];
    let profile = { email: 'a@example.com', phone: '01711111111', name: 'Ayesha', gender: '', hasPassword: true, addresses: [] };
    await page.route(/script\.google\.com/, async (route) => {
      const body = new URLSearchParams(route.request().postData() || '');
      const type = body.get('RecordType');
      calls.push(type);
      let out = { ok: false, error: 'UNKNOWN' };
      if (type === 'CustomerAccount') out = { ok: true, profile, orders: [{ orderId: 'MA-101', date: '2026-12-01T10:00:00Z', product: 'Maroon Abaya', size: '52', qty: 1, total: 1450, status: 'Delivered', coupon: 'EID10' }], vouchers: [{ code: 'EID10', uses: 1, saved: 150, lastUsed: '2026-12-01T10:00:00Z' }] };
      if (type === 'CustomerProfileSave') { profile = Object.assign({}, profile, { name: body.get('Name'), gender: body.get('Gender') }); out = { ok: true, profile, message: 'তথ্য সেভ হয়েছে।' }; }
      if (type === 'CustomerAddressesSave') { profile.addresses = JSON.parse(body.get('Addresses')).map((a, i) => Object.assign({ id: 'id' + i }, a)); out = { ok: true, addresses: profile.addresses, message: 'ঠিকানা সেভ হয়েছে।' }; }
      await route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
    });
    await page.addInitScript(() => localStorage.setItem('ma_auth_session', JSON.stringify({ token: 't1', email: 'a@example.com', phone: '01711111111', name: 'Ayesha', expires: Date.now() + 864e5 })));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/account.html');
    await expect(page.locator('#acVName')).toHaveText('Ayesha');
    await expect(page.locator('#acOrderCount')).toHaveText('1');

    await page.locator('[data-ac-edit="profile"]').click();
    await page.locator('#acProfileForm [name="name"]').fill('Ayesha Khan');
    await page.locator('#acProfileForm [name="gender"]').selectOption('female');
    await page.locator('#acProfileForm button[type="submit"]').click();
    await expect(page.locator('#acVName')).toHaveText('Ayesha Khan');
    await expect(page.locator('#acVGender')).toHaveText('নারী');

    await page.locator('[data-ac-tab="orders"]').click();
    await expect(page.locator('.ac-order')).toContainText('MA-101');
    await page.locator('[data-ac-tab="vouchers"]').click();
    await expect(page.locator('.ac-voucher-code')).toHaveText('EID10');
    await page.locator('[data-ac-tab="addresses"]').click();
    await page.locator('#acAddAddress').click();
    await page.locator('#acAddressForm [name="label"]').fill('বাসা');
    await page.locator('#acAddressForm [name="address"]').fill('Mirpur 10, Dhaka');
    await page.locator('#acAddressForm button[type="submit"]').click();
    await expect(page.locator('.ac-address')).toContainText('Mirpur 10');
    expect(calls).toEqual(expect.arrayContaining(['CustomerAccount', 'CustomerProfileSave', 'CustomerAddressesSave']));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
