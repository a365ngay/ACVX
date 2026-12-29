/*
 * The Telegram bot with this computer's own secret store, not a stand-in for it: from the token to an order, over a start
 * of ACVX, to taking the bot out. On a Mac or on Linux the store is only used on a CI computer (as secret-store.test.mjs).
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { channelsFile, openChannels } from '../src/channels/store.mjs';
import { createChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { forgetOpened, forgetSecret, openSecret, sealSecret } from '../src/secret-store.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
let has = process.platform === 'win32';
if (!has && process.env.CI) has = await sealSecret('probe-value').then((s) => forgetSecret(s).then(() => true), () => false);
// a Mac of CI has a keychain and the keyring job a keyring: skipped there, nobody would know
if (process.env.ACVX_NEED_STORE || (process.env.CI && process.platform === 'darwin')) test('this computer has a store, so the bot below is tried', () => assert.ok(has));

const until = async (what, ms = 60_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => setTimeout(r, 20)); } };

test('the whole way with the real store: token, pairing, an order, /stop, a start of ACVX, an order again, taken out', { skip: !has && 'no secret store to try here', timeout: 240_000 }, async (t) => {
  const tg = await fakeTelegram(t);
  let working = false;
  const runTurn = ({ prompt, signal }) => new Promise((ok) => {
    const order = prompt.match(/lần một|lần hai|việc dài/g)?.at(-1); // the last: a prompt can hold what was said before
    if (order !== 'việc dài') return ok({ ok: true, text: `Xong: ${order}` });
    working = true;
    signal.addEventListener('abort', () => ok({ ok: false, text: '', error: { kind: 'aborted', message: 'Đã dừng' } }), { once: true });
  });
  const start = async () => {
    const app = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn, fetchImpl: tg.fetchImpl });
    await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok));
    const call = async (path, body) => {
      const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) });
      const j = await r.json(); assert.ok(r.ok, `${path}: ${j.error}`); return j;
    };
    return { app, call, end: async () => { await app.stopAll(200); app.server.closeAllConnections(); await new Promise((ok) => app.server.close(ok)); } };
  };
  const said = (re, from = 0) => until(() => tg.sent.slice(from).find((m) => re.test(m.text)));
  let on = await start();
  t.after(() => on?.end());

  await on.call('telegram/token', { token: TOKEN });
  const { pairing } = await on.call('telegram/pair', {});
  tg.write(pairing.code);
  await until(async () => (await on.call('telegram')).pairing?.candidate);
  await on.call('telegram/confirm', { user: '42' });
  await on.call('telegram/settings', { quiet: null, control: true, words: true });
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-kho-')), title: 'Kho thật' });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Kho thật/);
  tg.write('lần một'); await said(/Xong: lần một/);
  tg.write('việc dài'); await until(() => working);
  const before = tg.sent.length;
  tg.write('/stop'); await said(/[Dd]ừng/, before);
  await until(() => readChatTranscript(cfg, id).some((e) => e.cut === 'stopped'));

  // ends and starts: the token now comes out of the store
  await on.end(); on = null;
  forgetOpened();
  const files = readdirSync(cfg.hub, { recursive: true }).map((x) => join(cfg.hub, x)).filter((x) => statSync(x).isFile());
  for (const f of files) assert.equal(readFileSync(f).includes('AAcanary'), false, f);
  on = await start();
  on.app.tickTelegram();
  const n = tg.sent.length;
  tg.write('lần hai'); await said(/Xong: lần hai/, n);
  assert.equal((await on.call('telegram')).trouble, null);

  await on.call('telegram/token', { token: TOKEN }); // the same again: the one before goes out of the store
  const at = () => { const s = openChannels({ file: channelsFile(cfg.hub) }); const b = s.get('bot'); s.close(); return b; };
  await on.end(); on = null;
  const { sealed } = at();
  forgetOpened();
  assert.equal(openSecret(sealed), TOKEN);
  on = await start();
  await on.call('telegram/revoke', {});
  assert.equal((await on.call('telegram')).bot, null);
  forgetOpened();
  if (process.platform !== 'win32') assert.throws(() => openSecret(sealed), 'gone from the store');
  assert.ok(existsSync(channelsFile(cfg.hub)));
});

test('Linux without the program or without a keyring: it says what to install, and there is no bot', { skip: process.platform !== 'linux' }, async (t) => {
  const { PATH } = process.env;
  t.after(() => { process.env.PATH = PATH; });
  process.env.PATH = mkdtempSync(join(tmpdir(), 'acm-tg-none-'));
  await assert.rejects(sealSecret('x'), /libsecret-tools/);
});
