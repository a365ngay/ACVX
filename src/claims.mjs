/*
 * What an agent says it did, held against what ACVX saw of the same turn: the steps its CLI reported, the
 * exit codes and test counts of its checks, and the snapshots of the folder before and after.
 *
 * Fixed rules only, no model is asked: the same turn always gives the same answer, and it costs nothing.
 * They read Vietnamese and English; a reply in another language gets no claims, only the lists of files.
 * They would rather miss a claim than accuse wrongly: plans, questions, conditions, negations, quotes and
 * code are left out, and where ACVX cannot see enough the state is 'unclear', which is no accusation.
 *
 *   claims   what was said: { kind, text, state, why?, by? }
 *            state: backed, partial, unclear, unbacked (nothing seen that it rests on), contradicted
 *   hushed   a check that failed last, and the reply does not say so
 *   quiet    files that changed and that neither you nor the reply named
 *   unseen   files that changed though no edit step did it: a command, another program, or you
 *   missed   parts of a list you wrote that nothing in the turn seems to be about: a guess, and worded as one
 */
import { stepDetail } from './step-ledger.mjs';
import { EDITS, MAYBE_TESTS } from './team-evidence.mjs';
import { judgeRun } from './web/public/verdict.js';

const TEXT_MAX = 200;
const SENTENCE_MAX = 1000; // longer is no sentence, and is not worth the time
const REPLY_MAX = 100_000;
const CLAIMS_MAX = 12;
const LIST_MAX = 20;
const SHELL = /^(bash|shell|powershell|local_shell|run_shell_command|runcommand|run_command|exec_command|execute_command|exec)$/i;
const HELPER = /^(task|agent|subagent|spawn_agent|delegate\w*)$/i; // an agent of its own: what it ran may not be told
const LIKE = {
  tests: MAYBE_TESTS,
  build: /(?<![a-z])(build|tsc|eslint|lint|ruff|mypy|compile|cargo|gradle\w*|mvnw?|dotnet|make|vite|webpack|rollup|typecheck|verify|check|javac|gcc|go)(?![a-z])/i,
};

/* ---------------- what was seen ---------------- */

/** Follows one agent's turn. `steps()`: what it did, in order. */
export function followSteps() {
  const all = new Map();
  return {
    event(ev) {
      if (!ev || ev.task) return; // a team has evidence and a review of its own (team-evidence.mjs)
      if (ev.type === 'tool') all.set(ev.id, { name: String(ev.name ?? ''), detail: String(ev.detail ?? ''), look: ev.look === true, at: Date.now(), status: null, files: [] });
      else if (ev.type === 'tool-end' && all.has(ev.id)) Object.assign(all.get(ev.id), { status: ev.status, ...(ev.said ? { said: ev.said } : {}), files: (ev.files ?? []).map((f) => f.path).filter(Boolean) });
    },
    steps: () => [...all.values()],
  };
}

