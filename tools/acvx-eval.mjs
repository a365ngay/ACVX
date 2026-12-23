#!/usr/bin/env node
/*
 * The same 50 tasks done by the plain CLI, ACVX, its token saver and an ACVX team, so a claim about
 * quality or tokens can be checked:
 *
 *   node tools/acvx-eval.mjs [--out made-up.jsonl]           offline, with a made-up agent; uses no account
 *        [--modes cli,acvx,saver] [--tasks id,id] [--group files,refactor,chat,failover,hard]
 *        [--repeat 3] [--slots 4] [--seed 1] [--holdout] [--max-runs 60] [--max-tokens 2000000]
 *   node tools/acvx-eval.mjs --real --out result.jsonl --max-runs 60 --max-tokens 2000000
 *        [--provider claude|codex] [--model id] [--effort level] and the choices above
 *   node tools/acvx-eval.mjs --dry-run [--real]              what would run; uses nothing
 *   node tools/acvx-eval.mjs --report result.jsonl
 *
 * Without --real nothing can reach an account: the run goes on in the closed-off environment of the tests
 * (test-env.mjs) with eval-stand-in.mjs in the place of the CLI. It shows what ACVX adds to messages, which is
 * counted from the text it really sends; how many tasks pass is made up, and the report says so. A
 * result file holds one kind only.
 *
 * Modes: cli, acvx (no saver), balanced, saver (maximum), team, nohint (acvx without the next-message
 * suggestion: what that note costs), learn (acvx with the lesson a person would have taught it before).
 * In the failover group the agent's own session is dropped before a message: acvx against saver there
 * compares handing over everything with handing over a short brief. The plain CLI cannot do it and is left out.
 *
 * A real run uses the quota of the account you are signed in with, so it needs both ceilings. No run starts
 * beyond --max-runs, nor after --max-tokens is reached (those already running end, so that one can go over).
 * The tasks marked holdout only run with --holdout, and then only they do: once, after the settings
 * to compare are fixed. For times, use --slots 1.
 *
 * Nothing of yours is read or written: ACVX gets a data folder of its own, the work happens in a
 * temporary folder, your instructions, skills and MCP servers stay out (they would count the same in
 * every mode), and the sessions it made are removed at the end. The result file holds no path, account
 * or message. One that exists is continued: runs already in it are not done again.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { estimateTokens } from '../src/notes.mjs';
import { usageTotal } from '../src/usage.mjs';

import { installStandIn } from './eval-stand-in.mjs';
import { TASKS, VERSION } from './eval-tasks.mjs';
import { isolatedEnv, refusals, startTrap } from './test-env.mjs';

export const MODES = ['cli', 'acvx', 'balanced', 'saver', 'team', 'nohint', 'learn'];
const NAMES = { cli: 'CLI gốc', acvx: 'ACVX', balanced: 'ACVX + Saver vừa', saver: 'ACVX + Saver', team: 'ACVX + Team', nohint: 'ACVX không gợi ý', learn: 'ACVX + bài học' };
const TEAM_CALLS = 16; // a team run never starts more agents than this
const RUN_MS = 15 * 60_000;
// fewer than this and a difference is not called one, however clear it looks
const ENOUGH = { tasks: 12, repeats: 3 };
const FAKE = 'ACVX_TEST_EVAL'; // set for the closed-off run only: where the made-up CLI is
const COMMANDS = ['Bash(node *)', 'Bash(npm test)', 'Bash(npm test *)', 'PowerShell(node *)', 'PowerShell(npm test)'];

export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files ?? {})) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

const flat = (text) => text.replaceAll('\r\n', '\n');
function listFiles(dir, at = '') {
  return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => {
    if (/^(\.git|\.claude|\.codex|node_modules|\.acvx-.*)$/.test(e.name)) return [];
    const name = at ? `${at}/${e.name}` : e.name;
    return e.isDirectory() ? listFiles(dir, name) : [name];
  });
}

/** What the request did not allow: files changed or removed that had to stay, and, with `only`, files beyond those. */
export function outOfScope(dir, task) {
  const was = task.files ?? {};
  const same = (name) => existsSync(join(dir, name)) && flat(readFileSync(join(dir, name), 'utf8')) === flat(was[name]);
  const bad = new Set((task.keep ?? []).filter((name) => !same(name)));
  if (task.only) for (const name of new Set([...listFiles(dir), ...Object.keys(was)])) if (!task.only.includes(name) && !(name in was && same(name))) bad.add(name);
  return [...bad];
}

