// Admin → Community: the owner adds a real customer's photo received in a chat.
const { test, expect } = require('@playwright/test');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const URL1 = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';

test('photo, name, size, product and permission are sent; without permission nothing is sent', async ({ page }) => {
  const sent = [];
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route((u) => /script\.google\.com|googletagmanager/.test(u.href), (r) => r.fulfill({ status: 204, body: '' }));
  await page.route('**/api/review-photo', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: URL1 }) }));
  await page.route('**/api/community', (r) => {
    const b = JSON.parse(r.request().postData());
    if (b.action === 'admin_create') sent.push(b.post);
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, posts: [], comments: [], counts: {} }) });
  });
  await page.goto('/admin-community.html');
  await page.locator('#cmxAdd summary').click();
  await expect(page.locator('#cmxProducts option').first()).toBeAttached();
  await page.locator('#cmxFile').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#cmxThumbs img')).toHaveCount(1);
  const f = page.locator('#cmxAddForm');
  await f.locator('[name=name]').fill('Sumi');
  await f.locator('[name=size]').fill('54');
  await f.locator('[name=product]').fill(await page.locator('#cmxProducts option').evaluateAll((o) => o.map((x) => x.value).find((v) => v.endsWith('[ABY-MAROON-1]'))));
  await page.locator('#cmxAddBtn').click();
  expect(sent).toHaveLength(0);
  await f.locator('[name=consent]').check();
  await page.locator('#cmxAddBtn').click();
  await expect(page.locator('#cmxAddMsg')).toContainText('যোগ হয়েছে');
  expect(sent[0]).toMatchObject({ name: 'Sumi', size: '54', consent: true, photos: [URL1], product: { id: 'ABY-MAROON-1' } });
});
