// WhatsApp সহকারী (apps-script/WhatsAppAssistant.gs) — real behavior behind the
// "whatsapp-assistant" marketing card (নতুন অর্ডার, অভিযোগ, অসম্পূর্ণ অর্ডার, নোট ও রিমাইন্ডার):
// toggles, complaint-keyword detection, owner-only NOTE/REMIND/NOTES/DONE commands, due-reminder
// delivery, and the admin Get/Save/Done API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// vm.createContext() objects live in a different realm, so their plain-object literals fail
// assert/strict's prototype check even when every property matches; round-trip through JSON to
// compare by value only.
const plain = (v) => JSON.parse(JSON.stringify(v));

const waSource = fs.readFileSync(path.join(__dirname, '../../apps-script/WhatsAppAssistant.gs'), 'utf8');
const codeSource = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');

function extractFn(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'missing ' + name);
  let depth = 0, opened = false;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') { depth++; opened = true; }
    else if (source[i] === '}' && opened && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated ' + name);
}

function fakeSheet(headers) {
  const rows = [headers.slice()];
  return {
    rows,
    getLastRow() { return rows.length; },
    getDataRange() { return { getValues: () => rows.map((r) => r.slice()) }; },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        setValues(values) {
          values.forEach((line, ri) => {
            while (rows.length < r + ri) rows.push([]);
            for (let ci = 0; ci < nc; ci++) rows[r - 1 + ri][c - 1 + ci] = line[ci];
          });
        },
        setValue(value) { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = value; },
        getValue() { return (rows[r - 1] || [])[c - 1]; },
        getValues() {
          const out = [];
          for (let ri = 0; ri < nr; ri++) {
            const line = [];
            for (let ci = 0; ci < nc; ci++) line.push((rows[r - 1 + ri] || [])[c - 1 + ci]);
            out.push(line);
          }
          return out;
        }
      };
    }
  };
}

function waContext(options = {}) {
  const props = Object.assign({}, options.props);
  const sheets = { OwnerNotes: null, Complaints: null };
  const outgoing = [];
  const ctx = {
    console,
    COURIER_APPROVAL_OWNER_PHONE_: '01971642683',
    COURIER_APPROVAL_OWNER_TO_: '8801971642683',
    WA_STAFF_PHONES_: ['8801971642683', '8801551642683'],
    waConfirmState_: () => ({ paid: false }), waAlwaysState_: () => ({ always: false }), waAlwaysAdmin_: (type, on) => ({ ok: true, type, on }), waSendOrderTemplate_: () => 0,
    waSendToStaff_: (text) => { const r = ctx.sendWhatsAppText_('8801971642683', text); return r && r.ok ? ['8801971642683'] : []; },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : ''), setProperty: (k, v) => { props[k] = v; } }) },
    Session: { getScriptTimeZone: () => 'Asia/Dhaka' },
    Utilities: { formatDate: (d) => new Date(d).toISOString().slice(0, 16).replace('T', ' ') },
    ensureSheet_(name, headers) {
      if (!sheets[name]) sheets[name] = fakeSheet(headers);
      return sheets[name];
    },
    appendRow_(sheet, values) {
      const row = sheet.rows.length + 1;
      sheet.getRange(row, 1, 1, values.length).setValues([values]);
    },
    sendWhatsAppText_: options.sendFails
      ? () => ({ ok: false, error: 'SEND_FAILED' })
      : (to, text) => { outgoing.push({ to, text }); return { ok: true, messageId: 'mid-' + outgoing.length }; },
    param_: (e, key) => e[key],
    verifyAdminSession_: (token) => {
      if (token === 'good-token') return { ok: true, name: 'Owner', isOwner: true };
      if (token === 'staff-token') return { ok: true, name: 'Staff', isOwner: false };
      return { ok: false, error: 'INVALID_TOKEN' };
    },
    requireOwnerAdmin_: (v) => (v && v.isOwner ? null : { ok: false, error: 'OWNER_ONLY', message: 'শুধুমাত্র মূল অ্যাডমিন এই কাজটি করতে পারবেন।' })
  };
  vm.createContext(ctx);
  vm.runInContext(extractFn(codeSource, 'normalizePhone_'), ctx);
  vm.runInContext(waSource, ctx);
  return { ctx, sheets, outgoing, props };
}

