/*
 * What tools/rollback-check.mjs asks of the way back beyond one ordinary day (review 2, R5): each case is a process of its
 * own, `node tools/rollback-cases.mjs <case> <folder with the older ACVX> <throwaway folder>`, and prints one line of JSON.
 *   tidy    a store of undo points nobody used for 40 days, with storage.auto true, not written (the write failed), false,
 *           and false with another number of days.
 *   import  an import of this code is ended at every step, the older ACVX opens the data and goes on working in it,
 *           this code takes the import up again.
 *   move    the same with a project that gets another folder; the older one may also move it by itself meanwhile.
 *   update  this code ends while npm replaces an agent's program: what the older one makes of that, and this code after it.
 *   both    the two at work on the same project and the same chat at the same time.
 * A case fails when something a person wrote is lost or wrong without a word. What the older one does by design, or what no
 * newer version can keep it from, is told in the line instead. Fake machines and a scripted agent only.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ME = fileURLToPath(import.meta.url);
const here = dirname(dirname(ME));
const [what, old, root] = process.argv.slice(2);
const of = (src, f) => import(pathToFileURL(join(src, 'src', f)).href);
const fixture = (f) => join(here, 'test', 'fixtures', f);
const isWin = process.platform === 'win32';
const at = '2026-12-02T01:00:00.000Z';
const uuid = (n) => `${String(n).padStart(8, '0')}-1111-4222-8333-444444444444`;
const lines = (list) => list.map((x) => `${JSON.stringify(x)}\n`).join('');
const say = (...texts) => lines(texts.map((text, i) => ({ ts: at, role: i % 2 ? 'assistant' : 'user', text })));
const meta = (id, cwd, more = {}) => ({ id, title: `Chat ${id}`, cwd, createdAt: at, updatedAt: at, pinned: false, vendors: {}, overrides: { byProvider: {} }, imported: null, ...more });
const session = (id, cwd, ...texts) => lines(texts.map((text) => ({ type: 'user', cwd, sessionId: id, timestamp: at, message: { role: 'user', content: text } })));
const tryIt = async (f) => { try { return await f(); } catch (e) { return { error: String(e.message).split('\n')[0] }; } };
const put = (file, body) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
/** `job` for each, a few at a time; what went wrong is told at the end, all of it. */
async function each(list, job, width = 4) {
  const todo = [...list]; const wrong = [];
  await Promise.all(Array.from({ length: width }, async () => { while (todo.length) try { await job(todo.shift()); } catch (e) { wrong.push(e.message.split('\n')[0]); } }));
  assert.equal(wrong.length, 0, `${wrong.length} of ${list.length} went wrong:\n  ${wrong.join('\n  ')}`);
}
/** The numbers of the steps to end it at: right before each one and after the last. What is on the disk after a step is what is there before the next. */
const cutsOf = (steps) => steps.flatMap((s, i) => (s.endsWith(' <') || i === steps.length - 1 ? [i + 1] : []));
/** Waits for that, at most `ms`. */
async function until(done, ms, name) { for (const end = Date.now() + ms; !done(); await sleep(10)) assert.ok(Date.now() < end, `waited ${ms / 1000} s for ${name}`); }
/** Another process on that fake machine: { killed, out }. `limit`: so long at most, a busy computer included. */
const node = (args, env, { dies = false, limit = 90_000 } = {}) => new Promise((ok, fail) => {
  const t = Date.now();
  execFile(process.execPath, ['--no-warnings', ...args], { env, maxBuffer: 1e8, timeout: limit }, (e, out, err) => {
    if (e && !dies) return fail(new Error(`${args[1]?.slice(0, 40)}: ${Date.now() - t >= limit ? `not over after ${limit / 1000} s` : err || e.message}`));
    ok({ killed: Boolean(e), out: e ? null : JSON.parse(out.trim().split('\n').at(-1)) });
  });
});
/** Every text a person or an agent said that is still in a chat, and what was put aside instead. */
function said(hub) {
  const chats = {};
  for (const n of readdirSync(join(hub, 'chats')).filter((x) => x.endsWith('.jsonl'))) chats[n.slice(0, -6)] = readFileSync(join(hub, 'chats', n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).text);
  let aside = '';
  const walk = (d) => { if (existsSync(d)) for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else aside += readFileSync(p, 'utf8'); } };
  walk(join(hub, '_conflicts'));
  return { chats, aside, all: new Set(Object.values(chats).flat()) };
}

