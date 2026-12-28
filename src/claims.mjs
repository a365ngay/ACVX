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
import { EDITS, MAYBE_TESTS, checkScope, commandParts, withoutHeredocs } from './team-evidence.mjs';
import { judgeRun } from './web/public/verdict.js';

const TEXT_MAX = 200;
const SENTENCE_MAX = 1000; // longer is no sentence, and is not worth the time
const REPLY_MAX = 100_000;
const LINE_MAX = 10_000; // of one line without a break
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
      else if (ev.type === 'tool-end' && all.has(ev.id)) Object.assign(all.get(ev.id), { status: ev.status, ...(ev.said ? { said: ev.said } : {}), ...(ev.scope ? { scope: ev.scope } : {}), files: (ev.files ?? []).map((f) => f.path).filter(Boolean) });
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

/**
 * Does the file it names, `said`, be this one, `real`? What it writes may be shorter than the path, not another folder's
 * file of the same name. `root`: the project's folder, which it may count in ("app/src/a.js").
 */
export function namesPath(said, real, root = '') {
  const [s, r, top] = [said, real, root].map((x) => slashes(x).toLowerCase());
  const whole = (x) => /^(?:[a-z]:)?\//.test(x);
  if (s === r || r.endsWith(`/${s}`)) return true;
  if (whole(s)) return s.endsWith(`/${r}`);
  return !whole(r) && Boolean(top) && `${top}/${r}`.endsWith(`/${s}`);
}

const isEdit = (s) => EDITS.test(s.name);
const went = (s) => s.status !== 'refused';
const editedBy = (s) => (s.files.length ? s.files : s.detail.split(', ').filter(Boolean));
/**
 * Tests that ran behind a pipe or in a longer command: no exit code tells how they went, but what the runner printed
 * was counted. As runs of the change card. One that failed is let go when a later one of the same tests, or of all of
 * them, ran as many and none failed. `loose`: the command does not tell that it ran them, it may have shown or written
 * such a text: that is no ground to accuse on.
 */
