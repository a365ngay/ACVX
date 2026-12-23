/*
 * G1/G2 (docs/acvx-upgrade-status.vi.md): a turn cut off (ACVX killed, the account out of quota or
 * signed out) must not do again, by itself, a step whose result is not known, and whoever goes on
 * must hear what is done. The agent is a stand-in that counts what it "does" in a file outside the
 * project, so a step done twice shows as 2 there, whatever the history says.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { chatPaths, createChat, listChats, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { diagnostics } from '../src/diagnostics.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { resumeDecision, stepNote, stepTracker } from '../src/step-ledger.mjs';
import { listCopies } from '../src/team-copies.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';
import { toolTracker } from '../src/tool-events.mjs';
import { followRun } from '../src/web/recover.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, env } = makeSandbox();
const cfg = initAcm({ log: silent });
addProfile(cfg, { name: 'claude-2', kind: 'claude' }, { log: silent });
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });
const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
const ok = (text) => ({ ok: true, vendorSessionId: 's', text });
const quota = () => ({ ok: false, text: '', error: { kind: 'quota', message: 'limit', resetAt: Date.now() + 1e6 } });
const auth = () => ({ ok: false, text: '', error: { kind: 'auth', message: 'signed out' } });

/** A counter outside every project: what the stand-in agent "did" to the world. */
let counters = 0;
function counter() {
  const file = join(root, `effects-${counters += 1}.txt`);
  writeFileSync(file, '');
  return { hit: (what) => writeFileSync(file, `${readFileSync(file, 'utf8')}${what}\n`), count: (what) => readFileSync(file, 'utf8').split('\n').filter((l) => l === what).length };
}
const fresh = () => { const s = loadConfig(); return s; };
const freeAccounts = () => { const st = join(env.ACM_HOME, 'state.json'); try { const s = JSON.parse(readFileSync(st, 'utf8')); s.profiles = {}; writeFileSync(st, JSON.stringify(s)); } catch { /* none yet */ } };
const newChat = (cwd = root) => { const chat = createChat(fresh(), { cwd }); return chat; };

/* ---------------- the rule itself ---------------- */

test('one rule: what may go on by itself, and why you are asked otherwise', () => {
  assert.equal(resumeDecision({ known: false }), 'unknown');
  assert.equal(resumeDecision({ phase: 'prepare', team: true, open: [{ name: 'Bash' }] }), null, 'the agent had nothing yet');
  assert.equal(resumeDecision({ team: true }), 'team');
  assert.equal(resumeDecision({ open: [{ name: 'Bash' }] }), 'step');
  assert.equal(resumeDecision({ open: [] }), null);
  const t = stepTracker();
  t.event({ type: 'tool', id: '1', name: 'Read', detail: 'a.txt' });
  t.event({ type: 'tool', id: '2', name: 'Bash', detail: 'npm publish' });
  t.event({ type: 'tool-end', id: '2', status: 'ok' });
  t.event({ type: 'tool', id: '3', name: 'Edit', detail: 'b.txt' });
  t.event({ type: 'tool', id: '4', name: 'Bash', detail: 'rm -rf build' });
  t.event({ type: 'tool-end', id: '4', status: 'error' }, true); // stopped: it may have been cut halfway
  t.event({ type: 'tool', id: '5', name: 'Write', detail: 'c.txt' });
  t.event({ type: 'tool-end', id: '5', status: 'stopped' }); // how a runner closes what was open when the CLI ended
  t.event({ type: 'tool', id: '6', name: 'Bash', detail: 'deploy' });
  t.event({ type: 'tool-end', id: '6', status: 'unknown' });
  t.event({ type: 'tool', id: '7', name: 'Bash', detail: 'git push' });
  t.event({ type: 'tool-end', id: '7', status: 'refused' }); // not run: nothing to doubt
  assert.deepEqual(t.done().map((s) => [s.name, s.detail, s.status]), [['Bash', 'npm publish', 'ok'], ['Bash', 'git push', 'refused']]);
  assert.deepEqual(t.open().map((s) => s.name), ['Edit', 'Bash', 'Write', 'Bash'], 'reads are never in doubt');
});

