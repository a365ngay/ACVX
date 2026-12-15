import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { tr, tf } from '../src/web/public/i18n.js';

const source = readFileSync(new URL('../src/web/public/app.js', import.meta.url), 'utf8');
function setup() {
  const requests = [];
  const noop = () => {};
  const S = { streams: new Map(), projects: [{ key: 'p' }], openProjects: new Set() };
  const ui = {
    S, tr, tf, AbortController, viewer: null, localStorage: { setItem: noop },
    $: () => ({ setAttribute() { ui.busy = true; }, removeAttribute() { ui.busy = false; } }),
    loadEnv: noop, renderChatHead: noop, renderMessages() { ui.visible = S.chat.id; },
    renderChatSettings: noop, renderAccounts: noop, markCurrentChat: noop, renderProjects: noop,
    folderKey: () => 'p', loadProjectItems: () => new Promise(noop),
    guard: fn => fn(), toast: noop, loadChats: noop, syncComposer: noop,
    api(path, options) {
      const request = Promise.withResolvers();
      requests.push({ path, ...options, ...request });
      return request.promise;
    },
  };
  runInNewContext(source.slice(source.indexOf('const chatCache ='), source.indexOf('async function newChat('))
    + source.slice(source.indexOf('const imports ='), source.indexOf('function switchTab(')), ui);
  return { ui, requests };
}

test('latest selection paints without waiting for project items or stale GET', async () => {
  const { ui, requests } = setup();
  const first = ui.openChat('a');
  const second = ui.openChat('b');
  assert.equal(requests[0].signal.aborted, true);
  requests[1].resolve({ chat: { id: 'b' }, transcript: [] });
  await second;
  assert.equal(ui.visible, 'b');
  assert.equal(ui.busy, false);
  requests[0].resolve({ chat: { id: 'a' }, transcript: [] });
  await first;
  assert.equal(ui.S.chat.id, 'b');
});

test('repeat history clicks share the import and cannot override a later selection', async () => {
  const { ui, requests } = setup();
  const pending = [ui.importSession('x'), ui.importSession('x'), ui.openChat('b')];
  assert.equal(requests.length, 2);
  requests[1].resolve({ chat: { id: 'b' }, transcript: [] });
  requests[0].resolve({ chat: { id: 'x' } });
  await Promise.all(pending);
  assert.equal(ui.visible, 'b');
  assert.equal(requests.length, 2);
});

test('failed reads clear busy state and permit retry', async () => {
  const { ui, requests } = setup();
  const failed = ui.openChat('a');
  requests[0].reject(new Error('offline'));
  await assert.rejects(failed, /offline/);
  assert.equal(ui.busy, false);
  const retry = ui.openChat('a');
  requests[1].resolve({ chat: { id: 'a' }, transcript: [] });
  await retry;
  assert.equal(ui.visible, 'a');
});
