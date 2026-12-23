/*
 * Workflows: work you do again and again, written down as steps. Each step is one turn of a chat with
 * its own words and its own permission, or the project's check command, run by ACVX itself.
 *
 * Only the definition and the states are here, no process and no page: src/web/flows.mjs runs them.
 * A run never goes on past something you should see: a step that failed, was stopped or was cut off
 * with ACVX, asked you a question, or one that you marked to wait for you. It keeps its own copy of
 * the steps, so changing the workflow later does not change what a run may do.
 *
 * A check step says what is enough for it (`accept`): 'full', only a check that passed in full (verdict.js), or
 * 'partial', also one that ended well but left something open. One written before there was this choice says
 * neither: you are asked, before a step that may change anything. Whatever went on with less than a full pass,
 * by the rule or by your word, keeps saying so in its result.
 */
import { randomBytes } from 'node:crypto';

export const STEP_PERMISSIONS = ['plan', 'ask', 'edits', 'full'];
export const ACCEPTS = ['full', 'partial'];
export const MAX_WORKFLOWS = 50;
export const MAX_STEPS = 12;
const INPUT = /\{\{\s*input\s*\}\}/g; // where what you type at the start goes

const agent = (title, permission, prompt, pause = false) => ({ kind: 'agent', title, permission, prompt, pause });
const check = (title) => ({ kind: 'check', title, accept: 'full', pause: false });

/** Ready-made ones, in Vietnamese and, for every other language, in English. They cannot be changed; a copy can. */
const READY = {
  vi: [
    { id: 'fix', name: 'Sửa lỗi có kiểm chứng', steps: [
      agent('Tìm nguyên nhân', 'plan', 'Tìm nguyên nhân của lỗi sau, chưa sửa gì:\n\n{{input}}\n\nNêu bằng chứng (tệp, dòng, cách tái hiện) và cách sửa nhỏ nhất.'),
      agent('Sửa và viết test', 'edits', 'Sửa lỗi theo nguyên nhân vừa tìm được, thay đổi ít nhất có thể. Viết một test hỏng trước khi sửa và đạt sau khi sửa.', true),
      check('Kiểm tra'),
      agent('Xem lại', 'plan', 'Đọc lại toàn bộ thay đổi của các bước trên như một người review khó tính. Nêu lỗi còn lại nếu có, không sửa.'),
    ] },
    { id: 'feature', name: 'Thêm tính năng', steps: [
      agent('Lên kế hoạch', 'plan', 'Lên kế hoạch cho tính năng sau, chưa sửa gì:\n\n{{input}}\n\nNêu tệp sẽ đổi, dữ liệu cũ có bị ảnh hưởng không, và cách kiểm tra.'),
      agent('Làm', 'edits', 'Làm theo kế hoạch vừa thống nhất, kèm test cho phần mới.', true),
      check('Kiểm tra'),
    ] },
  ],
  en: [
    { id: 'fix', name: 'Fix a bug, verified', steps: [
      agent('Find the cause', 'plan', 'Find the cause of this bug, without changing anything yet:\n\n{{input}}\n\nGive the evidence (files, lines, how to reproduce it) and the smallest fix.'),
      agent('Fix it and write a test', 'edits', 'Fix the bug by the cause you just found, changing as little as possible. Write a test that fails before the fix and passes after it.', true),
      check('Check'),
      agent('Review', 'plan', 'Read all the changes of the steps above again as a strict reviewer. Name what is still wrong, if anything; do not fix it.'),
    ] },
    { id: 'feature', name: 'Add a feature', steps: [
      agent('Plan', 'plan', 'Plan this feature, without changing anything yet:\n\n{{input}}\n\nName the files that will change, whether existing data is affected, and how to check it.'),
      agent('Build it', 'edits', 'Do what the plan we just agreed on says, with tests for what is new.', true),
      check('Check'),
    ] },
  ],
};
const ready = (lang) => READY[lang === 'vi' ? 'vi' : 'en'];

