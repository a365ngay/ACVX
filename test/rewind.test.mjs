/*
 * Thử lại / Sửa in the chat itself (src/rewind.mjs): what leaves the chat's history and where it goes, and what each
 * agent's session is afterwards. The turns themselves: web.test.mjs (the page's request), claude-rewind.test.mjs and
 * codex-rewind.test.mjs (what each CLI is started with).
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, cutChatTranscript, deleteChat, listTrash, loadChat, readChatTranscript, readRewound, restoreChat, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { HELD } from '../src/fsx.mjs';
import { initAcm } from '../src/profiles.mjs';
import { rewindChat, rewoundVendors } from '../src/rewind.mjs';
import { claudeParent } from '../src/runners.mjs';
import { usageStats } from '../src/stats.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const sandbox = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

const say = (n, role, more = {}) => ({ ts: `2026-12-23T10:00:${String(n).padStart(2, '0')}.000Z`, role, text: `${role} ${n}`, ...more });
/** A chat with three exchanges: you 0, agent 1, you 2, agent 3, you 4, agent 5. */
function chatWith(entries = [0, 1, 2, 3, 4, 5].map((n) => say(n, n % 2 ? 'assistant' : 'user'))) {
  const chat = createChat(cfg, { cwd: join(sandbox.root, 'proj') });
  appendChatTranscript(cfg, chat.id, entries);
  return chat;
}

test('the history goes back to before the message: a new file with the same first bytes, the rest kept beside it', () => {
  const chat = chatWith();
  const p = chatPaths(cfg, chat.id);
  const was = readFileSync(p.transcript);
  const before = statSync(p.transcript, { bigint: true });
  const all = readChatTranscript(cfg, chat.id);

  // not the message that was meant: nothing changes
  assert.throws(() => cutChatTranscript(cfg, chat.id, 2, { check: (e) => { if (e.ts !== 'another') throw new Error('changed'); } }), /changed/);
  assert.throws(() => cutChatTranscript(cfg, chat.id, 9, { check: (e) => { if (!e) throw new Error('gone'); } }), /gone/);
  assert.deepEqual(readFileSync(p.transcript), was);
  assert.equal(existsSync(p.rewound), false);

  const { removed } = cutChatTranscript(cfg, chat.id, 2, { more: { why: 'test' } });
  assert.deepEqual(removed, all.slice(2));
  const now = readFileSync(p.transcript);
  assert.deepEqual(now, was.subarray(0, now.length), 'the bytes that stay are the same bytes');
  assert.deepEqual(readChatTranscript(cfg, chat.id), all.slice(0, 2));
  assert.notEqual(statSync(p.transcript, { bigint: true }).ino, before.ino, 'another file, not one written in the middle');
  const [kept] = readRewound(cfg, chat.id);
  assert.deepEqual([kept.from, kept.entries, kept.why], [2, all.slice(2), 'test']);

  // what is written next follows what stayed
  appendChatTranscript(cfg, chat.id, [say(6, 'user'), say(7, 'assistant')]);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['user 0', 'assistant 1', 'user 6', 'assistant 7']);
  // a second time: beside the first, in the order they were taken out; back to the very first message leaves it empty
  cutChatTranscript(cfg, chat.id, 0);
  assert.deepEqual(readChatTranscript(cfg, chat.id), []);
  assert.deepEqual(readRewound(cfg, chat.id).map((r) => [r.from, r.entries.length]), [[2, 4], [0, 4]]);
});

