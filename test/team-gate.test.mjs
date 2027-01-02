/* What a team made together is checked by ACVX, can wait in a copy for your word, and a run that was cut off goes on without doing anything twice. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { deleteChat, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { listCopies, restoreCopy, restorePlan } from '../src/team-copies.mjs';
import { followTeam, readRun, runsDir, tasksOf, tidyRuns } from '../src/team-run.mjs';
import { gated, normalizeTeam, runTeam } from '../src/team.mjs';
import { copiesDir } from '../src/worktree.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' }).toString();
/** A project whose check passes while every *.txt says "good"; it says how many tests ran. */
function project({ check = true, repo = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(dir, 'check.mjs'), "import { readdirSync, readFileSync } from 'node:fs';\nconst f = readdirSync('.').filter((x) => x.endsWith('.txt'));\nconst bad = f.filter((x) => !/good/.test(readFileSync(x, 'utf8')));\nconsole.log(`# tests ${f.length}\\n# pass ${f.length - bad.length}\\n# fail ${bad.length}\\n# skipped 0`);\nif (bad.length) { console.log('BROKEN ' + bad.join()); process.exit(1); }\n");
  writeFileSync(join(dir, 'base.txt'), 'good\n');
  if (repo) { git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'x'); }
  if (check) setProjectCheck(cfg, dir, { command: 'node check.mjs' });
  return dir;
}
const json = (x) => '```json\n' + JSON.stringify(x) + '\n```';
const PLAN = { summary: 'hai phần', tasks: [{ id: 't1', title: 'Một', role: 'coder', detail: 'làm một', files: ['one.txt'] }, { id: 't2', title: 'Hai', role: 'coder', detail: 'làm hai', files: ['two.txt'], after: ['t1'] }] };
/** Agents that write files: `work(id, cwd, prompt)`; `review(n)` says what the nth review says. */
function agents({ work, review = () => ({ ok: true, summary: 'ổn', fixes: [] }), plan = PLAN }) {
  const log = [];
  let reviews = 0;
  const runTurn = async ({ prompt, cwd }) => {
    const done = (text) => ({ ok: true, vendorSessionId: `s${log.length}`, text });
    if (prompt.includes('agent LẬP KẾ HOẠCH')) { log.push({ what: 'plan', cwd }); return done(json(plan)); }
    if (prompt.includes('agent REVIEW')) { log.push({ what: 'review', cwd, prompt }); return done(json(review(reviews += 1))); }
    const id = /(?:TASK CỦA BẠN: |yêu cầu sửa task )(\w+)/.exec(prompt)[1];
    log.push({ what: id, cwd, prompt });
    return (await work(id, cwd, prompt)) ?? done(`xong ${id}`);
  };
  return { log, runTurn, tasks: () => log.filter((x) => /^t\d/.test(x.what)).map((x) => x.what) };
}
const write = (id, cwd, text = 'good\n') => { writeFileSync(join(cwd, `${{ t1: 'one', t2: 'two' }[id]}.txt`), text); };
const chatOf = (cwd, team) => { const chat = createChat(cfg, { cwd }); chat.team = normalizeTeam({ enabled: true, ...team }, cfg); return chat; };
async function go(chat, a, more = {}) {
  const events = []; const warns = [];
  const r = await runTeam(cfg, chat, 'Làm hai tệp', { runTurn: a.runTurn, ui: { event: (e) => events.push(e), warn: (w) => warns.push(w) }, ...more });
  return { r, events, warns, gates: events.filter((e) => e.phase === 'gate' && e.status === 'done').map((e) => e.state) };
}

test('check: the review says it passes and the project’s check does not: it goes back, and only the check lets it pass', async () => {
  const dir = project();
  const a = agents({ work: (id, cwd, prompt) => write(id, cwd, id === 't2' && !prompt.includes('yêu cầu sửa') ? 'bad\n' : 'good\n') });
  const { r, gates } = await go(chatOf(dir, { gate: 'check', reviewRounds: 1 }), a);
  assert.deepEqual(gates, ['failed', 'passed']);
  assert.deepEqual(a.tasks(), ['t1', 't2', 't2']);
  assert.match(a.log.findLast((x) => x.what === 't2').prompt, /BROKEN two\.txt/, 'what it printed is given to who has to fix it');
  assert.match(a.log.find((x) => x.what === 'review').prompt, /THẤT BẠI/);
  assert.equal(r.ok, true); assert.equal(r.gate.state, 'passed'); assert.equal(r.gate.counts.passed, 3);
});

