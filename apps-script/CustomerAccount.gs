/**
 * Customer account page (/account): profile, password, orders, vouchers and saved addresses.
 * Every call needs the customer's session Token (from sign-in); nothing here is public.
 * Sheet "Customers": col 9 Gender, col 10 Addresses (JSON array, up to 5).
 * Orders are matched by the account's mobile number, the same way the public order-track page works.
 */
var CUSTOMER_GENDERS_ = ['', 'female', 'male', 'other'];
var CUSTOMER_ADDRESS_MAX_ = 5;

function customerAccountHeaders_(sheet) {
  var head = sheet.getRange(1, 9, 1, 2).getValues()[0];
  if (!head[0]) sheet.getRange(1, 9).setValue('Gender');
  if (!head[1]) sheet.getRange(1, 10).setValue('Addresses');
}

/** Finds the signed-in customer's row. Returns {error} or {sheet, row, values, session}. */
function customerAccountRow_(e) {
  var session = verifySession_(param_(e, 'Token'));
  if (!session || !session.ok) return { error: { ok: false, error: 'AUTH_REQUIRED', message: 'আবার লগইন করুন।' } };
  if (String(session.role || 'customer') !== 'customer') return { error: { ok: false, error: 'AUTH_REQUIRED', message: 'কাস্টমার অ্যাকাউন্ট দিয়ে লগইন করুন।' } };
  var sheet = getCustomersSheet_();
  customerAccountHeaders_(sheet);
  var data = sheet.getDataRange().getValues();
  var email = normalizeEmail_(session.email), phone = normalizePhone_(session.phone);
  for (var i = 1; i < data.length; i++) {
    if ((email && normalizeEmail_(data[i][0]) === email) || (!email && phone && normalizePhone_(data[i][1]) === phone)) {
      return { sheet: sheet, row: i + 1, values: data[i], session: session };
    }
  }
  return { error: { ok: false, error: 'NOT_FOUND', message: 'অ্যাকাউন্ট পাওয়া যায়নি।' } };
}

function customerAddresses_(raw) {
  var list = [];
  try { list = JSON.parse(String(raw || '[]')); } catch (err) { list = []; }
  if (!Array.isArray(list)) return [];
  var out = [];
  list.forEach(function (a) {
    if (!a || typeof a !== 'object' || out.length >= CUSTOMER_ADDRESS_MAX_) return;
    var clean = {
      id: String(a.id || Utilities.getUuid()).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40),
      label: String(a.label || '').trim().slice(0, 30),
      name: String(a.name || '').trim().slice(0, 60),
      phone: normalizePhone_(a.phone).slice(0, 11),
      district: String(a.district || '').trim().slice(0, 40),
      address: String(a.address || '').trim().slice(0, 240),
      isDefault: a.isDefault === true
    };
    if (clean.address) out.push(clean);
  });
  var seenDefault = false;
  out.forEach(function (a) { if (a.isDefault && !seenDefault) seenDefault = true; else a.isDefault = false; });
  if (out.length && !seenDefault) out[0].isDefault = true;
  return out;
}

function customerProfile_(values) {
  return {
    // Facebook accounts without an email have an internal key in this column (Code.gs isFacebookKey_).
    email: /@facebook\.invalid$/i.test(String(values[0] || '').trim()) ? '' : String(values[0] || ''),
    phone: String(values[1] || ''),
    name: String(values[2] || ''),
    gender: CUSTOMER_GENDERS_.indexOf(String(values[8] || '')) !== -1 ? String(values[8] || '') : '',
    hasPassword: !!(values[3] && values[4]),
    addresses: customerAddresses_(values[9])
  };
}

function customerOrdersFor_(phone) {
  phone = normalizePhone_(phone);
  var orders = [], vouchers = {};
  if (!phone || phone.length < 11) return { orders: orders, vouchers: [] };
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { orders: orders, vouchers: [] };
  var data = readOnlineOrderRows_(sheet);
  for (var i = data.length - 1; i >= 1 && orders.length < 30; i--) {
    var r = data[i];
    if (normalizePhone_(r[2]) !== phone) continue;
    var coupon = String(r[33] || '').trim().toUpperCase();
    var discount = Number(r[34]) || 0;
    orders.push({
      orderId: String(r[8] || '').trim(),
      date: orderTimeIso_(r[0]), // OrderTrack.gs
      product: String(r[6] || ''),
      size: String(r.orderSizeText_ || ''),
      qty: r[3] || '',
      total: r[7] || '',
      status: String(r[9] || 'Pending'),
      statusText: orderTrackView_(r[9], r[12], 0).statusText,
      courierText: orderTrackView_(r[9], r[12], 0).courierText,
      tracking: String(r[10] || ''),
      courierStatus: String(r[12] || ''),
      coupon: coupon
    });
    if (coupon) {
      if (!vouchers[coupon]) vouchers[coupon] = { code: coupon, uses: 0, saved: 0, lastUsed: '' };
      vouchers[coupon].uses++;
      vouchers[coupon].saved += discount;
      if (!vouchers[coupon].lastUsed && r[0]) vouchers[coupon].lastUsed = orderTimeIso_(r[0]);
    }
  }
  return { orders: orders, vouchers: Object.keys(vouchers).map(function (k) { return vouchers[k]; }) };
}

/** RecordType=CustomerAccount → {ok, profile, orders, vouchers} */
function customerAccount_(e) {
  var found = customerAccountRow_(e);
  if (found.error) return found.error;
  var profile = customerProfile_(found.values);
  var ord = customerOrdersFor_(profile.phone);
  return { ok: true, profile: profile, orders: ord.orders, vouchers: ord.vouchers };
}

