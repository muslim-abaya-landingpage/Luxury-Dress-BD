'use strict';
// Meta inbox auto-labels (apps-script/MessengerLabels.gs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '../../apps-script/MessengerLabels.gs'), 'utf8');

function setup(opts = {}) {
  const props = Object.assign({}, opts.props || {});
  const calls = [];
  const existing = opts.existing || [];
  const cache = {};
  const sleeps = [];
  const ctx = {
    JSON, String, Number, Object, Date, encodeURIComponent,
    WA_CHANNEL_ID_: 'WA', MSGR_CONFIRMED_STATUS: 'অর্ডার কনফার্ম', MSGR_DELIVERED_STATUS: 'ডেলিভারি হয়েছে',
    msgrPageToken_: (p) => (p === 'P1' ? 'tok' : ''),
    recordAutomationLog_: () => {},
    Utilities: { sleep: (ms) => sleeps.push(ms) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: (k) => { delete props[k]; },
    }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; } }) },
    UrlFetchApp: { fetch: (url, o = {}) => {
      const method = o.method || 'get';
      calls.push({ url, method, payload: o.payload ? JSON.parse(o.payload) : null });
      if (opts.respond) {
        const custom = opts.respond({ url, method, payload: o.payload ? JSON.parse(o.payload) : null }, calls.length);
        if (custom) return custom;
      }
      if (opts.fail && opts.fail(url, method)) return { getResponseCode: () => 400, getContentText: () => JSON.stringify({ error: { code: 10, message: 'Page Contact Terms not accepted' } }) };
      if (/custom_labels\?/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: existing }) };
      if (/custom_labels$/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ id: 'L-' + calls.length }) };
      return { getResponseCode: () => 200, getContentText: () => '{"success":true}' };
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, props, calls, cache, sleeps };
}

function response(code, body = '{}') {
  return { getResponseCode: () => code, getContentText: () => body };
}

test('creates the label once, then puts it on the chat', () => {
  const h = setup();
  const r = h.ctx.msgrLabelComplaint_('P1', 'U1');
  assert.equal(r.ok, true);
  const create = h.calls.find((c) => c.method === 'post' && /custom_labels$/.test(c.url));
  assert.equal(create.payload.page_label_name, 'কমপ্লেইন');
  const put = h.calls[h.calls.length - 1];
  assert.match(put.url, /\/L-\d+\/label$/);
  assert.deepEqual(put.payload, { user: 'U1' });
  assert.ok(h.props.MSGR_LABEL_P1_complaint);
  const n = h.calls.length;
  h.ctx.msgrLabelComplaint_('P1', 'U2');
  assert.equal(h.calls.filter((c) => /custom_labels/.test(c.url)).length, 2, 'no second list/create for the same Page');
  assert.equal(h.calls.length, n + 1);
});

test('reuses a label the Page already has with the same name', () => {
  const h = setup({ existing: [{ id: '777', page_label_name: 'অসম্পূর্ণ' }] });
  h.ctx.msgrLabelIncomplete_('P1', 'U1');
  assert.equal(h.calls.some((c) => c.method === 'post' && /custom_labels$/.test(c.url)), false);
  assert.match(h.calls[h.calls.length - 1].url, /\/777\/label$/);
});

test('retries a transient Graph API response once and caches only after success', () => {
  let attempts = 0;
  const h = setup({
    props: { MSGR_LABEL_P1_complaint: 'L1' },
    respond: ({ url }) => {
      if (!/\/L1\/label/.test(url)) return null;
      attempts++;
      return response(attempts === 1 ? 503 : 200, attempts === 1 ? '{"error":{"code":1,"message":"temporary"}}' : '{"success":true}');
    },
  });
  const r = h.ctx.msgrLabelComplaint_('P1', 'U1');
  assert.equal(r.ok, true);
  assert.equal(attempts, 2);
  assert.deepEqual(h.sleeps, [250]);
  assert.equal(h.cache.msgr_lbl_P1_U1_complaint, '1');
});

test('retries a transient network exception but does not retry permanent API errors', () => {
  let attempts = 0;
  const h = setup({
    props: { MSGR_LABEL_P1_order: 'L1' },
    respond: ({ url }) => {
      if (!/\/L1\/label/.test(url)) return null;
      attempts++;
      if (attempts === 1) throw new Error('temporary network error');
      return response(200, '{"success":true}');
    },
  });
  assert.equal(h.ctx.msgrLabelOrder_('P1', 'U1').ok, true);
  assert.equal(attempts, 2);
  assert.deepEqual(h.sleeps, [250]);

  let permanentAttempts = 0;
  const permanent = setup({
    props: { MSGR_LABEL_P1_complaint: 'L2' },
    respond: ({ url }) => {
      if (!/\/L2\/label/.test(url)) return null;
      permanentAttempts++;
      return response(400, '{"error":{"code":10,"message":"permission denied"}}');
    },
  });
  assert.equal(permanent.ctx.msgrLabelComplaint_('P1', 'U2').ok, false);
  assert.equal(permanentAttempts, 1);
  assert.deepEqual(permanent.sleeps, []);
});

