/* The app says how each agent is really held back, not just the name of the mode. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { PERMISSION_MODES, permissionGuarantees, permissionSettings } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { PROVIDERS } from '../src/providers.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { messages } from '../src/web/public/i18n.js';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const app = readFileSync(new URL('../src/web/public/app.js', import.meta.url), 'utf8');
const table = app.slice(app.indexOf('const guarantees = '), app.indexOf('const guaranteeOf'));

test('every agent and mode has its own guarantee, with a label in every language', () => {
  for (const id of Object.keys(PROVIDERS)) {
    for (const askApproval of [true, false]) {
      const g = permissionGuarantees(id, { askApproval });
      assert.deepEqual(Object.keys(g), Object.keys(PERMISSION_MODES));
      for (const code of Object.values(g)) assert.match(table, new RegExp(`(^|\\s)'?${code}'?: \\[`), code);
    }
  }
  for (const [, text] of table.matchAll(/tr\('([^']+)'\)/g)) assert.ok(messages.has(text), text);
});

test('only a sandbox is called a sandbox, and only an agent that can ask is said to ask', () => {
  const all = (mode) => Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, permissionGuarantees(id)[mode]]));
  for (const mode of ['ask', 'edits', 'plan']) {
    for (const [id, code] of Object.entries(all(mode))) {
      assert.equal(/sandbox/.test(code), id === 'codex', `${id} ${mode}`);
      assert.equal(/ask/.test(code), id === 'claude', `${id} ${mode}`);
    }
  }
  assert.match(permissionGuarantees('codex', { askApproval: true }).ask, /^ask/);
  assert.equal(new Set(Object.values(all('plan'))).size, 5, 'planning is held back in five different ways');
  // Gemini approves its own plan when nobody is there, from any mode
  for (const mode of ['ask', 'edits', 'plan']) assert.match(all(mode).gemini, /-open$/);
  assert.equal(permissionSettings('agy', 'ask').permissionMode, permissionSettings('agy', 'edits').permissionMode);
  assert.equal(all('ask').agy, 'as-edits');
  assert.doesNotMatch(app, /Chỉ đọc và lên kế hoạch/);
});

test('the page gets them, and they follow the Codex switch', async (t) => {
  const { server, token } = createAcmServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const set = async (askApproval) => (await (await fetch(`http://127.0.0.1:${server.address().port}/api/providers/codex`, {
    method: 'PATCH', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ askApproval }),
  })).json()).providers;
  assert.equal((await set(false)).codex.guarantees.edits, 'sandbox');
  const on = await set(true);
  assert.equal(on.codex.guarantees.edits, 'sandbox-ask');
  assert.equal(on.claude.guarantees.plan, 'rules-ask');
});
