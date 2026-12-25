/*
 * Review 4: nobody writes to a history, or cuts it, without its lock, and no message is lost by that: not when the
 * wait for it is over, not when a program ends or dies meanwhile. A desktop server is good for its own grant only.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, cutChatTranscript, deleteChat, isUnsaved, keepChatTranscript, readChatTranscript, readRewound, writeUnsaved } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { createDesktop } from '../src/desktop-mcp.mjs';
import { nameDesktopGrant } from '../src/mcp.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { env, root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
const child = (code, ...args) => ['--no-warnings', '--input-type=module', '-e', `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
  import { appendChatTranscript, chatPaths, cutChatTranscript, keepChatTranscript } from ${url('chats.mjs')};
  import { aloneSync } from ${url('store-lock.mjs')}; import { loadConfig } from ${url('config.mjs')};
  const cfg = loadConfig(); const [id, ...args] = process.argv.slice(1); const file = chatPaths(cfg, id).transcript;
  ${code}`, ...args];
const run = (code, ...args) => spawnSync(process.execPath, child(code, ...args), { env, encoding: 'utf8', timeout: 20_000 });
const say = (text) => ({ ts: 'x', role: 'user', text });
const chatOf3 = () => {
  const { id } = createChat(cfg, { cwd: root });
  appendChatTranscript(cfg, id, ['tin 0', 'tin 1', 'tin 2'].map(say));
  return id;
};
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);
const onDisk = (id) => readFileSync(chatPaths(cfg, id).transcript, 'utf8');
const left = (id) => { try { return readdirSync(join(cfg.hub, 'chat-left')).filter((n) => n.startsWith(id)); } catch { return []; } };
const lockOf = (id) => join(cfg.hub, 'locks', `history-${id[0]}.lock`);

/** Another process has the history until its stdin ends. */
async function holding(id) {
  const p = spawn(process.execPath, child(`aloneSync(args[0], (held) => { fs.writeSync(1, held ? 'held' : 'no'); try { fs.readSync(0, Buffer.alloc(1)); } catch { /* ended */ } });`, id, lockOf(id)), { env });
  const [d] = await once(p.stdout, 'data');
  assert.equal(String(d), 'held');
  return async () => { const over = once(p, 'exit'); p.stdin.end(); await over; };
}

test('R4-01: another has the history for longer than the wait: nothing is written or cut without the lock, and what a turn leaves goes in later, in order', async () => {
  const id = chatOf3();
  const was = onDisk(id);
  const letGo = await holding(id);
  try {
    assert.throws(() => appendChatTranscript(cfg, id, [say('không ghi')]), (e) => e.status === 409 && Boolean(e.code));
    assert.throws(() => cutChatTranscript(cfg, id, 1), (e) => e.status === 409);
    keepChatTranscript(cfg, id, [say('lượt 1')]);
    keepChatTranscript(cfg, id, [say('lượt 2')]);
    assert.equal(onDisk(id), was);
    assert.ok(isUnsaved(cfg, id));
    assert.deepEqual(texts(id), ['tin 0', 'tin 1', 'tin 2', 'lượt 1', 'lượt 2'], 'it is shown meanwhile');
  } finally { await letGo(); }
  writeUnsaved();
  assert.ok(!isUnsaved(cfg, id));
  assert.equal(onDisk(id).trim().split('\n').length, 5);
  assert.deepEqual(texts(id), ['tin 0', 'tin 1', 'tin 2', 'lượt 1', 'lượt 2']);
  assert.deepEqual(readRewound(cfg, id), []);
});

test('R4-01: a program that ends while another has the history leaves its message beside it, and the next look puts it in, once', async () => {
  const id = chatOf3();
  const letGo = await holding(id);
  let r;
  try { r = run("keepChatTranscript(cfg, id, [{ ts: 'x', role: 'user', text: 'lúc thoát' }]);", id); } finally { await letGo(); }
  assert.equal(r.status, 0, r.stderr);
  assert.equal(left(id).length, 1);
  assert.ok(!onDisk(id).includes('lúc thoát'));
  for (let i = 0; i < 2; i += 1) assert.deepEqual(texts(id), ['tin 0', 'tin 1', 'tin 2', 'lúc thoát']);
  assert.deepEqual(left(id), []);
});

