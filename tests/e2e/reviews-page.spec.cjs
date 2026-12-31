// /reviews: real totals, filters, search, the full review and "Shop" for exactly the reviewed product.
const { test, expect } = require('@playwright/test');
const PHOTO = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';
const post = (id, o) => Object.assign({ id, kind: 'review', body: 'ভালো', photos: [], poll: [], product: null, name: 'Rima', verified: false, createdAt: Date.now(), reactionTotal: 0, comments: 0 }, o);

async function open(page, posts, stats) {
  await page.route(/images\.muslimabaya\.com/, (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: '' }));
  await page.route('**/api/community?**', (r) => r.fulfill({ json: { ok: true, posts, next: '', total: posts.length, stats } }));
  await page.goto('/reviews.html');
  await expect(page.locator('#rvCount')).toContainText('রিভিউ');
}

for (const width of [390, 1280]) {
  test(`filters, search, full review and Shop @${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, [
      post('p1', { body: 'কাপড় খুব নরম', photos: [PHOTO], verified: true, rating: 5, product: { id: 'ABY-MAROON-1', name: 'old', image: '', price: 1 } }),
      post('p2', { name: 'Mitu', body: '<b>সুন্দর</b>', rating: 4 }),
    ], { total: 2, photos: 1, verified: 1, rated: 2, average: 4.5 });
    await expect(page.locator('.rv-card')).toHaveCount(6); // 2 reviews + the 4 real chat screenshots
    await expect(page.locator('.rv-stats')).toContainText('4.5 / 5');
    await expect(page.locator('#rvChips')).toContainText('ABAYA (1)');
    await expect(page.locator('#ma-customer-reviews-mount')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.locator('[data-rv-filter="verified"]').click();
    await expect(page.locator('.rv-card')).toHaveCount(1);
    await page.locator('[data-rv-filter="all"]').click();
    await page.locator('#rvSearch input').fill('mitu');
    await expect(page.locator('.rv-card')).toHaveCount(1);
    await expect(page.locator('.rv-text')).toContainText('<b>সুন্দর</b>');
    await page.locator('#rvSearch input').fill('');
    await page.locator('.rv-text').first().click();
    await expect(page.locator('.rv-full')).toHaveText('কাপড় খুব নরম');
    await page.locator('[data-rv-go="1"]').click();
    await expect(page.locator('.rv-nav')).toContainText('2 / 6');
    await page.keyboard.press('Escape');
    await expect(page.locator('#rvPop')).toBeHidden();
    await page.locator('.rv-card .rv-shop a').click();
    await expect(page.locator('.ma-psheet.is-side .ma-psheet-name')).toHaveText('Maroon Abaya Set', { timeout: 15000 });
  });
}

test('no reviews yet: only the real chats, no rating and no invented numbers', async ({ page }) => {
  await open(page, [], { total: 0, photos: 0, verified: 0, rated: 0, average: 0 });
  await expect(page.locator('.rv-card')).toHaveCount(4);
  await expect(page.locator('.rv-stats div')).toHaveCount(0);
});

test.describe('home page review row', () => {
  const x = (page) => page.locator('.ma-reviews-rail').evaluate((r) => new DOMMatrix(getComputedStyle(r).transform).m41);
  async function row(page, width) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/index.html');
    await page.locator('#site-footer-mount').scrollIntoViewIfNeeded();
    await page.waitForSelector('.ma-reviews-rail', { timeout: 15000 });
    await page.locator('#maReviewsTrack').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(600);
  }

  test('mouse on the right arrow keeps the cards going left, on the left arrow going right', async ({ page }) => {
    await row(page, 1280);
    const moved = async (id) => {
      await page.locator(id).hover();
      await page.waitForTimeout(500);
      const set = await page.locator('.ma-reviews-rail').evaluate((r) => { const c = r.children; return c[4].getBoundingClientRect().left - c[0].getBoundingClientRect().left; });
      const a = await x(page); await page.waitForTimeout(800); let d = (await x(page)) - a;
      if (d > set / 2) d -= set; if (d < -set / 2) d += set; // over the loop's seam
      return d;
    };
    expect(await moved('#maReviewsNext')).toBeLessThan(-80);
    expect(await moved('#maReviewsPrev')).toBeGreaterThan(80);
    await page.mouse.move(5, 5);
    const a = await x(page); await page.waitForTimeout(700);
    expect(Math.abs((await x(page)) - a)).toBeGreaterThan(3); // the slow drift is back
  });

  for (const width of [390, 1280]) {
    test(`pressing a card opens that review; Prev / Next and Escape work; a drag does not open it @${width}px`, async ({ page }) => {
      await row(page, width);
      const box = await page.locator('#maReviewsTrack').boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await page.mouse.move(cx, cy); await page.waitForTimeout(200);
      await page.mouse.down(); await page.mouse.move(cx - 60, cy, { steps: 4 }); await page.mouse.up();
      await expect(page.locator('.ma-review-pop')).toHaveCount(0);
      const want = await page.evaluate(([px, py]) => [...document.querySelectorAll('.ma-review-shot-card')].find((c) => { const r = c.getBoundingClientRect(); return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom; })?.querySelector('.ma-review-text').textContent, [cx, cy]);
      await page.mouse.click(cx, cy);
      if (want) await expect(page.locator('.ma-review-pop-text')).toHaveText(want);
      else await page.mouse.click(cx + 30, cy);
      const pop = page.locator('.ma-review-pop');
      await expect(pop).toBeVisible();
      const first = await pop.locator('.ma-review-pop-nav small').textContent();
      await pop.locator('[data-pop="next"]').click();
      await expect(pop.locator('.ma-review-pop-nav small')).not.toHaveText(first);
      await pop.locator('[data-pop="prev"]').click();
      await expect(pop.locator('.ma-review-pop-nav small')).toHaveText(first);
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
    });
  }
});
