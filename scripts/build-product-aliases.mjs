// Build step: products whose link (slug) was changed in Product Manager keep their old links in
// `formerIds` (category-products.js). For each old link this writes a 301 redirect to the current one,
// both in _redirects (managed block) and in seo-redirects.json (read by functions/_middleware.js for
// /product/… paths), and removes a stale static page left under the old link so the redirect wins.
// Only the deployed copy is changed. Run after scripts/build-seo-settings.mjs.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,100}$/;
export const BEGIN = '# BEGIN Product link renames (automatic; from formerIds in category-products.js)';
export const END = '# END Product link renames';

/** [{from, to}] for every former link that is not the current link of any product. */
export function aliasPairs(catalog) {
  const current = new Set();
  const all = [];
  Object.keys(catalog || {}).forEach((cat) => (Array.isArray(catalog[cat]) ? catalog[cat] : []).forEach((p) => {
    if (!p || !ID.test(String(p.id || ''))) return;
    current.add(String(p.id));
    (Array.isArray(p.formerIds) ? p.formerIds : []).forEach((old) => { if (ID.test(String(old || ''))) all.push({ from: String(old), to: String(p.id) }); });
  }));
  const seen = new Set();
  return all.filter((x) => {
    const key = x.from.toLowerCase();
    if (x.from === x.to || current.has(x.from) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function withBlock(text, pairs) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clean = String(text || '').replace(new RegExp('\\n?' + esc(BEGIN) + '[\\s\\S]*?' + esc(END) + '\\n?', 'g'), '\n').replace(/\n{3,}/g, '\n\n');
  if (!pairs.length) return clean;
  const lines = pairs.map((x) => `/product/${x.from}  /product/${x.to}  301`);
  // At the top, so it is matched before any other rule.
  return BEGIN + '\n' + lines.join('\n') + '\n' + END + '\n\n' + clean.replace(/^\n+/, '');
}

export function run(dir = root) {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'category-products.js'), 'utf8'), ctx);
  const pairs = aliasPairs(ctx.window.CATEGORY_PRODUCTS);
  const redirectsFile = path.join(dir, '_redirects');
  const before = fs.existsSync(redirectsFile) ? fs.readFileSync(redirectsFile, 'utf8') : '';
  const after = withBlock(before, pairs);
  if (after !== before) fs.writeFileSync(redirectsFile, after);
  const jsonFile = path.join(dir, 'seo-redirects.json');
  let map = {};
  try { map = JSON.parse(fs.readFileSync(jsonFile, 'utf8')) || {}; } catch (e) { map = {}; }
  pairs.forEach((x) => { const key = '/product/' + x.from.toLowerCase(); if (!map[key]) map[key] = { to: '/product/' + x.to, code: 301 }; });
  fs.writeFileSync(jsonFile, JSON.stringify(map));
  let removed = 0;
  pairs.forEach((x) => { const f = path.join(dir, 'product', x.from + '.html'); if (fs.existsSync(f)) { fs.unlinkSync(f); removed++; } });
  console.log('Product link renames: ' + pairs.length + ' redirect(s), ' + removed + ' stale page(s) removed.');
  return pairs;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
