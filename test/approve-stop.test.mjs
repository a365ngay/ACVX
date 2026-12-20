/* Claude asks over HTTP and takes up to 2 s to end after Stop: nothing can be allowed in between. */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { loadChat, saveChat } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-'));
const cfg = initAcm({ log: silent });
const ask = async (approval, command) => (await fetch(approval.url, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-approve-token': approval.token },
  body: JSON.stringify({ tool_name: 'Bash', input: { command } }),
})).json();

let end; const got = {};
const runTurn = async ({ approval, signal }) => {
  const first = ask(approval, 'git push').then((d) => { got.waiting = d; });
  await new Promise((ok) => signal.addEventListener('abort', ok, { once: true }));
  got.late = ask(approval, 'git tag x'); // asked after Stop, by a CLI that has not ended yet
  got.ruled = ask(approval, 'npm test'); // "always allow" was chosen for it
  await new Promise((ok) => { end = ok; });
  await first;
  return { ok: false, text: '', vendorSessionId: 's1', aborted: true, error: { kind: 'aborted', message: 'x' } };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
let base;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}/api/chats`; });
after(() => { end?.(); server.closeAllConnections(); server.close(); });
const call = (path, body) => fetch(base + path, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });

test('Stop closes the waiting card at once, and refuses what the ending CLI still asks', { timeout: 20_000 }, async () => {
  const { id } = await (await call('', { cwd })).json();
  const chat = loadChat(cfg, id); chat.allowRules = ['Bash:npm']; saveChat(cfg, chat);
  const events = [];
  const followed = (async () => {
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of (await call(`/${id}/send`, { text: 'làm' })).body) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      events.push(...lines.filter(Boolean).map((l) => JSON.parse(l)));
    }
  })();
  const until = async (f) => { for (let i = 0; i < 500 && !f(); i += 1) await new Promise((ok) => setTimeout(ok, 10)); assert.ok(f(), String(f)); };
  await until(() => events.some((e) => e.type === 'approval'));
  const card = events.find((e) => e.type === 'approval').id;
  await call(`/${id}/abort`);
  assert.equal((await call(`/${id}/approval`, { id: card, allow: true })).status, 404, 'Allow after Stop does nothing');
  await until(() => end && got.waiting);
  assert.equal(got.waiting.allow, false);
  assert.ok(events.some((e) => e.type === 'approval-done' && e.id === card && !e.allow), 'the page takes the card away');
  const soon = (p) => Promise.race([p, new Promise((ok) => setTimeout(ok, 2000, { allow: 'still waiting' }))]);
  assert.equal((await soon(got.late)).allow, false, 'no new card');
  assert.equal((await soon(got.ruled)).allow, false, 'not even by a rule');
  end(); await followed;
});

test('the card shows the change an edit would make, and a refused step is known by its id', { timeout: 20_000 }, async () => {
  writeFileSync(join(cwd, 'a.js'), 'một\nhai\n');
  let approval;
  const own = createAcmServer({ token: 't2', spawnLogin: () => {}, ensure: async (_, b) => b, runTurn: async (o) => {
    approval = o.approval;
    const d = await (await fetch(approval.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-approve-token': approval.token }, body: JSON.stringify({ tool_name: 'Edit', tool_use_id: 'toolu_1', input: { file_path: join(cwd, 'a.js'), old_string: 'hai', new_string: 'b\u202ea' } }) })).json();
    return { ok: true, text: String(d.allow), vendorSessionId: 's2' };
  } });
  await new Promise((ok) => own.server.listen(0, '127.0.0.1', ok));
  const at = `http://127.0.0.1:${own.server.address().port}/api/chats`;
  const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-acm-token': 't2', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const { id } = await (await post('', { cwd })).json();
    const res = await post(`/${id}/send`, { text: 'sửa' });
    let buf = ''; let card;
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      buf += chunk;
      card ??= buf.split('\n').slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === 'approval');
      if (card && !card.sent) {
        card.sent = true;
        // WebKit (the window on macOS and Linux) shows nothing of an answer this short otherwise
        assert.ok(buf.length > 1024 && res.headers.get('x-content-type-options') === 'nosniff');
        await post(`/${id}/approval`, { id: card.id, allow: false });
      }
    }
    assert.equal(card.files[0].diff, '@@ -1,2 +1,2 @@\n một\n-hai\n+b\\u202ea', 'with what hides or reorders text written out');
    assert.deepEqual([...approval.denied], ['toolu_1']);
  } finally { own.server.closeAllConnections(); own.server.close(); }
});