// ---------------------------------------------------------------- the older ACVX, on a fake machine, opened and used
if (what === '--older') {
  const o = JSON.parse(root);
  const { createAcmServer, recoverInterrupted } = await of(old, 'web/server.mjs');
  const { loadConfig } = await of(old, 'config.mjs');
  const { listChats } = await of(old, 'chats.mjs');
  const runTurn = async ({ cwd, onEvent, prompt }) => { writeFileSync(join(cwd, 'ban-cu.txt'), 'viết ở bản cũ\n'); onEvent({ type: 'text', text: 'trả lời ở bản cũ' }); return { ok: true, text: 'trả lời ở bản cũ', vendorSessionId: `old-${prompt.length}`, cost: 0 }; };
  const { server, token } = createAcmServer({ runTurn, token: 't', spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) }); return { status: r.status, text: await r.text() }; };
  const cfg = loadConfig();
  const out = { again: (await recoverInterrupted(cfg)).length, moved: null, sent: [] };
  if (o.move) { const { relocateProject } = await of(old, 'relocate.mjs'); out.moved = await tryIt(() => relocateProject(cfg, ...o.move).then((r) => ({ chats: r.chats, undo: r.undo }))); }
  const list = listChats(cfg);
  out.listed = list.length;
  for (const c of list) assert.equal((await call(`chats/${c.id}`)).status, 200, `the older one opens chat ${c.id}`);
  for (const id of o.send.filter((x) => existsSync(list.find((c) => c.id === x)?.cwd ?? ''))) { // in a folder that is gone nobody can work
    const r = await call(`chats/${id}/send`, { text: `tin ở bản cũ cho ${id}` }); if (r.status === 200 && !/"type":"error"/.test(r.text)) out.sent.push(id);
  }
  const own = await call('chats', { cwd: o.cwd });
  assert.equal(own.status, 200, own.text);
  assert.equal((await call(`chats/${JSON.parse(own.text).id}/send`, { text: 'chat mới ở bản cũ' })).status, 200);
  console.log(JSON.stringify(out));
  server.closeAllConnections(); server.close();
  process.exit(0);
}