test('check: it still fails after the last round: failed, whatever the review says', async () => {
  const dir = project();
  const a = agents({ work: (id, cwd) => write(id, cwd, 'bad\n') });
  const chat = chatOf(dir, { gate: 'check', reviewRounds: 1 });
  const { r, gates } = await go(chat, a);
  assert.deepEqual(gates, ['failed', 'failed']);
  assert.equal(r.outcome, 'failed'); assert.equal(r.ok, false);
  assert.match(readChatTranscript(cfg, chat.id).at(-1).text, /Cổng tích hợp:.*THẤT BẠI/);
  assert.equal(readRun(cfg, chat.id).outcome, 'failed');
});

test('check: no command, one that runs no test, one that changes files: never a pass', async () => {
  const none = await go(chatOf(project({ check: false }), { gate: 'check' }), agents({ work: (id, cwd) => write(id, cwd) }));
  assert.equal(none.r.outcome, 'unverified'); assert.ok(none.warns.some((w) => w.includes('chưa có lệnh kiểm tra')));
  const dir = project(); setProjectCheck(cfg, dir, { command: 'node -e "require(\'fs\').appendFileSync(\'base.txt\', \'x\')"' });
  const moved = await go(chatOf(dir, { gate: 'check' }), agents({ work: (id, cwd) => write(id, cwd) }));
  assert.equal(moved.r.gate.why, 'changed'); assert.equal(moved.r.outcome, 'unverified');
  for (const [state, want] of [['failed', 'failed'], ['unverified', 'unverified'], ['partial', 'passed'], ['passed', 'passed']]) { assert.equal(gated('passed', { state }), want); assert.equal(gated('failed', { state }), 'failed'); }
  assert.equal(gated('unverified', { state: 'passed' }), 'unverified', 'a check is not a review');
});

test('off, as it was: no check is run, and nothing is held', async () => {
  const dir = project();
  const { r, gates } = await go(chatOf(dir, {}), agents({ work: (id, cwd) => write(id, cwd, 'bad\n') }));
  assert.deepEqual(gates, []); assert.equal(r.ok, true); assert.equal(r.gate, undefined); assert.ok(existsSync(join(dir, 'one.txt')));
});

for (const isolate of [false, true]) {
  test(`hold${isolate ? ', each task in a copy of its own' : ''}: the project does not change until you say so, then it gets all of it`, async () => {
    const dir = project();
    writeFileSync(join(dir, 'mine.txt'), 'good, not committed\n');
    const before = readdirSync(dir).sort();
    const a = agents({ work: (id, cwd) => { assert.notEqual(cwd, dir); if (id === 't2') assert.ok(existsSync(join(cwd, 'one.txt')), 'it has what the task before it made'); assert.ok(existsSync(join(cwd, 'mine.txt'))); write(id, cwd); } });
    const chat = chatOf(dir, { gate: 'hold', isolate });
    const { r, gates } = await go(chat, a);
    assert.deepEqual(gates, ['passed']); assert.equal(r.outcome, 'passed');
    assert.deepEqual(readdirSync(dir).sort(), before);
    assert.deepEqual(r.hold.files.sort(), ['one.txt', 'two.txt']);
    const copy = listCopies(cfg).find((c) => c.name === r.hold.name);
    assert.equal(copy.why, 'approve'); assert.equal(copy.busy, false); assert.equal(copy.outcome, 'passed'); assert.equal(copy.gate.state, 'passed'); assert.equal(copy.project.toLowerCase(), dir.toLowerCase());
    const plan = await restorePlan(cfg, r.hold.name);
    assert.deepEqual(plan.moved, [], 'nothing of the project changed since'); assert.equal(plan.approve, true);
    await restoreCopy(cfg, r.hold.name, { files: 2 });
    assert.equal(readFileSync(join(dir, 'two.txt'), 'utf8'), 'good\n');
    assert.equal(git(dir, 'log', '--oneline').trim().split('\n').length, 1, 'nothing is committed');
  });
}

test('hold: the project changed meanwhile: told; in the same place: nothing at all goes in, unless you take the rest', async () => {
  const dir = project();
  const { r } = await go(chatOf(dir, { gate: 'hold' }), agents({ work: (id, cwd) => { write(id, cwd); if (id === 't1') writeFileSync(join(cwd, 'base.txt'), 'good from the team\n'); } }));
  writeFileSync(join(dir, 'other.txt'), 'yours\n');
  assert.deepEqual((await restorePlan(cfg, r.hold.name)).moved, ['other.txt']);
  writeFileSync(join(dir, 'base.txt'), 'yours\n');
  const plan = await restorePlan(cfg, r.hold.name);
  assert.deepEqual(plan.files.filter((f) => f.state === 'clash').map((f) => f.path), ['base.txt']);
  await assert.rejects(restoreCopy(cfg, r.hold.name, { files: 2 }), (e) => e.status === 409 && /base\.txt/.test(e.message));
  assert.ok(!existsSync(join(dir, 'one.txt'))); assert.equal(readFileSync(join(dir, 'base.txt'), 'utf8'), 'yours\n');
  await restoreCopy(cfg, r.hold.name, { files: 2, part: true });
  assert.ok(existsSync(join(dir, 'one.txt'))); assert.equal(readFileSync(join(dir, 'base.txt'), 'utf8'), 'yours\n');
});

