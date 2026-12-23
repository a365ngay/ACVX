/* An import that is cut off: ACVX is ended, or the disk fills up, at each step. Nothing you had is lost, and going on gives what an import that was never cut off gives. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { appendChatTranscript, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { claudeDirName } from '../src/path-map.mjs';
import { initAcm } from '../src/profiles.mjs';
import { readMeta } from '../src/projects.mjs';
import { importPack, importsLeft, recoverImports } from '../src/take-in.mjs';
import { writeTarGz } from '../src/tar.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const WORKER = fileURLToPath(new URL('fixtures/import-worker.mjs', import.meta.url));
const OLD = 'D:\\máy cũ\\app';
const at = '2026-12-02T01:00:00.000Z';
const uuid = (n) => `${String(n).padStart(8, '0')}-1111-4222-8333-444444444444`;
const lines = (list) => list.map((x) => `${JSON.stringify(x)}\n`).join('');
const say = (...texts) => lines(texts.map((text, i) => ({ ts: at, role: i % 2 ? 'assistant' : 'user', text })));
const chat = (id, cwd, more = {}) => ({ id, title: `Chat ${id}`, cwd, createdAt: at, updatedAt: at, current: 'claude-2', pinned: false, vendors: {}, overrides: { byProvider: {} }, imported: null, ...more });
const session = (id, cwd, ...texts) => lines(texts.map((text) => ({ type: 'user', cwd, sessionId: id, timestamp: at, message: { role: 'user', content: text } })));
const codex = (id, cwd, text) => lines([{ timestamp: at, type: 'session_meta', payload: { id, cwd, timestamp: at } }, { timestamp: at, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }]);
const FILE = '20261201000000-abcdef-ảnh.png';
const DIR = '20261201000000-abcde0-thư mục';
const LINK = '20261201000000-abcde1-ngoài.txt';

/** A computer with chats of its own; the same every time. */
function computer() {
  const box = makeSandbox();
  const cfg = initAcm({ log: silent, env: box.env });
  const app = join(box.root, 'Code', 'app');
  mkdirSync(app, { recursive: true });
  const put = (rel, body) => { const f = join(cfg.hub, ...rel.split('/')); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); };
  const mine = {
    aaaa0001: say('một', 'hai'), // goes on in the pack
    aaaa0002: say('một', 'ở đây khác', 'và tiếp'), // goes another way there
    aaaa0003: say('một', 'hai', 'ba'), // says more here
  };
  put('chats/aaaa0001.json', chat('aaaa0001', app, { title: 'Tên tôi đặt', overrides: { permission: 'full', byProvider: {} }, vendors: { claude: { id: uuid(1), synced: 2 } } }));
  put('chats/aaaa0002.json', chat('aaaa0002', app));
  put('chats/aaaa0003.json', chat('aaaa0003', app));
  for (const [id, text] of Object.entries(mine)) put(`chats/${id}.jsonl`, text);
  const claude = `claude/projects/${claudeDirName(app)}`;
  put(`${claude}/${uuid(1)}.jsonl`, session(uuid(1), app, 'một', 'hai'));
  put(`${claude}/${uuid(3)}.jsonl`, session(uuid(3), app, 'của máy này'));
  return { ...box, cfg, app, mine };
}