test('a history that is open somewhere cannot be given its new file (Windows): tried once, nothing changed, and done once it is let go', { skip: process.platform !== 'win32' && 'here a file that is open is replaced all the same' }, async () => {
  const chat = chatWith();
  const p = chatPaths(cfg, chat.id);
  const was = readFileSync(p.transcript);
  // as the second copy of a chat reads it (chat-copies.mjs): in this very program, between other work
  const reader = await open(p.transcript, 'r');
  try {
    const began = performance.now();
    assert.throws(() => cutChatTranscript(cfg, chat.id, 2), (e) => HELD.includes(e.code));
    // the attempts of a rename that waits (0.6 s in all) hold up this program, the reader too: it could not let go meanwhile
    assert.ok(performance.now() - began < 500, `one attempt and no waiting: ${Math.round(performance.now() - began)} ms`);
    assert.deepEqual(readFileSync(p.transcript), was);
    assert.deepEqual(readRewound(cfg, chat.id), [], 'what would have left is not kept: it is all still in the chat');
    assert.deepEqual(readdirSync(dirname(p.transcript)).filter((f) => f.includes('.acm-tmp-')), []);
  } finally {
    await reader.close();
  }
  assert.equal(cutChatTranscript(cfg, chat.id, 2).removed.length, 4);
  assert.deepEqual(readRewound(cfg, chat.id).map((r) => [r.from, r.entries.length]), [[2, 4]]);
});

test('the turns that left the chat no longer wait to be learned from: where they were, the history holds other messages', () => {
  const chat = createChat(cfg, { cwd: join(sandbox.root, 'proj') });
  const other = createChat(cfg, { cwd: join(sandbox.root, 'proj') });
  const p = chatPaths(cfg, chat.id);
  const lines = [0, 1, 2, 3, 4, 5].map((i) => `${JSON.stringify(say(i, i % 2 ? 'assistant' : 'user'))}\n`);
  writeFileSync(p.transcript, lines.join(''));
  const size = (n) => Buffer.byteLength(lines.slice(0, n).join(''));
  const pending = join(cfg.hub, 'learning-v1', 'pending');
  mkdirSync(pending, { recursive: true });
  const wait = (name, event) => { const id = `${name}-0000-4000-8000-000000000000`; writeFileSync(join(pending, id), JSON.stringify({ id, ...event })); return id; };
  const first = wait('11111111', { chat: chat.id, offset: 0, bytes: size(2) }); // the turn that stays
  const second = wait('22222222', { chat: chat.id, offset: size(2), bytes: size(4) - size(2) });
  const third = wait('33333333', { chat: chat.id, offset: size(4), bytes: size(6) - size(4) });
  const whole = wait('44444444', { chat: chat.id, offset: 0, bytes: size(6) }); // one that reaches into what leaves
  const theirs = wait('55555555', { chat: other.id, offset: size(4), bytes: 10 }); // another chat's
  writeFileSync(join(pending, 'not-a-turn'), 'x');
  cutChatTranscript(cfg, chat.id, 2);
  assert.deepEqual(readdirSync(pending).sort(), [first, theirs, 'not-a-turn'].sort());
  assert.ok(![second, third, whole].some((id) => existsSync(join(pending, id))));
  // with nothing to learn from (no such folder), the chat goes back all the same
  rmSync(join(cfg.hub, 'learning-v1'), { recursive: true, force: true });
  writeFileSync(p.transcript, lines.join(''));
  assert.equal(cutChatTranscript(cfg, chat.id, 4).removed.length, 2);
});

test('a line cut short is no message: it is not counted, and stays where it was', () => {
  const chat = createChat(cfg, { cwd: join(sandbox.root, 'proj') });
  const p = chatPaths(cfg, chat.id);
  const lines = [say(0, 'user'), say(1, 'assistant'), say(2, 'user'), say(3, 'assistant')].map((e) => JSON.stringify(e));
  writeFileSync(p.transcript, `${lines[0]}\n${lines[1]}\n{"ts":"2026-12-23T10:0\n${lines[2]}\n${lines[3]}\n`);
  assert.equal(readChatTranscript(cfg, chat.id).length, 4);
  const { removed } = cutChatTranscript(cfg, chat.id, 2, { check: (e) => assert.equal(e.text, 'user 2') });
  assert.deepEqual(removed.map((e) => e.text), ['user 2', 'assistant 3']);
  assert.equal(readFileSync(p.transcript, 'utf8'), `${lines[0]}\n${lines[1]}\n{"ts":"2026-12-23T10:0\n`);
});