/* ---------------- R02, R06, R10: ACVX killed ---------------- */

const src = new URL('../src/', import.meta.url).href;
const child = join(root, 'child.mjs');
writeFileSync(child, `
import { readFileSync, writeFileSync } from 'node:fs';
import { initAcm } from '${src}profiles.mjs';
import { toolTracker } from '${src}tool-events.mjs';
import { createAcmServer } from '${src}web/server.mjs';
const [point, cwd, effects] = process.argv.slice(2);
initAcm({ log() {} });
const die = () => { process.kill(process.pid, 'SIGKILL'); return new Promise(() => {}); };
const hit = (w) => writeFileSync(effects, readFileSync(effects, 'utf8') + w + '\\n');
const runTurn = async (o) => {
  if (point.startsWith('command')) {
    // as the runners report it: judged on the whole command. It writes (the counter), then ACVX is killed
    const tools = toolTracker(o.onEvent);
    const command = point === 'command that hides a write' ? "sed -ne '1p' -e 'w copy.txt' input.txt" : point === 'command into a variable' ? 'echo hello >$null' : point === 'command that reads' ? 'git status' : point.includes('test') ? 'npm test' : 'deploy --all';
    tools.start('t', { name: 'Bash', command, detail: command });
    if (point !== 'command that reads') hit('deploy');
    if (point.startsWith('command that failed')) tools.end('t', { status: 'error', exit: 1 });
    if (point.endsWith('then a look')) { tools.start('u', { name: 'Read', detail: 'log.txt' }); tools.end('u'); tools.start('v', { name: 'Bash', command: 'cat log.txt', detail: 'cat log.txt' }); tools.end('v'); }
    await new Promise((ok) => setTimeout(ok, 50));
    return die();
  }
  // the CLI reports the step, runs it (the counter), and ACVX is killed before the step's result comes
  o.onEvent({ type: 'tool', id: 'x', name: 'Bash', detail: 'deploy --token sk-test-0000000000000000' });
  hit('deploy');
  if (point === 'after result') o.onEvent({ type: 'tool-end', id: 'x', status: 'ok' });
  await new Promise((ok) => setTimeout(ok, 50));
  return die();
};
const { server } = createAcmServer({ runTurn, token: 't', ensure: async (_, b) => b });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const call = (path, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/chats' + path, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify(body) });
const { id } = await (await call('', { cwd })).json();
call('/' + id + '/send', { text: 'triển khai bản mới' }).catch(() => {});
setTimeout(() => process.exit(4), 20000);
`);

// The folder of the killed chat. It was the sandbox itself, which also holds the ACVX data of every case: a turn
// keeps a copy of the project as it was, so each case copied the cases before it, took longer than the one before
// (0.9 s for the first, 3.5 s for the eighth on a fast PC) and passed the child's 20 s on a slow build machine.
const killedIn = join(root, 'project-of-the-killed');
mkdirSync(killedIn);

