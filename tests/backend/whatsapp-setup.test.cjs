const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../apps-script/SetupStatus.gs'), 'utf8');
function pick(name) {
  const match = source.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm'));
  assert.ok(match, `missing ${name}`);
  return match[0];
}
const code = ['whatsappSetupGraphGet_', 'whatsappSetupSafeError_', 'whatsappSetupRecipient_', 'saveWhatsAppConfig_'].map(pick).join('\n');

function response(code, body) {
  return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) };
}

function setup(options = {}) {
  const store = Object.assign({}, options.initialProps || {});
  const calls = [];
  const props = {
    getProperty: (name) => store[name] || '',
    setProperty: (name, value) => { store[name] = String(value); },
    setProperties: (values) => { Object.keys(values).forEach((name) => { store[name] = String(values[name]); }); },
    deleteProperty: (name) => { delete store[name]; }
  };
  const ctx = {
    Date, JSON, String, Number, Array, Object, RegExp, encodeURIComponent,
    verifyAdminSession_: () => options.session || { ok: true, isOwner: true },
    requireOwnerAdmin_: () => options.ownerError || null,
    param_: (event, key) => event[key] || '',
    PropertiesService: { getScriptProperties: () => props },
    UrlFetchApp: { fetch: (url, request = {}) => {
      calls.push({ url, request });
      if (url.includes('/subscribed_apps')) {
        if (options.subscriptionThrows) throw new Error('subscription offline');
        return response(options.subscriptionCode || 200, options.subscriptionBody || { success: true });
      }
      if (url.includes('/phone_numbers?')) {
        return response(200, { data: [{ id: options.phoneBelongs === false ? '111111111' : '987654321' }] });
      }
      return response(200, { id: '987654321', display_phone_number: '+1 555 0100' });
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.saveWhatsAppConfig_ = saveWhatsAppConfig_;', ctx);
  const input = {
    Token: 'admin-session',
    AccessToken: 'meta-access-token-12345678901234567890',
    PhoneNumberId: '987654321',
    BusinessAccountId: '123456789',
    AppSecret: 'meta-app-secret-123456789',
    VerifyToken: 'generated-verify-token-123456',
    TestRecipient: '০১৭১২৩৪৫৬৭৮',
    TemplateName: 'order_alert',
    TemplateLanguage: 'en_US'
  };
  return { call: (overrides = {}) => ctx.saveWhatsAppConfig_(Object.assign({}, input, overrides)), store, calls };
}

test('owner can save WhatsApp credentials only after Meta validates the phone and WABA', () => {
  const h = setup();
  const result = h.call();
  assert.equal(result.ok, true);
  assert.equal(result.webhookSubscribed, true);
  assert.equal(result.phone, '+1 555 0100');
  assert.equal(h.store.WHATSAPP_ACCESS_TOKEN, 'meta-access-token-12345678901234567890');
  assert.equal(h.store.WHATSAPP_PHONE_NUMBER_ID, '987654321');
  assert.equal(h.store.WHATSAPP_BUSINESS_ACCOUNT_ID, '123456789');
  assert.equal(h.store.WHATSAPP_APP_SECRET, 'meta-app-secret-123456789');
  assert.equal(h.store.WHATSAPP_WEBHOOK_VERIFY_TOKEN, 'generated-verify-token-123456');
  assert.equal(h.store.WHATSAPP_TEST_RECIPIENT, '8801712345678');
  assert.equal(h.store.WHATSAPP_TEMPLATE_NAME, 'order_alert');
  assert.ok(h.store.WHATSAPP_WABA_SUBSCRIBED_AT);
  assert.equal(JSON.stringify(result).includes('meta-access-token-12345678901234567890'), false);
  assert.equal(JSON.stringify(result).includes('meta-app-secret-123456789'), false);
  assert.ok(h.calls.some((call) => call.url.includes('/123456789/subscribed_apps')));
});

test('WhatsApp setup refuses a phone number that is not part of the selected WABA', () => {
  const h = setup({ phoneBelongs: false });
  const result = h.call();
  assert.equal(result.error, 'PHONE_WABA_MISMATCH');
  assert.equal(h.store.WHATSAPP_ACCESS_TOKEN, undefined);
  assert.equal(h.calls.some((call) => call.url.includes('/subscribed_apps')), false);
});

test('WhatsApp setup requires an owner session and makes no Meta calls when unauthorized', () => {
  const h = setup({ session: { ok: false, error: 'NOT_LOGGED_IN' } });
  assert.equal(h.call().error, 'NOT_LOGGED_IN');
  assert.equal(h.calls.length, 0);
});

test('failed WABA subscription clears stale health while preserving validated credentials', () => {
  const h = setup({ initialProps: { WHATSAPP_WABA_SUBSCRIBED_AT: 'old-success' }, subscriptionThrows: true });
  const result = h.call();
  assert.equal(result.ok, true);
  assert.equal(result.webhookSubscribed, false);
  assert.equal(h.store.WHATSAPP_WABA_SUBSCRIBED_AT, undefined);
  assert.equal(h.store.WHATSAPP_ACCESS_TOKEN, 'meta-access-token-12345678901234567890');
});
