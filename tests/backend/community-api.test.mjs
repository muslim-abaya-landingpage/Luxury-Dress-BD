// /api/community: feed, posting with approval, verified orders, reactions, polls, comments, saves, moderation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleCommunity } from '../../functions/api/community.js';
import { resetSchemaFlag, validatePost } from '../../functions/_lib/community.js';

const PHOTO = 'https://images.muslimabaya.com/reviews/2026/11111111-2222-3333-4444-555555555555.webp';

function d1() {
  const db = new DatabaseSync(':memory:');
  const prep = (sql) => {
    const make = (args) => ({
      bind: (...a) => make(a),
      async first() { return db.prepare(sql).get(...args) || null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
    });
    return make([]);
  };
  return { prepare: prep, raw: db };
}

function setup({ legacy = [], orders = [], step = 1000 } = {}) {
  resetSchemaFlag();
  const env = { STOCK_DB: d1() };
  let t = 1_800_000_000_000, n = 0;
  const calls = [];
  const fetch = async (url, init) => {
    const body = init && init.body ? new URLSearchParams(String(init.body)) : new URLSearchParams(String(url).split('?')[1] || '');
    const type = body.get('RecordType');
    calls.push(type);
    const tok = body.get('Token');
    let out = { ok: false };
    if (type === 'AuthVerify') {
      if (tok === 'tA') out = { ok: true, email: 'a@x.com', name: 'Ayesha', role: 'customer' };
      if (tok === 'tB') out = { ok: true, email: 'b@x.com', name: 'Bina', role: 'customer' };
    }
    if (type === 'CustomerAccount' && tok === 'tA') out = { ok: true, orders };
    if (type === 'AdminVerify') out = tok === 'admin' ? { ok: true, isOwner: true } : { ok: false };
    if (type === 'GetCommunityFeed') out = { ok: true, posts: legacy };
    return new Response(JSON.stringify(out));
  };
  const deps = { fetch, cache: null, now: () => (t += step), uuid: () => String(++n).padStart(8, '0') + '-0000-0000-0000-000000000000' };
  const get = async (qs) => (await handleCommunity(new Request('https://muslimabaya.com/api/community' + qs), env, deps)).json();
  const post = async (body) => {
    const r = await handleCommunity(new Request('https://muslimabaya.com/api/community', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), env, deps);
    return Object.assign(await r.json(), { http: r.status });
  };
  return { env, get, post, calls };
}

test('validatePost: kinds, poll options, look needs a photo, foreign photo URLs dropped', () => {
  assert.equal(validatePost({ kind: 'x', body: 'a' }).error, 'BAD_KIND');
  assert.equal(validatePost({ kind: 'poll', body: 'Which?', poll: ['one'] }).error, 'POLL_OPTIONS');
  assert.equal(validatePost({ kind: 'look', body: 'hi', photos: ['https://evil.example/a.webp'] }).error, 'PHOTO_REQUIRED');
  const ok = validatePost({ kind: 'review', body: ' ভালো ', photos: [PHOTO, PHOTO, 'javascript:x'], product: { id: 'ABY-1', name: 'Abaya', image: 'javascript:alert(1)', price: '1450' } });
  assert.deepEqual(ok.post.photos, [PHOTO]);
  assert.equal(ok.post.body, 'ভালো');
  assert.equal(ok.post.product.image, '');
  assert.equal(ok.post.product.price, 1450);
});

test('writes need a customer sign-in; new posts stay hidden until approved', async () => {
  const s = setup();
  assert.equal((await s.post({ action: 'create', token: 'bad', post: { kind: 'question', body: 'কোন সাইজ?' } })).http, 401);
  const c = await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'কোন সাইজ নেব?' } });
  assert.equal(c.ok, true);
  assert.equal(c.status, 'pending');
  assert.equal((await s.get('')).posts.length, 0);
  const mine = await s.post({ action: 'mine', token: 'tA' });
  assert.equal(mine.posts.length, 1);
  assert.equal(mine.posts[0].status, 'pending');
  assert.equal((await s.post({ action: 'admin_status', adminToken: 'nope', postId: c.id, status: 'approved' })).http, 401);
  assert.equal((await s.post({ action: 'admin_status', adminToken: 'admin', postId: c.id, status: 'approved' })).ok, true);
  const feed = await s.get('');
  assert.equal(feed.posts.length, 1);
  assert.equal(feed.posts[0].name, 'Ayesha');
  assert.equal(feed.posts[0].reactionTotal, 0);
  // the token is checked with Apps Script once, then remembered
  assert.equal(s.calls.filter((x) => x === 'AuthVerify').length, 2);
});

