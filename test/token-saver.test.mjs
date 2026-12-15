import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, handoffEntries } from '../src/orchestrator.mjs';
import { stripAcmNotes } from '../src/history/parse.mjs';
import { BACKENDS, PROVIDERS } from '../src/providers.mjs';
import { economyModel, handoffLimit } from '../src/token-saver.mjs';
import { chatUsage, diffRows } from '../src/web/public/changes.js';
import { turnTokens } from '../src/runners.mjs';

for (const kind of Object.keys({ ...PROVIDERS, ...BACKENDS })) {
  test('saver: shared policy and opt-in routing for ' + kind, () => {
    const profile = { name: kind, provider: BACKENDS[kind] ? 'claude' : kind, backend: BACKENDS[kind] ? kind : null };
    const cfg = { hub: process.cwd(), tokenSaver: { mode: 'balanced' } };
    const chat = { id: 'chat0001', overrides: {}, vendors: {} };
    const text = 'Dịch: Hello';
    const prompt = () => buildPrompt(cfg, chat, [], profile.provider, text);
    assert.equal(handoffLimit(cfg, chat), 12000);
    assert.equal(stripAcmNotes(prompt()), text);
    assert.equal(economyModel(cfg, chat, profile, text), null);
    cfg.tokenSaver.models = { [kind]: 'light' };
    assert.equal(economyModel(cfg, chat, profile, text), 'light');
    assert.equal(economyModel(cfg, chat, profile, 'Dịch: security policy'), null);
    chat.overrides.saver = 'normal';
    const original = prompt();
    assert.equal(economyModel(cfg, chat, profile, text), null);
    chat.overrides.saver = 'maximum';
    assert.equal(handoffLimit(cfg, chat), 6000);
    assert.equal(stripAcmNotes(prompt()), text);
    assert.ok(prompt().length < original.length);
    chat.overrides.byProvider = { [profile.provider]: { model: 'explicit' } };
    assert.equal(economyModel(cfg, chat, profile, text), null);
  });
}

test('saver: long handoffs retain recent text and identify earlier requests', () => {
  const history = [{ role: 'user', text: 'keep the schema' }, { role: 'assistant', text: 'x'.repeat(9000) }, { role: 'user', text: 'continue' }];
  const handoff = handoffEntries({}, { overrides: { saver: 'maximum' } }, history);
  assert.match(handoff.text, /keep the schema/);
  assert.ok(handoff.text.endsWith('continue'));
  assert.ok(handoff.text.length <= 6000);
});

test('saver: one count per assistant reply, no duplicate cache or team usage', () => {
  const entries = [
    turnTokens('gemini', { input_tokens: 100, cached: 20, output_tokens: 10 }),
    turnTokens('codex', { input_tokens: 100, cached_input_tokens: 20, output_tokens: 10 }),
    turnTokens('claude', { input_tokens: 80, cache_read_input_tokens: 20, output_tokens: 10 }),
  ].map(tokens => ({ role: 'assistant', tokens, usage: [{ tokens }] }));
  assert.deepEqual(chatUsage([...entries, { ...entries[0], imported: true }]),
    { input: 240, cached: 60, output: 30, total: 330, cost: null });
});

test('diff: align uneven edits and keep code that resembles file headers', () => {
  const rows = diffRows('--- a/x\n+++ b/x\n@@ -3,2 +5,3 @@\n--- code\n+++ code\n+extra\n end', true);
  assert.equal(rows[1][0].line, '--- code');
  assert.equal(rows[1][1].number, 5);
  assert.equal(rows[2][0], undefined);
  assert.equal(rows[3][1].number, 7);
});
