// 1.6.7: ACVX's own notes go with a message only when they can matter there, and what they cost is kept.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { stripAcmNotes } from '../src/history/parse.mjs';
import { TOLD_FOR, estimateTokens, hasScreens, quickAsk, wantsPicture } from '../src/notes.mjs';
import { ASK_NOTE, NEXT_NOTE, UI_PREVIEW_NOTE, buildPrompt, sendMessage } from '../src/orchestrator.mjs';
import { PLAN_NOTE, PLAN_NOTE_COMPACT, PLAN_TOOL_NOTE } from '../src/plan.mjs';
import { initAcm } from '../src/profiles.mjs';
import { compactNotes, saverNote } from '../src/token-saver.mjs';
import { turnKind, usageStats } from '../src/stats.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const folder = (files = {}) => {
  const dir = mkdtempSync(join(root, 'proj-'));
  for (const [f, text] of Object.entries(files)) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), text); }
  return dir;
};
const API = folder({ 'main.go': '', 'pkg/db.go': '', 'node_modules/x/index.html': '' });
const WEB = folder({ 'package.json': '{}', 'src/app/App.tsx': '' });

test('the estimate is near the one real measurement there is', () => {
  // docs/acvx-roadmap-status.vi.md, 2026-12-20: the notes then, mostly Vietnamese, 2,100 characters, about 1,090 tokens
  const perChar = estimateTokens(PLAN_NOTE) / PLAN_NOTE.length;
  assert.ok(perChar > 0.38 && perChar < 0.6, String(perChar));
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('abcdefgh'), 2);
});

test('a project with pages or screens is told apart from one without', () => {
  assert.equal(hasScreens(API), false, 'node_modules does not count');
  assert.equal(hasScreens(WEB), true);
  assert.equal(hasScreens(join(root, 'not there')), false);
  const big = folder();
  for (let i = 0; i < 1600; i += 1) writeFileSync(join(big, `f${i}.txt`), '');
  assert.equal(hasScreens(big), true, 'too big to look through: the note stays');
});

test('which messages ask for a picture, and which are quick', () => {
  for (const s of ['sửa giao diện trang chủ', 'chụp ảnh màn hình', 'fix the CSS', 'draw a diagram of it', '修改界面', '화면을 고쳐줘']) assert.ok(wantsPicture(s), s);
  for (const s of ['sửa hàm sum', 'fix the race in the queue', 'chạy lại test']) assert.ok(!wantsPicture(s), s);
  for (const s of ['Hàm này làm gì?', 'why is it slow?', 'Dịch: hello', 'Tóm tắt file README']) assert.ok(quickAsk(s), s);
  for (const s of ['sửa lỗi đăng nhập', 'Sửa lỗi này\nrồi chạy test?', '', `${'x'.repeat(200)}?`]) assert.ok(!quickAsk(s), s);
});

const chatIn = (cwd, vendors = {}) => ({ id: 'chat0001', cwd, overrides: {}, vendors });

test('a first message has the notes it can use, and no other', () => {
  const at = (cwd, text) => buildPrompt(cfg, chatIn(cwd), [], 'claude', text);
  const api = at(API, 'sửa hàm sum');
  assert.ok(api.includes(ASK_NOTE) && api.includes(NEXT_NOTE) && api.includes(PLAN_TOOL_NOTE));
  assert.ok(!api.includes(UI_PREVIEW_NOTE));
  assert.ok(at(API, 'vẽ biểu đồ doanh thu').includes(UI_PREVIEW_NOTE));
  assert.ok(at(WEB, 'sửa hàm sum').includes(UI_PREVIEW_NOTE));
  assert.ok(!/acm-plan|update_plan/.test(at(API, 'Hàm sum làm gì?')));
  // the normal mode sends them all, always
  const all = buildPrompt({ ...cfg, tokenSaver: { mode: 'normal' } }, chatIn(API), [], 'claude', 'Hàm sum làm gì?');
  for (const n of [ASK_NOTE, NEXT_NOTE, PLAN_TOOL_NOTE, UI_PREVIEW_NOTE]) assert.ok(all.includes(n));
});

test('an agent that was told is reminded in a line, and told whole again after a few messages', () => {
  const chat = chatIn(API);
  const say = (text) => { let told; const p = buildPrompt(cfg, chat, [], 'claude', text, { tailOnly: true, onNotes: (x) => { told = x; } }); chat.vendors.claude = { id: 's', synced: 0, told: told.told }; return p; };
  const short = (p) => p.includes('[acm] As told before:');
  assert.ok(!short(say('sửa hàm sum')));
  const second = buildPrompt(cfg, chat, [], 'claude', 'sửa tiếp', { tailOnly: true });
  assert.ok(short(second) && second.includes(PLAN_TOOL_NOTE), 'the checklist is asked for in the same words as before');
  for (let i = 1; i < TOLD_FOR; i += 1) assert.ok(short(say('sửa tiếp')), String(i));
  const again = say('sửa tiếp');
  assert.ok(!short(again) && again.includes(PLAN_TOOL_NOTE));
  // something it was not told of yet
  const picture = say('chụp ảnh màn hình trang này');
  assert.ok(!short(picture) && /preview/.test(picture));
  assert.ok(short(say('chụp lại ảnh')));
  // a setting changed: what it was told is not right any more
  const p = buildPrompt({ ...cfg, ui: { ...cfg.ui, nextSuggest: false } }, chat, [], 'claude', 'sửa tiếp', { tailOnly: true });
  assert.ok(!short(p) && !p.includes('acm-next'));
  // the notes are not your words
  assert.equal(stripAcmNotes(say('sửa tiếp')), 'sửa tiếp');
});

