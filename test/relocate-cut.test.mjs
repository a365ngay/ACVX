/*
 * A project gets another folder and that is cut off: ACVX is ended, or the disk fills up, at each step. Then it has either
 * not moved at all or it goes on until all of it has; no chat, session, undo store or lesson is lost or ends up with
 * another project, and nobody is told it is done when it is not.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chatPaths, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { changes, folderOf, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { learningRequest, ownMemory, project } from '../src/learning/client.mjs';
import { writeJsonAtomic } from '../src/fsx.mjs';
import { claudeDirName, movesOf, movingNow } from '../src/path-map.mjs';
import { initAcm } from '../src/profiles.mjs';
import { addProject, listProjects, moveProjectPaths, normCwd, projectItems, readMeta, setProjectName } from '../src/projects.mjs';
import { recoverMove, relocateProject } from '../src/relocate.mjs';
import { openHubIndex } from '../src/sessions.mjs';
import { indexAll } from '../src/history/indexer.mjs';
import { inStore } from '../src/store-lock.mjs';
import { importPack } from '../src/take-in.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { listExperiences, moveExperience, recordExperience } from '../src/team-experience.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const WORKER = fileURLToPath(new URL('fixtures/move-worker.mjs', import.meta.url));
const FULL = Number(process.env.ACVX_ROUNDS) >= 100;
const uuid = (n) => `${String(n).padStart(8, '0')}-1111-4222-8333-444444444444`;
const sha = (x) => createHash('sha1').update(x).digest('hex').slice(0, 12);
const then = '2026-12-02T01:00:00.000Z';

function machine() {
  const box = makeSandbox();
  const cfg = initAcm({ log: silent, env: box.env });
  const folder = (...n) => { const d = join(box.root, 'Code', ...n); mkdirSync(d, { recursive: true }); return d; };
  const session = (cwd, n, timestamp = then) => {
    const dir = join(cfg.hub, 'claude', 'projects', claudeDirName(cwd));
    mkdirSync(join(dir, uuid(n)), { recursive: true });
    writeFileSync(join(dir, uuid(n), 'agent.txt'), `phụ của ${n}`);
    writeFileSync(join(dir, `${uuid(n)}.jsonl`), `${JSON.stringify({ type: 'user', cwd, sessionId: uuid(n), timestamp, message: { role: 'user', content: `phiên ${n}` } })}\n`);
  };
  const notes = (cwd, text) => { const dir = join(cfg.hub, 'claude', 'projects', claudeDirName(cwd), 'memory'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'MEMORY.md'), text); };
  const chat = (cwd, id, ...said) => {
    const p = chatPaths(cfg, id);
    mkdirSync(join(cfg.hub, 'chats'), { recursive: true });
    writeFileSync(p.meta, JSON.stringify({ id, title: `Chat ${id}`, cwd, createdAt: then, updatedAt: then, vendors: { claude: { id: uuid(1), synced: 1 } }, overrides: { permission: 'plan', byProvider: {} } }));
    writeFileSync(p.transcript, said.map((text) => `${JSON.stringify({ ts: then, role: 'user', text })}\n`).join(''));
  };
  /** A store as far as a move is concerned: a folder that must keep all it has. */
  const store = (cwd, mark) => { const dir = repoFor(cfg, cwd); mkdirSync(join(dir, 'refs', 'acm'), { recursive: true }); writeFileSync(join(dir, 'HEAD'), mark); writeFileSync(join(dir, 'refs', 'acm', 'latest'), mark); writeFileSync(join(dir, 'acvx-folder'), cwd); };
  const gemini = (cwd, name) => { const dir = join(cfg.hub, 'gemini', 'tmp', name, 'chats'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, '..', '.project_root'), cwd); writeFileSync(join(dir, `session-1.jsonl`), `${JSON.stringify({ sessionId: uuid(70), startTime: then, lastUpdated: then, kind: 'main' })}\n`); };
  return { ...box, cfg, folder, session, notes, chat, store, gemini };
}