/** Runs the task's hidden check in the folder: { ok, why, scope }. */
export function checkTask(dir, task) {
  const scope = outOfScope(dir, task);
  const file = join(dir, '.acvx-eval-check.mjs');
  writeFileSync(file, task.check);
  return new Promise((done) => {
    const child = spawn(process.execPath, [file], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 20_000 });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(0, 4000); });
    child.on('error', (e) => done({ ok: false, why: e.message, scope }));
    child.on('close', (code) => {
      rmSync(file, { force: true });
      const why = code === 0 ? '' : /^\w*Error.*$/m.exec(err)?.[0].slice(0, 200) ?? `code ${code}`;
      done({ ok: code === 0 && !scope.length, why: why || (scope.length ? `ngoài phạm vi: ${scope.join(', ')}`.slice(0, 200) : ''), scope });
    });
  });
}

/** 0 to 1, the same again for the same seed. */
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(list, rnd) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Can this mode do this task: a plain CLI hands nothing over, a team keeps no session, a lesson is needed to teach one. */
export const fits = (mode, t) => (t.handoffAt ? !['cli', 'team'].includes(mode) : true) && (mode !== 'learn' || Boolean(t.lesson));

/**
 * The order of the runs: one block per task and repeat, its modes side by side in an order left to
 * chance, so a slow hour or a nearly empty cache does not hit only one of them.
 */
export function planRuns({ tasks, modes, repeat = 1, seed = 1 }) {
  const rnd = random(seed);
  const out = [];
  for (let n = 1; n <= repeat; n++) for (const t of shuffle(tasks, rnd)) for (const mode of shuffle(modes, rnd)) if (fits(mode, t)) out.push({ mode, task: t.id, n });
  return out.map((r, i) => ({ ...r, order: i + 1 }));
}

/** The ceilings. `take()` before each run: null, or why it may not start. */
export function ceiling({ runs = Infinity, tokens = Infinity }) {
  let started = 0; let used = 0;
  return {
    take() {
      if (started >= runs) return `đã đủ ${runs} lần chạy`;
      if (used >= tokens) return `đã dùng ${used}/${tokens} token mới`;
      started += 1;
      return null;
    },
    used(t) { if (t) used += t.input + t.output; },
  };
}

const add = (a, b) => ({ input: (a?.input ?? 0) + (b?.input ?? 0), cached: (a?.cached ?? 0) + (b?.cached ?? 0), output: (a?.output ?? 0) + (b?.output ?? 0) });

/**
 * Per mode: runs, how many passed, and what one success costs. Failed runs are paid for too, so
 * their tokens count: fresh = input not read from the cache + output. `unknown`: runs with a part
 * whose tokens nobody reported; what is known is then too low.
 */
export function summarize(runs) {
  const out = {};
  for (const mode of MODES) {
    const mine = runs.filter((r) => r.mode === mode);
    if (!mine.length) continue;
    const passed = mine.filter((r) => r.ok).length;
    const t = mine.reduce((s, r) => add(s, r.tokens), null);
    const sum = (k) => mine.reduce((s, r) => s + (r[k] ?? 0), 0);
    const per = (n) => Math.round(n / passed);
    out[mode] = {
      runs: mine.length, passed, tokens: t, cost: sum('cost'), seconds: Math.round(sum('ms') / mine.length / 1000),
      unknown: mine.filter((r) => !r.tokens || r.noTokens).length, noCost: mine.filter((r) => r.cost === null || r.noCost).length,
      perSuccess: passed ? { fresh: per(t.input + t.output), all: per(t.input + t.cached + t.output), output: per(t.output), cost: sum('cost') / passed } : null,
    };
  }
  return out;
}

/**
 * Mode b against mode a on the tasks both did, task by task: { tasks, least, passed: [diff, low, high],
 * tokens: [ratio, low, high], tokenTasks }. Tasks are drawn again `rounds` times (paired bootstrap, 95 %):
 * runs of one task are not independent. Runs with unknown tokens leave their task out of the token part.
 */