test('over a usual chat the notes cost at least a quarter less than in 1.6.6 (estimated)', () => {
  // 1.6.6: everything in the first message, the compact form in each one after
  const old = (n) => estimateTokens(['', ASK_NOTE, NEXT_NOTE, PLAN_NOTE, UI_PREVIEW_NOTE].join('\n\n') + saverNote(cfg, chatIn(API)))
    + (n - 1) * estimateTokens(`${compactNotes(cfg)}\n${PLAN_NOTE_COMPACT}${saverNote(cfg, chatIn(API))}`);
  const now = (cwd, texts) => {
    const chat = chatIn(cwd);
    return texts.reduce((sum, text) => { let x; buildPrompt(cfg, chat, [], 'claude', text, { tailOnly: true, onNotes: (y) => { x = y; } }); chat.vendors.claude = { told: x.told }; return sum + x.tokens; }, 0);
  };
  for (const [cwd, n] of [[API, 7], [WEB, 7], [API, 20], [WEB, 20]]) {
    const cut = 1 - now(cwd, ['sửa hàm sum', ...Array(n - 1).fill('sửa tiếp')]) / old(n);
    assert.ok(cut >= 0.25, `${cwd === WEB ? 'web' : 'api'} ${n}: ${cut.toFixed(2)}`);
  }
  assert.ok(now(API, ['sửa hàm sum']) < old(1), 'one message alone');
});

test('what was added is kept with the reply and shown by kind of turn; a compacted session is told again', async () => {
  const chat = createChat(cfg, { cwd: API, profile: 'claude-main' });
  const prompts = [];
  let compact = false;
  const runTurn = async (o) => {
    prompts.push(o.prompt);
    o.onEvent({ type: 'tool', id: '1', name: 'Edit', detail: 'a.go' });
    o.onEvent({ type: 'tool-end', id: '1', status: 'ok' });
    if (compact) o.onEvent({ type: 'compacted' });
    return { ok: true, text: 'xong', vendorSessionId: 's1', tokens: { input: 1000, cached: 9000, output: 10 }, reminded: 80 };
  };
  await sendMessage(cfg, chat, 'sửa hàm sum', { runTurn });
  compact = true;
  await sendMessage(cfg, chat, 'sửa tiếp', { runTurn });
  assert.match(prompts[1], /As told before/);
  compact = false;
  await sendMessage(cfg, chat, 'sửa tiếp', { runTurn });
  assert.doesNotMatch(prompts[2], /As told before/, 'its session was shortened: what it was told may be gone');
  const replies = readChatTranscript(cfg, chat.id).filter((e) => e.role === 'assistant');
  assert.ok(replies[0].added.notes > 200 && replies[1].added.notes < replies[0].added.notes / 2, JSON.stringify(replies.map((r) => r.added)));
  assert.equal(replies[0].added.reminders, 80);
  assert.equal(turnKind(replies[0]), 'edit');
  const [row] = usageStats(cfg).added;
  assert.deepEqual([row.kind, row.turns, row.reminders, row.input, row.inputTurns], ['edit', 3, 240, 30000, 3]);
  assert.equal(row.notes, replies.reduce((n, e) => n + e.added.notes, 0));
});

test('a turn that failed after its session was shortened: the next one is told whole', async () => {
  const chat = createChat(cfg, { cwd: API, profile: 'claude-main' });
  const prompts = [];
  let fail = false;
  const runTurn = async (o) => {
    prompts.push(o.prompt);
    if (!fail) return { ok: true, text: 'xong', vendorSessionId: 's2' };
    o.onEvent({ type: 'compacted' });
    return { ok: false, text: '', vendorSessionId: 's2', error: { kind: 'error', message: 'hỏng' } };
  };
  await sendMessage(cfg, chat, 'sửa hàm sum', { runTurn });
  fail = true;
  await sendMessage(cfg, chat, 'sửa tiếp', { runTurn });
  assert.match(prompts[1], /As told before/);
  fail = false;
  await sendMessage(cfg, chat, 'sửa tiếp', { runTurn });
  assert.doesNotMatch(prompts.at(-1), /As told before/);
});