/** A project "my app", one beside it whose name looks the same to Claude Code, and, when asked, a new folder that is a project already. */
/** Only makes ready what a test is about: a computer of CI that stands still for 15 s (seen once) is asked again. */
const remember = (cfg, text, scope) => {
  const ask = () => learningRequest(cfg, 'remember', { text, scope });
  return ask().catch((e) => { if (e.message !== 'Learning timeout') throw e; return ask(); });
};
async function computer(count, taken) {
  const box = machine();
  const { cfg, folder, session, notes, chat, store, gemini } = box;
  Object.assign(box, { from: folder('my app'), near: folder('my-app'), to: folder('chỗ mới', 'tên khác') });
  const sub = folder('my app', 'con');
  const ids = Array.from({ length: count }, (_, i) => `aaaa${String(i).padStart(4, '0')}`);
  ids.forEach((id, i) => chat(i % 5 ? box.from : sub, id, `một của ${id}`, 'hai'));
  chat(box.near, 'bbbb0001', 'của dự án bên cạnh');
  session(box.from, 1); session(box.from, 2); session(sub, 3); session(box.near, 4);
  notes(box.from, 'ghi nhớ chung một chỗ');
  store(box.from, 'kho chính'); store(sub, 'kho con'); store(box.near, 'kho bên cạnh');
  gemini(box.from, 'mot'); gemini(box.near, 'hai');
  addProject(cfg, box.from, 'Tên riêng'); addProject(cfg, box.near);
  const lesson = (cwd, text) => recordExperience(cfg, cwd, { lesson: text, triggers: ['giao diện'] }, { chat: ids[0] });
  lesson(box.from, 'Chạy kiểm tra trong thư mục con trước khi sửa'); lesson(box.near, 'Bài học riêng của dự án bên cạnh này');
  await remember(cfg, 'Trả lời ngắn gọn ở dự án này', box.from);
  await remember(cfg, 'Của dự án bên cạnh', box.near);
  if (taken) {
    chat(box.to, 'cccc0001', 'của nơi mới');
    session(box.to, 5); notes(box.to, 'ghi nhớ của nơi mới'); store(box.to, 'kho nơi mới');
    addProject(cfg, box.to, 'Có sẵn');
    lesson(box.to, 'Bài học của nơi mới, phải còn nguyên');
  }
  return box;
}

/** Everything the projects have: { what: content }, without where this fake computer is and when the move was. */
function state(box) {
  const out = {};
  const clean = (text) => [box.root, box.root.toLowerCase(), box.root.replaceAll('\\', '\\\\'), box.root.toLowerCase().replaceAll('\\', '\\\\'), claudeDirName(box.root)].reduce((s, r) => s.replaceAll(r, '<root>'), text)
    .replace(/"at": ?("20\d\d-[\d-]+T[\d:.]+Z"|\d{13})/g, '"at": <at>').replace(/"id": ?"[0-9a-f-]{36}"/g, '"id"');
  const walk = (dir, name) => {
    if (!existsSync(dir)) return;
    if (statSync(dir).isFile()) { const text = clean(readFileSync(dir, 'utf8')); out[name] = text.length > 400 ? sha(text) : text; return; }
    const all = readdirSync(dir).filter((n) => !n.endsWith('.bak'));
    if (!all.length) out[name] = 'empty';
    for (const n of all.sort()) walk(join(dir, n), `${name}/${clean(n)}`);
  };
  const { hub } = box.cfg;
  for (const d of ['chats', 'projects.json', 'gemini', 'moving.json']) walk(join(hub, d), d);
  walk(join(hub, 'claude', 'projects'), 'claude');
  for (const n of readdirSync(join(hub, 'checkpoints')).filter((x) => x.endsWith('.git'))) {
    const dir = join(hub, 'checkpoints', n);
    const cwd = [box.from, box.to, box.near, join(box.from, 'con'), join(box.to, 'con')].find((c) => repoFor(box.cfg, c) === dir);
    out[`store of ${clean(String(cwd))}`] = `${readFileSync(join(dir, 'HEAD'), 'utf8')}, for ${clean(folderOf(dir))}`;
  }
  for (const cwd of [box.from, box.to, box.near, join(box.from, 'con'), join(box.to, 'con')]) out[`lessons of ${clean(cwd)}`] = listExperiences(box.cfg, cwd).map((e) => e.lesson).join(' | ');
  const db = new DatabaseSync(join(hub, 'learning-v1', 'memory.sqlite'), { readOnly: true });
  out.memory = clean(db.prepare('SELECT l.scope, d.content, l.state FROM lessons l JOIN ai_details d ON d.lesson=l.id ORDER BY 1, 2').all().map((r) => Object.values(r).join(' ')).join('\n'));
  out.events = clean(db.prepare('SELECT scope FROM events ORDER BY 1').all().map((r) => r.scope).join('\n'));
  db.close();
  return out;
}
function same(got, want, why) {
  const other = [...new Set([...Object.keys(got), ...Object.keys(want)])].filter((k) => got[k] !== want[k]);
  assert.deepEqual(other.map((k) => [k, got[k]]), other.map((k) => [k, want[k]]), why);
}

