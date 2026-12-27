/*
 * The real page and server with a scripted agent, in a throwaway home: for looking at the app without
 * an account, a CLI or quota. What you write decides what the agent does:
 *   "dài N"   a reply of N paragraphs, a few words at a time, with steps      (default 60)
 *   "hỏi"     asks to run a command and waits for your answer
 *   "bước"    every way a step can end, steps of the same name, a long diff, one never reported on
 *   "ba thẻ"  three requests at once
 *   "lỗi"     fails    "chậm"  works for 60 s, until you press Stop
 *   "đối chiếu"  a reply that says more than was done: the card of its claims (claims.mjs)
 *   "việc"    a task list that moves on every 3 s (open another chat meanwhile: the list stays one)
 *   node tools/ui-replay.mjs [--port 4399] [--chats 10] [--home folder]
 * With --home the data stays there, so a restart (or a kill) can be looked at too.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const kept = process.argv.includes('--home') ? resolve(process.argv[process.argv.indexOf('--home') + 1]) : null;
const root = kept ?? join(tmpdir(), `acvx-ui-replay-${process.pid}`);
const again = existsSync(join(root, 'acm', 'chats')); // started before: its chats are there
const home = (name) => { const p = join(root, name); mkdirSync(p, { recursive: true }); return p; };
Object.assign(process.env, {
  ACM_HOME: home('acm'), ACM_CLAUDE_BASE: home('claude'), ACM_CODEX_BASE: home('codex'), ACM_GEMINI_BASE: join(root, 'gemini'), ACM_CLAUDE_GLOBAL_JSON: join(root, 'claude.json'),
  ACM_CLAUDE_APP_DATA: join(root, 'app'), ACM_AGENTS_SKILLS: join(root, 'skills'), ACM_ZCODE_HOME: join(root, 'zcode'), ACM_ANTIGRAVITY_HOME: join(root, 'ag'), ACM_AGY_BASE: join(root, 'agy'),
  ACM_VSCODE_USER: join(root, 'vscode'), ACM_CURSOR_USER: join(root, 'cursor'),
});
writeFileSync(join(root, 'claude.json'), '{}');
writeFileSync(join(home('claude'), '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'not-real', expiresAt: Date.now() + 9e9 } }));
writeFileSync(join(home('codex'), 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'not-real', account_id: 'x' } }));
const { initAcm } = await import('../src/profiles.mjs');
const { appendChatTranscript, createChat, saveChat } = await import('../src/chats.mjs');
const { toolTracker } = await import('../src/tool-events.mjs');
const { turnTiming } = await import('../src/turn-timing.mjs');
const { createAcmServer } = await import('../src/web/server.mjs');

const sleep = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
const MARK = 'Tin nhắn mới của người dùng:';
const said = (p) => (p.includes(MARK) ? p.slice(p.lastIndexOf(MARK) + MARK.length) : p).trim().split('\n')[0]; // your message, without the notes after it
async function runTurn({ prompt, cwd, onEvent, onPreview, approval, signal, inject }) {
  const text = said(prompt);
  const timing = turnTiming();
  timing.call('claude'); timing.mark('ready'); timing.mark('first');
  let n = 0;
  const step = async (name, detail, ms = 40) => { const id = `s${n += 1}`; onEvent({ type: 'tool', id, name, detail }); await sleep(ms, signal); onEvent({ type: 'tool-end', id, status: signal.aborted ? 'stopped' : 'ok', ms, output: 'đã xong' }); };
  if (inject) inject.fn = (t, id) => { onEvent({ type: 'inject', id, text: t }); return true; };
  if (/(^|\s)việc/.test(text)) {
    const list = (k) => ['Đọc mã', 'Sửa', 'Kiểm tra'].map((t, i) => ({ text: t, status: i < k ? 'completed' : i === k ? 'in_progress' : 'pending' }));
    for (let k = 0; k <= 3 && !signal.aborted; k += 1) { onEvent({ type: 'todos', title: 'Danh sách đi dần', todos: list(k) }); if (k < 3) await sleep(3000, signal); }
    onEvent({ type: 'text', text: 'Xong cả ba việc.' });
    return { ok: !signal.aborted, text: 'Xong cả ba việc.', vendorSessionId: 'replay', cost: 0, tokens: { input: 10, output: 20, total: 30 }, ...(signal.aborted ? { error: { kind: 'aborted', message: 'Đã dừng' } } : {}) };
  }
  onEvent({ type: 'todos', todos: [{ text: 'Đọc mã', status: 'completed' }, { text: 'Sửa', status: 'in_progress' }] });
  const done = (reply) => (signal.aborted ? { ok: false, text: reply, error: { kind: 'aborted', message: 'Đã dừng' } } : { ok: true, text: reply, vendorSessionId: 'replay', cost: 0, tokens: { input: 10, output: 20, total: 30 } });
  if (/(^|\s)lỗi/.test(text)) return { ok: false, text: '', error: { kind: 'error', message: 'Lỗi mô phỏng' } };
  if (/(^|\s)bước/.test(text)) {
    const tools = toolTracker(onEvent);
    const diff = (k) => [{ path: 'src/a.js', kind: { type: 'update' }, diff: `@@ -1,${k} +1,${k} @@\n${Array.from({ length: k }, (_, i) => `-cũ ${i}\n+mới ${i}`).join('\n')}\n` }];
    for (const [i, how] of [{ status: 'ok', text: 'đạt\n' }, { status: 'error', exit: 3, text: 'x\n'.repeat(9000) }, { status: 'refused' }, { status: 'stopped' }].entries()) { tools.start(`b${i}`, { name: 'shell', detail: 'npm test' }); tools.end(`b${i}`, how); }
    for (const [i, status] of ['ok', 'refused', 'error'].entries()) { tools.start(`e${i}`, { name: 'edit', detail: 'src/a.js' }); tools.end(`e${i}`, { status, changes: diff(i ? 2 : 900) }); }
    tools.start('never', { name: 'shell', detail: 'không báo kết quả' });
    tools.finish();
    onEvent({ type: 'text', text: 'Hết các bước.' });
    return done('Hết các bước.');
  }
  if (/(^|\s)đối chiếu/.test(text)) {
    const tools = toolTracker(onEvent);
    const run = (id, name, detail, how) => { tools.start(id, { name, detail, ...(name === 'Bash' ? { command: detail } : {}) }); tools.end(id, how); };
    writeFileSync(join(cwd, 'gio-hang.js'), `// ${Date.now()}\n`);
    writeFileSync(join(cwd, 'cau-hinh.json'), `{"at":${Date.now()}}\n`);
    run('1', 'Edit', join(cwd, 'gio-hang.js'));
    run('2', 'Bash', 'npm run build && node ghi-cau-hinh.mjs', { text: 'done\n' });
    run('3', 'Bash', 'npm run build', { text: 'done\n' });
    const reply = 'Đã sửa `gio-hang.js` để tính lại tổng tiền.\n\nĐã thêm test vào `gio-hang.test.js`.\n\nBuild thành công. Tất cả 12 test đều đạt.';
    onEvent({ type: 'text', text: reply });
    return done(reply);
  }
  if (/(^|\s)(ba thẻ|ba the)/.test(text)) { // without marks: a real keyboard in a test

    const got = await Promise.all(['một', 'hai', 'ba'].map((x) => approval.ask({ tool: 'Bash', detail: `echo ${x}`, input: { command: `echo ${x}` } })));
    const reply = got.map((a) => (a.allow ? 'cho phép' : 'từ chối')).join(', ');
    onEvent({ type: 'text', text: reply });
    return done(reply);
  }
  if (/(^|\s)hỏi/.test(text)) {
    const id = 'ask1';
    onEvent({ type: 'tool', id, name: 'Bash', detail: 'npm test' });
    await sleep(1500, signal); // time to begin writing, also where a test types slowly
    const a = await approval.ask({ tool: 'Bash', detail: 'npm test', input: { command: 'npm test' } });
    onEvent({ type: 'tool-end', id, status: a.allow ? 'ok' : 'refused' });
    const reply = a.allow ? 'Bạn đã cho phép.' : 'Bạn đã từ chối.';
    onEvent({ type: 'text', text: reply });
    return done(reply);
  }
  if (/(^|\s)chậm/.test(text)) { for (let i = 0; i < 60 && !signal.aborted; i += 1) await step('Bash', `bước ${i}`, 1000); onEvent({ type: 'text', text: 'Hết.' }); return done('Hết.'); }
  const total = Number(/dài (\d+)/.exec(text)?.[1] ?? 60);
  let all = '';
  for (let i = 0; i < total && !signal.aborted; i += 1) {
    if (i % 5 === 0) { await step('Read', `src/file${i}.js`); await step('Edit', `src/file${i}.js`); }
    const para = `**Đoạn ${i + 1}.** ${'Nội dung tiếng Việt có dấu để kiểm tra cuộn và vẽ chữ. '.repeat(3)}${i % 7 === 3 ? '\n\n```js\nconst x = 1;\n```' : ''}`;
    for (const w of para.match(/.{1,24}/gs)) { onPreview?.(w); await sleep(8, signal); }
    onEvent({ type: 'text', text: para });
    all += `${all ? '\n\n' : ''}${para}`;
  }
  const next = '\n\n```acm-next\nviết test cho phần này\n```';
  onEvent({ type: 'text', text: next });
  return done(all + next);
}

const cfg = initAcm({ log() {} });
const cwd = home('project');
for (let c = 0; c < (again ? 0 : arg('chats', 10)); c += 1) {
  const chat = createChat(cfg, { cwd, title: `Chat dài ${c + 1}` });
  saveChat(cfg, chat);
  await new Promise((ok) => setTimeout(ok, 5)); // two chats of one instant have no order
  appendChatTranscript(cfg, chat.id, Array.from({ length: 200 }, (_, i) => (i % 2
    ? { ts: new Date(Date.now() - (200 - i) * 60_000).toISOString(), role: 'assistant', provider: i % 4 === 1 ? 'claude' : 'codex', profile: 'mẫu', text: `Trả lời ${i}. ${'Một câu dài vừa phải. '.repeat(12)}`, flow: [{ k: 'tool', name: 'Read', detail: `f${i}.js`, status: 'ok', ms: 5 }] }
    : { ts: new Date(Date.now() - (200 - i) * 60_000).toISOString(), role: 'user', text: `Câu hỏi ${i} của chat ${c + 1}` })));
}
const { server } = createAcmServer({ runTurn, spawnLogin() {}, ensure: async (_, b) => b });
server.listen(arg('port', 4399), '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));
const end = () => { if (!kept) try { rmSync(root, { recursive: true, force: true }); } catch { /* in use */ } process.exit(0); };
process.on('SIGINT', end); process.on('SIGTERM', end);
