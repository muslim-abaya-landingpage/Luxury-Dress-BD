/**
 * Landing pages in D1 (tables of migrations/d1/0007_landing_pages.sql). Errors carry a code the admin page
 * can explain; every save checks the version the editor started from.
 */
import { TEMPLATE_LIST } from './templates.js';

export const TEMPLATES = TEMPLATE_LIST.map(({ id, name, note, fits }) => ({ id, name, note, fits }));
export const LIMITS = { name: 120, slug: 80, title: 160, subtitle: 300, offer: 160, description: 4000, seoTitle: 120, seoDescription: 320, images: 12, imageUrl: 500, actor: 80 };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function fail(code) { return Object.assign(new Error(code), { code }); }

const line = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

export function slugify(value) {
  return String(value || '').normalize('NFKD').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, LIMITS.slug).replace(/-+$/, '');
}

function cleanSlug(value) {
  const slug = slugify(value);
  if (!SLUG.test(slug) || slug.length < 2) throw fail('BAD_SLUG');
  return slug;
}

/** Only the owner's own texts, photos and SEO. A price, stock, size or colour sent here is dropped on purpose. */
export function cleanOverrides(input) {
  const o = input && typeof input === 'object' ? input : {};
  const out = {};
  ['title', 'offer', 'seoTitle', 'seoDescription'].forEach((k) => { const v = line(o[k], LIMITS[k]); if (v) out[k] = v; });
  ['subtitle', 'description'].forEach((k) => { const v = text(o[k], LIMITS[k]); if (v) out[k] = v; });
  if (Array.isArray(o.images)) {
    const images = [];
    o.images.forEach((u) => {
      u = String(u || '').trim();
      if (!u) return;
      if (u.length > LIMITS.imageUrl || !(/^https:\/\/[^\s"'<>\\]+$/i.test(u) || /^\/(?!\/)[^"<>\\]+$/.test(u))) throw fail('BAD_IMAGE');
      if (images.indexOf(u) < 0) images.push(u);
    });
    if (images.length > LIMITS.images) throw fail('TOO_MANY_IMAGES');
    if (images.length) out.images = images;
  }
  if (o.noindex === true) out.noindex = true;
  return out;
}

function toPage(r) {
  let overrides = {};
  try { overrides = JSON.parse(r.overrides_json) || {}; } catch (e) {}
  return { id: r.id, slug: r.slug, name: r.name, productId: r.product_id, template: r.template, status: r.status, overrides, version: r.version, createdAt: r.created_at, updatedAt: r.updated_at, publishedAt: r.published_at };
}

export async function listPages(db) {
  const { results } = await db.prepare("SELECT * FROM landing_pages WHERE status <> 'deleted' ORDER BY updated_at DESC, id LIMIT 500").all();
  return results.map(toPage);
}

/** {id: {name, slug, status}} with deleted pages too, so old orders keep their page name. */
export async function pageNames(db) {
  const { results } = await db.prepare('SELECT id, name, slug, status FROM landing_pages ORDER BY updated_at DESC LIMIT 1000').all();
  return Object.fromEntries(results.map((r) => [r.id, { name: r.name, slug: r.slug, status: r.status }]));
}

export async function getPage(db, id) {
  const r = await db.prepare("SELECT * FROM landing_pages WHERE id = ? AND status <> 'deleted'").bind(String(id || '')).first();
  if (!r) throw fail('PAGE_NOT_FOUND');
  return toPage(r);
}

/** The page at an address: {page}, {redirect} for an old address of a published page, or null. */
export async function findBySlug(db, slug) {
  slug = String(slug || '').toLowerCase();
  if (!SLUG.test(slug)) return null;
  const r = await db.prepare("SELECT * FROM landing_pages WHERE slug = ? AND status = 'published'").bind(slug).first();
  if (r) return { page: toPage(r) };
  const old = await db.prepare("SELECT p.slug FROM landing_page_slugs s JOIN landing_pages p ON p.id = s.page_id WHERE s.slug = ? AND p.slug <> s.slug AND p.status = 'published'").bind(slug).first();
  return old ? { redirect: old.slug } : null;
}

async function slugTaken(db, slug, ownId) {
  const r = await db.prepare('SELECT id FROM landing_pages WHERE slug = ? AND id <> ? UNION ALL SELECT page_id FROM landing_page_slugs WHERE slug = ? AND page_id <> ? LIMIT 1').bind(slug, ownId, slug, ownId).first();
  return !!r;
}