async function killedAt(point, run = '') {
  const home = { ...env, ACM_HOME: join(root, `acm-${point.replace(/\W/g, '-')}${run}`) };
  const effects = join(root, `effects-${point.replace(/\W/g, '-')}${run}.txt`);
  writeFileSync(effects, '');
  const code = await new Promise((ok) => spawn(process.execPath, [child, point, killedIn, effects], { env: home, stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', (c, s) => ok(s ?? c)));
  assert.ok(code === 'SIGKILL' || code === 1, `${point}: killed, not ${code}`);
  return { c: loadConfig(home), deploys: () => readFileSync(effects, 'utf8').split('\n').filter((l) => l === 'deploy').length };
}

test('R02: killed after the step ran, before its result: not run again by itself, you see which step', { timeout: 60_000 }, async () => {
  const { c, deploys } = await killedAt('before result');
  const [{ id }] = listChats(c);
  assert.deepEqual(await recoverInterrupted(c), [], 'nothing goes on by itself');
  assert.deepEqual(await recoverInterrupted(c), [], 'nor at the next start');
  assert.equal(deploys(), 1);
  const it = loadChat(c, id).interrupted;
  assert.equal(it.ask, 'step');
  assert.deepEqual(it.steps, ['Bash'], 'the step with no result is named on the card');
  // R11: what is kept on disk names the step, never its command line (a key could be in it)
  assert.doesNotMatch(readFileSync(chatPaths(c, id).meta, 'utf8'), /sk-test|deploy --token/);
  assert.doesNotMatch(JSON.stringify(diagnostics(c, { env })), /sk-test|deploy|triển khai/);
  assert.equal(diagnostics(c, { env }).todo.interrupted, 1);
});

test('R01: killed after the step had its result: goes on by itself, once', { timeout: 60_000 }, async () => {
  const { c, deploys } = await killedAt('after result');
  const [{ id }] = listChats(c);
  assert.deepEqual(await recoverInterrupted(c), [id]);
  assert.equal(deploys(), 1);
  assert.equal(loadChat(c, id).interrupted.ask, undefined);
});

test('A01-02/A01-03: killed in a command that hides a write, or after one that failed, looked at since or not: not run again; in a plain look: goes on', { timeout: 180_000 }, async () => {
  // one after another, so that a slow case shows as itself and not as the load of the five beside it; 30 s a case,
  // half of what the two tests above give their one case
  for (const [point, ask, count] of [['command that hides a write', 'step', 1], ['command into a variable', 'step', 1], ['command that failed', 'step', 1], ['command that failed, then a look', 'step', 1], ['command that failed, a test, then a look', 'step', 1], ['command that reads', null, 0]]) {
    const { c, deploys } = await killedAt(point);
    const [{ id }] = listChats(c);
    assert.deepEqual(await recoverInterrupted(c), ask ? [] : [id], point);
    if (ask) assert.deepEqual(await recoverInterrupted(c), [], `${point}: nor at the next start`);
    assert.equal(deploys(), count, point);
    assert.equal(loadChat(c, id).interrupted.ask ?? null, ask, point);
    assert.deepEqual(loadChat(c, id).interrupted.steps ?? [], ask ? ['Bash'] : [], point);
  }
});

test('A01-02/A01-03, all six at once: no case is changed by the five that are killed and looked at beside it', { timeout: 180_000 }, async () => {
  // the cases above run one after another so that a slow one shows as itself; this one is for what that cannot show (review 2)
  const cases = [['command that hides a write', 'step', 1], ['command into a variable', 'step', 1], ['command that failed', 'step', 1], ['command that failed, then a look', 'step', 1], ['command that failed, a test, then a look', 'step', 1], ['command that reads', null, 0]];
  const got = await Promise.all(cases.map(async ([point, ask]) => {
    const { c, deploys } = await killedAt(point, '-together');
    const [{ id }] = listChats(c);
    const first = await recoverInterrupted(c);
    const second = ask ? await recoverInterrupted(c) : [];
    const it = loadChat(c, id).interrupted;
    return [point, first.length, second.length, deploys(), it.ask ?? null, it.steps ?? []];
  }));
  assert.deepEqual(got, cases.map(([point, ask, count]) => [point, ask ? 0 : 1, 0, count, ask, ask ? ['Bash'] : []]));
});

test('R10: when what a turn is doing cannot be written, it is not known, so it does not go on by itself', () => {
  const c = fresh();
  const chat = newChat();
  let fail = false;
  const write = (path, value) => { if (fail) throw new Error('disk full'); writeFileSync(path, JSON.stringify(value)); };
  const run = followRun(c, chat.id, 'turn-r10', { write });
  run.started();
  saveChat(c, { ...loadChat(c, chat.id), turnAt: Date.now(), pendingTurn: { text: 'x', at: Date.now(), auto: 0, turn: 'turn-r10' } });
  fail = true;
  run.event({ type: 'tool', id: '1', name: 'Bash', detail: 'deploy' }); // not written: the old record says "nothing open"
  return recoverInterrupted(c).then((ids) => {
    assert.ok(!ids.includes(chat.id), 'not resumed by itself');
    assert.equal(loadChat(c, chat.id).interrupted.ask, 'unknown');
  });
});

test('R10: the turn\'s record could not be written and not removed either: the chat\'s own file says not to trust it', async () => {
  const c = fresh();
  const chat = newChat();
  saveChat(c, { ...loadChat(c, chat.id), turnAt: Date.now(), pendingTurn: { text: 'x', at: Date.now(), auto: 0, turn: 't-r10b', ledgerBroken: true } });
  writeFileSync(chatPaths(c, chat.id).run, JSON.stringify({ turn: 't-r10b', phase: 'run', open: [] })); // stale: "nothing open"
  assert.ok(!(await recoverInterrupted(c)).includes(chat.id));
  assert.equal(loadChat(c, chat.id).interrupted.ask, 'unknown');
  let told = 0;
  const run = followRun(c, chat.id, 't-r10c', { write: () => { throw new Error('disk full'); }, onBroken: () => { told += 1; } });
  assert.equal(run.broken, true);
  assert.equal(run.writable(), false);
  assert.ok(told >= 2);
});

/* ---------------- R07: old or broken records ---------------- */

test('R07: a turn kept by an older ACVX (no record of its steps) or with a broken record waits for you', async () => {
  const c = fresh();
  const legacy = newChat();
  saveChat(c, { ...loadChat(c, legacy.id), turnAt: Date.now(), pendingTurn: { text: 'cũ', at: Date.now(), auto: 0 } });
  const broken = newChat();
  saveChat(c, { ...loadChat(c, broken.id), turnAt: Date.now(), pendingTurn: { text: 'hỏng', at: Date.now(), auto: 0, turn: 'abc' } });
  writeFileSync(chatPaths(c, broken.id).run, '{"turn": "abc", "pha');
  const ids = await recoverInterrupted(c);
  for (const chat of [legacy, broken]) {
    assert.ok(!ids.includes(chat.id));
    assert.equal(loadChat(c, chat.id).interrupted.ask, 'unknown');
    assert.ok(loadChat(c, chat.id).interrupted.text, 'the request is still there to read');
  }
});

/* ---------------- R03 + R04: another account goes on ---------------- */

test('R03 chat: a step that finished before the account ran out is told to the next one, which does not do it again', async () => {
  freeAccounts();
  const c = fresh();
  const chat = loadChat(c, newChat().id);
  chat.current = 'claude-main';
  const fx = counter();
  const prompts = [];
  const res = await sendMessage(c, chat, 'phát hành gói', { runTurn: async (o) => {
    prompts.push(o.prompt);
    if (prompts.length === 1) {
      o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'npm publish --otp 123456' });
      fx.hit('publish');
      o.onEvent({ type: 'tool-end', id: '1', status: 'ok' });
      return quota();
    }
    // a careful agent: it does not publish again when told that it was done
    if (!/npm publish/.test(o.prompt)) fx.hit('publish');
    return ok('đã kiểm tra, gói đã phát hành');
  } });
  assert.equal(res.ok, true);
  assert.equal(fx.count('publish'), 1);
  assert.match(prompts[1], /bị ngắt giữa chừng/);
  assert.match(prompts[1], /đã chạy xong[\s\S]*Bash: npm publish/);
});

test('R03 chat: a step with no result when the account ran out: no other account runs the turn, you are asked', async () => {
  freeAccounts();
  const c = fresh();
  const chat = loadChat(c, newChat().id);
  chat.current = 'claude-main';
  const fx = counter();
  let calls = 0;
  const warned = [];
  const res = await sendMessage(c, chat, 'phát hành gói', { ui: { warn: (t) => warned.push(t) }, runTurn: async (o) => {
    calls += 1;
    o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'npm publish' });
    fx.hit('publish');
    o.onEvent({ type: 'tool-end', id: '1', status: 'stopped' }); // the runner closes it when the CLI ends
    return calls === 1 ? auth() : ok('xong');
  } });
  assert.equal(calls, 1, 'nothing goes to another account');
  assert.equal(fx.count('publish'), 1);
  assert.equal(res.ok, false);
  assert.equal(res.error.kind, 'uncertain');
  assert.match(res.error.message, /Bash/);
  const saved = loadChat(c, chat.id);
  assert.equal(saved.interrupted?.ask, 'step', 'the chat offers to go on, after you checked');
  assert.deepEqual(saved.interrupted?.steps, ['Bash']);
  const last = readChatTranscript(c, chat.id).at(-1);
  assert.equal(last.cut, 'failed');
});

