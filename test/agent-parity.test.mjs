import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepWriting, makeSandbox, silent } from './helpers.mjs';
import { initAcm, addProfile, readApiKey } from '../src/profiles.mjs';
import { getProfile, saveConfig } from '../src/config.mjs';
import { runTurn } from '../src/runners.mjs';
import { importSession, openHubIndex, locateTranscript } from '../src/sessions.mjs';
import { indexAll, searchMessages } from '../src/history/indexer.mjs';
import { readTranscript } from '../src/history/parse.mjs';
import { syncChatFromNative } from '../src/native-sync.mjs';
import { readChatTranscript } from '../src/chats.mjs';
import { watchTranscripts } from '../src/history/watch.mjs';

import { createAcmServer } from '../src/web/server.mjs';
import { prepareProfile } from '../src/mcp.mjs';
import { scanSkills } from '../src/library.mjs';
import { exportPack, importPack } from '../src/transfer.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const gemini = addProfile(cfg, { name: 'gemini-test', kind: 'gemini', apiKey: 'demo-key' }, { log: silent });

test('Gemini history: legacy JSON, streaming edits, search, import and live sync', { timeout: 10000 }, async t => {
  const project = join(cfg.hub, 'gemini', 'tmp', 'example');
  const dir = join(project, 'chats');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(project, '.project_root'), root);
  const file = join(realpathSync(dir), 'session-2026-abcd1234.json'); // the temp folder is a link on macOS
  const sessionId = 'abcd1234-1000-4000-8000-123456789012';
  const user = { id: 'u', type: 'user', content: [{ text: 'payment history' }] };
  const assistant = { id: 'a', type: 'gemini', content: 'draft', thoughts: ['private'] };
  writeFileSync(file, JSON.stringify({ sessionId, messages: [user, assistant] }, null, 2));
  assert.equal((await readTranscript('gemini', file)).messages.length, 2);
  assert.equal(locateTranscript(cfg, sessionId).file, file);
  const legacy = openHubIndex(cfg);
  try { await indexAll(legacy, cfg.hub, { provider: 'gemini' }); } finally { legacy.close(); }
  const lines = [{ sessionId, projectHash: 'demo' }, { id: 'sys', type: 'user', content: '<session_context>system</session_context>' }, user, assistant, { $patch: { id: 'a', content: [{ text: 'answer' }] } },
    { id: 'old', type: 'user', content: 'deleted' }, { $rewindTo: 'old' }];
  writeFileSync(file + 'l', lines.map(r => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(locateTranscript(cfg, sessionId).file, file + 'l');
  const db = openHubIndex(cfg);
  try {
    assert.equal((await indexAll(db, cfg.hub, { provider: 'gemini' })).indexed, 1);
    assert.equal(searchMessages(db, 'payment', { provider: 'gemini' })[0].id, sessionId);
    assert.equal(searchMessages(db, 'deleted').length, 0);
    assert.equal(searchMessages(db, 'draft').length, 0);
    assert.equal(searchMessages(db, 'payment').length, 1);
  } finally { db.close(); }
  const { chat } = await importSession(cfg, sessionId);
  assert.equal(chat.cwd, root);
  assert.equal(chat.vendors.gemini.id, sessionId);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map(m => m.text), ['payment history', 'answer']);
  const changed = Promise.withResolvers();
  const watcher = watchTranscripts(cfg.hub, changed.resolve, { debounceMs: 20 });
  t.after(() => watcher.close());
  const stop = keepWriting(() => appendFileSync(file + 'l', JSON.stringify({ id: 'next', type: 'user', content: 'follow up' }) + '\n'));
  t.after(stop);
  assert.equal((await changed.promise)[0].provider, 'gemini');
  stop();
  assert.equal(await syncChatFromNative(cfg, chat), 1);
  assert.equal(await syncChatFromNative(cfg, chat, { force: true }), 0);
  assert.equal(readChatTranscript(cfg, chat.id).at(-1).text, 'follow up');
});

for (const provider of ['codex', 'gemini']) {
  test(provider + ' interrupts a busy CLI and resumes once with both messages', { timeout: 10000 }, async () => {
    const bin = installFakeCli(provider);
    cfg.providers[provider].bin = bin;
    const profile = provider === 'gemini' ? gemini : getProfile(cfg, 'codex-main');
    const inject = {};
    const events = [];
    const result = await runTurn({ cfg, profile, settings: { extraArgs: [] }, prompt: 'start', cwd: root, inject,
      onPreview: text => events.push({ type: 'preview', text }),
      browser: provider === 'gemini' ? { mcpName: 'acm_browser', mcp: { command: 'demo-browser' } } : null,
      onEvent(e) {
        events.push(e);
        if (e.type === 'tool') {
          assert.ok(inject.fn('alpha', '1'));
          assert.ok(inject.fn('beta', '2'));
        }
      } });
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.vendorSessionId, events.find(e => e.type === 'session').id);
    assert.deepEqual(events.filter(e => e.type === 'inject').map(e => e.id), ['1', '2']);
    assert.equal(result.text, 'alpha\n\nbeta');
    assert.equal(events.filter(e => e.type === 'preview').map(e => e.text).join(''), result.text);
    assert.equal(events.filter(e => e.type === 'text').length, 1);
    assert.equal(inject.fn, null);
  });
}

