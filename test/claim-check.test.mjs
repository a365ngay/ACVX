// The claims of a turn from the server's side: shown and kept with the chat, in a log that shows edits, gone with a
// turn that is taken back, and the gate asks once and only when it may.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as run } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addRecord, canonical, verifyLog } from '../src/claim-log.mjs';
import { chatPaths, createChat, deleteChat, listTrash, loadChat, restoreChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { toolTracker } from '../src/tool-events.mjs';
import { CLAIM_STATES, CLAIM_WHYS, LOG_NOTES, LOG_WHYS } from '../src/web/public/claim-words.js';
import { messages } from '../src/web/public/i18n.js';
import { keepClaims } from '../src/web/claim-check.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const test = (name, fn) => run(name, { timeout: 60_000 }, fn);
const folder = () => mkdtempSync(join(tmpdir(), 'acm-claims-'));
const set = (claims) => { const c = loadConfig(); c.claims = { ...c.claims, ...claims }; saveConfig(c); };

/** A server whose agent does what `act` says: (turn number, tools, cwd) => its reply. */
async function serving(act, fn) {
  const asked = [];
  const { server } = createAcmServer({ spawnLogin() {}, ensure: async (_, b) => b, runTurn: async ({ prompt, cwd, onEvent, signal }) => {
    asked.push(prompt);
    const tools = toolTracker(onEvent);
    const text = await act(asked.length, tools, cwd, signal);
    onEvent({ type: 'text', text });
    return { ok: true, text, vendorSessionId: 'v', tokens: { input: 1, output: 1, total: 2 } };
  } });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = (await (await fetch(`${base}/`)).text()).match(/name="acm-token" content="([^"]+)"/)?.[1];
  const api = async (path, method = 'GET', body = undefined) => {
    const r = await fetch(`${base}/api/${path}`, { method, headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return r;
  };
  /** Sends and follows to the end: the events of the turn. */
  const send = async (id, text, more = {}) => {
    const r = await api(`chats/${id}/send`, 'POST', { text, ...more });
    const raw = await r.text();
    assert.equal(r.status, 200, raw);
    return raw.split('\n').filter((l) => l.startsWith('{') || l.startsWith('data: ')).map((l) => JSON.parse(l.replace(/^data: /, '')));
  };
  const quiet = async (id) => { for (let i = 0; i < 400; i += 1) { if (!(await (await api(`chats/${id}`)).json()).chat?.running) { await new Promise((ok) => { setTimeout(ok, 40); }); if (!(await (await api(`chats/${id}`)).json()).chat?.running) return; } await new Promise((ok) => { setTimeout(ok, 15); }); } assert.fail('never ends'); };
  try { await fn({ api, send, asked, quiet }); } finally { server.closeAllConnections?.(); await new Promise((ok) => { server.close(ok); }); }
}
const bash = (tools, id, command, how) => { tools.start(id, { name: 'Bash', detail: command, command }); tools.end(id, how); };

test('a claim with nothing behind it is told, kept with the chat and in its log; one with a run is backed', async () => {
  set({ on: true, gate: false });
  const cwd = folder();
  const { id } = createChat(cfg, { cwd });
  await serving((n, tools) => {
    if (n === 1) { tools.start('e', { name: 'Edit', detail: join(cwd, 'a.js') }); writeFileSync(join(cwd, 'a.js'), '1'); writeFileSync(join(cwd, 'khac.txt'), '1'); tools.end('e'); return 'Đã sửa `a.js` và `b.js`. Tất cả test đều đạt.'; }
    bash(tools, 't', 'npm test 2>&1 | tail -5', { text: '# tests 3\n# pass 3\n# fail 0\n' });
    return 'Tất cả test đều đạt.';
  }, async ({ api, send, asked }) => {
    const events = await send(id, 'sửa giúp');
    const got = events.find((e) => e.type === 'claims')?.claims;
    assert.deepEqual(got.claims.map((c) => [c.kind, c.state, c.why]), [['edit', 'backed', undefined], ['edit', 'unbacked', 'nofile'], ['tests', 'unbacked', 'notests']]);
    assert.deepEqual([got.quiet, got.unseen], [{ list: ['khac.txt'], n: 1 }, { list: ['khac.txt'], n: 1, by: 'other' }]);
    assert.ok(events.findIndex((e) => e.type === 'claims') < events.findIndex((e) => e.type === 'done'));
    await send(id, 'chạy test đi');
    const chat = loadChat(cfg, id);
    assert.deepEqual(chat.claims.map((x) => x.idx), [1, 3]);
    assert.deepEqual([chat.claims[1].claims[0].state, chat.claims[1].claims[0].why], ['backed', 'counted']);
    assert.equal(asked.length, 2, 'the gate is off: nothing is asked by itself');
    assert.deepEqual(await (await api(`chats/${id}/claims`)).json(), { ok: true, n: 2, head: chat.claimLog.head });
  });
});

test('switched off, nothing is compared; the settings take only what they know', async () => {
  const { id } = createChat(cfg, { cwd: folder() });
  await serving(() => 'All tests pass.', async ({ api, send }) => {
    assert.equal((await api('token-saver', 'PUT', { claims: { on: false } })).status, 200);
    assert.deepEqual((await (await api('overview')).json()).claims, { on: false, gate: false });
    for (const bad of [{ on: 1 }, { other: true }, {}, null, 'x']) assert.equal((await api('token-saver', 'PUT', { claims: bad })).status, 400, JSON.stringify(bad));
    assert.equal((await send(id, 'x')).some((e) => e.type === 'claims'), false);
    assert.equal(loadChat(cfg, id).claims, undefined);
    assert.equal((await api('token-saver', 'PUT', { claims: { on: true } })).status, 200);
  });
});

test('the gate asks once, in your language, and not again about the answer', async () => {
  set({ on: true, gate: true });
  const { id } = createChat(cfg, { cwd: folder() });
  await serving(() => 'Tất cả test đều đạt.', async ({ send, asked, quiet }) => {
    await send(id, 'sửa lỗi này');
    await quiet(id);
    assert.equal(asked.length, 2);
    assert.match(asked[1], /\[ACVX tự hỏi lại\][\s\S]*“Tất cả test đều đạt\.”/);
    assert.deepEqual(loadChat(cfg, id).claims.map((x) => Boolean(x.proof)), [false, true]);
    await send(id, 'cảm ơn');
    await quiet(id);
    assert.equal(asked.length, 4, 'your next message may be asked about again');
  });
  const { id: open } = createChat(cfg, { cwd: folder() });
  await serving((n) => (n === 1 ? 'Tất cả test đều đạt.\n\n```acm-ask\n{"questions":[{"question":"Làm tiếp?","options":[{"label":"Có"},{"label":"Không"}]}]}\n```' : 'Tôi chưa chạy.'), async ({ send, asked, quiet }) => {
    await send(open, 'sửa');
    await quiet(open);
    assert.equal(asked.length, 1, 'it waits for your answer');
  });
  set({ gate: false });
});

test('a turn taken back takes its claims along; the log keeps them', async () => {
  const { id } = createChat(cfg, { cwd: folder() });
  await serving(() => 'All tests pass.', async ({ send, api }) => {
    await send(id, 'một');
    await send(id, 'hai');
    const entries = readFileSync(chatPaths(cfg, id).transcript, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    await send(id, 'hai, đã sửa', { rewind: { at: 2, ts: entries[2].ts } });
    assert.deepEqual(loadChat(cfg, id).claims.map((x) => x.idx), [1, 3]);
    assert.deepEqual((({ ok, n }) => ({ ok, n }))(await (await api(`chats/${id}/claims`)).json()), { ok: true, n: 3 });
  });
});

test('the log shows every way it can be changed', () => {
  const chat = createChat(cfg, { cwd: folder() });
  const file = chatPaths(cfg, chat.id).claims;
  assert.deepEqual(verifyLog(cfg, chat), { ok: true, n: 0 });
  for (let i = 0; i < 4; i += 1) chat.claimLog = addRecord(cfg, chat.id, { id: `t${i}`, claims: [{ kind: 'tests', state: 'unbacked', text: 'Tất cả test đạt' }] });
  const whole = readFileSync(file, 'utf8');
  assert.deepEqual(verifyLog(cfg, chat), { ok: true, n: 4, head: chat.claimLog.head });
  const lines = whole.trim().split('\n');
  const tried = (l) => { writeFileSync(file, l.map((x) => `${x}\n`).join('')); const r = verifyLog(cfg, chat); return [r.ok, r.why, r.line]; };
  assert.deepEqual(tried([lines[0], lines[1].replace('unbacked', 'backed'), ...lines.slice(2)]), [false, 'changed', 2]);
  assert.deepEqual(tried([lines[0], ...lines.slice(2)]), [false, 'order', 2]);
  assert.deepEqual(tried([lines[0], lines[2], lines[1], lines[3]]), [false, 'order', 2]);
  assert.deepEqual(tried(lines.slice(0, 3)), [false, 'cut', undefined]);
  assert.deepEqual(tried([lines[0], '{"x":1}', ...lines.slice(2)]), [false, 'unreadable', 2]);
  assert.deepEqual(tried([lines[0], lines[1].replace('{', '{ '), ...lines.slice(2)]), [false, 'changed', 2]);
  writeFileSync(file, '');
  for (let i = 0; i < 4; i += 1) addRecord(cfg, chat.id, { id: `giả ${i}` });
  assert.deepEqual((({ ok, why, line }) => [ok, why, line])(verifyLog(cfg, chat)), [false, 'other', 4], 'a new chain that fits in itself is not the one the chat knows');
  rmSync(file);
  assert.deepEqual(verifyLog(cfg, chat), { ok: false, n: 0, why: 'gone' });
  // a line cut off by a crash: the next record starts a line of its own, and the damage shows
  writeFileSync(file, `${lines[0]}\n${lines[1].slice(0, 40)}`);
  const cut = verifyLog(cfg, { ...chat, claimLog: { n: 1, head: JSON.parse(lines[0]).hash } });
  assert.deepEqual([cut.ok, cut.n, cut.torn], [true, 1, 1], 'nothing came after it yet');
  const after = addRecord(cfg, chat.id, { id: 'sau' });
  assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 3);
  assert.equal(verifyLog(cfg, chat).why, 'cut', 'the chat knows of four');
  assert.deepEqual(verifyLog(cfg, { ...chat, claimLog: after }), { ok: true, n: 2, head: after.head, torn: 1 }, 'the chain goes on past it: told, no damage');
  // L1, the other way round: a record spoiled in the middle is not an unfinished line
  assert.deepEqual(tried([lines[0], lines[1].slice(0, 40), ...lines.slice(2)]), [false, 'unreadable', 2]);
  assert.equal(canonical({ b: [1, { d: null, c: 'é' }], a: undefined }), '{"b":[1,{"c":"é","d":null}]}');
});

test('the log goes to the trash with its chat and comes back; the command line reads it', () => {
  const chat = createChat(cfg, { cwd: folder() });
  chat.claimLog = addRecord(cfg, chat.id, { id: 't' });
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/acm.mjs', import.meta.url)), 'claims', ...args], { encoding: 'utf8' });
  const file = chatPaths(cfg, chat.id).claims;
  assert.equal(cli(chat.id).status, 0);
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('"t"', '"u"'));
  const bad = cli(chat.id);
  assert.equal(bad.status, 1);
  assert.ok(bad.stdout.includes(LOG_WHYS.changed), bad.stdout);
  writeFileSync(file, text);
  deleteChat(cfg, chat.id);
  assert.equal(existsSync(file), false);
  restoreChat(cfg, listTrash(cfg).find((x) => x.id === chat.id).key);
  assert.equal(readFileSync(file, 'utf8'), text);
});

test('M3: records the chat does not know, and a card that is not what was recorded', () => {
  const chat = createChat(cfg, { cwd: folder() });
  const keep = (id) => { const r = { id, at: 'x', idx: 1, claims: [{ kind: 'tests', state: 'unbacked', text: 'All tests pass.' }] }; keepClaims(cfg, chat, r); };
  keep('t1'); keep('t2');
  assert.equal(verifyLog(cfg, chat).ok, true);
  addRecord(cfg, chat.id, { id: 'x1' });
  assert.deepEqual((({ ok, extra }) => [ok, extra])(verifyLog(cfg, chat)), [true, 1], 'ACVX may have ended there: told, not accused');
  addRecord(cfg, chat.id, { id: 'x2' });
  assert.deepEqual((({ ok, why, line }) => [ok, why, line])(verifyLog(cfg, chat)), [false, 'extra', 3]);
  keep('t3');
  assert.equal(verifyLog(cfg, chat).ok, true, 'the next turn goes on from there');
  chat.claims[0].claims[0].state = 'backed';
  assert.equal(verifyLog(cfg, chat).why, 'card');
});

test('H5: tests of an earlier turn do not speak for files that changed since, whoever changed them', async () => {
  set({ on: true, gate: false });
  const cwd = folder();
  const { id } = createChat(cfg, { cwd });
  const last = () => (({ state, why }) => [state, why])(loadChat(cfg, id).claims.at(-1).claims[0]);
  await serving((n, tools) => {
    if (n === 1) { writeFileSync(join(cwd, 'a.js'), 'good'); bash(tools, 't', 'npm test', { text: '# tests 3\n# pass 3\n# fail 0\n' }); }
    if (n === 4) { tools.start('e', { name: 'Edit', detail: join(cwd, 'a.js') }); writeFileSync(join(cwd, 'a.js'), 'broken'); tools.end('e'); return 'Changed a.js.'; }
    return n === 5 ? 'Left as it is.' : 'All tests pass.';
  }, async ({ send }) => {
    await send(id, 'một');
    await send(id, 'còn đạt không');
    assert.deepEqual(last(), ['backed', 'earlier']);
    writeFileSync(join(cwd, 'a.js'), 'yours');
    await send(id, 'giờ thì sao');
    assert.deepEqual(last(), ['partial', 'stale'], 'you changed it');
    writeFileSync(join(cwd, 'a.js'), 'good');
    await send(id, 'sửa đi');
    const at = readFileSync(chatPaths(cfg, id).transcript, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    await send(id, 'sửa khác đi', { rewind: { at: 6, ts: at[6].ts } });
    await send(id, 'vẫn đạt chứ');
    assert.deepEqual(last(), ['partial', 'stale'], 'the turn that changed it was taken back, the file was not');
  });
});

test('M1: the project\'s own check runs after the gate\'s turn, for the change it was about', async () => {
  set({ on: true, gate: true });
  const cwd = folder();
  const { id } = createChat(cfg, { cwd });
  setProjectCheck(loadConfig(), cwd, { command: 'node -e "process.exit(0)"', auto: true });
  await serving((n) => { if (n > 1) return 'Tôi chưa chạy test.'; writeFileSync(join(cwd, 'a.js'), '1'); return 'Đã sửa `a.js`. Tất cả test đều đạt.'; }, async ({ send, asked }) => {
    await send(id, 'sửa giúp');
    const ran = () => (loadChat(cfg, id).checkpoints ?? []).map((x) => (x.checks ?? []).map((k) => k.by));
    for (let i = 0; i < 300 && !ran()[0]?.length; i += 1) await new Promise((ok) => { setTimeout(ok, 50); });
    assert.equal(asked.length, 2);
    assert.deepEqual(ran(), [['acvx']]);
  });
  set({ gate: false });
});

test('second review: stopping the gate\'s turn, or writing meanwhile, keeps the project\'s own check', async () => {
  set({ on: true, gate: true });
  for (const how of ['stop', 'queue', 'write']) {
    const cwd = folder();
    const { id } = createChat(cfg, { cwd });
    setProjectCheck(loadConfig(), cwd, { command: 'node -e "process.exit(0)"', auto: true });
    let go;
    const inProof = new Promise((ok) => { go = ok; });
    let free;
    const written = new Promise((ok) => { free = ok; });
    await serving(async (n, tools, dir, signal) => {
      if (n === 1) { writeFileSync(join(cwd, 'a.js'), '1'); return 'Đã sửa `a.js`. Tất cả test đều đạt.'; }
      if (n === 2) { if (how === 'write') writeFileSync(join(cwd, 'b.js'), '1'); go(); await Promise.race([written, new Promise((ok) => { signal?.addEventListener('abort', ok, { once: true }); })]); }
      return 'Tôi chưa chạy test.';
    }, async ({ send, api, asked }) => {
      await send(id, 'sửa giúp');
      await inProof;
      const r = how === 'stop' ? await api(`chats/${id}/abort`, 'POST', {}) : await api(`chats/${id}/queue`, 'POST', { text: 'hỏi thêm' });
      assert.ok(r.ok, `${how} ${r.status}`);
      free();
      const ran = () => (loadChat(cfg, id).checkpoints ?? []).map((x) => (x.checks ?? []).map((k) => k.by));
      for (let i = 0; i < 300 && !ran().at(-1)?.length; i += 1) await new Promise((ok) => { setTimeout(ok, 50); });
      assert.deepEqual(ran(), how === 'write' ? [[], ['acvx']] : [['acvx']], how); // the newest change
      assert.equal(asked.length, how === 'stop' ? 2 : 3);
    });
  }
  set({ gate: false });
});

test('second review: tests that failed in a turn that was stopped are not forgotten', async () => {
  set({ on: true, gate: false });
  const { id } = createChat(cfg, { cwd: folder() });
  let go;
  const there = new Promise((ok) => { go = ok; });
  await serving(async (n, tools, dir, signal) => {
    if (n === 1) { bash(tools, 't', 'npm test | tail', { text: '# tests 3\n# pass 3\n# fail 0\n' }); return 'Tất cả test đều đạt.'; }
    if (n === 2) { bash(tools, 't', 'npm test | tail', { text: '# tests 3\n# pass 1\n# fail 2\n' }); go(); await new Promise((ok) => { signal.addEventListener('abort', ok, { once: true }); }); return ''; }
    return 'Tất cả test đều đạt.';
  }, async ({ send, api, quiet }) => {
    await send(id, 'một');
    const second = send(id, 'hai').catch(() => {});
    await there;
    await api(`chats/${id}/abort`, 'POST', {});
    await second;
    await quiet(id);
    await send(id, 'ba');
    const last = loadChat(cfg, id).claims.at(-1).claims[0];
    assert.deepEqual([last.kind, last.state], ['tests', 'contradicted'], JSON.stringify(last));
    assert.equal(verifyLog(cfg, loadChat(cfg, id)).ok, true);
  });
});

test('every word of it is translated', () => {
  for (const s of [...Object.values(CLAIM_STATES), ...Object.values(CLAIM_WHYS), ...Object.values(LOG_WHYS), ...Object.values(LOG_NOTES)]) assert.ok(messages.has(s), s);
});