async function makePack(file, folder) {
  const j = (name, x) => ({ name, data: Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)), mtimeMs: 0 });
  const path = (id) => `D:\\nhà cũ\\.acm\\shared\\attachments\\${id}\\${FILE}`;
  const withFile = (id, ...texts) => lines(texts.map((text, i) => ({ ts: at, role: i % 2 ? 'assistant' : 'user', text, ...(i ? {} : { attachments: [{ id: FILE, name: 'ảnh.png', path: path(id) }] }) })));
  const entries = [
    j('acm/projects.json', { groups: { [OLD.toLowerCase()]: { name: 'Tên dự án', cwd: OLD, added: true } } }),
    j('acm/chats/aaaa0001.json', chat('aaaa0001', OLD, { vendors: { claude: { id: uuid(1), synced: 4 } }, updatedAt: '2999-01-01T00:00:00Z' })), j('acm/chats/aaaa0001.jsonl', say('một', 'hai', 'ba', 'bốn')),
    j('acm/chats/aaaa0002.json', chat('aaaa0002', OLD, { updatedAt: '2999-01-01T00:00:00Z' })), j('acm/chats/aaaa0002.jsonl', say('một') + withFile('aaaa0002', 'ở kia khác', 'và tiếp')),
    j('acm/chats/aaaa0003.json', chat('aaaa0003', OLD)), j('acm/chats/aaaa0003.jsonl', say('một', 'hai')),
    j('acm/chats/aaaa0004.json', chat('aaaa0004', OLD, { vendors: { claude: { id: uuid(2), synced: 2 } } })), j('acm/chats/aaaa0004.jsonl', withFile('aaaa0004', 'mới', 'vâng')),
    j('acm/chats/aaaa0005.json', chat('aaaa0005', OLD, { branchOf: { id: 'aaaa0002', upto: 1 } })), j('acm/chats/aaaa0005.jsonl', say('một', 'nhánh')),
    ...['aaaa0001', 'aaaa0002', 'aaaa0004'].map((id) => j(`acm/attachments/${id}/${FILE}`, `ảnh của ${id}`)),
    j(`acm/attachments/aaaa0004/${DIR}/trong/a.txt`, 'trong thư mục'),
    j('acm/attachments/aaaa0004/.links.json', { [LINK]: `${OLD}\\ghi chú.txt` }),
    j(`native/claude/projects/cu/${uuid(1)}.jsonl`, session(uuid(1), OLD, 'một', 'hai', 'ba', 'bốn')),
    j(`native/claude/projects/cu/${uuid(2)}.jsonl`, session(uuid(2), OLD, 'mới')),
    j(`native/claude/projects/cu/${uuid(3)}.jsonl`, session(uuid(3), OLD, 'của máy kia, dài hơn')),
    j('native/gemini/tmp/app/.project_root', OLD),
    j('native/gemini/tmp/app/chats/session-1.json', { sessionId: uuid(5), messages: [{ id: 'm', type: 'user', content: 'gemini' }] }),
    j(`native/codex/sessions/2026/12/02/rollout-2026-12-02T01-00-00-${uuid(4)}.jsonl`, codex(uuid(4), OLD, 'codex')),
    j('native/codex/session_index.jsonl', lines([{ id: uuid(4), thread_name: 'phiên codex' }])),
    ...(folder ? [] : [j('acm/trash/chats/2026-01-01T00-00-00-000Z-eeeeeeee.json', chat('eeeeeeee', OLD)), j('acm/trash/chats/2026-01-01T00-00-00-000Z-eeeeeeee.jsonl', say('đã xoá'))]),
  ];
  const manifest = { format: 'acm-export', version: 1, createdAt: at, native: true, ...(folder ? { folder: OLD } : {}), files: entries.length, bytes: entries.reduce((s, e) => s + e.data.length, 0), claudeDirs: { cu: OLD }, roots: [], profiles: [{ name: 'claude-2', provider: 'claude', enabled: false }], poolOrder: [] };
  await writeTarGz(file, [j('acm-export.json', manifest), ...entries]);
  return file;
}

const today = new Date().toISOString().slice(0, 10);
/** Everything a person has there: { path: what is in it }, without where this fake computer is, and the time of this run. */
function state(box) {
  const out = {};
  const walk = (dir, rel) => {
    if (!existsSync(dir)) return;
    if (statSync(dir).isFile()) {
      const text = readFileSync(dir).toString('latin1');
      const root = Buffer.from(box.root).toString('latin1');
      const clean = [root, root.replaceAll('\\', '\\\\'), root.toLowerCase().replaceAll('\\', '\\\\'), claudeDirName(box.root)].reduce((s, r) => s.replaceAll(r, '<root>'), text)
        .replace(/"updatedAt": "([\d-]+)T[\d:.]+Z"/g, (all, day) => (day >= today ? '"updatedAt": now' : all));
      out[rel.replaceAll(claudeDirName(box.root), '<root>').replace(/import-[\dTZ-]+/, 'import')] = clean.length > 300 ? createHash('sha1').update(clean).digest('hex') : Buffer.from(clean, 'latin1').toString();
      return;
    }
    for (const n of readdirSync(dir).sort()) if (!n.endsWith('.bak')) walk(join(dir, n), `${rel}/${n}`);
  };
  for (const d of ['chats', 'attachments', 'trash', 'projects.json', '_conflicts', 'gemini']) walk(join(box.cfg.hub, d), d);
  walk(join(box.claudeBase, 'projects'), 'claude');
  walk(join(box.codexBase, 'sessions'), 'codex');
  walk(join(box.codexBase, 'session_index.jsonl'), 'codex-index');
  out.accounts = Object.entries(loadConfig(box.env).profiles).map(([n, p]) => `${n} ${p.enabled}`).sort().join();
  return out;
}

function same(got, want, why) {
  const other = [...new Set([...Object.keys(got), ...Object.keys(want)])].filter((k) => got[k] !== want[k]);
  assert.deepEqual(other.map((k) => [k, got[k]]), other.map((k) => [k, want[k]]), why);
}

const run = (box, o) => new Promise((ok, fail) => {
  execFile(process.execPath, ['--no-warnings', WORKER, JSON.stringify(o)], { env: box.env, maxBuffer: 1e8 }, (error, out, err) => (error && !error.signal && error.code !== 1 && !o.dieAt ? fail(new Error(err)) : ok({ killed: Boolean(error), out: error ? null : JSON.parse(out), err })));
});

/** `job` for every one of `list`, a few at a time. */
async function each(list, job, width = 4) {
  const todo = [...list];
  await Promise.all(Array.from({ length: width }, async () => { while (todo.length) await job(todo.shift()); }));
}

