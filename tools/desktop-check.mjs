/*
 * Installs the real packages on a test computer: the older version first, then this one over it while it
 * is open, then the older one again (the way back), then this one, removes it, installs it again and removes it. After every step the
 * app is started as a person starts it and must still have the same chat, account and settings.
 *   node tools/desktop-check.mjs --new <package> --old <package> [--shots folder]
 * It replaces the ACVX installed for this user, so it only runs with ACVX_TEST_COMPUTER=1 and never when
 * an ACVX is installed or answers already. Accounts and CLIs are stand-ins in a throwaway home.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, release, tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const OS = process.platform;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const APP = { win32: join(process.env.LOCALAPPDATA ?? '', 'ACVX', 'acvx.exe'), darwin: '/Applications/ACVX.app/Contents/MacOS/acvx', linux: '/usr/bin/acvx' }[OS];
const health = () => fetch('http://127.0.0.1:4317/healthz', { signal: AbortSignal.timeout(1500) }).then((r) => r.json(), () => null);
const until = async (fn, what, ms = 60_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`chờ quá ${ms / 1000} giây: ${what}`); await sleep(300); } };

if (process.env.ACVX_TEST_COMPUTER !== '1') { console.error('Bài này cài đè và gỡ ACVX. Chỉ chạy trên máy thử, với ACVX_TEST_COMPUTER=1.'); process.exit(2); }
if (existsSync(APP) || await health()) { console.error(`Máy này đã có ACVX (${APP}). Dừng để không đụng vào nó.`); process.exit(2); }

const root = mkdtempSync(join(tmpdir(), 'acvx-desktop-'));
const dir = (n) => { const p = join(root, n); mkdirSync(p, { recursive: true }); return p; };
const env = { ...process.env, ACM_HOME: dir('acm'), ACM_CLAUDE_BASE: dir('claude'), ACM_CODEX_BASE: dir('codex'), ACM_GEMINI_BASE: join(root, 'gemini'), ACM_CLAUDE_GLOBAL_JSON: join(root, 'claude.json') };
writeFileSync(env.ACM_CLAUDE_GLOBAL_JSON, '{}');
const project = dir('du an thử');
// a "claude" that does nothing, so the old version does not install the real one (on Windows that hung, before 1.5.1)
const bin = dir('bin');
writeFileSync(join(bin, 'claude.mjs'), '#!/usr/bin/env node\n', { mode: 0o755 });
if (OS === 'win32') writeFileSync(join(bin, 'claude.cmd'), '@ECHO off\r\n"%dp0%\\claude.mjs" %*\r\n'); else writeFileSync(join(bin, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const PATH = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
env[PATH] = `${bin}${delimiter}${env[PATH]}`;

function install(file) {
  const f = resolve(file);
  if (OS === 'win32') execFileSync(f, ['/S'], { stdio: 'inherit', timeout: 240_000 });
  else if (OS === 'darwin') { spawnSync('rm', ['-rf', '/Applications/ACVX.app']); execFileSync('tar', ['-xzf', f, '-C', '/Applications']); }
  else execFileSync('sudo', ['apt-get', 'install', '-yq', '--allow-downgrades', f], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 240_000 });
  assert.ok(existsSync(APP), `không thấy ${APP} sau khi cài`);
}
const RUNTIME = { win32: join(process.env.LOCALAPPDATA ?? '', 'ACVX', 'runtime'), darwin: '/Applications/ACVX.app/Contents/Resources/runtime', linux: '/usr/lib/ACVX/runtime' }[OS];
const installed = () => JSON.parse(readFileSync(join(RUNTIME, 'package.json'), 'utf8')).version;
/** Processes of the installed app: the window and its backend. */
const ours = () => {
  const folder = { win32: join(process.env.LOCALAPPDATA ?? '', 'ACVX'), darwin: '/Applications/ACVX.app/', linux: '/usr/lib/ACVX/' }[OS];
  const text = OS === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object ExecutablePath | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.ExecutablePath }"], { encoding: 'utf8' })
    : execFileSync('ps', ['-A', '-o', 'pid=', '-o', 'args='], { encoding: 'utf8', maxBuffer: 1e7 });
  return text.split('\n').map((l) => l.trim()).filter((l) => (l.includes(folder) || (OS === 'linux' && / \/usr\/bin\/acvx/.test(l))) && !l.includes('uninstall'));
};
const page = async () => (await fetch('http://127.0.0.1:4317/')).text();
async function api(path, body, method = body ? 'POST' : 'GET') {
  const token = /name="acm-token" content="([^"]+)"/.exec(await page())[1];
  const r = await fetch(`http://127.0.0.1:4317/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await r.text();
  assert.equal(r.status, 200, `${path}: ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
async function open() {
  const kid = spawn(APP, [], { env, stdio: 'ignore' });
  await until(health, 'ACVX trả lời ở cổng 4317');
  await sleep(1500); // the window loads its page
  assert.equal(kid.exitCode, null, 'cửa sổ đã tắt');
  return kid;
}
async function quit(kid) {
  await api('app/prepare-update', {}).catch((e) => { if (e.cause?.code !== 'ECONNRESET') throw e; }); // (before 1.5.1 it could go before it answered)
  // what "Quit" in the tray asks the backend
  await until(async () => !(await health()), 'ACVX dừng', 30_000);
  kid.kill();
  await until(() => !ours().length, () => `còn tiến trình: ${ours()}`, 30_000);
}

const KEY = 'test-key-not-real-000';
const LONG = 4000;
/** A long chat and a lesson, written by the installed version's own code as its turns write them. */
function seed(id) {
  const code = `
    const at = (f) => import(new URL(f, ${JSON.stringify(pathToFileURL(join(RUNTIME, 'src/')).href)}));
    const { loadConfig } = await at('config.mjs'); const chats = await at('chats.mjs');
    const { operate } = await at('learning/store.mjs'); const { learningTurn } = await at('learning/client.mjs');
    const cfg = loadConfig(); const own = { ...cfg, profiles: Object.keys(cfg.profiles) };
    operate(own, 'settings', { ...operate(own, 'status', {}).settings, profiles: own.profiles, mode: 'balanced' });
    const chat = chats.loadChat(cfg, ${JSON.stringify(id)});
    const say = 'Từ nay trả lời ngắn gọn';
    chats.appendChatTranscript(cfg, chat.id, Array.from({ length: ${LONG} - 2 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'Mục ' + i + ' · ' + 'nội dung cũ '.repeat(20), ts: '2026-01-01T00:00:00.000Z' })));
    chats.appendChatTranscript(cfg, chat.id, [{ role: 'user', text: say }, { role: 'assistant', text: 'Mục cuối' }], learningTurn(own, chat, say, own.profiles[0]));
    operate(own, 'tick', {});`;
  execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], { env, stdio: ['ignore', 'inherit', 'inherit'], timeout: 60_000 });
}
/** On a computer that has just started, Windows can need longer for its store than ACVX waits. It says so and changes nothing: press again, twice at most. */
async function storeKeys(on) {
  for (let left = 2; ; left -= 1) {
    const was = inFiles();
    const r = await api('secret-store', { on }, 'PUT').catch((e) => { if (!/ 409 /.test(e.message)) throw e; return { keyProblems: e.message }; });
    if (!r.keyProblems) return r;
    if (!left || !/quá lâu/.test(r.keyProblems)) throw new Error(`kho key: ${r.keyProblems}`);
    assert.equal(inFiles(), was, 'kho không trả lời kịp mà key đã đổi chỗ');
    console.log(`  kho key của hệ điều hành trả lời quá chậm khi ${on ? 'cất' : 'lấy'} key, ACVX giữ nguyên; bấm lại`);
  }
}
/** The key is in no file while the system's store has it, and comes back out of the store whole. */
const inFiles = (folder = env.ACM_HOME) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .some((f) => {
    if (!f.isFile()) return false;
    // SQLite takes its own side files away while the app runs; any other file must be readable
    try { return readFileSync(join(f.parentPath, f.name)).includes(KEY); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  });
async function keyThere() {
  assert.equal((await api('overview')).secretStore, true, 'mất lựa chọn kho key');
  assert.ok(!inFiles(), 'key nằm trong file dù đang dùng kho của hệ điều hành');
  const off = await storeKeys(false);
  assert.ok(!off.keyProblems && inFiles(), `không lấy lại được key từ kho: ${off.keyProblems ?? ''}`);
  await storeKeys(true); // put away by this version, for the next one to read
  assert.ok(!inFiles(), 'key còn trong file sau khi cất vào kho');
}

const results = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { const note = await fn(); results.push({ name, ok: true, note }); console.log(`  đạt        ${name} (${Math.round((Date.now() - t) / 1000)} giây)${note ? `: ${note}` : ''}`); }
  catch (e) { results.push({ name, ok: false, note: e.message }); console.log(`  KHÔNG ĐẠT  ${name}: ${e.message}`); throw e; }
};

