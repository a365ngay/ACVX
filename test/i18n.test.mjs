import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serverText, serverTexts } from '../src/web/public/server-text.js';
import { budgetNote } from '../src/team-budget.mjs';
import { literals, serverSays, untranslated, VIETNAMESE } from '../tools/i18n-scan.mjs';
import { languages, messages, resolveLanguage, tr } from '../src/web/public/i18n.js';
import { learningText, learningTexts } from '../src/web/public/learning-text.js';
import { rules } from '../src/learning/policy.mjs';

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
  for (const file of ['catalog.js', 'i18n.js', 'server-text.js']) {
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

test('what the server says in Vietnamese is in English for the other languages', () => {
  assert.equal(serverText('Không tìm thấy nhóm', 'de'), 'The group was not found');
  assert.equal(serverText('Không tìm thấy C:\\a b', 'en'), 'Could not find C:\\a b');
  assert.equal(serverText('Không mở được Edge: Không tìm thấy nhóm. Lượt này chạy không có trình duyệt.', 'en'), 'Could not open Edge: The group was not found. This turn runs without a browser.');
  assert.equal(serverText('Không có nhóm này', 'vi'), 'Không có nhóm này');
  assert.equal(serverText('ENOENT: no such file', 'en'), 'ENOENT: no such file');
  assert.equal(serverText('w1: thư mục không gộp: Codex 2 hết quota, chuyển tài khoản khác', 'en').includes('out of quota'), true);
  assert.equal(serverText('Codex 2 hết quota (reset 10:30) → chuyển sang Claude', 'en'), 'Codex 2 is out of quota (resets 10:30) → switching to Claude');
  assert.equal(serverText(undefined, 'en'), undefined);
  assert.equal(serverText('Đã có file $& $1', 'en'), 'File $& $1 exists already', 'a name is not a pattern');
  for (const b of [{ parallel: 1 }, { parallel: 2, level: 'tight' }, { parallel: 1, probe: true }, { parallel: 3, level: 'tight' }, { parallel: 3, probe: true, unknown: true }]) {
    const note = budgetNote(b, { parallel: 3, probe: true });
    assert.ok(note && !VIETNAMESE.test(serverText(note, 'en')), note);
  }
  // put together from parts that are said elsewhere, or written with its end as a separate part
  const known = new Set(['Không xoá tài khoản gốc (base). Dùng: acm profile disable ', '{}: {} {}, chuyển tài khoản khác', '{}: {}. Xem hoặc xoá trong Cài đặt → Nâng cao → Nhóm agent.',
    '{}: bản {} không gộp được vào dự án ({}). Giữ worktree {}{}. Xem hoặc xoá trong Cài đặt → Nâng cao → Nhóm agent.', '{}: thay đổi không gộp được vào dự án ({}). Giữ nguyên worktree {}{}. Xem hoặc xoá trong Cài đặt → Nâng cao → Nhóm agent.']);
  const says = serverSays();
  assert.ok(says.size > 150);
  assert.deepEqual([...says].filter(([t]) => !serverTexts.has(t) && !known.has(t)).map(([t, f]) => `${f}: ${t}`), []);
});

test('the phone page: every text translated, errors of the PC too', () => {
  // only thrown: the page says something else then
  assert.deepEqual(untranslated(new URL('../remote/public/', import.meta.url)).map((x) => x.text), ['Relay cần HTTPS']);
  const said = /error: '([^']+)'/.exec(readFileSync(new URL('../remote/desktop.mjs', import.meta.url), 'utf8'))[1];
  for (const code of Object.keys(languages)) if (code !== 'vi') assert.notEqual(serverText(said, code), said, code);
});

test('every Vietnamese text on the pages has its translations', () => {
  assert.deepEqual(literals("// tr('a')\nconst r = /'`/g; tr('một'); tf`hai ${x ? `ba ${y}` : 'bốn'} năm`;").map((s) => [s.text, Boolean(s.call), Boolean(s.tag)]),
    [['một', true, false], ['ba {}', false, false], ['bốn', false, false], ['hai {} năm', false, true]], 'the scan sees what it should');
  // one goes into a file of yours; learning.js has its English beside the Vietnamese and the rest in learning-text.js
  const known = /^app\.js:\d+ # Hướng dẫn cho/;
  assert.deepEqual(untranslated().filter((x) => !(x.where.startsWith('learning.js') && learningTexts.has(x.text.trim())))
    .map((x) => `${x.where} ${x.text.trim()}`).filter((x) => !known.test(x)), []);
});

test('the Learning page: every text in the ten languages, and no row it does not use', () => {
  const page = readFileSync(new URL('../src/web/public/learning.js', import.meta.url), 'utf8');
  const used = [...page.matchAll(/\bt\(\s*'([^']*)'\s*,\s*'([^']*)'/g)].map((m) => m[1].trim());
  assert.ok(used.length > 180);
  const lessons = Object.values(rules).map(([vi]) => vi);
  assert.deepEqual([...new Set([...used, ...lessons])].filter((x) => !learningTexts.has(x)), []);
  assert.deepEqual([...learningTexts.keys()].filter((x) => !used.includes(x) && !lessons.includes(x)), []);
  const holes = (s) => s.split('{}').length;
  for (const [vi, said] of learningTexts) {
    assert.equal(said.length, 8, vi);
    for (const x of said) assert.ok(x.trim() && holes(x) === holes(vi), `${vi}: ${x}`);
  }
  assert.equal(learningText('ko', ' lỗi', ' failed'), ' 개 실패');
  assert.equal(learningText('ko', 'your own words', 'your own words'), 'your own words', 'a lesson in your words stays yours');
  assert.equal(learningText('vi', 'a {} b {}', '', 1, '{}'), 'a 1 b {}');
});