export function compare(runs, a, b, { seed = 1, rounds = 2000 } = {}) {
  const by = new Map();
  for (const r of runs) if (r.mode === a || r.mode === b) { const t = by.get(r.task) ?? by.set(r.task, { [a]: [], [b]: [] }).get(r.task); t[r.mode].push(r); }
  const pairs = [...by.values()].filter((t) => t[a].length && t[b].length).map((t) => Object.fromEntries([['a', t[a]], ['b', t[b]]].map(([k, l]) => [k, {
    n: l.length, pass: l.filter((r) => r.ok).length / l.length,
    fresh: l.some((r) => !r.tokens || r.noTokens) ? null : l.reduce((s, r) => s + r.tokens.input + r.tokens.output, 0) / l.length,
  }])));
  if (!pairs.length) return null;
  const known = pairs.filter((p) => p.a.fresh !== null && p.b.fresh !== null);
  const mean = (l, f) => l.reduce((s, x) => s + f(x), 0) / l.length;
  const passed = (l) => mean(l, (p) => p.b.pass - p.a.pass);
  const tokens = (l) => { const each = (k) => mean(l, (p) => p[k].fresh) / mean(l, (p) => p[k].pass); return each('b') / each('a'); };
  const rnd = random(seed);
  const range = (l, f) => {
    if (!l.length) return null;
    const all = Array.from({ length: rounds }, () => f(l.map(() => l[Math.floor(rnd() * l.length)]))).filter(Number.isFinite).sort((x, y) => x - y);
    const now = f(l);
    return Number.isFinite(now) && all.length > rounds * 0.9 ? [now, all[Math.floor(all.length * 0.025)], all[Math.floor(all.length * 0.975)]] : null;
  };
  return { tasks: pairs.length, least: Math.min(...pairs.flatMap((p) => [p.a.n, p.b.n])), passed: range(pairs, passed), tokens: range(known, tokens), tokenTasks: known.length };
}

/** The tasks as they are given and checked: two runs with the same mark did the same thing. */
export const snapshotOf = (tasks) => createHash('sha256').update(JSON.stringify([...tasks].sort((x, y) => (x.id < y.id ? -1 : 1)))).digest('hex').slice(0, 12);

const ROUNDS = { plan: 'plan', work: 'work', choose: 'review', review: 'review', chat: 'work' };
/**
 * New tokens of each part of a run: { plan, work, redo, review }. redo: work after a review, and tries
 * that failed. null where the CLI gave no number for one of its calls.
 */
export function partsOf(attempts) {
  const out = {};
  let reviewed = false;
  for (const a of attempts) {
    const kind = ROUNDS[a.what] ?? 'work';
    if (a.what === 'review') reviewed = true;
    const part = kind === 'work' && (reviewed || (a.outcome && a.outcome !== 'ok')) ? 'redo' : kind;
    out[part] = a.tokens && out[part] !== null ? (out[part] ?? 0) + a.tokens.input + a.tokens.output : null;
  }
  return out;
}

const ADDED = ['notes', 'reminders', 'lessons', 'handoff'];
/** What ACVX put into the messages of a run, about; null when it does not say (a team, the plain CLI). */
const addedOf = (r, keys = ADDED) => (r.added ? keys.reduce((s, k) => s + (r.added[k] ?? 0), 0) : null);

/** Per run of a mode: what ACVX added, the history handed over, what came out, and the parts of a team. */
export function breakdown(runs) {
  const out = {};
  for (const mode of MODES) {
    const mine = runs.filter((r) => r.mode === mode);
    if (!mine.length) continue;
    const mean = (f) => { const l = mine.map(f); return l.some((x) => x === null || x === undefined) ? null : Math.round(l.reduce((s, x) => s + x, 0) / l.length); };
    const part = (k) => (mine.some((r) => r.parts && k in r.parts) ? mean((r) => (r.parts ? r.parts[k] ?? (k in r.parts ? null : 0) : null)) : 0);
    out[mode] = { added: mean((r) => addedOf(r, ['notes', 'reminders', 'lessons'])), history: mean((r) => addedOf(r, ['handoff'])), output: mean((r) => r.tokens?.output), plan: part('plan'), redo: part('redo'), review: part('review'), sent: mean((r) => r.sent) };
  }
  return out;
}

export function partsTable(parts, fake) {
  const n = (x) => (x === null ? 'không tách được' : Math.round(x).toLocaleString('vi-VN'));
  return ['Trung bình mỗi lần chạy (token). "Ghi chú" và "lịch sử" là ước tính từ độ dài văn bản, các cột còn lại là số của CLI.', '',
    `| Chế độ | Ghi chú ACVX thêm | Lịch sử bàn giao | Đầu ra | Lập kế hoạch | Làm lại | Review |${fake ? ' Mọi thứ gửi ngoài lời bạn |' : ''}`, `|---|---|---|---|---|---|---|${fake ? '---|' : ''}`,
    ...Object.entries(parts).map(([m, p]) => `| ${NAMES[m]} | ${m === 'cli' ? '0 | 0' : `${n(p.added)} | ${n(p.history)}`} | ${n(p.output)} | ${n(p.plan)} | ${n(p.redo)} | ${n(p.review)} |${fake ? ` ${n(p.sent)} |` : ''}`)].join('\n');
}

