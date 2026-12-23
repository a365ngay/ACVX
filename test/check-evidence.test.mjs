// What a check is worth, everywhere the same: a command that ended well is not a suite that passed, a result belongs to
// the files it saw (also those outside Git that you name), a workflow goes on only with what its step asks for, and a
// copy of a team goes into the project only beside what is there, never over it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join, sep } from 'node:path';
import { test as run } from 'node:test';

import * as inputs from '../src/check-inputs.mjs';
import { checkedInputs, inputsMoved, markInputs } from '../src/check-inputs.mjs';
import { chatPaths, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { projectCheck, setProjectCheck } from '../src/projects.mjs';
import { copyDiff, deleteCopy, listCopies, restoreCopy, restorePlan } from '../src/team-copies.mjs';
import { checkWatcher, judge } from '../src/team-evidence.mjs';
import { runTeam } from '../src/team.mjs';
import { planExport } from '../src/transfer.mjs';
import { judgeRun, runCheck, verdict } from '../src/verify.mjs';
import { STATES, WHYS } from '../src/web/public/verdict.js';
import { createAcmServer } from '../src/web/server.mjs';
import { applyWorktree, createWorktree, keepWorktree, removeWorktree } from '../src/worktree.mjs';
import { backToCheck, beginRun, checkOutcome, goOn, letThrough, normalizeWorkflow, restsOn, stepOver } from '../src/workflow.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const box = makeSandbox();
const test = (name, fn) => run(name, { timeout: 60_000 }, fn);
const cfg = initAcm({ log: silent });
const tick = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const until = async (fn, what) => { const end = Date.now() + 20_000; for (;;) { const r = await fn(); if (r) return r; assert.ok(Date.now() < end, `never: ${what}`); await tick(15); } };
const folder = () => mkdtempSync(join(tmpdir(), 'acm-proof-'));
const says = (text, code = 0) => `"${process.execPath}" -e "process.stdout.write(Buffer.from('${Buffer.from(text).toString('base64')}','base64')),process.exitCode=${code}"`;

/* ---------------- B02-01: one rule ---------------- */

const FULL = 'ℹ tests 3\nℹ pass 3\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\n';
const CASES = [
  // what ran, what it printed, its exit code -> the state and why
  ['node', 'node --test', FULL, 0, 'passed'],
  ['pytest', 'python -m pytest', '===== 4 passed in 0.12s =====\n', 0, 'passed'],
  ['jest', 'npx jest', 'Test Suites: 1 passed, 1 total\nTests:       4 passed, 4 total\n', 0, 'passed'],
  ['output nobody knows', 'npm test', 'All good!\n', 0, 'partial', 'unread'],
  ['no output at all', 'npm test', '', 0, 'partial', 'unread'],
  ['a script of your own', 'make verify', 'done\n', 0, 'partial', 'unread'],
  ['only a build', 'npm run build', 'compiled 12 files in 2s\n', 0, 'partial', 'build'],
  ['tests left out', 'python -m pytest', '=== 4 passed, 1 skipped in 0.12s ===\n', 0, 'partial', 'skipped'],
  ['a part of the tests', 'npx jest src/a', 'Tests:       2 passed, 2 total\n', 0, 'partial', 'narrow'],
  ['no test ran', 'python -m pytest', 'no tests ran in 0.01s\n', 5, 'unverified', 'empty'],
  ['no test ran, and it ended well', 'npx jest', 'No tests found, exiting with code 0\n', 0, 'unverified', 'empty'],
  ['a failure', 'node --test', FULL.replace('pass 3', 'pass 2').replace('fail 0', 'fail 1'), 1, 'failed'],
  ['a failure behind a good exit code', 'node --test', FULL.replace('pass 3', 'pass 2').replace('fail 0', 'fail 1'), 0, 'failed'],
  ['an exit code and nothing else', 'npm test', 'boom\n', 1, 'failed'],
];

test('B02-01: the check ACVX runs, the one an agent runs and the one of a team come to the same conclusion', async () => {
  const cwd = folder();
  await Promise.all(CASES.map(async ([name, command, text, code, state, why]) => {
    // the runner's own words behind the exit code it gave; which command it was is told apart by its text only
    const ran = await runCheck({ command: says(text, code), cwd });
    const { checkScope } = await import('../src/team-evidence.mjs');
    const scope = checkScope(command);
    const own = { ...ran, kind: scope?.kind ?? null, wide: scope ? scope.wide : true };
    if (own.kind === 'build') delete own.counts;
    assert.deepEqual(judgeRun(own), why ? { state, why } : { state }, name);
    if (!scope) return;
    const w = checkWatcher();
    w.event('t', { type: 'tool', id: 1, name: 'Bash', detail: command });
    w.event('t', { type: 'tool-end', id: 1, status: code ? 'error' : 'ok', exit: code, ...(own.counts ? { counts: own.counts } : {}) });
    const s = w.state();
    const { ok } = judge(s, false); // the reviewer said no: only full evidence can still make it a pass
    assert.equal(ok, state === 'passed', `${name}: a team`);
    if (state === 'failed') assert.equal(s[scope.kind], false, name);
    if (state === 'partial') assert.deepEqual([s[scope.kind], Boolean(s.partial) || scope.kind === 'build'], [true, true], name);
  }));
  for (const [, , , , state, why] of CASES) assert.ok(STATES[state] && (!why || WHYS[why]));
  const late = await runCheck({ command: `"${process.execPath}" -e "console.log('# tests 1\\n# pass 1');setInterval(()=>{},1000)"`, cwd, minutes: 0.03 });
  assert.deepEqual(judgeRun(late), { state: 'unverified', why: 'timeout' }, 'the tests it had printed do not make up for the end it did not get to');
});

/* ---------------- B02-02: files outside Git ---------------- */

test('B02-02: files outside Git: what can be named, what is kept of them, and when they count as changed', () => {
  const cwd = folder();
  writeFileSync(join(cwd, '.env.local'), 'TOKEN=mật-khẩu-giả-123');
  mkdirSync(join(cwd, 'cấu hình'));
  writeFileSync(join(cwd, 'cấu hình', 'a.json'), '{}');
  mkdirSync(join(cwd, 'deps'));
  for (let i = 0; i < 301; i += 1) writeFileSync(join(cwd, 'deps', `${i}`), '');
  // a folder named with the separator of this system at its end is the folder (with "\\" that is Windows only: see F15-01)
  assert.deepEqual(checkedInputs(cwd, ['.env.local', ' ./.env.local ', `cấu hình${sep}`, 'cấu hình/', '', null, 'chưa-có.json']), ['.env.local', 'cấu hình', 'chưa-có.json']);
  for (const [bad, why] of [['.', /không chọn cả dự án/], ['..', /không chọn cả dự án/], ['../..', /không chọn cả dự án/], ['*.env', /ký tự thay thế/], ['deps', /quá lớn/]]) assert.throws(() => checkedInputs(cwd, [bad]), why, bad);
  assert.throws(() => checkedInputs(cwd, Array.from({ length: 21 }, (_, i) => `f${i}`)), /tối đa 20/);

  const names = ['.env.local', 'cấu hình', 'chưa-có.json'];
  const before = markInputs(cfg, cwd, names);
  assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, names)), []);
  assert.doesNotMatch(JSON.stringify(before), /mật|TOKEN/);
  const key = join(cfg.hub, 'check-inputs.key');
  assert.equal(statSync(key).size, 32);
  if (process.platform !== 'win32') assert.equal(statSync(key).mode & 0o077, 0);
  writeFileSync(join(cwd, '.env.local'), 'TOKEN=mật-khẩu-giả-123'); // written again, the same
  assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, names)), []);
  writeFileSync(join(cwd, 'cấu hình', 'b.json'), '');
  writeFileSync(join(cwd, 'chưa-có.json'), '');
  rmSync(join(cwd, '.env.local'));
  assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, names)), names, 'gone, one more in it, there now');
  assert.deepEqual(inputsMoved(undefined, markInputs(cfg, cwd, ['cấu hình'])), ['cấu hình'], 'named only now: the result did not look at it');

  assert.deepEqual(setProjectCheck(cfg, cwd, { command: 'npm test', inputs: ['.env.local'] }).inputs, ['.env.local']);
  assert.deepEqual(setProjectCheck(cfg, cwd, { command: 'npm run test' }).inputs, ['.env.local'], 'a page that knows nothing of them leaves them');
  assert.equal(setProjectCheck(cfg, cwd, { command: 'npm test', inputs: [] }).inputs, undefined);
  assert.equal(planExport(cfg, { native: true }).entries.some((e) => /check-inputs/.test(e.name)), false, 'the key stays on this computer');
});

