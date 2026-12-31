// Products are renamed and repriced from the admin panel, so tests must not hardcode a link code or a price.
// product('DR-01') returns the current catalog entry, also when 'DR-01' is now only one of its formerIds.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const win = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8'), { window: win });
const CATALOG = win.CATEGORY_PRODUCTS || {};

function product(code) {
  const all = Object.values(CATALOG).flat().filter(Boolean);
  const hit = all.find((p) => p.id === code) || all.find((p) => (p.formerIds || []).includes(code));
  if (!hit) throw new Error('Test product is no longer in category-products.js: ' + code);
  return hit;
}

const SOURCE = fs.readFileSync(path.join(__dirname, '../../category-products.js'), 'utf8');
/** Lists show the newest upload first, so the first row changes with every new product. This serves the catalog
 *  with one product as the newest, for tests that work on the first row. */
async function pinFirst(page, code) {
  const id = product(code).id;
  const body = SOURCE + '\n(function(){Object.values(window.CATEGORY_PRODUCTS).forEach(function(l){l.forEach(function(p){if(p&&p.id===' +
    JSON.stringify(id) + ')p.addedAt=4000000000000;});});})();\n';
  await page.route(/\/category-products\.js(\?.*)?$/, (r) => r.fulfill({ contentType: 'application/javascript', body }));
}

module.exports = { product, pinFirst };
