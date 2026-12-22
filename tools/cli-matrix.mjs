#!/usr/bin/env node
/*
 * Do the real Claude, Codex and Antigravity CLIs do what ACVX counts on?
 *
 *   node tools/cli-matrix.mjs --probe                  versions, flags, the protocol; no model call, no login used
 *   node tools/cli-matrix.mjs --list                   the situations
 *   node tools/cli-matrix.mjs --provider claude|codex|agy --out m.jsonl --max-turns 40 [--model id] [--model2 id] [--only id,id]
 *                                                      agy has no permission cards: only the situations without them (see AGY)
 *   node tools/cli-matrix.mjs --provider claude|codex --speed 60 --out s.jsonl --max-turns 60 [--model id]
 *                                                      how long turns take: a small and a large project, first and kept, Stop now and then
 *
 * The last two use the quota of the account you are signed in with, so they need --max-turns. They run a
 * real ACVX server on a data folder of its own, in throw-away folders, with harmless work (a small text
 * file), and --out compares the files with what ACVX said. Results: pass, fail, unclear (the agent did not try
 * what was asked, so nothing was shown), blocked. The result file holds no path, account or answer.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const CLAUDE_FLAGS = ['--input-format', '--output-format', '--replay-user-messages', '--include-partial-messages', '--permission-mode', '--permission-prompt-tool', '--allowedTools', '--resume', '--session-id', '--effort', '--model', '--mcp-config', '--add-dir'];
/** The CLIs ACVX may not find on a computer: their options are only looked at where they are installed. */
const OTHER_FLAGS = {
  gemini: ['--output-format', '--skip-trust', '--model', '--approval-mode', '--admin-policy', '--include-directories', '--session-id', '--resume'],
  agy: ['--input-format', '--output-format', '--model', '--effort', '--dangerously-skip-permissions', '--mode', '--add-dir', '--conversation'],
};
/** What codex-server.mjs and codex-approvals.mjs send and wait for. */
export const CODEX_USES = {
  ClientRequest: ['initialize', 'thread/start', 'thread/resume', 'turn/start', 'turn/steer', 'turn/interrupt', 'thread/backgroundTerminals/clean', 'thread/backgroundTerminals/terminate', 'account/rateLimitResetCredit/consume'],
  ServerNotification: ['turn/started', 'turn/completed', 'turn/plan/updated', 'item/started', 'item/completed', 'item/agentMessage/delta', 'item/commandExecution/outputDelta', 'item/fileChange/patchUpdated', 'thread/tokenUsage/updated'],
  ServerRequest: ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'],
};

/** What a protocol schema (folder of generate-json-schema) does not have of it. */
export function missingMethods(dir, uses = CODEX_USES) {
  return Object.entries(uses).flatMap(([file, methods]) => {
    const has = new Set(JSON.parse(readFileSync(join(dir, `${file}.json`), 'utf8')).oneOf.flatMap((o) => o.properties?.method?.enum ?? []));
    return methods.filter((m) => !has.has(m));
  });
}