/*
 * F15-01, 02. CI on Linux had 'cấu hình/' for the input 'cấu hình\': "\" was made a "/" in the name on every system, while
 * the file looked at was found by the system's own rules. On Linux and macOS "\" is a letter of a file's name, so the name
 * kept ('a/b') was another file than the one checked ('a\b'). The rules of both systems are run here on any of them; the
 * part on real files needs a system that allows such a name, and is left out on Windows for that reason alone.
 */
test('F15-01, 02: one name for one file, by the rules of the system: what is checked, marked and compared is the file you named', () => {
  const name = (p, cwd, s) => inputs.inputName?.(cwd, s, p);
  assert.deepEqual(['cấu hình\\', 'cấu hình/', 'cấu hình\\a.json', '.\\x\\..\\y', '..\\ngoài'].map((s) => name(path.win32, 'C:\\dự án', s)), ['cấu hình', 'cấu hình', 'cấu hình/a.json', 'y', '../ngoài'], 'Windows: "\\" separates');
  assert.deepEqual(['cấu hình\\', 'cấu hình/', 'cấu hình/a.json', 'ghi\\chú.txt', './x/../y', '../ngoài'].map((s) => name(path.posix, '/dự án', s)), ['cấu hình\\', 'cấu hình', 'cấu hình/a.json', 'ghi\\chú.txt', 'y', '../ngoài'], 'elsewhere: "\\" is part of the name');
  assert.equal(name(path.win32, 'C:\\dự án', 'D:\\khác\\a.txt'), 'D:/khác/a.txt');
  assert.equal(name(path.posix, '/dự án', '/khác/a.txt'), '../khác/a.txt');
  const cwd = folder();
  mkdirSync(join(cwd, 'ghi'));
  writeFileSync(join(cwd, 'ghi', 'chú.txt'), 'trong thư mục');
  if (sep === '/') {
    writeFileSync(join(cwd, 'ghi\\chú.txt'), 'tên có dấu gạch chéo ngược');
    const [kept] = checkedInputs(cwd, ['ghi\\chú.txt']);
    assert.equal(kept, 'ghi\\chú.txt');
    const before = markInputs(cfg, cwd, [kept]);
    writeFileSync(join(cwd, 'ghi', 'chú.txt'), 'tệp kia đổi');
    assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, [kept])), [], 'the other file is not this input');
    writeFileSync(join(cwd, 'ghi\\chú.txt'), 'đổi');
    assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, [kept])), [kept]);
  } else {
    const [kept] = checkedInputs(cwd, ['ghi\\chú.txt']);
    assert.equal(kept, 'ghi/chú.txt');
    const before = markInputs(cfg, cwd, [kept]);
    writeFileSync(join(cwd, 'ghi', 'chú.txt'), 'đổi');
    assert.deepEqual(inputsMoved(before, markInputs(cfg, cwd, [kept])), [kept], 'the name kept leads to the file you named');
  }
});