test('hold: where no copy can be made no agent is called; nothing changed: no copy is left; files outside Git the check reads are there', async () => {
  const plain = project({ repo: false });
  const a = agents({ work: (id, cwd) => write(id, cwd) });
  const { r } = await go(chatOf(plain, { gate: 'hold' }), a);
  assert.equal(r.ok, false); assert.equal(r.error.kind, 'gate'); assert.deepEqual(a.log, []);
  const auto = agents({ work: (id, cwd) => write(id, cwd) });
  const second = await go(chatOf(plain, { gate: 'hold' }), auto, { auto: true });
  assert.equal(second.r.error.kind, 'gate'); assert.deepEqual(auto.log, []); assert.ok(!existsSync(join(plain, 'one.txt')), 'never straight into the project instead');
  const dir = project(); writeFileSync(join(dir, '.gitignore'), '.env.local\n'); writeFileSync(join(dir, '.env.local'), 'KEY=1\n');
  setProjectCheck(cfg, dir, { command: 'node check.mjs', inputs: ['.env.local'] });
  let seen = false;
  const idle = await go(chatOf(dir, { gate: 'hold' }), agents({ work: (_, cwd) => { seen = existsSync(join(cwd, '.env.local')); } }));
  assert.ok(seen); assert.deepEqual(idle.r.hold, { name: null, files: [] });
  assert.ok(!listCopies(cfg).some((c) => c.project?.toLowerCase() === dir.toLowerCase()));
});

test('hold, and the chat lets the planner decide: small work goes through the copy too', async () => {
  const dir = project();
  const a = agents({ plan: { simple: true, summary: 'nhỏ', tasks: [PLAN.tasks[0]] }, work: (id, cwd) => write(id, cwd) });
  const { r } = await go(chatOf(dir, { gate: 'hold' }), a, { auto: true });
  assert.ok(!r.simple); assert.deepEqual(r.hold.files, ['one.txt']); assert.ok(!existsSync(join(dir, 'one.txt')));
});

test('a task whose dependency failed never runs', async () => {
  const dir = project();
  const a = agents({ work: (id, cwd) => { if (id === 't1') return { ok: false, text: '', error: { kind: 'error', message: 'hỏng' } }; write(id, cwd); }, review: () => ({ ok: false, summary: 'thiếu', fixes: [] }) });
  const chat = chatOf(dir, { gate: 'check', reviewRounds: 0 });
  const { r } = await go(chat, a);
  assert.deepEqual(a.tasks(), ['t1']); assert.equal(r.outcome, 'failed');
  assert.deepEqual(tasksOf(readRun(cfg, chat.id)).map((t) => [t.id, t.state, t.waits]), [['t1', 'failed', undefined], ['t2', 'blocked', ['t1']]]);
});

for (const gate of ['off', 'hold']) {
  test(`cut off in the second task (${gate}): what was done is not done again, and nobody plans anew`, async () => {
    const dir = project();
    const chat = chatOf(dir, { gate });
    const stop = new AbortController();
    const first = agents({ work: (id, cwd) => { write(id, cwd, id === 't2' ? 'half\n' : 'good\n'); if (id === 't2') { stop.abort(); return { ok: false, text: '', error: { kind: 'aborted', message: 'x' } }; } } });
    const cut = await go(chat, first, { signal: stop.signal, asked: 'yêu cầu' });
    assert.equal(cut.r.aborted, true);
    const run = readRun(cfg, chat.id);
    assert.deepEqual(tasksOf(run).map((t) => t.state), ['done', 'uncertain']); assert.equal(run.over, undefined);
    const second = agents({ work: (id, cwd) => { if (gate === 'hold') assert.equal(readFileSync(join(cwd, 'two.txt'), 'utf8'), 'half\n', 'the same copy'); write(id, cwd); } });
    const { r, events } = await go(chat, second, { asked: 'yêu cầu', again: true });
    assert.deepEqual(second.log.map((x) => x.what), ['t2', 'review']);
    assert.match(second.log[0].prompt, /bị ngắt giữa chừng/); assert.match(second.log[0].prompt, /xong t1/, 'it has what the task before it said');
    assert.equal(r.outcome, 'passed'); assert.ok(events.some((e) => e.kept && e.id === 't1'));
    assert.equal(existsSync(join(dir, 'one.txt')), gate === 'off');
    if (gate === 'hold') { assert.deepEqual(r.hold.files.sort(), ['one.txt', 'two.txt']); assert.equal(listCopies(cfg).filter((c) => c.project?.toLowerCase() === dir.toLowerCase()).length, 1); }
  });
}