console.log(`${OS} ${release()} · Node ${process.version}\n`);
const decoy = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); // a Node program that is not ours
let kid; let chat;
const same = async (extra) => {
  const list = await api('chats');
  assert.ok(list.some((c) => c.id === chat && c.title === 'Chat cũ · giữ nguyên'), JSON.stringify(list));
  const view = await api(`chats/${chat}`);
  assert.equal(view.chat.permission, 'edits');
  assert.equal(view.transcript.length, LONG, 'chat dài không còn đủ tin');
  assert.ok(view.transcript[0].text.startsWith('Mục 0 ·') && view.transcript.at(-1).text === 'Mục cuối', 'chat dài sai thứ tự');
  const { lessons, settings } = await api('learning/status');
  assert.deepEqual([settings.mode, lessons.length, lessons[0]?.state], ['balanced', 1, 'active'], 'mất bài học');
  await keyThere();
  const glm = (await api('overview')).profiles.find((p) => p.name === 'glm-thu');
  assert.ok(glm, 'mất tài khoản');
  if (extra) assert.ok(list.some((c) => c.title === extra), `mất chat ${extra}`);
  const o = await api('overview');
  assert.equal(o.team.mode, 'auto', 'mất cấu hình nhóm agent');
  assert.equal(o.tokenSaver.mode, 'normal', 'mất chế độ token');
  assert.equal(o.nextSuggest, false, 'mất lựa chọn gợi ý');
  assert.ok((await api('projects/folders')).folders.some((f) => f.name === 'Nhóm cũ'), 'mất nhóm dự án');
};
let code = 0;
try {
  await step('Cài sạch bản cũ, mở, tạo dữ liệu', async () => {
    install(flag('old')); kid = await open();
    // the old version can say its database is locked while it makes it (fixed in 1.5.1): a person would press the button again
    await api('profiles', { name: 'glm-thu', kind: 'glm', apiKey: KEY }).catch(async (e) => { if (!/database is locked/.test(e.message)) throw e; console.log('  bản cũ báo "database is locked" ở lần mở đầu, thử lại'); await sleep(2000);
      // it may have saved the account all the same before it said so
      await api('profiles', { name: 'glm-thu', kind: 'glm', apiKey: KEY }).catch((again) => { if (!/đã tồn tại/.test(again.message)) throw again; }); });
    chat = (await api('chats', { cwd: project })).id;
    await api(`chats/${chat}`, { title: 'Chat cũ · giữ nguyên', permission: 'edits' }, 'PATCH');
    await api('team', { mode: 'auto' }, 'PATCH');
    await api('token-saver', { mode: 'normal' }, 'PUT');
    await api('token-saver', { nextSuggest: false }, 'PUT');
    await api('projects/folders', { name: 'Nhóm cũ' });
    await storeKeys(true);
    seed(chat);
    await same();
    return installed();
  });
  await step('Cài bản mới đè lên khi bản cũ đang mở', async () => {
    if (OS !== 'win32') await quit(kid); // only the Windows installer has to stop a running app
    install(flag('new'));
    kid.kill();
    await until(async () => !(await health()), 'bản cũ dừng', 30_000);
    assert.equal(decoy.exitCode ?? decoy.signalCode, null, 'bộ cài đã tắt chương trình không phải của ACVX');
    kid = await open(); await same();
    const id = (await api('chats', { cwd: project })).id;
    await api(`chats/${id}`, { title: 'Chat tạo ở bản mới' }, 'PATCH');
    return installed();
  });
  await step('Mở lần hai chỉ đưa cửa sổ cũ lên', async () => {
    const before = (await health()).pid;
    const second = spawn(APP, [], { env, stdio: 'ignore' });
    await until(() => second.exitCode !== null || second.signalCode, 'lần mở thứ hai tự thoát', 20_000);
    assert.equal((await health()).pid, before);
    assert.equal(kid.exitCode, null);
  });
  await step('Thoát: không còn tiến trình nào của ACVX', async () => { await quit(kid); });
  await step('Quay về bản cũ: vẫn đọc được dữ liệu', async () => { install(flag('old')); kid = await open(); await same('Chat tạo ở bản mới'); await quit(kid); return installed(); });
  await step('Lên lại bản mới', async () => { install(flag('new')); kid = await open(); await same('Chat tạo ở bản mới'); return installed(); });
  await step('Phần điều khiển desktop nằm trong app và trả lời', async () => {
    // by the app's own Node.js, from the app's own files, as an agent's server starts it; looks only
    const ask = `const { createHost, desktopMissing } = await import(${JSON.stringify(pathToFileURL(join(RUNTIME, 'src', 'desktop-mcp.mjs')).href)});
      if (desktopMissing()) throw new Error(desktopMissing());
      const host = createHost(); console.log(await host.call('ping'), (await host.call('windows')).length); host.stop(); process.exit(0);`;
    const said = execFileSync(join(RUNTIME, OS === 'win32' ? 'node.exe' : 'node'), ['--input-type=module', '-e', ask], { encoding: 'utf8', timeout: 90_000 }).trim();
    assert.match(said, /^pong \d+$/, said); // no window manager under a bare Xvfb: the list may be empty
    return `${said.split(' ')[1]} cửa sổ`;
  });
  await step('Thêm tài khoản khi máy chưa có CLI: ACVX tự cài rồi lưu tài khoản', async () => {
    assert.ok(spawnSync(OS === 'win32' ? 'where' : 'which', ['codex'], { env }).status !== 0, 'máy này đã có codex');
    await Promise.race([api('profiles', { name: 'codex-moi', kind: 'codex' }), sleep(240_000).then(() => { throw new Error('treo quá 4 phút'); })]);
    assert.ok((await api('overview')).profiles.some((p) => p.name === 'codex-moi'));
  });
  if (OS === 'darwin') await step('Cửa sổ thật trên macOS: gõ bằng bàn phím và gửi, chụp màn hình', async () => {
    await quit(kid);
    const replay = spawn(process.execPath, [fileURLToPath(new URL('./ui-replay.mjs', import.meta.url)), '--port', '4317', '--chats', '10', '--home', join(root, 'replay')], { stdio: 'ignore' });
    try {
      await until(health, 'agent giả sẵn sàng');
      kid = spawn(APP, [], { env, stdio: 'ignore' });
      await sleep(6000);
      const keys = (script) => execFileSync('osascript', ['-e', `tell application "System Events"\nset frontmost of (first process whose unix id is ${kid.pid}) to true\ndelay 0.5\n${script}\nend tell`], { encoding: 'utf8', timeout: 30_000 });
      const shot = (n) => { if (flag('shots')) { mkdirSync(flag('shots'), { recursive: true }); spawnSync('screencapture', ['-x', join(flag('shots'), `${n}.png`)]); } };
      shot('mac-mo');
      keys('key code 36'); // closes what is new
      await sleep(1500);
      const click = (x, y) => execFileSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('CoreGraphics'); for (const t of [1, 2]) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, t, { x: ${x}, y: ${y} }, 0)); delay(0.1); }`], { timeout: 20_000 });
      click(520, 560); // the message box, with the mouse
      await sleep(800);
      keys('keystroke "dai thu ban phim"\ndelay 0.5\nkey code 36');
      const { id } = (await api('chats'))[0];
      await until(async () => (await api(`chats/${id}`)).transcript.some((m) => m.role === 'user' && m.text.includes('dai thu ban phim')), 'tin nhắn tới được agent', 30_000).finally(() => shot('mac-gui'));
      await sleep(6000); shot('mac-tra-loi');
      await sleep(3000); shot('mac-tra-loi-sau'); // where the chat rests once nothing moves any more
      // three permission cards at once, the first answered with the keyboard alone
      keys('keystroke "ba the"\ndelay 0.5\nkey code 36');
      await sleep(3000); shot('mac-the');
      for (const n of [1, 2, 3]) { keys('key code 0 using option down\ndelay 0.4\nkey code 48\ndelay 0.3\nkey code 36'); await sleep(700); if (n === 1) shot('mac-duyet-mot'); }
      await until(async () => (await api(`chats/${id}`)).transcript.some((m) => m.role === 'assistant' && /cho phép, cho phép, cho phép/.test(m.text)), 'ba thẻ duyệt bằng phím', 20_000).finally(() => shot('mac-duyet-xong'));
      // a box that asks: the browser's own never shows in this window
      click(241, 312); await sleep(1000); shot('mac-hop-hoi');
      keys('keystroke "nhom thu"\ndelay 0.5\nkey code 36');
      await until(async () => JSON.stringify(await api('projects/folders')).includes('nhom thu'), 'nhóm đặt tên trong hộp hỏi', 15_000).finally(() => shot('mac-nhom'));
    } finally { kid.kill(); replay.kill(); await sleep(1500); }
  }); else await quit(kid);
  const remove = async () => {
    const data = () => readdirSync(env.ACM_HOME, { recursive: true }).filter((f) => !/\.(log|tmp)$/.test(f)).sort();
    const before = data();
    assert.ok(before.some((f) => f.includes(chat)), 'không thấy chat trong thư mục dữ liệu');
    if (OS === 'win32') { spawnSync(join(process.env.LOCALAPPDATA, 'ACVX', 'uninstall.exe'), ['/S']); await until(() => !existsSync(APP), 'gỡ xong', 60_000); }
    else if (OS === 'darwin') spawnSync('rm', ['-rf', '/Applications/ACVX.app']);
    else execFileSync('sudo', ['apt-get', 'remove', '-yq', 'acvx'], { stdio: 'ignore' });
    assert.ok(!existsSync(APP));
    assert.deepEqual(data(), before, 'mất dữ liệu');
    assert.equal(decoy.exitCode ?? decoy.signalCode, null, 'chương trình khác bị tắt');
  };
  await step('Gỡ: không còn chương trình, dữ liệu của bạn còn', remove);
  await step('Cài lại sau khi gỡ: mọi thứ còn đó', async () => { install(flag('new')); kid = await open(); await same('Chat tạo ở bản mới'); await quit(kid); return installed(); });
  await step('Gỡ lần nữa', remove);
} catch (e) {
  code = 1; console.error(e.stack, e.cause ?? '');
  console.error(`cửa sổ: thoát ${kid?.exitCode} ${kid?.signalCode}; cổng 4317: ${JSON.stringify(await health())}\n${ours().join('\n')}`);
  if (OS === 'win32') console.error(spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-WinEvent -FilterHashtable @{LogName='Application';Level=2} -MaxEvents 4 -ErrorAction SilentlyContinue | ForEach-Object { $_.Message.Substring(0,[Math]::Min(500,$_.Message.Length)) }; Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.Name + ': ' + $_.MainWindowTitle }"], { encoding: 'utf8' }).stdout);
  const log = join(env.ACM_HOME, 'app.log'); if (existsSync(log)) console.error(readFileSync(log, 'utf8').slice(-2000));
  kid?.kill();
}
decoy.kill();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} bước đạt${code ? ', dừng ở bước hỏng' : ''}. Thư mục thử: ${root} (${homedir() ? 'không đụng tới ~/.acm' : ''})`);
process.exit(code);