test('toggles default ON when no property is set, and reflect saved values', () => {
  const { ctx } = waContext();
  assert.deepEqual(plain(ctx.waAssistantGetToggles_()), { master: true, newOrder: true, abandoned: true, complaint: true, notes: true, shipped: true });
  ctx.waAssistantSetToggle_('WA_ASSISTANT_NEW_ORDER_ON', false);
  assert.equal(ctx.waAssistantGetToggles_().newOrder, false);
  assert.equal(ctx.waAssistantNewOrderEnabled_(), false);
});

test('master toggle OFF disables every capability even when its own sub-toggle is ON', () => {
  const { ctx } = waContext({ props: { WA_ASSISTANT_ON: 'false' } });
  assert.equal(ctx.waAssistantNewOrderEnabled_(), false);
  assert.equal(ctx.waAssistantAbandonedEnabled_(), false);
  assert.equal(ctx.waAssistantComplaintEnabled_(), false);
  assert.equal(ctx.waAssistantNotesEnabled_(), false);
});

test('complaint keyword detection matches Bangla and English indicators, case-insensitively, and ignores ordinary chat', () => {
  const { ctx } = waContext();
  assert.equal(ctx.waAssistantDetectComplaint_('পণ্যটা ছিঁড়া অবস্থায় পেয়েছি, অভিযোগ জানাতে চাই'), true);
  assert.equal(ctx.waAssistantDetectComplaint_('this is DEFECTIVE, I want a REFUND'), true);
  assert.equal(ctx.waAssistantDetectComplaint_('আসসালামু আলাইকুম, দাম কত?'), false);
  assert.equal(ctx.waAssistantDetectComplaint_(''), false);
});

test('waAssistantCheckComplaint_ logs a row and alerts the owner only when the complaint toggle is on and a keyword matches', () => {
  const { ctx, sheets, outgoing } = waContext();
  const logged = ctx.waAssistantCheckComplaint_('01711111111', 'Ayesha', 'পণ্যটা নষ্ট হয়ে এসেছে, রিফান্ড চাই');
  assert.equal(logged, true);
  assert.equal(sheets.Complaints.rows.length, 2); // header + one row
  assert.equal(sheets.Complaints.rows[1][1], '01711111111');
  assert.equal(sheets.Complaints.rows[1][4], 'new');
  assert.equal(outgoing.length, 1);
  assert.match(outgoing[0].text, /সম্ভাব্য অভিযোগ/);

  const { ctx: ctx2, sheets: sheets2 } = waContext({ props: { WA_ASSISTANT_COMPLAINT_ON: 'false' } });
  const loggedOff = ctx2.waAssistantCheckComplaint_('01711111111', 'Ayesha', 'পণ্যটা নষ্ট হয়ে এসেছে, রিফান্ড চাই');
  assert.equal(loggedOff, false);
  assert.equal(sheets2.Complaints, null);
});

test('waAssistantHandleInboundIfOwner_ ignores a non-owner phone entirely', () => {
  const { ctx } = waContext();
  assert.equal(ctx.waAssistantHandleInboundIfOwner_('8801711111111', 'NOTE পেমেন্ট দিতে হবে'), '');
});

test('owner NOTE command saves a note and confirms with its row id', () => {
  const { ctx, sheets } = waContext();
  const reply = ctx.waAssistantHandleInboundIfOwner_('8801971642683', 'NOTE এজেন্সি পেমেন্ট দিতে হবে');
  assert.match(reply, /নোট সংরক্ষণ হলো \(N2\)/);
  assert.equal(sheets.OwnerNotes.rows[1][1], 'note');
  assert.equal(sheets.OwnerNotes.rows[1][3], 'এজেন্সি পেমেন্ট দিতে হবে');
  assert.equal(sheets.OwnerNotes.rows[1][4], 'open');
});

