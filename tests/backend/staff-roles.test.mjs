// Custom staff roles: a staff account with a role may only make the requests its permissions allow,
// on Apps Script (staffRoleGate_ via verifyAdminSession_), on the fast edge copy, in Pages functions
// and in the Worker. Staff without a role, and the owner, keep their old access.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCore } from '../../functions/_lib/gs-core.js';
import { buildEnv } from '../../functions/_lib/sheets-shim.js';
import { staffRoleRefusal, verifyAdminSession } from '../../functions/_lib/admin-verify.js';
import { verifyAdminToken } from '../../cloudflare-worker/worker.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FUTURE = new Date(Date.UTC(2100, 0, 1));

function core(roleRows) {
  const sessions = [['Token', 'Email', 'Phone', 'Name', 'CreatedAt', 'ExpiresAt', 'Role'],
    ['tok-owner', 'owner@example.com', '01700000000', 'Owner', new Date(), FUTURE, 'admin'],
    ['tok-courier', 'courier@example.com', '01711111111', 'Rakib', new Date(), FUTURE, 'staff'],
    ['tok-plain', 'plain@example.com', '01722222222', 'Nadia', new Date(), FUTURE, 'staff'],
    ['tok-gone', 'gone@example.com', '01733333333', 'Sumon', new Date(), FUTURE, 'staff']];
  const admins = [['Email', 'Phone', 'Name', 'PasswordHash', 'Salt', 'Status', 'CreatedAt', 'Role', 'UpdatedAt', 'StaffRole'],
    ['owner@example.com', '01700000000', 'Owner', 'h', 's', 'active', new Date(), 'admin', '', ''],
    ['courier@example.com', '01711111111', 'Rakib', 'h', 's', 'active', new Date(), 'staff', '', 'r_courier01'],
    ['plain@example.com', '01722222222', 'Nadia', 'h', 's', 'active', new Date(), 'staff', '', ''],
    ['gone@example.com', '01733333333', 'Sumon', 'h', 's', 'active', new Date(), 'staff', '', 'r_deleted01']];
  const sheets = { Sessions: { id: 1, values: sessions }, Admins: { id: 2, values: admins } };
  if (roleRows) sheets.AdminRoles = { id: 3, values: [['RoleId', 'Name', 'Permissions', 'UpdatedAt']].concat(roleRows) };
  return createCore(buildEnv({ spreadsheetId: 'x', timeZone: 'Asia/Dhaka', sheets }));
}

const ROLES = [['r_courier01', 'Courier Desk', 'orders.view,orders.fulfil,not.a.permission', new Date()]];

test('a staff session carries its custom role and only known permissions', () => {
  const c = core(ROLES);
  const v = c.verifyAdminSession_('tok-courier');
  assert.equal(v.ok, true);
  assert.equal(v.staffRole, 'r_courier01');
  assert.equal(v.staffRoleName, 'Courier Desk');
  assert.deepEqual(v.permissions, ['orders.view', 'orders.fulfil']);
});

test('the role gate allows listed requests and refuses the rest', () => {
  const c = core(ROLES);
  const v = c.verifyAdminSession_('tok-courier');
  assert.equal(c.staffRoleGate_('AdminOrderList', v), null);
  assert.equal(c.staffRoleGate_('AdminSendCourier', v), null);
  assert.equal(c.staffRoleGate_('AdminVerify', v), null);
  assert.equal(c.staffRoleGate_('AdminPresence', v), null);
  for (const type of ['AdminOrderUpdate', 'InboxReply', 'AdminStockSet', 'AdminStaffList', 'AdminSomethingNew']) {
    const r = c.staffRoleGate_(type, v);
    assert.equal(r && r.error, 'FORBIDDEN', type);
  }
});

test('staff without a role and the owner keep their old access', () => {
  const c = core(ROLES);
  const plain = c.verifyAdminSession_('tok-plain');
  assert.equal(plain.ok, true);
  assert.equal(plain.staffRole, undefined);
  assert.equal(c.staffRoleGate_('AdminOrderUpdate', plain), null);
  assert.equal(c.staffRoleGate_('InboxReply', plain), null);
  const owner = c.verifyAdminSession_('tok-owner');
  assert.equal(c.staffRoleGate_('AdminStaffList', owner), null);
});

