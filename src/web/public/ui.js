/* The page's shared state and the small helpers every part of it uses. */

import { tr, tf, locale } from './i18n.js';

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
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  sessionStorage.removeItem('acm.reloaded');
  return data;
}

export function toast(text, bad = false) {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}` }, text);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), bad ? 6000 : 3000);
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