/** RecordType=CustomerProfileSave (Name, Phone, Gender) */
function customerProfileSave_(e) {
  var found = customerAccountRow_(e);
  if (found.error) return found.error;
  var name = String(param_(e, 'Name') || '').replace(/\s+/g, ' ').trim();
  var phone = normalizePhone_(param_(e, 'Phone'));
  var gender = String(param_(e, 'Gender') || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 60) return { ok: false, error: 'INVALID_NAME', message: 'পুরো নাম লিখুন।' };
  if (phone && !/^01[3-9]\d{8}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' };
  if (CUSTOMER_GENDERS_.indexOf(gender) === -1) gender = '';
  var oldPhone = normalizePhone_(found.values[1]);
  if (phone && phone !== oldPhone) {
    var other = findCustomerByPhone_(phone);
    if (other && normalizeEmail_(other.email) !== normalizeEmail_(found.values[0])) {
      return { ok: false, error: 'PHONE_EXISTS', message: 'এই মোবাইল নম্বর অন্য অ্যাকাউন্টে আছে।' };
    }
  }
  var sheet = found.sheet, row = found.row;
  sheet.getRange(row, 2, 1, 2).setValues([[phone || oldPhone, name]]);
  sheet.getRange(row, 8).setValue(new Date());
  sheet.getRange(row, 9).setValue(gender);
  // Keep this customer's open sessions in step so the header shows the new name.
  var email = normalizeEmail_(found.values[0]);
  if (email) {
    var sessions = getSessionsSheet_(), srows = sessions.getDataRange().getValues();
    for (var j = 1; j < srows.length; j++) {
      if (normalizeEmail_(srows[j][1]) === email && String(srows[j][6] || 'customer') === 'customer') {
        sessions.getRange(j + 1, 3, 1, 2).setValues([[phone || oldPhone, name]]);
      }
    }
  }
  found.values[1] = phone || oldPhone; found.values[2] = name; found.values[8] = gender;
  return { ok: true, profile: customerProfile_(found.values), message: 'তথ্য সেভ হয়েছে।' };
}

/** RecordType=CustomerPasswordChange (CurrentPassword, NewPassword). Accounts made with Google/Facebook may set one without a current password. */
function customerPasswordChange_(e) {
  var found = customerAccountRow_(e);
  if (found.error) return found.error;
  try { windowRateLimit_('rl_pwchange_', normalizeEmail_(found.values[0]) || String(found.row), 6); }
  catch (rl) { return { ok: false, error: 'TOO_FAST', message: 'অনেকবার চেষ্টা হয়েছে। ১০ মিনিট পর আবার চেষ্টা করুন।' }; }
  var current = String(param_(e, 'CurrentPassword') || '');
  var next = String(param_(e, 'NewPassword') || '');
  if (next.length < 8 || next.length > 128 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) {
    return { ok: false, error: 'WEAK_PASSWORD', message: 'কমপক্ষে ৮ অক্ষর, অন্তত একটি অক্ষর ও একটি সংখ্যা দিন।' };
  }
  var hasPassword = !!(found.values[3] && found.values[4]);
  if (hasPassword && !verifyPassword_(current, found.values[4], found.values[3])) {
    return { ok: false, error: 'INVALID_PASSWORD', message: 'বর্তমান পাসওয়ার্ড ঠিক নয়।' };
  }
  var hashed = hashPassword_(next);
  found.sheet.getRange(found.row, 4, 1, 2).setValues([[hashed.hash, hashed.salt]]);
  found.sheet.getRange(found.row, 8).setValue(new Date());
  // Sign out other devices; this device keeps its session.
  var email = normalizeEmail_(found.values[0]), keep = String(param_(e, 'Token'));
  if (email) {
    var sessions = getSessionsSheet_(), srows = sessions.getDataRange().getValues();
    for (var j = srows.length - 1; j >= 1; j--) {
      if (String(srows[j][0]) !== keep && normalizeEmail_(srows[j][1]) === email && String(srows[j][6] || 'customer') === 'customer') sessions.deleteRow(j + 1);
    }
  }
  return { ok: true, message: 'পাসওয়ার্ড বদলানো হয়েছে।' };
}

/** RecordType=CustomerAddressesSave (Addresses = JSON array) */
function customerAddressesSave_(e) {
  var found = customerAccountRow_(e);
  if (found.error) return found.error;
  var raw = String(param_(e, 'Addresses') || '[]');
  if (raw.length > 6000) return { ok: false, error: 'TOO_LONG', message: 'ঠিকানা খুব বড়।' };
  var list;
  try { list = JSON.parse(raw); } catch (err) { return { ok: false, error: 'BAD_ADDRESSES', message: 'ঠিকানা ঠিকমতো আসেনি।' }; }
  if (!Array.isArray(list) || list.length > CUSTOMER_ADDRESS_MAX_) return { ok: false, error: 'BAD_ADDRESSES', message: 'সর্বোচ্চ ৫টি ঠিকানা রাখা যায়।' };
  var clean = customerAddresses_(JSON.stringify(list));
  for (var i = 0; i < clean.length; i++) {
    if (clean[i].phone && !/^01[3-9]\d{8}$/.test(clean[i].phone)) return { ok: false, error: 'INVALID_PHONE', message: 'ঠিকানার মোবাইল নম্বর ঠিক নয়।' };
  }
  found.sheet.getRange(found.row, 10).setValue(JSON.stringify(clean));
  found.sheet.getRange(found.row, 8).setValue(new Date());
  return { ok: true, addresses: clean, message: 'ঠিকানা সেভ হয়েছে।' };
}