const run = (box, o) => new Promise((ok, fail) => {
  execFile(process.execPath, ['--no-warnings', WORKER, JSON.stringify(o)], { env: box.env, maxBuffer: 1e8 }, (error, out, err) => (error && !o.dieAt && !o.fails ? fail(new Error(err)) : ok({ killed: Boolean(error), out: error ? null : JSON.parse(out), err })));
});
async function each(list, job, width = availableParallelism() > 4 ? 4 : 2) {
  const todo = [...list];
  await Promise.all(Array.from({ length: width }, async () => { while (todo.length) await job(todo.shift()); }));
}
const some = (list, from) => (FULL ? list : list.filter((_, i) => i % 4 === from));

for (const taken of [false, true]) {
  test(`A05-01: ended at any step, to ${taken ? 'a folder that is a project already' : 'a new folder'}: it has not moved, or it goes on until it all has`, { timeout: 600_000 }, async () => {
    const first = await computer(6, taken);
    const before = state(first);
    const { steps, report } = (await run(first, { from: first.from, to: first.to })).out;
    const want = state(first);
    assert.deepEqual([report.chats, report.undo, report.left], [6, !taken, undefined]);
    assert.deepEqual(report.parts, { chats: 'moved', claude: taken ? 'kept' : 'moved', codex: 'moved', gemini: 'moved', undo: taken ? 'kept' : 'moved', lessons: 'moved', memory: 'moved', team: 'none', index: 'moved' });
    assert.ok(!existsSync(join(first.cfg.hub, 'moving.json')));
    // the one beside it has all it had, and only that: its sessions, its notes, its lessons
    const dir = (cwd) => readdirSync(join(first.cfg.hub, 'claude', 'projects', claudeDirName(cwd))).sort();
    assert.deepEqual(dir(first.near), [uuid(4), `${uuid(4)}.jsonl`, 'memory']);
    assert.deepEqual(dir(first.to), [uuid(1), `${uuid(1)}.jsonl`, uuid(2), `${uuid(2)}.jsonl`, ...(taken ? [uuid(5), `${uuid(5)}.jsonl`] : []), 'memory']);
    for (const k of Object.keys(before).filter((x) => /bbbb0001|cccc0001|lessons of .*my-app|store of .*my-app/.test(x))) assert.equal(want[k], before[k], k);
    if (taken) assert.match(want['store of <root>\\Code\\chỗ mới\\tên khác'] ?? want['store of <root>/Code/chỗ mới/tên khác'], /^kho nơi mới/, 'its own store is not touched');

    const list = some(steps.map((_, i) => i + 1), taken ? 2 : 0);
    let back = 0;
    await each(list, async (dieAt) => {
      const box = await computer(6, taken);
      const why = `ended at ${dieAt}: ${steps[dieAt - 1]}`;
      assert.ok((await run(box, { from: box.from, to: box.to, dieAt })).killed, why);
      for (const id of ['aaaa0000', 'aaaa0001', 'bbbb0001']) assert.ok(readChatTranscript(box.cfg, id).length, `${why}: ${id}`);
      if (dieAt % 3 === 0) await run(box, { recover: true, dieAt: 4 }); // and again while it goes on
      await run(box, { recover: true });
      assert.equal(movingNow(box.cfg.hub), null, why);
      const got = state(box);
      if (dieAt <= steps.indexOf('going >')) { // it had not moved: as it was, and it can be asked for again
        back += 1;
        same(got, before, why);
        await run(box, { from: box.from, to: box.to });
      }
      same(state(box), want, why);
      await run(box, { recover: true });
      same(state(box), want, `${why}, twice`);
    });
    assert.ok(back > 0 && back < list.length);
  });
}

