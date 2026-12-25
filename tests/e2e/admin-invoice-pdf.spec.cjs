// Invoice files carry the customer's name: one-click PDF, and the name Chrome suggests in "Save as PDF".
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const order = { orderId: 'MA-20261225-0001', name: 'মুনিয়া  ইসলাম / "Test"', phone: '01711111111', address: 'Mirpur 10', district: 'ঢাকা', items: ['Linen Set [Color: Navy Blue & White] × 1', 'কুর্তি ড্রেস <ফ্রি সাইজ> × 2'], total: 910, charge: 150, time: '25-12-2026 15:08:34', tracking: 'SFR261225TEST', status: 'Confirmed' };

test('invoice: PDF is downloaded under the customer name, and printing suggests the same name', async ({ page }) => {
  await page.route('**/invoice-test', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><title>Admin page</title></head><body></body></html>' }));
  await page.goto('/invoice-test');
  await page.addScriptTag({ path: path.join(root, 'admin-invoice.js') });
  const wait = page.waitForEvent('download');
  const saved = page.evaluate((o) => window.MaInvoice.download(o), order);
  const file = await wait;
  expect(await saved).toBe(true);
  expect(file.suggestedFilename()).toBe('মুনিয়া ইসলাম Test - MA-20261225-0001.pdf');
  const out = test.info().outputPath('invoice.pdf');
  await file.saveAs(out);
  const bytes = fs.readFileSync(out);
  expect(bytes.subarray(0, 8).toString()).toBe('%PDF-1.4');
  expect(bytes.length).toBeGreaterThan(30000);
  await expect(page.locator('iframe')).toHaveCount(0);

  const during = await page.evaluate((o) => new Promise((resolve) => {
    const f = document.createElement('iframe'); document.body.appendChild(f);
    f.contentWindow.print = () => resolve(document.title);
    window.MaInvoice.printFrame(f, window.MaInvoice.fileName(o));
    f.contentWindow.dispatchEvent(new Event('afterprint'));
  }), order);
  expect(during).toBe('মুনিয়া ইসলাম Test - MA-20261225-0001');
  await expect.poll(() => page.title()).toBe('Admin page');
  expect(await page.evaluate(() => [window.MaInvoice.fileName({}), window.MaInvoice.fileName({ orderId: 'MA-1' })])).toEqual(['Invoice', 'MA-1']);
});
