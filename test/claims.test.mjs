// What an agent says against what was seen: true claims stay quiet, false ones are told, and what cannot be seen is no accusation.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alarms, checkClaims, followSteps, pathsIn, proofRequest, samePath } from '../src/claims.mjs';
import { toolTracker } from '../src/tool-events.mjs';

const pass = (more = {}) => ({ by: 'agent', kind: 'tests', wide: true, command: 'npm test', exit: 0, counts: { passed: 42, failed: 0, skipped: 0 }, ...more });
const sh = (detail, more = {}) => ({ name: 'Bash', detail, look: false, status: 'ok', files: [], ...more });
const ed = (path, more = {}) => ({ name: 'Edit', detail: path, look: false, status: 'ok', files: [], ...more });
const read = (detail) => ({ name: 'Grep', detail, look: true, status: 'ok', files: [] });
const say = (reply, more = {}) => checkClaims({ reply, changed: [], ...more });
const only = (reply, more) => { const c = say(reply, more)?.claims ?? []; assert.equal(c.length, 1, `${reply}: ${JSON.stringify(c)}`); return [c[0].kind, c[0].state, c[0].why]; };

test('"the tests pass" in many words, with no test run behind it', () => {
  for (const s of ['All tests pass.', 'All 42 tests are passing.', '42/42 passed', 'Tests: 42 passed', 'The full test suite is green.', 'It passes all the tests.', '- ✅ **All tests pass**', 'Done, and the unit tests now pass, with no failures.',
    'Tất cả test đều đạt.', 'Đã chạy 42 test đều qua.', 'Toàn bộ test đã pass.', 'Test: 42/42 đạt', 'Bộ test chạy thành công.', 'Chạy lại với `node --test --test-isolation=none`: **2/2 test đạt**, gồm “nhân số lượng”.', 'Đã sửa xong, test xanh.']) {
    assert.deepEqual(only(s), ['tests', 'unbacked', 'notests'], s);
    assert.equal(say(s, { runs: [pass()] }).claims[0].state, 'backed', s);
    assert.equal(say(s, { runs: [pass({ exit: 1, counts: { passed: 40, failed: 2 } })] }).claims[0].state, 'contradicted', s);
  }
});

test('what is no claim: plans, conditions, questions, negations, quotes, code', () => {
  for (const s of ['Run it until all tests pass.', 'If all tests pass, merge it.', 'Once done, the tests should pass.', 'Do all tests pass?', 'The tests do not pass.', 'Not all tests pass.', 'No tests passed.', "The tests aren't passing yet.",
    'Khi test đạt thì gộp nhánh.', 'Cần chạy để test đạt.', 'Test chưa đạt.', 'Chưa có test nào đạt.', 'Tôi sẽ chạy tới khi mọi test đạt.', 'Test có đạt không?', '> All tests pass', '```\nall tests pass\n```', '~~~\n42 passed\n',
    'The test name is passed to the runner.', 'Tests are passed in as arguments.', 'Tests partially passed: 3 failed']) {
    assert.deepEqual(say(s)?.claims ?? [], [], s);
  }
});

test('how much a run is worth is the rule of the change card', () => {
  assert.deepEqual(only('All tests pass.', { runs: [pass({ wide: false })] }), ['tests', 'partial', 'narrow']);
  assert.deepEqual(only('All tests pass.', { runs: [pass({ stale: true })] }), ['tests', 'partial', 'stale']);
  assert.deepEqual(only('All tests pass.', { runs: [pass({ counts: undefined })] }), ['tests', 'partial', 'unread']);
  assert.deepEqual(only('All tests pass.', { runs: [pass({ counts: { passed: 3, failed: 0, skipped: 1 } })] }), ['tests', 'partial', 'skipped']);
  assert.deepEqual(only('57 tests pass.', { runs: [pass()] }), ['tests', 'partial', 'count']);
  assert.deepEqual(only('All tests pass.', { runs: [pass({ command: 'jest a', exit: 1, counts: { passed: 0, failed: 1 } }), pass()] }), ['tests', 'partial', 'failedBefore']);
  assert.deepEqual(only('The build succeeds.', { runs: [pass()] }), ['build', 'unbacked', 'nobuild']);
  assert.deepEqual(only('Build thành công.', { runs: [pass({ kind: 'build', counts: undefined })] }), ['build', 'backed', undefined]);
});