test('R03 chat, with the runners\' own step tracker: a step the CLI left open when it ended is in doubt', async () => {
  freeAccounts();
  const c = fresh();
  const chat = loadChat(c, newChat().id);
  chat.current = 'claude-main';
  let calls = 0;
  const res = await sendMessage(c, chat, 'phát hành gói', { runTurn: async (o) => {
    calls += 1;
    const tools = toolTracker(o.onEvent);
    tools.start('cli-1', { name: 'Bash', detail: 'npm publish' });
    tools.finish('stopped'); // what runners.mjs does when the CLI ends with an error
    return quota();
  } });
  assert.equal(calls, 1);
  assert.equal(res.error.kind, 'uncertain');
});

test('A01-02 chat: out of quota or signed out in a command that hides a write, or right after one that failed: no other account runs it', async () => {
  for (const [how, command, end] of [[quota, "sed -ne '1p' -e 'w copy.txt' input.txt", null], [auth, "sed -ne '1p' -e 'w copy.txt' input.txt", null], [quota, 'deploy --all', 'error'], [auth, 'deploy --all', 'error']]) {
    freeAccounts();
    const c = fresh();
    const chat = loadChat(c, newChat().id);
    chat.current = 'claude-main';
    const fx = counter();
    let calls = 0;
    const res = await sendMessage(c, chat, 'việc', { runTurn: async (o) => {
      calls += 1;
      const tools = toolTracker(o.onEvent);
      tools.start('t', { name: 'Bash', command, detail: command });
      fx.hit('write');
      if (end) { tools.end('t', { status: end, exit: 1 }); o.onEvent({ type: 'text', text: "You've hit your limit" }); }
      tools.finish('stopped');
      return how();
    } });
    assert.deepEqual([calls, fx.count('write'), res.error?.kind], [1, 1, 'uncertain'], `${command}, ${end}`);
    assert.equal(loadChat(c, chat.id).interrupted?.ask, 'step');
  }
});

