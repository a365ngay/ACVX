import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { literals, untranslated } from '../tools/i18n-scan.mjs';
import { languages, messages, resolveLanguage, tr } from '../src/web/public/i18n.js';

test('catalog has a nonempty translation for each supported language', () => {
  assert.equal(Object.keys(languages).length, 10);
  for (const [source, translations] of messages) {
    assert.equal(translations.length, 10, source);
    Object.keys(languages).forEach((code, i) => {
      assert.ok(translations[i].trim(), source);
      assert.doesNotMatch(translations[i], /[⁇�]/, source);
      assert.equal(translations[i].split('{}').length, source.split('{}').length, source);
      assert.equal(tr(source, code), translations[i]);
    });
  }
});

test('desktop and mobile deliver identical catalogs and formatters', () => {
  for (const file of ['catalog.js', 'i18n.js']) {
    const read = dir => readFileSync(new URL(`../${dir}/public/${file}`, import.meta.url), 'utf8');
    assert.equal(read('remote'), read('src/web'));
  }
});

test('template substitutions keep user content literal', async () => {
  const { tf, locale, languagePicker } = await import('../src/web/public/i18n.js?picker-test');
  const select = languagePicker((_tag, attrs) => attrs, () => {});
  const title = 'Cài đặt {} $& <script>';
  assert.equal(tf`Xoá chat "${title}"?\n\nChat được chuyển vào thùng rác của ACVX (khôi phục được). Phiên gốc của Claude/Codex/Gemini vẫn giữ nguyên.`.includes(title), true);
  for (const code of Object.keys(languages)) {
    select.onchange({ target: { value: code } });
    assert.equal(locale(), code);
    assert.ok(tf`Đã lưu ${title}`.includes(title));
    if (code === 'en') assert.equal(tf`Đã lưu ${title}`, 'Saved ' + title);
    if (code !== 'vi') assert.doesNotMatch(tf`Lượt này rất dài: đã lược ${5} bước cũ, phần trả lời vẫn đủ.`, /Lượt/);
  }
});

test('explicit choice overrides system language and unsupported locales fall back', () => {
  assert.equal(resolveLanguage('vi', ['ja-JP']), 'vi');
  assert.equal(resolveLanguage('auto', ['it', 'pt-BR']), 'pt');
  assert.equal(resolveLanguage('auto', ['zh-Hans']), 'zh');
  assert.equal(resolveLanguage('auto', ['km']), 'en');
  assert.equal(tr('Cài đặt (Ctrl+,)', 'de'), 'Einstellungen (Ctrl+,)');
  assert.equal(tr('Custom title', 'ja'), 'Custom title');
});

test('every Vietnamese text on the pages has its translations', () => {
  assert.deepEqual(literals("// tr('a')\nconst r = /'`/g; tr('một'); tf`hai ${x ? `ba ${y}` : 'bốn'} năm`;").map((s) => [s.text, Boolean(s.call), Boolean(s.tag)]),
    [['một', true, false], ['ba {}', false, false], ['bốn', false, false], ['hai {} năm', false, true]], 'the scan sees what it should');
  // learning.js has its own English; two texts are written in both languages, or into a file of yours
  const known = /^(learning\.js|app\.js:\d+ (Có tổng kết tuần|trong Cài đặt → Tự học|# Hướng dẫn cho))/;
  assert.deepEqual(untranslated().map((x) => `${x.where} ${x.text.trim()}`).filter((x) => !known.test(x)), []);
});