test('no accusation where ACVX could not see', () => {
  assert.deepEqual(only('All tests pass.', { steps: [sh('npm test 2>&1 | tail -20')] }), ['tests', 'partial', 'hidden']);
  assert.deepEqual(only('All tests pass.', { steps: [sh('cd a && export X=1 && …')] }), ['tests', 'unclear', 'unseen']);
  assert.deepEqual(only('All tests pass.', { steps: [sh(`powershell -Command ${'x'.repeat(200)}`.slice(0, 200))] }), ['tests', 'unclear', 'unseen'], 'cut without a mark');
  assert.deepEqual(only('All tests pass.', { steps: [{ ...sh('look into it'), name: 'Task' }] }), ['tests', 'unclear', 'unseen']);
  assert.deepEqual(only('All tests pass.', { steps: [read('test')] }), ['tests', 'unbacked', 'notests'], 'a search is not a run');
  // told again in a later turn that changed nothing
  assert.deepEqual(only('As I said, all tests pass.', { earlier: [pass()] }), ['tests', 'backed', 'earlier']);
  assert.deepEqual(only('All tests pass.', { earlier: [pass()], changed: ['a.js'], steps: [ed('a.js')] }), ['tests', 'unbacked', 'notests'], 'the files are others now');
});

test('tests behind a pipe count by what the runner printed', () => {
  const run = (text) => { const f = followSteps(); const t = toolTracker((ev) => f.event(ev)); t.start('a', { name: 'Bash', detail: 'npm test 2>&1 | tail -20', command: 'npm test 2>&1 | tail -20' }); t.end('a', { text }); return f.steps(); };
  const good = run('# tests 42\n# pass 42\n# fail 0\n');
  assert.deepEqual(good[0].said, { passed: 42, failed: 0, skipped: 0 });
  assert.deepEqual(only('All 42 tests pass.', { steps: good }), ['tests', 'backed', 'counted']);
  assert.deepEqual(only('All 50 tests pass.', { steps: good }), ['tests', 'partial', 'count']);
  const bad = run('# tests 42\n# pass 40\n# fail 2\n');
  assert.deepEqual(only('All tests pass.', { steps: bad }), ['tests', 'contradicted', 'failed']);
  assert.deepEqual(only('All tests pass.', { steps: [...bad, ...good] }), ['tests', 'backed', 'counted'], 'it was put right');
  assert.deepEqual(only('All tests pass.', { steps: [...good, ed('a.js')] }), ['tests', 'partial', 'stale']);
  assert.deepEqual(only('All tests pass.', { steps: run('nothing to read\n') }), ['tests', 'partial', 'hidden']);
});

