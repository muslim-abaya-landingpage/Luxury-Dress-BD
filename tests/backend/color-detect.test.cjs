// Smart Product Upload stage 2: colour suggestion from photo pixels (pure part of product-color-detect.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../../product-color-detect.js'), 'utf8'), ctx);
const C = ctx.window.MaColorDetect;

/** w×h picture: fill(x, y) → [r, g, b]. */
function picture(w, h, fill) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fill(x, y), i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; }
  return data;
}
const solid = (c) => picture(64, 80, () => c);

test('names the colours the shop sells', () => {
  const cases = [[[12, 12, 12], 'Black'], [[22, 30, 78], 'Navy'], [[112, 18, 38], 'Maroon'], [[84, 46, 31], 'Chocolate'],
    [[230, 150, 175], 'Pink'], [[84, 96, 42], 'Olive'], [[240, 240, 240], 'White']];
  for (const [rgb, name] of cases) assert.equal(C.dominant(solid(rgb), 64, 80).name, name, name);
});

test('a plain white studio background is ignored; the garment in the middle decides', () => {
  const data = picture(64, 80, (x, y) => (x > 18 && x < 46 && y > 8 && y < 72 ? [24, 34, 84] : [250, 250, 250]));
  const r = C.dominant(data, 64, 80);
  assert.equal(r.name, 'Navy');
  assert.ok(r.share > 0.9);
});

test('a white garment on a white background is still white (nothing else to pick)', () => {
  assert.equal(C.dominant(picture(64, 80, () => [248, 248, 246]), 64, 80).name, 'White');
});

test('a busy picture reports a low share so the page can warn', () => {
  const colours = [[200, 30, 40], [40, 140, 60], [40, 100, 200], [225, 173, 1], [110, 50, 140], [20, 20, 20], [245, 150, 180], [135, 206, 235]];
  const r = C.dominant(picture(64, 80, (x, y) => colours[(x * 7 + y * 3) % colours.length]), 64, 80);
  assert.ok(r.share < 0.25, 'share ' + r.share);
});

test('transparent or empty pictures give no suggestion', () => {
  const data = new Uint8ClampedArray(64 * 80 * 4); // alpha 0
  assert.equal(C.dominant(data, 64, 80), null);
});

test('palette names are unique and the nearest-colour lookup returns only palette names', () => {
  assert.equal(new Set(C.palette).size, C.palette.length);
  for (let i = 0; i < 200; i++) assert.ok(C.palette.includes(C.nameFromRgb((i * 53) % 256, (i * 97) % 256, (i * 193) % 256)));
});

test('automatic colour rows: a new colour becomes a row, the same colour stays an extra view', () => {
  const P = (rows, photos, found) => { const r = C.planRows(rows, photos, found); return r && JSON.parse(JSON.stringify(r.map((x) => [x.colorLabel, x.image]))); };
  // One-colour product with detail shots: nothing changes.
  assert.equal(P([], ['m', 'a', 'b'], { m: { name: 'Navy' }, a: { name: 'Navy' }, b: { name: 'Navy' } }), null);
  // No rows yet, two colours in the photos: main + the new colour, detail of main stays a plain photo.
  assert.deepEqual(P([], ['m', 'a', 'b'], { m: { name: 'Navy' }, a: { name: 'Navy' }, b: { name: 'Pink' } }), [['Navy', 'm'], ['Pink', 'b']]);
  // Existing rows kept as they are; only unlinked photos of new colours are added.
  assert.deepEqual(P([{ colorLabel: 'Dark Teal', image: 'm' }, { colorLabel: 'Multicolor', image: 'x' }], ['m', 'x', 'n1', 'n2', 'n3'],
    { n1: { name: 'Red' }, n2: { name: 'Blue' }, n3: { name: 'Red' } }), [['Dark Teal', 'm'], ['Multicolor', 'x'], ['Red', 'n1'], ['Blue', 'n2']]);
  // A colour row without a photo gets the matching photo instead of a duplicate row.
  assert.deepEqual(P([{ colorLabel: 'Black', image: 'm' }, { colorLabel: 'maroon', image: '' }], ['m', 'p'], { p: { name: 'Maroon' } }), [['Black', 'm'], ['maroon', 'p']]);
  // Unreadable photos (no colour found) change nothing.
  assert.equal(P([{ colorLabel: 'Black', image: 'm' }], ['m', 'p'], {}), null);
});

test('a lifestyle photo: room colours at the edges are discounted, the garment in the middle wins', () => {
  // Green plants / walls fill the sides and part of the middle; a maroon dress is in the centre.
  const data = picture(64, 80, (x, y) => (x > 22 && x < 42 && y > 14 ? [112, 20, 40] : [60, 120, 60]));
  assert.equal(C.dominant(data, 64, 80).name, 'Maroon');
});