/** A server whose agent does `work(o)`; `go(chat, body)` is what the page sends for a workflow. */
async function serve(t, work) {
  const seen = [];
  const { server, token, recoverFlows } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => {
    seen.push(/Bước (\d)/.exec(o.prompt)?.[1] ?? 'you');
    return { ok: true, text: 'xong', vendorSessionId: `s${seen.length}`, ...await work?.(o) };
  } });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    try { return { status: r.status, body: JSON.parse(text) }; } catch { return { status: r.status, body: text }; }
  };
  const state = (chat, s) => until(async () => { const { flow } = (await call('GET', `chats/${chat.id}/flow`)).body; return flow && (flow.state === s || flow.why === s) ? flow : null; }, s);
  return { seen, call, state, recoverFlows, act: (chat, what) => call('POST', `chats/${chat.id}/flow`, { do: what }) };
}
const step = (title, permission, pause = false) => ({ kind: 'agent', title, permission, prompt: `làm ${title}`, pause });
const gate = (accept) => ({ kind: 'check', title: 'Kiểm tra', pause: false, ...(accept ? { accept } : {}) });
/** Starts a workflow in a new chat of `cwd`. `old`: as 2.0.0 saved it, without what is enough for its check. */
async function begin(s, cwd, steps, { old = false } = {}) {
  const c = loadConfig();
  const chat = createChat(c, { cwd });
  const r = await s.call('POST', 'workflows', { name: 'W', steps });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { id } = r.body.workflows.at(-1);
  if (old) { // the settings of 2.0.0: no `accept` in them
    const saved = loadConfig();
    for (const x of saved.workflows.at(-1).steps) delete x.accept;
    saveConfig(saved);
  }
  const started = await s.call('POST', `chats/${chat.id}/flow`, { start: id });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  return chat;
}
const writes = (cwd) => { let n = 0; return (o) => { if (!/Bước 3/.test(o.prompt)) writeFileSync(join(cwd, 'x.txt'), `${n += 1}`); }; };