test('a role that no longer exists gives no permissions (fail closed)', () => {
  const c = core(ROLES);
  const v = c.verifyAdminSession_('tok-gone');
  assert.equal(v.ok, true);
  assert.deepEqual(v.permissions, []);
  assert.equal(c.staffRoleGate_('AdminOrderList', v).error, 'FORBIDDEN');
});

test('a missing AdminRoles sheet does not break login for anyone', () => {
  const c = core(null);
  assert.equal(c.verifyAdminSession_('tok-plain').ok, true);
  assert.equal(c.verifyAdminSession_('tok-owner').ok, true);
  const v = c.verifyAdminSession_('tok-courier');
  assert.equal(v.ok, true);
  assert.equal(c.staffRoleGate_('AdminOrderList', v).error, 'FORBIDDEN');
});

test('Apps Script applies the gate to every request through verifyAdminSession_', () => {
  const code = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
  assert.match(code, /adminCurrentRequestType_ = String\(incomingType \|\| ''\);/);
  assert.match(code, /function verifyAdminSession_\(token\) \{\s*var v = verifyAdminSessionCached_\(token\);\s*\/\/[^\n]*\n\s*var denied = staffRoleGate_\(adminCurrentRequestType_, v\);/);
  const roles = fs.readFileSync(path.join(root, 'apps-script/AdminRoles.gs'), 'utf8');
  for (const fn of ['saveStaffRole_', 'deleteStaffRole_', 'setStaffAccountRole_']) {
    assert.match(roles, new RegExp('function ' + fn + '\\(e\\) \\{\\s*var v = ownerSessionFrom_\\(e\\);'), fn + ' must be owner-only');
  }
});

test('the edge copy reads AdminRoles and declines refused reads', () => {
  const src = fs.readFileSync(path.join(root, 'functions/api/admin-read.js'), 'utf8');
  assert.match(src, /const AUTH = \['Sessions', 'Admins', 'AdminRoles'\];/);
  assert.match(src, /core\.staffRoleGate_\(params\.RecordType, who\)/);
});

test('Pages functions refuse custom-role staff unless the permission is granted', async () => {
  const courier = { ok: true, role: 'staff', staffRole: 'r_x', permissions: ['orders.manage'] };
  assert.equal(staffRoleRefusal(courier, 'orders.manage'), null);
  assert.equal(staffRoleRefusal(courier, 'inbox.reply').error, 'FORBIDDEN');
  assert.equal(staffRoleRefusal(courier, '').error, 'FORBIDDEN');
  assert.equal(staffRoleRefusal({ ok: true, role: 'staff' }, ''), null);
  assert.equal(staffRoleRefusal({ ok: true, role: 'admin' }, ''), null);
  const fetchImpl = async () => ({ text: async () => JSON.stringify(courier) });
  assert.equal((await verifyAdminSession('t', {}, fetchImpl, 'orders.manage')).ok, true);
  assert.equal((await verifyAdminSession('t', {}, fetchImpl)).error, 'FORBIDDEN');
});

test('the Worker refuses custom-role staff on routes that name no granted permission', async () => {
  const reply = (body) => ({ fetch: async () => ({ text: async () => JSON.stringify(body) }) });
  const custom = { ok: true, role: 'staff', staffRole: 'r_x', permissions: ['orders.manage'] };
  const denied = await verifyAdminToken({}, 'tok', reply(custom));
  assert.equal(denied.error, 'FORBIDDEN');
  assert.equal(denied.status, 403);
  const allowed = await verifyAdminToken({}, 'tok', Object.assign(reply(custom), { permission: 'orders.manage' }));
  assert.equal(allowed.ok, true);
  const plain = await verifyAdminToken({}, 'tok', reply({ ok: true, role: 'staff' }));
  assert.equal(plain.ok, true);
});