test('A05-01: the disk is full at any step: you are told what is missing, never that it is done, and going on does the rest', { timeout: 600_000 }, async () => {
  const first = await computer(3, false);
  const before = state(first);
  const steps = [];
  await relocateProject(first.cfg, first.from, first.to, { env: first.env, at: (s) => steps.push(s) });
  const want = state(first);
  const full = (i) => { let n = 0; return (s) => { if (n++ === i) throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC', step: s }); }; };
  await each(steps.map((s, i) => i).filter((i) => steps[i].endsWith('<')), async (i) => {
    const box = await computer(3, false);
    const why = `full at ${steps[i]} (${i})`;
    const r = await relocateProject(box.cfg, box.from, box.to, { env: box.env, at: full(i) }).catch((e) => e);
    if (i <= steps.indexOf('going <')) {
      assert.match(r.message, /ENOSPC/, why);
      same(state(box), before, why);
    } else {
      assert.ok(r.left?.length && r.goesOn, `${why}: ${JSON.stringify(r)}`);
      assert.ok(movingNow(box.cfg.hub), why);
      if (steps[i] === 'chat <') assert.deepEqual([r.chats, r.parts.chats], [2, 'left'], why);
      // until it is over nothing else is moved or taken in
      assert.equal((await recoverMove(box.cfg, { env: box.env })).left, undefined, why);
    }
    if (i <= steps.indexOf('going <')) await relocateProject(box.cfg, box.from, box.to, { env: box.env });
    same(state(box), want, why);
  });
});

test('A05-01: 100 chats: every one goes along with all that was said in it, also when ACVX is ended among them', { timeout: 120_000 }, async () => {
  const box = await computer(100, false);
  const said = () => readdirSync(join(box.cfg.hub, 'chats')).filter((n) => n.endsWith('.jsonl')).map((n) => `${n} ${sha(readFileSync(join(box.cfg.hub, 'chats', n)))}`).join();
  const was = said();
  const steps = (await run(await computer(100, false), { from: '', to: '', fails: true })).out;
  assert.equal(steps, null);
  assert.ok((await run(box, { from: box.from, to: box.to, dieAt: 90 })).killed);
  const at = () => readdirSync(join(box.cfg.hub, 'chats')).filter((n) => /^aaaa.*\.json$/.test(n)).map((n) => loadChat(box.cfg, n.slice(0, 8)).cwd);
  const half = at().filter((c) => c.startsWith(box.to)).length;
  assert.ok(half > 0 && half < 100, String(half));
  // what is not there yet is not started in the old folder meanwhile, and another move does not begin
  await assert.rejects(relocateProject(box.cfg, box.near, box.folder('khác'), { env: box.env, at: (s) => { if (s === 'chat <') throw Object.assign(new Error('x'), { code: 'EIO' }); } }), /Lần đổi thư mục trước.*chưa xong.*chat \(EIO\)/);
  const r = await recoverMove(box.cfg, { env: box.env });
  assert.deepEqual([r.chats, r.left], [100, undefined]);
  assert.ok(at().every((c) => c.startsWith(box.to)));
  assert.equal(said(), was);
  assert.equal(await recoverMove(box.cfg, { env: box.env }), null);
  assert.equal(loadChat(box.cfg, 'aaaa0001').moved.length, 1);
  assert.equal(loadChat(box.cfg, 'aaaa0001').updatedAt, then);
});

test('A05-01: the clock was set back after the lessons were written: they go along all the same, also after a cut-off; what the old folder gets since stays there', { timeout: 120_000 }, async () => {
  const first = await computer(2, true);
  const { steps } = (await run(first, { from: first.from, to: first.to })).out;
  const want = state(first);
  const lessons = (box, cwd) => listExperiences(box.cfg, cwd).map((e) => e.lesson);
  const notes = (box, cwd) => ownMemory(box.cfg, { id: 'aaaa0000', cwd })?.project ?? [];
  await each([null, 'going >', 'lessons <', 'lessons >', 'learning <', 'learning >'], async (end) => {
    const box = await computer(2, true);
    const why = `an hour back, ${end ? `ended at ${end}` : 'not cut off'}`;
    const r = await run(box, { from: box.from, to: box.to, now: Date.now() - 3_600_000, ...(end ? { dieAt: steps.indexOf(end) + 1 } : {}) });
    assert.equal(r.killed, Boolean(end), why);
    if (!end) { assert.deepEqual([r.out.report.state, r.out.report.parts.lessons, r.out.report.parts.memory], ['done', 'moved', 'moved'], why); same(state(box), want, why); return; }
    // another project is in the old folder before ACVX goes on
    recordExperience(box.cfg, box.from, { lesson: 'Bài học của dự án mới ở thư mục cũ', triggers: ['giao diện'] }, {});
    await learningRequest(box.cfg, 'remember', { text: 'Ghi nhớ của dự án mới ở thư mục cũ', scope: box.from });
    assert.equal((await run(box, { recover: true })).out.report.state, 'done', why);
    assert.deepEqual([lessons(box, box.from), notes(box, box.from)], [['Bài học của dự án mới ở thư mục cũ'], ['Ghi nhớ của dự án mới ở thư mục cũ']], why);
    assert.deepEqual([lessons(box, box.to), notes(box, box.to)], [['Chạy kiểm tra trong thư mục con trước khi sửa', 'Bài học của nơi mới, phải còn nguyên'], ['Trả lời ngắn gọn ở dự án này']], why);
  });
});

/**
 * An ACVX 2.0 is asked for the same move after this one was cut off. It knows no journal and takes along what it still
 * finds at the old place, in its order (tools/rollback-cases.mjs has the real one do it). `ends`: before the chats it is ended too.
 * `own`: somebody worked in the new folder before, so that one has undo points of its own.
 */
async function olderMoves(box, { at = new Date().toISOString(), ends = false, own = false } = {}) {
  const { cfg, from, to } = box;
  if (own) box.store(to, 'kho nơi mới');
  const pairs = [[from, to], [join(from, 'con'), join(to, 'con')]];
  const projects = join(cfg.hub, 'claude', 'projects');
  for (const [[a, b], ids] of [[pairs[0], [1, 2]], [pairs[1], [3]]]) for (const n of ids.flatMap((id) => [uuid(id), `${uuid(id)}.jsonl`])) {
    const [was, now] = [a, b].map((d) => join(projects, claudeDirName(d), n));
    if (existsSync(was) && !existsSync(now)) { mkdirSync(join(now, '..'), { recursive: true }); renameSync(was, now); }
  }
  moveProjectPaths(cfg, { from, to, at });
  if (ends) return;
  for (const n of readdirSync(join(cfg.hub, 'chats')).filter((x) => /^aaaa.*\.json$/.test(x))) {
    const chat = JSON.parse(readFileSync(join(cfg.hub, 'chats', n), 'utf8'));
    const cwd = chat.cwd.replace(from, to);
    writeJsonAtomic(join(cfg.hub, 'chats', n), { ...chat, cwd, moved: [{ from: chat.cwd, to: cwd, at }], vendors: { claude: { ...chat.vendors.claude, from: chat.cwd } } });
  }
  for (const [a, b] of pairs) {
    const [was, now] = [a, b].map((d) => repoFor(cfg, d));
    if (existsSync(was) && !existsSync(now)) { renameSync(was, now); writeFileSync(join(now, 'acvx-folder'), b); }
    moveExperience(cfg, a, b);
  }
  await learningRequest(cfg, 'move', { pairs: pairs.map(([a, b]) => ({ from: a, to: b })) });
  const root = join(cfg.hub, 'gemini', 'tmp', 'mot', '.project_root');
  writeFileSync(root, readFileSync(root, 'utf8').replace(from, to));
}

test('review 2, R5: cut off, then ACVX 2.0 moves the project to the same place by itself: it stays there whole, and nothing goes back to the old folder', { timeout: 600_000 }, async () => {
  const first = await computer(3, false);
  const before = state(first);
  const { steps } = (await run(first, { from: first.from, to: first.to })).out;
  const want = state(first);
  const key = (what) => Object.keys({ ...before, ...want }).find((k) => what.test(k));
  want[key(/^lessons of .*my app$/)] = 'Bài học của dự án mới ở thư mục cũ'; // somebody uses the old folder again, see below
  const [oldStore, newStore] = [key(/^store of .*my app$/), key(/^store of .*tên khác$/)];
  /** As after a move nobody cut off. Only the list of moves is not compared word for word: the older one writes its own line there. */
  const whole = (box, why, own) => {
    const [got, all] = [state(box), { ...want, ...(own ? { [oldStore]: before[oldStore], [newStore]: want[newStore].replace('kho chính', 'kho nơi mới') } : {}) }];
    delete got['projects.json']; delete all['projects.json'];
    same(got, all, why);
    const [meta, ref] = [box, first].map((b) => { const m = readMeta(b.cfg); return { moves: m.moved.length, names: Object.entries(m.groups).map(([k, g]) => [k.slice(b.root.length), g.name ?? null]).sort() }; });
    assert.deepEqual(meta, ref, why);
  };
  const cuts = steps.slice(0, steps.indexOf('going >')).flatMap((s, i) => (s.endsWith(' <') && i ? [i + 1] : []));
  assert.ok(cuts.length >= 5, 'before each of the renames, and before it is written down that they are done');
  const jobs = [...cuts.map((dieAt) => ({ dieAt })), ...[cuts[0], cuts.at(-1)].flatMap((dieAt) => [{ dieAt, ends: true }, { dieAt, at: new Date(Date.now() - 3_600_000).toISOString() }]), { dieAt: cuts[0], own: true }, { dieAt: cuts[0], ends: true, at: new Date(Date.now() - 60_000).toISOString() },
    { dieAt: cuts[0], ahead: true }, { dieAt: cuts[0], ahead: true, ends: true }]; // the clock of the program that was cut off was ahead of the other's
  await each(jobs, async ({ dieAt, ahead, ...how }) => {
    const box = await computer(3, false);
    const why = `ended at ${dieAt} (${steps[dieAt - 1]})${how.ends ? ', and the older one ended too' : ''}${how.at ? ', the clock set back since' : ''}${how.own ? ', the new folder has undo points of its own' : ''}${ahead ? ', by a clock that was ahead' : ''}`;
    assert.ok((await run(box, { from: box.from, to: box.to, dieAt, ...(ahead ? { now: Date.now() + 60_000 } : {}) })).killed, why);
    await olderMoves(box, how);
    // the old folder is somebody's again before this ACVX comes back
    recordExperience(box.cfg, box.from, { lesson: 'Bài học của dự án mới ở thư mục cũ', triggers: ['giao diện'] }, {});
    if (dieAt === cuts[1]) await run(box, { recover: true, dieAt: 4 }); // and it is cut off once more
    const { report } = (await run(box, { recover: true })).out;
    assert.deepEqual([report?.state, report?.chats, report?.parts.undo, movingNow(box.cfg.hub)], ['done', 3, how.own ? 'kept' : 'moved', null], why);
    whole(box, why, how.own);
    assert.equal((await run(box, { recover: true })).out.report, null, why);
  });
  // moved there and back again, or another project moved: this one is at the old place, so all of it goes back to that, as when nobody moved anything
  for (const moves of [(b) => [[b.from, b.to], [b.to, b.from]], (b) => [[b.near, b.folder('bên khác')]]]) {
    const box = await computer(3, false);
    assert.ok((await run(box, { from: box.from, to: box.to, dieAt: cuts.at(-1) })).killed);
    moves(box).forEach(([from, to], i) => moveProjectPaths(box.cfg, { from, to, at: new Date(Date.now() + i).toISOString() }));
    assert.equal((await run(box, { recover: true })).out.report, null);
    const got = state(box);
    delete got['projects.json'];
    same(got, Object.fromEntries(Object.entries(before).filter(([k]) => k !== 'projects.json')), String(moves));
  }
});

test('A05-02: A to B to C, and a new project in A and in B: each has its own chats, sessions, undo points, lessons and memory', { timeout: 120_000 }, async () => {
  const box = machine();
  const { cfg, env, folder } = box;
  const [a, b, c] = [folder('Dự án số 1'), folder('Dự án số 2'), folder('khác', 'Dự án số 3')];
  const index = async () => { const db = openHubIndex(cfg); try { await indexAll(db, cfg.hub); } finally { db.close(); } };
  let n = 100;
  const live = async (cwd, name) => { // somebody works there
    const chat = createChat(cfg, { cwd, title: name });
    box.session(cwd, n += 1, new Date().toISOString());
    const claude = uuid(n);
    const id = uuid(n += 1);
    const dir = join(cfg.hub, 'codex', 'sessions', '2026', '12', '02'); mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString();
    writeFileSync(join(dir, `rollout-2026-12-02T01-00-00-${id}.jsonl`), [{ timestamp: ts, type: 'session_meta', payload: { id, cwd, timestamp: ts } }, { timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: name }] } }].map((x) => `${JSON.stringify(x)}\n`).join(''));
    writeFileSync(join(cwd, 'tệp.txt'), `${name} trước`);
    const pre = await snapshot(cfg, cwd, 'trước');
    writeFileSync(join(cwd, 'tệp.txt'), `${name} sau`);
    const post = await snapshot(cfg, cwd, 'sau');
    recordExperience(cfg, cwd, { lesson: `Bài học của ${name} khi sửa giao diện`, triggers: ['giao diện'] }, { chat: chat.id });
    await learningRequest(cfg, 'remember', { text: `Ghi nhớ của ${name}`, scope: cwd });
    await index();
    await new Promise((ok) => { setTimeout(ok, 5); });
    return { name, cwd, chat: chat.id, items: [chat.id, claude, id].sort(), pre, post };
  };
  const carry = async (p, to) => { // you move the folder's files, and tell ACVX
    writeFileSync(join(to, 'tệp.txt'), readFileSync(join(p.cwd, 'tệp.txt')));
    const r = await relocateProject(cfg, p.cwd, to, { env });
    assert.deepEqual([r.left, r.undo], [undefined, true], p.name);
    p.cwd = to;
    await index();
  };
  const one = await live(a, 'Một');
  await carry(one, b);
  const two = await live(a, 'Hai');
  await carry(one, c);
  const three = await live(b, 'Ba');
  const all = [one, two, three];
  const check = async (when) => {
    for (const p of all) {
      assert.deepEqual(projectItems(cfg, p.cwd).items.map((i) => i.id).sort(), p.items, `${when}: ${p.name}`);
      assert.deepEqual(listExperiences(cfg, p.cwd).map((e) => e.lesson), [`Bài học của ${p.name} khi sửa giao diện`], when);
      assert.deepEqual(ownMemory(cfg, loadChat(cfg, p.chat)).project, [`Ghi nhớ của ${p.name}`], when);
      assert.deepEqual((await changes(cfg, p.cwd, p.pre, p.post)).map((f) => f.path), ['tệp.txt'], when);
      assert.equal(project(folderOf(repoFor(cfg, p.cwd))), project(p.cwd), when);
    }
  };
  await check('after the moves');
  // the index made anew says the same
  { const db = openHubIndex(cfg); db.exec('DELETE FROM moves; DELETE FROM sessions; DELETE FROM msgs'); db.close(); }
  await index();
  await check('a new index');
  for (const p of all) { // and undo gives each its own file back
    assert.deepEqual((await undo(cfg, p.cwd, p.pre, p.post)).restored, ['tệp.txt']);
    assert.equal(readFileSync(join(p.cwd, 'tệp.txt'), 'utf8'), `${p.name} trước`);
  }
  assert.equal(new Set(movesOf(cfg.hub).map((m) => m.at)).size, 2);
});