test('B02-02: a new workflow goes on by itself only on a full pass; one that allows less says when it did', async (t) => {
  const cwd = folder();
  const s = await serve(t, writes(cwd));
  setProjectCheck(loadConfig(), cwd, { command: says('All good!\n') });
  // strict, which is what a new one is when it says nothing
  let chat = await begin(s, cwd, [step('A', 'edits'), gate(), step('C', 'edits')]);
  let f = await s.state(chat, 'partial');
  assert.deepEqual([f.state, f.at, f.note], ['paused', 1, WHYS.unread]);
  await tick(100);
  assert.deepEqual(s.seen, ['1'], 'the step after it did not start');
  assert.equal((await s.act(chat, 'accept')).status, 200);
  f = await s.state(chat, 'done');
  assert.deepEqual([f.results[1].state, f.results[1].part, f.results[1].by], ['ok', 'unread', 'you'], 'what you let through stays written down');
  assert.equal(f.held, undefined);

  s.seen.length = 0;
  chat = await begin(s, cwd, [step('A', 'edits'), gate('partial'), step('C', 'edits')]);
  f = await s.state(chat, 'done');
  assert.deepEqual([f.results[1].part, f.results[1].by, s.seen], ['unread', 'rule', ['1', '3']]);

  // a full pass leaves no such note, and what failed never goes on, whatever the step allows
  setProjectCheck(loadConfig(), cwd, { command: says(FULL) });
  chat = await begin(s, cwd, [step('A', 'edits'), gate(), step('C', 'edits')]);
  assert.equal((await s.state(chat, 'done')).results[1].part, undefined);
  setProjectCheck(loadConfig(), cwd, { command: says('boom\n', 1) });
  chat = await begin(s, cwd, [step('A', 'edits'), gate('partial'), step('C', 'edits')]);
  await s.state(chat, 'check');
  assert.equal((await s.act(chat, 'accept')).status, 400, 'there is nothing to let through');
});

test('B02-02: a workflow from before this choice asks before a step that may change something, and not before one that only reads', async (t) => {
  const cwd = folder();
  const s = await serve(t, writes(cwd));
  setProjectCheck(loadConfig(), cwd, { command: says('All good!\n') });
  const chat = await begin(s, cwd, [step('A', 'edits'), gate(), step('C', 'edits')], { old: true });
  const f = await s.state(chat, 'policy');
  assert.deepEqual([f.at, f.note, s.seen], [1, WHYS.unread, ['1']]);
  await s.act(chat, 'go'); // checked again: still the same, so it asks again
  await until(async () => (await s.state(chat, 'policy')).since > f.since, 'a second look');
  assert.deepEqual(s.seen, ['1']);
  await s.act(chat, 'accept');
  assert.equal((await s.state(chat, 'done')).results[1].by, 'you');

  const reads = await begin(s, cwd, [step('A', 'edits'), gate(), step('C', 'plan')], { old: true });
  assert.deepEqual((({ part, by }) => [part, by])((await s.state(reads, 'done')).results[1]), ['unread', 'rule']);
});

