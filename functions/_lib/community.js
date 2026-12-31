/**
 * Community feed (/community): customer posts (outfit reviews, styling looks, polls, questions), photos,
 * reactions, comments, poll votes and saved looks, kept in the free Cloudflare D1 database (env.STOCK_DB).
 *
 * - Reading the feed is public. Every write needs a signed-in customer: the sign-in token is checked once
 *   with Apps Script (RecordType=AuthVerify) and remembered for 30 minutes (only a hash of it is stored).
 * - New posts wait for the owner's approval (Admin → Community). Comments show at once; the owner can hide them.
 * - A post tagged with one of the customer's own delivered orders gets the "Verified" badge.
 * - Approved reviews from the Reviews sheet are shown in the feed too (read-only text and photos), and can be
 *   reacted to and commented on like any other post.
 * - The owner can add a real customer's photo received on Messenger / WhatsApp / Facebook (admin_create), with the
 *   customer's permission. "Verified" is given only when an order number is entered.
 * - The home page strip (community-lookbook.js) reads ?photos=1; a visitor without an account can give one love per
 *   browser (guest_love), limited per network.
 * - Counts (reactions, comments, votes) are real; nothing is seeded or invented.
 */
export const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO6on1cactlDgJDhoRLndCh3kK_hz/exec';
export const PHOTO_RE = /^https:\/\/images\.muslimabaya\.com\/reviews\/\d{4}\/[a-f0-9-]{36}\.webp$/;
export const VIDEO_RE = /^https:\/\/images\.muslimabaya\.com\/reviews\/\d{4}\/[a-f0-9-]{36}\.(?:mp4|webm)$/;
export const KINDS = ['review', 'look', 'poll', 'question'];
export const REACTIONS = ['love', 'dua', 'like'];
const PAGE = 12;
const AUTH_TTL_MS = 30 * 60 * 1000;
const LIMITS = { post: { n: 5, ms: 24 * 3600e3 }, comment: { n: 30, ms: 3600e3 }, video: { n: 4, ms: 24 * 3600e3 } };

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS cm_posts (id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', photos TEXT NOT NULL DEFAULT '[]',
    poll TEXT NOT NULL DEFAULT '[]', product TEXT NOT NULL DEFAULT '', author_key TEXT NOT NULL, author_name TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0, order_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL, reviewed_at INTEGER)`,
  'CREATE INDEX IF NOT EXISTS cm_posts_status ON cm_posts (status, created_at)',
  'CREATE TABLE IF NOT EXISTS cm_reacts (post_id TEXT NOT NULL, user_key TEXT NOT NULL, reaction TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_key))',
  `CREATE TABLE IF NOT EXISTS cm_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, user_key TEXT NOT NULL, name TEXT NOT NULL,
    body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', created_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS cm_comments_post ON cm_comments (post_id, created_at)',
  'CREATE TABLE IF NOT EXISTS cm_votes (post_id TEXT NOT NULL, user_key TEXT NOT NULL, option INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_key))',
  'CREATE TABLE IF NOT EXISTS cm_saves (post_id TEXT NOT NULL, user_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_key))',
  'CREATE TABLE IF NOT EXISTS cm_auth (token_hash TEXT PRIMARY KEY, user_key TEXT NOT NULL, name TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS cm_rate (user_key TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)',
];