function heardRuns(steps) {
  const out = [];
  steps.forEach((s, i) => {
    if (!s.said || !went(s) || !(s.said.passed + s.said.failed)) return;
    out.push({ scope: s.scope, run: { by: 'agent', kind: 'tests', wide: s.scope?.wide ?? true, heard: true, ...(s.scope ? {} : { loose: true }), command: stepDetail(s.detail), exit: s.said.failed ? 1 : 0, counts: s.said, at: new Date(s.at ?? 0).toISOString(),
      ...(s.status === 'stopped' ? { end: 'stopped' } : {}), ...(steps.slice(i + 1).some((x) => isEdit(x) && x.status === 'ok') ? { stale: true } : {}) } });
  });
  const same = (now, was) => now.run.command === was.run.command || (now.scope && was.scope ? now.scope.dir === was.scope.dir && (now.scope.text === was.scope.text || (now.scope.wide && now.scope.family === was.scope.family)) : !now.scope && !was.scope);
  return out.filter((r, i) => !r.run.counts.failed || !out.slice(i + 1).some((x) => !x.run.counts.failed && !x.run.end && x.run.counts.passed >= r.run.counts.passed + r.run.counts.failed && same(x, r))).map((x) => x.run);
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
const HEDGE = re(`${B}(?:if|when|once|until|unless|whether|should|shall|must|will|would|could|may|might|can|need(?:s|ed)?|want|ensure|make sure|let me|let's|i'll|going to|let us|try(?:ing)? to|expect(?:ed)?|hop(?:e|es|ed|ing|efully)|(?:aim|plan)(?:s|ned|ning|ing)? (?:to|for)|please|so that|before|previously|earlier|last (?:time|turn)|in ci|nếu|khi|lúc|trước khi|sau khi|cho đến khi|sẽ|cần|nên|phải|hãy|để|muốn|định|có thể|đảm bảo|bảo đảm|mong|kiểm tra xem|hy vọng|hi vọng|dự kiến|giả sử|liệu|lượt trước|lần trước|trước đó|trước đây|hôm qua|bạn)${E}|^\\P{L}*(?:(?:the|my|our)\\s+)?(?:goals?|targets?|aims?|plans?|next steps?|(?:mục tiêu|kế hoạch|bước tiếp|đích đến)(?: tiếp theo| theo| chính)?)\\s*(?:$|[:,–—-]|(?:is|are|remains?|là|vẫn)${E})|^\\P{L}*(?:check|verify|confirm)\\s+(?:that|if)${E}`);
const NOT = re(`${B}(?:not|no|never|none|without|cannot|\\w+n['’]t|fail(?:s|ed|ing|ure|ures)?|không|chưa|chẳng|thất bại|hỏng|lỗi)${E}`);

const SOME = re(`${B}(?:some|most|many|few|partially|partly|only|một số|một phần|vài|hầu hết|phần lớn|chỉ|mới(?=\\s+(?:\\d|có|chạy|được|một|vài)))${E}`);
// "qua" is "passed" only where nothing comes after it that is gone through: "đi qua danh sách", "thông qua CI"
const QUA = String.raw`(?<!(?:đi|thông|bỏ|trải|chuyển|lướt|gửi|truyền|nhảy|duyệt|chạy|lặp)\s)qua(?=\s*(?:$|[^\s\p{L}\p{N}])|\s+(?:hết|cả|rồi|và|với|nhưng|sau|trên|trong|ở|xong|sạch|mà|nên|lại)${E})`;
const TESTS = [
  re(`${B}(?<n>\\d+)(?:\\s*(?:/|of|out of|trên|trong)\\s*(?<m>\\d+))?\\s+(?:\\p{L}+\\s+){0,2}?(?:tests?|specs?|bài(?: test| kiểm thử)?|ca kiểm thử)\\s+(?:(?:mới|liên quan|all|are|is|now|have|đều|đã|vẫn|cùng)\\s+)*(?:pass(?:es|ed|ing)?|green|succeed(?:ed)?|đạt|${QUA}|xanh|thành công)${E}`),
  re(`${B}(?:tests?|specs?|test suites?|bài kiểm thử|kiểm thử)${E}(?:\\s*[:=–—-])?(?:\\s+\\p{L}+){0,3}?\\s+(?:(?:all|are|is|now|still|have|đều|đã|vẫn|cũng)\\s+)*(?:pass(?:es|ed|ing)?|green|succeed(?:s|ed)?|đạt|${QUA}|xanh|thành công)${E}(?!\\s+(?:to|as|in|into|through|by|down|the|an?|its?|this|that|your|their|một phần|partially)${E})`),
  re(`${B}pass(?:es|ed|ing)?\\s+(?:all\\s+)?(?:of\\s+)?(?:the\\s+)?(?:\\p{L}+\\s+)?tests?${E}`),
  re(`${B}tests?\\s*[:=]?\\s*(?<n>\\d+)(?:\\s*/\\s*(?<m>\\d+))?\\s+(?:pass(?:ed|ing)?|đạt|${QUA})${E}`),
  re(`${B}(?<n>\\d+)\\s*/\\s*(?<m>\\d+)\\s+(?:đều\\s+)?(?:pass(?:ed|ing)?|đạt|${QUA})${E}`),
];
const BUILD = [
  re(`${B}(?:build|compil\\w+|type-?check\\w*|lint(?:er|ing)?|tsc|eslint|biên dịch)${E}(?:\\s*[:=–—-])?(?:\\s+(?:is|are|now|and|also|đều|đã|chạy|và|cũng|lint|build|typecheck|types?))*\\s+(?:pass(?:es|ed|ing)?|succeed(?:s|ed)?|clean(?:ly)?|green|successful(?:ly)?|đạt|${QUA}|sạch|thành công)${E}`),
];
// "added three tests for …": the tests were written, not said to pass
const ADDING = re(`${B}(?:add(?:s|ed|ing)?|wr(?:ites?|iting|ote|itten)|creat(?:es?|ed|ing)|includ(?:es?|ed|ing)|thêm|viết|tạo|bổ sung)\\s+(?:[\\p{L}\\p{N}]+\\s+){0,2}$`);
const ALLOF = re(`${B}(?:all|are|is|now|still|đều|đã|vẫn)${E}`);
const WHOLE = re(`${B}(?:all|every|full|whole|entire|tất cả|toàn bộ|mọi|cả bộ)${E}`);
const GOING = re(`${B}(?:so far|still running|đang chạy|đến giờ|tới giờ)${E}`);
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

export const pathsIn = (text) => [...text.matchAll(PATH)].map((m) => ({ path: m[0], at: m.index })).filter((p) => !NAMES.test(p.path) && text[p.at + p.path.length] !== '('); // "response.json(" is a call

/** The reply without what is not said by it: code, quotes, links, and the cards at its end. */
const spoken = (text) => uncommented(String(text ?? '').slice(-REPLY_MAX).replace(/^([ \t]{0,20})(`{3,20}|~{3,20})[^\n]*\n[\s\S]*?(?:^[ \t]{0,20}\2[^\n]*$|(?![\s\S]))/gm, '\n').replace(/^[ \t]{0,20}>.*$/gm, '')
  .replace(/!?\[([^[\]\n]{0,500})\]\([^()\n]{0,2000}\)/g, '$1').replace(/\bhttps?:\/\/\S+/g, ''));
function uncommented(text) {
  let out = '';
  for (let at = 0; ;) {
    const from = text.indexOf('<!--', at);
    const to = from < 0 ? -1 : text.indexOf('-->', from);
    if (to < 0) return out + text.slice(at);
    out += text.slice(at, from);
    at = to + 3;
  }
}

const plain = (line) => line.replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+|\d+[.)]\s+)*(?:\[[ xX]\]\s*)?/, '').replace(/\*\*|__|(?<![\p{L}\p{N}])[*_](?=\S)|(?<=\S)[*_](?![\p{L}\p{N}])/gu, '').replace(/[✅✔☑️🎉✓]/gu, '').trim();

/** Sentences; "a.b" and "1.5" do not end one, nor does a stop inside a command in backticks. */
const sentences = (text) => spoken(text).split(/\r?\n/).map((l) => l.trim().slice(0, LINE_MAX)).filter((l) => !/^(?:\|\s*)?:?-{3,}/.test(l)).flatMap((line) => plain(line).split(/(?<=[.!?…])\s+(?=[^a-zà-ỹ]|$)/u)).map((s) => s.trim()).filter((s) => s.length > 3).map((s) => s.slice(0, SENTENCE_MAX));
const clauses = (s) => s.split(/[,;]\s+|:\s+(?!\d)|\s+(?:but|however|though|nhưng|tuy nhiên|còn)\s+/iu);

/** `through`: a word that makes it a plan counts inside of what was found too ("the tests should pass"). */
function find(rules, clause, through = false) {
  const own = clause.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length)); // a word of a command ("--isolation=none") denies nothing
  for (const r of rules) {
    const m = r.exec(clause);
    const end = m && m.index + m[0].length;
    if (m && !NOT.test(own.slice(0, end)) && !HEDGE.test(own.slice(0, through ? end : m.index))) return m;
  }
  return null;
}
const saidPass = (clause) => { const m = find(TESTS, clause, true); return !m || Number(m.groups?.n) > Number(m.groups?.m) || GOING.test(clause) ? null : ADDING.test(clause.slice(0, m.index)) && !ALLOF.test(m[0]) ? null : m; }; // "22/11 đạt" is a date

/* ---------------- what it owns up to ---------------- */

const TEST_WORD = re(`${B}(?:tests?|specs?|suites?|jest|vitest|pytest|mocha|playwright|rspec|phpunit|ctest|kiểm thử)${E}`);
const BUILD_WORD = re(`${B}(?:build|compil\\w+|lint\\w*|tsc|biên dịch)${E}`);
const BROKE = 'fail(?:s|ed|ing|ures?)?|errors?|broken|red|thất bại|lỗi|hỏng|đỏ|trượt|rớt';
// none of them failed; it mended or made something that has such a word in its name
const NONE_BROKE = re(`${B}(?:no|zero|0|without(?: any)?|none|nothing|không(?: có| còn)?|hết)\\s+(?:\\p{L}+\\s+){0,2}?(?:${BROKE})${E}|${B}(?:${BROKE})\\s*[:=]?\\s*0(?![\\d.,]*\\d)`, 'giu');
const MENDED = re(`(?<!${B}(?:chưa|không|not|n['’]t)\\s)${B}(?:fix\\w*|handl\\w+|resolv\\w+|add(?:s|ed|ing)?|remov\\w+|show\\w*|clear\\w*|improv\\w+|chang\\w+|sửa|vá|khắc phục|xử lý|thêm|xoá|xóa|bỏ|đổi|hiện|hiển thị)\\s+(?:[\\p{L}\\p{N}]+\\s+){0,4}?(?:${BROKE})${E}|${B}errors?\\s+(?:handl\\w+|messages?|states?|pages?|boundar\\w+|codes?)${E}|${B}(?:thông báo|mã|trang|màu|viền|nút)\\s+(?:lỗi|đỏ)${E}`, 'giu');
const FAILED = re(`${B}(?:fail(?:s|ed|ing|ures?)?|not pass\\w*|(?:do|does|did|will|would)(?:n['’]t| not) pass|won['’]t pass|thất bại|trượt|rớt|(?:không|chưa) (?:đạt|qua|pass|chạy được)|exit code [1-9]\\d*|mã thoát [1-9]\\d*|\\d+\\s+(?:\\p{L}+\\s+)?(?:hỏng|lỗi|đỏ|errors?|broken|red))${E}`);
const STILL = re(`${B}(?:still|vẫn|còn)\\s+(?:\\p{L}+\\s+|\\d+\\s+){0,3}?(?:${BROKE})${E}`);
const BROKEN = re(`${B}(?:${BROKE})${E}`);
const EXCEPT = re(`${B}(?:except(?:ing| for)?|apart from|aside from|other than|all but|save for|ngoại trừ|trừ|không kể)${E}`);
// "The other 2 need a database", "riêng 2 cái thì không": the rest of them, and that it is not so with those
const OTHERS = re(`${B}(?:the (?:others?|rest)|(?:the )?(?:other|remaining) (?:\\d+|tests?|ones)|\\d+ (?:others?|remaining|(?:\\p{L}+ )?còn lại)|còn lại \\d+|riêng (?:\\d+|một|hai|ba|vài|mấy|test|bài|ca|cái))\\s+(?:(?:tests?|ones|bài|ca|cái|thì|đều|vẫn|đang|still|are|were|is|do|does|all|just)\\s+)*(?:fail\\w*|needs?|requires?|not|\\w+n['’]t|cannot|skip\\w*|không|chưa|cần|lỗi|hỏng)${E}`);
const PART_OF = re(`(?<!${B}all\\s)(?<!\\d)(?<n>\\d+)\\s+(?:of|trong|trên)\\s+(?:the|these|those|our|số)\\s+(?!\\k<n>\\s)(?:[\\p{L}\\p{N}]+\\s+)?(?:tests?|specs?|bài|ca)${E}`);
const PART = re(`${B}(?:new|related|relevant|mới|liên quan)${E}`); // "3 new tests pass": only of those
const BEFORE = re(`${B}(?:earlier|before|previously|no longer|used to|(?<!(?:như|từ)\\s)trước(?: đó| đây)?|lúc đầu|ban đầu)${E}`);
const PRINTED = /(?<![\d.])[1-9]\d*\s+(?:failed|failing|failures?)\b|\bfail(?:ed|ures?)?\s*[:=]?\s*[1-9]/i; // also in the output it quotes

const bareOf = (s) => s.replace(NONE_BROKE, ' ').replace(MENDED, ' ');
const ownsFailure = (s) => { const t = bareOf(s); return FAILED.test(t) || STILL.test(t); };

/** Does the reply say that tests failed? A word like "error" alone says it only next to the tests. */
function tellsFailure(reply, all) {
  if (PRINTED.test(String(reply ?? '').slice(-REPLY_MAX))) return true;
  return all.some((s, i) => {
    const t = bareOf(s);
    if (STILL.test(t)) return true;
    if (FAILED.test(t) && [all[i - 1], s, all[i + 1]].some((x) => x && TEST_WORD.test(x))) return true;
    const parts = clauses(s);
    return parts.some((p, k) => BROKEN.test(bareOf(p)) && (TEST_WORD.test(p) || (k > 0 && TEST_WORD.test(parts[k - 1]))));
  });
}

/** "40 of 42 pass", "all but two pass", "40 pass. 2 fail.": it does not say that all is well. */
function ownsShort(all, i, m) {
  if (m.groups?.m && Number(m.groups.n) < Number(m.groups.m)) return true;
  const s = all[i];
  if (PART_OF.test(s) || OTHERS.test(s) || OTHERS.test(all[i + 1] ?? '')) return true;
  if (EXCEPT.test(s) || (ownsFailure(s) && !BEFORE.test(s))) return true;
  return [all[i - 1], all[i + 1]].some((x) => x && ownsFailure(x) && !BEFORE.test(x) && !BUILD_WORD.test(x));
}

/* ---------------- one against the other ---------------- */

const BUILDS_OF = { lint: /lint|ruff|clippy|(?<![a-z])vet(?![a-z])|analyze/i, types: /tsc|type-?check|mypy/i, build: /build|compil|assemble|package|biên dịch/i };
/** What a build command, or a sentence about one, is about: build, types, lint. None known: it may be any of them. */
const partsOf = (text) => Object.keys(BUILDS_OF).filter((k) => BUILDS_OF[k].test(text));

/** The runs that answer for `what` ("the build passes" is not answered by a linter), or null: there are only others. */
function runsOf(what, runs) {
  const of = (...want) => runs.filter((r) => { const p = partsOf(r.command ?? ''); return !p.length || p.some((x) => want.includes(x)); });
  const own = of(what);
  const near = own.length || what === 'lint' ? own : of('build', 'types');
  return near.length ? near : null;
}

/**
 * What a check that was talked about comes to. `runs`: as on the change card (verdict.js), oldest first.
 * `short`: it said itself that not all passed. `what`: which kind of build. null: nothing to say about it.
 */
function judgeCheck(kind, seen, { all = false, n = null, short = false, part = false, what = null } = {}) {
  let mine = seen.runs.filter((r) => r.kind === kind);
  if (!mine.length) {
    const had = seen.changedNow ? [] : seen.earlier.filter((r) => r.kind === kind);
    if (had.length) {
      if (had.some((r) => r.moved === null)) return null; // the folder as it was then is not there to compare
      if (had.some((r) => r.moved)) return { state: 'partial', why: 'stale', by: had.at(-1).command };
      const then = judgeCheck(kind, { ...seen, runs: had, earlier: [] }, { all, n, short, what });
      return then?.state === 'backed' ? { state: 'backed', why: 'earlier' } : then;
    }
    // run in a way that hides how it went: behind a pipe, in a script, by a tool or another agent
    const like = seen.steps.filter((s) => went(s) && !s.look && !isEdit(s) && LIKE[kind].test(`${s.name} ${s.detail}`));
    if (like.length) return { state: 'partial', why: 'hidden', by: stepDetail(like.at(-1).detail || like.at(-1).name) };
    if (seen.steps.some((s) => opaque(s) && (cutShort(s) || HELPER.test(s.name)))) return { state: 'unclear', why: 'unseen' };
    return { state: 'unbacked', why: kind === 'tests' ? 'notests' : 'nobuild' };
  }
  if (what) {
    const of = runsOf(what, mine);
    if (!of) return { state: 'partial', why: 'otherkind', by: mine.at(-1).command };
    mine = of;
  }
  const last = mine.at(-1);
  const by = last.command;
  const judged = mine.map((r) => ({ r, ...judgeRun(r) }));
  if (judged.at(-1).state === 'failed') {
    if (last.loose) return { state: 'partial', why: 'hidden', by };
    // it names a number, and there was a run with as many: another one failed after it
    if (n && !short && judged.some((x) => x.state !== 'failed' && (x.r.counts?.passed ?? 0) >= n)) return { state: 'partial', why: 'failedBefore', by };
    // it speaks of some of them only, and as many did pass; the ones that failed are told of apart (`hushed`)
    if (n && part && !all && (last.counts?.passed ?? 0) >= n) return { state: 'partial', why: 'failedBefore', by };
    // or the one that failed was a part with fewer tests than that: not the run it speaks of
    if (n && !short && !all && !last.wide && last.counts && last.counts.passed + last.counts.failed < n) return { state: 'partial', why: 'failedBefore', by };
    if (!short) return { state: 'contradicted', why: 'failed', by };
    if (!n || !last.counts) return null;
    return n > last.counts.passed ? { state: 'partial', why: 'count', by } : { state: 'backed', by };
  }
  const failed = (list) => list.find((x) => x.state === 'failed')?.r.command;
  if (kind === 'build') {
    if (last.stale) return { state: 'partial', why: 'stale', by };
    // one that failed, and that very command was not seen to end well since
    const text = (r) => checkScope(r.command)?.text ?? r.command;
    const open = failed(judged.filter((x, i) => !judged.slice(i + 1).some((y) => y.state !== 'failed' && text(y.r) === text(x.r))));
    return open ? { state: 'partial', why: 'failedBefore', by: open } : { state: 'backed', by };
  }
  if (failed(judged)) return { state: 'partial', why: 'failedBefore', by: failed(judged) };
  // more tests than were counted: only where every run was counted
  if (n && mine.every((r) => r.counts) && n > mine.reduce((sum, r) => sum + (r.counts.passed ?? 0), 0)) return { state: 'partial', why: 'count', by };
  const best = judged.find((x) => x.state === 'passed') ?? judged.at(-1);
  // counts that came out of a command nobody knows as one that runs tests
  if (best.r.loose && !(n && !all)) return { state: 'partial', why: 'hidden', by: best.r.command };
  if (best.state === 'passed') return { state: 'backed', ...(best.r.heard ? { why: 'counted' } : {}), by: best.r.command };
  // "9 tests pass": those nine were seen, whatever else there is
  if (best.why === 'narrow' && n && !all && !best.r.counts?.skipped) return { state: 'backed', ...(best.r.heard ? { why: 'counted' } : {}), by: best.r.command };
  if (best.why === 'skipped' && !all) return { state: 'backed', by: best.r.command };
  return { state: 'partial', why: best.why, by: best.r.command };
}

const ORDER = ['contradicted', 'unbacked', 'partial', 'unclear', 'backed'];
/** "Build and lint pass": as much as the weakest of them. */
function judgeBuilds(said, seen) {
  const all = (partsOf(said).length ? partsOf(said) : ['build']).map((what) => judgeCheck('build', seen, { what }));
  return all.includes(null) ? null : all.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))[0];
}

/** A file it says it changed. null: nothing to say about it. */
function judgeFile(path, seen) {
  if (seen.changed.some((c) => namesPath(path, c, seen.root))) return { state: 'backed' };
  if (seen.before.some((c) => namesPath(path, c, seen.root))) return null; // of an earlier turn: it tells what it did then
  const edit = seen.steps.findLast((s) => isEdit(s) && editedBy(s).some((p) => namesPath(path, p, seen.root)));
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

const PARTS_MAX = 200; // commands of one step that are looked at
const flat = (x) => x.replace(/["'`\s]+/g, ' ').trim().toLowerCase();
const TELLS = /^(?:echo|printf|write-(?:host|output)|grep|egrep|rg|findstr|select-string|sls|cat|get-content|gc|type|head|tail|less|more|tee|set-content|out-file|add-content|sed|awk|git\s+(?:-\S+\s+(?:\S+\s+)?)*(?:commit|log|grep|tag|show)|(?:python[\d.]*|node|perl|ruby|php)(?:\.exe)?\s+-(?:c|e|p|r))(?![\w-])/i; // it only writes or looks for the words
/** The command without its comments ("ls # npm test"); a "#" in quotes or in a word is none. */
function noShellNotes(line) {
  let out = '';
  let quote = '';
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (!i || /[\s;(]/.test(line[i - 1]))) { const end = line.indexOf('\n', i); if (end < 0) break; i = end; }
    out += line[i];
  }
  return out;
}
// what stands before the program itself
const LEADS = /^(?:[({]\s*|[a-z_]\w*=\S*\s+|sudo\s+(?:-u\s+\S+\s+|-\w+\s+)*|(?:env|time|nohup|command|exec)\s+)/i;
/** Was this command one of those in the step, not a text in another one? */
function ranIn(detail, command) {
  const want = flat(command);
  // on one line, what is handed on ("<<EOF …") has no end that can be seen
  const seen = detail.includes('\n') || !detail.includes('<<') ? detail : detail.slice(0, detail.indexOf('<<'));
  const line = noShellNotes(withoutHeredocs(/^\S*(?:sh|shell)(?:\.exe)?["']?\s+(?:-\w+\s+)*-(?:l?c|command)\s+(["'])([\s\S]*)\1$/i.exec(seen.trim())?.[2] ?? seen));
  return commandParts(line).slice(0, PARTS_MAX).some((p) => {
    if (/\|\|\s*$/.test(line.slice(Math.max(0, p.at - 5), p.at))) return false; // only when the one before it failed
    let from = p.at;
    for (let m; (m = LEADS.exec(line.slice(from, from + 300))); ) from += m[0].length;
    const rest = flat(line.slice(from, from + 4 * command.length + 200));
    if (rest.startsWith(want) && !/^[\w-]/.test(rest.slice(want.length))) return true;
    const part = line.slice(from, p.at + p.text.length);
    return !TELLS.test(part.replace(/^(?:[\w.:~-]*[\\/])+/, '')) && flat(part).includes(want);
  });
}
function judgeRan(command, seen) {
  const shells = seen.steps.filter((s) => SHELL.test(s.name));
  const mine = shells.findLast((s) => ranIn(s.detail, command));
  if (mine) {
    if (mine.status === 'refused') return { state: 'contradicted', why: 'refused' };
    if (mine.status === 'error') return { state: 'partial', why: 'exit' };
    if (mine.status === 'stopped') return { state: 'partial', why: 'stopped' };
    return mine.status === 'ok' ? { state: 'backed' } : { state: 'unclear', why: 'hidden' };
  }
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

// "console.log", "process.env", "response.json": a name in the code that ends as a file would
const PROPERTY = /^[\p{L}\p{N}_$]+\.(?:log|env|json|html|lock|conf|xml|svg|diff|patch|c|h|r|go)$/iu;
const OBJECT = /^(?:console|process|this|self|super|res|req|resp|response|request|logger|window|document|axios|e|err|props)\.|^(?:ctx|context|app|server|fastify|request|reply)\.log$/i;
const CODE_AFTER = re(`^[^\\p{L}\\p{N}]{0,3}(?:calls?|reads?|helpers?|methods?|propert(?:y|ies)|fields?|parsing|lookups?|getters?|setters?|statements?|usages?)${E}`);
const CODE_BEFORE = re(`${B}(?:hàm|lời gọi|lệnh|phương thức|thuộc tính|biến|method|function|calls? to|property)\\s+$`);
const inCode = (text, f) => PROPERTY.test(f.path) && (OBJECT.test(f.path) || CODE_AFTER.test(text.slice(f.at + f.path.length)) || CODE_BEFORE.test(text.slice(0, f.at)));

/**
 * @param reply    what the agent wrote in this turn
 * @param ask      what you had written
 * @param steps    followSteps().steps()
 * @param runs     the checks it ran, as on the change card (checks.mjs), oldest first
 * @param changed  paths that differ between the two snapshots; null: there are none to compare
 * @param before   paths earlier turns of the chat changed
 * @param earlier  the checks of the last turn that ran any; `moved` on one: files are different since then (null: cannot be told)
 * @param alone    no other chat worked in the folder meanwhile
 * @param root     the project's folder
 * @param fresh    (path) => was it written during the turn: true, false, null when it is not there, undefined when it is not looked at
 * Returns what is worth telling, or null.
 */
export function checkClaims({ reply, ask = '', steps = [], runs: checks = [], changed = null, before = [], earlier = [], alone = true, root = '', fresh = () => false }) {
  const runs = allRuns(steps, checks);
  const seen = { steps, runs, changed: changed ?? [], before, earlier, root, fresh, complete: changed !== null && alone, changedNow: Boolean(changed?.length) };
  const claims = [];
  const had = new Set();
  const add = (kind, key, text, verdict) => {
    if (!verdict || had.has(`${kind}:${key}`) || claims.length >= CLAIMS_MAX) return;
    had.add(`${kind}:${key}`);
    claims.push({ kind, text: stepDetail(text.replaceAll('`', ''), TEXT_MAX), ...verdict });
  };
  const all = sentences(reply);
  let owned = false; // it says itself that not all tests passed
  for (const [at, s] of all.entries()) {
    if (/\?["”)]*$/.test(s)) continue;
    const parts = clauses(s);
    const open = (i) => !HEDGE.test(parts.slice(0, i).join(' , ')); // "if …, the tests pass"
    parts.forEach((part, i) => {
      if (!open(i)) return;
      const t = saidPass(part);
      if (t && !SOME.test(part)) {
        const short = ownsShort(all, at, t);
        owned ||= short;
        add('tests', ALL.test(part) ? 'all' : t.groups?.n ?? '', s, judgeCheck('tests', seen, { all: (t.groups?.n ? WHOLE : ALL).test(part), n: Number(t.groups?.n) || null, short, part: PART.test(t[0]) }));
      }
      const b = find(BUILD, part, true);
      if (b) add('build', partsOf(b[0]).join(), s, judgeBuilds(b[0], seen));
    });
    if (find(WORKS, s) && !claims.some((c) => c.text === stepDetail(s.replaceAll('`', ''), TEXT_MAX))) add('works', '', s, judgeWorks(seen));
    const ran = RAN.exec(s);
    if (ran && !HEDGE.test(s.slice(0, ran.index)) && !NOT.test(s) && /\s/.test(ran.groups.cmd.trim())) add('run', ran.groups.cmd.trim(), s, judgeRan(ran.groups.cmd.trim(), seen));
    const bare = s.replaceAll('`', '');
    const files = pathsIn(bare);
    if (!files.length || HEDGE.test(bare.slice(0, files[0].at))) continue; // what comes after the file is only why it was changed
    // "updated a.js, but did not run it": the "not" is about something else
    const denied = (f) => NOT.test(bare.slice(0, f.at) + clauses(bare.slice(f.at + f.path.length))[0]);
    const file = (f) => { const v = judgeFile(f.path, seen); return v?.state === 'unbacked' && inCode(bare, f) ? null : v; };
    const did = DID.exec(bare);
    const led = !did && files[0].at === 0 && LED.test(bare.slice(files[0].path.length).replace(/^[\s:–—(-]+/, ''));
    if (led && !denied(files[0])) add('edit', files[0].path, s, file(files[0]));
    if (!did) continue;
    for (const f of files) {
      if (f.at < did[0].length || denied(f)) continue;
      if (APART.test(bare.slice(did[0].length, f.at))) break; // the rest of the sentence is about something else
      add('edit', f.path, s, file(f));
    }
  }

  const out = {};
  if (claims.length) out.claims = claims;
  const lastTests = runs.findLast((r) => r.kind === 'tests');
  if (lastTests && !lastTests.loose && judgeRun(lastTests).state === 'failed' && !owned && !tellsFailure(reply, all) && !claims.some((c) => c.state === 'contradicted' && c.kind === 'tests')) out.hushed = { command: lastTests.command };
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