test('each session after the chat went back: taken back with it where its CLI can, let go where it cannot', () => {
  const removed = [
    say(4, 'user', { native: [{ p: 'claude', id: 'c1', mark: 'm-claude', seen: 2 }, { p: 'codex', id: 'x-new', mark: 't1' }] }),
    say(5, 'assistant'),
    say(6, 'user', { native: [{ p: 'claude', id: 'c1', mark: 'later', seen: 6 }] }),
    say(7, 'assistant'),
  ];
  const vendors = {
    claude: { id: 'c1', synced: 8, told: { key: 'k', n: 3 }, from: 'D:\\old' }, // resumed for the first turn that goes: back to before it
    codex: { id: 'x-new', synced: 6 }, // began with a turn that goes
    gemini: { id: 'g1', synced: 8 }, // was told of what goes, and no mark says where: no CLI flag takes it back
    agy: { id: 'a1', synced: 3 }, // has seen nothing of what goes
    zcli: { id: 'z1' }, // no count means it has seen everything
  };
  assert.deepEqual(rewoundVendors(vendors, removed, 4), {
    claude: { id: 'c1', synced: 2, from: 'D:\\old', rewind: { before: 'm-claude' } },
    agy: { id: 'a1', synced: 3 },
  });
  // it had not been taken back yet when the chat goes back further, to messages said without it: that still waits
  const waiting = { claude: { id: 'c1', synced: 2, rewind: { before: 'm-claude' } } };
  assert.deepEqual(rewoundVendors(waiting, [say(2, 'user'), say(3, 'assistant')], 2), waiting);
  // …and to an earlier turn of its own: back to before that one
  assert.deepEqual(rewoundVendors(waiting, [say(1, 'user', { native: [{ p: 'claude', id: 'c1', mark: 'first', seen: 1 }] })], 1).claude, { id: 'c1', synced: 1, rewind: { before: 'first' } });
  // a try that did not work left its message in a session the chat does not count as told: taken back all the same
  assert.deepEqual(rewoundVendors({ claude: { id: 'c1', synced: 2 } }, [say(4, 'user', { native: [{ p: 'claude', id: 'c1', mark: 'tried', seen: 2 }] })], 4).claude, { id: 'c1', synced: 2, rewind: { before: 'tried' } });
  assert.deepEqual(rewoundVendors(undefined, removed, 0), {});
});