test('owner REMIND <Nh> sets a relative due time and REMIND <date time> sets an absolute one', () => {
  const { ctx, sheets } = waContext();
  const before = Date.now();
  const relReply = ctx.waAssistantHandleInboundIfOwner_('01971642683', 'REMIND 2h কাস্টমারকে কল দিতে হবে');
  assert.match(relReply, /রিমাইন্ডার সেট হলো \(N2\)/);
  const relDue = sheets.OwnerNotes.rows[1][2].getTime();
  assert.ok(relDue > before + 1.9 * 60 * 60 * 1000 && relDue < before + 2.1 * 60 * 60 * 1000, 'due time should be ~2 hours out');

  const absReply = ctx.waAssistantHandleInboundIfOwner_('01971642683', 'REMIND 2026-12-10 14:00 স্টক চেক করতে হবে');
  assert.match(absReply, /রিমাইন্ডার সেট হলো \(N3\)/);
  const absDue = sheets.OwnerNotes.rows[2][2];
  assert.equal(absDue.getFullYear(), 2026);
  assert.equal(absDue.getMonth(), 11);
  assert.equal(absDue.getDate(), 10);
  assert.equal(absDue.getHours(), 14);
});

test('a malformed REMIND asks the owner to retry rather than silently failing', () => {
  const { ctx } = waContext();
  assert.match(ctx.waAssistantHandleInboundIfOwner_('01971642683', 'REMIND tomorrow কল দিতে হবে'), /বুঝতে পারিনি/);
});

test('an absolute REMIND date that the Date constructor would silently normalize (Feb 31) is rejected', () => {
  const { ctx } = waContext();
  assert.match(ctx.waAssistantHandleInboundIfOwner_('01971642683', 'REMIND 2026-02-31 14:00 স্টক চেক করতে হবে'), /তারিখ\/সময় বুঝতে পারিনি/);
  assert.match(ctx.waAssistantHandleInboundIfOwner_('01971642683', 'REMIND 2026-12-10 25:00 স্টক চেক করতে হবে'), /তারিখ\/সময় বুঝতে পারিনি/);
});

test('owner NOTE/REMIND/NOTES/DONE commands are gated on the notes toggle, not just the phone number', () => {
  const { ctx } = waContext({ props: { WA_ASSISTANT_NOTES_ON: 'false' } });
  assert.equal(ctx.waAssistantHandleInboundIfOwner_('01971642683', 'NOTE এটা সংরক্ষণ হওয়া উচিত না'), '');
});

test('NOTES lists open items and DONE closes one by its row id', () => {
  const { ctx } = waContext();
  ctx.waAssistantHandleInboundIfOwner_('01971642683', 'NOTE প্রথম নোট');
  ctx.waAssistantHandleInboundIfOwner_('01971642683', 'NOTE দ্বিতীয় নোট');
  const list = ctx.waAssistantHandleInboundIfOwner_('01971642683', 'NOTES');
  assert.match(list, /N2.*প্রথম নোট/s);
  assert.match(list, /N3.*দ্বিতীয় নোট/s);

  const doneReply = ctx.waAssistantHandleInboundIfOwner_('01971642683', 'DONE N2');
  assert.match(doneReply, /N2 বন্ধ করা হলো/);
  const after = ctx.waAssistantListOpen_();
  assert.equal(after.some((n) => n.row === 2), false, 'a done note should drop out of the open list');
  assert.equal(after.some((n) => n.row === 3), true);
});

test('waAssistantReminderCheck_ sends only reminders whose due time has passed, and never repeats a sent one', () => {
  const { ctx, sheets, outgoing } = waContext();
  const sheet = ctx.waAssistantNotesSheet_();
  ctx.appendRow_(sheet, [new Date(), 'reminder', new Date(Date.now() - 60000), 'অতীতের রিমাইন্ডার', 'open', '']);
  ctx.appendRow_(sheet, [new Date(), 'reminder', new Date(Date.now() + 60 * 60 * 1000), 'ভবিষ্যতের রিমাইন্ডার', 'open', '']);

  const first = ctx.waAssistantReminderCheck_();
  assert.equal(first.sent, 1);
  assert.equal(outgoing.length, 1);
  assert.match(outgoing[0].text, /অতীতের রিমাইন্ডার/);
  assert.equal(sheets.OwnerNotes.rows[1][4], 'sent');
  assert.equal(sheets.OwnerNotes.rows[2][4], 'open');

  const second = ctx.waAssistantReminderCheck_();
  assert.equal(second.sent, 0, 'an already-sent reminder must not fire again');
  assert.equal(outgoing.length, 1);
});

