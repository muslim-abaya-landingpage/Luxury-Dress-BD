// One store schema per page, no self-made ratings, and Google can load the file product cards need.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '../..', f), 'utf8');

function runConfig(existing) {
  const added = [];
  const document = {
    querySelectorAll: () => existing.map((textContent) => ({ textContent })),
    createElement: () => ({}),
    head: { appendChild: (el) => added.push(JSON.parse(el.text)) },
  };
  const window = {};
  vm.runInNewContext(read('site-seo-config.js'), { window, document });
  return added;
}
// Plain string scan of our own index.html: the text between each JSON-LD opening tag and the next closing tag.
const homeSchemas = () => read('index.html').split('<script type="application/ld+json">').slice(1).map((part) => part.slice(0, part.indexOf('</script')));

test('homepage has exactly one OnlineStore and the script does not add another', () => {
  const blocks = homeSchemas();
  assert.ok(blocks.length >= 1);
  const nodes = blocks.flatMap((b) => { const d = JSON.parse(b); return d['@graph'] || [d]; });
  assert.equal(nodes.filter((n) => n['@type'] === 'OnlineStore').length, 1);
  assert.equal(runConfig(blocks).length, 0);
});

test('other pages get one OnlineStore with the same price range as the homepage', () => {
  const added = runConfig([]);
  assert.equal(added.length, 1);
  const home = homeSchemas().flatMap((b) => JSON.parse(b)['@graph'] || []).find((n) => n['@type'] === 'OnlineStore');
  assert.equal(added[0]['@id'], home['@id']);
  assert.equal(added[0].priceRange, home.priceRange);
});

test('the store never marks up reviews or ratings about itself', () => {
  for (const f of ['customer-reviews.js', 'site-seo-config.js']) assert.doesNotMatch(read(f), /aggregateRating|AggregateRating|"@type": "Review"/, f);
  for (const b of homeSchemas()) assert.doesNotMatch(b, /"(aggregateRating|review)"/);
});

test('robots.txt lets Google load product-links-data.js', () => {
  assert.match(read('robots.txt'), /^Allow: \/product-links-data\.js$/m);
});
