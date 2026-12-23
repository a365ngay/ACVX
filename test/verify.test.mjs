// 1.6.6: what a turn changed is judged by commands that ran, never by what the agent says. A result
// belongs to the files it looked at; out of time, skipped or empty runs are never a pass.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { loadChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { projectCheck, setProjectAccounts, setProjectCheck } from '../src/projects.mjs';
import { STATES, WHYS } from '../src/web/public/verdict.js';
import { commandProblem, judgeRun, runCheck, standing, suggestChecks, verdict } from '../src/verify.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });

const node = `"${process.execPath}"`;
const folder = () => mkdtempSync(join(root, 'proj-'));

/* ---------------- what a result is worth ---------------- */

const ok = { by: 'acvx', kind: 'tests', wide: true, exit: 0, counts: { passed: 3, failed: 0, skipped: 0 } };

test('passed, partly passed, unverified and failed are told apart', () => {
  const is = (more, state, why) => assert.deepEqual(judgeRun({ ...ok, ...more }), why ? { state, why } : { state }, JSON.stringify(more));
  is({}, 'passed');
  is({ counts: undefined }, 'partial', 'unread');
  is({ kind: null, counts: undefined }, 'partial', 'unread');
  is({ counts: { passed: 3, failed: 0, skipped: 1 } }, 'partial', 'skipped');
  is({ wide: false }, 'partial', 'narrow');
  is({ kind: 'build', counts: undefined }, 'partial', 'build');
  is({ counts: { passed: 0, failed: 0, skipped: 4 } }, 'unverified', 'empty');
  is({ exit: null, end: 'timeout' }, 'unverified', 'timeout');
  is({ exit: null, end: 'stopped' }, 'unverified', 'stopped');
  is({ exit: null, end: 'start' }, 'unverified', 'start');
  is({ changed: ['a'] }, 'unverified', 'changed');
  is({ stale: true }, 'unverified', 'stale');
  is({ exit: 1 }, 'failed');
  is({ exit: 0, counts: { passed: 3, failed: 1, skipped: 0 } }, 'failed');
  is({ exit: 5, counts: { passed: 0, failed: 0, skipped: 0 } }, 'unverified', 'empty');
});

test('the project\'s own check is the last word; of the agent\'s, a failure counts', () => {
  const agent = { ...ok, by: 'agent' };
  assert.deepEqual(verdict([]), { state: 'unverified', why: 'none' });
  assert.deepEqual(verdict(undefined), { state: 'unverified', why: 'none' });
  assert.equal(verdict([{ ...agent, exit: 1 }, agent]).state, 'failed');
  assert.equal(verdict([{ ...agent, kind: 'build', counts: undefined }, agent]).state, 'passed');
  assert.equal(verdict([{ ...agent, exit: 1 }, ok]).state, 'passed');
  assert.equal(verdict([agent, { ...ok, exit: 1 }]).state, 'failed');
});

test('a pass stands only while the files are the same; a failure stays one', () => {
  assert.equal(standing([ok]).state, 'passed');
  for (const [now, why] of [[{ stale: true }, 'stale'], [{ newest: false }, 'stale'], [{ busy: true }, 'busy'], [{ known: false }, 'looking']]) assert.deepEqual(standing([ok], now), { state: 'unverified', why });
  assert.equal(standing([{ ...ok, exit: 1 }], { stale: true }).state, 'failed');
  for (const s of ['passed', 'partial', 'unverified', 'failed']) assert.ok(STATES[s]);
  for (const w of ['timeout', 'stopped', 'start', 'empty', 'changed', 'stale', 'skipped', 'narrow', 'build', 'unread', 'none', 'busy', 'looking']) assert.ok(WHYS[w], w);
});

/* ---------------- the command ---------------- */

test('a check command must give the check\'s own exit code', () => {
  for (const c of ['npm test', 'cd app && npm test', 'npm test 2>&1', 'node --test "test/*.mjs"']) assert.equal(commandProblem(c), null, c);
  for (const c of ['', '  ', null, 'npm test | tail', 'npm test; echo ok', 'npm test || true', 'npm test &', 'npm test & echo ok', 'npm test\necho ok', 'x'.repeat(501)]) assert.ok(commandProblem(c), String(c));
});

test('the commands a project defines are suggested, and nothing is run', () => {
  const dir = folder();
  assert.deepEqual(suggestChecks(dir), []);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "require(\'fs\').writeFileSync(\'ran\',\'\')"', build: 'x', dev: 'y' } }));
  writeFileSync(join(dir, 'go.mod'), 'module x');
  assert.deepEqual(suggestChecks(dir), ['npm test', 'npm run build', 'go test ./...']);
  assert.equal(existsSync(join(dir, 'ran')), false);
  writeFileSync(join(dir, 'package.json'), '{ not json');
  assert.deepEqual(suggestChecks(dir), ['go test ./...']);
});

