/*
 * Data written by an older ACVX, opened by this one, then by the older one again (the way back).
 * Everything is in a throwaway home: no real account, chat or CLI is used.
 *   node tools/upgrade-check.mjs v1.4.29 v1.4.30          tags or commits, three at a time
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));

if (process.argv[2] === '--stage') {
  const [, , , stage, src, cwd] = process.argv;
  const at = (f) => import(pathToFileURL(join(src, 'src', f)).href);
  const { initAcm, addProfile } = await at('profiles.mjs');
  const { createAcmServer, recoverInterrupted } = await at('web/server.mjs');
  const { loadConfig } = await at('config.mjs');
  const chats = await at('chats.mjs');
  const cfg = initAcm({ log() {} });
  const reply = { n: 0 };
  const runTurn = async ({ cwd: dir, onEvent, prompt }) => {
    reply.n += 1;
    onEvent({ type: 'tool', id: `x${reply.n}`, name: 'Edit', detail: 'a.txt' });
    writeFileSync(join(dir, 'a.txt'), `${stage} ${reply.n}\n`);
    onEvent({ type: 'tool-end', id: `x${reply.n}`, status: 'ok' });
    onEvent({ type: 'text', text: `xong ${stage}` });
    return { ok: true, text: `xong ${stage}`, vendorSessionId: 's1', cost: 0, sawPrompt: prompt.length };
  };
  if (stage === 'write') addProfile(cfg, { name: 'key-acc', kind: 'glm', apiKey: 'test-key-not-real-000' }, { log() {} });
  const { server, token } = createAcmServer({ runTurn, token: 't', spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const call = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    assert.equal(r.status, 200, `${stage} ${path}: ${r.status} ${text.slice(0, 200)}`);
    try { return JSON.parse(text); } catch { return text; }
  };
  try {
    if (stage === 'write') {
      writeFileSync(join(cwd, 'a.txt'), 'gốc\n');
      const chat = await call('chats', { cwd });
      await call(`chats/${chat.id}/send`, { text: 'Không được đổi cổng. Sửa a.txt' });
      await call(`chats/${chat.id}`, { title: 'Chat cũ', saver: 'balanced', permission: 'edits' }, 'PATCH');
      await call(`chats/${chat.id}/schedules`, { prompt: 'nhắc việc', kind: 'daily', at: '08:30', enabled: false });
      const cut = await call('chats', { cwd });
      const c = loadConfig();
      chats.writeQueue(c, cut.id, [{ id: 'q1', text: 'tin chờ cũ', at: new Date().toISOString() }]);
      chats.saveChat(c, { ...chats.loadChat(c, cut.id), title: 'Bị cắt', turnAt: Date.now(), pendingTurn: { text: 'việc dở', at: Date.now(), auto: 0 } });
      console.log(JSON.stringify({ chat: chat.id, cut: cut.id }));
    } else {
      const ids = JSON.parse(process.env.UPGRADE_IDS);
      const c = loadConfig();
      const view = await call(`chats/${ids.chat}`);
      const told = view.transcript.map((e) => e.text);
      assert.ok(told.includes('Không được đổi cổng. Sửa a.txt') && told.includes('xong write'), 'the history');
      assert.equal(view.chat.title, 'Chat cũ');
      assert.equal(view.chat.schedules[0].prompt, 'nhắc việc');
      assert.equal(view.chat.permission, 'edits');
      assert.equal(view.chat.overrides.saver, 'balanced');
      const accounts = (await call('overview')).profiles.map((p) => p.name);
      assert.ok(accounts.includes('key-acc') && accounts.includes('claude-main'), accounts.join());
      if (stage === 'upgrade') {
        // from 1.6.4 a turn says what it is doing; one without that is not run again by itself
        assert.deepEqual(await recoverInterrupted(c), [], 'a turn cut off under the old one waits for you');
        const cut = chats.loadChat(c, ids.cut).interrupted;
        assert.equal(cut.text, 'việc dở');
        assert.equal(cut.ask, 'unknown');
        assert.equal(chats.readQueue(c, ids.cut)[0].text, 'tin chờ cũ');
        const cp = view.chat.checkpoints.at(-1);
        await call(`chats/${ids.chat}/checkpoints/${cp.id}/undo`, {});
        const { readFileSync } = await import('node:fs');
        assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8'), 'gốc\n', 'undo of an old turn');
        await call(`chats/${ids.chat}`, { keep: 'Không được đổi cổng' }, 'PATCH');
      } else assert.ok(told.includes('xong upgrade'), 'the way back shows what was added meanwhile');
      await call(`chats/${ids.chat}/send`, { text: `tiếp ${stage}` });
      assert.equal((await call(`chats/${ids.chat}`)).transcript.at(-1).text, `xong ${stage}`);
      console.log('ok');
    }
  } finally { server.closeAllConnections(); server.close(); }
  process.exit(0);
}

const { makeSandbox } = await import('../test/helpers.mjs');
let failed = 0;
const stage = (args, env) => new Promise((done) => {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--stage', ...args], { env, timeout: 60_000 });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  p.on('close', (status) => done({ status, out, err }));
});
async function check(tag) {
  const { root, env } = makeSandbox();
  const old = join(root, 'old'); const cwd = join(root, 'repo');
  mkdirSync(old); mkdirSync(cwd);
  execFileSync('tar', ['-xf', '-', '-C', '.'], { cwd: old, input: execFileSync('git', ['archive', tag], { cwd: here, maxBuffer: 1e9 }) });
  let ids = '';
  for (const [name, src] of [['write', old], ['upgrade', here], ['back', old]]) {
    const r = await stage([name, src, cwd], { ...env, UPGRADE_IDS: ids });
    console.log(`${tag} ${name}: ${r.status === 0 ? 'ok' : 'FAILED'}${r.err.trim() ? `\n${r.err.trim().split('\n').slice(0, 12).join('\n')}` : ''}`);
    if (r.status !== 0) { failed += 1; break; }
    if (name === 'write') ids = r.out.trim().split('\n').at(-1);
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
const tags = process.argv.slice(2);
await Promise.all([0, 1, 2].map(async () => { while (tags.length) await check(tags.shift()); }));
process.exitCode = failed ? 1 : 0;