test('Verified only for the customer\'s own delivered order', async () => {
  const s = setup({ orders: [{ orderId: 'MA-1', status: 'Delivered' }, { orderId: 'MA-2', status: 'Pending' }] });
  const a = await s.post({ action: 'create', token: 'tA', post: { kind: 'review', body: 'সুন্দর', orderId: 'MA-1' } });
  const b = await s.post({ action: 'create', token: 'tA', post: { kind: 'review', body: 'এখনো পাইনি', orderId: 'MA-2' } });
  const c = await s.post({ action: 'create', token: 'tA', post: { kind: 'review', body: 'অন্য কারো', orderId: 'MA-9' } });
  assert.deepEqual([a.verified, b.verified, c.verified], [true, false, false]);
});

test('reactions, poll votes, comments and saves are per customer and counted', async () => {
  const s = setup();
  const p = await s.post({ action: 'create', token: 'tA', post: { kind: 'poll', body: 'কোন ফেব্রিক?', poll: ['Cherry', 'Nidha', 'Silk'] } });
  await s.post({ action: 'admin_status', adminToken: 'admin', postId: p.id, status: 'approved' });
  await s.post({ action: 'react', token: 'tA', postId: p.id, reaction: 'love' });
  const r2 = await s.post({ action: 'react', token: 'tB', postId: p.id, reaction: 'like' });
  assert.equal(r2.reactionTotal, 2);
  const r3 = await s.post({ action: 'react', token: 'tB', postId: p.id, reaction: 'dua' });
  assert.equal(r3.reactionTotal, 2, 'changing a reaction does not add one');
  assert.equal((await s.post({ action: 'react', token: 'tB', postId: p.id, reaction: '' })).reactionTotal, 1);
  assert.equal((await s.post({ action: 'react', token: 'tB', postId: p.id, reaction: 'angry' })).http, 400);
  await s.post({ action: 'vote', token: 'tA', postId: p.id, option: 1 });
  const v = await s.post({ action: 'vote', token: 'tB', postId: p.id, option: 1 });
  assert.deepEqual(v.votes, [0, 2, 0]);
  assert.equal((await s.post({ action: 'vote', token: 'tB', postId: p.id, option: 7 })).http, 400);
  const cm = await s.post({ action: 'comment', token: 'tB', postId: p.id, body: 'Nidha সুন্দর <b>' });
  assert.equal(cm.comment.name, 'Bina');
  await s.post({ action: 'save', token: 'tB', postId: p.id });
  const st = await s.post({ action: 'state', token: 'tB', ids: [p.id] });
  assert.equal(st.votes[p.id], 1);
  assert.equal(st.saved[p.id], true);
  assert.equal((await s.post({ action: 'saved', token: 'tB' })).posts.length, 1);
  const one = await s.get('?post=' + p.id);
  assert.equal(one.post.commentList.length, 1);
  assert.equal(one.post.comments, 1);
  await s.post({ action: 'admin_comment', adminToken: 'admin', commentId: cm.comment.id, status: 'hidden' });
  assert.equal((await s.get('?post=' + p.id)).post.comments, 0);
  assert.equal((await s.post({ action: 'react', token: 'tA', postId: 'nope', reaction: 'love' })).http, 404);
});

test('approved sheet reviews appear as read-only posts; tabs and search filter; pages of 12', async () => {
  const legacy = [{ productId: 'ABY-1', productName: 'Maroon Abaya', name: 'Sumi', rating: 5, comment: 'কাপড় নরম', photos: [PHOTO, 'https://evil.example/x.webp'], verifiedPurchase: true, date: '01 Dec 2026' }];
  const s = setup({ legacy, step: 25 * 3600e3 });
  for (let i = 0; i < 13; i++) {
    const p = await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'প্রশ্ন ' + i } });
    await s.post({ action: 'admin_status', adminToken: 'admin', postId: p.id, status: 'approved' });
  }
  const first = await s.get('');
  assert.equal(first.total, 14);
  assert.equal(first.posts.length, 12);
  assert.equal(first.next, '12');
  assert.equal(first.stories.length, 1);
  const second = await s.get('?cursor=12');
  assert.equal(second.posts.length, 2);
  const reviews = await s.get('?tab=review');
  assert.equal(reviews.posts.length, 1);
  assert.deepEqual(reviews.posts[0].photos, [PHOTO]);
  assert.equal(reviews.posts[0].legacy, true);
  assert.equal((await s.get('?q=' + encodeURIComponent('নরম'))).posts.length, 1);
  const r = await s.post({ action: 'react', token: 'tB', postId: reviews.posts[0].id, reaction: 'love' });
  assert.equal(r.reactionTotal, 1);
});