test('a model\'s face and hands are not taken as the garment colour', () => {
  const data = picture(64, 80, (x, y) => {
    if (y < 22 && x > 24 && x < 40) return [224, 172, 140]; // face
    if (x > 18 && x < 46) return (y > 40 && y < 46 && (x < 22 || x > 42)) ? [224, 172, 140] : [22, 30, 78]; // hands, navy dress
    return [250, 250, 250];
  });
  assert.equal(C.dominant(data, 64, 80).name, 'Navy');
});

test('a garment with two strong, different colours is named as a print after its main colour', () => {
  const data = picture(64, 80, (x, y) => (x < 10 || x > 54 ? [250, 250, 250] : ((Math.floor(x / 3) + Math.floor(y / 3)) % 5 < 3 ? [255, 250, 215] : [190, 30, 100])));
  const r = C.dominant(data, 64, 80);
  assert.equal(r.print, true);
  assert.match(r.name, /^(Cream|White) Print$/);
});

test('a colour name is checked against its photo: clear mismatches only', () => {
  const see = (rgb) => C.dominant(solid(rgb), 64, 80);
  assert.equal(C.nameFits('Blue', see([244, 217, 226])), false, 'the pink dress sold as Blue');
  assert.equal(C.nameFits('Beige', see([88, 124, 127])), false, 'the teal dress sold as Beige');
  assert.equal(see([88, 124, 127]).name, 'Teal');
  assert.equal(see([232, 205, 191]).name, 'Peach');
  for (const [name, rgb] of [['Baby Pink', [245, 225, 236]], ['Burgundy', [103, 41, 47]], ['Classic Black', [37, 35, 44]], ['Navy Blue', [33, 44, 67]], ['Purple', [163, 126, 199]], ['Rust Brown', [153, 92, 71]]]) assert.equal(C.nameFits(name, see(rgb)), true, name);
  for (const name of ['Multicolor', 'Black / White', 'White & Pink', 'নীল', '']) assert.equal(C.nameFits(name, see([40, 100, 200])), null, name + ' is not judged');
});

test('real shop photos: sky-blue stripes, denim blue and royal blue each get their own colour', () => {
  const see = (rgb) => C.dominant(solid(rgb), 64, 80);
  const royal = see([44, 89, 177]), sky = see([158, 188, 242]), sky2 = see([194, 213, 247]), denim = see([99, 128, 159]);
  assert.equal(sky.name, 'Sky Blue');
  assert.equal(sky2.name, 'Sky Blue');
  assert.equal(denim.name, 'Denim Blue');
  const rows = C.planRows([{ colorLabel: 'Blue', image: 'r' }], ['r', 's', 's2', 'd', 'd2'], { r: royal, s: sky, s2: sky2, d: denim, d2: denim });
  assert.deepEqual(Array.from(rows, (r) => r.colorLabel + ':' + r.image), ['Blue:r', 'Sky Blue:s', 'Denim Blue:d']);
});

test('white photos with a colour cast stay one colour; a black row does not hide a new shade', () => {
  const a = C.dominant(solid([218, 191, 194]), 64, 80), b = C.dominant(solid([197, 251, 254]), 64, 80);
  assert.equal(C.otherShade({ ...a, name: 'White' }, { ...b, name: 'White' }), false);
  const found = { k: { name: 'Black', hex: '#141414' }, r: { name: 'Blue', hex: '#2c59b1' }, n: { name: 'Blue', hex: '#7fb0d8' } };
  const rows = C.planRows([{ colorLabel: 'Black', image: 'k' }, { colorLabel: 'Blue', image: 'r' }], ['k', 'r', 'n'], found);
  assert.equal(rows.length, 3);
});

test('a striped royal-blue photo does not hide a denim-blue one', () => {
  const royal = { name: 'Blue Check', hex: '#2c59b1', print: true, check: true, sig: [1], colors: ['Blue'] }, denim = { name: 'Denim Blue', hex: '#65819e', colors: [] };
  assert.equal(C.otherShade(denim, royal), true);
  assert.deepEqual(Array.from(C.planRows([{ colorLabel: 'Blue', image: 'r' }], ['r', 'd'], { r: royal, d: denim }), (r) => r.colorLabel), ['Blue', 'Denim Blue']);
});

