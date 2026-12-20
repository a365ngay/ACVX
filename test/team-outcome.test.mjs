// A team run through the real HTTP server (agents are scripted): page, checkpoint, history and
// reports say the same about how it ended, and what it changed can be undone either way.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { initAcm } from '../src/profiles.mjs';
import { followTurn } from '../src/web/public/stream-read.js';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-'));
initAcm({ log: silent });
const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
let review;
let worked = 0;
const runTurn = async ({ prompt, cwd: dir }) => {
  const done = (text) => ({ ok: true, text, vendorSessionId: 's', cost: 0 });
  if (prompt.includes('agent LẬP KẾ HOẠCH')) return done(json({ summary: 'x', tasks: [{ id: 't1', title: 'Sửa', role: 'coder', detail: 'sửa a.txt' }] }));
  if (prompt.includes('agent REVIEW (') || prompt.includes('chưa có kết luận đọc được')) return done(review);
  worked += 1;
  writeFileSync(join(dir, 'a.txt'), `sau ${worked}\n`);
  return done('xong');
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
let base;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.closeAllConnections(); server.close(); });
const call = (path, body) => fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

for (const [outcome, text] of [['unverified', 'Trông ổn.'], ['failed', json({ ok: false, summary: 'Thiếu', fixes: [] })], ['passed', json({ ok: true, summary: 'Ổn' })]]) {
  test(`${outcome}: the same everywhere, the diff stays and can be undone`, async () => {
    review = text;
    worked = 0;
    writeFileSync(join(cwd, 'a.txt'), 'trước\n');
    const chat = await (await call('/api/chats', { cwd })).json();
    const events = [];
    await followTurn({ first: await call(`/api/chats/${chat.id}/send`, { text: '/team sửa đi' }), reopen: () => assert.fail('dropped'), handle: (e) => events.push(e) });
    const { result } = events.findLast((e) => e.type === 'done');
    assert.equal(result.outcome, outcome, result.error?.message);
    assert.equal(result.ok, outcome === 'passed');
    const cp = events.find((e) => e.type === 'checkpoint').checkpoint;
    assert.equal(cp.outcome, outcome);
    assert.equal(cp.ok, outcome === 'passed');
    const saved = await (await call(`/api/chats/${chat.id}`)).json();
    assert.equal(saved.transcript.at(-1).team.outcome, outcome, 'history');
    const runs = worked;
    const undone = await call(`/api/chats/${chat.id}/checkpoints/${cp.id}/undo`, {});
    assert.equal(undone.status, 200);
    assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8'), 'trước\n');
    assert.equal(worked, runs, 'nothing is sent again by itself');
  });
}
