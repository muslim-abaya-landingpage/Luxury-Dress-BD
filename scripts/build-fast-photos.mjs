// Cloudflare build step (run first by scripts/build-cloudflare.mjs): small copies of every catalog photo.
//
// Photos uploaded in Product Manager live on the image host (R2) in full size only. The storefront also needs them
// as 16 px colour dots, 80 px category tiles, gallery thumbnails and phone-sized cards, and used to download the
// full photo for each of those. This step makes the small copies at every deploy, so a new product is covered by
// itself; nothing has to be set per product.
//
//   images/fast/<id>-t.webp   240 px  colour dots, category tiles, gallery thumbnails
//   images/fast/<id>-c.webp   540 px  product cards on phones
//   images/fast/<id>-m.webp   900 px  main product photo on phones
//   fast-photos.js            window.MA_FAST_PHOTOS = {"<photo>": "<id>-<sizes>"}, read by maFastPhoto() (product-utils.js)
//
// Neither is in git. Safety: a photo that cannot be read, a missing sharp or a slow image host only means that the
// original photo is used, exactly as before; this step never fails the deploy.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {loadSharp} from './build-home-prerender.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SIZES = {t: {width: 240, quality: 62}, c: {width: 540, quality: 74}, m: {width: 900, quality: 78}};
const VERSION = '1'; // change when SIZES change, so browsers do not keep the old copies
const PARALLEL = 10;
const TIME_LIMIT_MS = 120000;

/** The same photo written as "/images/a.webp", "images/a.webp" or with the site's address has one key (photoKey in product-utils.js). */
export function photoKey(url) {
  return String(url || '').replace(/^https?:\/\/(www\.)?muslimabaya\.com/i, '').replace(/[?#].*$/, '').replace(/^\.?\/+/, '');
}

/** Map of photo key -> sizes needed ("t", "tc", "tm" …) for the published products. */
export function wantedPhotos(catalog) {
  const want = new Map();
  const add = (url, kinds) => {
    const key = photoKey(url);
    if (!key || /^data:/i.test(key) || !/\.(webp|jpe?g|png|avif)$/i.test(key)) return;
    if (/^https?:/i.test(key) ? !/^https:\/\/images\.muslimabaya\.com\//i.test(key) : !/^images\//.test(key)) return;
    want.set(key, [...new Set((want.get(key) || '') + kinds)].sort().join(''));
  };
  for (const p of Object.values(catalog).flat()) {
    if (!p) continue;
    const remote = (u) => /^https?:/i.test(photoKey(u)); // photos in the repository already have card and phone copies
    const card = p.imageCard || p.image;
    add(card, remote(card) ? 'tc' : 't');
    add(p.image, remote(p.image) ? 'tm' : 't');
    (Array.isArray(p.images) ? p.images : []).forEach((u) => add(u, 't'));
    (Array.isArray(p.colorVariants) ? p.colorVariants : []).forEach((v) => v && add(v.image, 't'));
    (Array.isArray(p.variations) ? p.variations : []).forEach((v) => v && add(v.image, 't'));
  }
  return want;
}

export function loadCatalog() {
  const ctx = {window: {}, console};
  vm.createContext(ctx);
  for (const file of ['product-config.js', 'product-utils.js', 'category-products.js', 'product-links-data.js', 'product-catalog-sync.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), ctx, {filename: file});
  }
  const w = ctx.window;
  return w.maCatalog.normalizeAll(w.CATEGORY_PRODUCTS, w.PRODUCT_LINKS_DATA || w.PRODUCT_IMAGE_LISTS || {});
}

async function readPhoto(key, fetchImpl) {
  if (!/^https:/i.test(key)) return fs.readFileSync(path.join(root, decodeURIComponent(key)));
  const res = await fetchImpl(key, {signal: AbortSignal.timeout(15000)});
  if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) throw new Error('HTTP ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

/** Makes the copies and returns {map, made, failed}. */
export async function makeFastPhotos(want, {sharp, fetchImpl = globalThis.fetch, dir = path.join(root, 'images', 'fast'), timeLimit = TIME_LIMIT_MS} = {}) {
  const map = {};
  let made = 0, failed = 0, firstError = '';
  if (!sharp) return {map, made, failed: want.size, firstError: 'sharp not available'};
  fs.mkdirSync(dir, {recursive: true});
  const queue = [...want];
  const stopAt = Date.now() + timeLimit;
  await Promise.all(Array.from({length: PARALLEL}, async () => {
    while (queue.length) {
      const [key, kinds] = queue.shift();
      if (Date.now() > stopAt) { failed++; continue; }
      try {
        const buf = await readPhoto(key, fetchImpl);
        const id = crypto.createHash('sha256').update(VERSION + key).digest('hex').slice(0, 12);
        let ok = '';
        for (const kind of kinds) {
          const out = await sharp(buf).rotate().resize({width: SIZES[kind].width, withoutEnlargement: true}).webp({quality: SIZES[kind].quality, effort: 4}).toBuffer();
          if (out.length >= buf.length) continue; // the original is already smaller
          fs.writeFileSync(path.join(dir, `${id}-${kind}.webp`), out);
          ok += kind;
          made++;
        }
        if (ok) map[key] = id + '-' + ok;
      } catch (e) {
        failed++;
        firstError = firstError || String((e && e.message) || e).slice(0, 100);
      }
    }
  }));
  return {map: Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1))), made, failed, firstError};
}

const TAG = '<script defer src="/fast-photos.js"></script>';
/** Pages that draw products load the list just before product-utils.js. */
export function addScriptTag(html) {
  if (html.includes('fast-photos.js')) return html;
  return html.replace(/([ \t]*)(<script\b[^>]*\bsrc="[^"]*\b(?:product-utils|home-catalog-utils\.min)\.js[^"]*"[^>]*><\/script>)/, (m, pad, tag) => `${pad}${TAG}\n${pad}${tag}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const want = wantedPhotos(loadCatalog());
    const started = Date.now();
    const {map, made, failed, firstError} = await makeFastPhotos(want, {sharp: await loadSharp()});
    fs.writeFileSync(path.join(root, 'fast-photos.js'), 'window.MA_FAST_PHOTOS=' + JSON.stringify(map).replace(/</g, '\\u003c') + ';\n');
    let pages = 0;
    for (const file of fs.readdirSync(root).filter((f) => f.endsWith('.html') && !/^(admin|product-manager|product-links|stock-analytics|apps-script)/.test(f))) {
      const html = fs.readFileSync(path.join(root, file), 'utf8');
      const out = addScriptTag(html);
      if (out !== html) { fs.writeFileSync(path.join(root, file), out); pages++; }
    }
    console.log(`fast-photos: ${made} small copies of ${Object.keys(map).length}/${want.size} photos in ${((Date.now() - started) / 1000).toFixed(1)} s, ${pages} pages` +
      (failed ? `; ${failed} photo(s) keep the original (${firstError || 'time limit'})` : ''));
  } catch (e) {
    console.log('fast-photos: skipped, original photos are used (' + String((e && e.message) || e).slice(0, 160) + ')');
  }
}
