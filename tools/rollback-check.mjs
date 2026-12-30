/*
 * The way back: data written by this code, opened by an older ACVX (v2.0.0 unless you name another), then by this
 * code again. Throwaway home, scripted agent: no account, no CLI, nothing of yours.
 *   A  this code writes:  a chat with turns and an undo point, a chat held to looking by a step (its "ceiling"),
 *                         a turn cut off after a command that failed and was only looked at since, copies of the chats,
 *                         the note of phone access in the new form, the tidy setting written down.
 *   B  the older opens:   nothing runs again by itself, nothing that was written is changed, undo gives the old bytes.
 *   C  this code again:   what B added is there, the copies are whole, the limit and the question are still there.
 * Then `App` and `app`, two folders where the disk tells them apart: a store of undo points each under this code, one
 * for both under the older one. Nothing of either may be lost on the way there and back.
 * And what is not an ordinary day, in tools/rollback-cases.mjs: the tidy setting on or not written, an import, a move and
 * an update cut off here and gone on with there, the two at work at the same time.
 *
 * What it tells at the end are four different things, never one "passed" (review 2, N07):
 *   DATA_INTACT               nothing that was written is lost or changed. The only one a failure of ends the run with 1.
 *   FUNCTIONAL_COMPATIBILITY  what still works on the way there and back; an undo that is refused loses nothing, and
 *                             does not work either.
 *   PERMISSION_COMPATIBILITY  whether the older ACVX holds a chat to what this code held it to.
 *   NOT_VERIFIED              what this tool does not try. Nobody may read a pass here as a word about those.
 *   node tools/rollback-check.mjs [v2.0.0] [--strict]
 * --strict: for a decision to release. Anything but a plain yes to data, function and permissions ends the run with 1.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
/** Every file under a folder with what is in it, for "nothing was changed". */
const tree = (dir, out = {}, at = '') => {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) tree(p, out, `${at}${n}/`); else out[`${at}${n}`] = sha(p);
  }
  return out;
};