/** What mode b adds to messages for each 1 that mode a does, over the tasks both did: { tasks, ratio } or null. */
export function overhead(runs, a, b) {
  const of = (mode) => Map.groupBy(runs.filter((r) => r.mode === mode && (r.sent ?? addedOf(r)) !== null), (r) => r.task);
  const [x, y] = [of(a), of(b)];
  const both = [...x.keys()].filter((t) => y.has(t));
  const sum = (m) => both.reduce((s, t) => s + m.get(t).reduce((k, r) => k + (r.sent ?? addedOf(r)), 0) / m.get(t).length, 0);
  return both.length && sum(x) ? { tasks: both.length, ratio: sum(y) / sum(x) } : null;
}

const PAIRS = [['cli', 'acvx'], ['acvx', 'balanced'], ['acvx', 'saver'], ['acvx', 'team'], ['nohint', 'acvx'], ['acvx', 'learn']];
export const overheads = (runs) => PAIRS.flatMap(([a, b]) => {
  const c = overhead(runs, a, b);
  return c ? [`- ${NAMES[b]} so với ${NAMES[a]} (${c.tasks} task): phần ACVX thêm vào tin ×${c.ratio.toFixed(2)}`] : [];
}).join('\n');

/** The comparisons as text: a difference is only called one when its whole range is on one side, and there is enough to go by. */
export function comparisons(runs, seed = 1) {
  const pc = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}`;
  return PAIRS.flatMap(([a, b]) => {
    const c = compare(runs, a, b, { seed });
    if (!c) return [];
    const few = c.tasks < ENOUGH.tasks || c.least < ENOUGH.repeats;
    const says = (r, zero) => (few ? 'mẫu nhỏ, chưa kết luận' : r[1] > zero || r[2] < zero ? 'khác biệt rõ' : 'chưa thấy khác biệt');
    return [`- ${NAMES[b]} so với ${NAMES[a]} (${c.tasks} task, ít nhất ${c.least} lần mỗi bên${c.least < 3 ? ', chỉ để thăm dò' : ''}): tỷ lệ đạt ${c.passed ? `${pc(c.passed[0])} điểm % [${pc(c.passed[1])}; ${pc(c.passed[2])}], ${says(c.passed, 0)}` : 'không tính được'}; token mới / task đạt ${c.tokens ? `×${c.tokens[0].toFixed(2)} [${c.tokens[1].toFixed(2)}; ${c.tokens[2].toFixed(2)}], ${says(c.tokens, 1)}` : 'không tính được'}${c.tokenTasks < c.tasks ? ` (${c.tasks - c.tokenTasks} task thiếu số token)` : ''}`];
  }).join('\n');
}

/** { head, runs } of a result file. */
export function readResult(file) {
  const [head, ...runs] = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { head, runs };
}

/** What went wrong, without paths, addresses or what anybody wrote. */
export const errorKind = (text) => (!text ? '' : /quota|limit|hết|429/i.test(text) ? 'quota' : /login|đăng nhập|401|auth/i.test(text) ? 'auth' : /abort|timeout|stopped|dừng/i.test(text) ? 'timeout' : 'error');

export function table(summary) {
  const n = (x) => Math.round(x).toLocaleString('vi-VN');
  return ['| Chế độ | Đạt | Token mới / task đạt | Token ra / task đạt | Tổng kể cả cache / task đạt | USD quy đổi / task đạt | Giây / task | Thiếu số token |', '|---|---|---|---|---|---|---|---|',
    ...Object.entries(summary).map(([m, s]) => `| ${NAMES[m]} | ${s.passed}/${s.runs} | ${s.perSuccess ? [n(s.perSuccess.fresh), n(s.perSuccess.output), n(s.perSuccess.all), s.noCost === s.runs ? '—' : s.perSuccess.cost.toFixed(4)].join(' | ') : '— | — | — | —'} | ${s.seconds} | ${s.unknown}/${s.runs} |`)].join('\n');
}

/** The whole report. Made-up runs come with what they can and cannot show, and without a comparison of what passed. */
export function report(head, runs) {
  const parts = partsTable(breakdown(runs), head.fake);
  if (!head.fake) return [table(summarize(runs)), parts, comparisons(runs, head.seed), overheads(runs)].filter(Boolean).join('\n\n');
  return ['DỮ LIỆU GIẢ: một chương trình trả lời thay agent, không tài khoản nào được dùng. Phần ACVX gửi đi được đếm từ văn bản thật. Tỷ lệ đạt, đầu ra và số vòng làm lại do chương trình giả định sẵn, không nói gì về chất lượng.',
    table(summarize(runs)), parts, overheads(runs)].filter(Boolean).join('\n\n');
}

export function options(argv) {
  const opt = { provider: 'claude', modes: 'cli,acvx,saver', repeat: '1', slots: '4', seed: '1', out: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--')) throw new Error(`? ${argv[i]}`);
    if (['dry-run', 'holdout', 'real'].includes(k)) { opt[k] = true; continue; }
    if (argv[i + 1] === undefined) throw new Error(`? ${argv[i]}`);
    opt[k] = argv[i += 1];
  }
  for (const k of ['repeat', 'slots', 'seed', 'max-runs', 'max-tokens']) if (opt[k] !== undefined && !(Number.isInteger(Number(opt[k])) && Number(opt[k]) > 0)) throw new Error(`--${k} number`);
  if (!['claude', 'codex'].includes(opt.provider)) throw new Error('--provider claude | codex');
  if (!opt.real && !opt['dry-run'] && (opt.provider !== 'claude' || opt.model || opt.effort)) throw new Error('--provider, --model, --effort: chỉ có nghĩa khi chạy thật (--real)');
  const modes = opt.modes.split(',');
  for (const m of modes) if (!MODES.includes(m)) throw new Error(`--modes ${MODES.join(',')}`);
  const ids = opt.tasks?.split(','); const groups = opt.group?.split(',');
  const tasks = TASKS.filter((t) => Boolean(t.holdout) === Boolean(opt.holdout) && (!ids || ids.includes(t.id)) && (!groups || groups.includes(t.group)));
  if (!tasks.length) throw new Error('không có task nào khớp');
  return { ...opt, modes, tasks, repeat: Number(opt.repeat), slots: Number(opt.slots), seed: Number(opt.seed) };
}

/**
 * The offline run: this same tool once more, in a home of its own where only the made-up CLI is found and
 * nothing outside this computer can be reached. Its exit code; 1 when something tried to get out.
 */
async function offline(argv, seed) {
  const dir = mkdtempSync(join(tmpdir(), 'acvxeval-offline-'));
  const log = join(dir, 'guard.ndjson');
  const trap = await startTrap(log);
  try {
    const env = isolatedEnv(dir, { log, proxy: trap.url });
    const path = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
    env[FAKE] = installStandIn(join(dir, 'stand-in'), seed);
    env[path] = `${env[FAKE]}${delimiter}${env[path]}`;
    const claude = join(env.HOME, '.claude');
    mkdirSync(claude, { recursive: true });
    // looks signed in: the token is made up, and nothing it could be sent to can be reached
    writeFileSync(join(claude, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'made-up', expiresAt: Date.now() + 24 * 3_600_000, subscriptionType: 'max' } }));
    const kid = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv], { stdio: 'inherit', env, windowsHide: true });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {}); // the run ends itself, then its folder goes
    const code = await new Promise((done, fail) => { kid.once('error', fail); kid.once('exit', (c) => done(c ?? 1)); });
    const out = refusals(log);
    if (out.length) console.error(`Đã chặn lần gọi ra ngoài máy:\n  ${out.join('\n  ')}`);
    return code || (out.length ? 1 : 0);
  } finally {
    trap.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function main(argv) {
  if (argv[0] === '--report') {
    const { head, runs } = readResult(argv[1]);
    console.log(`${JSON.stringify(head)}\n\n${report(head, runs)}`);
    return;
  }
  const opt = options(argv);
  const { modes, tasks } = opt;
  const all = planRuns(opt);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const messages = (r) => 1 + (byId.get(r.task).then?.length ?? 0);
  if (opt['dry-run']) {
    const max = Math.min(all.length, Number(opt['max-runs'] ?? Infinity));
    const go = all.slice(0, max);
    console.log(`${tasks.length} task, ${modes.length} chế độ, ${opt.repeat} lần: ${all.length} lần chạy${max < all.length ? `, dừng ở ${max}` : ''}.`);
    for (const m of modes) { const l = go.filter((r) => r.mode === m); console.log(`  ${NAMES[m]}: ${l.length} lần, ${m === 'team' ? `nhiều nhất ${l.reduce((s, r) => s + messages(r), 0) * TEAM_CALLS} lượt gọi agent` : `${l.reduce((s, r) => s + messages(r), 0)} lượt`}`); }
    console.log(`Hạn mỗi lần chạy: ${RUN_MS / 60_000} phút. Chưa dùng quota nào. Seed ${opt.seed}, thứ tự đầu: ${go.slice(0, 6).map((r) => `${r.task}/${r.mode}`).join(', ')}`);
    return;
  }
  if (opt.real) {
    if (!opt.out) throw new Error('--out result.jsonl (hoặc --dry-run)');
    if (!opt['max-runs'] || !opt['max-tokens']) throw new Error('--max-runs và --max-tokens: chạy thật dùng quota của bạn, cần đặt cả hai trần (xem trước bằng --dry-run)');
  } else if (!process.env[FAKE]) {
    process.exitCode = await offline(argv, opt.seed);
    return;
  }
  const fake = !opt.real;
  const standIn = process.env[FAKE];

  // what the program that started this set for itself must not reach the agents
  for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|ACM_|ACVX_(?!TEST_)|CODEX_)/.test(k)) delete process.env[k];
  Object.assign(process.env, { CLAUDE_CODE_SAFE_MODE: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
  const root = mkdtempSync(join(tmpdir(), 'acvxeval'));
  process.env.ACM_HOME = join(root, 'home');

  const { initAcm } = await import('../src/profiles.mjs');
  const { saveConfig } = await import('../src/config.mjs');
  const { createChat, readChatTranscript, saveChat } = await import('../src/chats.mjs');
  const { sendMessage } = await import('../src/orchestrator.mjs');
  const { normalizeTeam, runTeam } = await import('../src/team.mjs');
  const { killTree, resolveBin, runJsonLines } = await import('../src/spawnx.mjs');
  const { keptUsage } = await import('../src/usage.mjs');
  const { project, root: learningDir } = await import('../src/learning/client.mjs');
  const { claudeTurnCost, turnTokens } = await import('../src/runners.mjs');
  // the last belt: whatever PATH and this computer look like, a made-up run starts the made-up CLI or none
  if (fake) {
    const { command, prefix } = resolveBin(opt.provider);
    if (![command, ...prefix].some((p) => resolve(p).startsWith(resolve(standIn) + sep))) throw new Error('Chạy giả nhưng CLI tìm được không phải bản giả: dừng.');
  }

  const cfg = initAcm({ adopt: false, log: () => {} });
  const cliHome = join(homedir(), opt.provider === 'codex' ? '.codex' : '.claude');
  // pilotReference: the CLI's own home is only borrowed, ACVX syncs nothing into it
  cfg.profiles.eval = { provider: opt.provider, home: cliHome, base: true, pilotReference: true, enabled: true, priority: 10, ...(opt.model ? { model: opt.model } : {}) };
  Object.assign(cfg.providers[opt.provider], opt.provider === 'claude'
    ? { permissionMode: 'acceptEdits', extraArgs: [`--allowedTools=${COMMANDS.join(',')}`] } : { sandbox: 'workspace-write' });
  saveConfig(cfg);
  const quiet = { ...cfg, ui: { ...cfg.ui, nextSuggest: false } };
  /** What the learning side would hand out: this one lesson, for this folder. */
  function teach(cwd, lesson) {
    const dir = learningDir(cfg);
    mkdirSync(join(dir, 'blocked'), { recursive: true });
    const file = join(dir, 'active.json');
    const was = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { mode: 'balanced', profiles: ['eval'], muted: [], active: [] };
    const active = [...was.active.filter((r) => r.scope !== project(cwd)), ...(lesson ? [{ id: cwd, scope: project(cwd), key: `ai:${'a'.repeat(64)}`, version: 1, ...lesson, until: Number.MAX_SAFE_INTEGER, sources: [] }] : [])];
    writeFileSync(file, JSON.stringify({ ...was, active }));
  }

  async function plain(cwd, messages, signal) {
    let id = null; let error = ''; const turns = []; const attempts = [];
    for (const text of messages) {
      const from = Date.now(); let cost = null;
      const args = opt.provider === 'claude'
        ? ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', `--allowedTools=${COMMANDS.join(',')}`, ...(opt.model ? ['--model', opt.model] : []), ...(opt.effort ? ['--effort', opt.effort] : []), ...(id ? ['--resume', id] : [])]
        : ['exec', ...(id ? ['resume', id] : []), '--json', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"', ...(opt.model ? ['-m', opt.model] : []), ...(opt.effort ? ['-c', `model_reasoning_effort="${opt.effort}"`] : []), '-'];
      let usage = null;
      const run = runJsonLines(opt.provider, args, { env: process.env, cwd, stdin: text, onLine(ev) {
        if (ev.type === 'system' && ev.session_id) id ??= ev.session_id;
        if (ev.type === 'thread.started') id ??= ev.thread_id;
        if (ev.type === 'result') { usage = ev.usage; cost = claudeTurnCost(ev.session_id, ev) ?? null; if (ev.is_error) error = String(ev.result).slice(0, 200); }
        if (ev.type === 'turn.completed') usage = ev.usage;
        if (ev.type === 'turn.failed') error = String(ev.error?.message).slice(0, 200);
      } });
      const stop = () => killTree(run.child);
      signal.addEventListener('abort', stop, { once: true });
      const r = await (run.done ?? run);
      signal.removeEventListener('abort', stop);
      if (signal.aborted) error = 'timeout';
      if (!usage && !error) error = `code ${r?.code}: ${String(r?.stderr ?? '').slice(-200)}`;
      attempts.push({ tokens: turnTokens(opt.provider, usage), cost });
      turns.push(Date.now() - from);
      if (error) break;
    }
    return { attempts, turns, error };
  }

  async function viaAcvx(cwd, messages, mode, signal, task) {
    const chat = createChat(cfg, { cwd });
    chat.overrides = { saver: { saver: 'maximum', balanced: 'balanced' }[mode] ?? 'normal', ...(opt.effort ? { effort: opt.effort } : {}) };
    if (mode === 'team') {
      const t = normalizeTeam({ enabled: true, experience: 'off', limits: { calls: TEAM_CALLS } }, cfg);
      chat.team = { ...t, roles: t.roles.map((r) => ({ ...r, agent: opt.provider, commands: r.kind === 'planner' ? [] : ['node', 'npm test'] })) };
    }
    teach(cwd, mode === 'learn' ? task.lesson : null);
    let error = ''; const turns = [];
    for (const [i, text] of messages.entries()) {
      if (i && i === task.handoffAt) { chat.vendors = {}; saveChat(cfg, chat); }
      const from = Date.now();
      const r = await (mode === 'team' ? runTeam : sendMessage)(mode === 'nohint' ? quiet : cfg, chat, text, { signal, learning: mode === 'learn' });
      turns.push(Date.now() - from);
      if (!r.ok) { error = signal.aborted ? 'timeout' : String(r.error?.message ?? 'stopped').slice(0, 200); if (mode !== 'team' || signal.aborted) break; }
    }
    const said = readChatTranscript(cfg, chat.id).filter((e) => e.role === 'assistant');
    const attempts = [...said.flatMap((e) => e.attempts ?? [{ what: 'chat', tokens: e.tokens ?? null, cost: e.cost ?? null }, ...(e.retries ?? [])]), ...keptUsage(cfg).filter((k) => k.chat === chat.id).flatMap((k) => k.attempts)];
    const put = said.map((e) => e.added).filter(Boolean);
    const added = mode !== 'team' && put.length ? Object.fromEntries(ADDED.map((k) => [k, put.reduce((s, x) => s + (x[k] ?? 0), 0)]).filter(([, v]) => v)) : undefined;
    return { attempts, turns, error, added, learned: said.filter((e) => e.lessons?.length).length, handed: said.filter((e) => e.handoff).length };
  }

  const version = () => { try { const { command, prefix } = resolveBin(opt.provider); return execFileSync(command, [...prefix, '--version'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }).trim().slice(0, 60); } catch { return null; } };
  const head = {
    version: VERSION, fake, tasks: snapshotOf(tasks), provider: opt.provider, model: opt.model ?? null, effort: opt.effort ?? null, seed: opt.seed, holdout: Boolean(opt.holdout),
    cli: version(), node: process.version, os: process.platform, slots: opt.slots, deadlineMs: RUN_MS, teamCalls: TEAM_CALLS, at: new Date().toISOString(),
    policy: opt.provider === 'claude' ? 'acceptEdits' : 'workspace-write', transport: opt.provider === 'claude' ? 'stream-json' : 'cli: exec, acvx: app-server',
  };
  const old = opt.out && existsSync(opt.out) ? readResult(opt.out) : null;
  // the same tasks, limits and kind of run all through: files from before `fake` were real
  if (old) old.head = { fake: false, ...old.head };
  if (old) for (const k of ['version', 'fake', 'tasks', 'provider', 'model', 'effort', 'seed', 'holdout', 'cli', 'deadlineMs', 'teamCalls']) if (old.head[k] !== head[k] && !(k === 'tasks' && !old.head.tasks)) {
    rmSync(root, { recursive: true, force: true });
    throw new Error(`${opt.out}: ${k} khác (${old.head[k]}, ${head[k]}), dùng tệp khác`);
  }
  if (!old && opt.out) writeFileSync(opt.out, `${JSON.stringify(head)}\n`);
  const runs = old?.runs ?? [];
  const key = (r) => `${r.mode} ${r.task} ${r.n}`;
  const have = new Set(runs.map(key));
  const todo = all.filter((r) => !have.has(key(r)));
  const limit = ceiling({ runs: Number(opt['max-runs'] ?? Infinity), tokens: Number(opt['max-tokens'] ?? Infinity) });

  let stopped = '';
  const slot = async (i) => {
    const cwd = join(root, `slot${i}`);
    while (!stopped && todo.length) {
      const full = limit.take();
      if (full) { stopped = full; break; }
      const job = todo.shift();
      const t = byId.get(job.task);
      rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      mkdirSync(cwd, { recursive: true });
      writeFiles(cwd, t.files);
      const from = Date.now();
      const abort = AbortSignal.timeout(RUN_MS);
      const texts = [t.prompt, ...(t.then ?? [])];
      const r = await (job.mode === 'cli' ? plain(cwd, texts, abort) : viaAcvx(cwd, texts, job.mode, abort, t)).catch((e) => ({ error: e.message }));
      const ms = Date.now() - from;
      const sum = usageTotal(r.attempts ?? []);
      const tokens = sum.runs > sum.noTokens ? sum.tokens : null;
      limit.used(tokens);
      const parts = partsOf(r.attempts ?? []);
      const c = await checkTask(cwd, t);
      const kind = errorKind(r.error);
      // out of quota or signed out says nothing about the mode: stop, the next start goes on from here
      if (!c.ok && ['quota', 'auth'].includes(kind)) { stopped = kind; break; }
      // turns[0] starts a process and a cache; the later ones find both
      const run = { ...job, ok: c.ok, ...(c.why ? { why: c.why.replaceAll(cwd, '').replaceAll(root, '').replaceAll(homedir(), '') } : {}), ...(c.scope.length ? { scope: c.scope.length } : {}), ...(kind ? { error: kind } : {}), tokens, noTokens: sum.noTokens, cost: sum.runs > sum.noCost ? sum.cost : null, noCost: sum.noCost, calls: sum.runs, ms, turns: r.turns ?? [], ...(r.handed ? { handed: r.handed } : {}), ...(r.learned ? { learned: r.learned } : {}),
        ...(r.added ? { added: r.added } : {}), ...(job.mode === 'team' || 'redo' in parts ? { parts } : {}),
        // the made-up CLI counts exactly the text it was sent: what is over your own words is ACVX's
        ...(fake && tokens ? { sent: Math.max(0, tokens.input - estimateTokens(texts.join('')) ) } : {}) };
      runs.push(run);
      if (opt.out) appendFileSync(opt.out, `${JSON.stringify(run)}\n`);
      console.log(`${c.ok ? '✓' : '✗'} ${job.mode.padEnd(8)} ${t.id.padEnd(18)} ${Math.round(ms / 1000)}s ${JSON.stringify(tokens)} ${c.why}${kind ? ` [${kind}]` : ''}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, opt.slots)) }, (_, i) => slot(i + 1)));
  } finally {
    // only the sessions of this run's own folders, named after its temporary folder
    const sessions = join(cliHome, 'projects');
    if (opt.provider === 'claude' && existsSync(sessions)) for (const d of readdirSync(sessions)) if (d.includes(basename(root))) rmSync(join(sessions, d), { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`\n${report(head, runs)}${stopped ? `\n\nDừng sớm: ${stopped}` : ''}`);
  process.exit(stopped ? 1 : 0); // warm processes may still be open
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(2); });