test('a session is taken back only as far as a mark was kept: one that would still hold what left the chat is let go', () => {
  const turn = (i, native) => [say(i, 'user', native ? { native } : {}), say(i + 1, 'assistant')];
  // a turn from before marks were kept, then one with a mark: before the second, the session holds the first
  const old = [...turn(2), ...turn(4, [{ p: 'claude', id: 'c1', mark: 'm4', seen: 4 }])];
  assert.deepEqual(rewoundVendors({ claude: { id: 'c1', synced: 6 } }, old, 2), {});
  assert.deepEqual(rewoundVendors({ claude: { id: 'c1', synced: 6 } }, old.slice(2), 4).claude, { id: 'c1', synced: 4, rewind: { before: 'm4' } }, 'from the marked turn on, it can');
  // that first turn was another agent's, and this session was only told of it with its own turn: it never held it
  const told = [...turn(2, [{ p: 'gemini', id: 'g1', mark: 'x' }]), ...turn(4, [{ p: 'claude', id: 'c1', mark: 'm4', seen: 2 }])];
  assert.deepEqual(rewoundVendors({ claude: { id: 'c1', synced: 6 }, gemini: { id: 'g1', synced: 4 } }, told, 2), { claude: { id: 'c1', synced: 2, rewind: { before: 'm4' } } });

  // Codex: after "Thử lại" of the third message the chat went on in a fork (x2) of the thread (x1). The fork holds
  // the second turn under the id it had in the thread: the chat can go back to before it, in the fork
  const forked = [...turn(2, [{ p: 'codex', id: 'x1', mark: 't2', seen: 2 }]), ...turn(4, [{ p: 'codex', id: 'x2', mark: 't3b', seen: 4, of: 'x1' }]), ...turn(6, [{ p: 'codex', id: 'x2', mark: 't4', seen: 6 }])];
  assert.deepEqual(rewoundVendors({ codex: { id: 'x2', synced: 8 } }, forked, 2).codex, { id: 'x2', synced: 2, rewind: { before: 't2' } });
  assert.deepEqual(rewoundVendors({ codex: { id: 'x2', synced: 8 } }, forked.slice(2), 4).codex, { id: 'x2', synced: 4, rewind: { before: 't3b' } });
  assert.deepEqual(rewoundVendors({ codex: { id: 'x2', synced: 8 } }, forked.slice(4), 6).codex, { id: 'x2', synced: 6, rewind: { before: 't4' } });
  // a fork of that fork
  const twice = [...forked.slice(0, 4), ...turn(6, [{ p: 'codex', id: 'x3', mark: 't4b', seen: 6, of: 'x2' }])];
  assert.deepEqual(rewoundVendors({ codex: { id: 'x3', synced: 8 } }, twice, 2).codex, { id: 'x3', synced: 2, rewind: { before: 't2' } });
  // nothing says where the session came from (the turn that made the fork was stopped before it began): its first
  // mark among what leaves is of a later turn, and before that one it holds the second message
  const unknown = [...turn(2, [{ p: 'codex', id: 'x1', mark: 't2', seen: 2 }]), ...turn(4), ...turn(6, [{ p: 'codex', id: 'x2', mark: 't4', seen: 6 }])];
  assert.deepEqual(rewoundVendors({ codex: { id: 'x2', synced: 8 } }, unknown, 2), {});
  // a session that says it came from itself, or two that say they came from each other: no going round
  const round = [...turn(2, [{ p: 'codex', id: 'x1', mark: 't2', seen: 2, of: 'x2' }]), ...turn(4, [{ p: 'codex', id: 'x2', mark: 't3', seen: 4, of: 'x1' }])];
  assert.deepEqual(rewoundVendors({ codex: { id: 'x2', synced: 6 } }, round, 2).codex, { id: 'x2', synced: 2, rewind: { before: 't2' } });
});

test('the chat itself: what the turns that are gone left in it goes with them', () => {
  const chat = chatWith([
    say(0, 'user'), say(1, 'assistant'),
    say(2, 'user', { native: [{ p: 'claude', id: 'c1', mark: 'm2', seen: 2 }] }), say(3, 'assistant'),
    say(4, 'user'), say(5, 'assistant'),
  ]);
  Object.assign(chat, {
    vendors: { claude: { id: 'c1', synced: 6 }, gemini: { id: 'g1', synced: 6 } },
    checkpoints: [{ id: 'a', idx: 1, files: 1 }, { id: 'b', idx: 3, files: 2 }, { id: 'c', idx: 5, files: 1 }, { id: 'old' }],
    cutTurn: { pre: 'sha', idx: 5 }, interrupted: { text: 'user 4', at: 1 }, context: { used: 9, window: 10 },
    imported: { provider: 'claude', id: 'imp' }, native: { c1: 12 }, title: 'T',
  });
  saveChat(cfg, chat);

  assert.throws(() => rewindChat(cfg, chat, { at: 3, ts: say(3, 'assistant').ts }), (e) => e.status === 409, 'never back to a reply');
  assert.throws(() => rewindChat(cfg, chat, { at: 2, ts: say(4, 'user').ts }), (e) => e.status === 409, 'the list changed');
  assert.throws(() => rewindChat(cfg, chat, { at: '2', ts: say(2, 'user').ts }), (e) => e.status === 409);
  assert.equal(readChatTranscript(cfg, chat.id).length, 6);

  const { entry, removed } = rewindChat(cfg, chat, { at: 2, ts: say(2, 'user').ts });
  assert.deepEqual([entry.text, removed.length], ['user 2', 4]);
  const now = loadChat(cfg, chat.id);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['user 0', 'assistant 1']);
  assert.deepEqual(now.vendors, { claude: { id: 'c1', synced: 2, rewind: { before: 'm2' } } });
  assert.deepEqual(now.checkpoints.map((c) => c.id), ['a', 'old'], 'one that says no place stays');
  assert.deepEqual([now.cutTurn, now.interrupted, now.context], [undefined, undefined, undefined]);
  assert.deepEqual(now.native, { c1: 'rebase', imp: 'rebase' }, 'the sessions hold more than the chat: counted again, not copied in');
  assert.equal(now.title, 'T');
  const [kept] = readRewound(cfg, chat.id);
  assert.deepEqual([kept.checkpoints.map((c) => c.id), Object.keys(kept.vendors)], [['b', 'c'], ['claude', 'gemini']]);
});

