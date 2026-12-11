// The owner's own phone/computer is never tracked: ?notrack=1 or an admin login marks the browser,
// with a cookie shared by every *.muslimabaya.com site (landing pages too).
const { test, expect } = require('@playwright/test');

test('?notrack=1 marks this browser (storage + shared cookie); the cookie alone is enough; ?notrack=0 undoes it', async ({ page, context }) => {
  await page.route('https://script.google.com/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.goto('/?notrack=1');
  await page.waitForFunction(() => !!window.MaTrackGuard);
  expect(await page.evaluate(() => [window.MaTrackGuard.blocked(), localStorage.getItem('ma_internal_device'), /ma_own_device=1/.test(document.cookie)])).toEqual([true, '1', true]);

  // Storage cleared (e.g. another browser profile of the same site group): the cookie still marks it.
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.waitForFunction(() => !!window.MaTrackGuard);
  expect(await page.evaluate(() => [window.MaTrackGuard.blocked(), localStorage.getItem('ma_internal_device')])).toEqual([true, '1']);

  // Test switch: tracking on for this device for a while.
  await page.goto('/?track=1');
  await page.waitForFunction(() => !!window.MaTrackGuard);
  expect(await page.evaluate(() => window.MaTrackGuard.blocked())).toBe(false);

  await page.goto('/?notrack=0');
  await page.waitForFunction(() => !!window.MaTrackGuard);
  expect(await page.evaluate(() => [window.MaTrackGuard.blocked(), localStorage.getItem('ma_internal_device'), /ma_own_device=1/.test(document.cookie)])).toEqual([false, null, false]);
  expect((await context.cookies()).some((c) => c.name === 'ma_own_device')).toBe(false);
});
