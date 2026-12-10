const { test, expect } = require('@playwright/test');

const CART = [{ id: 'DR-01', name: 'Baby Pink Floral', price: 550, quantity: 1, image: 'images/Baby-Pink-Floral-Print.jpeg', category: 'premium-two-piece', selected: true }];

async function open(page, payment) {
  await page.route('https://script.google.com/**', (route) => route.fulfill({ status: 200, body: '' }));
  if (payment) {
    await page.route('**/_ma/payment-settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, payment }) }));
  }
  await page.addInitScript((items) => {
    if (sessionStorage.getItem('e2e-cart-seeded') !== '1') {
      localStorage.setItem('secured_checkout_cart', JSON.stringify(items));
      sessionStorage.setItem('e2e-cart-seeded', '1');
    }
  }, CART);
  await page.goto('/checkout.html');
  await expect(page.locator('#orderSummary')).toBeVisible();
  await expect(page.locator('#userArea option[value="80"]')).toBeAttached({ timeout: 10_000 });
  await page.locator('#userArea').selectOption('80');
}

test('checkout shows every plan with taka amounts and the now/due split by default', async ({ page }) => {
  await open(page, null);
  const plans = page.locator('#payPlanList label.pay-plan-option');
  await expect(plans).toHaveCount(4);
  await expect(page.locator('#payPlanList')).toContainText('ক্যাশ অন ডেলিভারি');
  await expect(page.locator('#payPlanList')).toContainText('30% অগ্রিম');
  await expect(page.locator('#paymentMethodPanel')).toBeHidden();
  const total = await page.evaluate(() => Math.round(grandTotal()));
  const ship = await page.evaluate(() => Math.round(shippingCharge()));
  await expect(page.locator('#payPlanNow')).toHaveText('৳0');

  await page.locator('label.pay-plan-option[data-plan="percent"]').click();
  const now = Math.ceil(total * 30 / 100);
  await expect(page.locator('#payPlanNow')).toHaveText('৳' + now.toLocaleString('en-US'));
  await expect(page.locator('#payPlanDue')).toHaveText('৳' + (total - now).toLocaleString('en-US'));
  await expect(page.locator('#submitBtn')).toContainText('৳' + now.toLocaleString('en-US') + ' পেমেন্ট করে অর্ডার করুন');
  await expect(page.locator('input[name="paymentMethod"][value="bKash"]')).toBeChecked();

  await page.locator('label.pay-plan-option[data-plan="delivery"]').click();
  await expect(page.locator('#payPlanNow')).toHaveText('৳' + ship);

  await page.locator('label.pay-plan-option[data-plan="cod"]').click();
  await expect(page.locator('#paymentMethodPanel')).toBeHidden();
  await expect(page.locator('input[name="paymentMethod"][value="Cash On Delivery"]')).toBeChecked();
  await expect(page.locator('#submitBtn')).toContainText('Place Order');
});

test('owner settings hide switched-off plans and apply the advance percent', async ({ page }) => {
  await open(page, { codAllowed: false, advanceDelivery: false, advancePercentEnabled: true, advancePercent: 50, advanceFull: true });
  await expect(page.locator('#payPlanList label.pay-plan-option')).toHaveCount(2);
  await expect(page.locator('#payPlanList')).not.toContainText('ক্যাশ অন ডেলিভারি');
  await expect(page.locator('label.pay-plan-option[data-plan="percent"]')).toHaveClass(/is-active/);
  await expect(page.locator('#payPlanList')).toContainText('50% অগ্রিম');
  await expect(page.locator('#paymentMethodPanel')).toBeVisible();
});

test('bank transfer asks only for the bank reference; bKash/Nagad only for sender and TrxID', async ({ page }) => {
  await open(page, null);
  await page.locator('label.pay-plan-option[data-plan="full"]').click();
  await expect(page.locator('#paymentTxnId')).toBeVisible();
  await expect(page.locator('#senderNumber')).toBeVisible();
  await expect(page.locator('#bankRef')).toBeHidden();
  await page.locator('label.pm-option[data-pm="bank"]').click();
  await expect(page.locator('#bankRef')).toBeVisible();
  await expect(page.locator('#paymentTxnId')).toBeHidden();
  await expect(page.locator('#senderNumber')).toBeHidden();
  await expect(page.locator('#payDetailsTitle')).toHaveText('Bank account');
  await page.locator('label.pm-option[data-pm="nagad"]').click();
  await expect(page.locator('#bankRef')).toBeHidden();
  await expect(page.locator('#payDetailsTitle')).toHaveText('Nagad account');
});

test('the note under the account card matches the chosen method', async ({ page }) => {
  await open(page, null);
  await page.locator('label.pay-plan-option[data-plan="full"]').click();
  await expect(page.locator('#payDetailsNote')).toContainText('বিকাশ');
  await page.locator('label.pm-option[data-pm="nagad"]').click();
  await expect(page.locator('#payDetailsNote')).toContainText('নগদ');
  await page.locator('label.pm-option[data-pm="bank"]').click();
  await expect(page.locator('#payDetailsNote')).toContainText('ব্যাংক স্লিপ');
  await expect(page.locator('#payDetailsNote')).not.toContainText('TrxID');
});
