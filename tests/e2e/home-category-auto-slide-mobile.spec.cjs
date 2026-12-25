// Home page on phones: each category row slides by itself while it is on screen, rests after a touch, and stays
// still for visitors who asked for reduced motion.
const { test, expect } = require('@playwright/test');

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const left = (row) => row.evaluate((e) => Math.round(e.scrollLeft));

async function open(page) {
  await page.route((u) => !u.href.startsWith(new URL(test.info().project.use.baseURL).origin), (r) => r.abort());
  await page.goto('/index.html');
  await expect(page.locator('#homeSections .home-section').nth(1)).toBeAttached();
}
async function rowOf(page, name) {
  const section = page.locator('#homeSections .home-section').filter({ has: page.locator('h2', { hasText: name }) }).first();
  await section.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(400);
  await section.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  return section.locator('.home-row');
}

test('every category row with more than two products slides by itself, one card at a time', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page);
  const names = await page.locator('#homeSections .home-section h2').allTextContents();
  let checked = 0;
  for (const name of names) {
    const row = await rowOf(page, name.trim());
    const room = await row.evaluate((e) => e.scrollWidth - e.clientWidth);
    if (room <= 8) continue;
    checked++;
    await expect.poll(() => left(row), { timeout: 9000, message: name }).toBeGreaterThan(100);
  }
  expect(checked).toBeGreaterThan(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('a touch on the row makes it rest', async ({ page }) => {
  await open(page);
  const row = await rowOf(page, 'ABAYA');
  await row.dispatchEvent('touchstart');
  await row.dispatchEvent('touchend');
  const before = await left(row);
  await page.waitForTimeout(4200);
  expect(await left(row)).toBe(before);
  await expect.poll(() => left(row), { timeout: 9000 }).not.toBe(before);
});

test('reduced motion: rows stay still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const row = await rowOf(page, 'ABAYA');
  await page.waitForTimeout(4500);
  expect(await left(row)).toBe(0);
});
