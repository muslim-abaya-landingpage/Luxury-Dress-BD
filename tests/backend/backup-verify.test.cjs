// The safety backup is checked against a sheet that customers keep writing to. A message or order that
// arrives while the check runs must not fail a good copy; a copy that really lost data must still fail.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../apps-script', f), 'utf8');
const CODE = read('Code.gs'), SYNC = read('OrderSync.gs');
const BACKUP = CODE.slice(CODE.indexOf('function runSafetyBackupNow() {'), CODE.indexOf('function runSafetyBackupNowFromMenu()'));

// tabs: { name: rows }. hooks.beforeCopy / afterCopy change the live sheet; hooks.damage changes the copy.
function setup(tabs, hooks = {}) {
  const live = { ...tabs }, props = {}, state = { copies: 0, released: 0, live, props };
  const tab = (store, name) => ({ getName: () => name, getLastRow: () => store[name], getLastColumn: () => 26 });
  const book = (store, id) => ({ getId: () => id, getUrl: () => 'u/' + id,
    getSheets: () => Object.keys(store).map((n) => tab(store, n)),
    getSheetByName: (n) => (n in store ? tab(store, n) : null) });
  const src = { ...book(live, 'source'), copy: () => {
    const n = ++state.copies;
    if (hooks.beforeCopy) hooks.beforeCopy(live, n);
    if (hooks.copyThrows && hooks.copyThrows(n)) throw new Error('Service Spreadsheets failed');
    const snap = { ...live };
    if (hooks.damage) hooks.damage(snap, n);
    if (hooks.afterCopy) hooks.afterCopy(live, n);
    return book(snap, 'backup-' + n);
  } };
  const box = { console: { log() {} }, Date, JSON, Math, Error, String,
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock: () => state.released++ }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => src },
    Utilities: { formatDate: () => '2027-01-01 02-24-09', sleep() {} },
    PropertiesService: { getScriptProperties: () => ({ setProperties: (p) => Object.assign(props, p) }) } };
  vm.createContext(box); vm.runInContext(BACKUP, box);
  return { run: () => box.runSafetyBackupNow(), state };
}

test('1 Jan 2027: Messenger rows arriving after the copy do not fail the backup', () => {
  const b = setup({ 'Online Order': 60, MessengerMessages: 2734 }, { afterCopy: (l) => { l.MessengerMessages += 2; } });
  assert.equal(b.run().ok, true);
  assert.equal(b.state.copies, 1);
  assert.equal(b.state.props.SAFETY_BACKUP_SPREADSHEET_ID, 'backup-1');
  assert.equal(b.state.released, 1);
});

test('rows added or removed, and tabs created or deleted, around the copy are fine', () => {
  assert.equal(setup({ A: 10 }, { beforeCopy: (l) => { l.A += 1; }, afterCopy: (l) => { l.A += 3; } }).run().ok, true);
  assert.equal(setup({ Sessions: 50 }, { afterCopy: (l) => { l.Sessions -= 4; } }).run().ok, true);
  assert.equal(setup({ A: 10 }, { afterCopy: (l) => { l['Customer Rules'] = 1; } }).run().ok, true);
  assert.equal(setup({ A: 10, Old: 5 }, { beforeCopy: (l) => { delete l.Old; } }).run().ok, true);
});

test('a copy that lost rows or a tab fails, names the tab, and keeps the last good backup', () => {
  const lost = setup({ A: 10, 'Online Order': 60 }, { damage: (s) => { s['Online Order'] = 40; } });
  assert.throws(lost.run, /BACKUP_VERIFICATION_FAILED.*Online Order/);
  const gone = setup({ A: 10, 'Online Order': 60 }, { damage: (s) => { delete s['Online Order']; }, afterCopy: (l) => { l['Online Order'] += 1; } });
  assert.throws(gone.run, /BACKUP_VERIFICATION_FAILED.*Online Order/);
  assert.deepEqual(lost.state.props, {}); assert.deepEqual(gone.state.props, {});
  assert.equal(lost.state.released, 1);
});

test('a bad copy or a short Google outage is retried once with a fresh copy', () => {
  const bad = setup({ A: 10 }, { damage: (s, n) => { if (n === 1) s.A = 3; } });
  assert.equal(bad.run().ok, true); assert.equal(bad.state.props.SAFETY_BACKUP_SPREADSHEET_ID, 'backup-2');
  assert.equal(setup({ A: 10 }, { copyThrows: (n) => n === 1 }).run().ok, true);
  const down = setup({ A: 10 }, { copyThrows: () => true });
  assert.throws(down.run, /Service Spreadsheets failed/); assert.equal(down.state.copies, 2); assert.equal(down.state.released, 1);
});

const grab = (name) => SYNC.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'))[0];
const now = Date.parse('2027-01-01T21:50:00Z');
const at = (min) => new Date(now - min * 60000);
const head = ['Timestamp', 'Type', 'Status', 'Added', 'Updated', 'Message'];

test('daily check: a failed backup that a later backup replaced passes; an unreplaced one fails', () => {
  const c = { Date, String, Math }; vm.runInNewContext(grab('summarizeAutomationHealth_'), c);
  const sync = [at(5), 'SYNC', 'OK'], f = (rows) => c.summarizeAutomationHealth_([head, ...rows, sync], now - 864e5, now);
  const ok = f([[at(600), 'BACKUP', 'ERROR'], [at(500), 'BACKUP', 'OK']]);
  assert.equal(ok.ok, true); assert.equal(ok.backupError, 1);
  assert.equal(f([[at(600), 'BACKUP', 'OK'], [at(500), 'BACKUP', 'ERROR']]).ok, false);
});

test('error alert: only problems that are still open are sent', () => {
  const run = (rows) => {
    const sent = [], logs = [];
    const c = { Date, String, JSON, getOrderSyncMirror_() {}, parseAutomationLogDate_: (v) => v, Utilities: { formatDate: (d) => d.toISOString() },
      getOrCreateAutomationLogSheet_: () => ({ getDataRange: () => ({ getValues: () => [head, ...rows] }) }),
      sendAdminAndTelegramNotification_: (s, m) => { sent.push(m); return { email: true }; }, recordAutomationLog_: (...a) => logs.push(a) };
    vm.runInNewContext(grab('scanAndAlertAutomationErrors'), c);
    return { r: c.scanAndAlertAutomationErrors(), sent };
  };
  const row = (m, type, st, msg = '') => [at(m), type, st, 0, 0, msg];
  const healed = run([row(1400, 'BACKUP', 'ERROR', 'x'), row(1390, 'VERIFY', 'ERROR'), row(1300, 'BACKUP', 'OK'), row(900, 'SYNC', 'ERROR'), row(885, 'SYNC', 'OK'), row(1, 'VERIFY', 'OK')]);
  assert.equal(healed.r.errorCount, 0); assert.equal(healed.sent.length, 0);
  const open = run([row(300, 'BACKUP', 'OK'), row(90, 'BACKUP', 'ERROR', 'BACKUP_VERIFICATION_FAILED'), row(1, 'VERIFY', 'ERROR')]);
  assert.equal(open.r.errorCount, 2); assert.match(open.sent[0], /BACKUP_VERIFICATION_FAILED/);
  // Other types are single events, not a state: a later success does not undo them.
  assert.equal(run([row(90, 'CHAT_ORDER', 'ERROR', 'lost'), row(50, 'CHAT_ORDER', 'OK')]).r.errorCount, 1);
});