for (const provider of ['codex', 'gemini']) {
  test(provider + ' web queue interrupts the runner and persists the follow-up once', { timeout: 60000 }, async t => {
    cfg.providers[provider].bin = installFakeCli(provider);
    saveConfig(cfg);
    const { server, token } = createAcmServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const call = (path, body, method = 'POST') => fetch('http://127.0.0.1:' + server.address().port + '/api/chats' + path, {
      method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const { id } = await (await call('', { cwd: root })).json();
    const path = '/' + id;
    const profile = provider === 'gemini' ? gemini.name : 'codex-main';
    assert.ok((await call(path, { profile }, 'PATCH')).ok);
    const response = await call(path + '/send', { text: 'start-web' });
    let events = '';
    let queued;
    for await (const chunk of response.body) {
      events += Buffer.from(chunk).toString();
      if (!queued && events.includes('"type":"tool"')) {
        queued = await (await call(path + '/queue', { text: 'new direction' })).json();
      }
    }
    assert.equal(queued?.item?.inject, true, events.slice(-350));
    const detail = await (await call(path, undefined, 'GET')).json();
    assert.deepEqual(detail.chat.queued, []);
    assert.deepEqual(detail.transcript.filter(m => m.role === 'user').map(m => m.text), ['start-web', 'new direction']);
    assert.equal(detail.transcript.at(-1).text, 'new direction');
  });
}

test('Gemini skills and managed MCP preserve personal settings', () => {
  const file = join(gemini.home, 'settings.json');
  const original = { security: { auth: { selectedType: 'gemini-api-key' } }, mcpServers: { own: { command: 'personal' } } };
  writeFileSync(file, JSON.stringify(original));
  const servers = cfg.mcp.servers;
  servers.own = { command: 'other', targets: ['gemini'] };
  servers.demo = { url: 'https://example.org/mcp', targets: ['gemini'] };
  assert.deepEqual(prepareProfile(cfg, gemini).skipped, ['own']);
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(read().mcpServers.demo.httpUrl, servers.demo.url);
  delete servers.demo;
  delete servers.own;
  prepareProfile(cfg, gemini);
  assert.deepEqual(read(), original);
  const skill = join(gemini.home, 'skills', 'sample');
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '# sample');
  assert.ok(scanSkills(cfg).items.find(i => i.name === 'sample').platforms.gemini);
});

test('native transfer moves Gemini history and remaps the project without credentials', async () => {
  const dir = join(cfg.hub, 'gemini', 'tmp', 'transfer');
  mkdirSync(join(dir, 'chats'), { recursive: true });
  writeFileSync(join(dir, '.project_root'), root);
  const file = 'session-transfer.json';
  writeFileSync(join(dir, 'chats', file), JSON.stringify({ sessionId: 'transfer-test', messages: [{ id: 'm', type: 'user', content: 'hello' }] }));
  const pack = await exportPack(cfg, join(root, 'transfer.acm.tar.gz'), { native: true });
  assert.ok(pack.manifest.counts.gemini > 0);
  const dest = makeSandbox();
  const other = initAcm({ log: silent });
  await importPack(other, pack.file, { map: [{ from: root, to: dest.root }], env: dest.env });
  const moved = await readTranscript('gemini', join(other.hub, 'gemini', 'tmp', 'transfer', 'chats', file));
  assert.equal(moved.cwd, dest.root);
  assert.equal(moved.messages[0].text, 'hello');
  assert.equal(readApiKey(getProfile(other, gemini.name)), null);
});

function installFakeCli(provider) {
  const script = join(root, provider + '.mjs');
  writeFileSync(script, `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const prompt = readFileSync(0, 'utf8').trim();
const emit = obj => console.log(JSON.stringify(obj));
const args = process.argv;
const gem = args.includes('--output-format');
const id = gem ? args.at(-1) : 'codex-thread';
if (gem && prompt === 'start') {
  const defaults = JSON.parse(readFileSync(process.env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH, 'utf8'));
  if (defaults.mcpServers.acm_browser.command !== 'demo-browser') process.exit(4);
}
emit(gem ? {type:'init',session_id:id} : {type:'thread.started',thread_id:id});
if (prompt.startsWith('start')) {
  emit(gem ? {type:'tool_use',tool_name:'read_file'} : {type:'item.started',item:{type:'command_execution',command:'demo'}});
  setTimeout(() => process.exit(3), 15000);
} else {
  if (!args.includes(gem ? '--resume' : 'resume') || !args.includes(id)) process.exit(2);
  emit(gem ? {type:'message',role:'assistant',content:prompt.slice(0,2)} : {type:'item.started',item:{type:'agent_message',text:prompt.slice(0,2)}});
  emit(gem ? {type:'message',role:'assistant',content:prompt.slice(2)} : {type:'item.updated',item:{type:'agent_message',text:prompt}});
  if (!gem) emit({type:'item.completed',item:{type:'agent_message',text:prompt}});
  emit(gem ? {type:'result',status:'success'} : {type:'turn.completed'});
}
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, provider + '.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\' + provider + '.mjs" %*\r\n');
  return bin;
}