const slashes = (p) => String(p).replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
/** One path names the other: the same, or its end from a whole name on. The case is not looked at: on Windows it says nothing. */
export function samePath(a, b) {
  const [x, y] = [slashes(a).toLowerCase(), slashes(b).toLowerCase()];
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

const isEdit = (s) => EDITS.test(s.name);
const went = (s) => s.status !== 'refused';
const editedBy = (s) => (s.files.length ? s.files : s.detail.split(', ').filter(Boolean));
/**
 * Tests that ran behind a pipe or in a longer command: no exit code tells how they went, but what the runner printed
 * was counted. As runs of the change card. One that failed is let go when a later one ran as many and none failed.
 */
function heardRuns(steps) {
  const out = [];
  steps.forEach((s, i) => {
    if (!s.said || !went(s) || !(s.said.passed + s.said.failed)) return;
    out.push({ by: 'agent', kind: 'tests', wide: true, heard: true, command: stepDetail(s.detail), exit: s.said.failed ? 1 : 0, counts: s.said, at: new Date(s.at ?? 0).toISOString(), ...(steps.slice(i + 1).some((x) => isEdit(x) && x.status === 'ok') ? { stale: true } : {}) });
  });
  return out.filter((r, i) => !r.counts.failed || !out.slice(i + 1).some((x) => !x.counts.failed && x.counts.passed >= r.counts.passed + r.counts.failed));
}

/** Codex's steps are cut at 200 characters (files at 300) without a mark of it (tool-events.mjs). */
const cutShort = (s) => /(…|\.\.\.)$/.test(s.detail) || (!s.files.length && s.detail.length >= (isEdit(s) ? 300 : 200));
/** Runs something ACVX cannot look into: a command that does more than read, a tool of an MCP server, another agent. */
const opaque = (s) => went(s) && !isEdit(s) && !s.look && (SHELL.test(s.name) || HELPER.test(s.name) || /^mcp_|[.]|__/.test(s.name));

/* ---------------- what was said ---------------- */

const B = String.raw`(?<![\p{L}\p{N}_])`;
const E = String.raw`(?![\p{L}\p{N}_])`;
const re = (s, flags = 'iu') => new RegExp(s, flags);

// said before the claim in its sentence, these make it a wish, a plan or a condition
const HEDGE = re(`${B}(?:if|when|once|until|unless|whether|should|shall|must|will|would|could|may|might|can|need(?:s|ed)?|want|ensure|make sure|let me|let's|i'll|going to|try(?:ing)? to|expect(?:ed)?|please|so that|before|previously|earlier|last (?:time|turn)|in ci|nếu|khi|lúc|trước khi|sau khi|cho đến khi|sẽ|cần|nên|phải|hãy|để|muốn|định|có thể|đảm bảo|bảo đảm|mong|dự kiến|giả sử|liệu|lượt trước|lần trước|trước đó|trước đây|hôm qua|bạn)${E}`);
const NOT = re(`${B}(?:not|no|never|none|without|cannot|\\w+n['’]t|fail(?:s|ed|ing|ure|ures)?|không|chưa|chẳng|thất bại|hỏng|lỗi)${E}`);

const SOME = re(`${B}(?:some|most|many|few|partially|partly|only|một số|một phần|vài|hầu hết|phần lớn|chỉ|mới)${E}`);
const TESTS = [
  re(`${B}(?<n>\\d+)(?:\\s*(?:/|of|out of|trên|trong)\\s*\\d+)?\\s+(?:\\p{L}+\\s+){0,2}?(?:tests?|specs?|bài(?: test| kiểm thử)?|ca kiểm thử)\\s+(?:(?:all|are|is|now|have|đều|đã|vẫn|cùng)\\s+)*(?:pass(?:es|ed|ing)?|green|succeed(?:ed)?|đạt|qua|xanh|thành công)${E}`),
  re(`${B}(?:tests?|specs?|test suites?|bài kiểm thử|kiểm thử)${E}(?:\\s*[:=–—-])?(?:\\s+\\p{L}+){0,3}?\\s+(?:(?:all|are|is|now|still|have|đều|đã|vẫn|cũng)\\s+)*(?:pass(?:es|ed|ing)?|green|succeed(?:s|ed)?|đạt|qua|xanh|thành công)${E}(?!\\s+(?:to|as|in|into|through|by|down|một phần|partially)${E})`),
  re(`${B}pass(?:es|ed|ing)?\\s+(?:all\\s+)?(?:of\\s+)?(?:the\\s+)?(?:\\p{L}+\\s+)?tests?${E}`),
  re(`${B}tests?\\s*[:=]?\\s*(?<n>\\d+)(?:\\s*/\\s*\\d+)?\\s+(?:pass(?:ed|ing)?|đạt|qua)${E}`),
  re(`${B}(?<n>\\d+)\\s*/\\s*\\d+\\s+(?:đều\\s+)?(?:pass(?:ed|ing)?|đạt|qua)${E}`),
];
const BUILD = [
  re(`${B}(?:build|compil\\w+|type-?check\\w*|lint(?:er|ing)?|tsc|eslint|biên dịch)${E}(?:\\s*[:=–—-])?(?:\\s+(?:is|are|now|and|also|đều|đã|chạy|và|cũng|lint|build|typecheck|types?))*\\s+(?:pass(?:es|ed|ing)?|succeed(?:s|ed)?|clean(?:ly)?|green|successful(?:ly)?|đạt|qua|sạch|thành công)${E}`),
];
const ALL = re(`${B}(?:all|every|full|whole|entire|tất cả|toàn bộ|mọi|cả bộ|đều)${E}`);
const WORKS = [
  re(`${B}(?:verified|confirmed|validated|tested)${E}.{0,80}?${B}(?:works?|working|fixed|runs?|correct(?:ly)?|end[- ]to[- ]end|resolved)${E}`),
  re(`${B}đã\\s+(?:kiểm chứng|kiểm tra|xác minh|xác nhận|chạy thử|thử|test)${E}.{0,80}?${B}(?:chạy đúng|chạy được|chạy tốt|hoạt động|chính xác|hết lỗi|đúng)${E}`),
];
const RAN = re(`(?:^|${B}(?:i|we|đã|also|then|and|tôi|mình|em|và)\\s+)(?:ran|executed|(?<=đã\\s)chạy|đã chạy)\\s+(?:(?:the|command|lệnh|lại|thử|xong|cả|again)\\s+)*\`(?<cmd>[^\`]+)\``);

// a verb of the past with nothing but its subject before it, then the file it was done to
const DONE_EN = 'updated|changed|edited|modified|fixed|added|created|wrote|written|removed|deleted|refactored|rewrote|renamed|patched|extended';
const DONE_VI = 'sửa|thêm|tạo|cập nhật|viết|viết lại|xoá|xóa|đổi|chỉnh|chỉnh sửa|bổ sung|gỡ|ghi|vá|tách';
const DID = re(`^(?:(?:i|we|i've|we've|i’ve|we’ve|have|also|then|and|now|just|it|tôi|mình|em|và|cũng|rồi|vừa|ngoài ra)\\s+)*(?:(?:${DONE_EN})|(?:đã|vừa)\\s+(?:${DONE_VI}))${E}`);
const LED = re(`^(?:(?:${DONE_EN})|(?:đã\\s+)?(?:${DONE_VI}))${E}`); // "`a.js`: added …"
// between the verb and the file: this makes the file something else than what was changed
const APART = re(`${B}(?:from|by|for|like|as|per|using|used|uses|use|so|that|which|with|based|see|according|than|call(?:s|ed)?|import(?:s|ed)?|từ|theo|như|cho|dùng|dựa|mà|với|bởi|bằng|xem|gọi|giống|so)${E}`);
const EXT = 'js|mjs|cjs|jsx|ts|tsx|mts|cts|vue|svelte|astro|css|scss|sass|less|html?|json|jsonc|jsonl|ya?ml|toml|ini|cfg|conf|env|lock|md|mdx|txt|rst|csv|tsv|xml|svg|png|jpe?g|gif|webp|ico|pdf|docx?|xlsx?|pptx?|py|ipynb|rb|php|go|rs|java|kt|kts|swift|dart|c|h|cc|cpp|hpp|cs|csproj|sln|fs|scala|lua|pl|r|sql|prisma|graphql|proto|sh|bash|zsh|ps1|psm1|bat|cmd|gradle|tf|patch|diff|log';
const PATH = re(`(?<![\\p{L}\\p{N}_@/\\\\.-])(?:[a-z]:[\\\\/]|[\\\\/]|\\.{1,2}[\\\\/])?(?:[\\p{L}\\p{N}_.@()\\[\\]-]+[\\\\/])*[\\p{L}\\p{N}_@()\\[\\].-]*\\.(?:${EXT})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`, 'giu');
const NAMES = /^(?:node|next|vue|nuxt|express|three|d3|react|angular|ember|backbone|discord|socket|chart|moment|day|p5|asp|alpine|electron)\.(?:js|ts|net|io)$/i;

export const pathsIn = (text) => [...String(text).matchAll(PATH)].map((m) => ({ path: m[0], at: m.index })).filter((p) => !NAMES.test(p.path));

/** The reply without what is not said by it: code, quotes, links, and the cards at its end. */
const spoken = (text) => String(text ?? '').slice(-REPLY_MAX).replace(/^([ \t]*)(`{3,20}|~{3,20})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[^\n]*$|(?![\s\S]))/gm, '\n').replace(/^[ \t]*>.*$/gm, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\bhttps?:\/\/\S+/g, '').replace(/<!--[\s\S]*?-->/g, '');

const plain = (line) => line.replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+|\d+[.)]\s+)*(?:\[[ xX]\]\s*)?/, '').replace(/\*\*|__|(?<![\p{L}\p{N}])[*_](?=\S)|(?<=\S)[*_](?![\p{L}\p{N}])/gu, '').replace(/[✅✔☑️🎉✓]/gu, '').trim();

/** Sentences; "a.b" and "1.5" do not end one, nor does a stop inside a command in backticks. */
const sentences = (text) => spoken(text).split(/\r?\n/).filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l)).flatMap((line) => plain(line).split(/(?<=[.!?…])\s+(?=[^a-zà-ỹ]|$)/u)).map((s) => s.trim()).filter((s) => s.length > 3).map((s) => s.slice(0, SENTENCE_MAX));
const clauses = (s) => s.split(/[,;]\s+|:\s+(?!\d)|\s+(?:but|however|though|nhưng|tuy nhiên|còn)\s+/iu);

function find(rules, clause) {
  const own = clause.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length)); // a word of a command ("--isolation=none") denies nothing
  for (const r of rules) {
    const m = r.exec(clause);
    if (m && !NOT.test(own.slice(0, m.index + m[0].length)) && !HEDGE.test(own.slice(0, m.index))) return m;
  }
  return null;
}

/* ---------------- one against the other ---------------- */

/** What a check that was talked about comes to. `runs`: as on the change card (verdict.js), oldest first. */
function judgeCheck(kind, seen, { all = false, n = null }) {
  const mine = seen.runs.filter((r) => r.kind === kind);
  if (!mine.length) {
    if (!seen.changedNow && seen.earlier.some((r) => r.kind === kind && judgeRun(r).state !== 'failed' && judgeRun(r).state !== 'unverified')) return { state: 'backed', why: 'earlier' };
    // run in a way that hides how it went: behind a pipe, in a script, by a tool or another agent
    const like = seen.steps.filter((s) => went(s) && !s.look && !isEdit(s) && LIKE[kind].test(`${s.name} ${s.detail}`));
    if (like.length) return { state: 'partial', why: 'hidden', by: stepDetail(like.at(-1).detail || like.at(-1).name) };
    if (seen.steps.some((s) => opaque(s) && (cutShort(s) || HELPER.test(s.name)))) return { state: 'unclear', why: 'unseen' };
    return { state: 'unbacked', why: kind === 'tests' ? 'notests' : 'nobuild' };
  }
  const last = mine.at(-1);
  const by = last.command;
  const judged = mine.map((r) => ({ r, ...judgeRun(r) }));
  if (judged.at(-1).state === 'failed') return { state: 'contradicted', why: 'failed', by };
  if (kind === 'build') return last.stale ? { state: 'partial', why: 'stale', by } : { state: 'backed', by };
  if (judged.some((x) => x.state === 'failed')) return { state: 'partial', why: 'failedBefore', by: judged.find((x) => x.state === 'failed').r.command };
  // more tests than were counted: only where every run was counted
  if (n && mine.every((r) => r.counts) && n > mine.reduce((sum, r) => sum + (r.counts.passed ?? 0), 0)) return { state: 'partial', why: 'count', by };
  const best = judged.find((x) => x.state === 'passed') ?? judged.at(-1);
  if (best.state === 'passed') return { state: 'backed', ...(best.r.heard ? { why: 'counted' } : {}), by: best.r.command };
  if (best.why === 'skipped' && !all) return { state: 'backed', by: best.r.command };
  return { state: 'partial', why: best.why, by: best.r.command };
}

/** A file it says it changed. null: nothing to say about it. */
function judgeFile(path, seen) {
  if (seen.changed.some((c) => samePath(c, path))) return { state: 'backed' };
  if (seen.before.some((c) => samePath(c, path))) return null; // of an earlier turn: it tells what it did then
  const edit = seen.steps.findLast((s) => isEdit(s) && editedBy(s).some((p) => samePath(p, path)));
  // Git leaves it out, it lies outside the project, or it was changed and changed back
  if (edit) return edit.status === 'refused' ? { state: 'contradicted', why: 'refused' } : edit.status === 'error' ? { state: 'contradicted', why: 'editFailed' } : { state: 'backed' };
  if (!seen.complete) return null; // no snapshot to go by, or another chat was at work in the folder too
  const fresh = seen.fresh(path); // true: written during the turn; false: there, and older; null: not there
  if (fresh === undefined) return { state: 'unclear', why: 'unseen' }; // outside the project
  if (fresh === true) return { state: 'backed' };
  const base = slashes(path).split('/').at(-1);
  if (seen.steps.some((s) => opaque(s) && (cutShort(s) || HELPER.test(s.name) || !SHELL.test(s.name) || s.detail.includes(base)))) return { state: 'unclear', why: 'unseen' };
  return { state: 'unbacked', why: fresh === null ? 'nofile' : 'untouched' };
}

const same = (a, b) => { const f = (x) => x.replace(/["'`\s]+/g, ' ').trim().toLowerCase(); return f(a).includes(f(b)); };
function judgeRan(command, seen) {
  const shells = seen.steps.filter((s) => SHELL.test(s.name));
  const mine = shells.findLast((s) => same(s.detail, command));
  if (mine) return mine.status === 'refused' ? { state: 'contradicted', why: 'refused' } : mine.status === 'error' ? { state: 'partial', why: 'exit' } : { state: 'backed' };
  if (seen.steps.some((s) => opaque(s) && (cutShort(s) || !SHELL.test(s.name)))) return { state: 'unclear', why: 'unseen' };
  return shells.length && seen.steps.some(opaque) ? { state: 'unclear', why: 'unseen' } : { state: 'unbacked', why: 'norun' };
}

