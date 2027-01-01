/*
 * The installed app while its server has the port and answers nothing: the server is held still (SIGSTOP, on Windows
 * NtSuspendProcess), as a computer that is stuck holds it. The window must say so, take it back when the server
 * answers again, and on a press of its button end that one server and open one new one, safely.
 *   node tools/hung-check.mjs [--shots folder]
 * Windows: over WebView2's debugging port (9317, see desktop.yml). Linux: through WebKitWebDriver. macOS has neither for
 * an app's own window: there the button is pressed with the mouse, at its place in the window, and pictures are kept.
 * For a test computer only (ACVX_TEST_COMPUTER=1) with no ACVX open. Throwaway home, no account, no agent.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { webdriver } from './webdriver-page.mjs';

const OS = process.platform;
const at = process.argv.indexOf('--shots');
const SHOTS = at < 0 ? null : process.argv[at + 1];
const APP = { win32: join(process.env.LOCALAPPDATA ?? '', 'ACVX', 'acvx.exe'), darwin: '/Applications/ACVX.app/Contents/MacOS/acvx', linux: '/usr/bin/acvx' }[OS];
const URL_ = 'http://127.0.0.1:4317';
const CARD_MS = 100_000; // six looks, each 5 s apart and up to 4 s long, and some room
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const health = () => fetch(`${URL_}/healthz`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json(), () => null);
const until = async (fn, what, ms = 60_000) => { for (const end = Date.now() + ms; ; await sleep(300)) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`waited ${ms / 1000} s: ${what}`); } };
const t0 = Date.now();
const say = (...x) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s `, ...x);

if (process.env.ACVX_TEST_COMPUTER !== '1') { console.error('For a test computer only: ACVX_TEST_COMPUTER=1.'); process.exit(2); }
if (await health()) { console.error('An ACVX is open on this computer. Nothing was done.'); process.exit(2); }
assert.ok(existsSync(APP), `${APP} is not installed`);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const root = mkdtempSync(join(tmpdir(), 'acvx-hung-'));
const dir = (n) => { const p = join(root, n); mkdirSync(p); return p; };
const env = { ...process.env, ACM_HOME: dir('acm'), ACM_CLAUDE_BASE: dir('claude'), ACM_CODEX_BASE: dir('codex'), ACM_GEMINI_BASE: join(root, 'gemini'), ACM_CLAUDE_GLOBAL_JSON: join(root, 'claude.json') };
writeFileSync(env.ACM_CLAUDE_GLOBAL_JSON, '{}');

/** Held still, or let go on. */
function hold(pid, on) {
  if (OS !== 'win32') { process.kill(pid, on ? 'SIGSTOP' : 'SIGCONT'); return; }
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$n = Add-Type -PassThru -Name N -Namespace H -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'; $r = $n::${on ? 'NtSuspendProcess' : 'NtResumeProcess'}((Get-Process -Id ${pid}).Handle); if ($r -ne 0) { throw $r }`], { stdio: ['ignore', 'ignore', 'inherit'] });
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

/** What is asked of the window: run(an expression), picture(name), press(), close(). */
async function openWindow() {
  if (OS === 'linux') {
    const driver = spawn('WebKitWebDriver', ['--port=4444'], { stdio: 'inherit', env: { ...env, TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' } });
    const p = await webdriver('http://127.0.0.1:4444', { 'webkitgtk:browserOptions': { binary: APP, args: [] } });
    const run = (code) => p.run(`() => (${code})`); // sent as a script: the page's own rules allow no eval
    return {
      run,
      picture: async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await p.picture(), 'base64')); },
      press: () => run("setTimeout(() => document.querySelector('#acvx-hung button').click(), 200) && true"), // answered before the page goes
      close: async () => { await p.close().catch(() => {}); driver.kill(); },
    };
  }
  const kid = spawn(APP, [], { env, stdio: 'ignore' });
  if (OS === 'darwin') {
    const js = (code) => execFileSync('osascript', ['-l', 'JavaScript', '-e', code], { encoding: 'utf8', timeout: 30_000 }).trim();
    const front = () => execFileSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${kid.pid}) to true`], { timeout: 30_000 });
    const frame = () => JSON.parse(js(`const w = Application('System Events').processes.whose({ unixId: ${kid.pid} })[0].windows[0]; JSON.stringify([...w.position(), ...w.size()])`));
    return {
      run: null,
      picture: async (name) => { if (SHOTS) { front(); await sleep(500); spawnSync('screencapture', ['-x', join(SHOTS, `${name}.png`)]); } },
      closeNews: async () => { front(); await sleep(500); execFileSync('osascript', ['-e', 'tell application "System Events" to key code 36'], { timeout: 30_000 }); await sleep(1000); },
      async press() {
        front(); await sleep(500);
        const [x, y, w, h] = frame();
        // the card is 16 from the window's corner, its padding is 16 and 14: the button's own corner is there
        js(`ObjC.import('CoreGraphics'); for (const t of [1, 2]) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, t, { x: ${x + w - 16 - 1 - 16 - 30}, y: ${y + h - 16 - 1 - 14 - 12} }, 0)); delay(0.1); }`);
      },
      close: async () => { kid.kill(); },
    };
  }
  const target = await until(() => fetch('http://127.0.0.1:9317/json/list').then((r) => r.json(), () => []).then((l) => l.find((t) => t.type === 'page' && t.url.startsWith(URL_))), 'the window shows its page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const asked = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); asked.get(d.id)?.(d); asked.delete(d.id); };
  const cdp = (method, params) => Promise.race([new Promise((ok) => { n += 1; asked.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); }), sleep(10_000).then(() => { throw new Error(`${method}: no answer`); })]);
  const run = async (expression) => { const r = (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  return {
    run,
    picture: async (name) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64')); },
    press: () => run("setTimeout(() => document.querySelector('#acvx-hung button').click(), 200) && true"),
    close: async () => { kid.kill(); },
  };
}

let w; let first; let code = 0; let unanswered = null;
try {
  w = await openWindow();
  first = (await until(health, 'the server of the window answers')).pid;
  await sleep(4000);
  say('open, server', first);
  // on macOS only what can be seen from outside; elsewhere the page is asked. A page that is changing has no answer.
  const look = (expression) => async () => { try { unanswered = null; return await w.run(expression); } catch (e) { unanswered = e; return null; } };
  // can it be pressed where it is? An open dialog lies over everything outside it
  const pressable = "(() => { const b = document.querySelector('#acvx-hung button'); if (!b) return false; const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })()";

  if (w.run) {
    await until(look("Boolean(document.querySelector('#desktop-release[open]'))"), 'what is new is open', 20_000);
    hold(first, true);
    await until(look(pressable), 'the card, pressable over the open dialog', CARD_MS);
    say('the card is there, over an open dialog:', (await w.run("document.querySelector('#acvx-hung').innerText")).split('\n')[0]);
    await w.picture('hung-dialog');
    await w.run("(document.querySelector('#desktop-release button').click(), document.querySelector('textarea').value = 'not sent yet', true)");
    await until(look(pressable), 'the card stays when the dialog is closed', 5000);
    hold(first, false);
    await until(look("!document.querySelector('#acvx-hung')"), 'the card goes when the server answers again', 30_000);
    assert.equal(await w.run("document.querySelector('textarea').value"), 'not sent yet');
    assert.equal((await health()).pid, first, 'the same server goes on');
    say('gone when it answers; what was typed is still there');
    hold(first, true);
    await until(look(pressable), 'the card again', CARD_MS);
  } else {
    await w.closeNews();
    hold(first, true);
    await sleep(75_000);
  }
  await w.picture('hung-card');
  assert.ok(!gone(first), 'nobody but you ends it');
  await w.press();
  say('pressed');
  const next = await until(async () => { const h = await health(); return h && h.pid !== first ? h.pid : null; }, 'a new server after the press', 60_000);
  assert.ok(gone(first), 'the one that hung has ended');
  const token = /name="acm-token" content="([^"]+)"/.exec(await (await fetch(`${URL_}/`)).text())[1];
  const recovery = await (await fetch(`${URL_}/api/recovery`, { headers: { 'x-acm-token': token } })).json();
  assert.equal(recovery.safe, true, JSON.stringify(recovery));
  if (w.run) await until(look("Boolean(document.querySelector('.safe-bar'))"), 'the page says it is in safe mode', 30_000);
  await sleep(3000);
  assert.equal((await health()).pid, next, 'one new server, no second one');
  await w.picture('hung-safe');
  say('one new server, in safe mode:', next);
} catch (e) {
  code = 1; console.error(e.stack); if (unanswered) console.error('the page did not answer:', unanswered.message);
  await w?.picture('hung-failed').catch(() => {});
} finally {
  if (first && !gone(first)) { try { hold(first, false); } catch { /* it has ended */ } }
  const last = await health();
  await w?.close();
  await sleep(1500);
  for (const pid of [first, last?.pid]) if (pid && !gone(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* it has ended */ } }
}
console.log(code ? 'FAILED' : 'passed');
process.exit(code);
