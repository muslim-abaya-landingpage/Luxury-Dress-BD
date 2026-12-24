/**
 * Suggests a colour name for a product photo (Product Manager → Upload new product).
 * It looks at the middle of the picture, ignores a plain white/light studio background, takes the most common
 * colour and names it from a fixed palette. This is a suggestion only: the person confirms or changes it.
 * Models, skin, lighting and prints can fool it, so nothing is saved from it without a tap.
 */
(function (g) {
  'use strict';

  var PALETTE = [
    ['Black', 20, 20, 20], ['Black', 35, 36, 46], ['Charcoal', 58, 61, 66], ['Grey', 128, 128, 128], ['Silver', 185, 185, 188],
    ['White', 245, 245, 245], ['White', 214, 212, 212], ['Cream', 255, 250, 215], ['Beige', 222, 196, 160], ['Camel', 193, 154, 107],
    ['Brown', 110, 72, 40], ['Chocolate', 82, 45, 30], ['Coffee', 120, 85, 60],
    ['Maroon', 110, 15, 35], ['Red', 200, 30, 40], ['Rust', 183, 65, 14], ['Orange', 240, 130, 40],
    ['Mustard', 225, 173, 1], ['Yellow', 250, 220, 60],
    ['Olive', 85, 95, 40], ['Green', 40, 140, 60], ['Emerald', 20, 120, 90], ['Mint', 170, 225, 200], ['Teal', 0, 128, 128], ['Teal', 84, 128, 132], ['Teal', 50, 90, 95],
    ['Sky Blue', 135, 206, 235], ['Blue', 40, 100, 200], ['Royal Blue', 40, 60, 170], ['Navy', 20, 30, 80], ['Navy', 32, 44, 76],
    ['Purple', 110, 50, 140], ['Lavender', 190, 170, 225], ['Mauve', 150, 110, 130], ['Magenta', 190, 30, 100], ['Wine', 114, 47, 55],
    ['Pink', 245, 150, 180], ['Baby Pink', 248, 200, 215], ['Rose', 190, 90, 110], ['Peach', 255, 210, 180], ['Peach', 226, 188, 170],
    ['Turquoise', 64, 200, 200], ['Lime', 170, 210, 60], ['Sage', 150, 165, 135], ['Bottle Green', 10, 70, 50], ['Light Green', 150, 210, 140],
    ['Khaki', 170, 155, 110], ['Coral', 250, 125, 100], ['Hot Pink', 240, 60, 150], ['Dusty Pink', 205, 150, 155], ['Light Blue', 175, 200, 225],
    ['Denim Blue', 85, 120, 165], ['Denim Blue', 99, 128, 159],
    ['Sky Blue', 125, 165, 240], ['Sky Blue', 161, 191, 244], ['Sky Blue', 194, 213, 247], ['Violet', 140, 80, 200], ['Indigo', 60, 40, 120], ['Gold', 200, 160, 60], ['Plum', 90, 35, 75]
  ];

  function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function lab(r, gg, b) {
    var R = lin(r), G = lin(gg), B = lin(b);
    var x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
  }
  var PALETTE_LAB = PALETTE.map(function (p) { return lab(p[1], p[2], p[3]); });

  /** Nearest palette colour (CIE Lab distance) for an RGB value. */
  function nameFromRgb(r, gg, b) {
    var c = lab(r, gg, b), best = 0, bestD = Infinity;
    PALETTE_LAB.forEach(function (p, i) {
      var d = (p[0] - c[0]) * (p[0] - c[0]) + (p[1] - c[1]) * (p[1] - c[1]) + (p[2] - c[2]) * (p[2] - c[2]);
      if (d < bestD) { bestD = d; best = i; }
    });
    return PALETTE[best][0];
  }

  function hex(r, gg, b) { return '#' + [r, gg, b].map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }

  function labDist(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])); }
  function nearestIndex(c) {
    var best = 0, bestD = Infinity;
    for (var i = 0; i < PALETTE_LAB.length; i++) {
      var p = PALETTE_LAB[i], d = (p[0] - c[0]) * (p[0] - c[0]) + (p[1] - c[1]) * (p[1] - c[1]) + (p[2] - c[2]) * (p[2] - c[2]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  // Skin (a model's face, hands, feet): the usual RGB skin rule.
  function isSkin(r, gg, b) {
    var max = Math.max(r, gg, b), min = Math.min(r, gg, b);
    return r > 95 && gg > 40 && b > 20 && max - min > 15 && Math.abs(r - gg) > 15 && r > gg && r > b && gg > b * 0.9 && r - b < 140 && b < 200;
  }

  /**
   * data = RGBA bytes of width × height. Returns {name, hex, share, print, colors} or null.
   * How the garment is found in a shop photo:
   *  • it is usually in the middle, so the centre column (below the head) counts most;
   *  • the room / studio shows at the left and right edges, so colours common there are discounted;
   *  • skin is skipped (unless the garment itself is skin-coloured, e.g. peach / beige);
   *  • colours are grouped by name; a garment with two or more strong, clearly different colours is a print
   *    and is named after its main colour, e.g. "Cream Print" (the shop shows the photo as its swatch).
   */
  function dominant(data, width, height) {
    var n = PALETTE.length, center = [], border = [], i, x, y;
    for (i = 0; i < n; i++) { center.push({ w: 0, r: 0, g: 0, b: 0 }); border.push(0); }
    var cx0 = width * 0.22, cx1 = width * 0.78, cy0 = height * 0.2, cy1 = height * 0.93, mid = width / 2, half = (cx1 - cx0) / 2;
    var bx0 = width * 0.12, bx1 = width * 0.88;
    var cTotal = 0, bTotal = 0, skinW = 0, centreAll = [];
    for (y = 0; y < height; y++) {
      for (x = 0; x < width; x++) {
        var k = (y * width + x) * 4;
        if (data[k + 3] < 200) continue;
        var r = data[k], gg = data[k + 1], b = data[k + 2];
        var inBorder = x < bx0 || x >= bx1;
        var inCentre = x >= cx0 && x < cx1 && y >= cy0 && y < cy1;
        if (!inBorder && !inCentre) continue;
        var idx = nearestIndex(lab(r, gg, b));
        if (inBorder) { border[idx]++; bTotal++; }
        if (inCentre) {
          var w = 1 - 0.6 * Math.abs(x + 0.5 - mid) / half; // the middle of the body counts most
          var skin = isSkin(r, gg, b);
          centreAll.push([idx, w, r, gg, b, skin]);
          if (skin) skinW += w;
          cTotal += w;
        }
      }
    }
    if (!cTotal) return null;
    var skipSkin = skinW < cTotal * 0.55; // mostly "skin" = the garment is peach / beige itself
    var used = 0;
    centreAll.forEach(function (p) {
      if (skipSkin && p[5]) return;
      var c = center[p[0]]; c.w += p[1]; c.r += p[2] * p[1]; c.g += p[3] * p[1]; c.b += p[4] * p[1]; used += p[1];
    });
    if (!used) return null;
    var scores = [];
    for (i = 0; i < n; i++) {
      var cs = center[i].w / used, bs = bTotal ? border[i] / bTotal : 0;
      var sc = cs - 0.85 * bs; // colours that fill the edges too are probably the room
      if (cs > 0.01) scores.push({ i: i, share: cs, score: sc });
    }
    if (!scores.length) return null;
    scores.sort(function (a, b) { return b.score - a.score || b.share - a.share; });
    // If everything is discounted (garment same colour as the walls), fall back to the plain centre colour.
    if (scores[0].score <= 0.02) scores.sort(function (a, b) { return b.share - a.share; });
    // Merge near-identical names (black/charcoal, pink/baby pink…) into the stronger one.
    var groups = [];
    scores.forEach(function (s) {
      var g0 = null;
      for (var j = 0; j < groups.length; j++) if (labDist(PALETTE_LAB[groups[j].i], PALETTE_LAB[s.i]) < 26) { g0 = groups[j]; break; }
      if (g0) { g0.share += s.share; g0.score += Math.max(0, s.score); g0.members.push(s.i); }
      else groups.push({ i: s.i, share: s.share, score: Math.max(0, s.score), members: [s.i] });
    });
    groups.sort(function (a, b) { return b.score - a.score || b.share - a.share; });
    var top = groups[0], second = groups[1];
    // Shares are of the garment only: colours that belong to the room/background (negative score) are left out.
    var garment = groups.reduce(function (t, g1) { return t + (g1.score > 0 ? g1.share : 0); }, 0);
    if (garment > 0 && top.score > 0) groups.forEach(function (g1) { g1.share = g1.score > 0 ? g1.share / garment : 0; });
    var acc = { w: 0, r: 0, g: 0, b: 0 };
    top.members.forEach(function (m) { var c = center[m]; acc.w += c.w; acc.r += c.r; acc.g += c.g; acc.b += c.b; });
    var hr = acc.r / acc.w, hg = acc.g / acc.w, hb = acc.b / acc.w;
    var name = PALETTE[top.i][0];
    // A print: a second, clearly different colour that is strong in the garment but not in the room, or no
    // colour covering even a quarter of the garment (many small motifs).
    var print = !!(second && ((second.score >= top.score * 0.6 && second.share >= 0.2 && second.score >= second.share * 0.6 && top.share < 0.6) || top.share < 0.25));
    return {
      name: print ? name + ' Print' : name,
      hex: hex(hr, hg, hb),
      share: Math.round(top.share * 100) / 100,
      print: print,
      colors: groups.slice(0, 3).map(function (g1) { return PALETTE[g1.i][0]; })
    };
  }

  /** Palette name of a thread that has a colour: never a neutral ("Teal", not "Grey", for a grey-green stripe). */
  function tintName(c) {
    var best = '', bestD = Infinity;
    PALETTE.forEach(function (p, i) {
      if (/^(White|Silver|Grey|Cream|Charcoal|Black)$/.test(p[0])) return;
      var dist = shadeDist(PALETTE_LAB[i], c);
      if (dist < bestD) { bestD = dist; best = p[0]; }
    });
    return best;
  }
  /**
   * Fabric with a light ground and coloured checks, stripes or motifs: averaged over the garment they all look
   * "White" or "Silver", so the colour of the pattern is read instead. Only the middle of the garment is used (no
   * scarf, face or room). data = RGBA, about 200 px wide. Returns {accents:[{name,hex,share}], strong, spread, sig}
   * or null for a dark or unreadable picture.
   */
  function fabric(data, width, height) {
    var x0 = Math.floor(width * 0.3), x1 = Math.floor(width * 0.6), y0 = Math.floor(height * 0.36), y1 = Math.floor(height * 0.72);
    var px = [], x, y, i;
    for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) {
      var k = (y * width + x) * 4;
      if (data[k + 3] < 200) continue;
      px.push([lab(data[k], data[k + 1], data[k + 2]), data[k], data[k + 1], data[k + 2]]);
    }
    if (px.length < 400) return null;
    var light = px.reduce(function (s, p) { return s + p[0][0]; }, 0) / px.length;
    if (light < 70) return null;
    // Hues of the pattern: 24 slices of the colour circle, weighted by how colourful the pixel is.
    var bins = [], strong = 0, total = 0;
    for (i = 0; i < 24; i++) bins.push(0);
    px.forEach(function (p) {
      p.c = Math.sqrt(p[0][1] * p[0][1] + p[0][2] * p[0][2]);
      p.h = Math.floor(((Math.atan2(p[0][2], p[0][1]) / Math.PI * 180 + 360) % 360) / 15);
      if (p.c >= 7) { strong++; bins[p.h] += p.c; total += p.c; }
    });
    var accents = [], left = bins.slice();
    for (var turn = 0; turn < 3 && total; turn++) {
      var best = 0;
      for (i = 0; i < 24; i++) if (left[i] > left[best]) best = i;
      var near = [(best + 23) % 24, best, (best + 1) % 24], share = (left[near[0]] + left[near[1]] + left[near[2]]) / total;
      if (share < 0.12) break;
      // The clearest third of those pixels: threads and mixed edges are paler than the colour itself.
      var mine = px.filter(function (p) { return p.c >= 7 && near.indexOf(p.h) !== -1; }).sort(function (a, b) { return b.c - a.c; });
      mine = mine.slice(Math.floor(mine.length * 0.03), Math.max(4, Math.floor(mine.length * 0.33)));
      var s = mine.reduce(function (t, p) { return [t[0] + p[1], t[1] + p[2], t[2] + p[3]]; }, [0, 0, 0]);
      accents.push({ name: tintName(lab(s[0] / mine.length, s[1] / mine.length, s[2] / mine.length)), hex: hex(s[0] / mine.length, s[1] / mine.length, s[2] / mine.length), share: Math.round(share * 100) / 100 });
      near.forEach(function (n) { left[n] = 0; });
    }
    // Fingerprint of the fabric: how light, a and b are spread over it.
    var sig = [];
    [0, 1, 2].forEach(function (ch) {
      var v = px.map(function (p) { return p[0][ch]; }).sort(function (a, b) { return a - b; });
      [0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95].forEach(function (q) { sig.push(Math.round(v[Math.floor(q * (v.length - 1))] * (ch ? 1 : 0.5) * 10) / 10); });
    });
    // Checks and stripes across and down, seen in the colour only (folds and shadow change just the lightness),
    // measured in small tiles so a tilted check still counts.
    var w = x1 - x0, T = 20, across = 0, down = 0, all = 0;
    if (px.length === w * (y1 - y0)) for (y = 0; y + T <= y1 - y0; y += T) for (x = 0; x + T <= w; x += T) [1, 2].forEach(function (ch) {
      var m = 0, row = [], col = [], g, z, e;
      for (g = 0; g < T; g++) { row.push(0); col.push(0); }
      for (g = 0; g < T; g++) for (z = 0; z < T; z++) { e = px[(y + g) * w + x + z][0][ch]; m += e; row[g] += e; col[z] += e; }
      m /= T * T;
      for (g = 0; g < T; g++) {
        across += T * Math.pow(row[g] / T - m, 2); down += T * Math.pow(col[g] / T - m, 2);
        for (z = 0; z < T; z++) all += Math.pow(px[(y + g) * w + x + z][0][ch] - m, 2);
      }
    });
    var check = all > 0 && Math.min(across, down) / all >= 0.13 && (across + down) / all >= 0.6;
    return { check: check, accents: accents, strong: Math.round(strong / px.length * 100) / 100, spread: Math.round(Math.max(sig[13] - sig[7], sig[20] - sig[14])), sig: sig, light: Math.round(light) };
  }

  // Colours of skin, wood and shadow: in the middle of a white dress they are a hand, a button or a fold.
  var NOT_A_PATTERN = ['White', 'Silver', 'Grey', 'Cream', 'Beige', 'Camel', 'Brown', 'Coffee', 'Chocolate', 'Khaki', 'Gold', 'Charcoal', 'Black'];
  /** dominant(), and for a light fabric with a coloured pattern the name of that pattern: "Mint Check", "Rose Print". */
  function describe(small, sw, sh, big, bw, bh) {
    var d = dominant(small, sw, sh);
    if (!d) return d;
    var f = fabric(big, bw, bh); // null for a dark fabric: its own colour is the name
    if (!f || f.strong < 0.1 || f.spread < 12) return d;
    // A fabric that averages to a real colour is only read further when it is a light check with ground in between.
    if (['White', 'Silver', 'Cream', 'Grey'].indexOf(d.name.replace(/ Print$/, '')) === -1 && !(f.check && f.strong <= 0.75)) return d;
    var accent = f.accents.filter(function (a) {
      var c = hexLab(a.hex), chroma = Math.sqrt(c[1] * c[1] + c[2] * c[2]);
      var need = a.name === 'Peach' ? 14 : /Blue|Lavender/.test(a.name) ? 15 : 9;
      return a.share >= 0.4 && NOT_A_PATTERN.indexOf(a.name) === -1 && chroma >= need;
    })[0];
    if (!accent) return d;
    return { name: accent.name + (f.check ? ' Check' : ' Print'), base: d.name, hex: accent.hex, share: d.share, print: true, check: f.check, strong: f.strong,
      sig: f.sig, colors: [accent.name].concat(d.colors).slice(0, 3) };
  }
  /** Reads a loaded picture; null when its pixels may not be read. */
  function readImage(image) {
    function pixels(w) {
      var h = Math.max(1, Math.round(w * image.naturalHeight / Math.max(1, image.naturalWidth)));
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, w, h);
      return { d: ctx.getImageData(0, 0, w, h).data, w: w, h: h };
    }
    var s = pixels(64), b = pixels(200);
    return describe(s.d, s.w, s.h, b.d, b.w, b.h);
  }

  /** Reads an image File in the browser and returns {name, hex, share}, or null if it cannot be read. */
  function detect(file) {
    return new Promise(function (resolve) {
      var url = null, image = new Image();
      image.onload = function () {
        try {
          resolve(readImage(image));
        } catch (e) { resolve(null); }
        URL.revokeObjectURL(url);
      };
      image.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      try { url = URL.createObjectURL(file); image.src = url; } catch (e) { resolve(null); }
    });
  }

  /** Same as detect(), for a photo already on the site (or a blob: preview). Needs the image host to allow
   *  this page's origin (CORS); otherwise resolves null and nothing is changed. */
  function detectUrl(url) {
    return new Promise(function (resolve) {
      url = String(url || '').trim();
      if (!url) { resolve(null); return; }
      var image = new Image();
      if (!/^(blob|data):/i.test(url)) {
        image.crossOrigin = 'anonymous';
        // A copy cached earlier without CORS would block reading the pixels; ask for a fresh one.
        if (/^https?:\/\//i.test(url)) url += (url.indexOf('?') === -1 ? '?' : '&') + 'colorcheck=1';
      }
      image.onload = function () {
        try {
          resolve(readImage(image));
        } catch (e) { resolve(null); }
      };
      image.onerror = function () { resolve(null); };
      image.src = url;
    });
  }

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  /**
   * Automatic colour rows (same rule on every category):
   * rows   = the product's colour rows now [{colorLabel, image}]
   * photos = the product's photos in order (main first)
   * found  = {photoUrl: {name}} colours read from the photos
   * A photo whose colour is new for this product becomes a new colour row. A photo whose colour the product
   * already has is another view of that colour (front/back/detail) and stays a plain gallery photo; if that
   * colour row has no photo yet, it gets this one. Nothing is added when the product would still have
   * fewer than two colours (a one-colour product stays as it is). Returns the new rows, or null for no change.
   */
  function planRows(rows, photos, found) {
    rows = (Array.isArray(rows) ? rows : []).filter(Boolean).map(function (r) {
      return { color: r.color || '', colorLabel: String(r.colorLabel || r.label || r.color || '').trim(), image: String(r.image || r.src || '').trim() };
    }).filter(function (r) { return r.colorLabel; });
    var linked = {}, byName = {}, changed = false, added = [];
    rows.forEach(function (r) { if (r.image) linked[r.image] = true; byName[norm(r.colorLabel)] = r; });
    (Array.isArray(photos) ? photos : []).forEach(function (url) {
      url = String(url || '').trim();
      if (!url || linked[url]) return;
      var d = found && found[url];
      if (!d || !d.name) return;
      var have = byName[norm(d.name)];
      if (have && !have.image) { have.image = url; linked[url] = true; changed = true; return; }
      var known = rows.concat(added).map(function (r) { return { label: r.colorLabel, d: r.image ? found[r.image] : null }; });
      var name = nameAmong(d, known);
      if (!name) return; // another view of a colour the product has
      var row = { color: '', colorLabel: name, image: url };
      byName[norm(name)] = row; linked[url] = true; added.push(row);
    });
    if (added.length && rows.length + added.length >= 2) { rows = rows.concat(added); changed = true; }
    return changed ? rows : null;
  }

  // ── Does a colour name fit its photo? ─────────────────────────────────────────────────────────────
  // Words the shop uses that are not palette names, as the palette names they are close to.
  var WORDS = {
    burgundy: ['Wine', 'Maroon'], rust: ['Rust', 'Brown', 'Coffee'], brown: ['Brown', 'Coffee', 'Chocolate', 'Camel', 'Rust'],
    lilac: ['Lavender'], mauve: ['Mauve', 'Silver'], violet: ['Violet', 'Purple'], purple: ['Purple', 'Violet', 'Plum', 'Lavender', 'Magenta', 'Rose', 'Mauve'], indigo: ['Indigo', 'Navy', 'Royal Blue'], plum: ['Plum', 'Purple', 'Wine'], lime: ['Lime', 'Light Green'], lemon: ['Yellow'], bottle: ['Bottle Green', 'Emerald'], aqua: ['Turquoise', 'Mint'], copper: ['Brown', 'Rust'], taupe: ['Grey', 'Camel'], denim: ['Denim Blue', 'Blue', 'Navy'],
    gray: ['Grey'], grey: ['Grey', 'Silver', 'Charcoal'], silver: ['Silver', 'Grey', 'White'], ash: ['Grey', 'Silver'], black: ['Black', 'Charcoal'], charcoal: ['Charcoal', 'Black', 'Grey'],
    white: ['White', 'Silver', 'Cream'], ivory: ['White', 'Cream'], cream: ['Cream', 'White', 'Beige'], beige: ['Beige', 'Cream', 'Camel', 'White'], nude: ['Beige', 'Peach'], skin: ['Beige', 'Peach'],
    camel: ['Camel', 'Beige'], khaki: ['Khaki', 'Camel', 'Olive', 'Beige'], gold: ['Gold', 'Mustard', 'Camel'], golden: ['Gold', 'Mustard', 'Camel'], yellow: ['Yellow', 'Gold', 'Mustard', 'Camel'], mustard: ['Mustard', 'Gold', 'Yellow'],
    red: ['Red', 'Maroon'], cherry: ['Red'], maroon: ['Maroon', 'Wine', 'Red'], wine: ['Wine', 'Maroon'], magenta: ['Magenta', 'Rose'],
    pink: ['Pink', 'Baby Pink', 'Hot Pink', 'Dusty Pink', 'Rose', 'Magenta', 'Mauve'], rose: ['Rose', 'Dusty Pink', 'Pink', 'Mauve', 'Silver'], peach: ['Peach', 'Beige'], coral: ['Coral', 'Peach', 'Orange', 'Red'], orange: ['Orange', 'Rust'],
    blue: ['Blue', 'Denim Blue', 'Royal Blue', 'Navy', 'Sky Blue', 'Light Blue', 'Indigo'], navy: ['Navy'], sky: ['Sky Blue', 'Light Blue'], teal: ['Teal', 'Emerald'], turquoise: ['Turquoise', 'Teal', 'Mint'],
    green: ['Green', 'Emerald', 'Olive', 'Mint', 'Bottle Green', 'Light Green', 'Sage', 'Lime'], sage: ['Sage', 'Olive', 'Mint', 'Grey'], olive: ['Olive', 'Khaki', 'Camel', 'Mustard'], mint: ['Mint'], emerald: ['Emerald', 'Green'],
    chocolate: ['Chocolate', 'Coffee', 'Brown'], coffee: ['Coffee', 'Chocolate', 'Brown']
  };
  // Names that say nothing about one plain colour: never judged.
  var ANY = /multi|colou?rs|mixed|patchwork|tie ?dye|\//i;

  /** Palette names a typed colour name stands for; [] when it cannot be judged ("Multicolor", "Black / White", "নীল"). */
  function namesFor(label) {
    label = String(label || '');
    if (!label.trim() || ANY.test(label) || /&|\band\b/i.test(label)) return [];
    var out = [], words = norm(label).split(' ');
    // "Navy Blue", "Sky Blue", "Baby Pink": the first word already says which blue it is.
    if (/navy/i.test(label)) words = ['navy'];
    else if (/\bsky\b/i.test(label)) words = ['sky'];
    words.forEach(function (w) { (WORDS[w] || []).forEach(function (n) { if (out.indexOf(n) === -1) out.push(n); }); });
    return out;
  }
  function hexLab(h) { var v = parseInt(String(h).slice(1), 16); return lab(v >> 16 & 255, v >> 8 & 255, v & 255); }

  /** Distance between two colours; pale shades of clearly different hues (light pink / light blue) are never close. */
  function shadeDist(a, b) {
    var ca = Math.sqrt(a[1] * a[1] + a[2] * a[2]), cb = Math.sqrt(b[1] * b[1] + b[2] * b[2]);
    if (ca > 7 && cb > 7) {
      var turn = Math.abs(Math.atan2(a[2], a[1]) - Math.atan2(b[2], b[1])) * 180 / Math.PI;
      if (Math.min(turn, 360 - turn) > 70) return Infinity;
    }
    return labDist(a, b);
  }

  /**
   * Does the typed name fit the colour read from its photo? true / false, or null when it cannot be judged.
   * strict (used when a photo was just replaced): only a really close shade keeps the old name.
   */
  function nameFits(label, d, strict) {
    var names = namesFor(label);
    if (!d || !d.name || !names.length) return null;
    // A light patterned fabric: "White" is accepted unless the coloured checks clearly lead ("White" for a mint check).
    var neutral = names.every(function (n) { return /^(White|Silver|Cream|Grey|Charcoal)$/.test(n); });
    if (d.check && neutral && d.strong >= 0.3 && !/check|stripe|plaid|print/i.test(label)) return false;
    if (d.base && !strict && names.indexOf(String(d.base).replace(/ Print$/, '')) !== -1) return true;
    var main = String(d.name).replace(/ (Print|Check)$/, '');
    if (names.indexOf(main) !== -1 && (!strict || norm(label).indexOf(norm(main)) !== -1)) return true;
    var c = hexLab(d.hex), near = Infinity;
    PALETTE.forEach(function (p, i) { if (names.indexOf(p[0]) !== -1) near = Math.min(near, shadeDist(PALETTE_LAB[i], c)); });
    if (strict) return near < 14;
    if (near < 32) return true;
    // A print or a busy photo: its other strong colours count too.
    if (!d.sig && (d.print || d.share < 0.7) && (d.colors || []).some(function (n) { return names.indexOf(n) !== -1; })) return true;
    return false;
  }

  /** The colour read from the photo, or the closest other name when the product already has that one. */
  function freeName(d, taken) {
    if (!taken[norm(d.name)]) return d.name;
    var c = hexLab(d.hex), best = '', bestD = 30, end = d.sig ? (d.check ? ' Check' : ' Print') : '';
    PALETTE.forEach(function (p, i) {
      var dist = labDist(PALETTE_LAB[i], c);
      if (d.sig && NOT_A_PATTERN.indexOf(p[0]) !== -1) return;
      if (!taken[norm(p[0] + end)] && dist < bestD) { bestD = dist; best = p[0]; }
    });
    if (best) return best + end;
    for (var n = 2; taken[norm(d.name + ' ' + n)]; n++);
    return d.name + ' ' + n;
  }

  /**
   * Name for one more photo next to the colours already there (known = [{label, d: colour read from its photo}]).
   * A clearly different shade that would get a name already in use (denim blue next to a royal "Blue") gets its own.
   * null = another view of one of them; `sameAs` (optional) then receives its label.
   */
  function nameAmong(d, known, sameAs) {
    function plain(n) { return norm(String(n).replace(/ (Print|Check)$/i, '')); }
    var clash = false, taken = {}, view = known.filter(function (k) {
      taken[norm(k.label)] = true;
      var checks = d.check && k.d && k.d.check;
      if (checks) return sameColour(d, k.d);
      if (otherShade(d, k.d)) { if (norm(k.label) === norm(d.name)) clash = true; return false; }
      if (k.d && !d.sig && norm(k.d.name) === norm(d.name)) return true;
      return norm(k.label) === norm(d.name) || !!(d.sig && k.d && k.d.sig && plain(d.name) === plain(k.d.name));
    })[0];
    if (view) { if (sameAs) sameAs.label = view.label; return null; }
    var name = freeName(d, taken);
    return clash && / \d+$/.test(name) ? null : name; // no real name left for this shade: stays an extra view
  }

  /**
   * New names for the rows in `which` ([row index]), read from their photos (found = {photoUrl: colour}).
   * Other rows are never touched and no row is removed. Returns {rows, renamed: [{from, to}]}.
   */
  function renameRows(rows, found, which) {
    var taken = {}, renamed = [];
    rows.forEach(function (r, i) { if (which.indexOf(i) === -1) taken[norm(r.colorLabel)] = true; });
    var out = rows.map(function (r, i) {
      var d = found[r.image];
      if (which.indexOf(i) === -1 || !d || !d.name) { taken[norm(r.colorLabel)] = true; return r; }
      var name = freeName(d, taken);
      taken[norm(name)] = true;
      if (name !== r.colorLabel) renamed.push({ from: r.colorLabel, to: name });
      return { color: '', colorLabel: name, image: r.image };
    });
    return { rows: out, renamed: renamed };
  }

  /** Two photos of the same garment colour (front / back / detail). */
  function sameColour(a, b) {
    if (a && b && a.check && b.check) {
      // Fingerprints of two light checked fabrics: views of one dress differ by less than about 2.
      return a.sig.reduce(function (s, v, i) { return s + Math.abs(v - b.sig[i]); }, 0) / a.sig.length < 2.3;
    }
    return !!(a && b && a.hex && b.hex) && a.print === b.print && labDist(hexLab(a.hex), hexLab(b.hex)) < 9;
  }

  /** Two photos of clearly different colours, even when both would get the same name (royal / denim blue).
   *  White, grey and black change a lot with the light, so those are never split. */
  function otherShade(a, b) {
    if (!(a && b && a.hex && b.hex) || (a.sig && b.sig)) return false; // two patterned fabrics are compared by the fabric
    var neutral = /^(White|Silver|Grey|Cream|Black|Charcoal)( Print)?$/;
    if (neutral.test(a.name) && neutral.test(b.name)) return false; // a colour cast, not another colour
    var x = hexLab(a.hex), y = hexLab(b.hex);
    return Math.sqrt(x[1] * x[1] + x[2] * x[2]) > 7 && Math.sqrt(y[1] * y[1] + y[2] * y[2]) > 7 && labDist(x, y) > 22;
  }

  g.MaColorDetect = { otherShade: otherShade, describe: describe, nameAmong: nameAmong, sameColour: sameColour, nameFits: nameFits, renameRows: renameRows, palette: PALETTE.map(function (p) { return p[0]; }).filter(function (v, i, a) { return a.indexOf(v) === i; }), nameFromRgb: nameFromRgb, dominant: dominant, detect: detect, detectUrl: detectUrl, planRows: planRows };
})(typeof window !== 'undefined' ? window : this);
