const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../apps-script/OrderSync.gs'), 'utf8');

function fakeSheet(values) {
  const sheet = {
    values: values.map(r => r.slice()),
    writes: 0,
    getDataRange: () => ({ getValues: () => sheet.values.map(r => r.slice()) }),
    getMaxColumns: () => Math.max(1, ...sheet.values.map(r => r.length)),
    getMaxRows: () => Math.max(1000, sheet.values.length),
    getLastRow: () => sheet.values.length,
    insertColumnsAfter() {}, insertRowsAfter() {}, clearContents() { sheet.values = []; },
    setFrozenRows() {}, autoResizeColumns() {},
    getRange(row, col, numRows, numCols) {
      return {
        setValues(rows) {
          sheet.writes++;
          rows.forEach((r, i) => { sheet.values[row - 1 + i] = r.slice(); });
          return this;
        },
        setFontWeight() { return this; },
        setNumberFormat() { return this; },
      };
    },
  };
  return sheet;
}

function setup(sourceRows, mirrorRows, options = {}) {
  const header = ['Time', 'Name', 'মোবাইল নম্বর', 'Qty', 'Ship', 'Addr', 'Product', 'Size', 'Total', 'অর্ডার আইডি', 'Status'];
  const src = fakeSheet([header, ...sourceRows]);
  const mirror = fakeSheet(mirrorRows ? [header, ...mirrorRows] : []);
  const props = {};
  const alerts = [];
  const triggerState = { items: [], failCreate: false };
  const sleepDurations = [];
  let openByIdCalls = 0;
  let openByIdFailures = Number(options.openByIdFailures || 0);
  triggerState.make = (handler, eventType) => ({ getHandlerFunction: () => handler, getEventType: () => eventType });
  const sandbox = {
    console: { log() {}, error() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
    ScriptApp: {
      EventType: { CLOCK: 'CLOCK', ON_EDIT: 'ON_EDIT' },
      getProjectTriggers: () => triggerState.items.slice(),
      deleteTrigger: trigger => { const i = triggerState.items.indexOf(trigger); if (i >= 0) triggerState.items.splice(i, 1); },
      newTrigger: handler => {
        const builder = {
          timeBased() { builder.eventType = 'CLOCK'; return builder; },
          everyMinutes() { return builder; },
          create() {
            if (triggerState.failCreate) throw new Error('trigger service unavailable');
            const trigger = triggerState.make(handler, builder.eventType);
            triggerState.items.push(trigger);
            return trigger;
          },
        };
        return builder;
      },
    },
    Utilities: { sleep: ms => sleepDurations.push(ms) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { if (String(v).length > 9 * 1024) throw new Error('Argument too large'); props[k] = String(v); },
    }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getId: () => 'SRC', getSheetByName: n => (n === 'Online Order' ? src : null) }),
      openById: () => {
        openByIdCalls++;
        if (options.openByIdErrors && options.openByIdErrors.length) throw new Error(options.openByIdErrors.shift());
        if (openByIdFailures > 0) {
          openByIdFailures--;
          throw new Error(options.openByIdError || 'Service Spreadsheets failed while accessing document with id MIRROR');
        }
        return { getId: () => 'MIRROR', getName: () => 'Mirror', getSheetByName: n => (n === 'OrderSync' ? mirror : null), insertSheet: () => fakeSheet([]) };
      },
    },
    MailApp: { sendEmail: m => alerts.push(m.subject) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200 }) },
    getAdminNotifyEmails_: () => ['owner@example.com'],
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { sandbox, src, mirror, props, alerts, triggerState, sleepDurations, get openByIdCalls() { return openByIdCalls; } };
}

const order = i => ['t', 'C' + i, '017', 1, 80, 'a', 'p', '', 500, 'MA-' + i, 'Pending'];

test('first fill copies all orders in one write and sends no alerts', () => {
  const env = setup(Array.from({ length: 900 }, (_, i) => order(i)), null);
  const result = env.sandbox.runOrderSyncNow();
  assert.equal(result.added, 900);
  assert.equal(result.initialFill, true);
  assert.equal(env.alerts.length, 0);
  assert.equal(env.mirror.values.length, 901);
  assert.ok(env.mirror.writes <= 3, `expected batched writes, got ${env.mirror.writes}`);
});