let schemaReady = null;
export async function ensureSchema(db) {
  if (!schemaReady) schemaReady = (async () => {
    for (const sql of SCHEMA) await db.prepare(sql).run();
    // Columns added later (Dec 2026).
    for (const col of ['size', 'source', 'video']) {
      try { await db.prepare(`ALTER TABLE cm_posts ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
    }
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}
export function resetSchemaFlag() { schemaReady = null; }

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/** A garment size as the customer writes it ("54", "XL", "38-40"). */
export function cleanSize(v) {
  const s = cleanText(v, 12);
  return /^[\w০-৯ ./-]+$/.test(s) ? s : '';
}

export function cleanProduct(p) {
  if (!p || typeof p !== 'object') return null;
  const id = cleanText(p.id, 120);
  if (!id || !/^[\wঀ-৿-]+$/.test(id)) return null;
  let image = cleanText(p.image, 400);
  if (image && !(/^\/(?!\/)[^\s"'<>]*$/.test(image) || /^https:\/\/images\.muslimabaya\.com\/[^\s"'<>]+$/.test(image))) image = '';
  const price = Math.max(0, Math.min(1e6, parseInt(p.price, 10) || 0));
  return { id, name: cleanText(p.name, 160), image, price };
}

/** Validates a new post from the browser. Returns {post} or {error}. */
export function validatePost(input) {
  const kind = KINDS.includes(input && input.kind) ? input.kind : '';
  if (!kind) return { error: 'BAD_KIND' };
  const body = cleanText(input.body, 1500);
  const photos = (Array.isArray(input.photos) ? input.photos : []).map((u) => String(u || '')).filter((u, i, a) => PHOTO_RE.test(u) && a.indexOf(u) === i).slice(0, 5);
  const video = VIDEO_RE.test(String(input.video || '')) ? String(input.video) : '';
  let poll = [];
  if (kind === 'poll') {
    poll = (Array.isArray(input.poll) ? input.poll : []).map((o) => cleanText(o, 80)).filter(Boolean).slice(0, 4);
    if (poll.length < 2) return { error: 'POLL_OPTIONS' };
    if (!body) return { error: 'EMPTY' };
  }
  if (!body && !photos.length && !video) return { error: 'EMPTY' };
  if (kind === 'look' && !photos.length && !video) return { error: 'PHOTO_REQUIRED' };
  return { post: { kind, body, photos, video, poll, product: cleanProduct(input.product), size: cleanSize(input.size), orderId: cleanText(input.orderId, 60) } };
}

async function postJson(fetchImpl, url, fields) {
  const r = await fetchImpl(url, { method: 'POST', body: new URLSearchParams(fields) });
  return JSON.parse(await r.text());
}

/** Signed-in customer for a token: {userKey, name} or null. */
export async function customerFromToken(db, token, deps = {}) {
  token = String(token || '');
  if (!token || token.length > 200) return null;
  const now = deps.now ? deps.now() : Date.now();
  const th = await sha256('cm|' + token);
  const hit = await db.prepare('SELECT user_key, name FROM cm_auth WHERE token_hash = ? AND expires_at > ?').bind(th, now).first();
  if (hit) return { userKey: hit.user_key, name: hit.name };
  let v;
  try { v = await postJson(deps.fetch || fetch, deps.apiUrl || APPS_SCRIPT_URL, { RecordType: 'AuthVerify', Token: token }); } catch (e) { return null; }
  if (!v || !v.ok || (v.role && v.role !== 'customer')) return null;
  const id = String(v.email || '').trim().toLowerCase() || String(v.accountId || '') || String(v.phone || '').replace(/\D/g, '');
  if (!id) return null;
  const userKey = (await sha256('cmu|' + id)).slice(0, 32);
  const name = cleanText(v.name, 60) || 'ক্রেতা';
  await db.prepare('INSERT OR REPLACE INTO cm_auth (token_hash, user_key, name, expires_at) VALUES (?, ?, ?, ?)').bind(th, userKey, name, now + AUTH_TTL_MS).run();
  if (Math.random() < 0.05) await db.prepare('DELETE FROM cm_auth WHERE expires_at < ?').bind(now).run();
  return { userKey, name };
}

/** Is orderId one of this customer's delivered orders? Asks Apps Script with the customer's own token. */
export async function orderIsDelivered(token, orderId, deps = {}) {
  if (!orderId) return false;
  try {
    const res = await postJson(deps.fetch || fetch, deps.apiUrl || APPS_SCRIPT_URL, { RecordType: 'CustomerAccount', Token: token });
    const o = res && res.ok && Array.isArray(res.orders) ? res.orders.find((x) => String(x.orderId || '').toLowerCase() === orderId.toLowerCase()) : null;
    return !!(o && /deliver|complete|সম্পন্ন|ডেলিভার/i.test(String(o.status || '') + ' ' + String(o.courierStatus || '')));
  } catch (e) { return false; }
}

export async function underLimit(db, userKey, kind, now) {
  const lim = LIMITS[kind];
  const row = await db.prepare('SELECT COUNT(*) AS n FROM cm_rate WHERE user_key = ? AND kind = ? AND at > ?').bind(userKey, kind, now - lim.ms).first();
  if ((row && row.n) >= lim.n) return false;
  await db.prepare('INSERT INTO cm_rate (user_key, kind, at) VALUES (?, ?, ?)').bind(userKey, kind, now).run();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM cm_rate WHERE at < ?').bind(now - 2 * 24 * 3600e3).run();
  return true;
}

function parseJson(text, fallback) { try { const v = JSON.parse(text); return v == null ? fallback : v; } catch (e) { return fallback; } }

export function rowToPost(r) {
  return {
    id: r.id, kind: r.kind, body: r.body, photos: parseJson(r.photos, []), poll: parseJson(r.poll, []),
    product: parseJson(r.product || 'null', null), name: r.author_name, verified: !!r.verified,
    size: r.size || '', video: r.video || '', status: r.status, createdAt: r.created_at, legacy: false,
  };
}

/** Approved reviews from the Reviews sheet, as read-only posts (cached 10 minutes). */
export async function legacyReviews(request, deps = {}) {
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  const key = new Request(new URL('/api/community-legacy-cache', request.url).toString());
  let list = null;
  if (cache) { const hit = await cache.match(key); if (hit) list = await hit.json(); }
  if (!list) {
    try {
      const r = await (deps.fetch || fetch)((deps.apiUrl || APPS_SCRIPT_URL) + '?RecordType=GetCommunityFeed', { redirect: 'follow' });
      const j = await r.json();
      list = j && j.ok && Array.isArray(j.posts) ? j.posts : null;
    } catch (e) { list = null; }
    if (list && cache) { try { await cache.put(key, new Response(JSON.stringify(list), { headers: { 'Cache-Control': 'public, max-age=600' } })); } catch (e) {} }
  }
  const out = [];
  for (const p of list || []) {
    const photos = (Array.isArray(p.photos) ? p.photos : []).filter((u) => PHOTO_RE.test(String(u || ''))).slice(0, 3);
    const body = cleanText(p.comment, 600);
    if (!body && !photos.length) continue;
    const t = Date.parse(String(p.date || '')) || 0;
    const id = 'rv-' + (await sha256([p.productId, p.name, p.date, body].join('|'))).slice(0, 16);
    out.push({ id, kind: 'review', body, photos, poll: [], product: p.productId ? { id: cleanText(p.productId, 120), name: cleanText(p.productName, 160), image: '', price: 0 } : null,
      name: cleanText(p.name, 60) || 'ক্রেতা', verified: p.verifiedPurchase === true, status: 'approved', createdAt: t, legacy: true, rating: Math.max(0, Math.min(5, Number(p.rating) || 0)) });
  }
  return out;
}

async function decorate(db, posts) {
  if (!posts.length) return posts;
  const ids = posts.map((p) => p.id);
  const marks = ids.map(() => '?').join(',');
  const reacts = await db.prepare(`SELECT post_id, reaction, COUNT(*) AS n FROM cm_reacts WHERE post_id IN (${marks}) GROUP BY post_id, reaction`).bind(...ids).all();
  const comments = await db.prepare(`SELECT post_id, COUNT(*) AS n FROM cm_comments WHERE status = 'ok' AND post_id IN (${marks}) GROUP BY post_id`).bind(...ids).all();
  const votes = await db.prepare(`SELECT post_id, option, COUNT(*) AS n FROM cm_votes WHERE post_id IN (${marks}) GROUP BY post_id, option`).bind(...ids).all();
  const by = {};
  for (const p of posts) { by[p.id] = p; p.reactions = { love: 0, dua: 0, like: 0 }; p.reactionTotal = 0; p.comments = 0; if (p.kind === 'poll') p.votes = p.poll.map(() => 0); }
  for (const r of reacts.results || []) { const p = by[r.post_id]; if (p && p.reactions[r.reaction] != null) { p.reactions[r.reaction] = r.n; p.reactionTotal += r.n; } }
  for (const r of comments.results || []) { if (by[r.post_id]) by[r.post_id].comments = r.n; }
  for (const r of votes.results || []) { const p = by[r.post_id]; if (p && p.votes && r.option >= 0 && r.option < p.votes.length) p.votes[r.option] = r.n; }
  return posts;
}

/** Hashtags in a post, in the writer's own spelling. */
export function hashtags(text) { return String(text || '').match(/#[\p{L}\p{M}\p{N}_]{2,40}/gu) || []; }

/** Most used hashtags in the published posts. */
function topTags(all) {
  const by = new Map();
  for (const p of all) for (const k of new Set(hashtags(p.body).map((t) => t.toLowerCase()))) {
    const hit = by.get(k) || { tag: hashtags(p.body).find((t) => t.toLowerCase() === k), n: 0 };
    hit.n++; by.set(k, hit);
  }
  return [...by.values()].sort((a, b) => b.n - a.n).slice(0, 8).map((x) => x.tag);
}

/** Public feed. tab: all | review | look | poll | question; media: '' | any | photo | video.
 *  Returns {posts, next, total} and, on the first page, {stories, tags, media, published}. */
export async function listFeed(db, request, opts = {}, deps = {}) {
  const tab = ['review', 'look', 'poll', 'question'].includes(opts.tab) ? opts.tab : 'all';
  const q = cleanText(opts.q, 60).toLowerCase();
  const offset = Math.max(0, Math.min(5000, parseInt(opts.cursor, 10) || 0));
  const rows = await db.prepare("SELECT * FROM cm_posts WHERE status = 'approved' ORDER BY created_at DESC LIMIT 500").all();
  let all = (rows.results || []).map(rowToPost).concat(await legacyReviews(request, deps));
  all.sort((a, b) => b.createdAt - a.createdAt);
  const stories = offset === 0 ? storiesFrom(all) : undefined;
  const first = offset === 0 ? {
    tags: topTags(all), published: all.length,
    media: all.flatMap((p) => p.photos.map((photo) => ({ id: p.id, photo }))).slice(0, 9),
  } : {};
  // /reviews: outfit reviews and looks only, with totals worked out from them.
  if (opts.reviews) {
    all = all.filter((p) => p.kind === 'review' || p.kind === 'look');
    const rated = all.filter((p) => p.rating > 0);
    if (offset === 0) first.stats = { total: all.length, photos: all.filter((p) => p.photos.length || p.video).length, verified: all.filter((p) => p.verified).length,
      rated: rated.length, average: rated.length ? Math.round(rated.reduce((n, p) => n + p.rating, 0) / rated.length * 10) / 10 : 0 };
  }
  if (opts.media === 'any') all = all.filter((p) => p.photos.length || p.video);
  if (opts.media === 'photo') all = all.filter((p) => p.photos.length);
  if (opts.media === 'video') all = all.filter((p) => p.video);
  if (opts.photos) all = all.filter((p) => p.photos.length && (p.kind === 'review' || p.kind === 'look'));
  if (tab !== 'all') all = all.filter((p) => p.kind === tab);
  if (q) all = all.filter((p) => (p.body + ' ' + p.name + ' ' + (p.product ? p.product.name : '') + ' ' + p.poll.join(' ')).toLowerCase().includes(q));
  const page = await decorate(db, all.slice(offset, offset + PAGE));
  const next = offset + PAGE < all.length ? String(offset + PAGE) : '';
  return Object.assign({ posts: page, next, total: all.length, stories }, first);
}

function storiesFrom(all) {
  const seen = new Set(), out = [];
  for (const p of all) {
    if (!p.photos.length || seen.has(p.name)) continue;
    seen.add(p.name);
    out.push({ id: p.id, name: p.name, photo: p.photos[0], kind: p.kind });
    if (out.length >= 15) break;
  }
  return out;
}

export async function getPost(db, request, id, deps = {}) {
  id = cleanText(id, 40);
  let post = null;
  if (id.startsWith('rv-')) post = (await legacyReviews(request, deps)).find((p) => p.id === id) || null;
  else {
    const r = await db.prepare("SELECT * FROM cm_posts WHERE id = ? AND status = 'approved'").bind(id).first();
    post = r ? rowToPost(r) : null;
  }
  if (!post) return null;
  await decorate(db, [post]);
  const c = await db.prepare("SELECT id, name, body, created_at FROM cm_comments WHERE post_id = ? AND status = 'ok' ORDER BY created_at ASC LIMIT 200").bind(id).all();
  post.commentList = (c.results || []).map((x) => ({ id: x.id, name: x.name, body: x.body, createdAt: x.created_at }));
  return post;
}

async function postExists(db, request, id, deps) {
  if (!id) return null;
  if (id.startsWith('rv-')) return (await legacyReviews(request, deps)).find((p) => p.id === id) || null;
  const r = await db.prepare("SELECT * FROM cm_posts WHERE id = ? AND status = 'approved'").bind(id).first();
  return r ? rowToPost(r) : null;
}

// Generous, because one mobile-network address is shared by many real visitors.
const GUEST = { perHour: 60, perPostDay: 20 };

/** A love from a visitor without an account: one per browser (visitor id), limited per network. body: {postId, visitor, on}. */
export async function guestLove(db, request, body, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  const visitor = String(body.visitor || '');
  if (!/^[A-Za-z0-9_.-]{8,80}$/.test(visitor)) return { ok: false, error: 'BAD_VISITOR', status: 400 };
  const postId = cleanText(body.postId, 40);
  const post = await postExists(db, request, postId, deps);
  if (!post) return { ok: false, error: 'NOT_FOUND', status: 404 };
  const userKey = 'g' + (await sha256('cmg|' + visitor)).slice(0, 31);
  if (body.on === false) await db.prepare('DELETE FROM cm_reacts WHERE post_id = ? AND user_key = ?').bind(postId, userKey).run();
  else {
    const net = 'n' + (await sha256('cmn|' + (request.headers.get('CF-Connecting-IP') || 'unknown'))).slice(0, 31);
    const count = async (kind, since) => ((await db.prepare('SELECT COUNT(*) AS n FROM cm_rate WHERE user_key = ? AND kind = ? AND at > ?').bind(net, kind, since).first()) || {}).n || 0;
    if (await count('love', now - 3600e3) >= GUEST.perHour || await count('love:' + postId, now - 24 * 3600e3) >= GUEST.perPostDay) return { ok: false, error: 'TOO_MANY', status: 429 };
    for (const kind of ['love', 'love:' + postId]) await db.prepare('INSERT INTO cm_rate (user_key, kind, at) VALUES (?, ?, ?)').bind(net, kind, now).run();
    if (Math.random() < 0.02) await db.prepare('DELETE FROM cm_rate WHERE at < ?').bind(now - 2 * 24 * 3600e3).run();
    await db.prepare("INSERT INTO cm_reacts (post_id, user_key, reaction, created_at) VALUES (?, ?, 'love', ?) ON CONFLICT(post_id, user_key) DO NOTHING").bind(postId, userKey, now).run();
  }
  const [p] = await decorate(db, [post]);
  return { ok: true, reactionTotal: p.reactionTotal, mine: body.on === false ? '' : 'love' };
}

/** All customer actions. body: {action, token, ...}. Returns a plain object (the endpoint adds the HTTP status). */
export async function customerAction(db, request, body, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  const action = String(body && body.action || '');
  const me = await customerFromToken(db, body && body.token, deps);
  if (!me) return { ok: false, error: 'AUTH_REQUIRED', status: 401 };
  const uuid = () => (deps.uuid ? deps.uuid() : crypto.randomUUID());

  if (action === 'create') {
    const v = validatePost(body.post || {});
    if (v.error) return { ok: false, error: v.error, status: 400 };
    if (!(await underLimit(db, me.userKey, 'post', now))) return { ok: false, error: 'TOO_MANY', status: 429 };
    const verified = v.post.orderId ? await orderIsDelivered(body.token, v.post.orderId, deps) : false;
    const id = 'p' + uuid().replace(/-/g, '').slice(0, 15);
    await db.prepare(`INSERT INTO cm_posts (id, kind, body, photos, poll, product, author_key, author_name, verified, order_id, status, created_at, size, video)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`).bind(id, v.post.kind, v.post.body, JSON.stringify(v.post.photos), JSON.stringify(v.post.poll),
      v.post.product ? JSON.stringify(v.post.product) : '', me.userKey, me.name, verified ? 1 : 0, verified ? v.post.orderId : '', now, v.post.size, v.post.video).run();
    return { ok: true, id, status: 'pending', verified };
  }

  if (action === 'mine') {
    const r = await db.prepare("SELECT * FROM cm_posts WHERE author_key = ? AND status != 'removed' ORDER BY created_at DESC LIMIT 30").bind(me.userKey).all();
    return { ok: true, posts: await decorate(db, (r.results || []).map(rowToPost)) };
  }

  // What happened on this customer's own posts: approval, comments and reactions by other people.
  if (action === 'notifications') {
    const own = (await db.prepare("SELECT id, body, status, reviewed_at FROM cm_posts WHERE author_key = ? AND status != 'removed' ORDER BY created_at DESC LIMIT 50").bind(me.userKey).all()).results || [];
    if (!own.length) return { ok: true, items: [] };
    const title = {}, items = [];
    for (const p of own) {
      title[p.id] = cleanText(p.body, 60);
      if (p.reviewed_at && (p.status === 'approved' || p.status === 'rejected')) items.push({ type: 'status', status: p.status, postId: p.id, post: title[p.id], at: p.reviewed_at });
    }
    const live = own.filter((p) => p.status === 'approved').map((p) => p.id);
    if (live.length) {
      const m = live.map(() => '?').join(',');
      for (const c of (await db.prepare(`SELECT post_id, name, body, created_at FROM cm_comments WHERE status = 'ok' AND user_key != ? AND post_id IN (${m}) ORDER BY created_at DESC LIMIT 40`).bind(me.userKey, ...live).all()).results || []) items.push({ type: 'reply', postId: c.post_id, post: title[c.post_id], name: c.name, text: cleanText(c.body, 120), at: c.created_at });
      for (const r of (await db.prepare(`SELECT post_id, COUNT(*) AS n, MAX(created_at) AS at FROM cm_reacts WHERE user_key != ? AND post_id IN (${m}) GROUP BY post_id`).bind(me.userKey, ...live).all()).results || []) items.push({ type: 'reaction', postId: r.post_id, post: title[r.post_id], count: r.n, at: r.at });
    }
    return { ok: true, items: items.sort((a, b) => b.at - a.at).slice(0, 60) };
  }

  if (action === 'state') {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => cleanText(x, 40)).filter(Boolean).slice(0, 60);
    const out = { ok: true, name: me.name, reactions: {}, votes: {}, saved: {} };
    if (!ids.length) return out;
    const m = ids.map(() => '?').join(',');
    for (const r of (await db.prepare(`SELECT post_id, reaction FROM cm_reacts WHERE user_key = ? AND post_id IN (${m})`).bind(me.userKey, ...ids).all()).results || []) out.reactions[r.post_id] = r.reaction;
    for (const r of (await db.prepare(`SELECT post_id, option FROM cm_votes WHERE user_key = ? AND post_id IN (${m})`).bind(me.userKey, ...ids).all()).results || []) out.votes[r.post_id] = r.option;
    for (const r of (await db.prepare(`SELECT post_id FROM cm_saves WHERE user_key = ? AND post_id IN (${m})`).bind(me.userKey, ...ids).all()).results || []) out.saved[r.post_id] = true;
    return out;
  }

  if (action === 'saved') {
    const r = await db.prepare('SELECT post_id FROM cm_saves WHERE user_key = ? ORDER BY created_at DESC LIMIT 60').bind(me.userKey).all();
    const want = (r.results || []).map((x) => x.post_id);
    const posts = [];
    for (const id of want) { const p = await postExists(db, request, id, deps); if (p) posts.push(p); }
    return { ok: true, posts: await decorate(db, posts) };
  }

  const postId = cleanText(body.postId, 40);
  const post = await postExists(db, request, postId, deps);
  if (!post) return { ok: false, error: 'NOT_FOUND', status: 404 };

  if (action === 'react') {
    const reaction = String(body.reaction || '');
    if (!reaction) await db.prepare('DELETE FROM cm_reacts WHERE post_id = ? AND user_key = ?').bind(postId, me.userKey).run();
    else if (REACTIONS.includes(reaction)) {
      await db.prepare('INSERT INTO cm_reacts (post_id, user_key, reaction, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_key) DO UPDATE SET reaction = excluded.reaction')
        .bind(postId, me.userKey, reaction, now).run();
    } else return { ok: false, error: 'BAD_REACTION', status: 400 };
    const [p] = await decorate(db, [post]);
    return { ok: true, reactions: p.reactions, reactionTotal: p.reactionTotal, mine: reaction || '' };
  }
  if (action === 'vote') {
    if (post.kind !== 'poll') return { ok: false, error: 'NOT_POLL', status: 400 };
    const option = parseInt(body.option, 10);
    if (!(option >= 0 && option < post.poll.length)) return { ok: false, error: 'BAD_OPTION', status: 400 };
    await db.prepare('INSERT INTO cm_votes (post_id, user_key, option, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_key) DO UPDATE SET option = excluded.option')
      .bind(postId, me.userKey, option, now).run();
    const [p] = await decorate(db, [post]);
    return { ok: true, votes: p.votes, mine: option };
  }
  if (action === 'save' || action === 'unsave') {
    if (action === 'save') await db.prepare('INSERT OR IGNORE INTO cm_saves (post_id, user_key, created_at) VALUES (?, ?, ?)').bind(postId, me.userKey, now).run();
    else await db.prepare('DELETE FROM cm_saves WHERE post_id = ? AND user_key = ?').bind(postId, me.userKey).run();
    return { ok: true, saved: action === 'save' };
  }
  if (action === 'comment') {
    const text = cleanText(body.body, 500);
    if (!text) return { ok: false, error: 'EMPTY', status: 400 };
    if (!(await underLimit(db, me.userKey, 'comment', now))) return { ok: false, error: 'TOO_MANY', status: 429 };
    const id = 'c' + uuid().replace(/-/g, '').slice(0, 15);
    await db.prepare("INSERT INTO cm_comments (id, post_id, user_key, name, body, status, created_at) VALUES (?, ?, ?, ?, ?, 'ok', ?)").bind(id, postId, me.userKey, me.name, text, now).run();
    return { ok: true, comment: { id, name: me.name, body: text, createdAt: now } };
  }
  return { ok: false, error: 'BAD_ACTION', status: 400 };
}

/** Owner moderation (Admin → Community). */
export async function adminAction(db, body, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  const action = String(body.action || '');
  if (action === 'admin_list') {
    const status = ['pending', 'approved', 'rejected'].includes(body.status) ? body.status : 'pending';
    const r = await db.prepare('SELECT * FROM cm_posts WHERE status = ? ORDER BY created_at DESC LIMIT 100').bind(status).all();
    const counts = {};
    for (const c of (await db.prepare('SELECT status, COUNT(*) AS n FROM cm_posts GROUP BY status').all()).results || []) counts[c.status] = c.n;
    const comments = await db.prepare("SELECT c.id, c.post_id, c.name, c.body, c.status, c.created_at FROM cm_comments c ORDER BY c.created_at DESC LIMIT 100").all();
    return { ok: true, posts: (r.results || []).map((x) => Object.assign(rowToPost(x), { orderId: x.order_id })), counts,
      comments: (comments.results || []).map((c) => ({ id: c.id, postId: c.post_id, name: c.name, body: c.body, status: c.status, createdAt: c.created_at })) };
  }
  // A real customer's photo that the owner received in a chat. Published at once (the owner is the one who approves).
  if (action === 'admin_create') {
    const v = validatePost(Object.assign({}, body.post, { kind: 'look' }));
    if (v.error) return { ok: false, error: v.error, status: 400 };
    const name = cleanText(body.post.name, 60);
    if (!name) return { ok: false, error: 'NAME_REQUIRED', status: 400 };
    if (body.post.consent !== true) return { ok: false, error: 'CONSENT_REQUIRED', status: 400 };
    const source = ['messenger', 'whatsapp', 'facebook', 'other'].includes(body.post.source) ? body.post.source : 'other';
    const id = 'p' + (deps.uuid ? deps.uuid() : crypto.randomUUID()).replace(/-/g, '').slice(0, 15);
    await db.prepare(`INSERT INTO cm_posts (id, kind, body, photos, poll, product, author_key, author_name, verified, order_id, status, created_at, reviewed_at, size, source)
      VALUES (?, ?, ?, ?, '[]', ?, 'owner', ?, ?, ?, 'approved', ?, ?, ?, ?)`).bind(id, v.post.body ? 'review' : 'look', v.post.body, JSON.stringify(v.post.photos),
      v.post.product ? JSON.stringify(v.post.product) : '', name, v.post.orderId ? 1 : 0, v.post.orderId, now, now, v.post.size, source).run();
    return { ok: true, id, status: 'approved', verified: !!v.post.orderId };
  }
  if (action === 'admin_status') {
    const status = ['pending', 'approved', 'rejected', 'removed'].includes(body.status) ? body.status : '';
    if (!status) return { ok: false, error: 'BAD_STATUS', status: 400 };
    const r = await db.prepare('UPDATE cm_posts SET status = ?, reviewed_at = ? WHERE id = ?').bind(status, now, cleanText(body.postId, 40)).run();
    return { ok: !!(r.meta && r.meta.changes), status };
  }
  if (action === 'admin_comment') {
    const status = body.status === 'ok' ? 'ok' : 'hidden';
    const r = await db.prepare('UPDATE cm_comments SET status = ? WHERE id = ?').bind(status, cleanText(body.commentId, 40)).run();
    return { ok: !!(r.meta && r.meta.changes), status };
  }
  return { ok: false, error: 'BAD_ACTION', status: 400 };
}
