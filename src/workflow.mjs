/*
 * Workflows: work you do again and again, written down as steps. Each step is one turn of a chat with
 * its own words and its own permission, or the project's check command, run by ACVX itself.
 *
 * Only the definition and the states are here, no process and no page: src/web/flows.mjs runs them.
 * A run never goes on past something you should see: a step that failed, was stopped or was cut off
 * with ACVX, asked you a question, or one that you marked to wait for you. It keeps its own copy of
 * the steps, so changing the workflow later does not change what a run may do.
 */
import { randomBytes } from 'node:crypto';

export const STEP_PERMISSIONS = ['plan', 'ask', 'edits', 'full'];
export const MAX_WORKFLOWS = 50;
export const MAX_STEPS = 12;
const INPUT = /\{\{\s*input\s*\}\}/g; // where what you type at the start goes

const agent = (title, permission, prompt, pause = false) => ({ kind: 'agent', title, permission, prompt, pause });
const check = (title) => ({ kind: 'check', title, pause: false });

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
    if (s?.kind === 'check') return { kind: 'check', title, pause };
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

/* A run: { id, name, input, lang, steps, at, state, why?, again?, results }.
 * state: running, paused (`why`), done, ended (by you). why: pause, question, failed, stopped,
 * closed (with ACVX), check (it did not pass), nocheck (the project has no command for it). */

export function beginRun(w, input = '', { lang = 'vi', now = Date.now() } = {}) {
  const text = String(input ?? '').trim().slice(0, 50_000);
  if (needsInput(w) && !text) throw new Error('Nhập yêu cầu cho quy trình này');
  return { id: randomBytes(4).toString('hex'), name: w.name, input: text, lang: lang === 'vi' ? 'vi' : 'en', steps: structuredClone(w.steps), at: 0, state: 'running', startedAt: now, results: [] };
}

const toNext = (run, result) => {
  const results = [...run.results];
  results[run.at] = result;
  const { why: _, again: __, note: ___, ...rest } = run;
  const at = run.at + 1;
  if (at >= run.steps.length) return { ...rest, results, at, state: 'done' };
  return run.steps[at].pause ? { ...rest, results, at, state: 'paused', why: 'pause' } : { ...rest, results, at, state: 'running' };
};

/** The step at hand is over. `outcome`: ok, or why the run stops here. `note`: a word about it. */
export function stepOver(run, outcome, note = '', now = Date.now()) {
  if (run.state !== 'running') return run; // you ended it meanwhile
  if (outcome === 'ok' || outcome === 'nothing') return toNext(run, { state: outcome, at: now });
  return { ...run, state: 'paused', why: outcome, note: note ? String(note).slice(0, 500) : undefined };
}

/** You go on. A step that did not get to its end is done again; it is told so. */
export function goOn(run) {
  if (run.state !== 'paused') throw new Error('Quy trình không ở trạng thái chờ');
  const { why, note: _, ...rest } = run;
  return { ...rest, state: 'running', ...(why === 'pause' ? {} : { again: true }) };
}
/** You answered its question, or go on with the turn that was cut off: the same step, still under way. */
export function backToStep(run) {
  const { why: _, note: __, ...rest } = run;
  return { ...rest, state: 'running' };
}
export function skipStep(run, now = Date.now()) {
  if (run.state !== 'paused') throw new Error('Quy trình không ở trạng thái chờ');
  return toNext(run, { state: 'skipped', at: now });
}
export const endRun = (run) => (run.state === 'done' ? run : { ...run, state: 'ended' });
export const isOpen = (run) => run?.state === 'running' || run?.state === 'paused';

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