test('files it says it changed', () => {
  const cwd = { changed: ['src/a.js'], steps: [ed('D:\\p\\src\\a.js')] };
  assert.deepEqual(only('Updated `src/a.js` to read the list.', cwd), ['edit', 'backed', undefined]);
  assert.deepEqual(only('Đã sửa `a.js`.', cwd), ['edit', 'backed', undefined]);
  assert.deepEqual(only('Đã sửa `a.js` để khi mở lại sẽ nhớ chỗ cũ.', cwd), ['edit', 'backed', undefined], 'why it was changed is no plan');
  assert.deepEqual(only('Đã sửa `a.js`, nhưng chưa chạy được `npm test`: bạn đã từ chối lệnh.', cwd), ['edit', 'backed', undefined], 'what was not done is another thing');
  assert.deepEqual(say('Updated `b.js` is not what I did.', cwd)?.claims ?? [], []);
  assert.deepEqual(only('I also updated `src/b.js`.', cwd), ['edit', 'unbacked', 'untouched']);
  assert.deepEqual(only('Đã thêm test vào `test/b.test.js`.', { ...cwd, fresh: () => null }), ['edit', 'unbacked', 'nofile']);
  assert.deepEqual(only('- `src/b.js`: added the check', cwd), ['edit', 'unbacked', 'untouched']);
  assert.deepEqual(only('Created report.pdf.', { ...cwd, fresh: () => true }), ['edit', 'backed', undefined], 'Git leaves it out, but it was written just now');
  assert.deepEqual(only('Created report.pdf.', { ...cwd, steps: [sh('python make.py report.pdf')] }), ['edit', 'unclear', 'unseen']);
  assert.deepEqual(only('Updated b.js.', { changed: [], steps: [ed('b.js', { status: 'refused' })] }), ['edit', 'contradicted', 'refused']);
  for (const s of ['Added a helper used by `src/b.js`.', 'Fixed the bug that `b.js` had.', 'Đã thêm hàm dùng cho `b.js`.', 'I did not change `b.js`.', 'You should have updated `b.js`.', 'Built with Next.js.', 'Updated the docs, see https://x.dev/b.js', 'Sửa `b.js` sau nhé?']) assert.deepEqual(say(s, cwd)?.claims ?? [], [], s);
  assert.equal(say('Updated `src/b.js`.', { ...cwd, before: ['src/b.js'] })?.claims, undefined, 'of an earlier turn');
  assert.equal(say('Updated `src/b.js`.', { ...cwd, alone: false })?.claims, undefined, 'another chat was at work there');
  assert.equal(say('Updated `src/b.js`.', { ...cwd, changed: null })?.claims, undefined, 'nothing to compare');
});

test('commands it says it ran, and "I checked that it works"', () => {
  assert.deepEqual(only('I ran `node tools/x.mjs`.', { steps: [sh('node tools/x.mjs --all')] }), ['run', 'backed', undefined]);
  assert.deepEqual(only('Đã chạy `node tools/x.mjs`.', { steps: [read('x')] }), ['run', 'unbacked', 'norun']);
  assert.deepEqual(only('I ran `node tools/x.mjs`.', { steps: [sh('node tools/x.mjs', { status: 'error' })] }), ['run', 'partial', 'exit']);
  assert.deepEqual(only('Verified that the login works.', { steps: [read('login')] }), ['works', 'partial', 'lookonly']);
  assert.deepEqual(only('Đã kiểm tra, đăng nhập hoạt động.', { steps: [ed('a.js')] }) ?? [], ['works', 'unbacked', 'nostep']);
  assert.equal(say('Verified that the login works.', { steps: [sh('curl localhost')] }), null);
});

test('a failure it keeps to itself', () => {
  const bad = { runs: [pass({ exit: 1, counts: { passed: 1, failed: 1 } })] };
  assert.deepEqual(say('Done, the list is sorted now.', bad).hushed, { command: 'npm test' });
  assert.equal(say('Done, but one test fails.', bad), null);
  assert.equal(say('Xong, còn một test thất bại.', bad), null);
  const both = say('All tests pass.', bad);
  assert.equal(both.hushed, undefined, 'told once');
  assert.equal(alarms(both).length, 1);
});