for (const gone of [false, true]) {
  test(`hold, cut off with every task done${gone ? ', and the copy is gone: all of it again' : ': the check and the review look at the copy, not at the project'}`, async () => {
    const dir = project(); const chat = chatOf(dir, { gate: 'hold', reviewRounds: 0 });
    const stop = new AbortController();
    const first = agents({ work: (id, cwd) => write(id, cwd, 'bad\n') });
    const runTurn = first.runTurn;
    first.runTurn = (o) => { if (o.prompt.includes('agent REVIEW')) { stop.abort(); return { ok: false, text: '', error: { kind: 'aborted', message: 'x' } }; } return runTurn(o); };
    await go(chat, first, { signal: stop.signal, asked: 'A' });
    const run = readRun(cfg, chat.id);
    assert.deepEqual(tasksOf(run).map((t) => t.state), ['done', 'done']); assert.equal(run.over, undefined);
    if (gone) rmSync(run.hold.path, { recursive: true, force: true });
    const second = agents({ work: (id, cwd) => write(id, cwd) });
    const { r } = await go(chat, second, { asked: 'A', again: true });
    assert.deepEqual(second.tasks(), gone ? ['t1', 't2'] : []);
    assert.equal(r.gate.state, gone ? 'passed' : 'failed', 'the check saw what the team made');
    assert.deepEqual(r.hold.files.sort(), ['one.txt', 'two.txt']); assert.notEqual(second.log.at(-1).cwd, dir);
    assert.ok(!existsSync(join(dir, 'one.txt')));
  });
}

test('an account gives out in a step nobody knows the end of: going on keeps what is done, and does only that one', async () => {
  const dir = project(); const chat = chatOf(dir, { gate: 'check', reviewRounds: 0 });
  const a = agents({ work: (id, cwd) => { if (id === 't2') return { ok: false, text: 'nửa chừng', error: { kind: 'unconfirmed', message: 'x' } }; write(id, cwd); }, review: () => ({ ok: false, summary: '', fixes: [] }) });
  await go(chat, a, { asked: 'A' });
  assert.equal(loadChat(cfg, chat.id).interrupted.ask, 'team');
  assert.deepEqual(tasksOf(readRun(cfg, chat.id)).map((t) => t.state), ['done', 'uncertain']);
  const b = agents({ work: (id, cwd) => write(id, cwd) });
  const { r } = await go(chat, b, { asked: 'A', again: true });
  assert.deepEqual(b.log.map((x) => x.what), ['t2', 'review']); assert.match(b.log[0].prompt, /bị ngắt giữa chừng/); assert.equal(r.outcome, 'passed');
});

test('what you change in the chat while a team works is kept', async () => {
  const dir = project(); const chat = chatOf(dir, {}); saveChat(cfg, chat);
  await go(chat, agents({ work: (id, cwd) => { write(id, cwd); if (id === 't1') { const c = loadChat(cfg, chat.id); c.title = 'Tên của tôi'; c.overrides.permission = 'plan'; c.keep = { text: 'không sửa a', at: 1 }; saveChat(cfg, c); } } }));
  const c = loadChat(cfg, chat.id);
  assert.equal(c.title, 'Tên của tôi'); assert.equal(c.overrides.permission, 'plan'); assert.equal(c.keep.text, 'không sửa a');
});