/** A project whose test does something each time it runs, and fails: what `npm test` is, nobody can tell from its name. */
function actingTest() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-resume-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', scripts: { test: 'node act.cjs' } }));
  writeFileSync(join(dir, 'act.cjs'), "require('fs').appendFileSync('orders.txt', 'order\\n'); process.exit(require('fs').existsSync('fixed') ? 0 : 1);");
  const run = () => { try { execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], { cwd: dir, stdio: 'ignore', shell: process.platform === 'win32' }); return 'ok'; } catch { return 'error'; } };
  return { dir, run, orders: () => readFileSync(join(dir, 'orders.txt'), 'utf8').split('\n').filter(Boolean).length };
}

test('F02/F03 chat: a test that failed, or a failure only looked at since: no other account goes on by itself; done well since, or a check you set to repeat: one does', { timeout: 60_000 }, async () => {
  const step = (tools, id, name, command, status) => { tools.start(id, { name, ...(name === 'Bash' ? { command } : {}), detail: command }); tools.end(id, { status, ...(status === 'error' ? { exit: 1 } : {}) }); };
  const cases = [
    ['the test failed', (tools, p) => step(tools, 't', 'Bash', 'npm test', p.run()), 1, 1],
    ['the test failed, a log was read', (tools, p) => { step(tools, 't', 'Bash', 'npm test', p.run()); step(tools, 'u', 'Read', 'log.txt', 'ok'); }, 1, 1],
    ['the agent ran it again and it went well', (tools, p) => { step(tools, 't', 'Bash', 'npm test', p.run()); writeFileSync(join(p.dir, 'fixed'), ''); step(tools, 'u', 'Bash', 'npm test', p.run()); }, 2, 2],
    ['you set it as the check to repeat', (tools, p) => step(tools, 't', 'Bash', 'npm test', p.run()), 2, 1, true],
  ];
  for (const [what, act, calls, orders, repeat] of cases) {
    freeAccounts();
    const c = fresh();
    const p = actingTest();
    if (repeat) setProjectCheck(c, p.dir, { command: 'npm test', auto: true });
    const chat = loadChat(c, newChat(p.dir).id);
    chat.current = 'claude-main';
    const prompts = [];
    const res = await sendMessage(c, chat, 'việc', { runTurn: async (o) => {
      prompts.push(o.prompt);
      if (prompts.length > 1) return ok('xong');
      act(toolTracker(o.onEvent), p);
      return quota();
    } });
    assert.deepEqual([prompts.length, p.orders()], [calls, orders], what);
    if (calls === 1) {
      assert.equal(res.error?.kind, 'uncertain', what);
      const it = loadChat(c, chat.id).interrupted;
      assert.deepEqual([it?.ask, it?.steps], ['step', ['Bash']], what);
      const flow = readChatTranscript(c, chat.id).at(-1).flow ?? [];
      assert.ok(JSON.stringify(flow).includes('npm test'), `${what}: the history tells which step`);
    } else {
      assert.equal(res.ok, true, what);
      assert.match(prompts[1], /KẾT THÚC BẰNG LỖI[\s\S]*Bash: npm test/, `${what}: whoever goes on hears that it failed`);
    }
  }
});