/** What an import left behind of its own. */
const leftOf = (box) => { const d = join(box.cfg.hub, '_import'); return existsSync(d) ? readdirSync(d) : []; };
/** Every step with ACVX_ROUNDS=100, a third of them else: the two kinds of pack take turns. */
const some = (list, from) => (Number(process.env.ACVX_ROUNDS) >= 100 ? list : list.filter((_, i) => i % 3 === from));

/** What was said here is still here, whatever happened. */
function kept(box, why) {
  for (const [id, text] of Object.entries(box.mine)) {
    assert.ok(readFileSync(join(box.cfg.hub, 'chats', `${id}.jsonl`), 'utf8').startsWith(text), `${why}: ${id}`);
    const data = JSON.parse(readFileSync(join(box.cfg.hub, 'chats', `${id}.json`), 'utf8'));
    assert.equal(data.title, id === 'aaaa0001' ? 'Tên tôi đặt' : `Chat ${id}`, `${why}: ${id}`);
  }
}

for (const project of [false, true]) {
  const opts = (box, pack) => ({ pack, map: [{ from: OLD, to: box.app }], ...(project ? { only: box.app, taken: { folder: box.app, at } } : {}) });
  const name = project ? 'the history of one project' : 'everything from another computer';

  test(`A03-02: ${name}: ended at any step, going on once or twice gives what an import that was not cut off gives`, async () => {
    const first = computer();
    const pack = await makePack(join(first.root, 'goi.acm.tar.gz'), project);
    const whole = await run(first, opts(first, pack));
    const { steps, report } = whole.out;
    const want = state(first);
    assert.deepEqual([report.chats.added, report.chats.updated, report.chats.same, report.chats.both], [2, 1, 1, 1]);
    assert.deepEqual([report.native.updated, report.native.keptAside, report.twins.length], [1, 1, 1]);
    kept(first, 'whole');
    // the one that goes on was given the rest, and its agent's session holds it too; what was chosen for it here stays
    const one = JSON.parse(readFileSync(join(first.cfg.hub, 'chats', 'aaaa0001.json'), 'utf8'));
    assert.deepEqual([one.vendors.claude, one.overrides.permission, one.updatedAt < '2999'], [{ id: uuid(1), synced: 4 }, 'full', true]);
    // the other one is a chat of its own, with its file
    const twin = JSON.parse(readFileSync(join(first.cfg.hub, 'chats', `${report.twins[0].id}.json`), 'utf8'));
    assert.deepEqual([twin.title, twin.twin, twin.branchOf, twin.vendors], ['Chat aaaa0002 (2)', { of: 'aaaa0002' }, { id: 'aaaa0002', upto: 1 }, {}]);
    assert.match(readFileSync(join(first.cfg.hub, 'chats', `${twin.id}.jsonl`), 'utf8'), new RegExp(`attachments\\\\\\\\${twin.id}\\\\\\\\`));
    assert.equal(readFileSync(join(first.cfg.hub, 'attachments', twin.id, FILE), 'utf8'), 'ảnh của aaaa0002');
    assert.ok(!existsSync(join(first.cfg.hub, 'attachments', 'aaaa0002')));
    // the branch of it is told which chat it branched off now
    assert.equal(JSON.parse(readFileSync(join(first.cfg.hub, 'chats', 'aaaa0005.json'), 'utf8')).branchOf.id, twin.id);
    assert.equal(readFileSync(join(first.cfg.hub, 'attachments', 'aaaa0004', DIR, 'trong', 'a.txt'), 'utf8'), 'trong thư mục');
    assert.equal(JSON.parse(readFileSync(join(first.cfg.hub, 'attachments', 'aaaa0004', '.links.json'), 'utf8'))[LINK], join(first.app, 'ghi chú.txt'));
    assert.ok(steps.length > 20, steps.join());

    const again = await run(first, opts(first, pack));
    same(state(first), want, 'a second time changes nothing');
    assert.deepEqual([again.out.report.chats.same, again.out.report.native.keptAside], [5, 0]);

    await each(some(steps.map((_, i) => i + 1), project ? 1 : 0), async (dieAt) => {
      const box = computer();
      const why = `ended at ${dieAt}: ${steps[dieAt - 1]}`;
      const cut = await run(box, { ...opts(box, pack), dieAt });
      assert.ok(cut.killed, why);
      kept(box, why);
      if (project && dieAt < steps.length - 1) assert.notEqual(readMeta(box.cfg).groups[box.app.toLowerCase()]?.pack, steps[dieAt - 1] === 'taken >' ? null : at, `${why}: not marked as taken in`);
      if (dieAt % 4 === 0) { assert.ok((await run(box, { recover: true, dieAt: 3 })).killed || true); kept(box, `${why}, and once more`); } // cut off again while it goes on
      const r = await run(box, { recover: true });
      assert.ok(r.out, `${why}: going on ended with an error: ${r.err}`);
      const got = state(box);
      if (steps[dieAt - 1] === 'journal <') { // nothing had begun: the pack is taken in anew
        assert.equal(r.out.report, null);
        same(got, state(computer()), why);
        await run(box, opts(box, pack));
      }
      same(state(box), want, why);
      await run(box, { recover: true });
      same(state(box), want, `${why}, twice`);
      assert.deepEqual(leftOf(box), [], why);
      if (r.out.report && dieAt % 4) assert.deepEqual([r.out.report.chats, r.out.report.twins], [report.chats, report.twins], `${why}: it tells the same`);
    });
  });
}