test('an order label also removes the incomplete label, and blocks it afterwards', () => {
  const h = setup({ props: { MSGR_LABEL_P1_order: 'O', MSGR_LABEL_P1_incomplete: 'I' } });
  h.ctx.msgrLabelOrder_('P1', 'U1');
  assert.deepEqual(h.calls.map((c) => [c.method, c.url.replace(/^.*v25\.0\//, '')]), [['post', 'O/label'], ['delete', 'I/label?user=U1']]);
  h.calls.length = 0;
  h.ctx.msgrLabelIncomplete_('P1', 'U1');
  assert.equal(h.calls.length, 0);
});

test('inbox status maps to labels; other statuses do nothing', () => {
  const h = setup({ props: { MSGR_LABEL_P1_order: 'O', MSGR_LABEL_P1_incomplete: 'I' } });
  assert.equal(h.ctx.msgrLabelForStatus_('P1', 'U1', 'দাম জিজ্ঞেস').ok, true);
  assert.equal(h.ctx.msgrLabelForStatus_('P1', 'U1', 'নতুন').skipped, true);
  assert.equal(h.ctx.msgrLabelForStatus_('P1', 'U9', 'ডেলিভারি হয়েছে').ok, true);
});

test('skips WhatsApp, missing token and the off switch; failures are recorded, never thrown', () => {
  let h = setup();
  assert.equal(h.ctx.msgrLabelComplaint_('WA', 'x').skipped, true);
  assert.equal(h.ctx.msgrLabelComplaint_('P2', 'x').error, 'NO_PAGE_TOKEN');
  h = setup({ props: { MSGR_AUTO_LABELS: 'off' } });
  assert.equal(h.ctx.msgrLabelComplaint_('P1', 'x').skipped, true);
  assert.equal(h.calls.length, 0);
  h = setup({ fail: (url, m) => m === 'post' && /custom_labels$/.test(url) });
  const r = h.ctx.msgrLabelComplaint_('P1', 'x');
  assert.equal(r.ok, false);
  assert.match(h.props.MSGR_LABEL_LAST_ERROR, /Page Contact Terms/);
  assert.equal(JSON.stringify(h.props).includes('tok'), false);
});

// Meta's "#100 Unsupported request - method type: post" on one chat.
const REFUSED = '{"error":{"code":100,"message":"Unsupported request - method type: post"}}';
function refusing(opts = {}) {
  const h = setup({
    props: { MSGR_LABEL_P1_incomplete: 'OLD' },
    existing: [{ id: opts.freshId || 'OLD', page_label_name: 'অসম্পূর্ণ' }],
    respond: ({ url, method }) => {
      if (/\/OLD\/label/.test(url) && method !== 'get') return response(400, REFUSED);
      if (/\/U\d+\/custom_labels\?/.test(url)) return response(200, JSON.stringify({ data: opts.onChat || [] }));
      return null;
    },
  });
  h.logs = [];
  h.ctx.recordAutomationLog_ = (type, ok, a, u, message) => h.logs.push({ type, ok, message });
  return h;
}

test('a refusal is a success when the label is on the chat anyway', () => {
  const h = refusing({ onChat: [{ id: 'OLD', page_label_name: 'অসম্পূর্ণ' }] });
  assert.equal(h.ctx.msgrLabelIncomplete_('P1', 'U1').ok, true);
  assert.equal(h.logs.length, 0);
  assert.equal(h.cache.msgr_lbl_P1_U1_incomplete, '1');
});

test('a label deleted and remade in Business Suite: finds the new id and retries at once', () => {
  const h = refusing({ freshId: 'NEW' });
  assert.equal(h.ctx.msgrLabelIncomplete_('P1', 'U1').ok, true);
  assert.equal(h.props.MSGR_LABEL_P1_incomplete, 'NEW');
  assert.match(h.calls[h.calls.length - 1].url, /\/NEW\/label$/);
  assert.equal(h.logs.length, 0);
});

test('one refused chat is skipped without an ERROR and not asked again', () => {
  const h = refusing();
  assert.equal(h.ctx.msgrLabelIncomplete_('P1', 'U1').ok, false);
  assert.deepEqual(h.logs.map((l) => l.ok), [true]);
  assert.match(h.props.MSGR_LABEL_LAST_ERROR, /Unsupported request/);
  const n = h.calls.length;
  assert.equal(h.ctx.msgrLabelIncomplete_('P1', 'U1').ok, false);
  assert.equal(h.calls.length, n);
});

test('five refused chats in a row is a real fault: ERROR; a success resets the count', () => {
  const h = refusing();
  for (let i = 1; i <= 4; i++) h.ctx.msgrLabelIncomplete_('P1', 'U' + i);
  assert.equal(h.logs.some((l) => !l.ok), false);
  h.ctx.msgrLabelComplaint_('P1', 'U50');
  for (let i = 5; i <= 8; i++) h.ctx.msgrLabelIncomplete_('P1', 'U' + i);
  assert.equal(h.logs.some((l) => !l.ok), false);
  h.ctx.msgrLabelIncomplete_('P1', 'U9');
  assert.equal(h.logs.filter((l) => !l.ok).length, 1);
});

test('permission errors still raise an ERROR at once', () => {
  const h = setup({ props: { MSGR_LABEL_P1_complaint: 'L' },
    respond: () => response(400, '{"error":{"code":10,"message":"permission denied"}}') });
  const logs = [];
  h.ctx.recordAutomationLog_ = (type, ok) => logs.push(ok);
  h.ctx.msgrLabelComplaint_('P1', 'U1');
  assert.deepEqual(logs, [false]);
});
