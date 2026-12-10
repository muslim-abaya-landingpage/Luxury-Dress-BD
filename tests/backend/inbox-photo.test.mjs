import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { handleInboxPhoto, decodeJpeg, inboxPhotoKey } from '../../functions/api/inbox-photo.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]).toString('base64');

function req(body, headers = {}) {
  return new Request('https://muslimabaya.com/api/inbox-photo', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
function bucket() {
  const puts = [];
  return { puts, put: async (key, bytes, opts) => { puts.push({ key, size: bytes.byteLength, opts }); } };
}

test('decodeJpeg accepts only JPEG bytes within the size limit', () => {
  assert.equal(decodeJpeg(JPEG).length, 12);
  assert.throws(() => decodeJpeg(PNG), /BAD_IMAGE_TYPE/);
  assert.throws(() => decodeJpeg('not base64!'), /BAD_IMAGE/);
  assert.throws(() => decodeJpeg(Buffer.alloc(1_600_000, 0xff).toString('base64')), /IMAGE_TOO_LARGE/);
});

test('photo key: inbox/YYYYMM/<24 hex>.jpg', () => {
  assert.equal(inboxPhotoKey('a'.repeat(64), Date.UTC(2026, 11, 11)), 'inbox/202612/' + 'a'.repeat(24) + '.jpg');
});

test('any signed-in admin or staff can upload; the photo goes to R2 and its public URL comes back', async () => {
  const b = bucket();
  const res = await handleInboxPhoto(req({ Token: 'tok', content: JPEG }), { PRODUCT_IMAGES: b }, { verify: async () => ({ ok: true, isOwner: false }), now: () => Date.UTC(2026, 11, 11) });
  const out = await res.json();
  assert.equal(res.status, 200);
  assert.equal(out.ok, true);
  assert.match(out.url, /^https:\/\/images\.muslimabaya\.com\/inbox\/202612\/[a-f0-9]{24}\.jpg$/);
  assert.equal(b.puts[0].opts.httpMetadata.contentType, 'image/jpeg');
});

test('refuses no login, bad login, other sites and non-JPEG files', async () => {
  const env = { PRODUCT_IMAGES: bucket() };
  assert.equal((await handleInboxPhoto(req({ content: JPEG }), env)).status, 401);
  assert.equal((await handleInboxPhoto(req({ Token: 'x', content: JPEG }), env, { verify: async () => ({ ok: false, error: 'NOT_LOGGED_IN' }) })).status, 401);
  assert.equal((await handleInboxPhoto(req({ Token: 'x', content: JPEG }, { Origin: 'https://evil.example' }), env, { verify: async () => ({ ok: true }) })).status, 403);
  assert.equal((await handleInboxPhoto(req({ Token: 'x', content: PNG }), env, { verify: async () => ({ ok: true }) })).status, 400);
  assert.equal(env.PRODUCT_IMAGES.puts.length, 0);
});

test('Apps Script sends only inbox photos from the shop and keeps quick replies tidy', () => {
  const code = fs.readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8');
  const grab = (name) => code.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}', 'm'))[0];
  const box = {};
  vm.runInNewContext(grab('inboxPhotoUrl_') + '\n' + grab('inboxQuickClean_') + '\nthis.url = inboxPhotoUrl_; this.clean = inboxQuickClean_;', box);
  assert.equal(box.url('https://images.muslimabaya.com/inbox/202612/' + 'a1'.repeat(12) + '.jpg').length > 0, true);
  assert.equal(box.url('https://images.muslimabaya.com/images/uploads/x.jpg'), '');
  assert.equal(box.url('https://evil.example/inbox/202612/' + 'a'.repeat(24) + '.jpg'), '');
  const cleaned = JSON.parse(JSON.stringify(box.clean([' hi ', '', null, 'x'.repeat(1200)].concat(Array(40).fill('y')))));
  assert.equal(cleaned[0], 'hi');
  assert.equal(cleaned[1].length, 1000);
  assert.equal(cleaned.length, 30);
});
