import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeOrderSettings, resolvePaymentPlan, publicPaymentSettings } from '../../cloudflare-worker/worker.js';

test('order settings apply safe defaults and preserve explicit switches', () => {
  assert.deepEqual(sanitizeOrderSettings({}), {
    mobileVerification: false, confirmationSms: false, locationFields: true,
    vpnProtection: true, duplicateBlock: true, duplicateWindowMinutes: 10,
    courierProtection: true, courierSuccessRatio: 50,
    codAllowed: true, advanceDelivery: true, advancePercentEnabled: true, advancePercent: 30, advanceFull: true
  });
  const settings = sanitizeOrderSettings({
    mobileVerification: false, confirmationSms: true, locationFields: false,
    vpnProtection: false, duplicateBlock: false, duplicateWindowMinutes: 45,
    courierProtection: false, courierSuccessRatio: 72
  });
  assert.equal(settings.mobileVerification, false);
  assert.equal(sanitizeOrderSettings({ mobileVerification: true }).mobileVerification, true);
  assert.equal(settings.confirmationSms, true);
  assert.equal(settings.locationFields, false);
  assert.equal(settings.vpnProtection, false);
  assert.equal(settings.duplicateBlock, false);
  assert.equal(settings.duplicateWindowMinutes, 45);
  assert.equal(settings.courierProtection, false);
  assert.equal(settings.courierSuccessRatio, 72);
});

test('order settings reject unsafe time and success ratio values', () => {
  assert.equal(sanitizeOrderSettings({ duplicateWindowMinutes: 0 }), null);
  assert.equal(sanitizeOrderSettings({ duplicateWindowMinutes: 1441 }), null);
  assert.equal(sanitizeOrderSettings({ duplicateWindowMinutes: 1.5 }), null);
  assert.equal(sanitizeOrderSettings({ courierSuccessRatio: -1 }), null);
  assert.equal(sanitizeOrderSettings({ courierSuccessRatio: 101 }), null);
  assert.equal(sanitizeOrderSettings({ courierSuccessRatio: 50.5 }), null);
});

test('advance payment settings: percent 5-90 and at least one plan on', () => {
  assert.equal(sanitizeOrderSettings({ advancePercent: 4 }), null);
  assert.equal(sanitizeOrderSettings({ advancePercent: 91 }), null);
  assert.equal(sanitizeOrderSettings({ advancePercent: 12.5 }), null);
  assert.equal(sanitizeOrderSettings({ codAllowed: false, advanceDelivery: false, advancePercentEnabled: false, advanceFull: false }), null);
  const s = sanitizeOrderSettings({ codAllowed: false, advancePercent: 40 });
  assert.equal(s.codAllowed, false);
  assert.equal(s.advancePercent, 40);
  assert.deepEqual(publicPaymentSettings(s), { codAllowed: false, advanceDelivery: true, advancePercentEnabled: true, advancePercent: 40, advanceFull: true });
});

test('payment plan check: switched-off plans are refused, plan-less COD forms still pass', () => {
  const all = sanitizeOrderSettings({});
  assert.equal(resolvePaymentPlan(all, 'percent', 'bKash'), 'percent');
  assert.equal(resolvePaymentPlan(all, 'DELIVERY', 'Nagad'), 'delivery');
  const noCod = sanitizeOrderSettings({ codAllowed: false, advanceFull: false });
  assert.equal(resolvePaymentPlan(noCod, 'cod', 'Cash On Delivery'), '');
  assert.equal(resolvePaymentPlan(noCod, 'full', 'bKash'), '');
  // Quick-order popup and landing pages send no plan: never blocked by the switches.
  assert.equal(resolvePaymentPlan(noCod, '', 'Cash On Delivery'), 'cod');
  assert.equal(resolvePaymentPlan(noCod, 'Full payment advance', 'bKash'), 'full');
});
