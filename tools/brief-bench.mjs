#!/usr/bin/env node
/*
 * The daily brief measured on made-up data, in a data folder of its own that is removed at the end. No AI, no account,
 * nothing sent.
 *   node tools/brief-bench.mjs                 the twelve situations against their labels, and the time with 100 chats
 *   node tools/brief-bench.mjs --try [--order board|brief] [--save <file>]
 *        one person finds what needs them, half of the situations with the board alone and half with the brief. The
 *        times and the answers are shown, and kept only in the file you name. See docs/brief-pilot.vi.md
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

import { chatPaths, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { defaultConfig, saveConfig } from '../src/config.mjs';
import { makeBrief, quotaNow } from '../src/proactive/brief.mjs';
import { createEvents, eventsFile } from '../src/proactive/events.mjs';
import { answerOf, CASES, inputOf } from './brief-cases.mjs';

const DONE_ON_BOARD = 20; // web/board.mjs, DONE_MAX

/** Each situation: what the brief finds, what the board's own rows say, and what is right. */
export function labelled(now = Date.now()) {
  return CASES.map((c) => {
    const { accounts, ...input } = inputOf(c, now);
    const got = answerOf(makeBrief({ ...input, quota: quotaNow(accounts, now) }));
    const onBoard = input.view.waiting.filter((x) => input.mine(x.cwd));
    const board = { needs: onBoard.filter((x) => x.kind !== 'failed').map((x) => x.chat).sort(), failed: onBoard.filter((x) => x.kind === 'failed').map((x) => x.chat).sort() };
    const same = (a) => JSON.stringify(a) === JSON.stringify({ needs: c.needs, failed: c.failed });
    return { name: c.name, right: same(got), boardRight: same(board) };
  });
}

