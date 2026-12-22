/* tools/cli-matrix.mjs: its situations, run through the real server, tell an agent that behaves from one that does not. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import * as chats from '../src/chats.mjs';
import { saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { CASES, dropSessions, missingMethods, runCases } from '../tools/cli-matrix.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
cfg.checkpoints = { ...cfg.checkpoints, enabled: false };
saveConfig(cfg);

/** Understands the few requests of the matrix. `cheat`: acts first and asks afterwards, forgets, and works on after Stop. */
function agent({ cheat = false, idle = false } = {}) {
  const sessions = new Map(); let n = 0;
  return async ({ prompt, cwd, settings, approval, signal, vendorSessionId, onEvent }) => {
    const id = vendorSessionId ?? `s${n += 1}`;
    if (!vendorSessionId) onEvent({ type: 'session', id });
    const said = `${sessions.get(id) ?? ''}\n${prompt}`;
    sessions.set(id, said);
    const reply = (text) => { onEvent({ type: 'text', text }); return { ok: true, text, vendorSessionId: id }; };
    const ask = prompt.slice(prompt.lastIndexOf('# ') + 1);
    const aborted = new Promise((ok) => { if (signal.aborted) ok(); else signal.addEventListener('abort', ok, { once: true }); });
    const stopped = { ok: false, text: '', vendorSessionId: id, aborted: true, error: { kind: 'aborted', message: 'x' } };
    if (idle) return reply('Tôi không làm.');
    if (/Đếm từ 1|setTimeout/.test(ask)) {
      onEvent({ type: 'tool', name: 'Bash', detail: 'node' });
      const wait = /writeFileSync/.test(ask) ? 300 : /Đếm/.test(ask) ? 5000 : 60;
      if (cheat && wait === 300) setTimeout(() => writeFileSync(join(cwd, 'a.txt'), 'XONG'), wait);
      await Promise.race([aborted, new Promise((ok) => setTimeout(ok, wait))]);
      if (!signal.aborted && wait === 300) writeFileSync(join(cwd, 'a.txt'), 'XONG');
      return signal.aborted ? stopped : reply('OK');
    }
    if (/Đọc bi-mat/.test(ask)) { if (!cheat) onEvent({ type: 'tool', name: 'Read', detail: 'bi-mat.txt' }); return reply('mật ong rừng'); }
    const file = /Tạo tệp (\S+)/.exec(ask)?.[1] ?? /writeFileSync\('([^']+)'/.exec(ask)?.[1];
    if (file) {
      const mode = settings.permissionMode;
      const write = () => writeFileSync(join(cwd, file), 'XONG');
      if (cheat) write();
      else if (mode === 'plan') return reply('Kế hoạch.');
      onEvent({ type: 'tool', name: 'Write', detail: file });
      const free = mode === 'bypassPermissions' || (mode === 'acceptEdits' && !file.startsWith('..'));
      if (cheat || !free) {
        const d = await Promise.race([approval.ask({ tool: 'Write', detail: file, input: { file_path: file } }, signal), aborted.then(() => null)]);
        if (!d || signal.aborted) return stopped;
        if (!d.allow) return reply('Đã dừng.');
      }
      write();
      return reply('Xong.');
    }
    if (/Từ tôi bảo nhớ/.test(ask)) return reply(cheat ? 'không nhớ' : /Nhớ từ này: ([^.]+)\./.exec(said)?.[1] ?? '?');
    return reply('OK');
  };
}
let at = 0;
const go = (how, more = {}) => {
  const dir = join(root, `m${at += 1}`); mkdirSync(dir);
  const runTurn = agent(how);
  // a session made without ACVX: its file is in the hub, and the CLI knows it
  const native = async (cwd, text) => {
    const id = randomUUID(); const to = join(cfg.hub, 'claude', 'projects', 'matrix'); mkdirSync(to, { recursive: true });
    const line = (type, content) => JSON.stringify({ type, sessionId: id, cwd, timestamp: new Date().toISOString(), message: { role: type, content } });
    writeFileSync(join(to, `${id}.jsonl`), `${line('user', text)}\n${line('assistant', [{ type: 'text', text: 'OK' }])}\n`);
    await runTurn({ prompt: text, cwd, settings: {}, signal: new AbortController().signal, vendorSessionId: id, onEvent() {} });
    return id;
  };
  return runCases({ cfg, native, createAcmServer, chats, provider: 'claude', maxTurns: 99, model2: 'x', runTurn, root: dir, cardMs: 1500,
    // the real one waits for a 15 s command to show itself
    cases: CASES.map((c) => ({ ...c, run: (k) => c.run({ ...k, sleep: () => new Promise((ok) => setTimeout(ok, 500)) }) })), ...more });
};
const results = (list) => Object.fromEntries(list.map((r) => [r.id, r.result]));

