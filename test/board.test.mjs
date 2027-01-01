// 1.8.1: what waits for you, runs and was done lately, across projects; two chats on one file are told.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as run } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { asked, createBoard } from '../src/web/board.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const test = (name, fn) => run(name, { timeout: 30_000 }, fn);
const cfg = initAcm({ log: silent });
const folder = (name = 'p') => mkdtempSync(join(tmpdir(), `acm-board-${name}-`));
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (fn) => { while (!await fn()) await tick(10); };
function chatWith(title, cwd, more = {}, entries = []) {
  const chat = createChat(cfg, { cwd });
  if (entries.length) appendChatTranscript(cfg, chat.id, entries);
  Object.assign(chat, { title, ...more });
  saveChat(cfg, chat);
  return chat;
}
const said = (text, more = {}) => ({ ts: new Date().toISOString(), role: 'assistant', text, ...more });
const boardOf = (more = {}) => createBoard({ cfg: () => cfg, turns: new Map(), approvals: new Map(), checkOf: (c, chat, cp) => cp.fake ?? { state: 'unverified', why: 'none' }, ...more });
const clear = () => { mkdirSync(join(cfg.hub, 'chats'), { recursive: true }); for (const x of boardOf().view().waiting.concat(boardOf().view().done)) { try { const c = loadChat(cfg, x.chat); c.updatedAt = '2020-01-01T00:00:00.000Z'; delete c.interrupted; writeFileSync(chatPaths(cfg, c.id).meta, JSON.stringify(c)); writeFileSync(chatPaths(cfg, c.id).queue, '[]'); } catch { /* gone */ } } };

test('a question: the block in a reply, Claude\'s question tool, neither', () => {
  assert.equal(asked(said('Xong.\n```acm-ask\n{"questions":[{"question":"Dùng bảng nào?","options":["a"]}]}\n```')), 'Dùng bảng nào?');
  assert.equal(asked(said('', { flow: [{ k: 'ask', questions: [{ question: 'Q2' }] }] })), 'Q2');
  assert.equal(asked(said('Bạn muốn gì?')), null);
  assert.equal(asked(said('```acm-ask\n{hỏng\n```')), null);
});

test('each chat is in one place, by what it needs; old ones and empty ones are left out', () => {
  clear();
  const cwd = folder('a'); const other = folder('b');
  const later = new Date(Date.now() + 60_000).toISOString(); // after the replies written below, on a slow computer too
  const change = (more) => ({ checkpoints: [{ id: 'c1', at: later, files: 3, ok: true, ...more }] });
  const made = {
    ask: chatWith('Hỏi', cwd, {}, [said('```acm-ask\n{"questions":[{"question":"A hay B?"}]}\n```')]),
    cut: chatWith('Ngắt', other, { interrupted: { text: 'làm tiếp', at: 5, ask: 'steps' } }, [said('x')]),
    failed: chatWith('Hỏng', cwd, change({ fake: { state: 'failed' } }), [said('x')]),
    passed: chatWith('Đạt', cwd, change({ fake: { state: 'passed' } }), [said('x')]),
    team: chatWith('Nhóm', cwd, change({ outcome: 'unverified' }), [said('x')]),
    plain: chatWith('Trả lời', other, {}, [{ role: 'user', text: 'q', ts: new Date().toISOString() }, said('đáp')]),
    undone: chatWith('Hoàn tác', cwd, change({ undone: { conflicts: [] }, fake: { state: 'failed' } }), [said('x')]),
    earlier: chatWith('Đổi từ trước', cwd, { checkpoints: [{ id: 'c0', at: '2024-01-01T00:00:00.000Z', files: 9, fake: { state: 'failed' } }] }, [said('x')]),
    empty: chatWith('Trống', cwd),
    delivery: chatWith('Tin', cwd, {}, [said('x')]),
  };
  writeFileSync(chatPaths(cfg, made.delivery.id).queue, JSON.stringify([{ id: 'q', text: 't', state: 'unknown' }, { id: 'r', text: 'u' }]));
  const v = boardOf().view();
  const kinds = Object.fromEntries(v.waiting.map((x) => [x.title, x.kind]));
  assert.deepEqual(kinds, { Hỏi: 'ask', Ngắt: 'cut', Hỏng: 'failed', Tin: 'delivery' });
  assert.equal(v.waiting.find((x) => x.kind === 'ask').text, 'A hay B?');
  assert.equal(v.waiting.find((x) => x.kind === 'cut').ask, 'steps');
  assert.equal(v.waiting.find((x) => x.kind === 'delivery').n, 1);
  const done = Object.fromEntries(v.done.map((x) => [x.title, x]));
  assert.deepEqual(Object.keys(done).sort(), ['Hoàn tác', 'Nhóm', 'Trả lời', 'Đạt', 'Đổi từ trước'].sort());
  assert.deepEqual([done['Đạt'].files, done['Đạt'].check.state, done['Nhóm'].outcome, done['Trả lời'].files, done['Đổi từ trước'].files], [3, 'passed', 'unverified', undefined, undefined]);
  assert.deepEqual([done['Trả lời'].cwd, done['Đạt'].cwd], [other, cwd]);
  clear();
  assert.deepEqual([boardOf().view().waiting, boardOf().view().done], [[], []], 'what is over a week old');
});

