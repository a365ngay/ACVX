import assert from 'node:assert/strict';
import { test } from 'node:test';

import { handoffEntries, renderEntries } from '../src/orchestrator.mjs';
import { cutText } from '../src/token-saver.mjs';

const FAMILY = '👨‍👩‍👧‍👦';
const saver = (mode) => ({ overrides: { saver: mode } });

test('a handoff fits every limit, from nothing to the whole history', () => {
  const entries = [
    { role: 'user', text: 'giữ nguyên lược đồ 🇻🇳' },
    { role: 'assistant', profile: 'claude-main', text: `xong ${FAMILY}`.repeat(6) },
    { role: 'user', text: 'tiếp', attachments: [{ path: 'a/b.png' }] },
    { role: 'assistant', text: '😀'.repeat(40) },
  ];
  const full = renderEntries(entries, Infinity);
  assert.equal(full.omitted, 0);
  for (let max = 0; max <= full.text.length + 2; max += 1) {
    const { text, omitted } = renderEntries(entries, max);
    assert.ok(text.length <= max, `${text.length} > ${max}`);
    assert.ok(text.isWellFormed(), `half an emoji at ${max}`);
    assert.equal(omitted === entries.length, text === '', `omitted ${omitted} at ${max}`);
  }
  assert.deepEqual(renderEntries(entries, full.text.length), full);
  assert.equal(renderEntries(entries, full.text.length - 1).omitted, 1);
});

test('many short messages stay within the limit of each saver mode', () => {
  const entries = Array.from({ length: 3000 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `tin ${i} 😀` }));
  for (const [mode, max] of [['normal', 16000], ['balanced', 12000], ['maximum', 6000]]) {
    const { text, omitted } = handoffEntries({}, saver(mode), entries);
    assert.ok(text.length <= max && text.length > max - 200, `${mode}: ${text.length}`);
    assert.ok(text.endsWith('tin 2999 😀') && omitted > 0);
  }
});

test('excerpts of older requests do not cut an emoji in half', () => {
  const entries = [{ role: 'user', text: `${'a'.repeat(149)}😀 phần sau` }, { role: 'assistant', text: 'x'.repeat(9000) }, { role: 'user', text: 'tiếp' }];
  const { text } = handoffEntries({}, saver('maximum'), entries);
  assert.ok(text.startsWith('Earlier user excerpts'));
  assert.ok(text.isWellFormed() && text.length <= 6000);
});

test('cutText keeps whole characters: joined emoji, flags, combining accents', () => {
  for (const char of [FAMILY, '🇻🇳', '👍🏽', 'e\u0323\u0302']) {
    const text = `ab${char}cd`;
    for (let max = 0; max <= text.length; max += 1) {
      const want = max < 2 ? 'ab'.slice(0, max) : max < 2 + char.length ? 'ab' : text.slice(0, max);
      assert.equal(cutText(text, max), want, `${char} at ${max}`);
    }
    assert.equal(cutText(`${'x'.repeat(500)}${char}`, 501), 'x'.repeat(500));
  }
});