test('OrderSync retries transient spreadsheet failures with backoff and logs recovered runs separately', () => {
  const env = setup([order(1)], null, {
    openByIdErrors: [
      'Service Spreadsheets failed while accessing document with id MIRROR',
      "We're sorry, a server error occurred. Please wait a bit and try again.",
    ],
  });
  const logs = [];
  env.sandbox.recordAutomationLog_ = (...args) => logs.push(args);

  const result = env.sandbox.runOrderSyncNow();
  assert.equal(result.ok, true);
  assert.equal(result.retryAttempts, 2);
  assert.equal(result.recoveredFromTransientError, true);
  assert.equal(env.openByIdCalls, 3);
  assert.deepEqual(env.sleepDurations, [3000, 10000]);
  assert.equal(env.mirror.values.length, 2);
  assert.equal(logs.filter(row => row[0] === 'SYNC' && row[1] === true).length, 1);
  assert.equal(logs.filter(row => row[0] === 'SYNC_RETRY' && row[1] === true).length, 1);
  assert.equal(logs.some(row => row[0] === 'SYNC' && row[1] === false), false);
});

test('OrderSync does not retry permanent permission errors', () => {
  const env = setup([order(1)], null, {
    openByIdFailures: 3,
    openByIdError: 'Permission denied for spreadsheet',
  });
  assert.throws(() => env.sandbox.runOrderSyncNow(), /Permission denied/);
  assert.equal(env.openByIdCalls, 1);
  assert.deepEqual(env.sleepDurations, []);
});

test('OrderSync logs one unresolved SYNC error after all transient attempts fail', () => {
  const env = setup([order(1)], null, {
    openByIdFailures: 4,
    openByIdError: 'server error occurred; please try again',
  });
  const logs = [];
  env.sandbox.recordAutomationLog_ = (...args) => logs.push(args);

  env.sandbox.orderSyncTriggerHandler();
  assert.equal(env.openByIdCalls, 4);
  assert.deepEqual(env.sleepDurations, [3000, 10000, 20000]);
  assert.equal(logs.filter(row => row[0] === 'SYNC' && row[1] === false).length, 1);
  assert.equal(JSON.parse(env.props.ORDERSYNC_LAST_TRIGGER_RESULT).ok, false);
});

test('later runs alert only genuinely new orders and update existing rows in place', () => {
  const existing = Array.from({ length: 50 }, (_, i) => order(i));
  const changed = existing.map(r => r.slice());
  changed[3][10] = 'Shipped';
  const env = setup([...changed, order(50), order(51)], existing);
  const result = env.sandbox.runOrderSyncNow();
  assert.equal(result.added, 2);
  assert.equal(result.updated, 50);
  assert.deepEqual(env.alerts, ['নতুন অর্ডার — MA-50', 'নতুন অর্ডার — MA-51']);
  assert.equal(env.mirror.values[4][10], 'Shipped');
});

test('a burst of new orders is capped at 10 alerts per run', () => {
  const existing = [order(0)];
  const env = setup([order(0), ...Array.from({ length: 25 }, (_, i) => order(100 + i))], existing);
  env.sandbox.runOrderSyncNow();
  assert.equal(env.alerts.length, 10);
});

test('alerted-order log stays under the 9 KB script-property limit', () => {
  const env = setup([], null);
  for (let i = 0; i < 1000; i++) env.sandbox.sendNewOrderAlertOnce_('MA-20261020-' + i, 'x');
  assert.equal(env.alerts.length, 1000);
  assert.ok(env.props.ORDERSYNC_ALERTED_ORDER_IDS.length < 9 * 1024);
  env.sandbox.sendNewOrderAlertOnce_('MA-20261020-999', 'x');
  assert.equal(env.alerts.length, 1000, 'recent order must not be alerted twice');
});