test('F02/F03 team: a worker whose test failed and who ran out: no replacement runs it', { timeout: 60_000 }, async () => {
  const p = actingTest();
  git(p.dir, 'init', '-q'); git(p.dir, 'add', '-A'); git(p.dir, 'commit', '-q', '-m', 'init');
  const { prompts, chat } = await teamRun((o) => {
    const tools = toolTracker(o.onEvent);
    tools.start('t', { name: 'Bash', command: 'npm test', detail: 'npm test' });
    tools.end('t', { status: p.run(), exit: 1 });
    tools.start('u', { name: 'Read', detail: 'log.txt' }); tools.end('u');
    return quota();
  }, { cwd: p.dir });
  assert.deepEqual([prompts.length, p.orders()], [1, 1]);
  assert.deepEqual(loadChat(fresh(), chat.id).interrupted?.steps, ['t1: Bash']);
});

test('R06: Stop pressed while another account was about to take over: no CLI is started', async () => {
  freeAccounts();
  const c = fresh();
  const chat = loadChat(c, newChat().id);
  chat.current = 'claude-main';
  const ac = new AbortController();
  let calls = 0;
  const res = await sendMessage(c, chat, 'việc', { signal: ac.signal, runTurn: async () => { calls += 1; ac.abort(); return quota(); } });
  assert.equal(calls, 1);
  assert.equal(res.aborted, true);
  assert.equal(readChatTranscript(c, chat.id).at(-1).cut, 'stopped');
});

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-resume-'));
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'app.js'), 'base\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

async function teamRun(work, { isolate = false, cwd = repo() } = {}) {
  freeAccounts();
  const chat = createChat(fresh(), { cwd });
  chat.team = normalizeTeam({ enabled: true, reviewRounds: 0, isolate }, fresh());
  const prompts = [];
  const warns = [];
  const r = await runTeam(fresh(), chat, 'Sửa API', { ui: { event() {}, warn: (w) => warns.push(w) }, runTurn: async (o) => {
    if (o.prompt.includes('agent LẬP KẾ HOẠCH')) return ok(json({ summary: 'k', tasks: [{ id: 't1', title: 'VIỆC-MỘT', role: 'coder', detail: 'd' }, { id: 't2', title: 'VIỆC-HAI', role: 'coder', detail: 'd' }] }));
    if (o.prompt.includes('agent REVIEW (') || o.prompt.includes('chưa có kết luận đọc được')) return ok(json({ ok: true, summary: 'Ổn' }));
    if (o.prompt.includes('TASK CỦA BẠN: t2')) return ok('xong');
    prompts.push(o.prompt);
    return work(o, prompts.length);
  } });
  return { r, prompts, warns, cwd, chat };
}

