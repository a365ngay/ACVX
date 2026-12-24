#!/usr/bin/env node
/* Vietnamese words the pages show that have no translation: node tools/i18n-scan.mjs */
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { messages, tr } from '../src/web/public/i18n.js';

export const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

/** The string and template literals of a script with where they are; `tag` for tf`…`, `call` for tr('…'). */
export function literals(code) {
  const out = [];
  let i = 0;
  let before = ''; // last thing that is not white space: tells a regex from a division
  const string = (q) => {
    const at = i; i += 1; let text = '';
    while (i < code.length && code[i] !== q) {
      if (code[i] === '\\') { text += { n: '\n', t: '\t' }[code[i + 1]] ?? code[i + 1]; i += 2; } else { text += code[i]; i += 1; }
    }
    i += 1; return { at, text };
  };
  const template = () => {
    const at = i; i += 1; let text = '';
    while (i < code.length && code[i] !== '`') {
      if (code[i] === '\\') { text += { n: '\n', t: '\t' }[code[i + 1]] ?? code[i + 1]; i += 2; }
      else if (code[i] === '$' && code[i + 1] === '{') { text += '{}'; i += 2; walk('}'); i += 1; }
      else { text += code[i]; i += 1; }
    }
    i += 1; return { at, text };
  };
  function walk(end) {
    let depth = 0;
    while (i < code.length) {
      const c = code[i];
      if (c === end && !depth) return;
      if (c === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i += 1; continue; }
      if (c === '/' && code[i + 1] === '*') { i = code.indexOf('*/', i) + 2; continue; }
      if (c === '/' && !/[\w)\]'"`]/.test(before)) { // a regex
        i += 1; let set = false;
        while (i < code.length && (set || code[i] !== '/')) { if (code[i] === '\\') i += 1; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; i += 1; }
        i += 1; before = ')'; continue;
      }
      if (c === '\'' || c === '"') { const head = code.slice(Math.max(0, i - 12), i); const s = string(c); out.push({ ...s, call: /\btr\(\s*$/.test(head) }); before = '\''; continue; }
      if (c === '`') { const head = code.slice(Math.max(0, i - 12), i); const s = template(); out.push({ ...s, tag: /\btf$/.test(head) }); before = '\''; continue; }
      if (c === '{') depth += 1; else if (c === '}') depth -= 1;
      if (!/\s/.test(c)) before = c;
      i += 1;
    }
  }
  walk(null);
  return out;
}

export function untranslated(dir = new URL('../src/web/public/', import.meta.url)) {
  const found = [];
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.js') && !/^(i18n|catalog|server-text|learning-text|sw)\.js$/.test(f))) {
    const code = readFileSync(new URL(name, dir), 'utf8').replaceAll('\r\n', '\n');
    for (const s of literals(code)) {
      // the key tf makes of a template (i18n.js)
      const text = (s.tag ? s.text.replaceAll('{}', ' {} ') : s.text).trim();
      if (VIETNAMESE.test(text) && !messages.has(text) && tr(text, 'en') === text) found.push({ where: `${name}:${code.slice(0, s.at).split('\n').length}`, text: s.text, how: s.tag ? 'tf' : s.call ? 'tr' : 'plain' });
    }
  }
  return found;
}

// what only an agent, the terminal or the log reads
const NOT_SHOWN = /^((app|chat|cli|desktop-mcp|approve-mcp|cdp-relay|browser-overlay|library)\.mjs$|desktop\/)/;

/** The errors and notices the server can send to a page. */
export function serverSays(dir = new URL('../src/', import.meta.url)) {
  const found = new Map();
  for (const name of readdirSync(dir, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.mjs') && !NOT_SHOWN.test(f))) {
    const code = readFileSync(new URL(name, dir), 'utf8').replaceAll('\r\n', '\n');
    for (const s of literals(code)) {
      if (VIETNAMESE.test(s.text) && /(HttpError\(\d+,\s*|Error\(\s*|\bstatus\(\s*|warn(\?\.)?\(\s*|type: '(?:warn|note|status)', text: )$/.test(code.slice(Math.max(0, s.at - 60), s.at))) found.set(s.text, name);
    }
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) for (const x of untranslated()) console.log(x.how.padEnd(6), x.where.padEnd(26), JSON.stringify(x.text));
