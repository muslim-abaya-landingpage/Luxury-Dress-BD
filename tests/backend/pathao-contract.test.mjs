import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pathao = fs.readFileSync(new URL('../../apps-script/PathaoCourier.gs', import.meta.url), 'utf8');
const setup = fs.readFileSync(new URL('../../apps-script/SetupStatus.gs', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../../admin-setup.html', import.meta.url), 'utf8');

test('Pathao adapter reads credentials from Script Properties and never hardcodes secrets', () => {
  for (const key of ['PATHAO_CLIENT_ID', 'PATHAO_CLIENT_SECRET', 'PATHAO_USERNAME', 'PATHAO_PASSWORD', 'PATHAO_STORE_ID']) {
    assert.match(pathao, new RegExp(`getProperty\\(['"]${key}['"]\\)`));
  }
  assert.match(pathao, /issue-token/);
  assert.match(pathao, /PATHAO_ACCESS_TOKEN/);
  assert.doesNotMatch(pathao, /client_secret\s*:\s*['"][^'"$]+['"]/);
});

test('Pathao adapter has order and tracking routes while setup test does not create an order', () => {
  assert.match(pathao, /function pathaoCreateOrder_\(order\)/);
  assert.match(pathao, /function pathaoTrackOrder_\(identifier\)/);
  assert.match(setup, /testPathao: function/);
  assert.match(setup, /pathaoIssueToken_\(\)/);
  assert.doesNotMatch(setup, /testPathao:[\s\S]*pathaoCreateOrder_/);
});

test('admin setup exposes Pathao status and safe provider test controls', () => {
  assert.match(setup, /id: 'pathao'/);
  assert.match(html, /data-action="testPathao"/);
  assert.match(html, /PATHAO_CLIENT_ID/);
  assert.match(html, /data-action="testWhatsApp"/);
});