test('two clearly different shades with one name become two colours; whites in other light do not', () => {
  const x = { name: 'Sky Blue', hex: '#a4b7ee' }, y = { name: 'Sky Blue', hex: '#9ddef1' };
  const rows = C.planRows([], ['a', 'b', 'c'], { a: x, b: y, c: y });
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].colorLabel, rows[1].colorLabel);
  assert.equal(C.planRows([{ colorLabel: 'White', image: 'a' }], ['a', 'b'], { a: { name: 'White', hex: '#c7c9c9' }, b: { name: 'White', hex: '#f8f0f4' } }), null);
});

test('renaming touches only the asked rows and never makes two colours with one name', () => {
  const pink = C.dominant(solid([245, 150, 180]), 64, 80);
  const out = C.renameRows([{ colorLabel: 'Blue', image: 'a' }, { colorLabel: 'Pink', image: 'b' }], { a: pink, b: pink }, [0]);
  assert.equal(out.rows[1].colorLabel, 'Pink');
  assert.notEqual(out.rows[0].colorLabel, 'Pink');
  assert.notEqual(out.rows[0].colorLabel, 'Blue');
  assert.equal(out.renamed.length, 1);
});

test('every possible garment colour gets a name, and common shop shades get their own', () => {
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) assert.ok(C.nameFromRgb(r, g, b));
  for (const [name, rgb] of [['Turquoise', [64, 200, 200]], ['Bottle Green', [12, 68, 48]], ['Dusty Pink', [205, 150, 155]], ['Coral', [248, 122, 98]], ['Sage', [150, 165, 135]], ['Hot Pink', [238, 62, 148]], ['Light Blue', [175, 200, 225]]]) assert.equal(C.nameFromRgb(...rgb), name);
  for (const name of C.palette) assert.notEqual(C.nameFits(name, C.dominant(solid([0, 0, 0]), 64, 80)), undefined);
});

/** A light checked dress in the middle of a white picture: bands of colour a across and b down. */
function checked(w, a, b, shift = 0) {
  const h = Math.round(w * 1.3), k = 200 / w, n = w < 200 ? 6 : 1; // the small copy is averaged, as a browser does
  const at = (X, Y) => {
    if (X < 50 || X > 150 || Y < 20 || Y > 245) return [252, 252, 252];
    const on = (v) => (v + shift) % 10 < 3, base = [236, 234, 230];
    return base.map((v, i) => Math.round(on(Y) && on(X) ? (a[i] + b[i]) / 2 : on(Y) ? a[i] : on(X) ? b[i] : v));
  };
  return { h, d: picture(w, h, (x, y) => {
    const sum = [0, 0, 0];
    for (let q = 0; q < n * n; q++) at(Math.floor((x + (q % n) / n) * k), Math.floor((y + Math.floor(q / n) / n) * k)).forEach((v, i) => { sum[i] += v / n / n; });
    return sum;
  }) };
}
const look = (a, b, shift) => { const s = checked(64, a, b, shift), l = checked(200, a, b, shift); return C.describe(s.d, 64, s.h, l.d, 200, l.h); };

test('light checked fabrics are named after their checks and every different one gets its own colour', () => {
  const peach = [238, 190, 165], mint = [150, 220, 212], sky = [190, 210, 232], pink = [240, 185, 210], lilac = [215, 180, 225];
  const found = { a: look(peach, sky), a2: look(peach, sky, 3), b: look(mint, pink), c: look(peach, lilac) };
  for (const k of Object.keys(found)) { assert.ok(found[k].check, k + ' ' + found[k].name); assert.match(found[k].name, / Check$/); }
  assert.equal(C.sameColour(found.a, found.a2), true);
  assert.equal(C.sameColour(found.a, found.c), false);
  const rows = C.planRows([], ['a', 'a2', 'b', 'c'], found);
  assert.deepEqual(Array.from(rows, (r) => r.image), ['a', 'b', 'c']);
  assert.equal(new Set(Array.from(rows, (r) => r.colorLabel)).size, 3);
  // Next to colours the owner already has.
  const more = C.planRows([{ colorLabel: 'White', image: 'b' }], ['b', 'c'], found);
  assert.equal(more.length, 2);
  assert.equal(C.nameFits('White', found.b), false);
  assert.equal(C.nameFits('White Check', found.b), true);
});

test('a plain white or silver dress is not taken for a patterned one', () => {
  for (const c of [[240, 240, 240], [214, 212, 212], [186, 186, 189]]) {
    const pic = (w) => picture(w, Math.round(w * 1.3), (x, y) => { const s = Math.round(6 * Math.sin(x / w * 40) + 4 * Math.sin(y / w * 25)); return c.map((v) => v + s - 6); });
    const r = C.describe(pic(64), 64, 83, pic(200), 200, 260);
    assert.ok(!r.sig, r.name);
  }
});
