/**
 * Muslim Abaya — Product Manager: joins two sets of catalog changes made at the same time.
 *
 * base = the catalog this page started from, theirs = the newest one, mine = this page now. A change made elsewhere is
 * taken over field by field. Where both sides changed the same field, mine stays and it is listed in `clashes`, so the
 * page can ask first. Each side is { sections: [...], products: { category: [product, …] }, config: {...} }.
 * Pure: plan() reads only; apply() changes `mine` in place (the open editor keeps its product object).
 */
(function (g) {
  "use strict";
  var OWN_KEYS = { category: 1, categoryLabel: 1 }; // follow from the category the product is in

  function stable(v) {
    return JSON.stringify(v, function (k, x) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return x;
      var o = {}; Object.keys(x).sort().forEach(function (n) { o[n] = x[n]; }); return o;
    });
  }
  function same(a, b) { return stable(a) === stable(b); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function plain(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function safe(k) { return k !== "__proto__" && k !== "constructor" && k !== "prototype"; }
  function union() { var seen = {}; Array.prototype.forEach.call(arguments, function (o) { Object.keys(o || {}).forEach(function (k) { if (safe(k)) seen[k] = 1; }); }); return Object.keys(seen); }

  function byId(products) {
    var map = Object.create(null);
    Object.keys(products || {}).forEach(function (cat) {
      (products[cat] || []).forEach(function (p, i) {
        if (!p || !p.id) return;
        if (map[p.id]) throw new Error("Two products have the same ID: " + p.id);
        map[p.id] = { cat: cat, at: i, p: p };
      });
    });
    return map;
  }
  function order(list, keep) { return (list || []).map(function (p) { return p && p.id; }).filter(function (id) { return id && keep(id); }); }

  /** Changes of one plain object: [{ key, value, gone }] to take over, and the keys changed on both sides. */
  function fields(b, t, m, skip) {
    var take = [], both = [];
    union(b, t).forEach(function (k) {
      if (skip && skip[k] || same(b[k], t[k]) || same(m[k], t[k])) return;
      if (same(m[k], b[k])) take.push({ key: k, value: clone(t[k]), gone: !has(t, k) });
      else both.push(k);
    });
    return { take: take, both: both };
  }

  /** Nested settings: goes into plain objects, everything else is one value. */
  function joinConfig(b, t, m, path, clashes) {
    b = plain(b) ? b : {};
    var out = clone(m) || {};
    union(b, t).forEach(function (k) {
      if (same(b[k], t[k]) || same(m[k], t[k])) return;
      if (same(m[k], b[k])) { if (has(t, k)) out[k] = clone(t[k]); else delete out[k]; }
      else if (plain(t[k]) && plain(m[k])) out[k] = joinConfig(b[k], t[k], m[k], path.concat(k), clashes);
      else clashes.push({ what: "Store settings", field: path.concat(k).join(" › ") });
    });
    return out;
  }

  function plan(base, theirs, mine) {
    var B = byId(base.products), T = byId(theirs.products), M = byId(mine.products), ops = [], clashes = [];
    function label(p) { return String(p.name || p.id); }

    Object.keys(T).forEach(function (id) {
      var b = B[id], t = T[id], m = M[id];
      if (!b) {
        if (!m) ops.push({ op: "add", id: id, cat: t.cat, at: t.at, value: clone(t.p) });
        else if (!same(m.p, t.p)) clashes.push({ what: label(m.p), field: "added in both places" });
        return;
      }
      var changed = !same(b.p, t.p) || b.cat !== t.cat;
      if (!changed) return;
      if (!m) { clashes.push({ what: label(b.p), field: "deleted here, changed elsewhere" }); return; }
      var f = fields(b.p, t.p, m.p, OWN_KEYS);
      if (f.take.length) ops.push({ op: "set", id: id, take: f.take });
      f.both.forEach(function (k) { clashes.push({ what: label(m.p), field: k }); });
      if (b.cat !== t.cat && m.cat !== t.cat) {
        if (m.cat === b.cat) ops.push({ op: "move", id: id, cat: t.cat, at: t.at });
        else clashes.push({ what: label(m.p), field: "category" });
      }
    });
    Object.keys(B).forEach(function (id) {
      if (T[id] || !M[id]) return;
      if (same(M[id].p, B[id].p) && M[id].cat === B[id].cat) ops.push({ op: "remove", id: id });
      else clashes.push({ what: label(M[id].p), field: "deleted elsewhere, changed here" });
    });
    // Sorting done elsewhere, looked at only among products that all three have in that category.
    Object.keys(theirs.products || {}).forEach(function (cat) {
      var keep = function (id) { return B[id] && T[id] && M[id] && B[id].cat === cat && T[id].cat === cat && M[id].cat === cat; };
      var b = order(base.products[cat], keep), t = order(theirs.products[cat], keep), m = order(mine.products[cat], keep);
      if (same(b, t) || same(m, t)) return;
      if (same(m, b)) ops.push({ op: "order", cat: cat, ids: t });
      else clashes.push({ what: "Category " + cat, field: "product order" });
    });

    // Categories.
    var key = function (list) { var o = Object.create(null); (list || []).forEach(function (s) { if (s && s.key) o[s.key] = s; }); return o; };
    var Bs = key(base.sections), Ts = key(theirs.sections), Ms = key(mine.sections);
    (theirs.sections || []).forEach(function (s, i) {
      if (!Ms[s.key]) { if (!Bs[s.key]) ops.push({ op: "section-add", at: i, value: clone(s) }); return; }
      if (!Bs[s.key]) return;
      var f = fields(Bs[s.key], s, Ms[s.key]);
      if (f.take.length) ops.push({ op: "section-set", key: s.key, take: f.take });
      f.both.forEach(function (k) { clashes.push({ what: "Category " + s.key, field: k }); });
    });
    Object.keys(Bs).forEach(function (k) { if (!Ts[k] && Ms[k]) ops.push({ op: "section-remove", key: k }); });
    var keys = function (list, other, third) { return (list || []).map(function (s) { return s.key; }).filter(function (k) { return other[k] && third[k]; }); };
    var bo = keys(base.sections, Ts, Ms), to = keys(theirs.sections, Bs, Ms), mo = keys(mine.sections, Bs, Ts);
    if (!same(bo, to) && !same(mo, to)) {
      if (same(mo, bo)) ops.push({ op: "section-order", keys: to });
      else clashes.push({ what: "Categories", field: "order" });
    }
    return { ops: ops, clashes: clashes, config: joinConfig(base.config, theirs.config || {}, mine.config || {}, [], clashes) };
  }

  function write(target, take) { take.forEach(function (f) { if (f.gone) delete target[f.key]; else target[f.key] = clone(f.value); }); }
  /** Puts the listed items in that order, in the places they already take; others do not move. */
  function rearrange(list, idOf, ids) {
    var found = {}, places = [];
    list.forEach(function (x, i) { if (x && ids.indexOf(idOf(x)) >= 0) { found[idOf(x)] = x; places.push(i); } });
    ids.filter(function (id) { return found[id]; }).forEach(function (id, n) { list[places[n]] = found[id]; });
  }

  /** Changes sections and products in place. Returns the IDs of the products that were changed or added. */
  function apply(result, sections, products) {
    var touched = [];
    var sec = function (k) { return sections.filter(function (s) { return s.key === k; })[0]; };
    function find(id) {
      var hit = null;
      Object.keys(products).some(function (cat) { return (products[cat] || []).some(function (p, i) { if (p && p.id === id) { hit = { cat: cat, at: i, p: p }; return true; } return false; }); });
      return hit;
    }
    function put(p, cat, at) {
      if (!products[cat]) products[cat] = [];
      products[cat].splice(Math.min(at, products[cat].length), 0, p);
      p.category = cat;
      var s = sec(cat); if (s) p.categoryLabel = s.menuBn || s.menu || cat;
    }
    result.ops.forEach(function (o) {
      if (o.op === "section-add") { sections.splice(Math.min(o.at, sections.length), 0, clone(o.value)); if (!products[o.value.key]) products[o.value.key] = []; }
      if (o.op === "section-set") { var s = sec(o.key); if (s) write(s, o.take); }
    });
    result.ops.forEach(function (o) {
      var at = o.id && find(o.id);
      if (o.op === "add" && !at) { put(clone(o.value), o.cat, o.at); touched.push(o.id); }
      if (o.op === "set" && at) { write(at.p, o.take); touched.push(o.id); }
      if (o.op === "move" && at) { products[at.cat].splice(at.at, 1); put(at.p, o.cat, o.at); touched.push(o.id); }
      if (o.op === "remove" && at) products[at.cat].splice(at.at, 1);
    });
    result.ops.forEach(function (o) {
      if (o.op === "order") rearrange(products[o.cat] || [], function (p) { return p.id; }, o.ids);
      if (o.op === "section-order") rearrange(sections, function (s) { return s.key; }, o.keys);
      // A category removed elsewhere stays while this page still has a product in it.
      if (o.op === "section-remove" && !(products[o.key] || []).length) {
        var s = sec(o.key); if (s) sections.splice(sections.indexOf(s), 1);
        delete products[o.key];
      }
    });
    return touched;
  }

  var api = { plan: plan, apply: apply };
  g.MaProductMerge = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