test('a last message cut short or very long: the one before, never an error', () => {
  clear();
  const a = chatWith('Cụt', folder(), {}, [said('```acm-ask\n{"questions":[{"question":"Q?"}]}\n```')]);
  writeFileSync(chatPaths(cfg, a.id).transcript, `${readFileSync(chatPaths(cfg, a.id).transcript, 'utf8')}{"role":"assis`);
  const b = chatWith('Dài', folder(), {}, [said('đầu'), said('x'.repeat(700_000))]);
  const v = boardOf().view();
  assert.equal(v.waiting.find((x) => x.chat === a.id)?.kind, 'ask');
  assert.equal(v.done.some((x) => x.chat === b.id), false, 'not read whole for this');
  clear();
});

/** Two chats running at once; `work[title](o)` is what their agent does. */
async function serve(t, work, permission = null) {
  const { server, token } = createAcmServer({ runTurn: async (o) => { const title = Object.keys(work).find((k) => o.prompt.includes(`việc ${k}`)); return await work[title](o) ?? { ok: true, text: `xong ${title}`, vendorSessionId: `s${title}` }; }, ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const send = (chat, title) => fetch(`${base}chats/${chat.id}/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: `việc ${title}` }) })
    .then((r) => r.text()).then((x) => x.trim().split('\n').map((l) => JSON.parse(l)));
  const chat = (title, cwd) => { const c = chatWith(title, cwd, permission ? { overrides: { permission } } : {}); return c; };
  return { call, send, chat };
}
const edit = (o, path, text) => {
  const id = `${path}${Math.random()}`;
  o.onEvent({ type: 'tool', id, name: 'Edit', detail: path });
  writeFileSync(path, text);
  o.onEvent({ type: 'tool-end', id, status: 'ok' });
};

test('two chats on one file: both are told, the board and the change say so; other files stay quiet', async (t) => {
  clear();
  const cwd = folder('c'); mkdirSync(join(cwd, 'con')); let go = false; let first = false;
  const s = await serve(t, {
    A: async (o) => { edit(o, join(cwd, 'con', 'x.txt'), 'của A'); edit(o, join(cwd, 'a.txt'), 'a'); first = true; await until(() => go); },
    B: async (o) => { await until(() => first); edit(o, join(cwd, 'con', 'x.txt'), 'của B'); edit(o, join(cwd, 'con', 'b.txt'), 'b'); await until(() => go); },
  });
  const a = s.chat('Chat A', cwd); const b = s.chat('Chat B', join(cwd, 'con')); // one project inside the other
  const turns = [s.send(a, 'A'), s.send(b, 'B')];
  let v;
  await until(async () => { v = (await s.call('GET', 'board')).body; return v.shared.length; });
  assert.deepEqual(v.running.map((x) => x.title).sort(), ['Chat A', 'Chat B']);
  assert.equal(v.running[0].step.name, 'Edit');
  assert.deepEqual(v.shared[0].chats.map((x) => x.title).sort(), ['Chat A', 'Chat B']);
  assert.match(v.shared[0].path, /x\.txt$/);
  go = true;
  const [ea, eb] = await Promise.all(turns);
  const warns = (list) => list.filter((e) => e.type === 'warn' && /cũng sửa/.test(e.text)).map((e) => /^Chat "(.+)" cũng sửa (\S+)/.exec(e.text).slice(1));
  assert.deepEqual(warns(ea), [['Chat B', 'con/x.txt']]);
  assert.deepEqual(warns(eb), [['Chat A', 'x.txt']]);
  v = (await s.call('GET', 'board')).body;
  assert.deepEqual([v.running, v.shared], [[], []], 'nothing runs any more');
  const shared = loadChat(cfg, b.id).checkpoints?.at(-1)?.shared;
  assert.deepEqual(shared, [{ path: 'x.txt', chats: ['Chat A'] }]);
  clear();
});

test('kept with the change when the other chat was done first; a second clash is told again', async (t) => {
  clear();
  const cwd = folder('g'); const x = join(cwd, 'x.txt');
  const reached = new Set(); const at = (name) => until(() => reached.has(name));
  let round = 0;
  const s = await serve(t, {
    A: async (o) => {
      edit(o, x, 'A1'); reached.add('A1');
      await at('B1'); edit(o, x, 'A2'); reached.add('A2');
      await at('B2'); edit(o, x, 'A3'); reached.add('A3');
    },
    B: async (o) => {
      round += 1;
      edit(o, x, `B${round}`); reached.add(`B${round}`);
      await at(round === 1 ? 'A2' : 'A over');
    },
  });
  const a = s.chat('Dài', cwd); const b = s.chat('Ngắn', cwd);
  const ta = s.send(a, 'A').then((r) => { reached.add('A over'); return r; });
  await at('A1');
  const first = await s.send(b, 'B'); // over while A still runs
  const second = await s.send(b, 'B'); // still running when A is over
  const warns = (list) => list.filter((e) => e.type === 'warn' && /cũng sửa/.test(e.text)).length;
  assert.deepEqual([warns(first), warns(second), warns(await ta)], [1, 1, 2]);
  assert.deepEqual(loadChat(cfg, b.id).checkpoints.map((cp) => cp.shared), [[{ path: 'x.txt', chats: ['Dài'] }], [{ path: 'x.txt', chats: ['Dài'] }]]);
  clear();
});

test('one chat after the other on the same file is no clash', async (t) => {
  clear();
  const cwd = folder('d');
  const s = await serve(t, { A: async (o) => edit(o, join(cwd, 'x.txt'), '1'), B: async (o) => edit(o, join(cwd, 'x.txt'), '2') });
  await s.send(s.chat('A', cwd), 'A');
  const events = await s.send(s.chat('B', cwd), 'B');
  assert.deepEqual(events.filter((e) => e.type === 'warn'), []);
  clear();
});

test('a step that asks: on the board as in its chat, oldest first, answered once', async (t) => {
  clear();
  const cwd = folder('e'); const answers = {};
  const work = (title) => async (o) => { answers[title] = await o.approval.ask({ tool: 'Bash', detail: `lệnh ${title}`, input: { command: `lệnh ${title}` }, reason: 'cần' }); };
  const s = await serve(t, { A: work('A'), B: work('B') });
  const a = s.chat('Chat A', cwd); const b = s.chat('Chat B', folder('f'));
  const ta = s.send(a, 'A');
  await until(async () => (await s.call('GET', 'index/status')).body.waiting === 1);
  const tb = s.send(b, 'B');
  await until(async () => (await s.call('GET', 'index/status')).body.waiting === 2);
  const asks = (await s.call('GET', 'board')).body.waiting;
  assert.deepEqual(asks.map((x) => [x.kind, x.title, x.ev.detail, x.ev.reason]), [['approval', 'Chat A', 'lệnh A', 'cần'], ['approval', 'Chat B', 'lệnh B', 'cần']]);
  assert.equal((await s.call('POST', `chats/${b.id}/approval`, { id: asks[0].id, allow: true })).status, 404, 'not through another chat');
  assert.equal((await s.call('POST', `chats/${a.id}/approval`, { id: asks[0].id, allow: true })).status, 200);
  assert.equal((await s.call('POST', `chats/${a.id}/approval`, { id: asks[0].id, allow: true })).status, 404, 'once');
  assert.equal((await s.call('POST', `chats/${b.id}/approval`, { id: asks[1].id, allow: false })).status, 200);
  const [ea] = await Promise.all([ta, tb]);
  assert.deepEqual([answers.A.allow, answers.B.allow], [true, false]);
  const { seq, ...shown } = ea.find((e) => e.type === 'approval');
  assert.deepEqual(asks[0].ev, shown, 'the very same words');
  assert.deepEqual((await s.call('GET', 'board')).body.waiting, []);
  clear();
});
