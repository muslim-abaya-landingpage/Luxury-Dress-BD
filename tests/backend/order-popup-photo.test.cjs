// The order popup in the admin panel shows the product photo. Website orders store the product as
// "Name [Color: BLACK]" in the sheet, so the photo lookup must ignore the "[Color: …]" part.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../../admin-orders.html'), 'utf8');
function fnSource(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' exists');
  let depth = 0, i = html.indexOf('{', start);
  for (; i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) break; }
  return html.slice(start, i + 1);
}
const qpNameKey = new Function(fnSource('qpNameKey') + '; return qpNameKey;')();
const qpFindPhoto = new Function(fnSource('qpNameKey') + fnSource('qpColourKey') + fnSource('qpFindPhoto') + '; return qpFindPhoto;')();

test('the photo is found for a website order whose name carries [Color: …]', () => {
  const idx = { byId: {}, byName: { [qpNameKey('Elegant Dubai Silk Long Shirt for Women')]: 'https://img/x.webp' } };
  assert.equal(qpFindPhoto(idx, '', 'Elegant Dubai Silk Long Shirt for Women [Color: BLACK]'), 'https://img/x.webp');
  assert.equal(qpFindPhoto(idx, '', '1. Elegant Dubai Silk Long Shirt for Women [Color: BLACK] × 2'), 'https://img/x.webp');
  assert.equal(qpFindPhoto(idx, '', 'Some Other Dress [Color: RED]'), '');
});
