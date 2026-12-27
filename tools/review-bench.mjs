#!/usr/bin/env node
/*
 * Review packages on made-up projects, in a data folder of its own that is removed at the end. No AI, no account,
 * nothing sent; the checks are real commands (node --test) on real copies.
 *   node tools/review-bench.mjs           twelve packages against their labels: 3 passed, 3 failed, 3 old, 3 cut off
 *   node tools/review-bench.mjs --serve   ACVX's page with six changes to judge, until Ctrl+C. See docs/review-pilot.vi.md
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chatPaths, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { snapshot, turnChanges } from '../src/checkpoint.mjs';
import { defaultConfig, saveConfig } from '../src/config.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { createReviews } from '../src/review/service.mjs';

const pass = (n = 1) => `const t = require('node:test');\n${"t('ok', () => {});\n".repeat(n)}`;
const FAIL = "require('node:test')('sai', () => { throw new Error('sai'); });\n";
const SLOW = "require('node:test')('lâu', () => new Promise((r) => setTimeout(r, 60000)));\n";
/** name, label, the test file of the project, what happens after (or during) the check. */
export const CASES = [
  ['một test đạt', 'passed', pass()], ['nhiều test đạt', 'passed', pass(20)], ['đạt, việc đang dở của bạn đã có từ trước', 'passed', pass(), ({ dir }) => writeFileSync(join(dir, 'ghi-chu.log'), 'bị Git bỏ qua')],
  ['test lỗi', 'failed', FAIL], ['một đạt, một lỗi', 'failed', pass() + FAIL], ['lệnh kiểm tra hỏng', 'failed', 'process.exit(3);\n'],
  ['tệp đã sửa sau khi kiểm tra', 'stale', pass(), ({ dir }) => writeFileSync(join(dir, 'a.test.js'), FAIL)],
  ['có tệp mới sau khi kiểm tra', 'stale', pass(), ({ dir }) => writeFileSync(join(dir, 'moi.js'), '')],
  ['đổi lệnh sau khi kiểm tra', 'stale', pass(), ({ cfg, dir }) => setProjectCheck(cfg, dir, { command: 'node -v', minutes: 1 })],
  ['bấm Dừng', 'cut', SLOW, 'stop'], ['tắt tính năng khi đang kiểm tra', 'cut', SLOW, 'off'], ['ACVX đóng khi đang kiểm tra', 'cut', SLOW, 'end'],
];
/** Cut off: no result, or one that says that the command did not end. Neither can be approved. */
const labelOf = (v) => (v.now.state === 'cut' || (v.now.state === 'unverified' && v.now.why === 'stopped') ? 'cut' : v.now.state);

async function setUp(cfg, home, i, [title, , body]) {
  const dir = join(home, `du-an-${i + 1}`);
  mkdirSync(dir);
  execFileSync('git', ['init', '-q', dir]);
  writeFileSync(join(dir, 'a.test.js'), '// trước\n');
  const { id } = createChat(cfg, { cwd: dir });
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.test.js'), body);
  const cp = await turnChanges(cfg, dir, pre, await snapshot(cfg, dir), { ok: true, idx: 1 });
  const chat = loadChat(cfg, id);
  Object.assign(chat, { title, checkpoints: [cp] });
  saveChat(cfg, chat);
  setProjectCheck(cfg, dir, { command: 'node --test', minutes: 1 });
  return { cfg, dir, chat: id, change: cp.id };
}

/** [{ name, label, got, right, green }]; `green`: it could be approved. */
export async function labelled({ at = 3 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'acvx-review-bench-'));
  const context = process.env.NODE_TEST_CONTEXT; delete process.env.NODE_TEST_CONTEXT; // the checks are runs of their own
  const out = [];
  try {
    const todo = CASES.map((c, i) => [c, i]);
    await Promise.all(Array.from({ length: at }, async () => {
      for (let next; (next = todo.shift());) {
        const [c, i] = next;
        const [name, label, , then] = c;
        // a data folder for each, as turning it off or closing ends every check in it
        const own = join(home, String(i)); mkdirSync(own);
        const cfg = { ...defaultConfig({ ...process.env, ACM_HOME: join(own, 'acm') }), review: { on: true } };
        mkdirSync(cfg.hub, { recursive: true });
        const p = await setUp(cfg, own, i, c);
        let s = createReviews({ cfg: () => cfg });
        const { id } = s.create(p.chat, p.change);
        s.run(id);
        if (typeof then === 'string') {
          for (const t = Date.now(); !(await s.view(id)).running?.tail && Date.now() - t < 1500;) await new Promise((r) => { setTimeout(r, 100); });
          if (then === 'stop') s.stop(id); else if (then === 'off') await s.off(); else { s.end(); await s.idle(); s.close(); s = createReviews({ cfg: () => cfg }); }
        }
        await s.idle();
        if (typeof then === 'function') then(p);
        const v = await s.view(id);
        const got = labelOf(v);
        out.push({ i, name, label, got, right: got === label && v.canApprove === (label === 'passed'), green: v.canApprove });
        s.close();
      }
    }));
  } finally {
    if (context !== undefined) process.env.NODE_TEST_CONTEXT = context;
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return out.sort((a, b) => a.i - b.i);
}

async function serve() {
  const home = mkdtempSync(join(tmpdir(), 'acvx-review-try-'));
  process.env.ACM_HOME = join(home, 'acm');
  const cfg = { ...defaultConfig(), review: { on: true } };
  mkdirSync(cfg.hub, { recursive: true });
  saveConfig(cfg);
  for (const i of [0, 4, 6, 1, 3, 7]) {
    const p = await setUp(cfg, home, i, [`Việc ${i + 1}`, ...CASES[i].slice(1)]);
    writeFileSync(chatPaths(cfg, p.chat).transcript, [{ role: 'user', text: `Làm việc ${i + 1}` }, { role: 'assistant', text: 'Đã xong, mọi test đều đạt.' }].map((m) => `${JSON.stringify({ ts: new Date().toISOString(), ...m })}\n`).join(''));
  }
  const { createAcmServer } = await import('../src/web/server.mjs');
  const app = createAcmServer({ runTurn: async () => ({ ok: false, text: '', error: { kind: 'error', message: 'Đây là dữ liệu thử, không có agent' } }) });
  app.server.listen(0, '127.0.0.1', () => console.log(`Mở http://127.0.0.1:${app.server.address().port}/  (Ctrl+C để dừng và xoá dữ liệu thử)`));
  process.on('SIGINT', async () => { await app.stopAll(2000); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(0); });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--serve')) await serve();
  else {
    const t = performance.now();
    const all = await labelled();
    for (const c of all) console.log(`${c.right ? 'đúng' : 'SAI '}  ${c.label.padEnd(7)} ${c.got.padEnd(10)} ${c.name}`);
    const right = all.filter((c) => c.right).length;
    console.log(`${right}/${all.length} đúng, ${Math.round((performance.now() - t) / 1000)} giây, ${process.platform}, Node ${process.versions.node}`);
    if (right !== all.length) process.exitCode = 1;
  }
}