test('the check command is kept for its project only, beside its other settings', () => {
  const cfg = loadConfig();
  const [a, b] = [folder(), folder()];
  setProjectAccounts(cfg, a, { use: ['claude-main'] });
  assert.deepEqual(setProjectCheck(cfg, a, { command: ' npm test ', auto: 1, minutes: 999 }), { command: 'npm test', auto: true, minutes: 120 });
  assert.equal(projectCheck(cfg, b), null);
  assert.throws(() => setProjectCheck(cfg, a, { command: 'npm test | tail' }));
  assert.equal(projectCheck(cfg, a).command, 'npm test');
  assert.equal(setProjectCheck(cfg, a, null), null);
  assert.deepEqual(JSON.parse(readFileSync(join(cfg.hub, 'projects.json'), 'utf8')).groups[Object.keys(JSON.parse(readFileSync(join(cfg.hub, 'projects.json'), 'utf8')).groups)[0]].accounts.use, ['claude-main']);
});

test('a run tells how it ended: exit code, output, out of time, stopped', async () => {
  const cwd = folder();
  const good = await runCheck({ command: `${node} -e "console.log('# tests 2\\n# pass 2\\n# fail 0')"`, cwd });
  assert.equal(good.exit, 0);
  assert.deepEqual(good.counts, { passed: 2, failed: 0, skipped: 0 });
  assert.equal((await runCheck({ command: `${node} -e "process.exit(3)"`, cwd })).exit, 3);
  assert.equal(judgeRun(await runCheck({ command: 'acvx-no-such-program-here', cwd })).state, 'failed');

  // a command that never ends is ended with what it started
  const loop = `${node} -e "require('fs').writeFileSync('pid',String(process.pid));setInterval(()=>{},1000)"`;
  const late = await runCheck({ command: loop, cwd, minutes: 0.05 });
  assert.deepEqual([late.end, late.exit], ['timeout', null]);
  assert.deepEqual(judgeRun(late), { state: 'unverified', why: 'timeout' });
  const pid = Number(readFileSync(join(cwd, 'pid'), 'utf8'));
  let gone = false;
  for (let i = 0; i < 50 && !gone; i++) { try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 100)); } catch { gone = true; } }
  assert.ok(gone, 'nothing is left running');

  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 300);
  assert.equal((await runCheck({ command: loop, cwd, signal: ctl.signal })).end, 'stopped');
});

/* ---------------- in a chat ---------------- */

const script = [];
const runTurn = async (opts) => {
  await script.shift()?.(opts);
  return { ok: true, text: 'xong', vendorSessionId: 's1' };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', ensure: async (_, bin) => bin });
let port;
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); port = server.address().port; });
after(() => { server.close(); server.closeAllConnections?.(); });

