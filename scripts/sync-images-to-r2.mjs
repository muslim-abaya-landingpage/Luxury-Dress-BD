// Copies every file under images/ that is missing from the R2 bucket, or was changed since, under the same key
// (images/<path>), so https://images.muslimabaya.com/images/<path> serves the same photo.
// It never deletes an object, and never touches one that has no file here (admin uploads). The site keeps
// serving /images/ from Pages. The earlier version of a changed photo stays in the Git history.
// Needs CF_TOKEN with "Workers R2 Storage Write" on the account. DRY_RUN=1 lists what it would upload.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ACCOUNT = 'b24e0c217c57ed7b4e19e104a1411309';
const BUCKET = 'muslimabaya-product-images';
const TOKEN = process.env.CF_TOKEN || '';
const DRY = process.env.DRY_RUN === '1';
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/objects`;
const TYPES = { webp: 'image/webp', avif: 'image/avif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.posix.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

export function imageFiles(root = 'images') {
  return walk(root).filter((p) => TYPES[p.split('.').pop().toLowerCase()]).sort();
}

/** True when the R2 copy is not this file: other size, or other MD5 (R2's etag for a single upload). */
export function differs(body, remote) {
  if (remote.size !== body.length) return true;
  const etag = String(remote.etag || '').replace(/"/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(etag) && etag !== crypto.createHash('md5').update(body).digest('hex');
}

// `what` names the request in errors; nothing from the environment is ever logged.
async function cf(method, url, what, body, headers = {}) {
  const res = await fetch(url, { method, body, headers: { Authorization: `Bearer ${TOKEN}`, ...headers } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const codes = (json.errors || []).map((e) => Number(e.code)).join(',');
    throw new Error(`${method} ${what} -> HTTP ${res.status} (Cloudflare error ${codes || 'none'})`);
  }
  return json;
}

async function remoteObjects() {
  const out = new Map();
  let cursor;
  do {
    const q = new URLSearchParams({ per_page: '1000', prefix: 'images/' });
    if (cursor) q.set('cursor', cursor);
    const r = await cf('GET', `${API}?${q}`, 'object list');
    for (const o of r.result || []) out.set(o.key, { size: Number(o.size), etag: o.etag });
    cursor = r.result_info && r.result_info.is_truncated ? r.result_info.cursor : '';
  } while (cursor);
  return out;
}

async function main() {
  if (!TOKEN) throw new Error('CF_TOKEN is not set');
  // The Cloudflare API refuses object names containing ".." (HTTP 403, even percent-encoded), e.g.
  // "Black...jpeg". Those few stay on Pages/GitHub only and are listed here instead of failing the run.
  const all = imageFiles();
  const files = all.filter((f) => !f.includes('..'));
  all.filter((f) => f.includes('..')).forEach((f) => console.log('::warning::not backed up (".." in name):', f));
  const before = await remoteObjects();
  const added = files.filter((f) => !before.has(f));
  const changed = files.filter((f) => before.has(f) && differs(fs.readFileSync(f), before.get(f)));
  const todo = added.concat(changed);
  console.log(`images/: ${files.length} files, up to date in R2: ${files.length - todo.length}, new: ${added.length}, changed: ${changed.length}`);
  changed.forEach((f) => console.log(DRY ? 'would update' : 'updating', f));
  if (DRY) { added.forEach((f) => console.log('would upload', f)); return; }

  let done = 0;
  const failed = [];
  const queue = todo.slice();
  async function worker() {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const body = fs.readFileSync(f);
      const type = TYPES[f.split('.').pop().toLowerCase()];
      const key = f.split('/').map(encodeURIComponent).join('/');
      for (let attempt = 1; ; attempt++) {
        try {
          await cf('PUT', `${API}/${key}`, f, body, { 'Content-Type': type });
          break;
        } catch (e) {
          if (attempt >= 4) { failed.push(`${f}: ${e.message}`); break; }
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        }
      }
      if (++done % 50 === 0) console.log(`uploaded ${done}/${todo.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));

  // Verify: every local file is in R2 with the same content.
  const after = await remoteObjects();
  const missing = files.filter((f) => !after.has(f));
  const stale = files.filter((f) => after.has(f) && differs(fs.readFileSync(f), after.get(f)));
  const sha = crypto.createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
  console.log(`verify: ${files.length - missing.length}/${files.length} in R2, different content: ${stale.length}, list hash ${sha}`);
  failed.forEach((x) => console.error('upload failed', x));
  if (missing.length || stale.length || failed.length) {
    missing.forEach((f) => console.error('missing', f));
    stale.forEach((f) => console.error('content differs', f));
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