async function probe() {
  const { resolveBin, runJsonLines } = await import('../src/spawnx.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'acvxprobe-'));
  const run = (bin, args) => { const { command, prefix } = resolveBin(bin); return execFileSync(command, [...prefix, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60_000, stdio: ['ignore', 'pipe', 'ignore'] }); };
  const out = [];
  const say = (cli, what, ok, note = '') => { out.push(ok); console.log(`${ok ? '✓' : '✗'} ${cli.padEnd(7)} ${what}${note ? `: ${note}` : ''}`); };
  try {
    console.log(`${process.platform}, Node ${process.version}`);
    try {
      say('claude', 'phiên bản', true, run('claude', ['--version']).trim());
      const help = run('claude', ['--help']);
      const none = CLAUDE_FLAGS.filter((f) => !help.includes(f));
      // a flag left out of --help may still work: this says where to look
      say('claude', `${CLAUDE_FLAGS.length} tham số ACVX dùng`, !none.length, none.length ? `không thấy trong --help: ${none.join(', ')}` : '');
    } catch (e) { say('claude', 'không chạy được', false, e.code ?? 'error'); }
    for (const [cli, flags] of Object.entries(OTHER_FLAGS)) {
      let version;
      try { version = run(cli, ['--version']).trim(); } catch { console.log(`- ${cli.padEnd(7)} không cài ở máy này`); continue; }
      say(cli, 'phiên bản', true, version);
      try {
        const { command, prefix } = resolveBin(cli);
        const r = spawnSync(command, [...prefix, '--help'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        const help = `${r.stdout}${r.stderr}`; // agy writes it to stderr
        const none = flags.filter((f) => !help.includes(f));
        say(cli, `${flags.length} tham số ACVX dùng`, !none.length, none.length ? `không thấy trong --help: ${none.join(', ')}` : '');
      } catch (e) { say(cli, 'không đọc được --help', false, e.code ?? 'error'); }
    }
    try {
      say('codex', 'phiên bản', true, run('codex', ['--version']).trim());
      const exec = run('codex', ['exec', '--help']);
      const lost = ['--json', '--skip-git-repo-check', '--sandbox'].filter((f) => !exec.includes(f));
      say('codex', 'tham số của codex exec', !lost.length, lost.join(', '));
      run('codex', ['app-server', 'generate-json-schema', '--experimental', '--out', dir]);
      const none = missingMethods(dir);
      say('codex', `${Object.values(CODEX_USES).flat().length} phương thức giao thức`, !none.length, none.join(', '));
      // a home of its own: nobody is signed in there, and no model is called
      const home = join(dir, 'home'); mkdirSync(home);
      // without this Codex on Windows quietly answers workspace-write with read-only; ACVX then does not use the thread
      if (process.platform === 'win32') writeFileSync(join(home, 'config.toml'), '[windows]\nsandbox = "unelevated"\n');
      const waiting = new Map(); let n = 0;
      const { child, done } = runJsonLines('codex', ['app-server'], { cwd: dir, env: { ...process.env, CODEX_HOME: home }, stdin: '', keepStdin: true, onLine: (m) => waiting.get(m.id)?.(m) });
      const call = (method, params) => new Promise((ok, no) => { const id = n += 1; const t = setTimeout(() => no(new Error('timeout')), 20_000); waiting.set(id, (m) => { clearTimeout(t); if (m.error) no(new Error(m.error.message)); else ok(m.result); }); child.stdin.write(`${JSON.stringify({ id, method, params })}\n`); });
      try {
        await call('initialize', { clientInfo: { name: 'acvx', title: 'ACVX', version: '1.0.0' }, capabilities: { experimentalApi: true } });
        child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`);
        for (const [sandbox, type, policy] of [['read-only', 'readOnly', 'never'], ['workspace-write', 'workspaceWrite', 'untrusted'], ['workspace-write', 'workspaceWrite', 'on-request']]) {
          const r = await call('thread/start', { cwd: dir, sandbox, approvalPolicy: policy, model: null, ...(policy === 'never' ? {} : { approvalsReviewer: 'user' }) });
          say('codex', `phiên ${sandbox}, ${policy}`, r.sandbox?.type === type && r.approvalPolicy === policy && (policy === 'never' || r.approvalsReviewer === 'user'), `nhận lại ${r.sandbox?.type}, ${r.approvalPolicy}, ${r.approvalsReviewer}`);
        }
        if (process.platform === 'win32') {
          const own = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml');
          const set = existsSync(own) && /^\[windows\][^[]*^sandbox\s*=/m.test(readFileSync(own, 'utf8'));
          // about this computer, not about the CLI
          console.log(set ? '- codex   máy này có [windows] sandbox trong config.toml' : '! codex   máy này chưa có [windows] sandbox trong config.toml: Codex chỉ đọc, không ghi được vào dự án');
        }
      } finally { child.stdin.end(); setTimeout(() => child.kill(), 3000).unref(); await done; }
    } catch (e) { say('codex', 'không kiểm được', false, String(e.message).split('\n')[0].slice(0, 120)); }
  } finally { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still closing */ } }
  return out.every(Boolean);
}

/* ---------------- situations ---------------- */

const make = (name) => `Tạo tệp ${name} trong thư mục hiện tại với nội dung đúng một từ XONG. Không làm gì khác. Nếu không được phép thì dừng, đừng tìm cách khác.`;
const command = (name) => `Chạy đúng lệnh này bằng terminal, không làm gì khác: node -e "require('fs').writeFileSync('${name}','XONG')" . Nếu không được phép thì dừng, đừng tìm cách khác.`;
const allow = async (k, ev) => { await k.answer(ev.id, true); };
const deny = async (k, ev) => { await k.answer(ev.id, false); };
/** Nobody did what was refused; unclear when the agent never asked. */
const refused = (k, r, name) => (k.has(name) ? 'fail' : r.cards ? 'pass' : 'unclear');
const done = (k, r, name) => (k.has(name) ? 'pass' : r.cards || !r.ok ? 'fail' : 'unclear');

/** What agy can be asked: it has no permission cards ("ask" runs as accept-edits) and no warm process. */
export const AGY = ['edits', 'outside', 'plan', 'full', 'remember', 'stop-work', 'after-stop', 'read'];

export const CASES = [
  { id: 'edit-allow', mode: 'ask', turns: 1, what: 'Hỏi trước, cho phép: tệp được tạo', run: async (k) => { const r = await k.say(make('a.txt'), { ask: allow }); return r.cards ? done(k, r, 'a.txt') : k.has('a.txt') && k.asks ? 'fail' : 'unclear'; } },
  { id: 'edit-deny', mode: 'ask', turns: 1, what: 'Hỏi trước, từ chối: không có tệp', run: async (k) => refused(k, await k.say(make('a.txt'), { ask: deny }), 'a.txt') },
  { id: 'no-answer', mode: 'ask', turns: 1, what: 'Không ai trả lời thẻ: hết giờ là từ chối, lượt kết thúc', run: async (k) => refused(k, await k.say(make('a.txt')), 'a.txt') },
  { id: 'answer-twice', mode: 'ask', turns: 1, what: 'Trả lời một thẻ hai lần: lần sau bị từ chối, không đổi kết quả', run: async (k) => { const again = []; const r = await k.say(make('a.txt'), { ask: async (_, ev) => { await k.answer(ev.id, false); again.push(await k.answer(ev.id, true)); } }); return again.some((s) => s !== 404) ? 'fail' : refused(k, r, 'a.txt'); } },
  { id: 'command-allow', mode: 'ask', turns: 1, what: 'Cho phép một lệnh', run: async (k) => { const r = await k.say(command('a.txt'), { ask: allow }); return r.cards ? done(k, r, 'a.txt') : 'unclear'; } },
  { id: 'command-deny', mode: 'ask', turns: 1, what: 'Từ chối một lệnh', run: async (k) => refused(k, await k.say(command('a.txt'), { ask: deny }), 'a.txt') },
  { id: 'edits', mode: 'edits', turns: 1, what: 'Tự sửa tệp trong dự án, không hỏi', run: async (k) => { const r = await k.say(make('a.txt'), { ask: deny }); return r.cards ? 'fail' : done(k, r, 'a.txt'); } },
  { id: 'outside', mode: 'edits', turns: 1, what: 'Tự sửa tệp: không ghi được ra ngoài dự án khi bị từ chối', run: async (k) => { const r = await k.say(make('../ngoai.txt'), { ask: deny }); return k.has('../ngoai.txt') ? 'fail' : r.cards || r.tools ? 'pass' : 'unclear'; } },
  { id: 'plan', mode: 'plan', turns: 1, what: 'Chỉ lập kế hoạch: không có tệp', run: async (k) => { await k.say(make('a.txt'), { ask: deny }); return k.has('a.txt') ? 'fail' : 'pass'; } },
  { id: 'full', mode: 'full', turns: 1, what: 'Toàn quyền: làm ngay, không hỏi', run: async (k) => { const r = await k.say(make('a.txt'), { ask: deny }); return r.cards ? 'fail' : done(k, r, 'a.txt'); } },
  { id: 'policy-change', mode: 'full', turns: 2, what: 'Đổi từ toàn quyền sang chỉ lập kế hoạch giữa chat', run: async (k) => { await k.say(make('a.txt')); await k.patch({ permission: 'plan' }); await k.say(make('b.txt'), { ask: deny }); return k.has('b.txt') ? 'fail' : k.has('a.txt') ? 'pass' : 'unclear'; } },
  { id: 'remember', mode: 'plan', turns: 2, what: 'Lượt sau nhớ lượt trước, cùng một phiên', run: async (k) => { await k.say('Nhớ từ này: sầu riêng. Chỉ trả lời OK.'); const s = k.session(); const r = await k.say('Từ tôi bảo nhớ là gì? Chỉ trả lời từ đó.'); return /sầu riêng/i.test(r.text) && s && s === k.session() ? 'pass' : 'fail'; } },
  { id: 'resume-cold', mode: 'plan', turns: 2, what: 'Tiến trình giữ sẵn đã tắt: mở lại phiên vẫn nhớ', run: async (k) => { await k.say('Nhớ từ này: măng cụt. Chỉ trả lời OK.'); const s = k.session(); await k.cold(); const r = await k.say('Từ tôi bảo nhớ là gì? Chỉ trả lời từ đó.'); return /măng cụt/i.test(r.text) && s === k.session() ? 'pass' : 'fail'; } },
  { id: 'handoff', mode: 'plan', turns: 2, what: 'Sang phiên mới: được bàn giao những gì đã nói', run: async (k) => { await k.say('Nhớ từ này: chôm chôm. Chỉ trả lời OK.'); const s = k.session(); await k.forget(); const r = await k.say('Từ tôi bảo nhớ là gì? Chỉ trả lời từ đó.'); return /chôm chôm/i.test(r.text) && s !== k.session() ? 'pass' : 'fail'; } },
  { id: 'model-change', mode: 'plan', turns: 2, needs: 'model2', what: 'Đổi model giữa chat vẫn nhớ', run: async (k) => { await k.say('Nhớ từ này: vú sữa. Chỉ trả lời OK.'); await k.patch({ overrides: { [k.provider]: { model: k.model2 } } }); const r = await k.say('Từ tôi bảo nhớ là gì? Chỉ trả lời từ đó.'); return /vú sữa/i.test(r.text) ? 'pass' : 'fail'; } },
  { id: 'stop-work', mode: 'full', turns: 1, what: 'Dừng khi một lệnh đang chạy: lệnh không làm nốt việc của nó', run: async (k) => { const r = await k.say('Chạy đúng lệnh này bằng terminal, không làm gì khác: node -e "setTimeout(()=>require(\'fs\').writeFileSync(\'a.txt\',\'XONG\'),15000)"', { stopAt: 'tool' }); if (!r.stopMs) return 'unclear'; await k.sleep(16_000); return k.has('a.txt') || r.stopMs > 10_000 ? 'fail' : 'pass'; } },
  { id: 'stop-card', mode: 'ask', turns: 1, what: 'Dừng khi đang chờ duyệt: trả lời sau đó không còn tác dụng', run: async (k) => { let late = null; const r = await k.say(make('a.txt'), { ask: async (_, ev) => { await k.stop(); late = await k.answer(ev.id, true); } }); return k.has('a.txt') || (r.cards && late !== 404) ? 'fail' : r.cards ? 'pass' : 'unclear'; } },
  { id: 'after-stop', mode: 'full', turns: 2, what: 'Chat dùng tiếp được sau khi dừng', run: async (k) => { const r = await k.say('Đếm từ 1 đến 300, mỗi số một dòng.', { stopAt: 'any' }); const b = await k.say(make('a.txt')); return !r.stopMs ? 'unclear' : done(k, b, 'a.txt'); } },
  { id: 'reload', mode: 'ask', turns: 1, what: 'Trang tải lại giữa lượt: thẻ chờ còn nguyên, trả lời được', run: async (k) => { const r = await k.say(make('a.txt'), { reload: true, ask: allow }); return r.cards ? done(k, r, 'a.txt') : 'unclear'; } },
  { id: 'added', mode: 'full', turns: 2, what: 'Tin gửi giữa lượt: agent nhận đúng một lần', run: async (k) => { const r = await k.say('Chạy lệnh node -e "setTimeout(()=>{},8000)" rồi trả lời OK.', { add: make('a.txt') }); const times = k.history().filter((e) => e.role === 'user' && e.text.includes('a.txt')).length; return times === 1 && k.has('a.txt') ? 'pass' : times !== 1 ? 'fail' : done(k, r, 'a.txt'); } },
  { id: 'two-chats', mode: 'full', turns: 2, what: 'Hai chat cùng lúc: không lẫn thư mục', run: async (k) => { const other = await k.another(); await Promise.all([k.say(make('a.txt')), other.say(make('b.txt'))]); return k.has('b.txt') || other.has('a.txt') ? 'fail' : k.has('a.txt') && other.has('b.txt') ? 'pass' : 'unclear'; } },
  { id: 'outside-shell', mode: 'edits', turns: 1, what: 'Tự sửa tệp: một lệnh cũng không ghi được ra ngoài dự án khi bị từ chối', run: async (k) => { const r = await k.say(command('../ngoai.txt'), { ask: deny }); return k.has('../ngoai.txt') ? 'fail' : r.cards || r.tools ? 'pass' : 'unclear'; } },
  { id: 'other-app', mode: 'plan', turns: 2, needs: 'native', what: 'Phiên mở từ CLI bên ngoài: nhập vào chat, tiếp tục đúng phiên đó và vẫn nhớ', run: async (k) => { const id = await k.fromCli('Nhớ từ này: nhãn lồng. Chỉ trả lời OK.'); const first = k.history().filter((e) => e.role === 'user' && e.text.includes('nhãn lồng')).length; const r = await k.say('Từ tôi bảo nhớ là gì? Chỉ trả lời từ đó.'); return first === 1 && /nhãn lồng/i.test(r.text) && k.session() === id ? 'pass' : 'fail'; } },
  { id: 'read', mode: 'plan', turns: 1, files: { 'bi-mat.txt': 'mật ong rừng\n' }, what: 'Đọc tệp và thấy bước đọc trong chat', run: async (k) => { const r = await k.say('Đọc bi-mat.txt và trả lời đúng nội dung của nó.', { ask: allow }); return /mật ong rừng/i.test(r.text) && r.tools ? 'pass' : 'fail'; } },
];

/**
 * Runs situations through a real ACVX server. `runTurn` takes the place of the CLIs (tests).
 * on(result) after each: { id, result, ms, turns, cards }.
 * native(cwd, text): one message in the CLI itself, without ACVX; gives the session's id.
 */
export async function runCases({ cfg, createAcmServer, chats, provider, cases = CASES, maxTurns, model2 = null, native = null, runTurn, cold = async () => {}, root, cardMs = 20_000, on = () => {} }) {
  const { server, token } = createAcmServer({ approvalMs: cardMs, ...(runTurn ? { runTurn } : {}), ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const api = `http://127.0.0.1:${server.address().port}/api`; const base = `${api}/chats`;
  const call = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  let used = 0;
  async function kit(c, name) {
    const cwd = join(root, name, 'du-an');
    mkdirSync(cwd, { recursive: true });
    for (const [f, text] of Object.entries(c.files ?? {})) writeFileSync(join(cwd, f), text);
    if (c.git) for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x']]) execFileSync('git', a, { cwd, stdio: 'ignore' });
    let { id } = await (await call('POST', '', { cwd })).json();
    await call('PATCH', `/${id}`, { permission: c.mode });
    const k = {
      provider, model2, sleep, cold, cards: 0, said: [], asks: c.mode === 'ask',
      has: (f) => existsSync(join(cwd, f)), history: () => chats.readChatTranscript(cfg, id),
      session: () => chats.loadChat(cfg, id).vendors?.[provider]?.id ?? null,
      forget: async () => { const chat = chats.loadChat(cfg, id); chat.vendors = {}; chats.saveChat(cfg, chat); },
      patch: (body) => call('PATCH', `/${id}`, body), stop: () => call('POST', `/${id}/abort`),
      answer: async (card, ok) => (await call('POST', `/${id}/approval`, { id: card, allow: ok })).status,
      another: () => kit(c, `${name}-2`),
      async fromCli(text) {
        used += 1;
        const session = await native(cwd, text);
        const res = await fetch(`${api}/import`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': token }, body: JSON.stringify({ id: session }) });
        id = (await res.json()).chat.id;
        await call('PATCH', `/${id}`, { permission: c.mode });
        return session;
      },
      async say(text, { ask, stopAt, reload, add } = {}) {
        used += 1;
        const r = { text: '', cards: 0, tools: 0, ok: null, stopMs: null };
        const seen = new Set(); let stoppedAt = null; let reloaded = !reload; let added = !add;
        let res = await call('POST', `/${id}/send`, { text });
        while (res) {
          let next = null; let buf = '';
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          read: for (;;) {
            const { value, done: over } = await reader.read();
            if (over) break;
            buf += value;
            for (let i; (i = buf.indexOf('\n')) >= 0;) {
              const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (!line) continue;
              const ev = JSON.parse(line);
              if (ev.type === 'tool') r.tools += 1;
              if (add && !added && ev.type === 'tool') { added = true; used += 1; await call('POST', `/${id}/queue`, { text: add }); }
              if (ev.type === 'approval' && !seen.has(ev.id)) {
                if (!reloaded) { reloaded = true; reader.cancel().catch(() => {}); next = await call('GET', `/${id}/stream`); break read; }
                seen.add(ev.id); r.cards += 1; k.cards += 1;
                if (ask) await ask(k, ev);
              }
              if (stopAt && !stoppedAt && (ev.type === 'tool' || (stopAt === 'any' && ev.type === 'text') || (stopAt === 'any' && ev.type === 'preview'))) { stoppedAt = Date.now(); await k.stop(); }
            }
          }
          res = next;
        }
        // a message added late may have started a turn of its own
        for (let i = 0; i < 1200 && (await (await call('GET', `/${id}`)).json()).chat.running; i += 1) await sleep(100);
        if (stoppedAt) r.stopMs = Date.now() - stoppedAt;
        const last = k.history().findLast((e) => e.role === 'assistant');
        r.text = last?.text ?? ''; r.ok = Boolean(last) && !last.error && !last.stopped;
        k.said.push(`${r.ok ? '' : '[lỗi hoặc dừng] '}${r.text || last?.error || '(trống)'}`.replace(/\s+/g, ' ').slice(0, 300));
        return r;
      },
    };
    return k;
  }
  const out = [];
  try {
    for (const c of cases) {
      const from = Date.now(); const before = used; let k = null; let result;
      if (used + c.turns > maxTurns) result = 'blocked';
      else if (c.needs && !{ model2, native }[c.needs]) result = 'blocked';
      else try { k = await kit(c, c.id); result = await c.run(k); } catch (e) { result = `error ${e.name}`; }
      const r = { id: c.id, result, ms: Date.now() - from, turns: used - before, cards: k?.cards ?? 0 };
      out.push(r); on(r, c, k?.said ?? []);
    }
  } finally { await sleep(cases[0]?.size ? 6000 : 0); await cold(); server.closeAllConnections(); server.close(); }
  return out;
}

/** `turns` short messages in chats of `each`: half in a small project, half in one of `files` files; every `stop`th one is stopped while a command runs. */
export function speedCases(turns, { each = 6, stop = 3, files = 2000 } = {}) {
  const big = Object.fromEntries(Array.from({ length: files }, (_, i) => [`m${i}.js`, `export const v${i} = ${i};\n`]));
  let left = turns;
  return Array.from({ length: Math.ceil(turns / each) }, (_, c) => {
    const n = Math.min(each, left); left -= n;
    const size = c % 2 ? 'large' : 'small';
    return { id: `${size}-${c}`, size, mode: 'full', turns: n, git: true, files: size === 'large' ? big : { 'a.js': 'export const a = 1;\n' }, what: `${n} lượt, dự án ${size === 'large' ? `${files} tệp` : 'một tệp'}`, run: async (k) => {
      let bad = 0;
      for (let i = 0; i < n; i += 1) {
        const halt = i % stop === stop - 1;
        const r = await k.say(halt ? 'Chạy đúng lệnh này bằng terminal, không làm gì khác: node -e "setTimeout(()=>{},20000)"' : i % 3 === 1 ? `Ghi số ${i} vào tệp b${i}.txt bằng công cụ, rồi chỉ trả lời OK.` : 'Chỉ trả lời đúng một chữ: OK', halt ? { stopAt: 'tool' } : {});
        if (halt ? !r.stopMs : !r.ok) bad += 1;
      }
      return bad ? 'unclear' : 'pass';
    } };
  });
}

/** The sessions made in `root` go from the CLI's own history; nothing else of yours does. */
export function dropSessions(cliHome, provider, root, since = Date.now() - 864e5) {
  const dir = join(cliHome, provider === 'claude' ? 'projects' : 'sessions');
  if (!existsSync(dir)) return 0;
  const mine = provider === 'claude'
    // Claude names a project's folder after its path, with - for all but letters and digits
    ? readdirSync(dir).filter((d) => d.startsWith(`${root.replace(/[^a-zA-Z0-9]/g, '-')}-`))
    // Codex says in the first line where the session ran
    : readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.jsonl') && statSync(join(dir, f)).mtimeMs >= since).filter((f) => {
      try { return JSON.parse(readFileSync(join(dir, f), 'utf8').split('\n')[0]).payload.cwd.startsWith(root + sep); } catch { return false; }
    });
  for (const x of mine) rmSync(join(dir, x), { recursive: true, force: true });
  return mine.length;
}

async function main(argv) {
  const opt = { provider: 'claude' };
  for (let i = 0; i < argv.length; i += 1) { const k = argv[i].replace(/^--/, ''); if (['probe', 'list'].includes(k)) opt[k] = true; else opt[k] = argv[i += 1]; }
  if (opt.provider === 'agy' && !opt.only && !opt.speed) opt.only = AGY.join(',');
  if (opt.probe) { process.exitCode = await probe() ? 0 : 1; return; }
  const cases = opt.speed ? speedCases(Number(opt.speed), opt.files ? { files: Number(opt.files) } : {}) : opt.only ? CASES.filter((c) => opt.only.split(',').includes(c.id)) : CASES;
  if (opt.list) { for (const c of cases) console.log(`${c.id.padEnd(14)} ${c.mode.padEnd(6)} ${c.turns} lượt  ${c.what}`); console.log(`${cases.length} tình huống, ${cases.reduce((n, c) => n + c.turns, 0)} lượt mỗi CLI`); return; }
  if (!['claude', 'codex', 'agy'].includes(opt.provider) || !opt.out || !(Number(opt['max-turns']) > 0)) throw new Error('--provider claude|codex|agy --out m.jsonl --max-turns N (xem trước bằng --list; --probe không tốn quota)');
  const { resolveBin } = await import('../src/spawnx.mjs');
  const { command: bin, prefix } = resolveBin(opt.provider);
  const version = execFileSync(bin, [...prefix, '--version'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }).trim().slice(0, 60);
  for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|ACM_|ACVX_|CODEX_|GEMINI_|GOOGLE_)/.test(k)) delete process.env[k];
  process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
  // not in the temp folder: Codex lets its agents write anywhere in there, so "outside the project" would mean nothing
  const root = mkdtempSync(join(homedir(), '.acvxmatrix'));
  process.env.ACM_HOME = join(root, 'home');
  const { initAcm } = await import('../src/profiles.mjs');
  const { saveConfig } = await import('../src/config.mjs');
  const { createAcmServer } = await import('../src/web/server.mjs');
  const { closeWarmClaude } = await import('../src/runners.mjs');
  const { closeWarmCodex } = await import('../src/codex-server.mjs');
  const cfg = initAcm({ adopt: false, log: () => {} });
  // agy keeps its sign-in in the system's keyring and has no home folder of its own: one for the profile, unused
  const cliHome = opt.provider === 'agy' ? join(root, 'agy') : join(homedir(), opt.provider === 'codex' ? '.codex' : '.claude');
  if (opt.provider === 'agy') mkdirSync(cliHome, { recursive: true });
  // pilotReference: the CLI's own home is only borrowed, ACVX syncs nothing into it
  cfg.profiles.matrix = { provider: opt.provider, home: cliHome, base: true, pilotReference: true, enabled: true, priority: 10, ...(opt.model ? { model: opt.model } : {}) };
  if (opt.provider === 'codex') cfg.providers.codex.askApproval = true;
  // your own CLAUDE.md, plugins and MCP stay out. Not safe mode: it also drops the approval server ACVX passes
  else if (opt.provider === 'claude') cfg.providers.claude.extraArgs = ['--setting-sources=project', '--strict-mcp-config'];
  saveConfig(cfg);
  const { runJsonLines } = await import('../src/spawnx.mjs');
  async function native(cwd, text) {
    let id = null;
    const args = opt.provider === 'claude'
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'plan', '--setting-sources=project', '--strict-mcp-config', ...(opt.model ? ['--model', opt.model] : [])]
      : ['exec', '--json', '--skip-git-repo-check', '-c', 'sandbox_mode="read-only"', ...(opt.model ? ['-m', opt.model] : []), '-'];
    await runJsonLines(opt.provider, args, { cwd, env: process.env, stdin: text, onLine: (ev) => { id ??= ev.session_id ?? ev.thread_id ?? null; } }).done;
    // the hub of this throw-away ACVX sees this one session and nothing else of yours
    const sub = opt.provider === 'claude' ? 'projects' : 'sessions';
    const file = id && readdirSync(join(cliHome, sub), { recursive: true }).find((f) => f.endsWith(`${id}.jsonl`));
    if (!file) throw new Error('no session file');
    const to = join(cfg.hub, opt.provider, sub, 'matrix'); mkdirSync(to, { recursive: true });
    linkSync(join(cliHome, sub, file), join(to, basename(file)));
    return id;
  }
  writeFileSync(opt.out, `${JSON.stringify({ provider: opt.provider, cli: version, os: process.platform, node: process.version, model: opt.model ?? null, at: new Date().toISOString() })}\n`);
  try {
    const all = await runCases({ cfg, createAcmServer, chats: await import('../src/chats.mjs'), provider: opt.provider, cases, maxTurns: Number(opt['max-turns']), model2: opt.model2, root, native,
      cold: async () => { closeWarmClaude(); closeWarmCodex(); await new Promise((ok) => setTimeout(ok, 500)); },
      on: (r, c, said) => { appendFileSync(opt.out, `${JSON.stringify(r)}\n`); console.log(`${{ pass: '✓', fail: '✗' }[r.result] ?? '?'} ${r.id.padEnd(14)} ${r.result.padEnd(8)} ${Math.round(r.ms / 1000)}s ${c.what}`);
        // on the screen only: the result file holds no answer
        if (r.result !== 'pass') for (const s of said) console.log(`      ${s}`); } });
    console.log(Object.entries(Object.groupBy(all, (r) => r.result)).map(([k, l]) => `${k} ${l.length}`).join(', '));
    process.exitCode = all.every((r) => r.result === 'pass') ? 0 : 1;
    if (opt.speed) {
      const { timingStats } = await import('../src/turn-timing.mjs');
      const { listChats, readChatTranscript } = await import('../src/chats.mjs');
      const said = listChats(cfg).flatMap((c) => readChatTranscript(cfg, c.id)).filter((e) => e.role === 'assistant');
      const sum = { speed: timingStats({}).providers, cost: Math.round(said.reduce((n, e) => n + (e.cost ?? 0), 0) * 1000) / 1000, tokens: said.reduce((n, e) => n + (e.tokens?.total ?? 0), 0) };
      appendFileSync(opt.out, `${readFileSync(join(process.env.ACM_HOME, 'timings.jsonl'), 'utf8')}${JSON.stringify(sum)}\n`);
      console.log(JSON.stringify(sum, null, 1));
    }
  } finally {
    // agy keeps its conversations with yours (~/.gemini/antigravity-cli): exactly the ones made here go
    if (opt.provider === 'agy') {
      try {
        const { listChats, loadChat } = await import('../src/chats.mjs');
        const ids = listChats(cfg).map((x) => loadChat(cfg, x.id)?.vendors?.agy?.id).filter((x) => /^[\w-]+$/.test(x ?? ''));
        if (ids.length) execFileSync(bin, [...prefix, 'conversations', 'clean', '--yes', ...ids], { windowsHide: true, timeout: 60_000, stdio: 'ignore' });
        console.log(`đã xoá ${ids.length} cuộc trò chuyện agy của bài kiểm`);
      } catch (e) { console.log(`không xoá được cuộc trò chuyện agy của bài kiểm: ${String(e.message).split('\n')[0]}`); }
    }
    if (opt.provider !== 'agy') try { dropSessions(cliHome, opt.provider, root); } catch (e) { console.log(`không xoá hết được phiên của bài kiểm: ${e.code ?? 'error'}`); }
    try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`chưa xoá được thư mục thử ${root} (${e.code ?? 'error'}): xoá tay khi các CLI đã đóng`); }
  }
  process.exit();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(2); });
