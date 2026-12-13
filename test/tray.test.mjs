import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { TRAY_SCRIPT, startTray, trayLine, trayState } from '../src/tray.mjs';

import { makeSandbox } from './helpers.mjs';

makeSandbox();

/** A stand-in for the PowerShell tray process: records what acm writes, lets the test "click". */
function fakeSpawn() {
  const calls = [];
  const fn = (cmd, args) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.exitCode = null;
    child.written = '';
    child.stdin.on('data', (d) => { child.written += d; });
    calls.push({ cmd, args, child });
    return child;
  };
  return { fn, calls };
}

test('tray: one protocol line per message, never split by line breaks', () => {
  assert.equal(trayLine('tip', 'a\r\nb\nc '), 'tip|a b c\n');
  assert.equal(trayLine('exit'), 'exit|\n');
});

test('tray: tooltip and quit warning follow what runs', () => {
  assert.deepEqual(trayState({}, 'http://127.0.0.1:4317/'), { tip: 'ACVX · 127.0.0.1:4317', busy: '' });
  const two = trayState({ turns: 2, logins: 1 });
  assert.equal(two.tip, 'ACVX · đang chạy 2 lượt chat, 1 đăng nhập');
  assert.match(two.busy, /Tắt ACVX sẽ dừng chúng/);
  assert.match(trayState({ turns: 1 }).busy, /dừng nó/);
});

test('tray: starts hidden PowerShell, sends state only when it changes, reacts to clicks', async () => {
  const { fn, calls } = fakeSpawn();
  const seen = [];
  const t = startTray({ ico: 'C:\\x\\acm.ico', url: 'http://127.0.0.1:4317/', env: { ...process.env, ACM_TRAY_FORCE: '1' }, spawnFn: fn, onOpen: () => seen.push('open'), onQuit: () => seen.push('quit') });
  assert.ok(t);
  const { cmd, args, child } = calls[0];
  assert.equal(cmd, 'powershell.exe');
  assert.ok(args.includes('-WindowStyle') && args.includes('Hidden') && args.includes('-Sta'));
  const script = args[args.indexOf('-File') + 1];
  assert.ok(existsSync(script));
  assert.equal(readFileSync(script, 'utf8').charCodeAt(0), 0xfeff, 'BOM, so PowerShell 5.1 reads the Vietnamese menu right');
  assert.equal(args[args.indexOf('-Ico') + 1], 'C:\\x\\acm.ico');

  await new Promise((r) => setImmediate(r));
  assert.match(child.written, /^tip\|ACVX · 127\.0\.0\.1:4317\nbusy\|\nnote\|ACVX đang chạy ngầm\. Icon nằm trong nhóm icon ẩn/, 'first time: says where the icon is');
  child.written = '';
  t.update({});
  await new Promise((r) => setImmediate(r));
  assert.equal(child.written, '', 'same state: nothing sent again');
  t.update({ turns: 1 });
  await new Promise((r) => setImmediate(r));
  assert.match(child.written, /tip\|ACVX · đang chạy 1 lượt chat\nbusy\|Đang chạy 1 lượt chat/);

  child.stdout.write('open\r\nqu');
  child.stdout.write('it\n');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(seen, ['open', 'quit']);

  t.close();
  await new Promise((r) => setImmediate(r));
  assert.match(child.written, /exit\|\n$/);
  assert.equal(child.stdin.writableEnded, true, 'stdin closed: the tray process ends and the icon goes');
});

test('tray: the where-is-it note shows only the first time', () => {
  const { fn, calls } = fakeSpawn();
  const t = startTray({ ico: 'x', env: { ...process.env, ACM_TRAY_FORCE: '1' }, spawnFn: fn });
  t.close();
  return new Promise((r) => setImmediate(r)).then(() => assert.doesNotMatch(calls[0].child.written, /note\|/));
});

test('tray: nothing outside Windows', () => {
  if (process.platform === 'win32') return;
  assert.equal(startTray({ ico: 'x', env: {} }), null);
});

test('tray script: no JS template breakage, ends when acm goes', () => {
  assert.ok(!TRAY_SCRIPT.includes('${'), 'plain PowerShell, nothing interpolated by JS');
  assert.match(TRAY_SCRIPT, /if \(\$null -eq \$line\) \{ Close-Tray; return \}/);
  assert.match(TRAY_SCRIPT, /MessageBox\]::Show/);
  // [Console]::In.ReadLineAsync blocks the UI thread: the icon then ignores every click
  assert.doesNotMatch(TRAY_SCRIPT, /\[Console\]::In(?![A-Za-z])/, 'stdin read through a real async StreamReader');
});
