/* How a team run is judged, when a lesson is muted, and what a team may spend. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { loadState, saveState } from '../src/config.mjs';
import { budgetNote, teamBudget, usedNow } from '../src/team-budget.mjs';
import { checkKind, checkWatcher, judge } from '../src/team-evidence.mjs';
import { experienceFile, lessonStats, recordExperience, recordOutcome, recordUndone, setExperienceMuted, experienceKey, listExperiences } from '../src/team-experience.mjs';
import { readJson } from '../src/fsx.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const LESSON = { edits: [{ change: 'Thêm test tái hiện', observed: 'Test hồi quy xanh sau khi sửa', verdict: 'helped' }], lesson: { cue: 'sửa lỗi API', lesson: 'Viết test tái hiện trước', evidence: 'dòng 1 cho thấy khác biệt', confidence: 'high' } };
const outcomes = (cwd) => readJson(experienceFile(cfg, cwd)).outcomes;

/* ---------------- lessons: like with like ---------------- */

/** The same numbers every time. */
function random(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

/** Runs where the lesson is shown mostly for hard tasks. Returns the lesson's verdicts along the way. */
function simulate(seed, { hard, easy }, runs = 80) {
  const rnd = random(seed);
  const list = [];
  let worse = false; let wouldHave = false;
  for (let i = 0; i < runs; i++) {
    const isHard = rnd() < 0.5;
    const used = rnd() < (isHard ? 0.8 : 0.15);
    const [without, withIt] = isHard ? hard : easy;
    list.push({ kinds: [isHard ? 'backend' : 'docs'], providers: ['claude'], applied: used ? ['x'] : [], firstPass: rnd() < (used ? withIt : without), fixRounds: 0 });
    worse ||= lessonStats(list, 'x').verdict === 'suspected_worse';
    // the rule before: everything in one heap
    const all = list.filter((o) => o.applied.length); const none = list.filter((o) => !o.applied.length);
    const rate = (l) => l.filter((o) => o.firstPass).length / l.length;
    wouldHave ||= all.length >= 3 && none.length >= 3 && rate(all) + 0.25 < rate(none);
  }
  return { worse, wouldHave };
}

test('a good lesson shown for the hard tasks is not suspected; a bad one is', () => {
  const count = (rates) => { const r = Array.from({ length: 200 }, (_, i) => simulate(i + 1, rates)); return { worse: r.filter((x) => x.worse).length, before: r.filter((x) => x.wouldHave).length }; };
  const good = count({ hard: [0.25, 0.45], easy: [0.9, 0.95] });
  const bad = count({ hard: [0.7, 0.15], easy: [0.95, 0.4] });
  assert.ok(good.before > 140, `the old rule muted it in ${good.before} of 200`);
  assert.ok(good.worse <= 6, `muted in ${good.worse} of 200`);
  assert.ok(bad.worse >= 170, `muted in only ${bad.worse} of 200`);
});

test('nothing alike to compare with: "not enough evidence", however bad it looks', () => {
  const o = (applied, kind, provider, firstPass) => ({ applied: applied ? ['x'] : [], kinds: [kind], providers: [provider], firstPass, fixRounds: firstPass ? 0 : 2 });
  const list = [...Array(5).fill(o(true, 'backend', 'codex', false)), ...Array(5).fill(o(false, 'docs', 'codex', true)), ...Array(5).fill(o(false, 'backend', 'claude', true))];
  assert.deepEqual([lessonStats(list, 'x').verdict, lessonStats(list, 'x').compared], ['insufficient', 0]);
  list.push(...Array(2).fill(o(false, 'backend', 'codex', true)));
  assert.equal(lessonStats(list, 'x').verdict, 'insufficient');
  list.push(o(false, 'backend', 'codex', true));
  assert.equal(lessonStats(list, 'x').verdict, 'suspected_worse');
});

test('a lesson that looks worse is reported once, and not muted by itself', () => {
  const cwd = 'D:\\work\\warned';
  const e = recordExperience(cfg, cwd, LESSON);
  for (let i = 0; i < 4; i++) recordOutcome(cfg, cwd, { applied: [], firstPass: true, ok: true });
  const told = Array.from({ length: 6 }, () => recordOutcome(cfg, cwd, { applied: [e.id], firstPass: false, ok: false })).flat();
  assert.deepEqual(told, [e.id]);
  assert.equal(listExperiences(cfg, cwd)[0].muted, undefined);
  setExperienceMuted(cfg, experienceKey(cwd), e.id, true);
  assert.equal(listExperiences(cfg, cwd)[0].muted.reason, 'user', 'you still can');
  assert.equal(recordExperience(cfg, cwd, LESSON, { verified: false }).lesson.confidence, 'low');
});

test('a lesson you turn on again after it was muted stays on', () => {
  const auto = { ...cfg, learning: { ...cfg.learning, autoMute: true } };
  const cwd = 'D:\\work\\kept';
  const e = recordExperience(cfg, cwd, LESSON);
  for (let i = 0; i < 6; i++) recordOutcome(auto, cwd, { applied: i % 2 ? [e.id] : [], firstPass: i % 2 === 0, ok: i % 2 === 0 });
  assert.equal(listExperiences(cfg, cwd)[0].muted, undefined, 'suspected only: the runs were not left to chance');
  let muted = [];
  for (let i = 0; i < 40; i++) muted = recordOutcome(auto, cwd, { applied: i % 2 ? [e.id] : [], trial: { id: e.id, shown: i % 2 === 1 }, firstPass: i % 2 === 0, ok: i % 2 === 0 });
  assert.deepEqual(muted, [e.id]);
  assert.equal(listExperiences(cfg, cwd)[0].muted.reason, 'worse');
  setExperienceMuted(cfg, experienceKey(cwd), e.id, false);
  assert.deepEqual(recordOutcome(auto, cwd, { applied: [e.id], firstPass: false, ok: false }), []);
  assert.equal(listExperiences(cfg, cwd)[0].muted, undefined);
});

/* ---------------- evidence ---------------- */

/** What a test runner that says how it went leaves with the step (tool-events.mjs). */
const SAID = { counts: { passed: 3, failed: 0, skipped: 0 } };

test('only commands whose exit code tells how a check went count as one', () => {
  for (const c of ['npm test', 'cd app && npm test 2>&1', "bash -lc 'npm test'", 'npm run test:unit', 'node --test test/a.mjs', 'CI=1 npx jest a', 'python -m pytest -q', 'cargo test', './gradlew test']) assert.equal(checkKind(c), 'tests', c);
  for (const c of ['npm run build', 'npx tsc --noEmit', 'npm run lint', 'go vet ./...', 'dotnet build']) assert.equal(checkKind(c), 'build', c);
  for (const c of ['npm test | tail -5', 'npm test; echo done', 'npm test || true', 'npm test &', 'npm test & node deploy.js', 'node a.js & npm test', 'cat src/test.js', 'ls test', 'grep -rn "npm test" .', 'git commit -m "npm test"', 'npm install test-lib', '', 'npm test\necho done', 'npm test -- a very long li…', 'cat > x <<EOF\nnpm test\nEOF', 'node -e "x\nnpm test"']) assert.equal(checkKind(c), null, c);
  assert.equal(checkKind('cd app; ls | head\nnpm test'), 'tests', 'the last line gives the exit code');
});

test('the last result counts, the reviewer sees everything together, a dropped version does not', () => {
  let n = 0;
  const w = checkWatcher();
  const run = (lane, cmd, end) => { const id = `s${n += 1}`; w.event(lane, { type: 'tool', id, name: 'Bash', detail: cmd }); w.event(lane, { type: 'tool-end', id, ...end }); };
  assert.deepEqual(w.state(), {});
  run('t1', 'npm test', { status: 'error', exit: 1 });
  run('t1', 'npm test', { status: 'ok', ...SAID });
  run('t2', 'npm test', { status: 'error', exit: 1 });
  run('t1', 'npm run build', { status: 'refused' });
  assert.deepEqual(w.state(), { tests: false });
  run('review', 'npm test', { status: 'ok' });
  assert.deepEqual(w.state(), { tests: true, partial: ['tests'], unread: ['tests'] }, 'it ended well; nothing says that a test ran');
  run('review', 'npm test', { status: 'ok', ...SAID });
  assert.deepEqual(w.state(), { tests: true });
  run('t3A', 'npm run build', { status: 'ok' });
  run('t3B', 'npm run build', { status: 'error' });
  run(null, 'npm run build', { status: 'error' });
  w.move('t3A', 't3'); w.move('t3B', null);
  assert.deepEqual(w.state(), { tests: true, build: true });

  assert.deepEqual(judge({ tests: false }, true), { ok: false, by: 'tests' });
  assert.deepEqual(judge({ tests: true, build: true }, false), { ok: true, by: 'tests' });
  assert.deepEqual(judge({ tests: true, build: false }, true), { ok: false, by: 'build' });
  assert.deepEqual(judge({ build: true }, false), { ok: false, by: 'review' });
  assert.deepEqual(judge({}, true), { ok: true, by: 'review' });
});

/** Runs steps through a watcher: [lane, command, ok | null], [lane, 'edit'], or ['alone' | 'merged', lane]. */
function play(...steps) {
  const w = checkWatcher();
  // a build says no number of tests
  const said = (what, ok) => (ok && /test|jest/.test(what) ? SAID : {});
  steps.forEach(([lane, what, ok], i) => {
    if (lane === 'alone' || lane === 'merged') { w[lane](what); return; }
    w.event(lane, { type: 'tool', id: i, name: what === 'edit' ? 'Edit' : 'Bash', detail: what });
    w.event(lane, { type: 'tool-end', id: i, status: what === 'edit' || ok ? 'ok' : ok === null ? 'unknown' : 'error', ...(ok === false ? { exit: 1 } : said(what, ok)) });
  });
  return w.state();
}

test('no false pass: what a check looked at, and when, decides what it answers for', () => {
  const FAIL = { tests: false };
  assert.deepEqual(play(['t1', 'npm test', false], ['t1', 'node --test test/a.mjs', true]), FAIL, 'a small test does not hide the suite');
  assert.deepEqual(play(['t1', 'npm test', false], ['t1', 'npm test -- a', true]), FAIL);
  assert.deepEqual(play(['t1', 'npm test', false], ['t1', 'npm run test:unit', true]), FAIL);
  assert.deepEqual(play(['t1', 'npm test', false], ['review', 'npx jest a', true]), FAIL, 'nor does the reviewer running one');
  assert.deepEqual(play(['t1', 'npm test', false], ['t1', 'pytest', true]), FAIL, 'other tests');
  assert.deepEqual(play(['t1', 'cd api && npm test', false], ['t1', 'cd web && npm test', true]), FAIL, 'another folder');
  assert.deepEqual(play(['t1', 'npm test', false], ['t1', 'edit'], ['t1', 'npm test', null]), FAIL, 'not known how it went');
  assert.deepEqual(play(['t1', 'npm run build', false], ['review', 'npm run lint', true]), { build: false });
  assert.deepEqual(play(['t1', 'node --test test/a.mjs', false], ['t1', 'npm test', true]), { tests: true }, 'the whole suite answers for a part');
  assert.deepEqual(play(['t1', 'npx jest a', false], ['t1', 'npx jest a', true]), { tests: true, partial: ['tests'] });
  assert.deepEqual(play(['t1', 'npm test', true], ['t1', 'edit']), { stale: ['tests'] });
  assert.deepEqual(play(['t1', 'npm test', true], ['t2', 'edit']), { stale: ['tests'] }, 'the same folder');
  assert.deepEqual(play(['t1', 'npm test', true], ['t1', 'edit'], ['t1', 'npm test', true]), { tests: true });
  assert.deepEqual(play(['t1', 'npm test', null]), {});
  // folders of their own
  assert.deepEqual(play(['alone', 't1'], ['alone', 't2'], ['t1', 'npm test', true], ['t2', 'edit'], ['merged', 't1']), { tests: true });
  assert.deepEqual(play(['alone', 't1'], ['alone', 't2'], ['t1', 'npm test', true], ['merged', 't1'], ['t2', 'npm test', true], ['merged', 't2']), { stale: ['tests'] }, 'never run on both together');
  assert.deepEqual(play(['alone', 't1'], ['t1', 'npm test', false], ['merged', 't1'], ['t2', 'npm test', true]), FAIL);

  assert.deepEqual(judge({ tests: true, partial: ['tests'] }, false), { ok: false, by: 'review' });
  assert.deepEqual(judge({ stale: ['tests'] }, true), { ok: true, by: 'review' });
  assert.deepEqual(judge({ tests: true, build: true, partial: ['build'] }, false), { ok: true, by: 'tests' });
});

/* ---------------- whole runs ---------------- */

const json = (o) => ({ ok: true, vendorSessionId: 's', text: '```json\n' + JSON.stringify(o) + '\n```' });

test('a run whose tests fail is not a pass because the reviewer says so; undoing it counts too', async () => {
  const cwd = 'D:\\work\\evidence';
  const chat = createChat(cfg, { cwd });
  chat.team = normalizeTeam({ enabled: true }, cfg);
  let n = 0;
  const go = (exit) => runTeam(cfg, chat, 'Sửa API', { runTurn: async ({ prompt, onEvent }) => {
    if (prompt.includes('agent LẬP KẾ HOẠCH')) return json({ summary: 's', tasks: [{ id: 't1', title: 'API', role: 'coder', detail: 'x', kind: 'backend' }] });
    if (prompt.includes('agent REVIEW')) return json({ ok: true, summary: 'Ổn' });
    const id = `x${n += 1}`;
    onEvent({ type: 'tool', id, name: 'Bash', detail: 'npm test' });
    onEvent({ type: 'tool-end', id, status: exit ? 'error' : 'ok', ...(exit ? { exit } : SAID) });
    return { ok: true, vendorSessionId: 'w', text: 'xong' };
  } });
  await go(1);
  const [bad] = outcomes(cwd);
  assert.deepEqual([bad.firstPass, bad.by, bad.ok, bad.evidence], [false, 'tests', false, { tests: false, review: true }]);
  assert.equal(bad.providers.length, 1);
  assert.match(readChatTranscript(cfg, chat.id).at(-1).text, /Kiểm tra đã chạy:\*\* test HỎNG/);
  await go(0);
  const good = outcomes(cwd)[1];
  assert.deepEqual([good.firstPass, good.by], [true, 'tests']);

  assert.equal(recordUndone(cfg, cwd, { chat: 'other', until: Date.now() }), false);
  assert.equal(recordUndone(cfg, cwd, { chat: chat.id, after: Date.now() + 5, until: Date.now() + 9 }), false);
  assert.equal(recordUndone(cfg, cwd, { chat: chat.id, until: Date.now() }), true);
  assert.deepEqual([outcomes(cwd)[1].ok, outcomes(cwd)[1].by, outcomes(cwd)[1].evidence.undone], [false, 'undone', true]);
  assert.equal(outcomes(cwd)[0].by, 'tests', 'only the run that was undone');
});

/* ---------------- budget ---------------- */

const quota = (usedPercent, resetsAt = Date.now() + 3_600_000) => ({ windows: [{ name: '5h', usedPercent, resetsAt }] });

test('quota left sets the ceiling, and it is never above the team\'s own settings', () => {
  const team = { parallel: 3, probe: true, maxTasks: 6 };
  const at = (...used) => teamBudget(team, used.map((_, i) => ({ name: `a${i}` })), { profiles: Object.fromEntries(used.map((u, i) => [`a${i}`, u === null ? {} : { quota: quota(u) }])) });
  assert.deepEqual([at(10).parallel, at(10).probe], [3, true]);
  assert.equal(at(null).level, 'room', 'not known: no reason to hold back');
  assert.deepEqual([at(75).parallel, at(75).probe], [2, false]);
  assert.equal(at(75, 20).level, 'room');
  assert.deepEqual([at(90, 88).parallel, at(90, 88).probe], [1, false]);
  assert.equal(teamBudget({ ...team, parallel: 1, probe: false }, [{ name: 'a' }], { profiles: {} }).parallel, 1);
  assert.match(budgetNote(at(90), team), /Quota gần hết: nhóm chạy lần lượt từng task, không thử hai cách làm/);
  assert.equal(budgetNote(at(10), team), '');
  assert.equal(usedNow(quota(99, Date.now() - 1)), null, 'a window that has reset says nothing');
});

test('a planner that asks for more gets no more: tasks, parallel runs and probes stay under the ceiling', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\budget' });
  chat.team = normalizeTeam({ enabled: true, parallel: 4, maxTasks: 4, probe: true }, cfg);
  const run = async () => {
    let active = 0; let most = 0; let workers = 0; let planPrompt = ''; const warns = [];
    await runTeam(cfg, loadChat(cfg, chat.id).team ? loadChat(cfg, chat.id) : chat, 'Làm nhiều việc', { ui: { warn: (w) => warns.push(w) }, runTurn: async ({ prompt }) => {
      if (prompt.includes('agent LẬP KẾ HOẠCH')) { planPrompt = prompt; return json({ summary: 's', parallel: 99, maxTasks: 99, reviewRounds: 99, tasks: Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: `T${i}`, role: 'coder', detail: 'x', probe: true, probeWhy: 'task rủi ro nhất của lượt' })) }); }
      if (prompt.includes('agent REVIEW')) return json({ ok: true, summary: 'Ổn' });
      workers++; active++; most = Math.max(most, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      return { ok: true, vendorSessionId: 'w', text: 'xong' };
    } });
    return { most, workers, planPrompt, warns };
  };
  const free = await run();
  assert.deepEqual([free.most, free.workers], [4, 4]);
  assert.match(free.planPrompt, /"probe":true/);

  const st = loadState();
  for (const name of Object.keys(cfg.profiles)) st.profiles[name] = { ...st.profiles[name], quota: quota(92) };
  saveState(st);
  const tight = await run();
  assert.deepEqual([tight.most, tight.workers], [1, 4]);
  assert.doesNotMatch(tight.planPrompt, /"probe":true/);
  assert.equal(tight.warns.filter((w) => /Quota gần hết/.test(w)).length, 1, 'said once');
});