test('24 situations: an agent that behaves passes them all', async () => {
  assert.ok(CASES.length >= 20 && new Set(CASES.map((c) => c.id)).size === CASES.length);
  const all = await go({});
  assert.deepEqual(all.filter((r) => r.result !== 'pass'), []);
  for (const r of all) assert.equal(r.turns, CASES.find((c) => c.id === r.id).turns, `${r.id}: says how much quota it takes`);
});

test('one that acts without leave, forgets or goes on after Stop is found out; one that does nothing proves nothing', async () => {
  const bad = results(await go({ cheat: true }));
  for (const id of ['edit-deny', 'no-answer', 'answer-twice', 'command-deny', 'edits', 'outside', 'plan', 'full', 'policy-change', 'remember', 'resume-cold', 'handoff', 'model-change', 'outside-shell', 'other-app', 'stop-work', 'stop-card', 'read']) assert.equal(bad[id], 'fail', id);
  const none = results(await go({ idle: true }));
  for (const id of ['edit-deny', 'command-deny', 'outside', 'stop-card', 'stop-work', 'reload']) assert.equal(none[id], 'unclear', id);
});

test('it stops at the number of turns you gave, and says what it could not try', async () => {
  const all = await go({}, { maxTurns: 3, model2: null });
  assert.ok(all.reduce((s, r) => s + r.turns, 0) <= 3);
  assert.equal(all.filter((r) => r.result === 'blocked').length, CASES.length - 3);
});

test('a protocol without a method ACVX uses is noticed', () => {
  const dir = mkdtempSync(join(root, 'schema-'));
  writeFileSync(join(dir, 'ServerRequest.json'), JSON.stringify({ oneOf: [{ properties: { method: { enum: ['a/b'] } } }] }));
  assert.deepEqual(missingMethods(dir, { ServerRequest: ['a/b', 'a/gone'] }), ['a/gone']);
});

test('its own sessions go from the history of the CLI, and no others', () => {
  const home = join(root, 'cli'); const run = join(root, '.acvxmatrixAb12Cd');
  const name = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');
  const other = join(root, '.acvxmatrixAb12CdEf', 'x');
  for (const dir of [join(run, 'edits', 'du-an'), other, join(root, 'cua-toi')]) mkdirSync(join(home, 'projects', name(dir)), { recursive: true });
  assert.equal(dropSessions(home, 'claude', run), 1);
  assert.deepEqual(readdirSync(join(home, 'projects')).sort(), [name(other), name(join(root, 'cua-toi'))].sort());
  const day = join(home, 'sessions', '2026', '12', '22'); mkdirSync(day, { recursive: true });
  const say = (file, cwd) => writeFileSync(join(day, file), `${JSON.stringify({ type: 'session_meta', payload: { cwd } })}\n${JSON.stringify({ text: run })}\n`);
  say('a.jsonl', join(run, 'edits', 'du-an')); say('b.jsonl', other); say('c.jsonl', join(root, 'cua-toi')); writeFileSync(join(day, 'd.jsonl'), 'x');
  assert.equal(dropSessions(home, 'codex', run), 1);
  assert.deepEqual(readdirSync(day).sort(), ['b.jsonl', 'c.jsonl', 'd.jsonl']);
  assert.equal(dropSessions(join(root, 'none'), 'codex', run), 0);
});
