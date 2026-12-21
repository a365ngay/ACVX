/*
 * Each part that could go wrong can be switched off by itself: it stops at the next turn, chats go on, nothing kept
 * before is lost, and it works again when it is switched on. (keepWarm, the Codex app server, the measured times,
 * step lists, the secret store and lessons have this in their own files.)
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { chatPaths, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, env } = makeSandbox();
initAcm({ log: silent });
const cwd = join(root, 'du-an');
mkdirSync(cwd);
writeFileSync(join(cwd, 'a.txt'), 'cũ\n');

let prompt = '';
let n = 0;
const runTurn = async (o) => {
  prompt = o.prompt;
  writeFileSync(join(cwd, 'a.txt'), `lượt ${n += 1}\n`);
  o.onEvent({ type: 'text', text: 'xong' });
  return { ok: true, text: 'xong', vendorSessionId: 'v1' };
};
const { server } = createAcmServer({ runTurn, token: 't', ensure: async (_, b) => b });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
after(() => { server.closeAllConnections(); server.close(); });
const call = async (path, body) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: JSON.stringify(body) });
  const text = await r.text();
  assert.equal(r.status, 200, text.slice(0, 300));
  return text;
};
const set = (change) => { const c = loadConfig(env); change(c); saveConfig(c, env); };
const { id } = JSON.parse(await call('chats', { cwd }));
const turn = async () => { await call(`chats/${id}/send`, { text: 'làm đi' }); return readChatTranscript(loadConfig(env), id); };
const undoable = () => (loadChat(loadConfig(env), id).checkpoints ?? []).length;

for (const [name, off, on, works] of [
  ['the next message suggested', (c) => { c.ui = { ...c.ui, nextSuggest: false }; }, (c) => { delete c.ui.nextSuggest; }, () => /acm-next/.test(prompt)],
  ['question cards', (c) => { c.ui = { ...c.ui, askCards: false }; }, (c) => { delete c.ui.askCards; }, () => /acm-ask/.test(prompt)],
  ['undo of a turn', (c) => { c.checkpoints = { ...c.checkpoints, enabled: false }; }, (c) => { c.checkpoints.enabled = true; }, (before) => undoable() > before],
]) {
  test(`${name}: off at the next turn, nothing lost, on again`, async () => {
    const said = await turn();
    assert.ok(works(undoable() - 1), 'works before');
    const kept = undoable();
    set(off);
    const now = await turn();
    assert.equal(works(kept), false, 'off');
    assert.equal(now.at(-1).text, 'xong', 'the chat goes on');
    assert.deepEqual(now.slice(0, said.length), said, 'what was said before is as it was');
    assert.equal(undoable(), name === 'undo of a turn' ? kept : kept + 1, 'the turns before can still be undone');
    set(on);
    await turn();
    assert.ok(works(kept), 'on again');
  });
}

test('undo switched off: an earlier turn is still undone', async () => {
  await turn(); // with undo on
  const { pre } = loadChat(loadConfig(env), id).checkpoints.at(-1);
  assert.ok(pre);
  set((c) => { c.checkpoints = { ...c.checkpoints, enabled: false }; });
  const list = loadChat(loadConfig(env), id).checkpoints;
  const before = n - 1;
  await call(`chats/${id}/checkpoints/${list.at(-1).id}/undo`, {});
  assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8').trim(), `lượt ${before}`);
  set((c) => { c.checkpoints.enabled = true; });
});

test('going on by itself after a crash: off, the request waits for you and is not lost', async () => {
  const cut = () => { const c = loadConfig(env); const chat = loadChat(c, id); delete chat.interrupted; chat.turnAt = new Date().toISOString(); chat.pendingTurn = { at: Date.now(), text: 'việc dở', turn: 'dở' }; saveChat(c, chat); writeFileSync(chatPaths(c, id).run, JSON.stringify({ turn: 'dở', phase: 'run', open: [] })); };
  cut();
  assert.deepEqual(await recoverInterrupted(loadConfig(env)), [id]);
  set((c) => { c.resumeInterrupted = false; });
  cut();
  assert.deepEqual(await recoverInterrupted(loadConfig(env)), []);
  assert.equal(loadChat(loadConfig(env), id).interrupted.text, 'việc dở');
});