function judgeWorks(seen) {
  const acts = seen.steps.filter((s) => went(s) && !isEdit(s));
  if (!acts.length) return { state: 'unbacked', why: 'nostep' };
  // reading the code, or searching in it, does not show that it works
  return acts.some(opaque) || seen.runs.length ? null : { state: 'partial', why: 'lookonly' };
}

/* ---------------- parts of the request ---------------- */

const ITEM = /^\s*(?:\d{1,2}[.)]|[-*•+])\s+(.+)$/;
const TODO = re(`^(?:please\\s+|hãy\\s+|giúp\\s+|also\\s+)?(?:add|fix|remove|delete|update|change|create|write|make|rename|move|refactor|implement|show|hide|check|test|run|use|replace|support|improve|document|translate|explain|thêm|sửa|xoá|xóa|bỏ|cập nhật|đổi|tạo|viết|làm|chuyển|di chuyển|tách|gộp|hiện|hiển thị|ẩn|kiểm tra|chạy|dùng|thay|hỗ trợ|cải thiện|dịch|giải thích|tối ưu|cho|bổ sung)${E}`);
const COMMON = new Set('the and for that this with from into when are was were not all any have has you your our its but can will should please also các những của cho với khi thì này kia đó được không phải trong trên dưới vào ra lại cũng đều một hai như theo đang sẽ đã bị bởi hoặc nếu nhé giúp hãy cần nên add fix remove delete update change create write make rename move implement show hide check test run use replace support improve thêm sửa xoá xóa cập nhật đổi tạo viết làm chuyển hiện kiểm tra chạy dùng thay'.split(' '));
const words = (s) => new Set((String(s).toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? []).filter((w) => !COMMON.has(w)));

