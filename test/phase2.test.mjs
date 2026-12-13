import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { loadConfig, saveConfig } from '../src/config.mjs';
import { pickProfile, projectPool, recordFlow, resetSoonScore } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { listProjects, projectAccounts, setProjectAccounts } from '../src/projects.mjs';
import { matchScore, projectFiles, suggest } from '../src/web/complete.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });

const H = 3_600_000;
const quota = (used, hoursLeft, now) => ({ windows: [{ name: '5h', usedPercent: 10, resetsAt: now + H }, { name: 'week', usedPercent: used, resetsAt: now + hoursLeft * H }] });

test('reset-soon: the account whose weekly quota would be wasted first goes first', () => {
  const now = Date.now();
  assert.equal(resetSoonScore(null, now), 0);
  // 60% left, 10 h to reset (6/h) beats 90% left, 72 h to reset (1.25/h)
  assert.ok(resetSoonScore(quota(40, 10, now), now) > resetSoonScore(quota(10, 72, now), now));
  const cfg = loadConfig();
  cfg.pool.strategy = 'reset-soon';
  const state = { profiles: { 'claude-main': { quota: quota(10, 72, now) }, 'codex-main': { quota: quota(40, 10, now) } } };
  assert.equal(pickProfile(cfg, state, { current: null, cwd: null }, { now }).name, 'codex-main');
  cfg.pool.strategy = 'priority';
});

test('project accounts: preferred first, or only those; listed in projects and kept by the pool', () => {
  const cfg = loadConfig();
  const cwd = mkdtempSync(join(tmpdir(), 'acm-pa-'));
  const state = { profiles: {} };
  const firstByDefault = pickProfile(cfg, state, { current: null, cwd }).name;
  const other = Object.keys(cfg.profiles).find((n) => n !== firstByDefault);
  setProjectAccounts(cfg, cwd, { use: [other, 'no-such-account'] });
  assert.deepEqual(projectAccounts(cfg, cwd), { use: [other], only: false });
  assert.equal(pickProfile(cfg, state, { current: null, cwd }).name, other);
  assert.equal(projectPool(cfg, cwd).length, Object.keys(cfg.profiles).length);
  // "only": the other account is never used, even if the chat sat on it or it is the last one free
  setProjectAccounts(cfg, cwd, { use: [other], only: true });
  assert.equal(pickProfile(cfg, state, { current: firstByDefault, cwd }).name, other);
  assert.equal(pickProfile(cfg, state, { current: null, cwd }, { exclude: new Set([other]) }), null);
  setProjectAccounts(cfg, cwd, { use: [] });
  assert.equal(projectAccounts(cfg, cwd), null);
  assert.equal(pickProfile(cfg, state, { current: null, cwd }).name, firstByDefault);
});

test('turn flow keeps one checklist (latest state) and marks subagent steps', () => {
  const f = recordFlow();
  f.add({ type: 'todos', todos: [{ text: 'Đọc mã', status: 'in_progress' }, { text: 'Sửa', status: 'pending' }] });
  f.add({ type: 'tool', name: 'Read', detail: 'a.js', sub: true });
  f.add({ type: 'todos', todos: [{ text: 'Đọc mã', status: 'completed' }, { text: 'Sửa', status: 'weird' }] });
  const { flow } = f.entry(10);
  assert.equal(flow.filter((x) => x.k === 'todos').length, 1);
  assert.deepEqual(flow[0].todos.map((t) => t.status), ['completed', 'pending']);
  assert.deepEqual(flow[1], { k: 'tool', name: 'Read', detail: 'a.js', sub: true });
});

test('suggestions: files skip heavy and secret ones; names matched loosely, file name first', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-files-'));
  mkdirSync(join(dir, 'src', 'web'), { recursive: true });
  mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(dir, 'src', 'web', 'server.mjs'), '');
  writeFileSync(join(dir, 'src', 'observer.mjs'), '');
  writeFileSync(join(dir, 'node_modules', 'x', 'server.js'), '');
  writeFileSync(join(dir, '.env'), 'SECRET=1');
  const files = projectFiles(dir, { now: 1 });
  assert.deepEqual(files.sort(), ['src/observer.mjs', 'src/web/server.mjs']);
  // "server" starts the file name of one, is only inside the other's name ("obSERVER")
  assert.deepEqual(suggest(files, 'server'), ['src/web/server.mjs', 'src/observer.mjs']);
  assert.ok(matchScore('src/web/server.mjs', 'swsv') >= 0, 'letters in order, not adjacent');
  assert.equal(matchScore('abc', 'zzz'), -1);
});

/* ---------------- through the web server ---------------- */

const { server, token } = createAcmServer({ runTurn: async () => ({ ok: true, text: 'ok', vendorSessionId: 's' }), token: 'p2-token', spawnLogin: () => {} });
let port;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); port = server.address().port; });
after(() => server.close());
function call(method, path, body) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'x-acm-token': token, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => ok({ status: res.statusCode, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('web: project accounts, "@" file suggestions and the reset-soon strategy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-web2-'));
  writeFileSync(join(dir, 'readme.md'), '');
  const name = Object.keys(loadConfig().profiles)[1];
  const r = (await call('PATCH', '/api/projects', { cwd: dir, accounts: { use: [name], only: true } })).json();
  assert.deepEqual(r.accounts, { use: [name], only: true });
  const chat = (await call('POST', '/api/chats', { cwd: dir })).json();
  const view = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.deepEqual(view.chat.projectAccounts, { use: [name], only: true });
  assert.equal(view.chat.next.name, name);
  assert.ok(listProjects(loadConfig(), { includeTemp: true }).some((p) => p.accounts?.only));

  const files = (await call('GET', `/api/chats/${chat.id}/complete?kind=file&q=read`)).json();
  assert.deepEqual(files.items, [{ path: 'readme.md' }]);
  const skills = await call('GET', `/api/chats/${chat.id}/complete?kind=skill&q=`);
  assert.equal(skills.status, 200);

  await call('PATCH', '/api/pool', { strategy: 'reset-soon' });
  assert.equal(loadConfig().pool.strategy, 'reset-soon');
  const cfg = loadConfig();
  cfg.pool.strategy = 'priority';
  saveConfig(cfg);
});
