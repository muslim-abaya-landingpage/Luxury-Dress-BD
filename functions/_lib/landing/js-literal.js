/**
 * Reads the value of "window.NAME = {...}" from the catalog files without running them (Functions do not
 * allow eval). Understands what those files contain: comments, unquoted keys, trailing commas, ' " ` strings,
 * numbers, true / false / null. Anything else throws.
 */
export function readAssignment(text, name) {
  const at = new RegExp('(?:^|[;\\n}/])\\s*window\\.' + name + '\\s*=\\s*').exec(text);
  if (!at) throw new Error('NOT_FOUND ' + name);
  return parseLiteral(text, at.index + at[0].length);
}

export function parseLiteral(text, start = 0) {
  let i = start;
  const fail = () => { throw new Error('BAD_LITERAL at ' + i); };
  const wordRe = /[\w$\u0080-\uffff]+/y;
  const numRe = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

  function skip() {
    for (;;) {
      const c = text.charCodeAt(i);
      if (c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0xfeff) { i++; continue; }
      if (c === 47 && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e + 1; continue; }
      if (c === 47 && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); if (e < 0) fail(); i = e + 2; continue; }
      return;
    }
  }
  function string() {
    const q = text[i++];
    let out = '', from = i;
    for (;;) {
      const c = text[i];
      if (c === undefined || (c === '\n' && q !== '`')) fail();
      if (c === q) { out += text.slice(from, i++); return out; }
      if (q === '`' && c === '$' && text[i + 1] === '{') fail();
      if (c !== '\\') { i++; continue; }
      out += text.slice(from, i++);
      const e = text[i++];
      const simple = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };
      if (e === 'u' || e === 'x') {
        const m = e === 'x' ? /[0-9a-fA-F]{2}/y : /[0-9a-fA-F]{4}|\{[0-9a-fA-F]{1,6}\}/y;
        m.lastIndex = i;
        const hit = m.exec(text);
        if (!hit) fail();
        out += String.fromCodePoint(parseInt(hit[0].replace(/[{}]/g, ''), 16));
        i = m.lastIndex;
      } else if (e === undefined) fail();
      else out += Object.prototype.hasOwnProperty.call(simple, e) ? simple[e] : e;
      from = i;
    }
  }
  function word() {
    wordRe.lastIndex = i;
    const m = wordRe.exec(text);
    if (!m) fail();
    i = wordRe.lastIndex;
    return m[0];
  }
  function value(depth) {
    if (depth > 60) fail();
    skip();
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') return string();
    if (c === '[') {
      i++;
      const out = [];
      for (;;) {
        skip();
        if (text[i] === ']') { i++; return out; }
        out.push(value(depth + 1));
        skip();
        if (text[i] === ',') i++; else if (text[i] !== ']') fail();
      }
    }
    if (c === '{') {
      i++;
      const out = {};
      for (;;) {
        skip();
        if (text[i] === '}') { i++; return out; }
        const k = text[i] === '"' || text[i] === "'" ? string() : word();
        skip();
        if (text[i++] !== ':') fail();
        const v = value(depth + 1);
        if (k !== '__proto__') out[k] = v;
        skip();
        if (text[i] === ',') i++; else if (text[i] !== '}') fail();
      }
    }
    if (c === '-' || c === '.' || (c >= '0' && c <= '9')) {
      numRe.lastIndex = i;
      const m = numRe.exec(text);
      if (!m) fail();
      i = numRe.lastIndex;
      return Number(m[0]);
    }
    const w = word();
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    if (w === 'undefined') return undefined;
    return fail();
  }
  return value(0);
}
