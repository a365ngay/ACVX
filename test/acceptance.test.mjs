/* The list of what work has to do: only what ran, or you, sets a line's state, and only for the files as they were. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAcceptance, mergeItems, overall, stateOf, suggestItems } from '../src/acceptance.mjs';
import { createChat, loadChat, saveChat } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const OK = "node -e \"console.log('# tests 1\\n# pass 1\\n# fail 0')\"";
function setup(items, more = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'accept-'));
  writeFileSync(join(dir, 'a.txt'), 'x');
  writeFileSync(join(dir, 'pass.mjs'), "console.log('# tests 1\\n# pass 1\\n# fail 0\\n# skipped 0')");
  writeFileSync(join(dir, 'fail.mjs'), "console.log('# tests 1\\n# pass 0\\n# fail 1\\n# skipped 0');process.exit(1)");
  const chat = createChat(cfg, { cwd: dir });
  const a = createAcceptance({ cfg: () => cfg, ...more });
  if (items) a.save(chat.id, items);
  const states = async () => (await a.view(chat.id)).items.map((i) => i.state);
  return { dir, chat, a, states };
}

test('what you asked becomes a list to begin with; a pasted log does not', () => {
  const ask = (text) => suggestItems([{ role: 'user', text }]);
  assert.deepEqual(ask('Làm trang đăng nhập:\n- Có ô mật khẩu\n- Báo lỗi khi sai\n'), ['Có ô mật khẩu', 'Báo lỗi khi sai']);
  assert.deepEqual(ask('Nút lưu phải màu xanh. Bấm xong thì đóng cửa sổ.'), ['Nút lưu phải màu xanh.', 'Bấm xong thì đóng cửa sổ.']);
  assert.ok(!ask('Sửa lỗi này giúp tôi nhé\n```\n- line in a log\n- another one\n```').some((x) => x.includes('log')));
  assert.deepEqual(suggestItems([{ role: 'assistant', text: '- agent nói\n- rất nhiều' }]), []);
});

test('a line with other words, or another command, has nothing to show any more; a bad command is refused', () => {
  const old = mergeItems([{ text: 'A', how: 'command', command: OK }, { text: 'B', how: 'you' }]).map((i) => ({ ...i, proof: { you: true, ok: true } }));
  const now = mergeItems([{ ...old[0] }, { ...old[1], text: 'B2' }], old);
  assert.ok(now[0].proof); assert.equal(now[1].proof, undefined);
  assert.equal(mergeItems([{ ...old[0], command: 'npm test' }], old)[0].proof, undefined);
  assert.equal(mergeItems([{ id: 'x', text: 'A', how: 'you', proof: { you: true, ok: true }, state: 'passed' }])[0].proof, undefined, 'a state cannot be sent in');
  assert.throws(() => mergeItems([{ text: 'A', how: 'command', command: 'npm test | tee x' }])); assert.throws(() => mergeItems([{ text: ' ' }])); assert.throws(() => mergeItems(Array(31).fill({ text: 'x' })));
});

test('every state, alone and together', () => {
  const check = { command: 'c' };
  const ran = { command: 'c', exit: 0, counts: { passed: 1, failed: 0, skipped: 0 }, wide: true };
  const s = (how, proof, at = {}) => stateOf({ how, proof }, { check, ...at }).state;
  assert.equal(s('project', null, { check: null }), 'blocked'); assert.equal(s('you', null), 'unverified');
  assert.equal(s('project', ran), 'passed'); assert.equal(s('project', ran, { moved: ['a'] }), 'stale'); assert.equal(s('project', ran, { moved: null }), 'stale');
  assert.equal(s('project', { ...ran, command: 'old' }), 'stale'); assert.equal(s('project', { ...ran, exit: 1 }, { moved: ['a'] }), 'failed');
  assert.equal(s('project', { ...ran, end: 'start' }), 'blocked'); assert.equal(s('project', { ...ran, end: 'timeout' }), 'unverified'); assert.equal(s('project', { ...ran, changed: ['x'] }), 'unverified');
  assert.equal(s('project', { ...ran, counts: null }), 'partial');
  assert.equal(overall([]), 'none'); assert.equal(overall(['passed', 'passed']), 'passed'); assert.equal(overall(['passed', 'unverified']), 'partial');
  assert.equal(overall(['passed', 'stale']), 'stale'); assert.equal(overall(['failed', 'stale']), 'failed'); assert.equal(overall(['passed', 'blocked']), 'blocked'); assert.equal(overall(['unverified']), 'unverified');
});

test('commands are run, each once; a file changes: old; you look at the rest yourself', async () => {
  const { dir, chat, a, states } = setup([{ text: 'một', how: 'command', command: 'node pass.mjs' }, { text: 'hai', how: 'command', command: 'node pass.mjs' }, { text: 'ba', how: 'command', command: 'node fail.mjs' }, { text: 'bốn', how: 'you' }, { text: 'năm', how: 'project' }]);
  assert.deepEqual(await states(), ['unverified', 'unverified', 'unverified', 'unverified', 'blocked']);
  a.run(chat.id); assert.throws(() => a.run(chat.id), (e) => e.status === 409); assert.throws(() => a.save(chat.id, []), (e) => e.status === 409);
  await a.idle();
  assert.deepEqual(await states(), ['passed', 'passed', 'failed', 'unverified', 'blocked']);
  const kept = loadChat(cfg, chat.id).accept.items;
  assert.equal(kept[0].proof.at, kept[1].proof.at, 'run once for both');
  await assert.rejects(a.tick(chat.id, kept[0].id, true), (e) => e.status === 409, 'a command decides on that one');
  await a.tick(chat.id, kept[3].id, true);
  setProjectCheck(cfg, dir, { command: 'node pass.mjs' });
  a.run(chat.id, [kept[4].id]); await a.idle();
  assert.deepEqual(await states(), ['passed', 'passed', 'failed', 'passed', 'passed']);
  writeFileSync(join(dir, 'a.txt'), 'changed');
  const v = await a.view(chat.id);
  assert.deepEqual(v.items.map((i) => i.state), ['stale', 'stale', 'failed', 'stale', 'stale']); assert.deepEqual(v.items[0].moved, ['a.txt']); assert.equal(v.state, 'failed');
  writeFileSync(join(dir, 'a.txt'), 'x');
  assert.equal((await states())[0], 'passed', 'the same content again is the same');
});

test('another agent’s word is shown and sets nothing; a turn in the folder ends a check', async () => {
  let busy = false;
  const { dir, chat, a, states } = setup([{ text: 'một', how: 'you' }, { text: 'hai', how: 'command', command: 'node -e "setTimeout(() => {}, 60000)"' }], {
    busy: () => busy, review: async (c, ch, items) => ({ by: 'codex', notes: [{ item: items[0].id, ok: true, where: 'a.txt:1', why: 'có' }, { item: 'nobody', ok: true }] }) });
  a.read(chat.id); await a.idle();
  const v = await a.view(chat.id);
  assert.deepEqual(v.items.map((i) => i.state), ['unverified', 'unverified']); assert.equal(v.read.by, 'codex'); assert.equal(v.read.notes.length, 1); assert.equal(v.read.old, false);
  writeFileSync(join(dir, 'a.txt'), 'y'); assert.equal((await a.view(chat.id)).read.old, true);
  a.run(chat.id); await new Promise((r) => { setTimeout(r, 300); });
  const { normCwd } = await import('../src/projects.mjs');
  await a.stopFolder(normCwd(dir));
  assert.deepEqual(await states(), ['unverified', 'unverified'], 'stopped is no result');
  busy = true; assert.throws(() => a.run(chat.id), (e) => e.status === 409); await assert.rejects(a.tick(chat.id, v.items[0].id, true), (e) => e.status === 409);
  const c = loadChat(cfg, chat.id); delete c.accept; saveChat(cfg, c); busy = false; assert.throws(() => a.run(chat.id), (e) => e.status === 409);
});

test('while a turn or a check runs nothing counts as passed: the files may be others by now', async () => {
  let busy = false;
  const { dir, chat, a } = setup([{ text: 'một', how: 'you' }], { busy: () => busy });
  const [i] = (await a.view(chat.id)).items;
  await a.tick(chat.id, i.id, true); assert.equal((await a.view(chat.id)).state, 'passed');
  busy = true; writeFileSync(join(dir, 'a.txt'), 'another\n');
  const v = await a.view(chat.id); assert.deepEqual([v.state, v.items[0].state, v.items[0].looking], ['stale', 'stale', true]);
  busy = false; assert.equal((await a.view(chat.id)).items[0].why, 'files');
});