test('a failing WhatsApp copy keeps retrying on later runs even after email/Telegram already delivered and marked the order alerted', () => {
  const env = setup([], null);
  let waAttempts = 0;
  env.sandbox.waAssistantSendNewOrderAlert_ = () => { waAttempts++; return false; };
  env.sandbox.sendNewOrderAlertOnce_('MA-RETRY-1', 'নতুন অর্ডার');
  assert.equal(env.alerts.length, 1, 'email/Telegram should have delivered and marked the order alerted');
  assert.equal(waAttempts, 1);

  // Same order again on a later run: email/Telegram must not re-fire, but the still-failing
  // WhatsApp copy must be retried rather than silently skipped forever.
  env.sandbox.sendNewOrderAlertOnce_('MA-RETRY-1', 'নতুন অর্ডার');
  assert.equal(env.alerts.length, 1, 'email/Telegram must not fire twice for the same order');
  assert.equal(waAttempts, 2, 'WhatsApp must keep retrying while it keeps failing');

  // Once WhatsApp finally succeeds, it must stop retrying too.
  env.sandbox.waAssistantSendNewOrderAlert_ = () => { waAttempts++; return true; };
  env.sandbox.sendNewOrderAlertOnce_('MA-RETRY-1', 'নতুন অর্ডার');
  assert.equal(waAttempts, 3);
  env.sandbox.sendNewOrderAlertOnce_('MA-RETRY-1', 'নতুন অর্ডার');
  assert.equal(waAttempts, 3, 'a once-successful WhatsApp send must not be retried again');
});

test('in-cell images are mirrored as their URL instead of crashing setValues', () => {
  const img = { toBuilder() {}, getUrl: () => 'https://example.com/a.jpg', getContentUrl: () => 'x' };
  const noUrl = { toBuilder() {}, getUrl: () => null, getContentUrl: () => null };
  const row = order(1); row[8] = img; row[9] = 'MA-1'; row[7] = noUrl;
  const env = setup([row], null);
  env.sandbox.runOrderSyncNow();
  assert.equal(env.mirror.values[1][8], 'https://example.com/a.jpg');
  assert.equal(env.mirror.values[1][7], '[image]');
  const d = new Date(2026, 0, 1);
  assert.equal(env.sandbox.mirrorSafeValue_(d), d);
});

test('phone columns keep the leading 0 in the mirror', () => {
  const row = order(1); row[2] = '01971642683';
  const lost = order(2); lost[2] = 1722397670;
  const env = setup([row, lost], null);
  env.sandbox.runOrderSyncNow();
  assert.equal(env.mirror.values[1][2], '01971642683');
  assert.equal(env.mirror.values[2][2], '01722397670');
  assert.equal(env.sandbox.mirrorPhoneText_('12345'), '12345', 'non-mobile values are left as they are');
});

test('OrderSync trigger setup is idempotent and removes duplicate triggers', () => {
  const env = setup([], null);
  env.sandbox.setupOrderSyncTrigger();
  env.sandbox.setupOrderSyncTrigger();
  assert.equal(env.triggerState.items.length, 1);
  assert.equal(env.sandbox.hasOrderSyncTrigger_(), true);
  env.triggerState.items.push(env.triggerState.make('orderSyncTriggerHandler', 'CLOCK'));
  env.sandbox.setupOrderSyncTrigger();
  assert.equal(env.triggerState.items.length, 1);
});

test('OrderSync repairs wrong-type triggers and preserves existing trigger if replacement fails', () => {
  const env = setup([], null);
  const wrong = env.triggerState.make('orderSyncTriggerHandler', 'ON_EDIT');
  env.triggerState.items.push(wrong);
  env.sandbox.setupOrderSyncTrigger();
  assert.equal(env.triggerState.items.length, 1);
  assert.equal(env.triggerState.items[0].getEventType(), 'CLOCK');

  const stale = env.triggerState.make('orderSyncTriggerHandler', 'ON_EDIT');
  env.triggerState.items.splice(0, 1, stale);
  env.triggerState.failCreate = true;
  assert.throws(() => env.sandbox.setupOrderSyncTrigger(), /trigger service unavailable/);
  assert.deepEqual(env.triggerState.items, [stale]);
});
