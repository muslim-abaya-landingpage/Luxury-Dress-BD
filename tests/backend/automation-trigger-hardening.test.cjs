'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');

function trigger(handler, eventType, sourceId) {
  return {
    getHandlerFunction: () => handler,
    getEventType: () => eventType,
    getTriggerSourceId: () => sourceId || null,
  };
}

function setup() {
  const state = { triggers: [], failCreate: false, activeSheetId: 'SHEET-A' };
  const props = {};
  const ctx = {
    console,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: {
      EventType: { CLOCK: 'CLOCK', ON_EDIT: 'ON_EDIT' },
      getProjectTriggers: () => state.triggers.slice(),
      deleteTrigger: item => {
        const index = state.triggers.indexOf(item);
        if (index >= 0) state.triggers.splice(index, 1);
      },
      newTrigger: handler => {
        const builder = {
          handler,
          eventType: '',
          sourceId: null,
          timeBased() { builder.eventType = 'CLOCK'; return builder; },
          everyMinutes() { return builder; },
          forSpreadsheet(id) { builder.sourceId = id; return builder; },
          onEdit() { builder.eventType = 'ON_EDIT'; return builder; },
          create() {
            if (state.failCreate) throw new Error('Google trigger creation failed');
            const created = trigger(builder.handler, builder.eventType, builder.sourceId);
            state.triggers.push(created);
            return created;
          },
        };
        return builder;
      },
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => (key in props ? props[key] : null),
      setProperty: (key, value) => { props[key] = String(value); },
      deleteProperty: key => { delete props[key]; },
    }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => state.activeSheetId ? { getId: () => state.activeSheetId } : null,
      openById: id => ({ getId: () => id }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return { ctx, state, props };
}

function descriptions(state) {
  return state.triggers.map(t => [t.getHandlerFunction(), t.getEventType(), t.getTriggerSourceId()]);
}

test('Steadfast status-sync setup is idempotent and removes duplicates/wrong event types', () => {
  const env = setup();
  env.state.triggers.push(
    trigger('steadfastStatusSyncTriggerHandler', 'ON_EDIT', 'SHEET-A'),
    trigger('steadfastStatusSyncTriggerHandler', 'CLOCK', null),
    trigger('steadfastStatusSyncTriggerHandler', 'CLOCK', null),
  );
  env.ctx.setupSteadfastStatusSyncTriggerInternal_();
  env.ctx.setupSteadfastStatusSyncTriggerInternal_();
  assert.deepEqual(descriptions(env.state), [['steadfastStatusSyncTriggerHandler', 'CLOCK', null]]);
  assert.equal(env.ctx.hasSteadfastStatusSyncTrigger_(), true);
});

test('Steadfast setup keeps the prior trigger when Google rejects a replacement', () => {
  const env = setup();
  const stale = trigger('steadfastStatusSyncTriggerHandler', 'ON_EDIT', 'SHEET-A');
  env.state.triggers.push(stale);
  env.state.failCreate = true;
  assert.throws(() => env.ctx.setupSteadfastStatusSyncTriggerInternal_(), /Google trigger creation failed/);
  assert.deepEqual(env.state.triggers, [stale]);
});

test('auto-courier trigger is idempotent and bound to the current spreadsheet', () => {
  const env = setup();
  env.state.triggers.push(
    trigger('autoCourierOnEditTrigger', 'ON_EDIT', 'SHEET-B'),
    trigger('autoCourierOnEditTrigger', 'CLOCK', null),
  );
  env.ctx.setupAutoCourierEditTriggerInternal_();
  env.ctx.setupAutoCourierEditTriggerInternal_();
  assert.deepEqual(descriptions(env.state), [['autoCourierOnEditTrigger', 'ON_EDIT', 'SHEET-A']]);
  assert.equal(env.ctx.hasAutoCourierTrigger_(), true);
});

test('failed auto-courier trigger replacement does not remove the existing trigger', () => {
  const env = setup();
  const stale = trigger('autoCourierOnEditTrigger', 'ON_EDIT', 'SHEET-B');
  env.state.triggers.push(stale);
  env.state.failCreate = true;
  assert.throws(() => env.ctx.setupAutoCourierEditTriggerInternal_(), /Google trigger creation failed/);
  assert.deepEqual(env.state.triggers, [stale]);
  assert.equal(env.ctx.hasAutoCourierTrigger_(), false, 'status check rejects triggers bound to another spreadsheet');
});

test('self-heal respects the courier mode switch and records Steadfast setup errors', () => {
  const env = setup();
  env.props.AUTO_COURIER_ON = 'false';
  env.props.AUTO_COURIER_MODE = 'confirmed';
  env.ctx.selfHealAutoCourierSetup_();
  assert.equal(env.state.triggers.length, 0, 'disabled courier setup must not recreate its trigger');

  env.props.STEADFAST_STATUS_SYNC_ON = 'true';
  env.state.failCreate = true;
  env.ctx.selfHealSteadfastStatusSyncTrigger_();
  assert.match(env.props.STEADFAST_STATUS_TRIGGER_LAST_ERROR, /Google trigger creation failed/);
});

test('courier edit handler ignores events from a spreadsheet other than the configured order source', () => {
  const env = setup();
  env.props.ONLINE_ORDER_SHEET_ID = 'SHEET-A';
  let rangeReads = 0;
  env.ctx.autoCourierOnEditTrigger({
    source: { getId: () => 'SHEET-B' },
    range: { getSheet: () => { rangeReads++; throw new Error('must not inspect a foreign sheet'); } },
  });
  assert.equal(rangeReads, 0);
});
