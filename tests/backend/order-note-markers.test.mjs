// Order notes are capped at 220 characters. The markers the code reads back (META_PURCHASE_SENT, …, Fake) must
// never be cut off: on 19-12-2026 a long note lost META_PURCHASE_SENT, so the same Purchase went to Meta every
// 15 minutes and the owner was told it had not been sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');
const ctx = {};
vm.runInNewContext(src.slice(src.indexOf('function fitOrderNote_('), src.indexOf('function appendAutoCourierNote_(')) + ';this.f = fitOrderNote_;', ctx);
const fit = ctx.f;

test('markers survive a long note (the MA-20261218-3973 case)', () => {
  let note = 'STOCK_SETUP_MISSING: Elegant Dubai Silk Long Shirt for Women (Body 48 · Length 48 · Palazzo 40) — এই সাইজ স্টক প্যানেলে সেট করা নেই, স্টক নিজে মিলিয়ে নিন | AUTO_COURIER: Confirmed mode — Status=Confirmed করলে Steadfast ';
  for (const m of ['CAPI_OK', 'META_PURCHASE_SENT', 'TIKTOK_PURCHASE_SENT']) note = fit(note, m, 220);
  assert.ok(note.length <= 220);
  for (const m of ['CAPI_OK', 'META_PURCHASE_SENT', 'TIKTOK_PURCHASE_SENT', 'STOCK_SETUP_MISSING', 'AUTO_COURIER']) assert.ok(note.includes(m), m);
});

test('Fake is never lost, even with many markers', () => {
  let note = 'Fake order customer refused, very long explanation that goes on and on beyond forty characters';
  for (let i = 0; i < 30; i++) note = fit(note, 'MARK_' + i, 120);
  assert.ok(note.length <= 120);
  assert.match(note, /^Fake/);
  assert.ok(note.includes('MARK_29'));
});

test('short notes are unchanged', () => {
  assert.equal(fit('', 'CAPI_OK', 220), 'CAPI_OK');
  assert.equal(fit('AUTO_COURIER: x', 'CAPI_OK', 220), 'AUTO_COURIER: x | CAPI_OK');
});

test('a Purchase logged OK counts as sent (no second send)', () => {
  assert.match(src, /logged && logged\.result === 'OK' && !logged\.test\) \{\s*metaSent = true;\s*appendAutoCourierNote_\(sheet, row, 'META_PURCHASE_SENT'\);/);
  assert.match(src, /setValue\(fitOrderNote_\(prev, clean, 220\)\)/);
});