/** How long GET /api/brief takes, over HTTP, with that many chats and a month of events. In ms. */
export async function measure({ chats = 100, rounds = 40, warm = 10 } = {}) {
  const { createAcmServer } = await import('../src/web/server.mjs');
  const home = mkdtempSync(join(tmpdir(), 'acvx-brief-bench-'));
  const env = { ...process.env, ACM_HOME: home };
  const cwd = join(home, 'du-an');
  mkdirSync(cwd);
  let app = null;
  try {
    const cfg = { ...defaultConfig(env), brief: { on: true, projects: [cwd] } };
    saveConfig(cfg, env);
    const events = createEvents({ file: eventsFile(cfg.hub) });
    events.watch([cwd]);
    const said = JSON.stringify({ ts: new Date().toISOString(), role: 'assistant', text: 'x'.repeat(2000) });
    for (let i = 0; i < chats; i += 1) {
      const { id } = createChat(cfg, { cwd });
      const chat = loadChat(cfg, id);
      chat.title = `Chat ${i}`;
      if (i % 5 === 0) chat.interrupted = { text: 'x', at: Date.now() - 3_600_000 };
      saveChat(cfg, chat);
      writeFileSync(chatPaths(cfg, id).transcript, `${said}\n`.repeat(100));
      for (let n = 0; n < 5; n += 1) events.record({ chat: id, turn: `t${n}`, kind: 'turn', state: 'ok' });
    }
    events.keep({ day: '2000-01-01', zone: 'UTC', at: Date.now() - 1000, body: { at: Date.now() - 1000, from: 0, partial: false, counts: { waiting: 0, failed: 0, unverified: 0, done: 0 }, quota: { known: 0, unknown: 0, low: 0 }, rows: [] } });
    events.close();
    app = createAcmServer({ env, token: 't', ensure: async (_, b) => b, runTurn: async () => ({ ok: true, text: '' }) });
    await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${app.server.address().port}/api/brief`;
    const times = [];
    for (let i = 0; i < warm + rounds; i += 1) {
      const t0 = performance.now();
      const r = await fetch(url, { headers: { 'x-acm-token': 't' } });
      const body = await r.json();
      if (r.status !== 200 || !body.brief || body.trouble) throw new Error(`the brief was not there: ${r.status} ${body.trouble ?? body.error ?? ''}`);
      if (i >= warm) times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const at = (p) => Math.round(times[Math.ceil(p * times.length) - 1] * 10) / 10;
    return { chats, rounds: times.length, p50: at(0.5), p95: at(0.95), max: at(1) };
  } finally {
    if (app) { await app.stopAll(100); app.server.closeAllConnections(); await new Promise((ok) => { app.server.close(ok); }); }
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}

const WORDS = { approval: 'chờ bạn duyệt', delivery: 'tin chưa rõ agent đã nhận chưa', ask: 'agent hỏi bạn', cut: 'lượt bị ngắt', flow: 'quy trình chờ bạn', expired: 'hết giờ chờ bạn duyệt, bước đó đã bị từ chối',
  failed: 'kiểm tra thất bại', 'turn-failed': 'lượt kết thúc với lỗi', 'old-failed': 'kiểm tra từng thất bại, đã cũ', unverified: 'chưa kiểm chứng', done: 'đã xong' };

/** One person at the keyboard. Half of the situations each way; which way comes first is told by --order. */
async function tryIt(first, save) {
  const now = Date.now();
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const results = [];
  try {
    console.log('Với mỗi tình huống, gõ số của các việc cần bạn xử lý hoặc bị lỗi, cách nhau bằng dấu cách. Không có việc nào thì chỉ nhấn Enter.\n');
    const order = first === 'brief' ? ['brief', 'board'] : ['board', 'brief'];
    for (const [i, c] of CASES.entries()) {
      const how = order[Math.floor(i / 6)];
      const { accounts, ...input } = inputOf(c, now);
      const b = makeBrief({ ...input, quota: quotaNow(accounts, now) });
      const minutes = (t) => `${Math.round((now - t) / 60_000)} phút trước`;
      console.log(`--- ${i + 1}/12 · ${how === 'brief' ? 'Bản tin' : 'Bảng việc'}`);
      if (how === 'brief') {
        console.log(`${b.counts.waiting} việc chờ bạn · ${b.counts.failed} việc lỗi · ${b.counts.done} lượt xong`);
        for (const r of b.rows) console.log(`  Việc ${r.chat}: ${WORDS[r.kind]}`);
      } else {
        const done = new Map(input.events.filter((e) => e.kind === 'turn').map((e) => [e.chat, e]));
        console.log('Chờ bạn'); for (const x of input.view.waiting) console.log(`  Việc ${x.chat}: ${WORDS[x.kind]} · ${minutes(x.at)}`);
        console.log('Vừa xong'); for (const e of [...done.values()].filter((x) => !input.view.waiting.some((w) => w.chat === x.chat)).slice(0, DONE_ON_BOARD)) console.log(`  Việc ${e.chat}: không đổi tệp · ${minutes(e.at)}`);
      }
      const t0 = performance.now();
      const said = (await io.question('> ')).split(/[\s,]+/).filter(Boolean).sort();
      results.push({ case: i + 1, how, ms: Math.round(performance.now() - t0), right: JSON.stringify(said) === JSON.stringify([...c.needs, ...c.failed].sort()) });
    }
  } finally { io.close(); }
  for (const how of ['board', 'brief']) {
    const mine = results.filter((r) => r.how === how); const times = mine.map((r) => r.ms).sort((a, b) => a - b);
    console.log(`${how === 'brief' ? 'Bản tin' : 'Bảng việc'}: đúng ${mine.filter((r) => r.right).length}/${mine.length}, trung vị ${(times[Math.floor(times.length / 2)] / 1000).toFixed(1)} giây`);
  }
  if (save) { writeFileSync(save, `${JSON.stringify({ order: first, results }, null, 2)}\n`, { flag: 'wx' }); console.log(`Đã lưu vào ${save}`); } else console.log('Không lưu gì.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
  if (process.argv.includes('--try')) await tryIt(flag('order') === 'brief' ? 'brief' : 'board', flag('save'));
  else {
    const rows = labelled();
    for (const r of rows) console.log(`${r.right ? 'đúng' : 'SAI '} · ${r.name}${r.boardRight ? '' : ' (mục Chờ bạn của Bảng việc cho kết quả khác)'}`);
    console.log(`\nBản tin: ${rows.filter((r) => r.right).length}/${rows.length}. Mục Chờ bạn của Bảng việc: ${rows.filter((r) => r.boardRight).length}/${rows.length}.`);
    const m = await measure();
    console.log(`GET /api/brief, ${m.chats} chat, ${m.rounds} lần đo sau khi làm nóng: p50 ${m.p50} ms, p95 ${m.p95} ms, lâu nhất ${m.max} ms (${cpus()[0].model.trim()}, ${cpus().length} luồng, ${process.platform} ${release()}, Node ${process.versions.node})`);
    if (rows.some((r) => !r.right) || m.p95 > 500) process.exitCode = 1;
  }
}
