/* Another account, another platform or a lost session: your limits, pictures and permissions go along, or you are told. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadState, saveState } from '../src/config.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
addProfile(cfg, { name: 'claude-2', providerId: 'claude' }, { log: silent });
const [claude] = Object.keys(cfg.profiles).filter((n) => cfg.profiles[n].provider === 'claude');
const codex = Object.keys(cfg.profiles).find((n) => cfg.profiles[n].provider === 'codex');
const LIMIT = 'Không được đổi lược đồ database';
const picture = [{ id: 'f1', name: 'man-hinh.png', mime: 'image/png', size: 3, image: true, path: join(root, 'man-hinh.png') }];
const fail = (kind) => ({ ok: false, text: '', error: { kind, message: kind } });

// [what, errors of the tries before the one that works, where it ends, more]
const CASES = [
  ['quota: the other account of the platform', ['quota'], 'claude'],
  ['signed out: the same', ['auth'], 'claude'],
  ['quota on both: the other platform', ['quota', 'quota'], 'codex'],
  ['signed out, then quota', ['auth', 'quota'], 'codex'],
  ['the session is gone: a new one on the same account', ['resume-missing'], 'claude', { same: true }],
  ['the session is gone, then quota', ['resume-missing', 'quota'], 'claude'],
  ['quota, with a picture', ['quota'], 'claude', { attachments: picture }],
  ['quota on both, with a picture', ['quota', 'quota'], 'codex', { attachments: picture }],
  ['the session is gone, with a picture', ['resume-missing'], 'claude', { attachments: picture, same: true }],
  ['plan mode stays plan mode on the other platform', ['quota', 'quota'], 'codex', { permission: 'plan' }],
  ['asking first stays asking first', ['quota', 'quota'], 'codex', { permission: 'ask' }],
  ['full access you chose for the chat', ['quota', 'quota'], 'codex', { permission: 'full' }],
  ['the shortest handoff', ['quota', 'quota'], 'codex', { saver: 'maximum' }],
  ['a model chosen for one platform stays with it', ['quota', 'quota'], 'codex', { model: 'opus' }],
  ['switching platforms is off: nobody else gets the chat', ['quota', 'quota'], null, { stay: true }],
  ['and back again once the first account has quota', ['quota', 'quota'], 'codex', { back: true }],
];

for (const [what, errors, ends, o = {}] of CASES) {
  test(what, async () => {
    const s = loadState(); s.profiles = {}; saveState(s);
    const c = o.stay ? { ...cfg, pool: { ...cfg.pool, crossProvider: false } } : cfg;
    const chat = createChat(c, { cwd: join(root, 'p'), profile: claude });
    if (o.permission) chat.overrides.permission = o.permission;
    if (o.saver) chat.overrides.saver = o.saver;
    if (o.model) (chat.overrides.byProvider ??= {}).claude = { model: o.model };
    saveChat(c, chat);
    await sendMessage(c, chat, `${LIMIT}. Bắt đầu đi.`, { runTurn: async () => ({ ok: true, text: 'Đã bắt đầu.', vendorSessionId: 'v1' }) });
    const calls = []; const warned = []; const events = [];
    const r = await sendMessage(c, chat, 'Làm tiếp', { attachments: o.attachments, ui: { warn: (t) => warned.push(t), event: (e) => events.push(e) }, runTurn: async (x) => { calls.push(x); return errors[calls.length - 1] ? fail(errors[calls.length - 1]) : { ok: true, text: 'Xong.', vendorSessionId: 'v2' }; } });
    assert.ok(warned.length >= errors.length, 'each change is told');
    assert.equal(calls.length, ends ? errors.length + 1 : errors.length, 'no extra call to make a summary');
    if (!ends) {
      assert.equal(r.ok, false);
      assert.ok(calls.every((x) => x.profile.provider === 'claude'));
      return;
    }
    const last = calls.at(-1);
    assert.deepEqual([r.ok, last.profile.provider], [true, ends]);
    assert.equal(last.profile.name === calls[0].profile.name, Boolean(o.same));
    if (!last.vendorSessionId) {
      assert.ok(last.prompt.includes(LIMIT), 'the limit you set goes along');
      const told = events.findLast((e) => e.type === 'context');
      assert.deepEqual([told.how, told.profile, told.missing], ['handoff', last.profile.name, 0]);
      assert.equal(readChatTranscript(c, chat.id).at(-1).handoff.how, 'handoff', 'and can be seen later');
    } else assert.equal(last.vendorSessionId, 'v1', 'the same session: nothing to hand over');
    if (o.attachments) { assert.deepEqual(last.attachments, picture); assert.ok(last.prompt.includes('man-hinh.png')); }
    if (o.permission) assert.equal(last.settings.sandbox, { plan: 'read-only', ask: 'workspace-write', full: 'danger-full-access' }[o.permission]);
    if (o.model) { assert.equal(calls[0].settings.model, o.model); assert.notEqual(last.settings.model, o.model); }
    if (o.back) {
      // the first account has quota again: it resumes its own session and hears what happened meanwhile
      const t = loadState(); t.profiles = {}; saveState(t);
      chat.current = claude; chat.pinned = true;
      const again = []; const heard = [];
      await sendMessage(c, chat, 'Quay lại', { ui: { event: (e) => heard.push(e) }, runTurn: async (x) => { again.push(x); return { ok: true, text: 'Ừ.', vendorSessionId: 'v1' }; } });
      assert.deepEqual([again[0].profile.name, again[0].vendorSessionId], [claude, 'v1']);
      assert.ok(again[0].prompt.includes('Làm tiếp'));
      assert.equal(heard.find((e) => e.type === 'context').how, 'caught-up');
    }
  });
}
assert.ok(codex && CASES.length >= 15);