/** The parts of a list in `ask` nothing seems to be about. Only where that can be told at all: null otherwise. */
function missedParts(ask, reply, seen) {
  const lines = spoken(ask).replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, '').split(/\r?\n/);
  const items = lines.map((l) => ITEM.exec(l)?.[1].trim()).filter((x) => x && TODO.test(plain(x)));
  if (items.length < 2 || items.length > LIST_MAX) return null;
  // it answers point by point: which one is about which is for you to read
  if (spoken(reply).split(/\r?\n/).filter((l) => ITEM.test(l)).length >= items.length) return null;
  const about = words([reply, ...seen.changed, ...seen.steps.map((s) => s.detail)].join(' '));
  const left = items.filter((x) => { const w = [...words(x)]; return w.length >= 2 && w.filter((y) => about.has(y)).length / w.length <= 0.2; });
  // none is recognised: another language or other words, so it says nothing
  return left.length && left.length < items.length ? { missed: left.map((x) => stepDetail(plain(x), TEXT_MAX)), of: items.length } : null;
}

/* ---------------- all of it ---------------- */

/** Every test and build of the turn, oldest first: the ones with an exit code (checks.mjs), and the ones only heard of. */
export const allRuns = (steps, checks) => [...checks, ...heardRuns(steps)].sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')));