test('R4-01: a program that dies right after the history got its new file: what was written to the old one is put in by the next, once', () => {
  const id = chatOf3();
  const r = run(`const rename = fs.renameSync;
    fs.renameSync = (a, b) => {
      if (b !== file) return rename(a, b);
      aloneSync(args[0], () => fs.appendFileSync(file, JSON.stringify({ ts: 'x', role: 'user', text: 'của B' }) + '\\n'));
      rename(a, b); process.kill(process.pid, 'SIGKILL');
    };
    syncBuiltinESMExports(); cutChatTranscript(cfg, id, 1);`, id, lockOf(id));
  assert.notEqual(r.status, 0);
  assert.equal(left(id).length, 1);
  assert.ok(!onDisk(id).includes('của B'), 'the moment that is meant');
  assert.deepEqual(texts(id), ['tin 0', 'của B']);
  assert.deepEqual(left(id), []);
  assert.deepEqual(readRewound(cfg, id).flatMap((x) => x.entries.map((e) => e.text)), ['tin 1', 'tin 2']);
});

test('R4-01: it was put in, and the program died before it could say so: not put in again', () => {
  const id = chatOf3();
  const line = `${JSON.stringify(say('một lần'))}\n`;
  run(`const rm = fs.rmSync; fs.mkdirSync(args[0], { recursive: true });
    fs.writeFileSync(args[0] + '/' + id + '.add-1-ab', args[1]);
    fs.rmSync = (f, o) => { if (String(f).includes('.add-')) process.kill(process.pid, 'SIGKILL'); return rm(f, o); };
    syncBuiltinESMExports(); appendChatTranscript(cfg, id, [{ ts: 'x', role: 'user', text: 'không tới' }]);`, id, join(cfg.hub, 'chat-left'), line);
  assert.equal(left(id).length, 1);
  assert.ok(onDisk(id).endsWith(line));
  assert.deepEqual(texts(id), ['tin 0', 'tin 1', 'tin 2', 'một lần']);
  assert.deepEqual(left(id), []);
});

test('R4-01: a program that dies before the history got its new file: it is whole, and the next cut works', () => {
  const id = chatOf3();
  const r = run("const rename = fs.renameSync; fs.renameSync = (a, b) => { if (b === file) process.kill(process.pid, 'SIGKILL'); return rename(a, b); }; syncBuiltinESMExports(); cutChatTranscript(cfg, id, 1);", id);
  assert.notEqual(r.status, 0);
  assert.deepEqual(texts(id), ['tin 0', 'tin 1', 'tin 2']);
  appendFileSync(chatPaths(cfg, id).transcript, `${JSON.stringify(say('thêm'))}\n`);
  cutChatTranscript(cfg, id, 2);
  assert.deepEqual(texts(id), ['tin 0', 'tin 1']);
  assert.deepEqual(left(id), []);
});

test('R4-01: a chat deleted after a cut that was broken off leaves nothing of it beside the chats', () => {
  const id = chatOf3();
  run("const rename = fs.renameSync; fs.renameSync = (a, b) => { if (b === file) process.kill(process.pid, 'SIGKILL'); return rename(a, b); }; syncBuiltinESMExports(); cutChatTranscript(cfg, id, 1);", id);
  assert.equal(left(id).length, 1);
  deleteChat(cfg, id);
  assert.deepEqual(left(id), []);
});

test('R4-02: a desktop server that was not told its grant (an older ACVX) ends with the one it saw first', async () => {
  const host = { calls: [], async call(op) { this.calls.push(op); return { shot: { data: 'AAAA', left: 0, top: 0, width: 1280, height: 720, scale: 1 }, reclaim: { interrupted: false }, windows: [] }[op] ?? 'ok'; } };
  const set = (def) => { const c = loadConfig(); if (def) c.mcp.servers.desktop = { enabled: true, command: process.execPath, args: ['desktop-mcp.mjs'], targets: ['claude'], ...def }; else delete c.mcp.servers.desktop; saveConfig(c); };
  const refused = async (d) => (await d.call('screenshot')).isError === true;
  try {
    set({});
    const old = createDesktop({ host, env });
    assert.equal(await refused(old), false);
    set(null);
    set({ env: { ACM_DESKTOP_GRANT: 'later' } }); // between two steps: it never saw that it was taken back
    host.calls.length = 0;
    const r = await old.call('screenshot');
    assert.match(r.content.at(-1).text, /cấp lại hoặc thay đổi/);
    assert.ok(!host.calls.includes('shot'));
    assert.equal(await refused(createDesktop({ host, env: { ...env, ACM_DESKTOP_GRANT: 'later' } })), false, 'the one of the new grant');
    assert.equal(await refused(createDesktop({ host, env: { ...env, ACM_DESKTOP_GRANT: 'before' } })), true, 'also one that never saw its own');
    // made view only: one with a grant of its own is over too
    const own = createDesktop({ host, env: { ...env, ACM_DESKTOP_GRANT: 'later' } });
    set({ env: { ACM_DESKTOP_MODE: 'view', ACM_DESKTOP_GRANT: 'look' } });
    assert.equal(await refused(own), true);
  } finally { set(null); nameDesktopGrant(loadConfig(), env); }
  assert.ok(existsSync(cfg.hub));
});