test('a deleted chat takes what was taken out of it along, and brings it back', () => {
  const chat = chatWith();
  cutChatTranscript(cfg, chat.id, 4);
  const p = chatPaths(cfg, chat.id);
  deleteChat(cfg, chat.id);
  assert.equal(existsSync(p.rewound), false);
  const { key } = listTrash(cfg).find((x) => x.id === chat.id);
  restoreChat(cfg, key);
  assert.deepEqual(readRewound(cfg, chat.id).map((r) => r.entries.length), [2]);
  assert.equal(readChatTranscript(cfg, chat.id).length, 4);
});

test('what was used by turns that left the chat still counts', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const cost = (n) => ({ profile: 'claude-main', provider: 'claude', cost: n, tokens: { input: 100, cached: 0, output: 10 }, ms: 1000 });
  const chat = chatWith([say(0, 'user'), say(1, 'assistant', cost(0.5)), say(2, 'user'), say(3, 'assistant', cost(0.25))]);
  const of = () => { const s = usageStats(cfg, { days: 2, now }); return [s.totals.turns, s.totals.cost, s.totals.tokens.total]; };
  const before = of();
  cutChatTranscript(cfg, chat.id, 2);
  appendChatTranscript(cfg, chat.id, [say(4, 'user'), say(5, 'assistant', cost(0.125))]);
  const after = of();
  assert.deepEqual([after[0] - before[0], Math.round((after[1] - before[1]) * 1000) / 1000, after[2] - before[2]], [1, 0.125, 110]);
});

test('claude: the line a message of the session follows', () => {
  const dir = join(sandbox.root, 'sess');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 's.jsonl');
  const [a, b, c, d] = ['11111111-aaaa-4aaa-8aaa-000000000001', '11111111-aaaa-4aaa-8aaa-000000000002', '11111111-aaaa-4aaa-8aaa-000000000003', '11111111-aaaa-4aaa-8aaa-000000000004'];
  writeFileSync(file, [
    { type: 'user', uuid: a, parentUuid: null, message: { role: 'user', content: 'một' } },
    { type: 'assistant', uuid: b, parentUuid: a, message: { role: 'assistant', content: [{ type: 'text', text: `quotes a line: {"uuid":"${c}"}` }] } },
    // an id of another thing in a line that is not the message itself
    { type: 'file-history-snapshot', messageId: c, snapshot: { uuid: c } },
    { type: 'user', uuid: c, parentUuid: b, message: { role: 'user', content: 'hai' } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n{"type":"user","uuid":"cut sho');
  assert.equal(claudeParent(file, c), b);
  assert.equal(claudeParent(file, b), a);
  assert.equal(claudeParent(file, a), null, 'the first one follows nothing');
  assert.equal(claudeParent(file, d), null);
  assert.equal(claudeParent(file, 'not-an-id'), null);
  assert.equal(claudeParent(join(dir, 'none.jsonl'), c), null);
  assert.equal(claudeParent(null, c), null);
});