test('B02-02: a file changed after the check, in Git or outside of it: the pass is void and the next step waits', async (t) => {
  const cwd = folder();
  writeFileSync(join(cwd, '.gitignore'), '.env.local\n');
  writeFileSync(join(cwd, '.env.local'), 'A=1');
  const s = await serve(t, writes(cwd));
  setProjectCheck(loadConfig(), cwd, { command: says(FULL), inputs: ['.env.local'] });
  const steps = [step('A', 'edits'), gate(), step('C', 'edits', true)];
  let chat = await begin(s, cwd, steps);
  await s.state(chat, 'pause');
  const cp = loadChat(cfg, chat.id).checkpoints.at(-1);
  const look = async () => (await s.call('GET', `chats/${chat.id}/checkpoints/${cp.id}/check`)).body;
  assert.equal((await look()).stale, false);
  writeFileSync(join(cwd, '.env.local'), 'A=2');
  assert.deepEqual((({ stale, moved }) => [stale, moved])(await look()), [true, ['.env.local']]);
  assert.doesNotMatch(readFileSync(chatPaths(cfg, chat.id).meta, 'utf8'), /A=[12]/);

  await s.act(chat, 'go');
  let f = await s.state(chat, 'stale');
  assert.deepEqual([f.at, f.state, s.seen], [1, 'paused', ['1']], 'back at the check, the step did not start');
  await s.act(chat, 'go'); // check again: with the file as it is now
  await s.state(chat, 'pause');
  await s.act(chat, 'go');
  assert.equal((await s.state(chat, 'done')).results[1].part, undefined);

  // allowed to go on with a partial pass is not allowed to go on with none
  s.seen.length = 0;
  chat = await begin(s, cwd, [steps[0], gate('partial'), steps[2]]);
  await s.state(chat, 'pause');
  writeFileSync(join(cwd, 'x.txt'), 'bạn sửa');
  await s.act(chat, 'go');
  await s.state(chat, 'stale');
  assert.deepEqual(s.seen, ['1']);
  await s.act(chat, 'accept');
  await s.state(chat, 'pause');
  await s.act(chat, 'go');
  f = await s.state(chat, 'done');
  assert.deepEqual([f.results[1].part, f.results[1].by], ['stale', 'you']);

  // closed while it waited to start: it was never begun, so the check is looked at then too
  s.seen.length = 0;
  chat = await begin(s, cwd, steps);
  await s.state(chat, 'pause');
  const file = chatPaths(cfg, chat.id).flow;
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), state: 'running', why: undefined }));
  s.recoverFlows();
  await s.state(chat, 'closed');
  writeFileSync(join(cwd, '.env.local'), 'A=3');
  await s.act(chat, 'go');
  await s.state(chat, 'stale');
  assert.deepEqual(s.seen, ['1']);
});

test('B02-02: the states: what each result means for the step, and which check a step rests on', () => {
  const w = (accept, ...rest) => beginRun({ name: 'W', steps: [step('A', 'edits'), gate(accept), ...rest] });
  const at = (r) => ({ ...r, at: 1 });
  const part = { state: 'partial', why: 'skipped' };
  assert.deepEqual([checkOutcome(at(w('full', step('C', 'plan'))), part), checkOutcome(at(w('partial')), part), checkOutcome(at(w(null, step('C', 'full'))), part), checkOutcome(at(w(null, step('C', 'plan'))), part), checkOutcome(at(w('partial')), { state: 'unverified', why: 'timeout' }), checkOutcome(at(w('full')), { state: 'passed' })],
    ['partial', 'ok', 'policy', 'ok', 'check', 'ok']);
  assert.equal(checkOutcome(at(w('đủ cả', step('C', 'plan'))), part), 'partial', 'nonsense in the file is no permission');
  assert.throws(() => normalizeWorkflow({ name: 'W', steps: [{ kind: 'check', accept: 'tất cả' }] }), /Bước 1: chọn kết quả/);

  let r = w('full', step('C', 'plan'), step('D', 'edits'), step('E', 'edits'));
  r = stepOver(stepOver(r, 'ok'), 'ok', '', 1, { cp: 'cp1' });
  assert.equal(restsOn(r), null, 'a step that only reads rests on nothing');
  r = stepOver(r, 'ok');
  assert.equal(restsOn(r), 1);
  assert.equal(restsOn({ ...r, begun: true }), null, 'its own changes are no reason to go back');
  assert.equal(restsOn(stepOver({ ...r, begun: true }, 'ok')), null, 'a step that changed something came between');
  const back = backToCheck(r, 1);
  assert.deepEqual([back.at, back.why, back.results.length], [1, 'stale', 1]);
  assert.deepEqual([goOn(back).held, goOn(back).at], [undefined, 1]);
  const on = letThrough(back, 5);
  assert.deepEqual([on.at, on.results[1], restsOn({ ...on, at: 3 })], [2, { state: 'ok', at: 5, cp: 'cp1', part: 'stale', by: 'you' }, null]);
  assert.throws(() => letThrough(stepOver(w('full'), 'failed')), /không chờ bạn/);
});