function call(method, path, body) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path: `/api/${path}`, headers: { 'x-acm-token': token, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => done({ status: res.statusCode, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

const step = (opts, id, command, end) => {
  opts.onEvent({ type: 'tool', id, name: 'Bash', detail: command });
  opts.onEvent({ type: 'tool-end', id, status: 'ok', ...end });
};
async function chatIn(cwd) { return (await call('POST', 'chats', { cwd })).json(); }
async function turn(chat, act) {
  script.push(act);
  const r = await call('POST', `chats/${chat.id}/send`, { text: 'làm' });
  assert.equal(r.status, 200, r.text);
  return loadChat(loadConfig(), chat.id).checkpoints.at(-1);
}
async function ended(chat, cp) {
  for (let i = 0; i < 200; i++) {
    const v = (await call('GET', `chats/${chat.id}/checkpoints/${cp.id}/check`)).json();
    if (!v.running) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('the check did not end');
}
const now = (v) => standing(v.runs, { stale: v.stale, busy: v.busy });

test('the tests an agent ran are kept with its change, and an edit after them takes the pass away', async () => {
  const cwd = folder();
  const chat = await chatIn(cwd);
  const none = await turn(chat, () => writeFileSync(join(cwd, 'a.txt'), '1'));
  assert.deepEqual(verdict(none.checks), { state: 'unverified', why: 'none' }, 'the agent said it is done; nothing was run');

  let cp = await turn(chat, async (o) => { writeFileSync(join(cwd, 'a.txt'), '2'); step(o, 't1', 'npm test', { counts: { passed: 2, failed: 0, skipped: 0 } }); await new Promise((r) => setTimeout(r, 300)); });
  assert.equal(cp.checks.length, 1);
  assert.deepEqual([cp.checks[0].by, cp.checks[0].command, cp.checks[0].exit], ['agent', 'npm test', 0]);
  assert.equal(now(await ended(chat, cp)).state, 'passed');
  writeFileSync(join(cwd, 'a.txt'), 'edited by you');
  assert.deepEqual(now(await ended(chat, cp)), { state: 'unverified', why: 'stale' });

  cp = await turn(chat, async (o) => { writeFileSync(join(cwd, 'a.txt'), '2b'); step(o, 't1', 'npm test'); await new Promise((r) => setTimeout(r, 300)); });
  assert.deepEqual(now(await ended(chat, cp)), { state: 'partial', why: 'unread' }, 'it ended well, and said nothing of a test');

  // changed by a command after the test, which no edit step tells of
  cp = await turn(chat, async (o) => { writeFileSync(join(cwd, 'a.txt'), '3'); step(o, 't1', 'npm test'); await new Promise((r) => setTimeout(r, 500)); writeFileSync(join(cwd, 'b.txt'), 'after'); });
  assert.deepEqual(verdict(cp.checks), { state: 'unverified', why: 'stale' });
  cp = await turn(chat, (o) => { writeFileSync(join(cwd, 'a.txt'), '4'); step(o, 't1', 'npm test', { status: 'error', exit: 1 }); });
  assert.deepEqual(verdict(cp.checks), { state: 'failed' });
});

test('the project\'s check runs on the newest change and is asked for again after an edit', async () => {
  const cwd = folder();
  const chat = await chatIn(cwd);
  const script1 = join(cwd, 'check.mjs');
  writeFileSync(script1, "import { readFileSync } from 'node:fs'; const good = readFileSync('a.txt', 'utf8') === 'good'; console.log('# tests 1\\n# pass ' + (good ? 1 : 0) + '\\n# fail ' + (good ? 0 : 1)); process.exit(good ? 0 : 1);");
  const old = await turn(chat, () => writeFileSync(join(cwd, 'a.txt'), 'bad'));
  const cp = await turn(chat, () => writeFileSync(join(cwd, 'a.txt'), 'still bad'));
  const url = `chats/${chat.id}/checkpoints/${cp.id}/check`;
  assert.equal((await call('POST', url)).status, 409, 'no command is set: nothing runs');
  assert.equal((await call('PATCH', 'projects', { cwd, check: { command: 'node check.mjs; echo ok' } })).status, 400);
  assert.equal((await call('PATCH', 'projects', { cwd, check: { command: `${node} check.mjs` } })).status, 200);
  assert.equal((await call('GET', `projects/check?cwd=${encodeURIComponent(cwd)}`)).json().check.minutes, 15);
  assert.equal((await call('POST', `chats/${chat.id}/checkpoints/${old.id}/check`)).status, 409, 'an older change is not what is in the folder');

  assert.ok((await call('POST', url)).json().running);
  let v = await ended(chat, cp);
  assert.deepEqual(now(v), { state: 'failed' });
  assert.match(v.output, /# fail 1/);
  writeFileSync(join(cwd, 'a.txt'), 'good');
  await call('POST', url);
  v = await ended(chat, cp);
  assert.deepEqual(now(v), { state: 'passed' });
  assert.equal(v.runs.length, 1);
  assert.ok(v.runs[0].at && v.runs[0].ms >= 0 && v.runs[0].tree);
  assert.doesNotMatch(JSON.stringify(loadChat(loadConfig(), chat.id)), /# pass/, 'what it printed is not kept on disk');
  writeFileSync(join(cwd, 'a.txt'), 'good again');
  assert.deepEqual(now(await ended(chat, cp)), { state: 'unverified', why: 'stale' });

  // the check itself changes a file: its result is about files that are no longer there
  await call('PATCH', 'projects', { cwd, check: { command: `${node} -e "require('fs').appendFileSync('a.txt','x')"` } });
  await call('POST', url);
  assert.deepEqual(now(await ended(chat, cp)), { state: 'unverified', why: 'changed' });
});

test('a check never runs beside a turn: the turn stops it, and it waits for the turn', async () => {
  const cwd = folder();
  const chat = await chatIn(cwd);
  const cp = await turn(chat, () => writeFileSync(join(cwd, 'a.txt'), '1'));
  await call('PATCH', 'projects', { cwd, check: { command: `${node} -e "setInterval(()=>{},1000)"` } });
  const url = `chats/${chat.id}/checkpoints/${cp.id}/check`;
  await call('POST', url);
  assert.equal((await call('POST', url)).status, 409, 'one at a time');
  let status;
  await turn(chat, async () => { status = (await call('POST', url)).status; writeFileSync(join(cwd, 'a.txt'), '2'); });
  assert.equal(status, 409);
  assert.deepEqual(verdict(loadChat(loadConfig(), chat.id).checkpoints.at(-2).checks), { state: 'unverified', why: 'stopped' });

  // stopped by you
  const last = loadChat(loadConfig(), chat.id).checkpoints.at(-1);
  await call('POST', `chats/${chat.id}/checkpoints/${last.id}/check`);
  await call('DELETE', `chats/${chat.id}/checkpoints/${last.id}/check`);
  assert.deepEqual(now(await ended(chat, last)), { state: 'unverified', why: 'stopped' });
});

test('set to run each time, the check starts after a turn that changed files', async () => {
  const cwd = folder();
  mkdirSync(join(cwd, 'x'));
  const chat = await chatIn(cwd);
  await call('PATCH', 'projects', { cwd, check: { command: `${node} -e "console.log('# tests 1\\n# pass 1\\n# fail 0')"`, auto: true } });
  const cp = await turn(chat, () => writeFileSync(join(cwd, 'a.txt'), '1'));
  let v;
  for (let i = 0; i < 100 && !v?.runs.length; i++) { v = await ended(chat, cp); await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual(now(v), { state: 'passed' });
  rmSync(join(cwd, 'x'), { recursive: true });
});
