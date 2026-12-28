// Product Manager: a save that meets a change made elsewhere joins it, instead of asking the owner to start again.
const { test, expect } = require('@playwright/test');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const FILES = ['product-config.js', 'category-products.js', 'product-links-data.js', 'product-catalog-sections.js'];
const gitSha = (t) => { const b = Buffer.from(t); return crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length + '\0'), b])).digest('hex'); };
const read = (t) => { const w = {}; vm.runInNewContext(t, { window: w }); return Object.values(w.CATEGORY_PRODUCTS).flat(); };

async function open(page) {
  const repo = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')])), saves = [];
  const shas = () => Object.fromEntries(FILES.map((f) => [f, gitSha(repo[f])]));
  const head = () => crypto.createHash('sha1').update(JSON.stringify(repo)).digest('hex');
  await page.route('**/admin-guard.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdminGuard={require:function(){return Promise.resolve({ok:true,role:"admin"});}};' }));
  await page.route('**/admin-api.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MaAdmin={getSession:function(){return {token:"t",role:"admin"}},isLoggedIn:function(){return true},call:function(){return Promise.resolve({ok:true})},liveStockList:function(){return Promise.resolve({ok:true,rows:[]})},logout:function(){}};' }));
  for (const f of FILES) await page.route((u) => u.pathname === '/' + f, (r) => r.fulfill({ contentType: 'application/javascript', body: repo[f] }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, json: {} }));
  await page.route('**/api/catalog-state', (r) => r.fulfill({ json: { ok: true, version: 1, head: head(), shas: shas() } }));
  const fail = { next: false };
  await page.route('**/api/catalog-save', (r) => {
    const b = r.request().postDataJSON(), now = shas();
    if (FILES.some((f) => b.baseShas[f] !== now[f])) { saves.push('conflict'); return r.fulfill({ status: 409, json: { ok: false, error: 'CATALOG_CONFLICT', message: 'changed' } }); }
    if (fail.next) { fail.next = false; saves.push('failed'); return r.fulfill({ status: 502, json: { ok: false, error: 'PUBLISH_HTTP_500', message: 'GitHub is down' } }); }
    b.files.forEach((f) => { repo[f.path] = f.content; }); saves.push('saved');
    return r.fulfill({ json: { ok: true, version: 1, sha: head(), shas: shas(), live: true } });
  });
  await page.goto('/product-manager.html');
  await expect(page.locator('#pmSaveStatus')).toContainText('Ready');
  return { repo, saves, fail };
}
const list = read(fs.readFileSync(path.join(root, 'category-products.js'), 'utf8')).filter((p) => p.price && !p.isImageView && (!p.status || p.status === 'publish') && !p.priceByType);
/** Another tab or a website update: changes one product's price in the repository. */
function elsewhere(repo, id, price) {
  const t = repo['category-products.js'], at = t.search(new RegExp('id: "' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'));
  repo['category-products.js'] = t.slice(0, at) + t.slice(at).replace(/price: \d+/, 'price: ' + price);
}
/** A product far from the first row. */
const other = () => list[list.length - 1];
/** Opens the first product of the list. */
const edit = async (page) => { await page.locator('#pmAllRows tr').first().locator('.pm-row-title').click(); return page.locator('#pmEf_id').inputValue(); };

test('another product changed meanwhile: saved in one press, both changes kept', async ({ page }) => {
  const asked = []; page.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
  const { repo, saves } = await open(page);
  const id = await edit(page), mine = { id }, other = list.find((p) => p.id !== id); await page.fill('.pm-wp-name', 'Renamed Here');
  elsewhere(repo, other.id, 4321);
  await page.click('#pmEditUpdate');
  await expect.poll(() => saves.join()).toBe('conflict,saved');
  const now = read(repo['category-products.js']);
  expect(now.find((p) => p.id === mine.id).name).toBe('Renamed Here');
  expect(now.find((p) => p.id === other.id).price).toBe(4321);
  expect(now.length).toBe(read(fs.readFileSync(path.join(root, 'category-products.js'), 'utf8')).length);
  expect(asked.filter((m) => /somewhere else/.test(m))).toEqual([]);
  // Everything else is exactly as it was before.
  const plain = (l) => l.filter((p) => ![mine.id, other.id].includes(p.id)).map((p) => [p.id, p.name, p.price, p.image, p.isImageView]);
  expect(plain(now)).toEqual(plain(read(fs.readFileSync(path.join(root, 'category-products.js'), 'utf8'))));
  // And again after that save, in the same tab.
  elsewhere(repo, other.id, 5432); await page.fill('.pm-wp-name', 'Renamed Twice'); await page.click('#pmEditUpdate');
  await expect.poll(() => saves.join()).toBe('conflict,saved,conflict,saved');
  expect(read(repo['category-products.js']).find((p) => p.id === other.id).price).toBe(5432);
});

test('the same field changed on both sides: asks; Cancel saves nothing, OK saves mine', async ({ page }) => {
  let answer = false; const asked = [];
  page.on('dialog', (d) => { if (/somewhere else/.test(d.message())) { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); } return d.accept(); });
  const { repo, saves } = await open(page);
  const id = await edit(page), mine = read(repo['category-products.js']).find((p) => p.id === id); await page.fill('.pm-wp-name', 'Mine');
  repo['category-products.js'] = repo['category-products.js'].replace('name: ' + JSON.stringify(mine.name), 'name: "Theirs"');
  expect(read(repo['category-products.js']).some((p) => p.name === 'Theirs')).toBe(true);
  await page.click('#pmEditUpdate');
  await expect.poll(() => asked.length).toBe(1); expect(asked[0]).toContain('name');
  await expect(page.locator('#pmEditUpdate')).toBeEnabled();
  expect(saves).toEqual(['conflict']); await expect(page.locator('.pm-wp-name')).toHaveValue('Mine');
  answer = true; await page.click('#pmEditUpdate');
  await expect.poll(() => saves.join()).toBe('conflict,conflict,saved');
  expect(read(repo['category-products.js']).find((p) => p.id === mine.id).name).toBe('Mine');
});

test('Trash from the list: joins a change made elsewhere; a failed save says so and loses nothing', async ({ page }) => {
  const said = []; page.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  const { repo, saves, fail } = await open(page);
  const rows = page.locator('#pmAllRows tr'), pick = async (n) => { await rows.nth(n).locator('input[type=checkbox]').check(); };
  const before = read(repo['category-products.js']);
  // The save fails after the join: nothing is deleted, and the owner is told.
  elsewhere(repo, other().id, 4321); fail.next = true;
  await pick(0); await page.evaluate(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'trash')); s.value = 'trash'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.getByRole('button', { name: 'Apply', exact: true }).first().click();
  await expect.poll(() => saves.join()).toBe('conflict,failed');
  await expect.poll(() => said.some((m) => /NOT saved/.test(m))).toBe(true);
  // Again: now it is saved, and the price changed elsewhere is still there.
  if (!(await rows.first().locator('input[type=checkbox]').isChecked())) await pick(0);
  await page.evaluate(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'trash')); s.value = 'trash'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.getByRole('button', { name: 'Apply', exact: true }).first().click();
  await expect.poll(() => saves.join()).toBe('conflict,failed,conflict,saved');
  const now = read(repo['category-products.js']);
  expect(now.filter((p) => p.status === 'trash').length).toBe(before.filter((p) => p.status === 'trash').length + 1);
  expect(now.find((p) => p.id === other().id).price).toBe(4321);
});
