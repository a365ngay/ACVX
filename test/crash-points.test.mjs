/*
 * ACVX killed (the real process, at once) at different points of a turn, then started twice: what is
 * kept, and what goes on by itself. The agent is a stand-in; server, files and git snapshots are real.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { listChats, loadChat, readChatTranscript, readQueue, saveChat } from '../src/chats.mjs';
import { undo } from '../src/checkpoint.mjs';
import { keepWithin, loadConfig } from '../src/config.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { createAcmServer, recordCutChanges, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, env } = makeSandbox();
const src = new URL('../src/', import.meta.url).href;
const child = join(root, 'child.mjs');
writeFileSync(child, `
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '${src}config.mjs';
import { chatPaths, loadChat, readQueue } from '${src}chats.mjs';
import { addProfile, initAcm } from '${src}profiles.mjs';
import { createAcmServer } from '${src}web/server.mjs';
const [point, cwd] = process.argv.slice(2);
const cfg = initAcm({ log() {} });
if (point === 'failover') addProfile(cfg, { name: 'claude-2', kind: 'claude' }, { log() {} });
const die = () => { process.kill(process.pid, 'SIGKILL'); return new Promise(() => {}); };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let calls = 0;
const runTurn = async (o) => {
  calls += 1;
  const step = (name, id = 'x') => o.onEvent({ type: 'tool', id, name, detail: 'd' });
  if (point === 'handed over') return die();
  if (point === 'files changed' || point === 'two chats') {
    const mark = /hai/.test(o.prompt) ? 'hai' : 'mot';
    writeFileSync(join(cwd, 'a.txt'), mark + '\\n'); writeFileSync(join(cwd, mark + '.txt'), 'x');
    step('Edit'); o.onEvent({ type: 'tool-end', id: 'x', status: 'ok' });
    if (point === 'files changed' || calls === 2) { await sleep(100); return die(); }
    await sleep(9e6);
  }
  if (point === 'reading') { step('Read'); return die(); }
  if (point === 'command') { step('Read'); o.onEvent({ type: 'tool-end', id: 'x', status: 'ok' }); step('Bash', 'y'); return die(); }
  if (point === 'command over') { step('Bash'); o.onEvent({ type: 'tool-end', id: 'x', status: 'ok' }); return die(); }
  if (point === 'asking you') { step('Bash'); o.approval.ask({ tool: 'Bash', detail: 'rm', input: {} }); await sleep(30); return die(); }
  if (point === 'message taken') { o.inject.fn = (text, id) => { o.onEvent({ type: 'inject', id, text }); setTimeout(die, 30); return true; }; await sleep(9e6); }
  if (point === 'message given') { o.inject.fn = () => { setTimeout(die, 30); return true; }; await sleep(9e6); }
  if (point === 'stopped') { o.signal.addEventListener('abort', () => setTimeout(die, 30)); await sleep(9e6); }
  if (point === 'failover' && calls === 1) { step('Bash'); o.onEvent({ type: 'tool-end', id: 'x', status: 'ok' }); return { ok: false, text: '', vendorSessionId: null, error: { kind: 'quota', message: 'limit', resetAt: Date.now() + 1e6 } }; }
  if (point === 'failover') { if (!/bị ngắt giữa chừng/.test(o.prompt)) process.exit(3); step('Edit'); return die(); }
  return { ok: true, text: 'xong', vendorSessionId: 'v1' };
};
const { server } = createAcmServer({ runTurn, token: 't', ensure: async (_, b) => b });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const call = (path, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/chats' + path, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify(body) });
const { id } = await (await call('', { cwd })).json();
const paths = chatPaths(cfg, id);
const has = (p, text) => { try { return readFileSync(p, 'utf8').includes(text); } catch { return false; } };
if (point === 'preparing') { const t = setInterval(() => { if (has(paths.meta, 'pendingTurn')) die(); }, 0); }
if (point === 'in the history') { const t = setInterval(() => { if (has(paths.transcript, 'xong')) die(); }, 0); }
call('/' + id + '/send', { text: 'việc chính' }).catch(() => {});
if (point === 'two chats') {
  while (!calls) await sleep(5);
  const second = await (await call('', { cwd })).json();
  call('/' + second.id + '/send', { text: 'việc hai' }).catch(() => {});
}
if (['message taken', 'message given', 'stopped'].includes(point)) {
  while (!calls) await sleep(5);
  await call('/' + id + (point === 'stopped' ? '/abort' : '/queue'), { text: 'thêm nữa' });
}
setTimeout(() => process.exit(4), 20000);
`);

const work = join(root, 'repo');
mkdirSync(work);
writeFileSync(join(work, 'a.txt'), 'a\n');
for (const args of [['init', '-q'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a']]) execFileSync('git', args, { cwd: work });

// point -> goes on by itself, what is asked about, the history it leaves
const POINTS = {
  preparing: [true, null], 'handed over': [true, null], reading: [true, null], command: [false, 'step'], 'command over': [true, null], 'asking you': [false, 'step'],
  'message taken': [true, null], 'message given': [true, null], stopped: [false, undefined], 'in the history': [false, undefined], failover: [false, 'step'],
};

test('killed at 11 points of a turn, started twice: nothing lost, nothing uncertain done again', { timeout: 60_000 }, async () => {
  const homes = {};
  await Promise.all(Object.keys(POINTS).map(async (point, i) => {
    homes[point] = { ...env, ACM_HOME: join(root, `acm${i}`) };
    const code = await new Promise((ok) => spawn(process.execPath, [child, point, work], { env: homes[point], stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', (c, s) => ok(s ?? c)));
    assert.ok(code === 'SIGKILL' || code === 1, `${point}: killed, not ${code}`);
  }));
  for (const [point, [auto, ask]] of Object.entries(POINTS)) {
    const c = loadConfig(homes[point]);
    const [{ id }] = listChats(c);
    assert.ok(loadChat(c, id).pendingTurn, `${point}: the turn was cut off`);
    assert.deepEqual(await recoverInterrupted(c), auto ? [id] : [], point);
    const chat = loadChat(c, id);
    assert.equal(chat.pendingTurn, undefined);
    assert.equal(chat.interrupted ? chat.interrupted.ask ?? null : undefined, ask, point);
    const told = readChatTranscript(c, id);
    assert.deepEqual(told.filter((e) => e.role === 'user').map((e) => e.text), point === 'message taken' ? ['việc chính', 'thêm nữa'] : ['việc chính'], point);
    assert.equal(told.at(-1).cut ?? null, point === 'in the history' ? null : point === 'stopped' ? 'stopped' : 'crashed', point);
    assert.deepEqual(readQueue(c, id).map((x) => x.state), point === 'message given' ? ['unknown'] : [], point);
    // ACVX ends again before it did anything, and starts once more
    await recoverInterrupted(c);
    assert.equal(readChatTranscript(c, id).length, told.length, `${point}: the second start adds nothing`);
    assert.equal(loadChat(c, id).interrupted?.ask ?? null, ask ?? null);
  }
});

const killedIn = async (point, home) => {
  const cwd = join(root, home);
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'a.txt'), 'trước\n');
  const e = { ...env, ACM_HOME: join(root, `${home}-acm`) };
  await new Promise((ok) => spawn(process.execPath, [child, point, cwd], { env: e, stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', ok));
  const c = loadConfig(e);
  for (let i = 0; i < 2; i += 1) { await recoverInterrupted(c); await recordCutChanges(c); } // started, and once more
  return { c, cwd, chats: listChats(c).map((x) => loadChat(c, x.id)) };
};

test('what a turn changed before ACVX was killed is shown, and can be undone', { timeout: 60_000 }, async () => {
  const { c, cwd, chats: [chat] } = await killedIn('files changed', 'cut');
  assert.equal(chat.checkpoints?.length, 1);
  const [cp] = chat.checkpoints;
  assert.deepEqual(cp.list.map((f) => [f.status, f.path]), [['M', 'a.txt'], ['A', 'mot.txt']]);
  assert.deepEqual([cp.ok, cp.cut, cp.concurrent], [false, true, false]);
  assert.equal(cp.idx, readChatTranscript(c, chat.id).length - 1, 'under the turn that was cut off');
  const r = await undo(c, cwd, cp.pre, cp.post);
  assert.deepEqual([r.restored, r.removed, r.conflicts], [['a.txt'], ['mot.txt'], []]);
  assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8'), 'trước\n');
  assert.equal(existsSync(join(cwd, 'mot.txt')), false);
});

test('two chats at work in one folder, killed together: both keep their turn, neither can undo the other', { timeout: 60_000 }, async () => {
  const { c, chats } = await killedIn('two chats', 'both');
  assert.equal(chats.length, 2);
  for (const chat of chats) {
    assert.equal(chat.pendingTurn, undefined);
    assert.ok(chat.interrupted?.text);
    assert.equal(readChatTranscript(c, chat.id).filter((e) => e.role === 'user').length, 1);
    assert.equal(chat.checkpoints?.length, 1);
    assert.equal(chat.checkpoints[0].concurrent, true, 'whose change it is cannot be told: undo is locked');
  }
});

test('another account does not get wider rights than the turn began with, and hears that steps ran', async () => {
  const claude = (permissionMode) => ({ provider: 'claude', settings: { permissionMode } });
  const codex = (sandbox) => ({ provider: 'codex', settings: { sandbox } });
  assert.equal(keepWithin(claude('default'), claude('bypassPermissions')).settings.permissionMode, 'default');
  assert.equal(keepWithin(claude('plan'), codex('workspace-write')).settings.sandbox, 'read-only');
  assert.equal(keepWithin(claude(null), codex('danger-full-access')).settings.sandbox, 'workspace-write');
  assert.equal(keepWithin(codex('workspace-write'), claude('bypassPermissions')).settings.permissionMode, 'acceptEdits');
  assert.equal(keepWithin(claude('bypassPermissions'), codex('workspace-write')).kept, null, 'narrower is as it was set');
  assert.equal(keepWithin(claude(null), claude(null)).kept, null);

  const cfg = initAcm({ log: silent });
  addProfile(cfg, { name: 'claude-2', kind: 'claude' }, { log: silent });
  cfg.profiles['claude-2'].permissionMode = 'bypassPermissions';
  cfg.profiles['claude-main'].permissionMode = 'plan';
  const { server } = createAcmServer({ token: 't' });
  server.close();
  const seen = [];
  const warned = [];
  const chat = { id: 'aaaa1111', cwd: work, createdAt: '', updatedAt: '', current: 'claude-main', pinned: false, vendors: {}, overrides: { byProvider: {} } };
  saveChat(cfg, chat);
  const res = await sendMessage(cfg, chat, 'làm đi', { ui: { warn: (t) => warned.push(t) }, runTurn: async (o) => {
    seen.push([o.profile.name, o.settings.permissionMode, /bị ngắt giữa chừng/.test(o.prompt)]);
    if (seen.length > 1) return { ok: true, text: 'xong', vendorSessionId: 'v' };
    o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'x' });
    o.onEvent({ type: 'tool-end', id: '1', status: 'ok' }); // with no result the turn would stop here (safe-resume.test.mjs)
    return { ok: false, text: '', error: { kind: 'quota', message: 'limit', resetAt: Date.now() + 1e6 } };
  } });
  assert.equal(res.ok, true);
  assert.deepEqual(seen, [['claude-main', 'plan', false], ['claude-2', 'plan', true]]);
  assert.ok(warned.some((t) => /giữ mức quyền/.test(t)));
});

test('a turn that fails for good stays in the history, with what the agent did and why', async () => {
  const cfg = loadConfig();
  const chat = { id: 'bbbb2222', cwd: work, createdAt: '', updatedAt: '', current: null, pinned: false, vendors: {}, overrides: { byProvider: {} } };
  saveChat(cfg, chat);
  await sendMessage(cfg, chat, 'sửa giúp', { runTurn: async (o) => { o.onEvent({ type: 'text', text: 'đang sửa' }); return { ok: false, text: 'đang sửa', error: { kind: 'error', message: 'mất mạng' } }; } });
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => [e.role, e.text, e.cut ?? null, e.error ?? null]), [['user', 'sửa giúp', null, null], ['assistant', 'đang sửa', 'failed', 'mất mạng']]);
});