/** A workflow from the page, checked. Throws with a message for you. */
export function normalizeWorkflow(input, prev = null) {
  const name = String(input?.name ?? '').trim().slice(0, 80);
  if (!name) throw new Error('Đặt tên cho quy trình');
  const list = Array.isArray(input?.steps) ? input.steps : [];
  if (!list.length) throw new Error('Quy trình cần ít nhất một bước');
  if (list.length > MAX_STEPS) throw new Error(`Quy trình có tối đa ${MAX_STEPS} bước`);
  const steps = list.map((s, i) => {
    const n = i + 1;
    const title = String(s?.title ?? '').trim().slice(0, 80) || `Bước ${n}`;
    const pause = i > 0 && Boolean(s?.pause); // the first one starts when you start it
    if (s?.kind === 'check') {
      if (s.accept !== undefined && !ACCEPTS.includes(s.accept)) throw new Error(`Bước ${n}: chọn kết quả nào thì được đi tiếp`);
      return { kind: 'check', title, accept: s.accept ?? 'full', pause };
    }
    const prompt = String(s?.prompt ?? '').trim().slice(0, 20_000);
    if (!prompt) throw new Error(`Bước ${n}: nhập việc cần làm`);
    // never taken from the chat or guessed: a step says itself what it may do
    if (!STEP_PERMISSIONS.includes(s?.permission)) throw new Error(`Bước ${n}: chọn quyền cho bước này`);
    return { kind: 'agent', title, permission: s.permission, prompt, pause };
  });
  return { id: prev?.id ?? randomBytes(4).toString('hex'), name, steps };
}

const own = (cfg) => (Array.isArray(cfg.workflows) ? cfg.workflows : []);
export const listWorkflows = (cfg, lang = 'vi') => [...ready(lang).map((w) => ({ ...w, builtin: true })), ...own(cfg)].map((w) => ({ ...w, input: needsInput(w) }));
export const needsInput = (w) => w.steps.some((s) => s.kind === 'agent' && s.prompt.search(INPUT) >= 0);

/** Adds a workflow, or replaces the one with `id`. Changes `cfg`; the caller saves it. */
export function putWorkflow(cfg, input, id = null) {
  const mine = own(cfg);
  const at = id === null ? -1 : mine.findIndex((w) => w.id === id);
  if (id !== null && at < 0) throw new Error('Không có quy trình này, hoặc là mẫu có sẵn');
  if (id === null && mine.length >= MAX_WORKFLOWS) throw new Error(`Lưu tối đa ${MAX_WORKFLOWS} quy trình`);
  const w = normalizeWorkflow(input, at < 0 ? null : mine[at]);
  cfg.workflows = at < 0 ? [...mine, w] : mine.map((x, i) => (i === at ? w : x));
  return w;
}
export function dropWorkflow(cfg, id) {
  if (!own(cfg).some((w) => w.id === id)) throw new Error('Không có quy trình này, hoặc là mẫu có sẵn');
  cfg.workflows = own(cfg).filter((w) => w.id !== id);
}

/* A run: { id, name, input, lang, steps, at, state, why?, begun?, again?, results }. `begun`: the agent was sent this step.
 * state: running, paused (`why`), done, ended (by you). why: pause, question, failed, stopped,
 * closed (with ACVX), check (it did not pass), nocheck (the project has no command for it), partial (it passed
 * in part, which is not enough here), policy (the same, and the step does not say whether it is), stale (it passed,
 * and files changed before the step that rests on it began).
 * results: { state: ok | nothing | skipped, at }, of a check also { cp } the change it looked at, and { part, by }
 * when less than a full pass was enough: why, and whether the 'rule' of the step said so or 'you'. */

export function beginRun(w, input = '', { lang = 'vi', now = Date.now() } = {}) {
  const text = String(input ?? '').trim().slice(0, 50_000);
  if (needsInput(w) && !text) throw new Error('Nhập yêu cầu cho quy trình này');
  return { id: randomBytes(4).toString('hex'), name: w.name, input: text, lang: lang === 'vi' ? 'vi' : 'en', steps: structuredClone(w.steps), at: 0, state: 'running', startedAt: now, results: [] };
}

const toNext = (run, result) => {
  const results = [...run.results];
  results[run.at] = result;
  const { why: _, again: __, note: ___, begun: ____, ...rest } = run;
  const at = run.at + 1;
  if (at >= run.steps.length) return { ...rest, results, at, state: 'done' };
  return run.steps[at].pause ? { ...rest, results, at, state: 'paused', why: 'pause' } : { ...rest, results, at, state: 'running' };
};

/** A check held back that you may let through: what it was worth is kept with the run until then. */
const HELD = ['partial', 'policy', 'stale'];
const free = ({ held: _, ...run }) => run;

/** What a check that ended is for this step: the outcome for stepOver(). `got`: { state, why } as of verdict.js. */
export function checkOutcome(run, got) {
  if (got.state === 'passed') return 'ok';
  if (got.state !== 'partial') return 'check';
  const { accept } = run.steps[run.at];
  if (accept === 'partial') return 'ok';
  // not said: ask, unless nothing that follows may change a thing
  if (accept === undefined) return run.steps.slice(run.at + 1).some((s) => s.kind === 'agent' && s.permission !== 'plan') ? 'policy' : 'ok';
  return 'partial';
}

