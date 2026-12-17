/**
 * Custom staff roles and the "who is online" list for the admin panel.
 *
 * Roles: the owner makes a role on admin-staff.html, ticks the permissions it gets (the list is
 * STAFF_PERMISSIONS_ in Code.gs) and gives it to staff accounts. The check itself lives in Code.gs
 * (staffRoleGate_, applied by verifyAdminSession_), so every admin request is checked on the server.
 * Sheet AdminRoles: RoleId | Name | Permissions (comma separated) | UpdatedAt.
 * Admins sheet column J (StaffRole) holds the role id of each staff account; empty = full staff access.
 *
 * Online list: each open admin tab sends AdminPresence about once a minute. Who was seen in the last
 * two minutes is kept in the script cache only (nothing is written to the sheet).
 */

var STAFF_ROLE_MAX_ = 20;
var ADMIN_STAFF_ROLE_COL_ = 10;
var ADMIN_PRESENCE_KEY_ = 'adm_presence_v1';
var ADMIN_PRESENCE_ONLINE_MS_ = 2 * 60 * 1000;

function staffRolesSheet_() {
  return ensureSheet_(ADMIN_ROLES_SHEET_, ['RoleId', 'Name', 'Permissions', 'UpdatedAt']);
}

function ownerSessionFrom_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var denied = requireOwnerAdmin_(v);
  return denied || v;
}

function staffRoleNameClean_(raw) {
  return String(raw || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function saveStaffRole_(e) {
  var v = ownerSessionFrom_(e);
  if (!v.ok) return v;
  var name = staffRoleNameClean_(param_(e, 'Name'));
  if (!name) return { ok: false, error: 'MISSING_NAME', message: 'রোলের নাম দিন।' };
  var perms = cleanStaffPermissions_(String(param_(e, 'Permissions') || '').split(','));
  if (!perms.length) return { ok: false, error: 'NO_PERMISSIONS', message: 'অন্তত একটি অনুমতি চালু করুন।' };
  var roleId = String(param_(e, 'RoleId') || '').trim();
  if (roleId && !/^r_[a-z0-9]{6,16}$/.test(roleId)) return { ok: false, error: 'BAD_ROLE', message: 'রোল পাওয়া যায়নি।' };
  var sheet = staffRolesSheet_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'BUSY', message: 'ব্যস্ত—আবার চেষ্টা করুন।' };
  try {
    var data = sheet.getDataRange().getValues();
    var row = 0, count = 0;
    for (var i = 1; i < data.length; i++) {
      var id = String(data[i][0] || '').trim();
      if (!id) continue;
      count++;
      if (roleId && id === roleId) row = i + 1;
      if (staffRoleNameClean_(data[i][1]).toLowerCase() === name.toLowerCase() && id !== roleId) {
        return { ok: false, error: 'DUPLICATE_NAME', message: 'এই নামে আরেকটি রোল আছে।' };
      }
    }
    if (roleId && !row) return { ok: false, error: 'NOT_FOUND', message: 'রোল পাওয়া যায়নি।' };
    var now = new Date();
    if (row) {
      sheet.getRange(row, 2, 1, 3).setValues([[name, perms.join(','), now]]);
    } else {
      if (count >= STAFF_ROLE_MAX_) return { ok: false, error: 'TOO_MANY', message: 'সর্বোচ্চ ' + STAFF_ROLE_MAX_ + 'টি রোল রাখা যায়।' };
      roleId = 'r_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toLowerCase();
      appendRow_(sheet, [roleId, name, perms.join(','), now]);
    }
  } finally {
    lock.releaseLock();
  }
  bumpAdminAuthGeneration_(); // staff already signed in get the new permissions at once
  return { ok: true, role: { id: roleId, name: name, permissions: perms } };
}

function staffAccountsWithRole_(roleId) {
  var data = getAdminsSheet_().getDataRange().getValues();
  var n = 0;
  for (var i = 1; i < data.length; i++) {
    var active = String(data[i][5] || '').trim().toLowerCase() !== 'blocked';
    if (active && String(data[i][9] || '').trim() === roleId) n++;
  }
  return n;
}

function deleteStaffRole_(e) {
  var v = ownerSessionFrom_(e);
  if (!v.ok) return v;
  var roleId = String(param_(e, 'RoleId') || '').trim();
  if (!roleId) return { ok: false, error: 'BAD_ROLE', message: 'রোল পাওয়া যায়নি।' };
  // Deleting a role in use would silently give its staff full staff access, so it is refused.
  var inUse = staffAccountsWithRole_(roleId);
  if (inUse) return { ok: false, error: 'ROLE_IN_USE', message: inUse + ' জন স্টাফ এই রোলে আছেন। আগে তাদের অন্য রোল দিন।' };
  var sheet = staffRolesSheet_();
  var data = sheet.getDataRange().getValues();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0] || '').trim() === roleId) {
      sheet.deleteRow(i + 1);
      bumpAdminAuthGeneration_();
      return { ok: true };
    }
  }
  return { ok: false, error: 'NOT_FOUND', message: 'রোল পাওয়া যায়নি।' };
}

