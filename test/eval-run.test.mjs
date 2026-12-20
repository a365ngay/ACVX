/* tools/acvx-eval.mjs from start to end with a stand-in CLI: what it runs, hands over, teaches, counts and keeps. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { readResult } from '../tools/acvx-eval.mjs';
import { VERSION } from '../tools/eval-tasks.mjs';

const root = mkdtempSync(join(tmpdir(), 'acvx-evalrun-'));
process.on('exit', () => { try { rmSync(root, { recursive: true, force: true }); } catch { /* busy */ } });
const bin = join(root, 'bin'); const home = join(root, 'someone');
mkdirSync(bin); mkdirSync(join(home, '.claude'), { recursive: true });
writeFileSync(join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'test', expiresAt: Date.now() + 3_600_000, subscriptionType: 'max' } }));
const seen = join(root, 'seen.jsonl');
const tasks = pathToFileURL(join(import.meta.dirname, '..', 'tools', 'eval-tasks.mjs')).href;
// does the work when it gets a task's last message; what it was sent goes to seen.jsonl
writeFileSync(join(bin, 'fake.mjs'), `#!/usr/bin/env node
import { appendFileSync, writeFileSync } from 'node:fs';
if (process.argv.includes('--version')) { console.log('0.0.1 (Fake)'); process.exit(0); }
const { TASKS } = await import(${JSON.stringify(tasks)});
const args = process.argv.slice(2); const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const stream = args[args.indexOf('--input-format') + 1] === 'stream-json' && args.includes('--input-format');
const resumed = args.includes('--resume'); const id = resumed ? args[args.indexOf('--resume') + 1] : crypto.randomUUID();
let n = 0;
function answer(text, raw) {
  appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ text, resumed: resumed || n > 0 }) + '\\n'); n += 1;
  const t = TASKS.find((x) => text.includes(x.then?.at(-1) ?? x.prompt));
  if (t) for (const [name, body] of Object.entries(t.solution)) writeFileSync(name, body);
  if (n === 1) out({ type: 'system', subtype: 'init', session_id: id });
  if (raw?.uuid) out({ type: 'user', isReplay: true, uuid: raw.uuid, message: raw.message });
  out({ type: 'assistant', session_id: id, message: { content: [{ type: 'text', text: 'xong' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'xong', session_id: id, usage: { input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 10 }, total_cost_usd: 0.01 * n });
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  if (!stream) return;
  for (let i; (i = buf.indexOf('\\n')) >= 0;) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const o = line.trim() && JSON.parse(line); if (o?.type === 'user') answer(typeof o.message.content === 'string' ? o.message.content : o.message.content.map((c) => c.text ?? '').join(''), o); else if (o?.type === 'control_request') out({ type: 'control_response', response: { subtype: 'success', request_id: o.request_id, response: {} } }); }
});
process.stdin.on('end', () => { if (!stream) answer(buf); process.exitCode = 0; });
`);
if (process.platform === 'win32') writeFileSync(join(bin, 'claude.cmd'), '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');
else { writeFileSync(join(bin, 'claude'), readFileSync(join(bin, 'fake.mjs'))); chmodSync(join(bin, 'claude'), 0o755); }

const temp = join(root, 'temp'); mkdirSync(temp);
const go = (...args) => new Promise((done) => {
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, USERPROFILE: home, HOME: home, PATH: `${bin}${delimiter}${process.env.PATH ?? process.env.Path}` };
  if (process.platform === 'win32') delete env.Path;
  execFile(process.execPath, [join(import.meta.dirname, '..', 'tools', 'acvx-eval.mjs'), ...args], { env, timeout: 90_000 }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr }));
});

test('a run: ceiling kept, sessions dropped where asked, lessons given only in their mode, nothing private kept', { timeout: 100_000 }, async () => {
  const out = join(root, 'r.jsonl');
  const args = ['--out', out, '--tasks', 'bug-average,rf-split,fo-mind', '--modes', 'cli,acvx,nohint,learn', '--slots', '2'];
  const first = await go(...args, '--max-runs', '3');
  assert.equal(first.code, 1, first.stderr);
  assert.match(first.stdout, /Dừng sớm: đã đủ 3 lần chạy/);
  assert.equal(readResult(out).runs.length, 3);
  const rest = await go(...args, '--max-runs', '50');
  assert.equal(rest.code, 0, rest.stderr + rest.stdout);
  const { head, runs } = readResult(out);
  assert.deepEqual([head.version, head.cli, head.seed], [VERSION, '0.0.1 (Fake)', 1]);
  // bug-average: cli acvx nohint; rf-split: all four; fo-mind: acvx nohint (no cli; it has no lesson)
  assert.equal(runs.length, 9);
  assert.equal(new Set(runs.map((r) => r.order)).size, 9, 'none done twice');
  assert.deepEqual(runs.filter((r) => !r.ok), []);
  const one = runs.find((r) => r.task === 'bug-average' && r.mode === 'cli');
  assert.deepEqual([one.tokens, one.noTokens, one.calls, +one.cost.toFixed(4)], [{ input: 100, cached: 1000, output: 10 }, 0, 1, 0.01]);
  const moved = runs.filter((r) => r.task === 'fo-mind');
  assert.deepEqual(moved.map((r) => [r.handed, r.calls, r.turns.length]), [[1, 4, 4], [1, 4, 4]]);
  assert.deepEqual(runs.filter((r) => r.learned).map((r) => `${r.mode} ${r.task}`), ['learn rf-split']);
  const sent = readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(sent.filter((m) => m.text.includes('giữ nguyên tên và tham số')).length, 1, 'the lesson reached one run');
  assert.ok(sent.some((m) => !m.resumed && m.text.includes('Cấm dùng JavaScript') && m.text.includes('Bỏ gói Cao cấp đi')), 'a new session got what was said before');
  const kept = readFileSync(out, 'utf8');
  for (const s of [root, 'someone', 'acvxeval', 'Tách lib.js']) assert.ok(!kept.includes(s), s);
  assert.ok(!existsSync(join(home, '.acm')));
  assert.equal(readdirSync(temp).filter((d) => d.startsWith('acvxeval')).length, 0);
  const other = await go(...args, '--max-runs', '5', '--seed', '2');
  assert.match(other.stderr, /seed khác/);
  assert.deepEqual(readdirSync(temp).filter((d) => d.startsWith('acvxeval')), [], 'nor does one that could not go on leave its folder');
  const report = await go('--report', out);
  assert.match(report.stdout, /ACVX so với CLI gốc \(2 task, ít nhất 1 lần mỗi bên, chỉ để thăm dò\)/);
});
