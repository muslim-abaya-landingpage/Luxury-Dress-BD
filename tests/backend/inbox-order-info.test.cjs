// Inbox: order details read from a customer's chat, and the voice message path (MP3 upload, Apps Script send).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../..');
const mod = { exports: {} };
new Function('module', fs.readFileSync(path.join(root, 'admin-inbox-order.js'), 'utf8'))(mod); // the package is ESM, the page script is not
const O = mod.exports;

test('details in every usual shape', () => {
  assert.deepEqual(O.read(['price', 'নাম: সুমি আক্তার\nমোবাইল: ০১৭১২৩৪৫৬৭৮\nঠিকানা: বাসা ৫, রোড ৩, মিরপুর ১০, ঢাকা\nসাইজ: ৫২']), { phone: '01712345678', name: 'সুমি আক্তার', address: 'বাসা ৫, রোড ৩, মিরপুর ১০, ঢাকা', size: '52' });
  assert.deepEqual(O.read(['Sumi Akter, 01712-345678, House 5 Road 3 Mirpur Dhaka, size 44']), { phone: '01712345678', name: 'Sumi Akter', address: 'House 5 Road 3 Mirpur Dhaka', size: '44' });
  assert.deepEqual(O.read(['জান্নাত\n01812345678\nগ্রাম রামপুর, থানা সদর, জেলা কুমিল্লা']), { phone: '01812345678', name: 'জান্নাত', address: 'গ্রাম রামপুর, থানা সদর, জেলা কুমিল্লা', size: '' });
  assert.deepEqual(O.read(['01712345678', 'বাসা ১২ রোড ৪ উত্তরা ঢাকা', 'XL']), { phone: '01712345678', name: '', address: 'বাসা ১২ রোড ৪ উত্তরা ঢাকা', size: 'XL' });
});
test('questions and media are not taken as details; a corrected answer wins', () => {
  const none = { phone: '', name: '', address: '', size: '' };
  assert.deepEqual(O.read(['ঢাকার বাইরে ডেলিভারি চার্জ কত?', '[image]', 'price', 'আসসালামু আলাইকুম', 'সাইজ কত হবে?', 'ঢাকায় ডেলিভারি আছে']), none);
  assert.equal(O.read(['সাইজ ৫০', 'না, সাইজ ৫২ দিন']).size, '52');
  assert.equal(O.read(['নাম:\nমোবাইল:\nঠিকানা:']).name, '');
});
test('only what is missing is asked for', () => {
  assert.match(O.ask({ phone: '01', name: 'x', address: '', size: '' }), /আপনার পূর্ণ ঠিকানা ও সাইজ লিখে দিন/);
  assert.equal(O.ask({ phone: '01', name: 'x', address: 'y', size: '52' }), '');
});

const MP3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x50, 0xc4]), Buffer.alloc(300, 1)]).toString('base64');
test('voice upload: MP3 only, stored as audio', async () => {
  const { handleInboxPhoto, decodeMp3 } = await import('../../functions/api/inbox-photo.js');
  const puts = [], env = { PRODUCT_IMAGES: { put: async (k, b, o) => puts.push([k, o.httpMetadata.contentType]) } };
  const req = (body) => new Request('https://muslimabaya.com/api/inbox-photo', { method: 'POST', body: JSON.stringify({ Token: 't', ...body }) });
  const deps = { verify: async () => ({ ok: true }), now: () => Date.UTC(2026, 11, 29) };
  const ok = await (await handleInboxPhoto(req({ kind: 'audio', content: MP3 }), env, deps)).json();
  assert.match(ok.url, /\/inbox\/202612\/[a-f0-9]{24}\.mp3$/);
  assert.equal(puts[0][1], 'audio/mpeg');
  assert.equal((await handleInboxPhoto(req({ content: MP3 }), env, deps)).status, 400, 'an MP3 is not a photo');
  assert.throws(() => decodeMp3(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300)]).toString('base64')), /BAD_AUDIO_TYPE/);
});

test('Apps Script sends the voice as an audio attachment (Messenger) or audio link (WhatsApp)', () => {
  const read = (f) => fs.readFileSync(path.join(root, 'apps-script', f), 'utf8').replace(/\r\n/g, '\n');
  const fn = (src, n) => { const s = src.indexOf('\nfunction ' + n + '('); assert.notEqual(s, -1, n); return src.slice(s, src.indexOf('\n}\n', s) + 3); };
  const code = read('Code.gs'), sync = read('OrderSync.gs'), posts = [], rec = [];
  const ctx = { WA_CHANNEL_ID_: 'whatsapp', param_: (e, k) => e[k] || '', msgrPageToken_: () => 'tok', recordAutomationLog_() {}, msgrRecordMessage_: (...a) => rec.push(a),
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'v' }) }, CacheService: { getScriptCache: () => ({ put() {} }) }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch: (u, o) => { posts.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => '{"message_id":"m_1","messages":[{"id":"w1"}]}' }; } } };
  vm.createContext(ctx);
  vm.runInContext(['msgrMid_', 'inboxPhotoUrl_', 'inboxVoiceUrl_', 'inboxGraphSend_', 'inboxMedia_'].map((n) => fn(code, n)).join('') + ['waQuoted_', 'sendWhatsAppMedia_'].map((n) => fn(sync, n)).join('') + sync.match(/function sendWhatsAppImage_.*\nfunction sendWhatsAppAudio_.*\n/)[0], ctx);
  const url = 'https://images.muslimabaya.com/inbox/202612/' + 'a'.repeat(24) + '.mp3';
  assert.equal(ctx.inboxMedia_({ PageId: 'P', PSID: 'U', Url: url, ReplyTo: 'm_abc' }, { name: 'H' }, 'audio').ok, true);
  assert.equal(posts[0].message.attachment.type, 'audio'); assert.equal(posts[0].message.attachment.payload.url, url); assert.deepEqual(posts[0].reply_to, { mid: 'm_abc' });
  assert.equal(ctx.inboxMedia_({ PageId: 'whatsapp', PSID: '88017', Url: url }, {}, 'audio').ok, true);
  assert.equal(posts[1].type, 'audio'); assert.deepEqual(posts[1].audio, { link: url });
  assert.equal(rec[1][7][0].type, 'audio');
  assert.equal(ctx.inboxMedia_({ PageId: 'P', PSID: 'U', Url: url }, {}, 'image').error, 'BAD_URL');
  assert.equal(ctx.inboxMedia_({ PageId: 'P', PSID: 'U', Url: 'https://evil.example/a.mp3' }, {}, 'audio').error, 'BAD_URL');
});

test('the microphone is allowed on the inbox pages only', () => {
  const h = fs.readFileSync(path.join(root, '_headers'), 'utf8').replace(/\r\n/g, '\n');
  const open = h.split(/\n(?=\/)/).filter((b) => /microphone=\(self\)/.test(b)).map((b) => b.split('\n')[0]);
  assert.deepEqual(open, ['/admin-inbox.html', '/admin-inbox', '/admin-support-inbox']);
});