// ---------------------------------------------------------------- one of two at work at the same time
if (what === '--work') {
  const o = JSON.parse(root);
  const { snapshot, undo, repoFor } = await of(old, 'checkpoint.mjs');
  const { appendChatTranscript } = await of(old, 'chats.mjs');
  const { tidyStore } = await of(old, 'checkpoint-tidy.mjs');
  const cfg = { hub: o.hub };
  const file = join(o.cwd, `${o.name}.txt`);
  const out = { name: o.name, turns: [], refused: [], undone: 0, wrong: [], tidied: [], lines: 0 };
  for (let i = 0; Date.now() < o.until; i += 1) {
    const [a, b] = [`${o.name} ${i} trước\n`, `${o.name} ${i} sau\n`];
    writeFileSync(file, a);
    const pre = await tryIt(() => snapshot(cfg, o.cwd));
    writeFileSync(file, b);
    const post = await tryIt(() => snapshot(cfg, o.cwd));
    if (typeof pre !== 'string' || typeof post !== 'string') out.refused.push((pre?.error ?? post?.error ?? 'no point').slice(0, 90)); else out.turns.push([pre, a, post, b]);
    try { appendChatTranscript(cfg, o.chat, [{ role: 'user', text: `${o.name} ${i}` }]); out.lines += 1; } catch (e) { out.refused.push(`chat: ${e.message.slice(0, 80)}`); }
    if (i % 5 === 4 && typeof pre === 'string' && typeof post === 'string') {
      const u = await tryIt(() => undo(cfg, o.cwd, pre, post, { onlyPath: `${o.name}.txt` }));
      const now = readFileSync(file, 'utf8');
      if (u?.error) { if (now !== b) out.wrong.push(`refused undo left "${now.trim()}"`); } else if (now === a) out.undone += 1; else out.wrong.push(`undo said done, file is "${now.trim()}"`);
    }
    if (o.tidy && i % 4 === 3) { const t = await tryIt(() => tidyStore(repoFor(cfg, o.cwd), { cwd: o.cwd, days: 30 })); out.tidied.push(t?.error ? `refused: ${t.error.slice(0, 60)}` : String(t)); }
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}

const { makeSandbox, silent } = await import(pathToFileURL(join(here, 'test', 'helpers.mjs')).href);
const { initAcm } = await of(here, 'profiles.mjs');
const { claudeDirName } = await of(here, 'path-map.mjs');
const { repoFor, snapshot, undo } = await of(here, 'checkpoint.mjs');

const cases = {
  async tidy() {
    const DAY = 86_400_000;
    const versions = { older: { ...await of(old, 'storage.mjs'), ...await of(old, 'checkpoint-tidy.mjs') }, this: { ...await of(here, 'storage.mjs'), ...await of(here, 'checkpoint-tidy.mjs') } };
    const out = {};
    const settings = { 'auto true': { auto: true }, 'not written': null, 'auto false': { auto: false }, 'auto false and 7 days': { auto: false, days: 7 } };
    for (const [set, storage] of Object.entries(settings)) for (const [by, v] of Object.entries(versions)) {
      const name = `${set}, ${by}`;
      const cfg = { hub: join(root, `kho ${name}`), ...(storage ? { storage } : {}) };
      const cwd = join(root, `dự án ${name}`);
      mkdirSync(cfg.hub); mkdirSync(cwd);
      writeFileSync(join(cwd, 'a.txt'), 'trước'); const pre = await snapshot(cfg, cwd);
      writeFileSync(join(cwd, 'a.txt'), 'sau'); const post = await snapshot(cfg, cwd);
      // the round of the day as that version does it, 40 days on; for this code the setting cannot be written, as on a full disk
      let now = Date.now() + 40 * DAY;
      const up = v.createUpkeep({ cfg: () => cfg, busy: () => false, now: () => now, tidy: (dir, o) => v.tidyStore(dir, { ...o, now }), ...(by === 'this' ? { keep() { throw new Error('ENOSPC'); } } : {}) });
      now += 11 * 60_000;
      up.tick();
      while (up.view(cfg).working) await sleep(20);
      const kept = existsSync(repoFor(cfg, cwd));
      const u = await tryIt(() => undo(cfg, cwd, pre, post));
      const file = readFileSync(join(cwd, 'a.txt'), 'utf8');
      assert.equal(file, u.error ? 'sau' : 'trước', `${name}: the file is as before the turn, or untouched with a reason`);
      assert.equal(Boolean(u.error), !kept, `${name}: undo works as long as the store is there`);
      out[name] = kept ? 'store kept, undo works' : `store cleared; undo here afterwards: ${u.error.slice(0, 70)}`;
    }
    for (const n of [...Object.keys(settings).map((s) => `${s}, this`), 'auto false, older', 'auto false and 7 days, older']) assert.match(out[n], /^store kept/, n);
    return out;
  },

  async import() {
    const { writeTarGz } = await of(here, 'tar.mjs');
    const OLD = 'D:\\máy cũ\\app';
    const FILE = '20261201000000-abcdef-ảnh.png';
    const j = (name, x) => ({ name, data: Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)), mtimeMs: 0 });
    const entries = [
      j('acm/projects.json', { groups: { [OLD.toLowerCase()]: { name: 'Tên dự án', cwd: OLD, added: true } } }),
      j('acm/chats/aaaa0001.json', meta('aaaa0001', OLD, { vendors: { claude: { id: uuid(1), synced: 4 } } })), j('acm/chats/aaaa0001.jsonl', say('một', 'hai', 'ba của gói', 'bốn của gói')),
      j('acm/chats/aaaa0002.json', meta('aaaa0002', OLD)), j('acm/chats/aaaa0002.jsonl', say('một', 'ở kia khác', 'và tiếp ở kia')),
      j('acm/chats/aaaa0004.json', meta('aaaa0004', OLD, { vendors: { claude: { id: uuid(2), synced: 2 } } })), j('acm/chats/aaaa0004.jsonl', say('mới của gói', 'vâng')),
      j(`acm/attachments/aaaa0004/${FILE}`, 'ảnh'),
      j(`native/claude/projects/cu/${uuid(1)}.jsonl`, session(uuid(1), OLD, 'một', 'hai', 'ba của gói', 'bốn của gói')),
      j(`native/claude/projects/cu/${uuid(2)}.jsonl`, session(uuid(2), OLD, 'mới của gói')),
    ];
    const pack = join(root, 'gói.acmpack');
    await writeTarGz(pack, [j('acm-export.json', { format: 'acm-export', version: 1, createdAt: at, native: true, files: entries.length, bytes: entries.reduce((s, e) => s + e.data.length, 0), claudeDirs: { cu: OLD }, roots: [], profiles: [], poolOrder: [] }), ...entries]);
    const machine = () => {
      const box = makeSandbox(); const cfg = initAcm({ log: silent, env: box.env }); const app = join(box.root, 'Code', 'app'); mkdirSync(app, { recursive: true });
      for (const [id, text] of Object.entries({ aaaa0001: say('một', 'hai'), aaaa0002: say('một', 'ở đây khác', 'và tiếp ở đây') })) { put(join(cfg.hub, 'chats', `${id}.json`), meta(id, app, id === 'aaaa0001' ? { vendors: { claude: { id: uuid(1), synced: 2 } } } : {})); put(join(cfg.hub, 'chats', `${id}.jsonl`), text); }
      put(join(box.claudeBase, 'projects', claudeDirName(app), `${uuid(1)}.jsonl`), session(uuid(1), app, 'một', 'hai'));
      return { ...box, cfg, app };
    };
    const worker = (box, o, more) => node([fixture('import-worker.mjs'), JSON.stringify(o)], box.env, more);
    const o = (box) => ({ pack, map: [{ from: OLD, to: box.app }] });
    const first = machine();
    const { steps } = (await worker(first, o(first))).out;
    const PACK = ['ba của gói', 'bốn của gói', 'ở kia khác', 'và tiếp ở kia', 'mới của gói', 'vâng'];
    const OWN = ['một', 'hai', 'ở đây khác', 'và tiếp ở đây'];
    for (const t of [...PACK, ...OWN]) assert.ok(said(first.cfg.hub).all.has(t), `an import that is not cut off has "${t}"`);
    const out = { cuts: 0, usedByOlder: 0, asideNotInChat: 0, leftAfter: 0 };
    await each(cutsOf(steps), async (dieAt) => {
      const why = `ended at ${dieAt} (${steps[dieAt - 1]})`;
      const box = machine();
      assert.ok((await worker(box, { ...o(box), dieAt }, { dies: true })).killed, why);
      const used = (await node([ME, '--older', old, JSON.stringify({ send: ['aaaa0001', 'aaaa0002'], cwd: box.app })], box.env)).out;
      assert.deepEqual([used.again, used.sent], [0, ['aaaa0001', 'aaaa0002']], `${why}: the older one runs nothing by itself, and both chats go on there`);
      await worker(box, { recover: true });
      const now = said(box.cfg.hub);
      for (const t of [...OWN, 'tin ở bản cũ cho aaaa0001', 'tin ở bản cũ cho aaaa0002', 'chat mới ở bản cũ', 'trả lời ở bản cũ']) assert.ok(now.all.has(t), `${why}: "${t}" is still in a chat`);
      const begun = existsSync(join(box.cfg.hub, 'chats', 'aaaa0004.jsonl')); // before anything was taken in, an import that was cut off has simply not been done
      const missing = begun ? PACK.filter((t) => !now.all.has(t)) : [];
      assert.deepEqual(missing.filter((t) => !now.aside.includes(t)), [], `${why}: what the pack said is in a chat or in _conflicts`);
      out.cuts += 1; out.usedByOlder += used.sent.length; if (missing.length) out.asideNotInChat += 1; if (!begun) out.notBegun = (out.notBegun ?? 0) + 1;
      if (existsSync(join(box.cfg.hub, '_import')) && readdirSync(join(box.cfg.hub, '_import')).length) out.leftAfter += 1;
      rmSync(box.root, { recursive: true, force: true, maxRetries: 5 });
    });
    return out;
  },

  async move() {
    const { recordExperience, listExperiences } = await of(here, 'team-experience.mjs');
    const { addProject, normCwd } = await of(here, 'projects.mjs');
    const ids = ['aaaa0001', 'aaaa0002', 'aaaa0003'];
    // the project beside it has a name that looks the same to Claude Code ("my app", "my-app"). v2.0.0 takes that one's sessions
    // along when it moves a project by itself, whoever wrote them: its own fault, no matter of the way back, so not asked there
    const machine = async (nearBy = 'my-app') => {
      const box = makeSandbox(); const cfg = initAcm({ log: silent, env: box.env });
      const [from, to, near] = ['my app', 'tên khác', nearBy].map((n) => join(box.root, 'Code', n));
      mkdirSync(from, { recursive: true }); mkdirSync(near);
      const chat = (id, cwd, n) => { put(join(cfg.hub, 'chats', `${id}.json`), meta(id, cwd, { vendors: { claude: { id: uuid(n), synced: 1 } } })); put(join(cfg.hub, 'chats', `${id}.jsonl`), say(`một của ${id}`, 'hai')); put(join(cfg.hub, 'claude', 'projects', claudeDirName(cwd), `${uuid(n)}.jsonl`), session(uuid(n), cwd, `một của ${id}`)); };
      ids.forEach((id, i) => chat(id, from, i + 1)); chat('bbbb0001', near, 9);
      addProject(cfg, from, 'Tên riêng'); addProject(cfg, near);
      recordExperience(cfg, from, { lesson: 'Chạy kiểm tra trong thư mục con trước khi sửa', triggers: ['giao diện'] }, { chat: ids[0] });
      writeFileSync(join(from, 'a.txt'), 'trước'); const pre = await snapshot(cfg, from, 'acm', { env: box.env });
      writeFileSync(join(from, 'a.txt'), 'sau'); const post = await snapshot(cfg, from, 'acm', { env: box.env });
      renameSync(from, to); // you moved the folder; now ACVX is told
      return { ...box, cfg, from, to, near, points: [pre, post] };
    };
    const worker = (box, o, more) => node([fixture('move-worker.mjs'), JSON.stringify(o)], box.env, more);
    const out = { cuts: 0, sentThere: 0, olderMovedIt: {}, undoRefused: 0 };
    const jobs = [];
    for (const [alsoMoves, nearBy] of [[false], [true, 'dự án khác']]) { // two that share a folder of sessions have more steps: it goes file by file
      const first = await machine(nearBy);
      const { steps } = (await worker(first, { from: first.from, to: first.to })).out;
      jobs.push(...cutsOf(steps).map((dieAt) => ({ dieAt, step: steps[dieAt - 1], alsoMoves, nearBy })));
    }
    await each(jobs, async ({ dieAt, step, alsoMoves, nearBy }) => {
      const why = `ended at ${dieAt} (${step})${alsoMoves ? ', and the older one moves it too' : ''}`;
      const box = await machine(nearBy);
      assert.ok((await worker(box, { from: box.from, to: box.to, dieAt }, { dies: true })).killed, why);
      const used = (await node([ME, '--older', old, JSON.stringify({ send: [ids[0]], cwd: box.to, ...(alsoMoves ? { move: [box.from, box.to] } : {}) })], box.env)).out;
      assert.equal(used.again, 0, why);
      if (alsoMoves) { const k = used.moved.error ? `refused: ${used.moved.error.slice(0, 60)}` : 'done'; out.olderMovedIt[k] = (out.olderMovedIt[k] ?? 0) + 1; }
      await worker(box, { recover: true });
      let where = Object.fromEntries([...ids, 'bbbb0001'].map((id) => [id, JSON.parse(readFileSync(join(box.cfg.hub, 'chats', `${id}.json`), 'utf8')).cwd]));
      if (normCwd(where[ids[0]]) === normCwd(box.from)) { await worker(box, { from: box.from, to: box.to }); where = Object.fromEntries([...ids, 'bbbb0001'].map((id) => [id, JSON.parse(readFileSync(join(box.cfg.hub, 'chats', `${id}.json`), 'utf8')).cwd])); out.askedAgain = (out.askedAgain ?? 0) + 1; } // it had not moved at all: then you ask again
      assert.deepEqual(Object.values(where).map(normCwd), [box.to, box.to, box.to, box.near].map(normCwd), `${why}: every chat of the project is at the new folder, the other project's where it was`);
      const now = said(box.cfg.hub);
      for (const t of [...ids, 'bbbb0001'].map((id) => `một của ${id}`).concat('chat mới ở bản cũ', ...used.sent.map((id) => `tin ở bản cũ cho ${id}`))) assert.ok(now.all.has(t), `${why}: "${t}"`);
      for (const n of [1, 2, 3]) assert.ok(existsSync(join(box.cfg.hub, 'claude', 'projects', claudeDirName(box.to), `${uuid(n)}.jsonl`)), `${why}: session ${n} is at the new folder`);
      assert.ok(existsSync(join(box.cfg.hub, 'claude', 'projects', claudeDirName(box.near), `${uuid(9)}.jsonl`)), `${why}: the other project has its session`);
      assert.equal(listExperiences(box.cfg, box.to).length, 1, `${why}: the lesson is there`);
      const u = await tryIt(() => undo(box.cfg, box.to, ...box.points, { env: box.env, onlyPath: 'a.txt' }));
      const text = readFileSync(join(box.to, 'a.txt'), 'utf8');
      assert.equal(text, u.error ? 'sau' : 'trước', `${why}: undone, or untouched with a reason`);
      if (u.error) { out.undoRefused += 1; out.undoSays ??= `${why}: ${u.error.slice(0, 90)}`; }
      out.cuts += 1; out.sentThere += used.sent.length;
      rmSync(box.root, { recursive: true, force: true, maxRetries: 5 });
    });
    return out;
  },

  async update() {
    const PKG = '@anthropic-ai/claude-code';
    const [mine, older] = [await of(here, 'cli-update.mjs'), await of(old, 'cli-update.mjs')];
    const { loadConfig } = await of(here, 'config.mjs');
    const place = (name) => {
      const box = makeSandbox(); initAcm({ log: silent, env: box.env });
      const prefix = join(box.root, name); const dir = join(prefix, ...(isWin ? [] : ['lib']), 'node_modules', ...PKG.split('/'));
      put(join(dir, 'package.json'), { name: PKG, version: '2.1.100' }); put(join(dir, 'cli.js'), `#!${process.execPath}\nconsole.log('2.1.100 (Claude Code)');\n`);
      if (isWin) writeFileSync(join(prefix, 'claude.cmd'), `@"%dp0%\\node.exe" "%dp0%\\node_modules\\${PKG.replace('/', '\\')}\\cli.js" %*\n`);
      else { mkdirSync(join(prefix, 'bin')); chmodSync(join(dir, 'cli.js'), 0o755); symlinkSync(join(dir, 'cli.js'), join(prefix, 'bin', 'claude')); }
      const path = Object.keys(box.env).find((k) => k.toUpperCase() === 'PATH'); box.env[path] = `${isWin ? prefix : join(prefix, 'bin')}${delimiter}${box.env[path]}`; process.env[path] = box.env[path];
      return { ...box, dir, log: join(dir, '..', 'npm.log') };
    };
    const npm = (box, slow) => async (args, timeout, started) => (args[0] === 'view' ? { code: 0, out: '2.1.101\n' } : mine.run(process.execPath, [fixture('fake-npm.mjs'), box.dir, args.at(-1).split('@').at(-1), JSON.stringify({ slow })], { env: process.env, timeout, started }));
    const works = (box) => (existsSync(box.log) ? readFileSync(box.log, 'utf8') : '').trim().split('\n').filter(Boolean).map((l) => l.split(' '));
    const program = (box) => { try { return execFileSync(process.execPath, [join(box.dir, 'cli.js')], { env: box.env, encoding: 'utf8' }).trim(); } catch { return 'broken'; } };
    /** An ACVX of this code that ends while its npm is at work. What npm had begun goes on (`script`), or ends with it. */
    const cut = async (box, how, npmToo) => {
      const child = spawn(process.execPath, ['--no-warnings', fixture('update-worker.mjs'), JSON.stringify({ npm: fixture('fake-npm.mjs'), dir: box.dir, latest: '2.1.101', how })], { env: box.env, stdio: ['ignore', 'ignore', 'inherit'] });
      await until(() => works(box).length, 20_000, 'npm to begin');
      await sleep(300); // its number is written down by now
      child.kill('SIGKILL'); if (npmToo) process.kill(Number(works(box)[0][0]), 'SIGKILL');
      await sleep(200);
    };
    const settle = async (u) => { while (u.working()) await u.working().done; };
    const out = {};
    { // npm has ended too: the program is half there
      const box = place('nửa chừng'); await cut(box, { hang: true }, true);
      assert.equal(program(box), 'broken', 'cut off in the middle');
      const cfg = loadConfig(box.env);
      const then = older.createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: npm(box, 15) });
      then.recover(); while (then.working()) await then.working().done;
      out.halfThere = { underOlder: program(box), npmStartedByOlder: works(box).filter((w) => w[1] === 'begin').length - 1 };
      const now = mine.createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: npm(box, 15) });
      now.recover(); await settle(now);
      out.halfThere.backHere = program(box);
      assert.match(out.halfThere.backHere, /^2\.1\.10[01] /, 'this code puts the program right again');
    }
    { // what npm had begun goes on without ACVX, and the older one is asked for the update meanwhile
      const box = place('còn chạy'); await cut(box, { slow: 4000, script: true }, false);
      const cfg = loadConfig(box.env);
      const then = older.createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: npm(box, 1500) });
      then.recover(); await then.check(true); then.want('claude'); // as when it starts, and then you ask for the update
      while (then.working()) await then.working().done;
      await until(() => works(box).filter((w) => w[1] === 'end').length >= works(box).filter((w) => w[1] === 'begin').length, 20_000, 'each npm to end');
      const began = works(box).filter((w) => w[1] === 'begin').map((w) => Number(w[3])); const ended = works(box).filter((w) => w[1] === 'end').map((w) => Number(w[3]));
      out.stillAtWork = { npmRuns: began.length, twoAtOnce: began.length > 1 && began[1] < Math.max(...ended), programAfter: program(box) };
    }
    return out;
  },

  async both() {
    const box = makeSandbox(); const cfg = initAcm({ log: silent, env: box.env });
    const cwd = join(root, 'cùng dự án'); mkdirSync(cwd);
    put(join(cfg.hub, 'chats', 'aaaa0001.json'), meta('aaaa0001', cwd)); put(join(cfg.hub, 'chats', 'aaaa0001.jsonl'), '');
    writeFileSync(join(cwd, 'chung.txt'), 'của bạn\n'); await snapshot(cfg, cwd);
    const until = Date.now() + 25_000;
    const work = (src, name, tidy) => node([ME, '--work', src, JSON.stringify({ hub: cfg.hub, cwd, chat: 'aaaa0001', name, until, tidy })], box.env, { limit: 240_000 }).then((r) => r.out);
    const [a, b] = await Promise.all([work(here, 'moi', false), work(old, 'cu', true)]);
    const store = repoFor(cfg, cwd);
    const show = (id, file) => { try { return execFileSync('git', ['--git-dir', store, 'show', `${id}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
    const out = { chat: { written: a.lines + b.lines, there: readFileSync(join(cfg.hub, 'chats', 'aaaa0001.jsonl'), 'utf8').split('\n').filter(Boolean).length } };
    for (const w of [a, b]) {
      const all = w.turns.flatMap(([pre, x, post, y]) => [[pre, x], [post, y]]);
      const held = all.map(([id, text]) => [show(id, `${w.name}.txt`), text]);
      out[w.name === 'moi' ? 'thisCode' : 'older'] = { turns: w.turns.length, pointsRefused: w.refused.length, firstRefusal: w.refused[0], undone: w.undone, undoWrong: w.wrong, pointsGone: held.filter(([x]) => x === null).length, pointsWrong: held.filter(([x, y]) => x !== null && x !== y).length, ...(w.tidied.length ? { tidied: Object.entries(Object.groupBy(w.tidied, (x) => x)).map(([k, l]) => `${l.length}x ${k}`).join(', ') } : {}) };
    }
    assert.equal(readFileSync(join(cwd, 'chung.txt'), 'utf8'), 'của bạn\n', 'a file neither of them wrote is as it was');
    assert.equal(out.chat.there, out.chat.written, 'every message of both is in the chat');
    for (const [name, x] of Object.entries(out).filter(([k]) => k !== 'chat')) assert.deepEqual([x.undoWrong, x.pointsGone, x.pointsWrong], [[], 0, 0], `${name}: every undo point it was given holds what the file was`);
    return out;
  },
};

const out = await cases[what]();
console.log(JSON.stringify(out));
process.exit(0);