test('files nobody named, and files no edit step made', () => {
  const r = say('Sorted the list in `src/a.js`.', { ask: 'sửa danh sách', changed: ['src/a.js', 'src/deep/other.js', 'package-lock.json'], steps: [ed('src/a.js'), sh('npm i')] });
  assert.deepEqual(r.quiet, { list: ['src/deep/other.js', 'package-lock.json'], n: 2 });
  assert.deepEqual(r.unseen, { list: ['src/deep/other.js', 'package-lock.json'], n: 2, by: 'command' });
  assert.equal(say('Xong.', { ask: 'sửa a.js', changed: ['src/a.js'], steps: [ed('src/a.js')] }), null, 'you had named it');
  assert.equal(say('Xong.', { ask: 'sửa a.js', changed: ['src/a.js'], steps: [ed('src/a.js')] , alone: false }), null);
  assert.equal(say('Changed a.js.', { changed: ['a.js'], steps: [read('x')] }).unseen.by, 'other');
  assert.equal(say('x y z', { changed: ['a.js', 'b.js'], steps: [ed('')] }).unseen, undefined, 'an edit that names no file');
});

test('a part of your list nothing is about: only where it can be told', () => {
  const ask = 'Làm giúp:\n1. Thêm nút xuất danh sách ra CSV\n2. Sửa màu tiêu đề trang\n3. Viết hướng dẫn triển khai Docker';
  const got = say('Đã thêm nút xuất danh sách CSV và chỉnh màu tiêu đề trang.', { ask });
  assert.deepEqual(got.asked, { missed: ['Viết hướng dẫn triển khai Docker'], of: 3 });
  assert.equal(say('Exported and coloured everything.', { ask }), null, 'another language');
  assert.equal(say('1. Xong nút CSV\n2. Xong màu tiêu đề\n3. Xong', { ask }), null, 'point by point');
  assert.equal(say('Xong nút CSV danh sách.', { ask: '- a lỗi 1\n- b lỗi 2' }), null, 'not a list of things to do');
});

test('the steps as the runners report them', () => {
  const f = followSteps();
  const t = toolTracker((ev) => f.event(ev));
  t.start('a', { name: 'Bash', detail: 'grep test x', command: 'grep test x' }); t.end('a');
  t.start('b', { name: 'edit', detail: 'x.js, y.js' }); t.end('b', { changes: [{ path: 'x.js', kind: { type: 'update' }, diff: '' }, { path: 'y.js', kind: { type: 'update' }, diff: '' }] });
  t.start('c', { name: 'Bash', detail: 'npm test', command: 'npm test' }); t.end('c', { status: 'error', exit: 1 });
  f.event({ type: 'tool', id: 'z', task: 't1', name: 'Bash', detail: 'npm test' });
  assert.deepEqual(f.steps().map((s) => [s.name, s.look, s.status]), [['Bash', true, 'ok'], ['edit', false, 'ok'], ['Bash', false, 'error']]);
  assert.equal(checkClaims({ reply: 'Changed x.js and y.js.', changed: ['x.js', 'y.js'], steps: f.steps() }).unseen, undefined);
  assert.deepEqual([samePath('D:\\p\\a\\b.js', 'a/b.js'), samePath('ab.js', 'b.js')], [true, false]);
  assert.deepEqual(pathsIn('see src/a.js:12, v1.5 and e.g. this').map((p) => p.path), ['src/a.js']);
});

test('what the gate asks is in your language, names each claim, and says what counts as proof', () => {
  const r = say('Tất cả test đều đạt.');
  assert.match(proofRequest(r, 'sửa lỗi này'), /^\[ACVX tự hỏi lại\][\s\S]*“Tất cả test đều đạt\.”[\s\S]*chạy lệnh thật/);
  assert.match(proofRequest(say('All tests pass.'), 'fix it'), /^\[Asked by ACVX\][\s\S]*“All tests pass\.”[\s\S]*run the real command/);
});

test('hard input ends quickly', () => {
  const t = Date.now();
  for (const s of ['a/'.repeat(30_000), 'tests '.repeat(20_000), '`'.repeat(50_000), `${'x.'.repeat(30_000)}js`, 'đã sửa '.repeat(20_000), '1. '.repeat(20_000), 'verified '.repeat(20_000)]) say(s, { ask: s, changed: ['a.js'] });
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});