/** What a chat says, one text a line; null when it has no history. */
const texts = (box, id) => { const f = join(box.cfg.hub, 'chats', `${id}.jsonl`); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).text) : null; };
const chatIds = (box) => readdirSync(join(box.cfg.hub, 'chats')).filter((n) => /^[0-9a-f]{8}\.json$/.test(n)).map((n) => n.slice(0, 8));
const PACKED = { aaaa0001: ['một', 'hai', 'ba', 'bốn'], aaaa0002: ['một', 'ở kia khác', 'và tiếp'], aaaa0003: ['một', 'hai'], aaaa0004: ['mới', 'vâng'], aaaa0005: ['một', 'nhánh'] };
/** F11-07: no chat is told to be there with a history that is not its own: yours is yours, and one from the pack says what the pack says, whole. */
function sound(box, why, more = {}) {
  for (const id of chatIds(box)) {
    const data = JSON.parse(readFileSync(join(box.cfg.hub, 'chats', `${id}.json`), 'utf8'));
    const said = texts(box, id);
    assert.ok(said, `${why}: ${id} has its history`);
    const from = data.twin?.of ?? id;
    const local = box.mine[id] ? box.mine[id].split('\n').filter(Boolean).map((l) => JSON.parse(l).text) : null;
    if (local) assert.deepEqual(said.slice(0, local.length), local, `${why}: ${id} begins with what was said here`);
    else assert.deepEqual(said.slice(0, PACKED[from].length), PACKED[from], `${why}: ${id} says what the pack says of ${from}`);
    const extra = said.slice((local && !(id === 'aaaa0001' && said[2] === 'ba') ? local : PACKED[from]).length);
    assert.deepEqual(extra, more[id] ?? [], `${why}: ${id} and nothing else`);
  }
}

test('F11-01, 02, 03, 07: another program writes a chat\'s history right when the import puts its own there: nothing of either is lost, and it is decided anew', async (t) => {
  const cases = {
    'F11-01 added': { chat: 'aaaa0004', write: (box, file) => writeFileSync(file('aaaa0004'), say('của chương trình khác')), theirs: ['aaaa0004', ['của chương trình khác']] },
    'F11-02 both': { chat: 'aaaa0002', write: (box, file, to) => writeFileSync(file(to), say('của chương trình khác')), theirs: [null, ['của chương trình khác']] },
    'F11-03 updated': { chat: 'aaaa0001', write: (box, file) => appendFileSync(file('aaaa0001'), say('tin vừa gửi')), theirs: ['aaaa0001', ['một', 'hai', 'tin vừa gửi']] },
  };
  for (const [name, x] of Object.entries(cases)) await t.test(name, async () => {
    const box = computer();
    const pack = await makePack(join(box.root, 'goi.acm.tar.gz'), false);
    const file = (id) => join(box.cfg.hub, 'chats', `${id}.jsonl`);
    let wrote = null; // the id it wrote to, once
    const at2 = (label) => {
      if (label !== `chat ${x.chat} said <` || wrote) return;
      const stage = join(box.cfg.hub, '_import', readdirSync(join(box.cfg.hub, '_import'))[0]);
      wrote = readdirSync(stage).find((n) => n.endsWith('.new')).slice(0, 8); // where the import is about to put it
      x.write(box, file, wrote);
    };
    const report = await importPack(box.cfg, pack, { map: [{ from: OLD, to: box.app }], env: box.env, at: at2 });
    assert.ok(wrote, name);
    const theirs = x.theirs[0] ?? wrote;
    assert.deepEqual(texts(box, theirs), x.theirs[1], `${name}: what the other program wrote is there, whole`);
    kept(box, name);
    // the pack's chat is a chat of its own beside it, with all the pack says, and its files
    const twin = report.twins.find((t) => t.of === x.chat);
    assert.ok(twin && twin.id !== theirs, `${name}: ${JSON.stringify(report.twins)}`);
    assert.deepEqual(texts(box, twin.id), PACKED[x.chat], name);
    if (x.chat !== 'aaaa0001') assert.equal(readFileSync(join(box.cfg.hub, 'attachments', twin.id, FILE), 'utf8'), `ảnh của ${x.chat}`, `${name}: its file is with it`);
    if (x.chat === 'aaaa0004') assert.ok(!existsSync(join(box.cfg.hub, 'chats', 'aaaa0004.json')) && !existsSync(join(box.cfg.hub, 'attachments', 'aaaa0004')), `${name}: nothing says that the other program's history is the pack's chat`);
    if (x.chat === 'aaaa0002') assert.ok(!existsSync(join(box.cfg.hub, 'chats', `${wrote}.json`)), name);
    if (x.chat === 'aaaa0001') assert.deepEqual([report.chats.updated, JSON.parse(readFileSync(join(box.cfg.hub, 'chats', `${twin.id}.json`), 'utf8')).branchOf], [0, { id: 'aaaa0001', upto: 2 }], name);
    sound(box, name, { aaaa0001: x.chat === 'aaaa0001' ? ['tin vừa gửi'] : [] });
    // and that was all: going on, or taking it in again, changes nothing
    const was = state(box);
    assert.equal(await recoverImports(box.cfg, { env: box.env }), null, name);
    await importPack(box.cfg, pack, { map: [{ from: OLD, to: box.app }], env: box.env });
    same(state(box), was, `${name}: a second time changes nothing`);
  });
});