test('R03 team: a worker that ran out after a finished step: the next account hears it and does not do it again', async () => {
  const fx = counter();
  const { prompts, chat } = await teamRun((o, n) => {
    if (n === 1) {
      o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'migrate --apply' });
      fx.hit('migrate');
      o.onEvent({ type: 'tool-end', id: '1', status: 'ok' });
      return quota();
    }
    if (!/migrate --apply/.test(o.prompt)) fx.hit('migrate');
    return ok('xong');
  });
  assert.equal(prompts.length, 2);
  assert.equal(fx.count('migrate'), 1);
  assert.equal(loadChat(fresh(), chat.id).interrupted, undefined, 'nothing is left in doubt');
});

test('R04 team: a worker signed out in the middle of a step: no replacement runs it, its copy is kept', async () => {
  const fx = counter();
  const { r, prompts, warns, chat } = await teamRun((o) => {
    o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'migrate --apply' });
    writeFileSync(join(o.cwd, 'app.js'), 'half\n');
    fx.hit('migrate');
    o.onEvent({ type: 'tool-end', id: '1', status: 'stopped' });
    return auth();
  }, { isolate: true });
  assert.equal(prompts.length, 1, 'no other account was given the task');
  assert.equal(fx.count('migrate'), 1);
  assert.equal(r.ok, false);
  assert.ok(warns.some((w) => /chưa rõ kết quả/i.test(w)), warns.join('\n'));
  const kept = listCopies(fresh()).filter((x) => x.why === 'uncertain');
  assert.equal(kept.length, 1, 'the worktree is kept to look at');
  assert.equal(readFileSync(join(kept[0].path, 'app.js'), 'utf8'), 'half\n');
  // T2: the chat offers "Tiếp tục" for the turn and waits for you, naming the step in doubt
  const it = loadChat(fresh(), chat.id).interrupted;
  assert.equal(it?.ask, 'team');
  assert.equal(it.text, 'Sửa API');
  assert.equal(it.why, 'auth');
  assert.deepEqual(it.steps, ['t1: Bash']);
});

/* ---------------- R05, R08, R12: one resume at a time ---------------- */