test('post rate limit: 5 a day per customer', async () => {
  const s = setup();
  for (let i = 0; i < 5; i++) assert.equal((await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'q' + i } })).ok, true);
  assert.equal((await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'q6' } })).http, 429);
});

test('owner adds a customer photo from a chat: needs admin, name, photo and consent; verified only with an order number', async () => {
  const s = setup();
  const post = { name: 'Sumi', body: 'কাপড় নরম', size: '54', source: 'messenger', photos: [PHOTO], consent: true, product: { id: 'ABY-1', name: 'Abaya', price: 1450 } };
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'x', post })).http, 401);
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'admin', post: { ...post, consent: false } })).error, 'CONSENT_REQUIRED');
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'admin', post: { ...post, name: ' ' } })).error, 'NAME_REQUIRED');
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'admin', post: { ...post, photos: [] } })).error, 'PHOTO_REQUIRED');
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'admin', post })).verified, false);
  assert.equal((await s.post({ action: 'admin_create', adminToken: 'admin', post: { ...post, name: 'Rima', orderId: 'MA-1', size: '<b>' } })).verified, true);
  const feed = (await s.get('?photos=1')).posts;
  assert.deepEqual(feed.map((p) => [p.name, p.verified, p.size, p.reactionTotal]), [['Rima', true, '', 0], ['Sumi', false, '54', 0]]);
});

test('?photos=1 leaves out posts without a photo', async () => {
  const s = setup();
  const q = await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'q' } });
  await s.post({ action: 'admin_status', adminToken: 'admin', postId: q.id, status: 'approved' });
  assert.equal((await s.get('')).total, 1);
  assert.equal((await s.get('?photos=1')).total, 0);
});

test('guest love: one per browser, can be taken back, limited per network, unknown post refused', async () => {
  const s = setup();
  const { id } = await s.post({ action: 'admin_create', adminToken: 'admin', post: { name: 'Sumi', photos: [PHOTO], consent: true } });
  const love = (visitor, on = true, postId = id) => s.post({ action: 'guest_love', postId, visitor, on });
  assert.equal((await love('visitor-0001')).reactionTotal, 1);
  assert.equal((await love('visitor-0001')).reactionTotal, 1);
  assert.equal((await love('visitor-0002')).reactionTotal, 2);
  assert.equal((await love('visitor-0002', false)).reactionTotal, 1);
  assert.equal((await love('x')).http, 400);
  assert.equal((await love('visitor-0003', true, 'pnone')).http, 404);
  let last; for (let i = 0; i < 25; i++) last = await love('visitor-1' + String(i).padStart(3, '0'));
  assert.equal(last.http, 429);
  assert.ok((await s.get('?photos=1')).posts[0].reactionTotal <= 20);
});

test('an older database gets the new columns without losing posts', async () => {
  const s = setup();
  s.env.STOCK_DB.raw.exec("CREATE TABLE cm_posts (id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', photos TEXT NOT NULL DEFAULT '[]', poll TEXT NOT NULL DEFAULT '[]', product TEXT NOT NULL DEFAULT '', author_key TEXT NOT NULL, author_name TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, order_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, reviewed_at INTEGER)");
  s.env.STOCK_DB.raw.exec("INSERT INTO cm_posts (id, kind, body, author_key, author_name, status, created_at) VALUES ('pold', 'review', 'old', 'u', 'Old', 'approved', 1)");
  assert.equal((await s.get('')).posts[0].id, 'pold');
  resetSchemaFlag();
  assert.equal((await s.get('')).posts[0].size, '');
});