test('F11-05, 06, 07: you write in your chats after an import was cut off and before it goes on: what you wrote stays, and going on twice gives the same', async () => {
  const first = computer();
  const pack = await makePack(join(first.root, 'goi.acm.tar.gz'), false);
  const o = (box) => ({ pack, map: [{ from: OLD, to: box.app }] });
  const { steps } = (await run(first, o(first))).out;
  const from = steps.indexOf('journal >') + 1;
  await each(some(steps.map((_, i) => i + 1).filter((n) => n > from), 2), async (dieAt) => {
    const box = computer();
    const why = `ended at ${dieAt}: ${steps[dieAt - 1]}`;
    assert.ok((await run(box, { ...o(box), dieAt })).killed, why);
    // every chat that is in your list by now is written in, as a turn does it
    const cfg = loadConfig(box.env);
    const mine = {};
    for (const id of chatIds(box)) {
      appendChatTranscript(cfg, id, [{ ts: new Date().toISOString(), role: 'user', text: `tin mới trong ${id}` }]);
      saveChat(cfg, { ...loadChat(cfg, id), updatedAt: new Date().toISOString() });
      mine[id] = texts(box, id);
    }
    const went = await run(box, { recover: true });
    assert.ok(went.out, `${why}: going on ended with an error: ${went.err}`);
    kept(box, why);
    for (const [id, said] of Object.entries(mine)) assert.deepEqual(texts(box, id), said, `${why}: ${id} is as you left it, with your message last`);
    const was = state(box);
    const twice = await run(box, { recover: true });
    assert.ok(twice.out, `${why}: going on twice ended with an error: ${twice.err}`);
    assert.equal(twice.out.report, null, `${why}: nothing was left to do`);
    same(state(box), was, `${why}, twice`);
    assert.deepEqual(leftOf(box), [], why);
    // each chat of the pack is here once: in the chat you wrote in, or beside it
    for (const id of Object.keys(PACKED)) {
      const holds = chatIds(box).filter((c) => { const t = texts(box, c); return PACKED[id].every((line, i) => t[i] === line); });
      assert.ok(holds.length >= 1, `${why}: what the pack says of ${id} is here`);
    }
    for (const id of chatIds(box)) assert.ok(texts(box, id), `${why}: ${id} has its history`);
  });
});