/**
 * The check step whose result the step at hand rests on, or null: the last one, with nothing but steps that only
 * read in between. A step that only reads needs none, nor does one that was begun already or that you let through.
 */
export function restsOn(run) {
  const s = run.steps[run.at];
  if (s?.kind !== 'agent' || s.permission === 'plan' || run.begun) return null;
  for (let i = run.at - 1; i >= 0; i -= 1) {
    if (run.steps[i].kind === 'check') return run.results[i]?.state === 'ok' && run.results[i].cp && run.results[i].by !== 'you' ? i : null;
    if (run.steps[i].permission !== 'plan') return null;
  }
  return null;
}
/** What check step `i` saw is no longer what is there: the run waits at that step again. */
export function backToCheck(run, i) {
  const { state: _, at: __, ...held } = run.results[i];
  return { ...run, at: i, results: run.results.slice(0, i), state: 'paused', why: 'stale', held: { ...held, part: 'stale' } };
}
/** You go on with less than a full pass. */
export function letThrough(run, now = Date.now()) {
  if (run.state !== 'paused' || !HELD.includes(run.why)) throw new Error('Quy trình không chờ bạn quyết định kết quả kiểm tra');
  return toNext(free(run), { state: 'ok', at: now, ...run.held, by: 'you' });
}

/** The step at hand is over. `outcome`: ok, or why the run stops here. `note`: a word about it. */
export function stepOver(run, outcome, note = '', now = Date.now(), more = {}) {
  if (run.state !== 'running') return run; // you ended it meanwhile
  if (outcome === 'ok' || outcome === 'nothing') return toNext(run, { state: outcome, at: now, ...more });
  return { ...run, state: 'paused', why: outcome, note: note ? String(note).slice(0, 500) : undefined, ...(HELD.includes(outcome) ? { held: more } : {}) };
}

/** You go on. A step that did not get to its end is done again; it is told so. */
export function goOn(run) {
  if (run.state !== 'paused') throw new Error('Quy trình không ở trạng thái chờ');
  const { why, note: _, ...rest } = free(run);
  return { ...rest, state: 'running', ...(why === 'pause' ? {} : { again: true }) };
}
/** You answered its question, or go on with the turn that was cut off: the same step, still under way. */
export function backToStep(run) {
  const { why: _, note: __, ...rest } = free(run);
  return { ...rest, state: 'running' };
}
export function skipStep(run, now = Date.now()) {
  if (run.state !== 'paused') throw new Error('Quy trình không ở trạng thái chờ');
  return toNext(free(run), { state: 'skipped', at: now });
}
export const endRun = (run) => (run.state === 'done' ? run : { ...run, state: 'ended' });
export const isOpen = (run) => run?.state === 'running' || run?.state === 'paused';
/** Whether a run read from disk says of every step what it may do. One that does not is not run: a gap is not a yes. */
export const isSound = (run) => Array.isArray(run?.steps) && run.steps.length > 0 && Number.isInteger(run.at) && run.at >= 0
  && run.at < run.steps.length + (isOpen(run) ? 0 : 1) && run.steps.every((s) => s?.kind === 'check' || (typeof s?.prompt === 'string' && STEP_PERMISSIONS.includes(s.permission)));

/** What the agent is sent for the step at hand; you see the same words in the chat. */
export function stepMessage(run) {
  const s = run.steps[run.at];
  // a function: "$&" in what you typed stays what it is
  const body = s.prompt.replace(INPUT, () => run.input);
  const cmd = /^\/(team|solo)\s+/.exec(body); // one agent or a team, as in any message
  const vi = run.lang === 'vi';
  const head = `${vi ? 'Bước' : 'Step'} ${run.at + 1}/${run.steps.length} · ${s.title}`;
  const again = !run.again ? '' : vi
    ? '\n\nBước này đã bắt đầu trước đó nhưng chưa xong. Xem phần đã làm (tệp, git diff) rồi làm tiếp phần còn thiếu, đừng làm lại từ đầu.'
    : '\n\nThis step was started before and did not get to its end. Look at what is done already (files, git diff) and do what is missing, not everything again.';
  return `${cmd ? `/${cmd[1]} ` : ''}${head}\n\n${cmd ? body.slice(cmd[0].length) : body}${again}`;
}