/* ---------------- B02-03: two copies, one file ---------------- */

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });
const LINES = `${Array.from({ length: 20 }, (_, i) => `dòng ${i + 1}`).join('\n')}\n`;
function repo() {
  const dir = folder();
  git(dir, 'init', '-q');
  for (const f of ['a.txt', 'b.txt', 'crlf.txt']) writeFileSync(join(dir, f), f === 'crlf.txt' ? LINES.replaceAll('\n', '\r\n') : LINES);
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
const clear = async () => { for (const c of listCopies(cfg)) { keepWorktree(c.path); await deleteCopy(cfg, c.name); } };

/** Two tasks in copies of their own; each works with commands, which tell of no file. The first is in the project before the second ends. */
async function team(dir, first, second, between = () => {}) {
  const chat = createChat(cfg, { cwd: dir });
  chat.team = { enabled: true, isolate: true, parallel: 2, maxTasks: 4, reviewRounds: 0 };
  const warns = []; let ready = 0; let review = '';
  const plan = { summary: 's', tasks: [1, 2].map((n) => ({ id: `t${n}`, title: `T${n}`, role: 'coder', detail: `làm ${n}`, files: [`chỗ-${n}.txt`], after: [] })) };
  let inside;
  const landed = new Promise((ok) => { inside = ok; });
  const result = await runTeam(cfg, chat, 'Yêu cầu', { ui: { warn: (x) => warns.push(x), event: (e) => { if (e.phase === 'task' && e.id === 't1' && e.status === 'done') inside(); } }, runTurn: async (o) => {
    if (o.prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: `\`\`\`json\n${JSON.stringify(plan)}\n\`\`\`` };
    if (o.prompt.includes('agent REVIEW')) { review = o.prompt; return { ok: true, vendorSessionId: 'r', text: '```json\n{"ok":true,"summary":"Ổn"}\n```' }; }
    const id = /TASK CỦA BẠN: (t\d)/.exec(o.prompt)[1];
    ready += 1; while (ready < 2) await tick(5); // both copies are made from the same project
    o.onEvent({ type: 'tool', id: `${id}-c`, name: 'Bash', detail: 'node make.mjs' });
    if (id === 't2') { await landed; await between(); second(o.cwd); } else first(o.cwd);
    o.onEvent({ type: 'tool-end', id: `${id}-c`, status: 'ok' });
    return { ok: true, vendorSessionId: `s-${id}`, text: `xong ${id}` };
  } });
  return { warns, review, result, said: readChatTranscript(cfg, chat.id).at(-1)?.text ?? '' };
}

test('B02-03: two copies make the same file with a command: the first stays, the second is kept whole, seen and brought back byte for byte', async () => {
  const dir = repo();
  const mine = Buffer.concat([Buffer.from('của t2\r\nkhông xuống dòng cuối\n'), Buffer.from(Array.from({ length: 700 }, (_, i) => (i * 11) % 256))]);
  const r = await team(dir, (cwd) => writeFileSync(join(cwd, 'mới.txt'), 'của t1\n'), (cwd) => { writeFileSync(join(cwd, 'mới.txt'), mine); writeFileSync(join(cwd, 'chữ.txt'), 'một\r\nhai'); });
  assert.equal(readFileSync(join(dir, 'mới.txt'), 'utf8'), 'của t1\n', 'nothing was written over');
  assert.equal(existsSync(join(dir, 'chữ.txt')), false, 'nor half of the second put in');
  assert.equal(r.result.ok, false);
  const [c] = listCopies(cfg);
  assert.deepEqual([c.why, c.clash, c.patch], ['conflict', ['mới.txt (t1)'], true]);
  assert.match(r.warns.join('\n'), /t2: thay đổi không gộp được vào dự án \(dự án đã có thay đổi khác ở mới\.txt \(t1\)\)/);
  assert.match(r.said, /không gộp được: dự án đã có thay đổi khác ở mới\.txt \(t1\)/);
  assert.match((await copyDiff(cfg, c.name)).text, /\+hai/);
  assert.deepEqual(Object.fromEntries((await restorePlan(cfg, c.name)).files.map((f) => [f.path, f.state])), { 'mới.txt': 'clash', 'chữ.txt': 'fits' });

  renameSync(join(dir, 'mới.txt'), join(dir, 'của-t1.txt')); // you make room for it
  await restoreCopy(cfg, c.name, { files: 2 });
  assert.deepEqual([readFileSync(join(dir, 'mới.txt')), readFileSync(join(dir, 'chữ.txt'), 'utf8')], [mine, 'một\r\nhai']);
  assert.equal(readFileSync(join(dir, 'của-t1.txt'), 'utf8'), 'của t1\n');
  await clear();
});

test('B02-03: renamed, deleted and changed by commands: what does not fit never goes in, and the file is named', async () => {
  const edit = (from, to) => (cwd) => writeFileSync(join(cwd, 'a.txt'), LINES.replace(from, to));
  const cases = [
    ['renamed away, changed', (cwd) => renameSync(join(cwd, 'a.txt'), join(cwd, 'c.txt')), edit('dòng 5\n', 'sửa\n'), ['a.txt (t1)'], (dir) => !existsSync(join(dir, 'a.txt')) && readFileSync(join(dir, 'c.txt'), 'utf8') === LINES],
    ['changed, renamed away', edit('dòng 5\n', 'sửa\n'), (cwd) => renameSync(join(cwd, 'a.txt'), join(cwd, 'c.txt')), ['a.txt (t1)'], (dir) => /sửa/.test(readFileSync(join(dir, 'a.txt'), 'utf8')) && !existsSync(join(dir, 'c.txt'))],
    ['changed, deleted', edit('dòng 5\n', 'sửa\n'), (cwd) => rmSync(join(cwd, 'a.txt')), ['a.txt (t1)'], (dir) => /sửa/.test(readFileSync(join(dir, 'a.txt'), 'utf8'))],
    ['renamed to one name', (cwd) => renameSync(join(cwd, 'a.txt'), join(cwd, 'c.txt')), (cwd) => renameSync(join(cwd, 'b.txt'), join(cwd, 'c.txt')), ['c.txt (t1)'], (dir) => existsSync(join(dir, 'b.txt')) && !existsSync(join(dir, 'a.txt'))],
  ];
  for (const [name, first, second, clash, kept] of cases) {
    const dir = repo();
    const r = await team(dir, first, second);
    assert.ok(kept(dir), name);
    assert.deepEqual(listCopies(cfg).map((c) => [c.why, c.clash]), [['conflict', clash]], name);
    assert.equal(r.result.ok, false, name);
    await clear();
  }
});

test('B02-03: what you or a command changed in the project meanwhile is told, also when both fit together', async () => {
  const dir = repo();
  const r = await team(dir, () => {}, (cwd) => { for (const f of ['a.txt', 'crlf.txt']) writeFileSync(join(cwd, f), readFileSync(join(cwd, f), 'utf8').replace(/dòng 20\r?\n$/, 'cuối của t2\n')); },
    () => writeFileSync(join(dir, 'a.txt'), LINES.replace('dòng 1\n', 'đầu của bạn\n')));
  const text = readFileSync(join(dir, 'a.txt'), 'utf8');
  assert.ok(text.startsWith('đầu của bạn\n') && text.endsWith('cuối của t2\n'), 'both are there');
  assert.deepEqual(r.warns.filter((w) => /đã đổi trong dự án/.test(w)), ['t2: a.txt đã đổi trong dự án khi task đang chạy. Đã gộp cả hai thay đổi. Hãy xem lại.'], 'and only the file that was changed on both sides');
  assert.equal(listCopies(cfg).length, 0);

  // the settings of a repository about line ends do not make every file look changed
  git(dir, 'config', 'core.autocrlf', 'true');
  writeFileSync(join(dir, '.gitattributes'), '* text=auto\n');
  const wt = await createWorktree(cfg, dir, 't9');
  for (const f of ['b.txt', 'crlf.txt']) writeFileSync(join(wt.path, f), readFileSync(join(wt.path, f), 'utf8').replace('dòng 3', 'ba'));
  const got = await applyWorktree(dir, wt.path, wt.base);
  assert.deepEqual([got.applied, got.files.sort(), got.met], [true, ['b.txt', 'crlf.txt'], []], got.error);
  await removeWorktree(dir, wt.path);
});