test('Explore, Reels, hashtags and recent media come from published posts only', async () => {
  const s = setup();
  const VIDEO = PHOTO.replace('.webp', '.mp4');
  const a = await s.post({ action: 'create', token: 'tA', post: { kind: 'review', body: 'সুন্দর #নিদা #Eid', photos: [PHOTO] } });
  const b = await s.post({ action: 'create', token: 'tB', post: { kind: 'look', body: '#eid', video: VIDEO } });
  await s.post({ action: 'create', token: 'tB', post: { kind: 'look', body: '#hidden', photos: [PHOTO] } });
  for (const p of [a, b]) await s.post({ action: 'admin_status', adminToken: 'admin', postId: p.id, status: 'approved' });
  const feed = await s.get('');
  assert.equal(feed.published, 2);
  assert.deepEqual(feed.tags.map((x) => x.toLowerCase()), ['#eid', '#নিদা']);
  assert.deepEqual(feed.media, [{ id: a.id, photo: PHOTO }]);
  assert.deepEqual((await s.get('?media=video')).posts.map((p) => p.video), [VIDEO]);
  assert.deepEqual((await s.get('?media=photo')).posts.map((p) => p.id), [a.id]);
  assert.equal((await s.get('?media=any')).total, 2);
  assert.equal(validatePost({ kind: 'look', video: 'https://evil.example/a.mp4' }).error, 'EMPTY');
});

test('notifications: own posts only, never the customer\'s own actions', async () => {
  const s = setup();
  const p = await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'কোন সাইজ?' } });
  assert.equal((await s.post({ action: 'notifications', token: 'bad' })).http, 401);
  await s.post({ action: 'admin_status', adminToken: 'admin', postId: p.id, status: 'approved' });
  await s.post({ action: 'comment', token: 'tA', postId: p.id, body: 'নিজের মন্তব্য' });
  await s.post({ action: 'comment', token: 'tB', postId: p.id, body: '৫৪ নিন' });
  await s.post({ action: 'react', token: 'tB', postId: p.id, reaction: 'love' });
  const n = await s.post({ action: 'notifications', token: 'tA' });
  assert.deepEqual(n.items.map((x) => x.type), ['reaction', 'reply', 'status']);
  assert.equal(n.items[1].text, '৫৪ নিন');
  assert.deepEqual((await s.post({ action: 'notifications', token: 'tB' })).items, []);
});

test('video upload: sign-in, real video bytes and a daily limit', async () => {
  const { handleCommunityVideo } = await import('../../functions/api/community-video.js');
  const s = setup();
  const put = [];
  const env = Object.assign({}, s.env, { PRODUCT_IMAGES: { put: async (k, v, o) => put.push([k, o.httpMetadata.contentType]) } });
  const deps = { cache: null, now: () => 1_800_000_000_000, uuid: () => '11111111-2222-3333-4444-555555555555',
    fetch: async (u, i) => new Response(JSON.stringify(new URLSearchParams(String(i.body)).get('Token') === 'tA' ? { ok: true, email: 'a@x.com', name: 'A' } : { ok: false })) };
  const send = (token, bytes) => handleCommunityVideo(new Request('https://muslimabaya.com/api/community-video', { method: 'POST', body: bytes, headers: { 'X-Customer-Token': token } }), env, deps);
  const mp4 = new Uint8Array(32); mp4.set([0, 0, 0, 24, 102, 116, 121, 112]);
  assert.equal((await send('bad', mp4)).status, 401);
  assert.equal((await send('tA', new Uint8Array(32))).status, 400);
  const ok = await (await send('tA', mp4)).json();
  assert.equal(validatePost({ kind: 'look', video: ok.url }).post.video, ok.url);
  for (let i = 0; i < 3; i++) assert.equal((await send('tA', mp4)).status, 200);
  assert.equal((await send('tA', mp4)).status, 429);
  assert.equal(put.length, 4);
  assert.equal(put[0][1], 'video/mp4');
});

test('/reviews: reviews and looks only, totals counted from them', async () => {
  const legacy = [{ productId: 'ABY-1', productName: 'Abaya', name: 'Rima', rating: 5, comment: 'ভালো', date: '2026-12-01', verifiedPurchase: true }, { productId: 'ABY-1', productName: 'Abaya', name: 'Mitu', rating: 4, comment: 'মোটামুটি', date: '2026-12-02' }];
  const s = setup({ legacy });
  const look = await s.post({ action: 'create', token: 'tA', post: { kind: 'look', body: '', photos: [PHOTO] } });
  const ask = await s.post({ action: 'create', token: 'tA', post: { kind: 'question', body: 'কোন সাইজ?' } });
  for (const p of [look, ask]) await s.post({ action: 'admin_status', adminToken: 'admin', postId: p.id, status: 'approved' });
  const r = await s.get('?reviews=1');
  assert.deepEqual(r.stats, { total: 3, photos: 1, verified: 1, rated: 2, average: 4.5 });
  assert.equal(r.posts.length, 3);
  assert.equal((await s.get('')).stats, undefined);
});