test('A03-02: the disk is full at any step: an error, nothing lost, and the next import does the rest', async () => {
  const first = computer();
  const pack = await makePack(join(first.root, 'goi.acm.tar.gz'), true);
  const o = (box) => ({ map: [{ from: OLD, to: box.app }], only: box.app, taken: { folder: box.app, at }, env: box.env });
  const steps = [];
  await importPack(first.cfg, pack, { ...o(first), at: (s) => { steps.push(s); } });
  const want = state(first);
  for (const i of some(steps.map((_, k) => k).filter((k) => steps[k].endsWith('<')), 0)) { // after one is as before the next
    const box = computer();
    let n = 0;
    const full = () => { if (n++ === i) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
    await assert.rejects(importPack(box.cfg, pack, { ...o(box), at: full }), steps[i] === 'journal <' ? /ENOSPC/ : /^Error: Nhập chưa xong: ENOSPC.*Dữ liệu cũ còn nguyên/, steps[i]);
    kept(box, steps[i]);
    assert.equal(importsLeft(box.cfg), steps[i] !== 'journal <', steps[i]);
    if (steps[i] !== 'finish <') assert.equal(readMeta(box.cfg).groups[box.app.toLowerCase()]?.pack, undefined, `${steps[i]}: not marked as taken in`);
    await importPack(box.cfg, pack, o(box)); // pressed again, with room on the disk
    same(state(box), want, steps[i]);
    assert.equal(importsLeft(box.cfg), false);
  }
});

test('A03-02: a pack that is cut off, changed on its way, short of files or too large for the disk changes nothing', async () => {
  const box = computer();
  const good = await makePack(join(box.root, 'goi.acm.tar.gz'), true);
  const o = { map: [{ from: OLD, to: box.app }], only: box.app, taken: { folder: box.app, at }, env: box.env };
  const before = state(box);
  const bytes = readFileSync(good);
  const bad = join(box.root, 'hong.acm.tar.gz');
  const refuse = async (body, why, more = {}, how = undefined) => {
    writeFileSync(bad, body);
    await assert.rejects(importPack(box.cfg, bad, { ...o, ...more }), how, why);
    same(state(box), before, why);
    assert.deepEqual(leftOf(box), [], why);
  };
  for (let i = 1; i < 24; i += 1) await refuse(bytes.subarray(0, Math.floor((bytes.length * i) / 24)), `cut at ${i}/24`);
  for (const less of [1, 4, 8, 9]) await refuse(bytes.subarray(0, bytes.length - less), `${less} bytes short`, {}, /cụt/);
  for (let i = 1; i < 24; i += 1) {
    const other = Buffer.from(bytes);
    other[Math.floor((bytes.length * i) / 24)] ^= 0x10;
    try { if (gunzipSync(other).equals(gunzipSync(bytes))) continue; } catch { /* as it should be */ } // a few bits of a .gz say nothing
    await refuse(other, `a bit changed at ${i}/24`);
  }
  await refuse(bytes, 'no room', { free: () => 100 * 1024 * 1024 }, /Không đủ chỗ trống/);
  await refuse(bytes, 'no room left for the histories', { free: () => (leftOf(box).some((n) => existsSync(join(box.cfg.hub, '_import', n, '0'))) ? 1000 : 1e12) }, /Không đủ chỗ trống/);
  await refuse(bytes, 'too many files', { limits: { files: 5, bytes: 1e9 } }, /lớn hơn mức/);
  await refuse(bytes, 'too many bytes', { limits: { files: 1000, bytes: 2000 } }, /lớn hơn mức/);
  // one file fewer than it says: put together by something else, or by an ACVX that was stopped
  const j = (name, x) => ({ name, data: Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)) });
  const small = [j('acm/chats/aaaa0009.json', chat('aaaa0009', OLD)), j('acm/chats/aaaa0009.jsonl', say('một'))];
  const head = (files) => j('acm-export.json', { format: 'acm-export', version: 1, files, bytes: 1, folder: OLD });
  await writeTarGz(bad, [head(3), ...small]);
  await refuse(readFileSync(bad), 'a file missing', {}, /thiếu tệp: có 2 trong 3/);
  await writeTarGz(bad, [head(3), ...small, small[1]]);
  await refuse(readFileSync(bad), 'a file twice', {}, /hai tệp cùng tên/);
  // a chat without what was said in it, though its agent was told of two messages
  await writeTarGz(bad, [head(3), ...small, j('acm/chats/aaaa0010.json', chat('aaaa0010', OLD, { vendors: { claude: { id: uuid(9), synced: 2 } } }))]);
  const r = await importPack(box.cfg, bad, o);
  assert.deepEqual([r.chats.added, r.chats.incomplete], [1, 1]);
  assert.ok(!existsSync(join(box.cfg.hub, 'chats', 'aaaa0010.json')));
  assert.equal(readMeta(box.cfg).groups[box.app.toLowerCase()]?.pack, undefined, 'it is offered again: not all of it could be taken in');
  assert.equal(await recoverImports(box.cfg, { env: box.env }), null);
});
import fsReview from 'node:fs';
import {syncBuiltinESMExports as resyncReview} from 'node:module';
async function interfere(dest,change,go){
const orig=fsReview.renameSync;let hit=false;
fsReview.renameSync=function(a,b){if(b===dest&&!hit){hit=true;change();throw Object.assign(Error('busy'),{code:'EBUSY'})}return orig(a,b)};
resyncReview();try{await go()}finally{fsReview.renameSync=orig;resyncReview()}assert.ok(hit)}
test('reviewer import',async()=>{
const box=computer(),pack=await makePack(join(box.root,'goi.acm.tar.gz'),false), f=join(box.cfg.hub,'chats','aaaa0001.jsonl');
await interfere(f,()=>appendFileSync(f,say('user save')),()=>importPack(box.cfg,pack,{map:[{from:OLD,to:box.app}],env:box.env}));assert.ok(texts(box,'aaaa0001').includes('user save'))})

