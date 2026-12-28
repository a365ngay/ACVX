import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeSandbox } from './helpers.mjs';
import { keychainHasLogin, keychainService, useKeychain } from '../src/claude-keychain.mjs';
import { homeHasLogin } from '../src/profiles.mjs';
import { fetchQuota } from '../src/quota.mjs';

/** A keychain with these entries: service -> what is in it. */
function keychain(t, entries) {
  const asked = [];
  const status = (s) => (Object.hasOwn(entries, s) ? 0 : 44);
  useKeychain({
    lookNow: (s) => { asked.push(`now ${s}`); return status(s); },
    look: async (s) => { asked.push(`look ${s}`); return status(s); },
    read: async (s) => ({ status: status(s), stdout: status(s) ? '' : `${entries[s]}\n` }),
  });
  t.after(() => useKeychain(null));
  return asked;
}
const login = (token, more = {}) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: 'r', expiresAt: Date.now() + 3_600_000, subscriptionType: 'max', ...more } });
function accounts() {
  const { root } = makeSandbox();
  const make = (name, more) => { const home = join(root, name); mkdirSync(home); return { name, provider: 'claude', home, ...more }; };
  return { main: make('main', { base: true }), second: make('second', {}) };
}
function usage(seen) {
  return async (url, { headers }) => {
    seen.push([url, headers.Authorization]);
    return { ok: true, status: 200, headers: new Map(), text: async () => JSON.stringify({ five_hour: { utilization: 42, resets_at: '2026-12-10T10:00:00Z' } }) };
  };
}

test('the entry has the name Claude Code gives it', () => {
  const { main, second } = accounts();
  assert.equal(keychainService(main), 'Claude Code-credentials');
  assert.equal(keychainService(second), `Claude Code-credentials-${createHash('sha256').update(second.home).digest('hex').slice(0, 8)}`);
});

test('a Claude account signed in through the macOS keychain counts as signed in and has quota', async (t) => {
  const { main, second } = accounts();
  const entries = { 'Claude Code-credentials': login('from-keychain') };
  keychain(t, entries);
  assert.equal(homeHasLogin(main), true);
  assert.equal(homeHasLogin(second), false, 'the sign-in of the main account is not that of the second');
  assert.equal(homeHasLogin({ ...main, backend: 'glm' }), false, 'an API account needs its key');
  const seen = [];
  const q = await fetchQuota(main, usage(seen));
  assert.equal(q.plan, 'max');
  assert.equal(q.windows[0].usedPercent, 42);
  assert.equal(seen[0][1], 'Bearer from-keychain');
  await assert.rejects(fetchQuota(second, usage(seen)), (e) => e.kind === 'auth');

  // a file left from before: Claude Code reads the keychain first, and so does ACVX
  writeFileSync(join(main.home, '.credentials.json'), login('old-file'));
  await fetchQuota(main, usage(seen));
  assert.equal(seen.at(-1)[1], 'Bearer from-keychain');
  // and with nothing in the keychain the file still counts
  delete entries['Claude Code-credentials'];
  await fetchQuota(main, usage(seen));
  assert.equal(seen.at(-1)[1], 'Bearer old-file');
});

test('an expired sign-in in the keychain is left for Claude Code to renew', async (t) => {
  const { main } = accounts();
  keychain(t, { 'Claude Code-credentials': login('old', { expiresAt: Date.now() - 1000 }) });
  const seen = [];
  await assert.rejects(fetchQuota(main, usage(seen)), (e) => e.kind === 'expired');
  assert.deepEqual(seen, [], 'nobody was asked: a renewed token would sign Claude Code out');
  assert.equal(existsSync(join(main.home, '.credentials.json')), false);
});

test('an entry that cannot be read says so, without what is in it', async (t) => {
  const { main } = accounts();
  keychain(t, { 'Claude Code-credentials': 'secret-but-not-json' });
  await assert.rejects(fetchQuota(main, usage([])), (e) => e.kind === 'keychain' && !/secret/.test(e.message));
});

test('signing in and out shows at a later look, and an unclear answer changes nothing', async (t) => {
  const { main } = accounts();
  const entries = {};
  const asked = keychain(t, entries);
  const settle = () => new Promise((r) => setImmediate(r));
  assert.equal(keychainHasLogin(main), false);
  assert.equal(keychainHasLogin(main), false);
  assert.equal(asked.length, 1, 'not asked at every look of the page');
  entries['Claude Code-credentials'] = login('x');
  keychainHasLogin(main, Date.now() + 6000);
  await settle();
  assert.equal(keychainHasLogin(main), true);
  delete entries['Claude Code-credentials'];
  keychainHasLogin(main, Date.now() + 6000);
  await settle();
  assert.equal(keychainHasLogin(main), false);

  useKeychain({ lookNow: () => 0, look: async () => null });
  assert.equal(keychainHasLogin(main), true);
  keychainHasLogin(main, Date.now() + 6000);
  await settle();
  assert.equal(keychainHasLogin(main), true, 'no answer in time is not a sign-out');
});

test('the real keychain of a Mac: an entry like the one Claude Code makes is found and read', { skip: process.platform !== 'darwin' && 'macOS only' }, async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { second } = accounts();
  const service = keychainService(second);
  const who = process.env.USER || (await import('node:os')).userInfo().username;
  // a keychain of its own, put in front for this test alone
  const file = join(second.home, 'test.keychain-db');
  const sec = (args, input) => execFileSync('/usr/bin/security', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  const before = [...sec(['list-keychains', '-d', 'user']).matchAll(/"(.+)"/g)].map((m) => m[1]);
  sec(['create-keychain', '-p', 'test', file]);
  t.after(() => { sec(['list-keychains', '-d', 'user', '-s', ...before]); sec(['delete-keychain', file]); });
  sec(['unlock-keychain', '-p', 'test', file]);
  sec(['list-keychains', '-d', 'user', '-s', file, ...before]);
  assert.equal(homeHasLogin(second), false);
  sec(['-i'], `add-generic-password -U -a "${who}" -s "${service}" -X "${Buffer.from(login('real')).toString('hex')}" "${file}"\n`);
  useKeychain(null); // forget the look before it was there
  assert.equal(homeHasLogin(second), true);
  const seen = [];
  await fetchQuota(second, usage(seen));
  assert.equal(seen[0][1], 'Bearer real');
});
