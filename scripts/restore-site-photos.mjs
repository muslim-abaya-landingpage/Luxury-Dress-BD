// Cloudflare build step: a few product photos are also used by the website itself (the share picture of the category
// pages, and the picture shown when a product photo cannot load). The owner may delete any photo in the Media Library;
// for these the deployed site then gets its own copy from assets/site-photos/. Runs after build-media-manifest.mjs, so a
// deleted photo does not come back in the Media Library.
import fs from 'node:fs';
import path from 'node:path';

const SOURCE = 'assets/site-photos';
let restored = 0;
for (const name of fs.readdirSync(SOURCE)) {
  const target = path.join('images', name);
  if (fs.existsSync(target)) continue;
  fs.copyFileSync(path.join(SOURCE, name), target);
  restored++;
}
console.log('Site photos: ' + restored + ' restored from ' + SOURCE + '.');