test('waAssistantReminderCheck_ is a no-op when the notes toggle is off', () => {
  const { ctx } = waContext({ props: { WA_ASSISTANT_NOTES_ON: 'false' } });
  const sheet = ctx.waAssistantNotesSheet_();
  ctx.appendRow_(sheet, [new Date(), 'reminder', new Date(Date.now() - 60000), 'পুরনো রিমাইন্ডার', 'open', '']);
  const res = ctx.waAssistantReminderCheck_();
  assert.equal(res.sent, 0);
});

test('waAssistantSendNewOrderAlert_ and waAssistantSendAbandonedAlert_ respect their own toggles independently of each other', () => {
  const { ctx, outgoing } = waContext({ props: { WA_ASSISTANT_NEW_ORDER_ON: 'false' } });
  assert.equal(ctx.waAssistantSendNewOrderAlert_('নতুন অর্ডার এসেছে'), false);
  assert.equal(outgoing.length, 0);
  assert.equal(ctx.waAssistantSendAbandonedAlert_('পরিত্যক্ত কার্ট'), true);
  assert.equal(outgoing.length, 1);
});

test('waAssistantSendAbandonedAlert_ splits an oversized batch into several WhatsApp messages instead of truncating it', () => {
  const { ctx, outgoing } = waContext();
  const oneCart = '৳500 — Customer (01711111111)\nhttps://wa.me/8801711111111';
  const longMessage = 'পরিত্যক্ত কার্ট:\n\n' + Array.from({ length: 40 }, () => oneCart).join('\n\n');
  const ok = ctx.waAssistantSendAbandonedAlert_(longMessage);
  assert.equal(ok, true);
  assert.ok(outgoing.length > 1, 'an oversized batch should be sent as more than one message');
  outgoing.forEach((msg) => assert.ok(msg.text.length <= 2000, 'each WhatsApp message must stay under the API limit'));
  const rejoined = outgoing.map((msg) => msg.text.replace(/^🛒 \(\d+\/\d+\) /, '')).join('\n\n');
  assert.ok(rejoined.includes(oneCart), 'no cart entry should be dropped by the split');
});

test('admin API: Get requires a valid session, and Save only changes the toggles it is given', () => {
  const { ctx } = waContext();
  const denied = ctx.waAssistantAdminHandle_('AdminWaAssistantGet', { Token: 'bad-token' });
  assert.equal(denied.ok, false);

  const got = ctx.waAssistantAdminHandle_('AdminWaAssistantGet', { Token: 'good-token' });
  assert.equal(got.ok, true);
  assert.equal(got.ownerPhone, '01971642683, 01551642683');
  assert.deepEqual(plain(got.toggles), { master: true, newOrder: true, abandoned: true, complaint: true, notes: true, shipped: true });

  const saved = ctx.waAssistantAdminHandle_('AdminWaAssistantSave', { Token: 'good-token', Toggles: JSON.stringify({ complaint: false }) });
  assert.equal(saved.ok, true);
  assert.equal(saved.toggles.complaint, false);
  assert.equal(saved.toggles.newOrder, true, 'an untouched toggle must keep its previous value');
});

test('admin API: only the owner can switch the paid WhatsApp messages', () => {
  const { ctx } = waContext();
  assert.equal(ctx.waAssistantAdminHandle_('AdminWaAlwaysSet', { Token: 'staff-token', On: 'true' }).ok, false);
  assert.equal(ctx.waAssistantAdminHandle_('AdminWaAlwaysSet', { Token: 'good-token', On: 'true' }).on, true);
});

test('admin API: a valid but non-owner (staff) session is rejected, even though it passes verifyAdminSession_', () => {
  const { ctx } = waContext();
  const denied = ctx.waAssistantAdminHandle_('AdminWaAssistantGet', { Token: 'staff-token' });
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'OWNER_ONLY');
});

test('admin API: Done marks a note closed and returns the refreshed open list', () => {
  const { ctx } = waContext();
  ctx.waAssistantHandleInboundIfOwner_('01971642683', 'NOTE একটা কাজ বাকি');
  const res = ctx.waAssistantAdminHandle_('AdminWaAssistantDone', { Token: 'good-token', Row: '2' });
  assert.equal(res.ok, true);
  assert.equal(res.notes.some((n) => n.row === 2), false);
});
