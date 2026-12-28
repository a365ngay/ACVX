/* The page's shared state and the small helpers every part of it uses. */

import { tr, tf, locale } from './i18n.js';
import { serverText } from './server-text.js';

export const TOKEN = document.querySelector('meta[name="acm-token"]').content;
export const $ = (sel) => document.querySelector(sel);

export const S = {
  ov: null, // overview: profiles, providers, pool, mcp, chrome, index
  cpOpen: new Set(), // change cards you opened ("chat:checkpoint"): kept open across redraws
  chats: [],
  chat: null,
  transcript: [],
  older: 0, // how many messages before the newest ones are shown too
  streaming: false,
  tab: 'projects',
  projects: [],
  openProjects: new Set(JSON.parse(localStorage.getItem('acm.openProjects') ?? '[]')),
  projectItems: new Map(),
  projectLimit: new Map(), // group key -> how many items it shows
  folders: [], // the user's own tree of nhóm: [{ id, name, parent }]
  closedFolders: new Set(JSON.parse(localStorage.getItem('acm.closedFolders') ?? '[]')),
};

/** What other parts of the page call in app.js, filled in there when it starts (no circular imports). */
export const app = {};

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // CSSOM, allowed by the page's CSP
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only used with escaped/rendered markup
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api/${path}`, {
    method, signal,
    headers: { 'x-acm-token': TOKEN, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  // The server restarted (new per-run token): reload once to pick up the new page and token.
  if (res.status === 401 && !sessionStorage.getItem('acm.reloaded')) {
    sessionStorage.setItem('acm.reloaded', '1');
    location.reload();
    return new Promise(() => {});
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(serverText(data.error) ?? `HTTP ${res.status}`);
  sessionStorage.removeItem('acm.reloaded');
  return data;
}

export function toast(text, bad = false) {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}` }, text);
  const all = $('#toasts');
  all.append(el);
  // an open dialog covers everything else on the page, whatever its z-index: put over it, anew each time
  if (all.showPopover) {
    all.popover = 'manual';
    if (all.matches(':popover-open')) all.hidePopover();
    all.showPopover();
  }
  setTimeout(() => el.remove(), bad ? 6000 : 3000);
}

/**
 * Ask in a box of ACVX's own. The browser's confirm() and prompt() do nothing in the window on macOS:
 * they answer "no" without showing anything. Everything else waits, and Escape is the same as Cancel.
 */
function askBox(text, { field = null, cancel = true } = {}) {
  return new Promise((ok) => {
    const said = h('p', { class: 'ask-text', id: 'ask-text' }, String(text).trim());
    let answer = false;
    const form = h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); answer = true; dlg.close(); } },
      said, field,
      h('div', { class: 'dialog-actions' },
        cancel ? h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, tr('Huỷ')) : null,
        h('button', { type: 'submit', class: 'btn primary' }, 'OK')));
    const dlg = h('dialog', { class: 'small-dialog', 'aria-labelledby': 'ask-text' }, form);
    dlg.addEventListener('close', () => { dlg.remove(); ok(answer); });
    document.body.append(dlg);
    dlg.showModal();
    if (field) { field.focus(); field.select(); } else form.querySelector('.primary').focus();
  });
}
export const askYes = (text) => askBox(text);
export const askNote = (text) => askBox(text, { cancel: false });
/**
 * One of several answers: `choices` are [value, label] in the order shown, the last one the one Enter gives.
 * null when cancelled (the Cancel button, Escape).
 */
export function askChoice(text, choices, { paths = false } = {}) { // paths: folders, none of them more likely than another
  return new Promise((ok) => {
    let answer = null;
    const buttons = choices.map(([value, label], i) => h('button', { type: 'button', class: paths ? 'btn path' : i === choices.length - 1 ? 'btn primary' : 'btn', onclick: () => { answer = value; dlg.close(); } }, label));
    const dlg = h('dialog', { class: 'small-dialog', 'aria-labelledby': 'ask-text' },
      h('div', { class: 'dialog-form' }, h('p', { class: 'ask-text', id: 'ask-text' }, String(text).trim()),
        h('div', { class: 'dialog-actions choices' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, tr('Huỷ')), buttons)));
    dlg.addEventListener('close', () => { dlg.remove(); ok(answer); });
    document.body.append(dlg);
    dlg.showModal();
    if (!paths) buttons.at(-1).focus(); // else on Cancel, the first one there
  });
}
/** The text typed, or null when cancelled. `secret`: not shown while typed. */
export async function askText(text, value = '', { secret = false } = {}) {
  const field = h('input', { type: secret ? 'password' : 'text', class: 'ask-field', autocomplete: 'off', spellcheck: 'false', 'aria-labelledby': 'ask-text' });
  field.value = value;
  return await askBox(text, { field }) ? field.value : null;
}

/**
 * Re-render a list without losing keyboard focus: rows carry data-focus-key; if focus sat inside
 * one before the render, the same row (or the given fallback) gets it back afterwards.
 */
export function keepFocus(box, render, fallback = null) {
  const row = box && box.contains(document.activeElement) ? document.activeElement.closest('[data-focus-key]') : null;
  const key = row?.dataset.focusKey;
  render();
  if (!key) return;
  const again = box.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
  (again ?? (typeof fallback === 'function' ? fallback() : fallback))?.focus({ preventScroll: true });
}

/** Empty / error state with recovery buttons: [label, onclick, primary?]. */
export function emptyState(tag, cls, text, actions = []) {
  return h(tag, { class: `hint empty-state ${cls}`.trim(), role: cls.includes('error') ? 'alert' : null },
    h('span', {}, text),
    actions.length ? h('span', { class: 'empty-actions' }, ...actions.filter(Boolean).map(([label, onclick, primary]) =>
      h('button', { type: 'button', class: `btn small${primary ? ' primary' : ''}`, onclick }, label))) : null);
}

export async function guard(fn) {
  try {
    return await fn();
  } catch (error) {
    toast(error.message, true);
    return null;
  }
}

export function fmtTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const hm = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return hm;
  return `${hm} ${d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })}`;
}

export function ago(v) {
  if (!v) return '';
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  if (s < 60) return tr('vài giây trước');
  if (s < 3600) return tf`${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return tf`${Math.floor(s / 3600)} giờ trước`;
  return tf`${Math.floor(s / 86400)} ngày trước`;
}

export const baseName = (p) => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

export const DEFAULT_KINDS = [{ id: 'claude', label: 'Claude', auth: 'login', installed: true }, { id: 'codex', label: 'Codex', auth: 'login', installed: true }];