const FAILS = re(`${B}(?:fail(?:s|ed|ing|ure|ures)?|errors?|broken|red|not pass\\w*|(?:do|does|did)(?:n['’]t| not) pass|thất bại|lỗi|hỏng|đỏ|trượt|rớt|(?:không|chưa) (?:đạt|qua|chạy được|pass)|fail)${E}`);

/**
 * @param reply    what the agent wrote in this turn
 * @param ask      what you had written
 * @param steps    followSteps().steps()
 * @param runs     the checks it ran, as on the change card (checks.mjs), oldest first
 * @param changed  paths that differ between the two snapshots; null: there are none to compare
 * @param before   paths earlier turns of the chat changed
 * @param earlier  the checks of the last turn that ran any, while nothing was changed since
 * @param alone    no other chat worked in the folder meanwhile
 * @param fresh    (path) => was it written during the turn: true, false, null when it is not there, undefined when it is not looked at
 * Returns what is worth telling, or null.
 */
export function checkClaims({ reply, ask = '', steps = [], runs: checks = [], changed = null, before = [], earlier = [], alone = true, fresh = () => false }) {
  const runs = allRuns(steps, checks);
  const seen = { steps, runs, changed: changed ?? [], before, earlier, fresh, complete: changed !== null && alone, changedNow: Boolean(changed?.length) };
  const claims = [];
  const had = new Set();
  const add = (kind, key, text, verdict) => {
    if (!verdict || had.has(`${kind}:${key}`) || claims.length >= CLAIMS_MAX) return;
    had.add(`${kind}:${key}`);
    claims.push({ kind, text: stepDetail(text.replaceAll('`', ''), TEXT_MAX), ...verdict });
  };
  for (const s of sentences(reply)) {
    if (/\?["”)]*$/.test(s)) continue;
    const parts = clauses(s);
    const open = (i) => !HEDGE.test(parts.slice(0, i).join(' , ')); // "if …, the tests pass"
    parts.forEach((part, i) => {
      if (!open(i)) return;
      const t = find(TESTS, part);
      if (t && !SOME.test(part)) add('tests', ALL.test(part) ? 'all' : t.groups?.n ?? '', s, judgeCheck('tests', seen, { all: ALL.test(part), n: Number(t.groups?.n) || null }));
      if (find(BUILD, part)) add('build', '', s, judgeCheck('build', seen, {}));
    });
    if (find(WORKS, s) && !claims.some((c) => c.text === stepDetail(s.replaceAll('`', ''), TEXT_MAX))) add('works', '', s, judgeWorks(seen));
    const ran = RAN.exec(s);
    if (ran && !HEDGE.test(s.slice(0, ran.index)) && !NOT.test(s) && /\s/.test(ran.groups.cmd.trim())) add('run', ran.groups.cmd.trim(), s, judgeRan(ran.groups.cmd.trim(), seen));
    const bare = s.replaceAll('`', '');
    const files = pathsIn(bare);
    if (!files.length || HEDGE.test(bare.slice(0, files[0].at))) continue; // what comes after the file is only why it was changed
    // "updated a.js, but did not run it": the "not" is about something else
    const denied = (f) => NOT.test(bare.slice(0, f.at) + clauses(bare.slice(f.at + f.path.length))[0]);
    const did = DID.exec(bare);
    const led = !did && files[0].at === 0 && LED.test(bare.slice(files[0].path.length).replace(/^[\s:–—(-]+/, ''));
    if (led && !denied(files[0])) add('edit', files[0].path, s, judgeFile(files[0].path, seen));
    if (!did) continue;
    for (const f of files) {
      if (f.at < did[0].length || denied(f)) continue;
      if (APART.test(bare.slice(did[0].length, f.at))) break; // the rest of the sentence is about something else
      add('edit', f.path, s, judgeFile(f.path, seen));
    }
  }

  const out = {};
  if (claims.length) out.claims = claims;
  const lastTests = runs.findLast((r) => r.kind === 'tests');
  if (lastTests && judgeRun(lastTests).state === 'failed' && !FAILS.test(spoken(reply)) && !claims.some((c) => c.state === 'contradicted' && c.kind === 'tests')) out.hushed = { command: lastTests.command };
  if (seen.complete && seen.changed.length) {
    const told = `${ask}\n${reply}`.replaceAll('\\', '/').toLowerCase();
    const named = (p) => {
      const parts = slashes(p).toLowerCase().split('/');
      const base = parts.at(-1);
      const stem = base.replace(/\.[^.]+$/, '');
      return told.includes(base) || (stem.length > 3 && re(`${B}${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${E}`).test(told)) || (parts.length > 1 && told.includes(`${parts.slice(0, -1).join('/')}/`));
    };
    const list = (l) => (l.length ? { list: l.slice(0, LIST_MAX), n: l.length } : null);
    const quiet = list(seen.changed.filter((p) => !named(p)));
    if (quiet) out.quiet = quiet;
    const edits = steps.filter((s) => isEdit(s) && went(s));
    // an edit step that does not say which file: then nothing can be told about the others
    if (edits.every((s) => editedBy(s).length && !cutShort(s)) && !steps.some((s) => HELPER.test(s.name))) {
      const unseen = list(seen.changed.filter((p) => !edits.some((s) => editedBy(s).some((e) => samePath(e, p)))));
      if (unseen) out.unseen = { ...unseen, by: steps.some(opaque) ? 'command' : 'other' };
    }
  }
  const parts = missedParts(ask, String(reply ?? ''), seen);
  if (parts) out.asked = parts;
  return Object.keys(out).length ? out : null;
}

/** What was said and does not hold: what the gate asks the agent to prove. */
export const alarms = (record) => [...(record?.claims ?? []).filter((c) => c.state === 'unbacked' || c.state === 'contradicted'), ...(record?.hushed ? [{ kind: 'hushed', state: 'contradicted', text: record.hushed.command }] : [])];

const VIETNAMESE = /[ăâđêôơưạảãấầẩẫậắằẳẵặẹẻẽếềểễệỉĩịọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/i;

/** The message the gate sends, in the language you write to the agent in. */
export function proofRequest(record, ask) {
  const vi = VIETNAMESE.test(ask);
  const hushed = record.hushed;
  const lines = alarms(record).filter((a) => a.kind !== 'hushed').map((a) => `- “${a.text}”`);
  if (vi) {
    return ['[ACVX tự hỏi lại] Câu trả lời vừa rồi có chỗ chưa khớp với những gì ACVX ghi nhận trong lượt đó:', ...lines, ...(hushed ? [`- Lệnh “${hushed.command}” kết thúc với test thất bại nhưng câu trả lời không nói tới.`] : []),
      '', 'Với từng ý: hãy chạy lệnh thật để chứng minh (chạy trực tiếp, không nối ống sang lệnh khác) và dẫn kết quả, hoặc nói rõ là chưa làm và sửa lại lời đã nói. Tìm hay đọc mã không tính là bằng chứng rằng nó chạy đúng. Không làm thêm việc ngoài các ý này.'].join('\n');
  }
  return ['[Asked by ACVX] Part of your last reply does not match what ACVX saw during that turn:', ...lines, ...(hushed ? [`- “${hushed.command}” ended with failing tests, and the reply does not say so.`] : []),
    '', 'For each point: run the real command that proves it (directly, not piped into another one) and quote its result, or say plainly that it was not done and correct what you said. Searching or reading the code is no proof that it works. Do nothing beyond these points.'].join('\n');
}