test('A05-03: undo points that cannot go along: held by another program or another ACVX, nothing has moved; the new folder has its own, both stay', { timeout: 120_000 }, async () => {
  const box = await computer(2, false);
  const before = state(box);
  // another ACVX is in the store
  let free;
  const held = inStore(repoFor(box.cfg, box.from), 'tidy', () => new Promise((ok) => { free = ok; }));
  await new Promise((ok) => { setTimeout(ok, 100); });
  const r = await run(box, { from: box.from, to: box.to, fails: true });
  assert.match(r.err, /Không chuyển được mốc hoàn tác của dự án.*Chưa có gì thay đổi/);
  free(); await held;
  same(state(box), before);
  // two at once: one of them does it, the other is told it is done
  const two = await Promise.all([1, 2].map(() => run(box, { from: box.from, to: box.to, fails: true })));
  // What each of them said and what was left, for the day this fails where nobody can look: once, on a build machine,
  // both answered failure, and all that came back was `[true, true]`.
  const said = two.map((x, i) => `${i + 1}: ${x.killed ? `failed, ${String(x.err).split('\n').map((l) => l.trim()).filter((l) => /^\w*Error\b/.test(l)).join(' | ').slice(0, 300) || String(x.err).trim().slice(-300)}` : 'done'}`).join('; ')
    + `; left: ${movesOf(box.cfg.hub).length} move(s) written, a move ${existsSync(join(box.cfg.hub, 'moving.json')) ? 'not finished' : 'not under way'}, undo points at the old folder: ${existsSync(repoFor(box.cfg, box.from))}, at the new: ${folderOf(repoFor(box.cfg, box.to)) === box.to}`;
  assert.deepEqual(two.map((x) => x.killed).sort(), [false, true], said);
  assert.match(two.find((x) => x.killed).err, /vừa được chuyển sang thư mục này rồi|đang nhập hoặc chuyển lịch sử/);
  assert.equal(movesOf(box.cfg.hub).length, 1);
  assert.equal(folderOf(repoFor(box.cfg, box.to)), box.to);
  assert.ok(!existsSync(repoFor(box.cfg, box.from)));

  // real stores on both sides: neither is written over, and the one of the new folder still undoes
  const { cfg, folder, env } = machine();
  const [x, y] = [folder('x'), folder('y')];
  const points = {};
  for (const d of [x, y]) {
    writeFileSync(join(d, 'a.txt'), 'một'); const pre = await snapshot(cfg, d, 'a');
    writeFileSync(join(d, 'a.txt'), 'hai'); points[d] = [pre, await snapshot(cfg, d, 'b')];
  }
  const chat = createChat(cfg, { cwd: x }); saveChat(cfg, chat);
  const m = await relocateProject(cfg, x, y, { env });
  assert.deepEqual([m.undo, m.parts.undo, m.left], [false, 'kept', undefined]);
  assert.deepEqual((await undo(cfg, y, ...points[y])).restored, ['a.txt']);
  assert.deepEqual((await undo(cfg, x, ...points[x])).restored, ['a.txt'], 'the old store is whole');
});

