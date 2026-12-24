// The spoken new-order alert: the sentence is right and every recording it can ask for exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../..');
require(path.join(root, 'admin-order-voice.js'));
const V = globalThis.MaOrderVoice;
const has = (id) => fs.existsSync(path.join(root, 'audio/order-voice', id + '.mp3'));

test('the sentence says who ordered and the amount in Bangla words', () => {
  assert.equal(V.sentence({ count: 1, name: 'Mst. Ayesha Akter', total: 1250 }),
    'আপনার একটি নতুন অর্ডার এসেছে। অর্ডার করেছেন মোসাম্মৎ আয়েশা আক্তার। মোট মূল্য এক হাজার দুইশো পঞ্চাশ টাকা।'.normalize('NFC').replace(/\u09AF\u09BC/g, '\u09DF'));
  assert.match(V.sentence({ count: 1, name: '', total: 999 }), /এসেছে। মোট মূল্য .*শো নিরানব্বই টাকা।$/);
  assert.equal(V.sentence({ count: 3 }), 'আপনার তিনটি নতুন অর্ডার এসেছে।');
  assert.equal(V.sentence({}), 'আপনার একটি নতুন অর্ডার এসেছে।');
});

test('different spellings of a name use the same recording; an unknown name goes to the browser voice', () => {
  for (const n of ['Ayesha', 'AISHA', 'আয়েশা', 'আয়শা']) assert.deepEqual(V.plan({ name: n }), ['p-new', 'p-by', 'n-ayesha'], n);
  assert.deepEqual(V.plan({ name: 'মোঃ রফিকুল ইসলাম' }), ['p-new', 'p-by', 'n-mohammad', 'n-rafiqul', 'n-islam']);
  assert.equal(V.plan({ name: 'Zxqv Khan' })[2].latin, 'Zxqv Khan');
  assert.deepEqual(V.plan({ name: '<b>0171</b> 😀' }).slice(0, 1), ['p-new']);
});

test('every recording exists: phrases, all amounts up to 99,999 and all names', () => {
  const ids = Object.keys(V.recordings());
  assert.deepEqual(ids.filter((id) => !has(id)), []);
  const names = V.NAMES.map((n) => n.split('|')[0]);
  assert.equal(new Set(names).size, names.length, 'no name is listed twice');
  const files = fs.readdirSync(path.join(root, 'audio/order-voice')).filter((f) => f.endsWith('.mp3'));
  assert.equal(files.length, ids.length, 'no left-over recording');
  assert.deepEqual(V.plan({ total: 1250 }), ['p-new', 'p-total', 't-1', 'a-250']);
  assert.deepEqual(V.plan({ total: 2000 }), ['p-new', 'p-total', 't-2', 'p-taka']);
  assert.deepEqual(V.plan({ total: 35143 }), ['p-new', 'p-total', 'd-35', 'p-thousand', 'h-1', 'd-43', 'p-taka']);
  for (const total of [1, 60, 100, 799, 1000, 1250, 10005, 99999]) for (const id of V.plan({ total })) assert.ok(has(id), total + ' ' + id);
  assert.deepEqual(V.plan({ total: 100000 }), ['p-new']);
});
