// Product page reviews: approved reviews show their photos (tap = full view); a verified buyer can attach photos,
// which are uploaded first and then sent with the review; photos without order number/phone are refused.
const { test, expect } = require('@playwright/test');
const URL1 = 'https://images.muslimabaya.com/reviews/2026/0f8fad5b-d9cb-469f-a165-70867728950e.webp';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DwnwEJMDGgAQBGNgID5Nn2WgAAAABJRU5ErkJggg==', 'base64');

async function stub(page, submitted, uploads) {
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route('https://images.muslimabaya.com/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/api/review-photo', async (r) => { uploads.push(JSON.parse(r.request().postData()).image.length); await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: URL1 }) }); });
  await page.route(/script\.google\.com/, async (r) => {
    const req = r.request();
    if (req.method() === 'POST') { submitted.push(new URLSearchParams(req.postData())); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, message: 'ধন্যবাদ! আপনার রিভিউ পর্যালোচনার পর প্রকাশিত হবে।' }) }); }
    if (/GetReviews/.test(req.url())) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, average: 5, count: 1, reviews: [{ name: 'Sumi', rating: 5, comment: 'খুব সুন্দর', verifiedPurchase: true, date: '17 Nov 2026', photos: [URL1] }] }) });
    return r.fulfill({ contentType: 'application/json', body: '{"ok":true}' });
  });
}

test('product page: review photos show, open full size, and a buyer can add photos to a review', async ({ page }) => {
  const submitted = [], uploads = [];
  await stub(page, submitted, uploads);
  await page.goto('/product/ABY-MAROON-1');
  const box = page.locator('[data-ma-reviews]');
  await box.scrollIntoViewIfNeeded();
  await expect(box.locator('.pqv-review-photo img')).toHaveAttribute('src', URL1);
  await box.locator('.pqv-review-photo').click();
  await expect(page.locator('.pqv-photo-lightbox img')).toHaveAttribute('src', URL1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pqv-photo-lightbox')).toHaveCount(0);

  // reviews sit inside the "Your Impression" box; there is no separate reviews section or "রিভিউ লিখুন" button
  await expect(page.locator('.pqv-impression [data-ma-reviews]')).toHaveCount(1);
  await expect(page.locator('.pqv-reviews-section, .pqv-reviews-title')).toHaveCount(0);
  await expect(box.locator('[data-ma-review-toggle]')).toBeHidden();
  // the form is hidden until a star is tapped; the tapped rating is already picked
  const form = box.locator('[data-ma-review-form]');
  await expect(form).toBeHidden();
  await page.locator('[data-pqv-rate="5"]').click();
  await expect(form).toBeVisible();
  await expect(form.locator('input[name="rating"]')).toHaveValue('5');
  await form.locator('input[name="name"]').fill('Sumi');
  await form.locator('[data-ma-photo-input]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(form.locator('[data-ma-photo-previews] img')).toHaveCount(1);
  await form.locator('.pqv-review-submit-btn').click();
  await expect(form.locator('[data-ma-review-msg]')).toContainText('অর্ডার নম্বর ও অর্ডারের মোবাইল');
  expect(uploads.length).toBe(0);

  await form.locator('input[name="orderId"]').fill('MA-1001');
  await form.locator('input[name="phone"]').fill('01711000000');
  await form.locator('.pqv-review-submit-btn').click();
  await expect(form.locator('[data-ma-review-msg]')).toContainText('ধন্যবাদ');
  expect(uploads.length).toBe(1);
  const sent = submitted.find((p) => p.get('RecordType') === 'SubmitReview');
  expect(JSON.parse(sent.get('Photos'))).toEqual([URL1]);
  expect(sent.get('OrderID')).toBe('MA-1001');
});

const LOOK = { id: 'p000000000000001', kind: 'review', name: 'Sumi', body: 'খুব সুন্দর', size: '54', verified: true, photos: [URL1], product: { id: 'ABY-MAROON-1', name: 'Maroon Abaya Set' }, reactionTotal: 3 };
async function openHome(page, posts) {
  await page.route(/googletagmanager|gtm\.js|analytics\.tiktok|connect\.facebook|script\.google\.com/, (r) => r.fulfill({ status: 204, body: '' }));
  await page.route('https://images.muslimabaya.com/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/api/community?photos=1', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, posts }) }));
  await page.goto('/');
  await page.locator('#site-footer-mount').scrollIntoViewIfNeeded();
}

test('home: Real Customer Looks shows approved photos with size, name and real love count; flat cards', async ({ page }) => {
  await openHome(page, [LOOK, { ...LOOK, id: 'p000000000000002', name: '<img src=x>', verified: false, size: '', body: '' }]);
  const cards = page.locator('#maLookbook .mlb-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Size 54');
  await expect(cards.first()).toContainText('Verified Buyer');
  await expect(cards.first().locator('.mlb-photo')).toHaveAttribute('href', /\/community\?post=p000000000000001$/);
  await expect(cards.nth(1)).not.toContainText('Verified Buyer');
  await expect(cards.nth(1).locator('.mlb-who')).toContainText('<img src=x>');
  expect(await cards.first().evaluate((el) => getComputedStyle(el).borderRadius)).toBe('0px');
});

test('home: a love is saved without an account, remembered, taken back; a failed save restores the count', async ({ page }) => {
  const sent = []; let fail = false;
  await page.route('**/api/community', (r) => {
    const b = JSON.parse(r.request().postData()); sent.push(b);
    return r.fulfill({ status: fail ? 429 : 200, contentType: 'application/json', body: JSON.stringify(fail ? { ok: false, error: 'TOO_MANY' } : { ok: true, reactionTotal: b.on ? 4 : 3 }) });
  });
  await openHome(page, [LOOK]);
  const love = page.locator('#maLookbook .mlb-love');
  await love.click();
  await expect(love).toHaveAttribute('aria-pressed', 'true');
  await expect(love).toHaveText('4');
  expect(sent[0]).toMatchObject({ action: 'guest_love', postId: LOOK.id, on: true });
  await openHome(page, [LOOK]);
  await expect(love).toHaveAttribute('aria-pressed', 'true');
  await love.click();
  await expect(love).toHaveText('3');
  fail = true;
  await love.click();
  await expect(love).toBeEnabled();
  await expect(love).toHaveText('3');
  await expect(love).toHaveAttribute('aria-pressed', 'false');
});

test('home: no customer photos yet → no strip', async ({ page }) => {
  await openHome(page, []);
  await page.waitForTimeout(500);
  await expect(page.locator('#maLookbook')).toHaveCount(0);
});