let gate = null;
let approvalProbe = null;
const runs = [];
const work = mkdtempSync(join(tmpdir(), 'acm-resume-chat-')); // small: the turn's folder snapshot is quick
const { server, token, resumeInterrupted } = createAcmServer({ token: 'tok', spawnLogin() {}, runTurn: async (o) => { runs.push(o.prompt); if (approvalProbe) await approvalProbe(o); if (gate) await gate; return ok('xong'); } });
let port;
before(async () => { await new Promise((ok2) => server.listen(0, '127.0.0.1', ok2)); port = server.address().port; });
after(() => server.close());
const call = (method, path, body) => new Promise((ok2, fail) => {
  const req = request({ host: '127.0.0.1', port, method, path, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
    let data = '';
    res.on('data', (x) => { data += x; });
    res.on('end', () => ok2({ status: res.statusCode, json: () => JSON.parse(data || 'null') }));
  });
  req.on('error', fail);
  req.end(body ? JSON.stringify(body) : undefined);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The turn ran and is over: its CLI call happened and the chat takes another turn again. */
const idle = async (id, n) => {
  for (let i = 0; i < 500 && runs.length <= n; i += 1) await sleep(10);
  for (let i = 0; i < 500 && (await call('GET', `/api/chats/${id}`)).json().chat.running; i += 1) await sleep(10);
};

test('R05/R08: "Tiếp tục" clicked twice while the start-up resume fires: one CLI call each time, 20 times', async () => {
  for (let i = 0; i < 20; i += 1) {
    const c = fresh();
    const chat = (await call('POST', '/api/chats', { cwd: work })).json();
    saveChat(c, { ...loadChat(c, chat.id), interrupted: { text: `việc ${i}`, at: Date.now(), auto: 0 } });
    let release;
    gate = new Promise((ok2) => { release = ok2; });
    const n = runs.length;
    const answers = await Promise.all([
      call('POST', `/api/chats/${chat.id}/resume`, {}),
      Promise.resolve().then(() => resumeInterrupted(chat.id, `127.0.0.1:${port}`, port)),
      call('POST', `/api/chats/${chat.id}/resume`, {}),
    ]);
    release(); gate = null;
    await idle(chat.id, n);
    assert.equal(runs.length - n, 1, `round ${i}: one call, not ${runs.length - n}`);
    assert.equal(answers.filter((a) => a === true || a?.status === 200).length, 1, `round ${i}: one taker`);
    assert.equal((await call('POST', `/api/chats/${chat.id}/resume`, {})).status, 404, 'nothing left to go on with');
  }
});

test('R10: a step that needs your approval is refused while what the turn does cannot be written', async () => {
  const c = fresh();
  const chat = (await call('POST', '/api/chats', { cwd: work })).json();
  const runFile = chatPaths(c, chat.id).run;
  let answer = null;
  approvalProbe = async (o) => {
    // the disk refuses: the record's path is taken by a folder, so it can be neither written nor removed
    rmSync(runFile, { force: true });
    mkdirSync(runFile);
    answer = await o.approval.ask({ tool: 'Bash', detail: 'deploy', input: { command: 'deploy' } });
  };
  const n = runs.length;
  await call('POST', `/api/chats/${chat.id}/send`, { text: 'triển khai' });
  await idle(chat.id, n);
  approvalProbe = null;
  assert.equal(answer?.allow, false);
  assert.match(answer.message, /không ghi được trạng thái lượt/);
  rmSync(runFile, { recursive: true, force: true });
});

test('R02 (go on after you checked): the resumed request names the step with no result', async () => {
  const c = fresh();
  const chat = (await call('POST', '/api/chats', { cwd: work })).json();
  saveChat(c, { ...loadChat(c, chat.id), interrupted: { text: 'triển khai', at: Date.now(), auto: 0, ask: 'step', steps: ['Bash'] } });
  const n = runs.length;
  assert.equal((await call('POST', `/api/chats/${chat.id}/resume`, {})).status, 200);
  await idle(chat.id, n);
  assert.equal(runs.length - n, 1);
  assert.match(runs.at(-1), /CHƯA RÕ kết quả[\s\S]*Bash/);
});

test('R12: two chats with the same words are two turns, each goes on by itself once', async () => {
  const c = fresh();
  const ids = [];
  for (let i = 0; i < 2; i += 1) {
    const chat = (await call('POST', '/api/chats', { cwd: work })).json();
    const turn = `same-${i}`;
    saveChat(c, { ...loadChat(c, chat.id), turnAt: Date.now(), pendingTurn: { text: 'sửa lỗi đăng nhập', at: Date.now(), auto: 0, turn } });
    writeFileSync(chatPaths(c, chat.id).run, JSON.stringify({ turn, phase: 'prepare', open: [] }));
    ids.push(chat.id);
  }
  const back = await recoverInterrupted(c);
  assert.deepEqual(ids.filter((id) => back.includes(id)), ids);
  const n = runs.length;
  for (const id of ids) resumeInterrupted(id, `127.0.0.1:${port}`, port);
  for (const id of ids) await idle(id, n + 1);
  assert.equal(runs.length - n, 2);
});

test('R06: resuming by itself switched off: nothing goes on at the start, the turn waits for you', async () => {
  const c = { ...fresh(), resumeInterrupted: false };
  const chat = (await call('POST', '/api/chats', { cwd: work })).json();
  saveChat(c, { ...loadChat(c, chat.id), turnAt: Date.now(), pendingTurn: { text: 'x', at: Date.now(), auto: 0, turn: 'off' } });
  writeFileSync(chatPaths(c, chat.id).run, JSON.stringify({ turn: 'off', phase: 'prepare', open: [] }));
  assert.ok(!(await recoverInterrupted(c)).includes(chat.id));
  assert.ok(loadChat(c, chat.id).interrupted.text);
});

test('stepNote hides what looks like a key and keeps lines short', () => {
  const note = stepNote({ done: [{ name: 'Bash', detail: 'curl -H "Authorization: Bearer sk-abcdefgh12345678"', status: 'ok' }], open: [{ name: 'Edit', detail: 'x'.repeat(400) }] });
  assert.doesNotMatch(note, /sk-abcdefgh/);
  assert.ok(note.split('\n').every((l) => l.length < 260));
});