/** base, base-2, base-3 … : the first address no page uses or has used. */
export async function freeSlug(db, base, ownId = '') {
  base = slugify(base) || 'page';
  if (base.length < 2) base = 'page-' + base;
  for (let n = 1; n <= 200; n++) {
    const tail = n === 1 ? '' : '-' + n;
    const slug = base.slice(0, LIMITS.slug - tail.length).replace(/-+$/, '') + tail;
    if (!(await slugTaken(db, slug, ownId))) return slug;
  }
  throw fail('SLUG_TAKEN');
}

function newId() {
  return 'lp_' + Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function cleanTemplate(value) {
  if (!TEMPLATES.some((t) => t.id === value)) throw fail('BAD_TEMPLATE');
  return value;
}

/** Only one of two people saving the same address at once can win; the other gets SLUG_TAKEN. */
async function guard(run) {
  try { return await run(); } catch (e) {
    if (/UNIQUE constraint failed/i.test(String(e && e.message))) throw fail('SLUG_TAKEN');
    throw e;
  }
}

export async function createPage(db, input, { now, actor }) {
  const id = newId();
  const name = line(input.name, LIMITS.name);
  if (!name) throw fail('BAD_NAME');
  const template = cleanTemplate(input.template || TEMPLATES[0].id);
  const overrides = cleanOverrides(input.overrides);
  let slug;
  if (input.slug) {
    slug = cleanSlug(input.slug);
    if (await slugTaken(db, slug, id)) throw fail('SLUG_TAKEN');
  } else slug = await freeSlug(db, input.slugBase || name);
  await guard(() => db.batch([
    db.prepare('INSERT INTO landing_pages (id, slug, name, product_id, template, status, overrides_json, version, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
      .bind(id, slug, name, String(input.productId), template, 'draft', JSON.stringify(overrides), now, now, actor),
    db.prepare('INSERT INTO landing_page_slugs (slug, page_id, created_at) VALUES (?, ?, ?)').bind(slug, id, now),
  ]));
  return getPage(db, id);
}

export async function updatePage(db, id, input, { now, actor }) {
  const page = await getPage(db, id);
  if (Number(input.version) !== page.version) throw fail('CONFLICT');
  const name = input.name === undefined ? page.name : line(input.name, LIMITS.name);
  if (!name) throw fail('BAD_NAME');
  const slug = input.slug === undefined ? page.slug : cleanSlug(input.slug);
  if (slug !== page.slug && await slugTaken(db, slug, id)) throw fail('SLUG_TAKEN');
  const template = input.template === undefined ? page.template : cleanTemplate(input.template);
  const productId = input.productId === undefined ? page.productId : String(input.productId);
  const overrides = input.overrides === undefined ? page.overrides : cleanOverrides(input.overrides);
  const [done] = await guard(() => db.batch([
    db.prepare("UPDATE landing_pages SET name = ?, slug = ?, template = ?, product_id = ?, overrides_json = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ? AND status <> 'deleted'")
      .bind(name, slug, template, productId, JSON.stringify(overrides), now, actor, id, page.version),
    // Runs only if the update above did (same version check), so a refused save leaves no stray address behind.
    db.prepare('INSERT OR IGNORE INTO landing_page_slugs (slug, page_id, created_at) SELECT slug, id, ? FROM landing_pages WHERE id = ? AND version = ?').bind(now, id, page.version + 1),
  ]));
  if (!done.meta.changes) throw fail('CONFLICT');
  return getPage(db, id);
}

// New status → the statuses it can come from. A published page must go offline before it can be deleted, and an
// archived page comes back as a draft before it can be published again.
const MOVES = { published: ['draft'], draft: ['published', 'archived'], archived: ['draft', 'published'], deleted: ['draft', 'archived'] };

export async function setStatus(db, id, status, { now, actor }) {
  const page = await getPage(db, id);
  if (page.status === status) return page;
  if (MOVES[status].indexOf(page.status) < 0) throw fail('BAD_STATUS');
  const statements = [db.prepare('UPDATE landing_pages SET status = ?, slug = ?, published_at = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE id = ? AND version = ? AND status = ?')
    .bind(status, status === 'deleted' ? 'deleted-' + id : page.slug, status === 'published' ? now : page.publishedAt, now, actor, id, page.version, page.status)];
  // A deleted page frees its addresses for a new page.
  if (status === 'deleted') statements.push(db.prepare("DELETE FROM landing_page_slugs WHERE page_id = ? AND EXISTS (SELECT 1 FROM landing_pages WHERE id = ? AND status = 'deleted')").bind(id, id));
  const [done] = await db.batch(statements);
  if (!done.meta.changes) throw fail('CONFLICT');
  return status === 'deleted' ? null : getPage(db, id);
}
