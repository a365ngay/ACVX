import assert from 'node:assert/strict';
import { test } from 'node:test';

import { markdown } from '../src/web/public/markdown.js';

test('standalone project screenshots use the scoped file URL', () => {
  const opts = { projectFileBase: '/f/chat-key/' };
  assert.match(markdown('![Sidebar](outputs/Sidebar preview.png)', opts), /<img[^>]+src="\/f\/chat-key\/outputs\/Sidebar%20preview\.png"[^>]+alt="Sidebar"/);
  for (const path of ['../private.png', '/private.png', 'D:/private.png', 'outputs/%2e%2e/private.png', 'outputs/preview.svg']) {
    assert.doesNotMatch(markdown(`![Sidebar](${path})`, opts), /<img/);
  }
  assert.doesNotMatch(markdown('![Sidebar](outputs/preview.png)'), /<img/);
  assert.match(markdown('![Thao tác](outputs/sidebar demo.webm)', opts), /<video[^>]+controls[^>]+aria-label="Thao tác"[^>]+src="\/f\/chat-key\/outputs\/sidebar%20demo\.webm"/);
  assert.doesNotMatch(markdown('![Clip](../secret.mp4)', opts), /<video/);
});

test('tables, quotes, lists and code are laid out as regions', () => {
  const html = markdown([
    '## Kết quả', '',
    '| Tiêu chí | Điểm | Lý do |', '|---|:---:|---|', '| 1. Phân tích | 6.5/10 | script `fake|x.js` |', '| 4. Code | 10.5/15 | **JWT** |', '',
    '> Chào nhóm,', '>', '> (1) Số liệu', '> - Nối màn đăng nhập', '> - Bỏ khóa JWT', '',
    '1. **Tách điểm?** Có', '2. Nộp bổ sung', '   - con', '',
    '- [x] xong', '- [ ] chưa', '',
    '```diff', '+ thêm', '- bỏ', '```', '---',
  ].join('\n'));
  assert.match(html, /<h3>Kết quả<\/h3>/);
  assert.match(html, /<table><thead><tr><th>Tiêu chí<\/th><th class="a-center">Điểm<\/th>/);
  assert.match(html, /<td>script <code>fake\|x\.js<\/code><\/td>/);
  assert.match(html, /<blockquote><p>Chào nhóm,<\/p><p>\(1\) Số liệu<\/p><ul><li>Nối màn đăng nhập<\/li><li>Bỏ khóa JWT<\/li><\/ul><\/blockquote>/);
  assert.match(html, /<ol><li><strong>Tách điểm\?<\/strong> Có<\/li><li>Nộp bổ sung<ul><li>con<\/li><\/ul><\/li><\/ol>/);
  assert.match(html, /<ul class="tasks"><li class="task-item done">/);
  assert.match(html, /<span class="code-lang">diff<\/span>.*<span class="d-add">\+ thêm<\/span>\n<span class="d-del">- bỏ<\/span>/s);
  assert.match(html, /<hr>$/);
});

test('everything is escaped; only http(s) links; media and file chips', () => {
  const html = markdown('<img src=x onerror=alert(1)> [x](javascript:alert(1)) ![a](https://e.com/p.png) [báo cáo](D:\\work\\bc.pptx) https://e.com/v.mp4');
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /href="javascript/);
  assert.match(html, /<img class="md-img" src="https:\/\/e\.com\/p\.png"/);
  assert.match(html, /<span class="file-chip" role="button" tabindex="0" data-path="D:\\work\\bc\.pptx" title="Xem D:\\work\\bc\.pptx"><span class="file-kind">Slide<\/span>báo cáo<\/span>/);
  assert.match(html, /<a href="https:\/\/e\.com\/v\.mp4"/);
  assert.match(markdown('https://e.com/v.mp4'), /<video class="md-video"/);
});

test('file names in messages open the viewer', async () => {
  const { markdown, isPathLike } = await import('../src/web/public/markdown.js');
  assert.match(markdown('Đã tạo `outputs/Danh_sach.xlsx`.'), /class="md-path"[^>]*data-path="outputs\/Danh_sach.xlsx"/);
  assert.match(markdown('[báo cáo](docs/report.md)'), /class="file-chip"[^>]*data-path="docs\/report.md"/);
  assert.doesNotMatch(markdown('chạy `python --version`'), /md-path/);
  assert.equal(isPathLike('obj.prop'), false);
  assert.equal(isPathLike('D:\\Code\\a b\\x.py'), false);
  assert.equal(isPathLike('D:\\Code\\app\\main.py'), true);
  assert.equal(isPathLike('.env'), false);
});
