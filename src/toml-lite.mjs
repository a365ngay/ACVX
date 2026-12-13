/*
 * Small TOML reader: enough for Codex's config.toml (tables, dotted/quoted keys, strings, numbers,
 * booleans, arrays, inline tables). Not a full TOML implementation: dates and multi-line strings
 * are kept as raw text. Used read-only, to learn which MCP servers Codex already has.
 */

export function parseToml(text) {
  const root = {};
  let table = root;
  let i = 0;
  const n = text.length;

  const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\t')) i++; };
  const wsNl = () => {
    for (;;) {
      while (i < n && /\s/.test(text[i])) i++;
      if (text[i] === '#') { while (i < n && text[i] !== '\n') i++; continue; }
      break;
    }
  };
  const skipLine = () => { while (i < n && text[i] !== '\n') i++; i++; };

  function basicString() {
    if (text.startsWith('"""', i)) {
      const end = text.indexOf('"""', i + 3);
      const raw = text.slice(i + 3, end === -1 ? n : end).replace(/^\r?\n/, '');
      i = end === -1 ? n : end + 3;
      return unescape(raw);
    }
    i++;
    let out = '';
    while (i < n && text[i] !== '"' && text[i] !== '\n') {
      if (text[i] === '\\') { out += text.slice(i, i + (text[i + 1] === 'u' ? 6 : text[i + 1] === 'U' ? 10 : 2)); i += text[i + 1] === 'u' ? 6 : text[i + 1] === 'U' ? 10 : 2; continue; }
      out += text[i++];
    }
    i++;
    return unescape(out);
  }
  function unescape(s) {
    return s.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, e) => {
      if (e[0] === 'u' || e[0] === 'U') return String.fromCodePoint(parseInt(e.slice(1), 16));
      return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\' }[e] ?? e;
    });
  }
  function literalString() {
    if (text.startsWith("'''", i)) {
      const end = text.indexOf("'''", i + 3);
      const raw = text.slice(i + 3, end === -1 ? n : end).replace(/^\r?\n/, '');
      i = end === -1 ? n : end + 3;
      return raw;
    }
    const end = text.indexOf("'", i + 1);
    const s = text.slice(i + 1, end === -1 ? n : end);
    i = end === -1 ? n : end + 1;
    return s;
  }
  function key() {
    ws();
    if (text[i] === '"') return basicString();
    if (text[i] === "'") return literalString();
    const start = i;
    while (i < n && /[A-Za-z0-9_-]/.test(text[i])) i++;
    return text.slice(start, i);
  }
  function dottedKey() {
    const parts = [key()];
    ws();
    while (text[i] === '.') { i++; parts.push(key()); ws(); }
    return parts;
  }
  function value() {
    ws();
    const c = text[i];
    if (c === '"') return basicString();
    if (c === "'") return literalString();
    if (c === '[') {
      i++;
      const arr = [];
      for (;;) {
        wsNl();
        if (text[i] === ']') { i++; break; }
        if (i >= n) break;
        arr.push(value());
        wsNl();
        if (text[i] === ',') i++;
      }
      return arr;
    }
    if (c === '{') {
      i++;
      const obj = {};
      for (;;) {
        ws();
        if (text[i] === '}') { i++; break; }
        if (i >= n || text[i] === '\n') break;
        const path = dottedKey();
        ws();
        if (text[i] === '=') i++;
        setPath(obj, path, value());
        ws();
        if (text[i] === ',') i++;
      }
      return obj;
    }
    const start = i;
    while (i < n && !/[,\]}\n#]/.test(text[i])) i++;
    const raw = text.slice(start, i).trim();
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const num = Number(raw.replace(/_/g, ''));
    return raw !== '' && Number.isFinite(num) ? num : raw;
  }
  function setPath(obj, path, v) {
    let o = obj;
    for (const p of path.slice(0, -1)) o = (o[p] && typeof o[p] === 'object' && !Array.isArray(o[p])) ? o[p] : (o[p] = {});
    o[path[path.length - 1]] = v;
  }
  function tableAt(path, arrayItem) {
    let o = root;
    path.forEach((p, idx) => {
      const last = idx === path.length - 1;
      if (last && arrayItem) {
        if (!Array.isArray(o[p])) o[p] = [];
        const item = {};
        o[p].push(item);
        o = item;
        return;
      }
      if (Array.isArray(o[p])) o = o[p][o[p].length - 1];
      else o = (o[p] && typeof o[p] === 'object') ? o[p] : (o[p] = {});
    });
    return o;
  }

  while (i < n) {
    wsNl();
    if (i >= n) break;
    if (text[i] === '[') {
      const arrayItem = text[i + 1] === '[';
      i += arrayItem ? 2 : 1;
      const path = dottedKey();
      table = tableAt(path, arrayItem);
      skipLine();
      continue;
    }
    const path = dottedKey();
    ws();
    if (text[i] !== '=' || path[0] === '') { skipLine(); continue; }
    i++;
    setPath(table, path, value());
    ws();
    if (text[i] === '#' || text[i] === '\r' || text[i] === '\n') skipLine();
  }
  return root;
}