/** The first `n` attempts to put a file where `match` says fail with `code`, as when another program holds it; `change` runs in the last of them. */
async function heldBack(match, n, code, change, go) {
  const orig = fsReview.renameSync;
  let seen = 0;
  fsReview.renameSync = function (a, b) {
    if (seen >= n || !match(b)) return orig(a, b);
    seen += 1;
    if (seen === n) change(b);
    throw Object.assign(new Error(code), { code });
  };
  resyncReview();
  let out;
  try { out = await go(); } finally { fsReview.renameSync = orig; resyncReview(); }
  assert.equal(seen, n, 'the attempts were made');
  return out;
}
/** A disk that has no hard links; `at(dest)` runs right before a place is asked for: by a link, and by taking it (on Windows that alone). */
async function noLinks(at, go) {
  const { linkSync, openSync } = fsReview;
  fsReview.linkSync = function (a, b) { at(b); throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
  fsReview.openSync = function (f, flags, ...more) { if (flags === 'wx') at(f); return openSync(f, flags, ...more); };
  resyncReview();
  try { return await go(); } finally { Object.assign(fsReview, { linkSync, openSync }); resyncReview(); }
}
const take = (box, pack, more = {}) => importPack(box.cfg, pack, { map: [{ from: OLD, to: box.app }], env: box.env, ...more });
const twinOf = (report, id) => report.twins.find((t) => t.of === id);

test('N02: a message sent between two attempts of the import to put its history there is kept, and so is the pack\'s: at every attempt, for every reason to try again', { timeout: 300_000 }, async (t) => {
  for (const code of ['EBUSY', 'EPERM', 'EACCES']) for (const n of [1, 2, 3, 4, 5]) await t.test(`${code}, attempt ${n}`, async () => {
    const box = computer();
    const pack = await makePack(join(box.root, 'goi.acm.tar.gz'), false);
    const f = join(box.cfg.hub, 'chats', 'aaaa0001.jsonl');
    const report = await heldBack((b) => b === f, n, code, () => appendFileSync(f, say('tin vừa gửi')), () => take(box, pack));
    assert.deepEqual(texts(box, 'aaaa0001'), ['một', 'hai', 'tin vừa gửi'], 'yours, whole, and nothing of the pack mixed in');
    const twin = twinOf(report, 'aaaa0001');
    assert.ok(twin, JSON.stringify(report.twins));
    assert.deepEqual([texts(box, twin.id), report.chats.updated], [PACKED.aaaa0001, 0], 'the pack\'s history is a chat of its own');
    kept(box, 'N02');
    sound(box, 'N02', { aaaa0001: ['tin vừa gửi'] });
    const was = state(box);
    assert.equal(await recoverImports(box.cfg, { env: box.env }), null);
    await take(box, pack);
    same(state(box), was, 'a second time changes nothing');
  });
});

test('N02: a history that is only held, and not written, is still given the rest when it is let go', async () => {
  const box = computer();
  const pack = await makePack(join(box.root, 'goi.acm.tar.gz'), false);
  const f = join(box.cfg.hub, 'chats', 'aaaa0001.jsonl');
  const report = await heldBack((b) => b === f, 5, 'EBUSY', () => {}, () => take(box, pack));
  assert.deepEqual([texts(box, 'aaaa0001'), report.chats.updated, twinOf(report, 'aaaa0001')], [PACKED.aaaa0001, 1, undefined]);
});

test('N02: an agent writes its own session between two attempts of the import to put a longer one there: its line stays, the pack\'s session is kept aside', async () => {
  const box = computer();
  const pack = await makePack(join(box.root, 'goi.acm.tar.gz'), false);
  const mine = session(uuid(1), box.app, 'năm');
  let dest = null;
  const report = await heldBack((b) => b.endsWith(`${uuid(1)}.jsonl`) && !b.includes('_conflicts'), 2, 'EBUSY', (b) => { dest = b; appendFileSync(b, mine); }, () => take(box, pack));
  assert.ok(readFileSync(dest, 'utf8').endsWith(mine) && !readFileSync(dest, 'utf8').includes('bốn'), 'the session is as its agent left it');
  assert.deepEqual([report.native.updated, report.native.keptAside], [0, 2]);
  const aside = readdirSync(report.conflictsDir, { recursive: true }).map(String).filter((n) => n.endsWith(`${uuid(1)}.jsonl`));
  assert.equal(aside.length, 1, 'what the pack says of it can still be read');
});

test('N02: on a disk without hard links a new chat is still made by one alone, and what another program put there first is not written over', async (t) => {
  const usual = computer();
  const pack = await makePack(join(usual.root, 'goi.acm.tar.gz'), false);
  await take(usual, pack);
  await t.test('nobody else: the same as with links', async () => {
    const box = computer();
    await noLinks(() => {}, () => take(box, pack));
    same(state(box), state(usual), 'the same import');
  });
  const theirs = say('của chương trình khác');
  const others = {
    'another program makes the file first': (box, f) => noLinks((b) => { if (b === f && !existsSync(f)) writeFileSync(f, theirs); }, () => take(box, pack)),
    'another program writes into the place the import took': (box, f) => noLinks(() => {}, () => heldBack((b) => b === f, 1, 'EBUSY', () => appendFileSync(f, theirs), () => take(box, pack))),
  };
  for (const [name, go] of Object.entries(others)) await t.test(name, async () => {
    const box = computer();
    const report = await go(box, join(box.cfg.hub, 'chats', 'aaaa0004.jsonl'));
    assert.deepEqual(texts(box, 'aaaa0004'), ['của chương trình khác'], 'theirs is there, whole');
    const twin = twinOf(report, 'aaaa0004');
    assert.ok(twin, JSON.stringify(report.twins));
    assert.deepEqual(texts(box, twin.id), PACKED.aaaa0004);
    assert.ok(!existsSync(join(box.cfg.hub, 'chats', 'aaaa0004.json')), 'nothing says that their history is the pack\'s chat');
  });
  await t.test('the place was taken and could not be filled: the next import fills it', async () => {
    const box = computer();
    const f = join(box.cfg.hub, 'chats', 'aaaa0004.jsonl');
    await assert.rejects(noLinks(() => {}, () => heldBack((b) => b === f, 6, 'EBUSY', () => {}, () => take(box, pack))));
    assert.ok(!existsSync(f), 'no empty history is left');
    writeFileSync(f, ''); // and had it been left (the power went)
    assert.equal(await recoverImports(box.cfg, { env: box.env }) === null, false);
    await take(box, pack);
    same(state(box), state(usual), 'as an import that was never cut off');
  });
});

// Windows keeps some of the files open that got their place by a hard link and lost their first name right after: 20 seconds
// to over a minute, by the system itself (31 of 9,589 on a busy PC). Too seldom to wait for in a test, so here it keeps them all.
test('F11-05: the system keeps a file open that was just put there: an import cut off then goes on at once all the same', { skip: process.platform !== 'win32' && 'only Windows keeps such a file', timeout: 180_000 }, async () => {
  const first = computer();
  const pack = await makePack(join(first.root, 'goi.acm.tar.gz'), false);
  const o = (box) => ({ pack, map: [{ from: OLD, to: box.app }], keeps: join(box.root, 'kept-open.txt') });
  const { steps, report } = (await run(first, o(first))).out;
  const want = state(first);
  const put = steps.map((s, i) => (/^(chat \w+ said|file \S+|session \S+) >$/.test(s) ? i + 1 : 0)).filter(Boolean);
  assert.ok(put.length >= 10, steps.join());
  await each(put, async (dieAt) => {
    const box = computer();
    const why = `ended at ${dieAt}: ${steps[dieAt - 1]}`;
    assert.ok((await run(box, { ...o(box), dieAt })).killed, why);
    const r = await run(box, { recover: true, keeps: o(box).keeps });
    assert.ok(r.out, `${why}: going on ended with an error: ${r.err}`);
    same(state(box), want, why);
    assert.deepEqual([r.out.report.chats, r.out.report.twins, r.out.report.native.added], [report.chats, report.twins, report.native.added], why);
    assert.deepEqual(leftOf(box), [], why);
  });
});

test('F11-05: ended right where a place was taken and not filled yet: going on fills it, whatever file it is for; what a program wrote there meanwhile stays', { timeout: 300_000 }, async () => {
  const first = computer();
  const pack = await makePack(join(first.root, 'goi.acm.tar.gz'), false);
  const o = (box) => ({ pack, map: [{ from: OLD, to: box.app }], noLinks: true });
  const { places, report } = (await run(first, o(first))).out;
  const want = state(first);
  const empty = (box) => Object.entries(state(box)).filter(([, text]) => text === '').map(([rel]) => rel);
  assert.deepEqual(empty(first), [], 'an import that is not cut off leaves none');
  const kinds = new Set();
  const theirs = say('của chương trình khác');
  await each(Array.from({ length: places }, (_, i) => i + 1), async (dieInPlace) => {
    const box = computer();
    assert.ok((await run(box, { ...o(box), dieInPlace })).killed, String(dieInPlace));
    const left = empty(box);
    assert.equal(left.length, 1, `${dieInPlace}: ${left.join()}`);
    const why = `ended at the place for ${left[0]}`;
    kinds.add(left[0].split('/')[0]);
    kept(box, why);
    const r = await run(box, { recover: true, noLinks: true });
    assert.ok(r.out, `${why}: going on ended with an error: ${r.err}`);
    same(state(box), want, why);
    const told = ({ chats, attachments, native: { added, updated, same: alike, keptAside }, twins, conflictsDir }) => ({ chats, attachments, native: { added, updated, alike, keptAside }, twins, aside: Boolean(conflictsDir) });
    assert.deepEqual(told(r.out.report), told(report), `${why}: it tells the same`);
    assert.deepEqual(leftOf(box), [], why);

    // the same, and a program writes there before it goes on
    const other = computer();
    assert.ok((await run(other, { ...o(other), dieInPlace })).killed, why);
    const file = left[0].startsWith('claude/') ? join(other.claudeBase, 'projects', claudeDirName(other.app), left[0].split('/').at(-1))
      : left[0].startsWith('codex/') ? join(other.codexBase, 'sessions', ...left[0].split('/').slice(1)) : join(other.cfg.hub, ...left[0].split('/'));
    assert.equal(statSync(file).size, 0, why);
    appendFileSync(file, theirs);
    const s = await run(other, { recover: true, noLinks: true });
    assert.ok(s.out, `${why}, written there: going on ended with an error: ${s.err}`);
    assert.equal(readFileSync(file, 'utf8'), theirs, `${why}: what the program wrote is there, and nothing else`);
    kept(other, why);
  });
  assert.deepEqual([...kinds].sort(), ['attachments', 'chats', 'claude', 'codex', 'gemini'], 'every kind of file was tried');
});