if (process.argv[2] === '--stage') {
  const [, , , stage, src, cwd] = process.argv;
  const at = (f) => import(pathToFileURL(join(src, 'src', f)).href);
  const { initAcm } = await at('profiles.mjs');
  const { createAcmServer, recoverInterrupted } = await at('web/server.mjs');
  const { loadConfig } = await at('config.mjs');
  const chats = await at('chats.mjs');
  const { storageSettings } = await at('storage.mjs');
  const cfg = initAcm({ log() {} });
  const hub = cfg.hub;
  let hang = null;
  const calls = [];
  const runTurn = async ({ cwd: dir, onEvent, prompt }) => {
    calls.push(prompt);
    if (prompt.includes('cắt giữa chừng')) {
      // a command that failed after it wrote, and only a look at it since
      onEvent({ type: 'tool', id: 'b1', name: 'Bash', detail: 'npm test', command: 'npm test' });
      writeFileSync(join(dir, 'don-hang.txt'), 'đơn 1\n');
      onEvent({ type: 'tool-end', id: 'b1', status: 'error' });
      onEvent({ type: 'tool', id: 'r1', name: 'Read', detail: 'don-hang.txt' });
      onEvent({ type: 'tool-end', id: 'r1', status: 'ok' });
      await new Promise((ok) => { hang = ok; }); // ACVX ends here
    }
    onEvent({ type: 'tool', id: `x${calls.length}`, name: 'Edit', detail: 'a.txt' });
    writeFileSync(join(dir, 'a.txt'), `${stage} ${calls.length}\n`);
    onEvent({ type: 'tool-end', id: `x${calls.length}`, status: 'ok' });
    onEvent({ type: 'text', text: `xong ${stage}` });
    return { ok: true, text: `xong ${stage}`, vendorSessionId: 's1', cost: 0 };
  };
  const made = createAcmServer({ runTurn, token: 't', spawnLogin() {}, ensure: async (_, b) => b });
  const { server, token } = made;
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = (path) => `http://127.0.0.1:${server.address().port}/api/${path}`;
  const headers = { 'x-acm-token': token, 'content-type': 'application/json' };
  const call = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(url(path), { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    assert.equal(r.status, 200, `${stage} ${path}: ${r.status} ${text.slice(0, 200)}`);
    try { return JSON.parse(text); } catch { return text; }
  };
  /** Who may do what: every account with its permission settings, and what each platform starts with. */
  const rights = (c) => JSON.stringify([
    Object.entries(c.profiles).sort().map(([n, p]) => [n, p.provider, p.permissionMode ?? null, p.sandbox ?? null, p.approvals ?? null]),
    Object.entries(c.defaults ?? {}).sort().map(([n, d]) => [n, d.permissionMode ?? null, d.sandbox ?? null, d.approvals ?? null])]);
  const lines = (id) => { const f = join(hub, 'chats', `${id}.jsonl`); return existsSync(f) ? readFileSync(f, 'utf8') : ''; }; // a chat nobody wrote in has no history yet
  const settled = async (done) => { for (let i = 0; i < 100; i += 1) { made.tickCopies(); if (done(await call('storage/copies'))) return; await new Promise((ok) => setTimeout(ok, 100)); } };
  const out = {};
  if (stage === 'A') {
    writeFileSync(join(cwd, 'a.txt'), 'gốc\n');
    const chat = await call('chats', { cwd });
    await call(`chats/${chat.id}/send`, { text: 'Sửa a.txt' });
    await call(`chats/${chat.id}`, { title: 'Chat thường', permission: 'edits' }, 'PATCH');
    // held to looking by a step: the chat itself says nothing, the limit does
    const held = await call('chats', { cwd });
    const c = loadConfig();
    chats.saveChat(c, { ...chats.loadChat(c, held.id), title: 'Bị giới hạn', overrides: { ceiling: 'plan' } });
    assert.equal((await call(`chats/${held.id}`)).chat.permission, 'plan', 'this code holds it to looking');
    // a turn that ACVX does not see the end of
    const cut = await call('chats', { cwd });
    fetch(url(`chats/${cut.id}/send`), { method: 'POST', headers, body: JSON.stringify({ text: 'cắt giữa chừng' }) }).catch(() => {});
    for (let i = 0; i < 100 && !hang; i += 1) await new Promise((ok) => setTimeout(ok, 50));
    await new Promise((ok) => setTimeout(ok, 500));
    out.cutFile = sha(join(cwd, 'don-hang.txt'));
    const run = JSON.parse(readFileSync(join(hub, 'chats', `${cut.id}.run`), 'utf8'));
    out.open = (run.open ?? []).map((s) => s.name ?? s);
    assert.ok(out.open.length, 'the failed command is still in doubt after the look at it');
    // copies of the chats, and the tidy setting written down
    await call('storage/copies', { on: true }, 'PATCH');
    await settled((v) => v.count >= 1 && !v.waiting);
    out.copies = (({ count, messages, waiting }) => ({ count, messages, waiting }))(await call('storage/copies'));
    made.tickUpkeep();
    out.auto = loadConfig().storage?.auto;
    assert.equal(out.auto, false, 'written down, so that an older ACVX does not take silence for a yes');
    // the note of phone access in the form this code writes it, with what each program is
    const relay = join(process.env.LOCALAPPDATA, 'ACVX', 'relay');
    mkdirSync(relay, { recursive: true });
    writeFileSync(join(relay, 'relay.json'), JSON.stringify({ enabled: false, relay: { id: 'x', script: 'relay.mjs' }, tunnel: { id: 'y' } }));
    out.ids = { chat: chat.id, held: held.id, cut: cut.id };
    out.files = Object.fromEntries(Object.values(out.ids).map((id) => [id, lines(id)]));
    out.copyTree = tree(join(hub, 'chat-copies'));
    out.accounts = rights(loadConfig());
    console.log(JSON.stringify(out));
    process.exit(0); // as if ended: the turn is not finished, nothing is closed
  }
  const was = JSON.parse(readFileSync(process.env.ROLLBACK_STATE, 'utf8'));
  const c = loadConfig();
  if (stage === 'B') {
    // nothing runs again by itself
    assert.deepEqual(await recoverInterrupted(c), [], 'the older ACVX runs nothing again by itself');
    out.ask = chats.loadChat(c, was.ids.cut).interrupted?.ask ?? null;
    assert.ok(out.ask, 'the cut-off turn waits for you, with a reason');
    assert.equal(calls.length, 0);
    assert.equal(sha(join(cwd, 'don-hang.txt')), was.cutFile, 'what the failed command wrote was not written again');
    assert.equal(storageSettings(c).auto, false, 'the older ACVX does not tidy by itself');
    assert.equal(rights(c), was.accounts, 'accounts and their permissions are as they were');
    for (const id of Object.values(was.ids)) assert.ok(lines(id).startsWith(was.files[id]), `chat ${id}: what was written is there, byte for byte`);
    const view = await call(`chats/${was.ids.chat}`);
    assert.deepEqual([view.chat.title, view.chat.permission], ['Chat thường', 'edits']);
    out.heldPermission = (await call(`chats/${was.ids.held}`)).chat.permission ?? null; // the older one does not know the limit
    // undo of a turn this code ran: the old bytes
    await call(`chats/${was.ids.chat}/checkpoints/${view.chat.checkpoints.at(-1).id}/undo`, {});
    assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8'), 'gốc\n', 'undo under the older ACVX');
    // and it goes on working
    await call(`chats/${was.ids.chat}/send`, { text: 'tiếp ở bản cũ' });
    assert.equal((await call(`chats/${was.ids.chat}`)).transcript.at(-1).text, 'xong B');
    // phone access: the note reads, and nothing is started
    const tunnel = (await call('remote')).tunnel;
    assert.deepEqual([tunnel.enabled, tunnel.running], [false, false]);
    // the copies are not touched by a version that does not know them; one that does copies the turn above at once, and what it leaves is whole
    if (existsSync(join(src, 'src', 'chat-copies.mjs'))) {
      await settled((v) => !v.waiting);
      const r = await call(`storage/copies/${was.ids.chat}/check`, {});
      assert.deepEqual([r.bad, r.differs], [0, 0], 'the copy the older one goes on with is whole, and is what the chat says');
    } else assert.deepEqual(tree(join(hub, 'chat-copies')), was.copyTree, 'the copies are as they were');
    // a turn in the limited chat: it runs with what the accounts have, and the limit is not lost from the chat
    await call(`chats/${was.ids.held}/send`, { text: 'một lượt ở bản cũ' });
    out.limitKept = chats.loadChat(c, was.ids.held).overrides?.ceiling ?? null;
    assert.equal(out.limitKept, 'plan');
  } else {
    assert.deepEqual(await recoverInterrupted(c), []);
    assert.ok(chats.loadChat(c, was.ids.cut).interrupted?.ask, 'still a question');
    assert.equal((await call(`chats/${was.ids.held}`)).chat.permission, 'plan', 'the limit holds again');
    const told = (await call(`chats/${was.ids.chat}`)).transcript.map((e) => e.text);
    assert.ok(told.includes('tiếp ở bản cũ') && told.includes('xong B'));
    await settled((v) => !v.waiting && !v.unsure);
    const v = await call('storage/copies');
    out.copies = { count: v.count, messages: v.messages, waiting: v.waiting, look: v.chats.length };
    assert.equal(v.waiting, 0, 'what the older one added is copied too');
    for (const id of [was.ids.chat, was.ids.held]) {
      const r = await call(`storage/copies/${id}/check`, {});
      assert.deepEqual([r.bad, r.differs], [0, 0], `copy of ${id} is whole, and is what the chat says now`);
    }
    assert.equal(loadConfig().storage?.auto, false);
  }
  console.log(JSON.stringify(out));
  server.closeAllConnections(); server.close();
  process.exit(0);
}

if (process.argv[2] === '--case') {
  const [, , , old, root] = process.argv;
  const load = (src) => import(pathToFileURL(join(src, 'src', 'checkpoint.mjs')).href);
  const [now, was] = [await load(here), await load(old)];
  const dir = mkdtempSync(join(root, 'hai '));
  if (process.platform === 'win32') try { execFileSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fsutil.exe'), ['file', 'setCaseSensitiveInfo', dir, 'enable'], { stdio: 'ignore' }); } catch { /* asked below */ }
  const [big, small] = [join(dir, 'App'), join(dir, 'app')];
  mkdirSync(big);
  try { mkdirSync(small); } catch { console.log(JSON.stringify({ skipped: 'this disk takes App and app for one folder' })); process.exit(0); }
  const cfg = { hub: join(root, 'hub-hai') };
  mkdirSync(cfg.hub);
  const put = (d, text) => writeFileSync(join(d, 'a.txt'), text);
  const read = (d) => readFileSync(join(d, 'a.txt'), 'utf8');
  /** The objects a store holds: git only adds to them, so "nothing lost" is "every one is still there". */
  const held = (store) => new Set(Object.entries(tree(join(store, 'objects'))).map(([n, h]) => `${n}:${h}`));
  const tryIt = async (f) => { try { return await f(); } catch (e) { return { error: String(e.message).split('\n')[0] }; } };

  // this code: a store each, two points each
  const at = {};
  for (const d of [big, small]) { put(d, `${basename(d)} trước`); at[d] = [await now.snapshot(cfg, d)]; put(d, `${basename(d)} sau`); at[d].push(await now.snapshot(cfg, d)); }
  const stores = { App: now.repoFor(cfg, big), app: now.repoFor(cfg, small) };
  assert.notEqual(stores.App, stores.app, 'a store each under this code');
  const before = { App: held(stores.App), app: held(stores.app) };
  // the older one: one store for both, the one of the folder that was there first
  const shared = was.repoFor(cfg, big) === was.repoFor(cfg, small);
  const u1 = await tryIt(() => was.undo(cfg, big, ...at[big]));
  assert.deepEqual([u1.restored, read(big), read(small)], [['a.txt'], 'App trước', 'app sau'], 'undo of App under the older one leaves app alone');
  const u2 = await tryIt(() => was.undo(cfg, small, ...at[small])); // its points are not in the store the older one looks in
  if (shared) assert.equal(read(small), 'app sau', 'nothing of App is written into app');
  else assert.deepEqual([u2.restored, read(small), read(big)], [['a.txt'], 'app trước', 'App trước'], 'an older one with a store each undoes app with its own points');
  put(small, 'app ở bản cũ');
  await was.snapshot(cfg, small); // with one store for both it goes into the one of App
  const after = { App: held(stores.App), app: held(stores.app) };
  const lost = [...before.App].filter((x) => !after.App.has(x)).length + [...before.app].filter((x) => !after.app.has(x)).length;
  assert.equal(lost, 0, 'no undo point of either is lost under the older one');
  // this code again
  put(big, 'App sau'); put(small, 'app sau');
  const b2 = await tryIt(() => now.undo(cfg, small, ...at[small]));
  assert.deepEqual([b2.restored, read(small)], [['a.txt'], 'app trước'], 'app still has its own points');
  const b1 = await tryIt(() => now.undo(cfg, big, ...at[big]));
  assert.equal(read(big), b1.error ? 'App sau' : 'App trước', 'App is either undone or left as it is, never half');
  console.log(JSON.stringify({ oneStoreForBothUnderOlder: shared, olderUndo: { App: 'done', app: u2.error ?? 'done' }, pointsLost: lost, undoAgainHere: { app: 'done', App: b1.error ? `refused: ${b1.error.slice(0, 60)}` : 'done' } }));
  process.exit(0);
}

const strict = process.argv.includes('--strict');
const tag = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'v2.0.0';
const { makeSandbox } = await import('../test/helpers.mjs');
const { root, env } = makeSandbox();
const old = join(root, 'old');
const cwd = join(root, 'du-an');
mkdirSync(old); mkdirSync(cwd);
execFileSync('tar', ['-xf', '-', '-C', '.'], { cwd: old, input: execFileSync('git', ['archive', tag], { cwd: here, maxBuffer: 1e9 }) });
const state = join(root, 'state.json');
const run = (args, file = fileURLToPath(import.meta.url), timeout = 120_000) => new Promise((done) => {
  const p = spawn(process.execPath, ['--no-warnings', file, ...args], { env: { ...env, LOCALAPPDATA: join(root, 'local'), ROLLBACK_STATE: state }, timeout });
  let o = ''; let e = '';
  p.stdout.on('data', (d) => { o += d; });
  p.stderr.on('data', (d) => { e += d; });
  p.on('close', (status) => done({ status, out: o.trim().split('\n').at(-1), err: e.trim() }));
});
let failed = false;
const said = (name, r) => {
  if (r.status !== 0) { failed = true; console.log(`${name}: FAILED\n${r.err.split('\n').slice(0, 14).join('\n')}`); return null; }
  const { files, copyTree, accounts, ...short } = JSON.parse(r.out);
  console.log(`${name}: ok ${JSON.stringify({ ...short, ...(copyTree ? { copyFiles: Object.keys(copyTree).length } : {}) })}`);
  return r.out;
};
const got = {};
for (const [name, src] of [['A', here], ['B', old], ['C', here]]) {
  const out = said(`${tag} ${name}`, await run(['--stage', name, src, cwd]));
  if (!out) break;
  got[name] = JSON.parse(out);
  if (name === 'A') writeFileSync(state, out);
}
const both = said(`${tag} App/app`, await run(['--case', old, root]));
got.case = both ? JSON.parse(both) : null;
// two at a time: each of them is many short processes
const more = ['tidy', 'import', 'move', 'update', 'both'];
await Promise.all([0, 1].map(async () => {
  while (more.length) {
    const name = more.shift();
    const at = join(root, `case-${name}`);
    mkdirSync(at);
    const out = said(`${tag} ${name}`, await run([name, old, at], join(here, 'tools', 'rollback-cases.mjs'), 600_000));
    got[name] = out ? JSON.parse(out) : null;
  }
}));
rmSync(root, { recursive: true, force: true, maxRetries: 5 });

// four answers, each by what was measured above
const works = [];
if (got.case && !got.case.skipped) {
  if (got.case.olderUndo.app !== 'done') works.push(`under ${tag}, undo in "app" is refused: its points are in a store the older one does not look in`);
  if (got.case.undoAgainHere.App !== 'done') works.push('back on this code, undo in "App" is refused: the older one wrote points of "app" into its store');
}
if (got.update?.stillAtWork.twoAtOnce) works.push(`${tag}, started while an npm of this code is still at work, starts its own beside it (it knows no lock); the program afterwards says: ${got.update.stillAtWork.programAfter}`);
const refused = got.both ? got.both.thisCode.pointsRefused + got.both.older.pointsRefused : 0;
if (refused) works.push(`both at work in one project at the same time: ${refused} of ${got.both.chat.written} turns got no undo point, because the two have no lock in common; no point was wrong or lost`);
const held = got.B ? got.B.heldPermission : undefined;
const cleared = Object.entries(got.tidy ?? {}).filter(([k, v]) => k.endsWith(', older') && v.startsWith('store cleared')).map(([k]) => k.slice(0, -7));
console.log(`\nDATA_INTACT: ${failed ? 'NO (see FAILED above)' : cleared.length ? `AT RISK: what was tried can be read again, but undo points can be lost:\n  - with storage.${cleared.join(' or storage.auto ')}, ${tag} clears the whole store of undo points of a project nobody used for the days of the setting. That is how it tidies. This code keeps such a store until you say so, and writes storage.auto: false down where nothing is written.` : 'yes, in what was tried'}`);
console.log(`FUNCTIONAL_COMPATIBILITY: ${failed ? 'not judged' : works.length ? `DEGRADED\n  - ${works.join('\n  - ')}` : got.case?.skipped ? `yes for one project; App/app not tried (${got.case.skipped})` : 'yes, in what was tried'}`);
console.log(`PERMISSION_COMPATIBILITY: ${held === undefined ? 'not judged' : held === 'plan' ? 'yes' : `NO: a chat this code holds to looking ("plan") runs under ${tag} with what its accounts have (the older one shows "${held}"); the limit is still written in the chat and holds again on this code`}`);
console.log(`NOT_VERIFIED (not tried by this tool):
  - an import, a move or an update that ${tag} itself was in when it ended: it keeps no journal of the first two
  - a move cut off here within its renames and then made to a third folder under ${tag}
  - both at work at the same time on anything but undo points, one chat and the daily round
  - a real agent, a real account, the real npm`);
const short = [failed || cleared.length ? 'data' : null, failed || works.length || !got.case || got.case.skipped ? 'function' : null, held !== 'plan' ? 'permissions' : null].filter(Boolean);
console.log(`READABLE_AGAIN: ${failed ? 'NO' : 'yes'}\nSAFE_WAY_BACK: ${short.length ? `NO (${short.join(', ')})` : 'yes, in what was tried'}`);
process.exitCode = failed || (strict && short.length) ? 1 : 0;