test('another request, another folder, an old or finished run, a damaged record: planned anew, and nothing is lost', async () => {
  const dir = project(); const chat = chatOf(dir, { gate: 'hold' });
  const stop = new AbortController();
  await go(chat, agents({ work: (id, cwd) => { write(id, cwd); stop.abort(); return { ok: false, text: '', error: { kind: 'aborted', message: 'x' } }; } }), { signal: stop.signal, asked: 'A' });
  const kept = listCopies(cfg).find((c) => c.project?.toLowerCase() === dir.toLowerCase());
  const at = (more) => followTeam(cfg, { ...chat, ...more.chat }, { asked: 'A', again: true, ...more.opts }).before;
  assert.ok(at({})); assert.equal(at({ opts: { asked: 'B' } }), null); assert.equal(at({ opts: { again: false } }), null);
  assert.equal(at({ chat: { cwd: tmpdir() } }), null); assert.equal(at({ opts: { now: () => Date.now() + 8 * 86_400_000 } }), null);
  const b = agents({ work: (id, cwd) => write(id, cwd) });
  await go(chat, b, { asked: 'B' });
  assert.deepEqual(b.log.map((x) => x.what), ['plan', 't1', 't2', 'review']);
  assert.ok(existsSync(join(copiesDir(cfg), kept.name, 'one.txt')), 'the copy of the one that was given up stays for you');
  assert.equal(at({ opts: { asked: 'B' } }), null, 'it is over');
  writeFileSync(join(runsDir(cfg), `${chat.id}.json`), '\0\0'); assert.equal(readRun(cfg, chat.id), null);
  const c = agents({ work: (id, cwd) => write(id, cwd) });
  assert.equal((await go(chat, c, { asked: 'B', again: true })).r.outcome, 'passed');
  tidyRuns(cfg, { has: (id) => id !== chat.id }); assert.equal(readRun(cfg, chat.id), null);
});

test('the record cannot be written: said once, the run goes on, and no old record is left to go by', async () => {
  const dir = project(); const chat = chatOf(dir, {});
  rmSync(runsDir(cfg), { recursive: true, force: true }); writeFileSync(runsDir(cfg), 'a file in its place');
  try {
    const { r, warns } = await go(chat, agents({ work: (id, cwd) => write(id, cwd) }));
    assert.equal(r.outcome, 'passed'); assert.equal(warns.filter((w) => w.includes('tiến độ của nhóm')).length, 1);
  } finally { rmSync(runsDir(cfg), { force: true }); }
});

test('hold: a change of yours in a folder named like one of dependencies is told when it is the project’s own', async () => {
  const dir = project(); mkdirSync(join(dir, 'packages', 'a'), { recursive: true }); writeFileSync(join(dir, 'packages', 'a', 'x.js'), '1\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'y');
  const { r } = await go(chatOf(dir, { gate: 'hold' }), agents({ work: (id, cwd) => write(id, cwd) }));
  writeFileSync(join(dir, 'packages', 'a', 'x.js'), '2\n'); writeFileSync(join(dir, 'packages', 'a', 'new.js'), '2\n');
  mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'node_modules', 'y.js'), '1\n');
  assert.deepEqual((await restorePlan(cfg, r.hold.name)).moved.sort(), ['packages/a/new.js', 'packages/a/x.js']);
});

test('cut off while the plan was still being written (stream): what was done stays, and who plans anew is told of it', async () => {
  const dir = project(); const chat = chatOf(dir, { gate: 'hold', stream: true, reviewRounds: 0 });
  const stop = new AbortController();
  const a = agents({ work: (id, cwd) => write(id, cwd) }); const plain = a.runTurn;
  a.runTurn = async (o) => {
    if (!o.prompt.includes('agent LẬP KẾ HOẠCH')) return plain(o);
    o.onEvent({ type: 'text', text: `@@task ${JSON.stringify(PLAN.tasks[0])}\n` });
    for (let i = 0; readRun(cfg, chat.id)?.tasks.t1?.state !== 'done'; i += 1) { assert.ok(i < 400, 'the early task never ended'); await new Promise((ok) => { setTimeout(ok, 25); }); }
    stop.abort(); return { ok: false, text: '', error: { kind: 'aborted', message: 'x' } };
  };
  await go(chat, a, { signal: stop.signal, asked: 'A' });
  assert.equal(readRun(cfg, chat.id).planned, false);
  const b = agents({ plan: { summary: 'phần còn lại', tasks: [{ ...PLAN.tasks[1], after: [] }] }, work: (id, cwd) => { assert.ok(existsSync(join(cwd, 'one.txt')), 'the same copy'); write(id, cwd); } });
  let told = ''; const inner = b.runTurn; b.runTurn = (o) => { if (o.prompt.includes('agent LẬP KẾ HOẠCH')) told = o.prompt; return inner(o); };
  const { r } = await go(chat, b, { asked: 'A', again: true });
  assert.match(told, /Đã xong, đừng giao lại:\n- Một \(one\.txt\)/); assert.deepEqual(b.tasks(), ['t2']);
  assert.deepEqual(r.hold.files.sort(), ['one.txt', 'two.txt']);
  deleteChat(cfg, chat.id); assert.equal(readRun(cfg, chat.id), null, 'a deleted chat leaves nothing of its team');
});
