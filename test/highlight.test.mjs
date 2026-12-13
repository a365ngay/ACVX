import assert from 'node:assert/strict';
import { test } from 'node:test';

import { highlight, langOf } from '../src/web/public/highlight.js';
import { markdown } from '../src/web/public/markdown.js';

test('syntax colours: keywords, strings, comments, functions; everything escaped', () => {
  const js = highlight('// x\nconst s = "<b>"; run(1);', 'js');
  assert.match(js, /<span class="tk-comment">\/\/ x<\/span>/);
  assert.match(js, /<span class="tk-kw">const<\/span>/);
  assert.match(js, /<span class="tk-string">&quot;&lt;b&gt;&quot;<\/span>/);
  assert.match(js, /<span class="tk-fn">run<\/span>/);
  assert.doesNotMatch(highlight('<img src=x onerror=alert(1)>', 'html'), /<img/);
  assert.match(highlight('SELECT 1', 'sql'), /tk-kw">SELECT/);
  assert.equal(highlight('a < b', null), 'a &lt; b');
  assert.equal(langOf('src/app.tsx'), 'ts');
  assert.equal(langOf('python'), 'py');
  assert.equal(langOf('notes.txt'), null);
});

test('code blocks in answers are coloured too', () => {
  assert.match(markdown('```python\ndef f(): pass\n```'), /<span class="tk-kw">def<\/span>/);
  assert.match(markdown('```diff\n+a\n-b\n```'), /d-add[\s\S]*d-del/);
});