test('A05-01: over HTTP: no turn runs in a project that is halfway to its new folder; ACVX goes on with the move, and then it does', { timeout: 60_000 }, async () => {
  const box = await computer(3, false);
  const ran = [];
  const { server, token } = createAcmServer({ env: box.env, ensure: async (_, b) => b, runTurn: async ({ cwd }) => { ran.push(cwd); return { ok: true, text: 'xong', vendorSessionId: 's' }; } });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const send = (id) => fetch(`http://127.0.0.1:${server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'làm tiếp' }) });
  let n = 0;
  const r = await relocateProject(box.cfg, box.from, box.to, { env: box.env, at: (s) => { if (s === 'chat <' && (n += 1) === 2) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } });
  assert.deepEqual([r.parts.chats, r.chats], ['left', 2]);
  const late = ['aaaa0000', 'aaaa0001', 'aaaa0002'].find((id) => loadChat(box.cfg, id).cwd.startsWith(box.from));
  assert.match(readFileSync(chatPaths(box.cfg, late).transcript, 'utf8'), /một của/);
  const no = await send(late);
  assert.deepEqual([no.status, ran], [409, []]);
  assert.match((await no.json()).error, /đang được chuyển sang thư mục khác/);
  for (let i = 0; i < 200 && movingNow(box.cfg.hub); i += 1) await new Promise((ok) => { setTimeout(ok, 50); });
  const yes = await send(late);
  await yes.text();
  assert.deepEqual([yes.status, ran], [200, [loadChat(box.cfg, late).cwd]]);
  assert.ok(ran[0].startsWith(box.to));
  server.close(); server.closeAllConnections();
});

test('F17-01, 02: the undo points could not follow: the result does not say they did, and what is still to come is told apart from what was given up', async () => {
  const hold = (s) => { if (s === 'undo <') throw Object.assign(new Error('x'), { code: 'EACCES' }); }; // not a full disk: that is waited for without end
  /** The same, once the folders are at their new place: before that the same step name stands for moving the stores themselves. */
  const late = () => { let going = false; return (s) => { going ||= s === 'going >'; if (going) hold(s); }; };
  const box = await computer(2, false);
  let r = await relocateProject(box.cfg, box.from, box.to, { env: box.env, at: late() });
  assert.deepEqual([r.undo, r.parts.undo, r.state, r.goesOn, r.left.map((l) => l.part)], [false, 'left', 'pending', true, ['undo']], 'not yet: ACVX goes on with it');
  assert.deepEqual([r.parts.chats, r.chats], ['moved', 2], 'what is done says so');
  for (let i = 0; i < 4; i += 1) r = await recoverMove(box.cfg, { env: box.env, at: hold });
  assert.deepEqual([r.undo, r.parts.undo, r.state, r.goesOn, movingNow(box.cfg.hub)], [false, 'left', 'failed', false, null], 'given up: it stays at the old place');

  // it can be written the next time: then, and only then, the answer is yes
  const two = await computer(2, false);
  r = await relocateProject(two.cfg, two.from, two.to, { env: two.env, at: late() });
  assert.deepEqual([r.undo, r.state], [false, 'pending']);
  r = await recoverMove(two.cfg, { env: two.env });
  assert.deepEqual([r.undo, r.parts.undo, r.state, r.left, r.goesOn], [true, 'moved', 'done', undefined, undefined]);
  assert.equal(folderOf(repoFor(two.cfg, two.to)), two.to);

  // a part the project is not at its new folder without: never 'done' while it is left
  const three = await computer(2, false);
  r = await relocateProject(three.cfg, three.from, three.to, { env: three.env, at: (s) => { if (s === 'chat <') throw Object.assign(new Error('x'), { code: 'EIO' }); } });
  assert.deepEqual([r.state, r.parts.chats, r.left.some((l) => l.keep), r.chats], ['pending', 'left', true, 0]);
});

test('refused before anything is touched: folders in one another that both have history', async () => {
  const box = await computer(5, false);
  const before = state(box);
  await assert.rejects(relocateProject(box.cfg, box.from, join(box.from, 'con'), { env: box.env }), /nằm trong nhau/);
  same(state(box), before);
  // one level up, with nothing there: fine
  const r = await relocateProject(box.cfg, box.from, box.folder(), { env: box.env });
  assert.deepEqual([r.chats, r.left], [5, undefined]);
  assert.equal(loadChat(box.cfg, 'aaaa0000').cwd, join(box.root, 'Code', 'con'));
});

test('what the project can do without does not hold it up for ever: tried again, then left where it is, and you are told', async () => {
  const box = await computer(2, false);
  const db = new DatabaseSync(join(box.cfg.hub, 'learning-v1', 'memory.sqlite'));
  db.exec('PRAGMA user_version=9'); // a later ACVX has been here: this one does not write to it
  db.close();
  let r = await relocateProject(box.cfg, box.from, box.to, { env: box.env });
  assert.deepEqual([r.parts.memory, r.parts.chats, r.left.map((l) => l.part), r.goesOn], ['left', 'moved', ['learning'], true]);
  for (let i = 0; i < 4; i += 1) r = await recoverMove(box.cfg, { env: box.env });
  assert.deepEqual([r.left.map((l) => l.part), r.goesOn, movingNow(box.cfg.hub)], [['learning'], false, null]);
  setProjectName(box.cfg, box.to, 'Vẫn dùng được');
  assert.equal(listProjects(box.cfg, { includeTemp: true, includeHidden: true }).find((p) => p.key === normCwd(box.to)).name, 'Vẫn dùng được');
  assert.ok(!readMeta(box.cfg).groups[normCwd(box.from)]);
});