function setStaffAccountRole_(e) {
  var v = ownerSessionFrom_(e);
  if (!v.ok) return v;
  var email = normalizeEmail_(param_(e, 'Email'));
  var phone = normalizePhone_(param_(e, 'Phone'));
  var roleId = String(param_(e, 'RoleId') || '').trim();
  if (roleId && !staffRoleById_(roleId)) return { ok: false, error: 'NOT_FOUND', message: 'রোল পাওয়া যায়নি।' };
  var account = email ? findAdminByEmail_(email) : (phone ? findAdminByPhone_(phone) : null);
  if (!account) return { ok: false, error: 'NOT_FOUND', message: 'স্টাফ পাওয়া যায়নি।' };
  if (String(account.role || '').toLowerCase() !== 'staff') return { ok: false, error: 'NOT_STAFF', message: 'শুধু স্টাফ অ্যাকাউন্টে রোল দেওয়া যায়।' };
  var sheet = getAdminsSheet_();
  if (!sheet.getRange(1, ADMIN_STAFF_ROLE_COL_).getValue()) sheet.getRange(1, ADMIN_STAFF_ROLE_COL_).setValue('StaffRole');
  sheet.getRange(account.row, ADMIN_STAFF_ROLE_COL_).setValue(roleId);
  sheet.getRange(account.row, 9).setValue(new Date());
  bumpAdminAuthGeneration_();
  return { ok: true, staffRole: roleId };
}

function adminPresenceRead_(cache) {
  try {
    var map = JSON.parse(cache.get(ADMIN_PRESENCE_KEY_) || '{}');
    return map && typeof map === 'object' ? map : {};
  } catch (err) {
    return {};
  }
}

function adminPresence_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var who = String(v.email || v.phone || v.name || '').trim().toLowerCase();
  if (!who) return { ok: false, error: 'NO_ID' };
  var page = String(param_(e, 'Page') || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 60);
  var leaving = String(param_(e, 'Away') || '') === '1';
  var cache = CacheService.getScriptCache();
  var now = Date.now();
  // No lock on purpose: the order flow uses the script lock. If two heartbeats overlap, one entry
  // may drop out for a minute until that tab's next heartbeat.
  var map = adminPresenceRead_(cache);
  Object.keys(map).forEach(function (k) {
    if (!map[k] || !(now - Number(map[k].t || 0) < ADMIN_PRESENCE_ONLINE_MS_)) delete map[k];
  });
  if (leaving) {
    delete map[who];
  } else {
    map[who] = { n: String(v.name || 'Admin').slice(0, 40), p: page, o: v.role === 'admin' ? 1 : 0, r: String(v.staffRoleName || '').slice(0, 40), t: now };
  }
  try { cache.put(ADMIN_PRESENCE_KEY_, JSON.stringify(map), 600); } catch (putErr) {}
  var online = Object.keys(map).map(function (k) {
    var x = map[k];
    return { name: x.n, page: x.p, owner: !!x.o, role: x.r, self: k === who, seconds: Math.max(0, Math.round((now - x.t) / 1000)) };
  });
  online.sort(function (a, b) { return (b.self ? 1 : 0) - (a.self ? 1 : 0) || a.name.localeCompare(b.name); });
  return { ok: true, count: online.length, online: online };
}
