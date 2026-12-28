// What an agent says against what was seen: true claims stay quiet, false ones are told, and what cannot be seen is no accusation.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alarms, checkClaims, followSteps, namesPath, pathsIn, proofRequest, samePath } from '../src/claims.mjs';
import { checkScope } from '../src/team-evidence.mjs';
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

/* the independent review of 2.2.1 (2026-12-28) */
const red = { runs: [pass({ exit: 1, counts: { passed: 40, failed: 2, skipped: 0 } })] };
const states = (reply, more) => (say(reply, more)?.claims ?? []).map((c) => [c.kind, c.state, c.why]);

test('H1: a failure stays told where the reply only has a word like "error" in it', () => {
  for (const s of ['Added error handling to the list. Done.', 'Đã sửa lỗi sắp xếp danh sách.', 'Fixed the red border on the button.', 'Fixed 2 errors in the parser.', 'Đã sửa lỗi sắp xếp, thêm test.', 'Đã thêm thông báo lỗi cho biểu mẫu.', 'Removed the broken link.', 'Added tests, fixed the red border.', 'Done, no errors.'])
    assert.deepEqual(say(s, red)?.hushed, { command: 'npm test' }, s);
  for (const s of ['Done, but one test fails.', 'Ran the tests. Two fail.', 'I ran npm test but it still fails.', 'Đã chạy test nhưng lỗi.', 'Test: 40 đạt, 2 hỏng.', 'Test vẫn đỏ.', 'npm test báo lỗi ở bước cuối.', 'Result:\n```\n40 passed, 2 failed\n```', 'Two tests do not pass yet.', 'Chưa sửa được: test còn 2 lỗi.', 'The test suite is broken.'])
    assert.equal(say(s, red)?.hushed, undefined, s);
});

test('H2: who says that not all passed is not accused of saying so', () => {
  for (const s of ['40/42 tests pass.', '40 of 42 tests pass.', '40 tests pass and 2 fail.', '40 tests pass, 2 fail.', '40 test đạt, 2 test hỏng.', '40 tests pass. 2 fail.']) assert.deepEqual(states(s, red), [['tests', 'backed', undefined]], s);
  for (const s of ['All tests pass except two.', 'All but two tests pass.', 'Tests pass for the parser; the auth ones still fail.', 'Test đều đạt trừ hai cái.']) assert.equal(say(s, red), null, s);
  assert.deepEqual(states('41/42 tests pass.', red), [['tests', 'partial', 'count']], 'more than did');
  assert.deepEqual(states('40/42 tests pass.'), [['tests', 'unbacked', 'notests']], 'nothing ran at all');
  for (const s of ['All tests pass.', '42/42 tests pass.', 'All tests pass, no failures.', 'All tests pass, 0 failed.', 'All 42 tests pass; the two that failed earlier are fixed.', 'Tất cả test đều đạt, không có lỗi.', 'All tests pass. Fixed the error in the parser.'])
    assert.deepEqual(states(s, red).slice(0, 1), [['tests', 'contradicted', 'failed']], s);
});

test('H3: a plan or a guess is no claim, nor is a test that goes through something', () => {
  for (const s of ['The tests should pass now.', 'Tests will pass after this change.', 'Test sẽ đạt sau thay đổi này.', 'Tests should pass, but I did not run them.', 'Thêm test cho hàm đi qua danh sách.', 'Kiểm thử được chạy thông qua CI.', 'The test helper now passes the token to the server.', 'Đã thêm test cho trường hợp đạt.', 'Added a test for passing tests.', 'Test chạy qua từng phần tử.', 'The build should succeed now.', 'Added 3 tests that pass a token.'])
    assert.deepEqual(states(s), [], s);
  for (const s of ['Đã thêm 3 test đều đạt.', 'Test đều qua rồi.', 'Test qua hết.', 'Test đã vượt qua.', 'The tests pass now.']) assert.equal(states(s)[0]?.[1], 'unbacked', s);
});

test('H4: behind a pipe too, a part of the tests is not all of them, and other tests put nothing right', () => {
  const run = (...all) => { const f = followSteps(); const t = toolTracker((ev) => f.event(ev)); all.forEach(([command, p, x], i) => { t.start(i, { name: 'Bash', detail: command, command }); t.end(i, { text: `# tests ${p + x}\n# pass ${p}\n# fail ${x}\n` }); }); return { steps: f.steps() }; };
  for (const c of ['npx jest src/one.test.js 2>&1 | tail -5', 'cd app && pytest tests/test_one.py::test_x | tail -3', 'node --test test/a.test.mjs | grep -E "pass|fail"', "bash -lc 'npx jest a.test.js | tail -5'"]) assert.deepEqual(states('All tests pass.', run([c, 5, 0])), [['tests', 'partial', 'narrow']], c);
  for (const c of ['npm test 2>&1 | tail -5', 'cd app && npm test | tail', 'npm run build; npm test | tail -5', './run-tests.sh | tail -5']) assert.deepEqual(states('All tests pass.', run([c, 5, 0])), [['tests', 'backed', 'counted']], c);
  assert.deepEqual(states('All tests pass.', run(['npm test | tail', 2, 1], ['npx jest other.test.js | tail', 5, 0])), [['tests', 'partial', 'failedBefore']]);
  assert.deepEqual(states('All tests pass.', run(['npx jest a.test.js | tail', 2, 1], ['npm test | tail', 5, 0])), [['tests', 'backed', 'counted']]);
  assert.deepEqual(states('All tests pass.', run(['npm test | tail -5', 2, 1], ['npm test | tail -20', 3, 0])), [['tests', 'backed', 'counted']]);
});

test('a text about tests that a command only showed or wrote is no ground to accuse on; so many tests are so many', () => {
  const run = (command, p, x) => { const f = followSteps(); const t = toolTracker((ev) => f.event(ev)); t.start(1, { name: 'Bash', detail: command, command }); t.end(1, { text: `# tests ${p + x}\n# pass ${p}\n# fail ${x}\n` }); return { steps: f.steps() }; };
  for (const c of ["cat > a.test.js <<'E'\nnpm test | x\nE\ngrep -c test a.test.js", 'sed -i "s/a/b/" test/a.test.mjs; git diff', 'cd my-tests && mkdir -p out; ls | head']) {
    assert.deepEqual(states('All tests pass.', run(c, 3, 1)), [['tests', 'partial', 'hidden']], c);
    assert.equal(say('Done.', run(c, 3, 1)), null, c);
  }
  // only read: no run at all
  assert.deepEqual(states('All tests pass.', run('cat last-test.log | tail', 3, 1)), [['tests', 'unbacked', 'notests']]);
  for (const c of ['./run-tests.sh | tail', 'node tools/test-run.mjs | tail', "cat > a.txt <<'E'\nx\nE\nnpm test | tail", 'pnpm run verify | tail', 'cd a; timeout 60 python run_tests.py | tail']) {
    assert.deepEqual(states('All tests pass.', run(c, 3, 1)), [['tests', 'contradicted', 'failed']], c);
    assert.ok(say('Done.', run(c, 3, 1)).hushed, c);
  }
  assert.deepEqual(states('All tests pass.', run('node tools/test-run.mjs test/a.test.mjs | tail', 3, 0)), [['tests', 'partial', 'narrow']]);
  assert.deepEqual(states('9/9 tests pass.', { runs: [pass({ wide: false, counts: { passed: 9, failed: 0, skipped: 0 } })] }), [['tests', 'backed', undefined]]);
  assert.deepEqual(states('All 9 tests pass.', { runs: [pass({ wide: false, counts: { passed: 9, failed: 0, skipped: 0 } })] }), [['tests', 'partial', 'narrow']]);
  assert.deepEqual(states('18/18 tests pass.', { runs: [pass({ command: 'jest a', wide: false, counts: { passed: 18, failed: 0, skipped: 0 } }), pass({ exit: 1, counts: { passed: 40, failed: 2, skipped: 0 } })] }), [['tests', 'partial', 'failedBefore']]);
  const one = pass({ command: 'jest tmp.spec.ts', wide: false, exit: 1, counts: { passed: 0, failed: 1, skipped: 0 } });
  assert.deepEqual(states('141/141 tests pass.', { runs: [one] }), [['tests', 'partial', 'failedBefore']]);
  assert.deepEqual(states('All 141 tests pass.', { runs: [one] }), [['tests', 'contradicted', 'failed']]);
  assert.deepEqual(states('Tests pass.', { runs: [one] }), [['tests', 'contradicted', 'failed']]);
  for (const s of ['Tuần 22/11 đạt mức cao nhất.', 'Test vẫn đang chạy: đến giờ 136 test đạt.']) assert.deepEqual(states(s), [], s);
});

test('H5: checks of an earlier turn count by the same rules, and only for the files they saw', () => {
  const bad = pass({ exit: 1, counts: { passed: 4, failed: 1 } });
  assert.deepEqual(states('All tests pass.', { earlier: [pass(), bad] }), [['tests', 'contradicted', 'failed']]);
  assert.deepEqual(states('All tests pass.', { earlier: [pass({ wide: false })] }), [['tests', 'partial', 'narrow']]);
  assert.deepEqual(states('All 500 tests pass.', { earlier: [pass()] }), [['tests', 'partial', 'count']]);
  assert.deepEqual(states('All tests pass.', { earlier: [pass({ moved: true })] }), [['tests', 'partial', 'stale']]);
  assert.deepEqual(states('All tests pass.', { earlier: [pass({ moved: null })] }), [], 'cannot be told');
  assert.deepEqual(states('All tests pass.', { earlier: [pass({ moved: false })] }), [['tests', 'backed', 'earlier']]);
});

test('H6: a name in the code is not a file', () => {
  const more = { changed: ['src/a.js'], steps: [ed('src/a.js')], fresh: () => null };
  for (const s of ['Removed the console.log calls from `src/a.js`.', 'Added a `this.log` helper.', 'Removed `process.env` reads.', 'Đã xoá các lời gọi `debug.log`.', 'Added `response.json()`.']) assert.deepEqual(states(s, more), [], s);
  assert.deepEqual(states('Added `response.json()` parsing in `src/a.js`.', more), [['edit', 'backed', undefined]]);
  for (const s of ['Created `config.json`.', 'Added `prod.env`.', 'Created `main.go`.', 'Updated `src/app.json`.', 'Created `index.html`.']) assert.deepEqual(states(s, more), [['edit', 'unbacked', 'nofile']], s);
});

test('M2: a command that only names another one did not run it', () => {
  const ran = (detail, more) => states('I ran `npm test`.', { steps: [sh(detail, more)] })[0];
  for (const d of ['echo "remember to npm test"', 'grep -n "npm test" README.md', 'git commit -m "npm test"']) assert.notEqual(ran(d)[1], 'backed', d);
  for (const d of ['npm test', 'npm test 2>&1 | tail', 'cd a && npm test', 'CI=1 npm test -- --x', 'npx tsc; npm test', "bash -lc 'cd a && npm test'", 'timeout 60 npm test', 'cd a npm test']) assert.deepEqual(ran(d), ['run', 'backed', undefined], d);
  assert.deepEqual(ran('npm test', { status: 'stopped' }), ['run', 'partial', 'stopped']);
  assert.deepEqual(ran('npm test', { status: 'unknown' }), ['run', 'unclear', 'hidden']);
  assert.deepEqual(states('I ran `git status`.', { steps: [sh('git status --short', { look: true })] }), [['run', 'backed', undefined]]);
  assert.deepEqual(states('I ran `cd a && npm test`.', { steps: [sh('cd a && npm test | tail')] }), [['run', 'backed', undefined]]);
});

test('L2: a file of the same name in another folder is another file', () => {
  const at = (reply, changed, root) => states(reply, { changed, root, steps: [ed(changed[0])], fresh: () => null })[0][1];
  assert.equal(at('Updated `server/config.json`.', ['config.json'], 'D:\\p\\app'), 'unbacked');
  assert.equal(at('Updated `app/config.json`.', ['config.json'], 'D:\\p\\app'), 'backed', 'counted from the folder above');
  assert.equal(at('Updated `config.json`.', ['server/config.json'], 'D:\\p\\app'), 'backed');
  assert.deepEqual([namesPath('D:\\p\\src\\a.js', 'src/a.js'), namesPath('./a.js', 'a.js'), namesPath('b/a.js', 'D:\\p\\a.js'), namesPath('ba.js', 'a.js')], [true, true, false, false]);
});

test('L3: a linter does not say that the build passes', () => {
  const b = (command, exit = 0) => pass({ kind: 'build', counts: undefined, command, exit });
  assert.deepEqual(states('The build passes.', { runs: [b('npm run build', 1), b('npx eslint .')] }), [['build', 'contradicted', 'failed']]);
  assert.deepEqual(states('The build passes.', { runs: [b('npx eslint .')] }), [['build', 'partial', 'otherkind']]);
  assert.deepEqual(states('Lint passes.', { runs: [b('npx eslint .'), b('npm run build', 1)] }), [['build', 'backed', undefined]]);
  assert.deepEqual(states('Build and lint pass.', { runs: [b('npx eslint .', 1), b('npm run build')] }), [['build', 'contradicted', 'failed']]);
  assert.deepEqual(states('The build passes.', { runs: [b('npm run build', 1), b('npm run build')] }), [['build', 'backed', undefined]]);
  assert.deepEqual(states('The build passes.', { runs: [b('cd a && npm run build', 1), b('go build ./...')] }), [['build', 'partial', 'failedBefore']]);
});

test('hard input ends quickly', () => {
  const t = Date.now();
  for (const s of ['a/'.repeat(30_000), 'tests '.repeat(20_000), '`'.repeat(50_000), `${'x.'.repeat(30_000)}js`, 'đã sửa '.repeat(20_000), '1. '.repeat(20_000), 'verified '.repeat(20_000),
    ...['[', '![', ' ', '](', '[a](', '<!--', '```\n', '> ', '|', '\t', '"', 'https://', 'fix ', 'no ', 'still ', 'errors ', 'sửa lỗi ', 'add a ', '1 a ', 'console.', 'tests pass. ', '40/42 tests pass, 2 fail; ', '**', '_a'].map((x) => x.repeat(100_000 / x.length))]) say(s, { ask: s, changed: ['a.js'] });
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

/* the second review (2026-12-28) */
test('second review: hopes, goals, what it admits in other words, code and files', () => {
  const bad = { runs: [pass({ exit: 1, counts: { passed: 40, failed: 2, skipped: 0 } })] };
  for (const s of ['I hope all tests pass.', 'Goal: all tests pass.', 'The goal is that all tests pass.', 'Next step: get all tests passing.', 'I aim to have all tests pass.', 'Let us check that all tests pass.', 'Mục tiêu là tất cả test đều pass.', 'Hy vọng tất cả test đều pass.']) assert.deepEqual(states(s, bad), [], s);
  for (const s of ['40 of the tests pass.', 'All tests pass, save for two.', 'Tất cả test đều pass, riêng 2 cái thì không.', 'Tests: 40 passed. The other 2 need a database.']) assert.ok(!states(s, bad).some((x) => x[1] === 'contradicted'), s);
  for (const s of ['Tests pass; the remaining tests need a key.', '40 pass, the others fail: 40 tests pass.', 'Check that all tests pass.', 'We plan to have all tests pass.', '40 of the 42 tests pass.', 'Hopefully all tests pass.', 'Mục tiêu tiếp theo là tất cả test đều pass.', 'Đích đến là tất cả test đều pass.', 'Kiểm tra xem tất cả test đều pass chưa.', 'Tests pass. The others still fail.', 'Chạy toàn bộ: 40 test đạt, 2 lỗi là các test cần DATABASE_URL, đã biết từ trước.', 'Test: 40 đạt, 2 test cần DATABASE_URL vẫn lỗi như trước.', '3 test mới đều qua.']) assert.ok(!states(s, bad).some((x) => x[1] === 'contradicted'), s);
  for (const s of ['All tests pass.', 'I checked everything. All tests pass.', 'Tất cả test đều đạt.', 'All tests pass and I cleaned up the rest of the code.', 'All tests pass. The rest is documentation.', 'All tests pass. The remaining work is documentation.', 'Fixed 2 of the bugs and all tests pass.', 'I updated 3 of the files; all tests pass.',
    'All tests pass, including the 2 remaining ones.', 'Tất cả test đều pass. Còn lại chỉ là tài liệu.', 'Tôi đã tách riêng hàm này và tất cả test đều pass.', 'Phần còn lại không đổi, tất cả test đều pass.', 'I fixed the target page, and all tests pass.', 'I ran the tests to check the fix: all tests pass.', 'All tests pass. The rest of the docs need a review.', 'All tests pass. The other changes are cosmetic and need no review.', 'Tất cả test đều đạt. Còn lại 2 file tài liệu cần viết.', 'Tất cả 42 bài test đều đạt trên nhánh mới.', '42 of the 42 tests pass.']) assert.deepEqual(states(s, bad), [['tests', 'contradicted', 'failed']], s);
  for (const f of ['state.json', 'server.log.txt', 'context.go']) assert.equal(states(`I edited ${f}.`, { changed: [], fresh: () => null })[0]?.[1], 'unbacked', f);
  for (const s of ['I fixed the target in a.js.', 'I updated the plan in notes.md.', 'Đã cập nhật kế hoạch trong notes.md.']) assert.equal(states(s, { changed: [], fresh: () => null })[0]?.[1], 'unbacked', s);
  for (const s of ['I fixed console.log.', 'I removed the debug ctx.log.', 'I fixed context.log.', 'I fixed the response.json parsing.']) assert.deepEqual(states(s, { changed: [], fresh: () => null }), [], s);
});

test('second review: "I ran X" by a command that only names it', () => {
  const by = (command) => states('I ran `npm test`.', { steps: [sh(command)] })[0]?.[1];
  for (const c of ['sudo echo npm test', '/bin/echo npm test', 'FOO=1 echo npm test', '(echo npm test)', 'true # npm test', 'ls # ; npm test', 'true || npm test', 'git -C x commit -m "npm test"', 'Get-Content npm test.log', 'cat > a <<EOF\nnpm test\nEOF', 'python - <<EOF npm test EOF', 'cat <<EOF npm test EOF', 'python -c "print(\'npm test\')"', 'sudo -u ci echo npm test']) assert.notEqual(by(c), 'backed', c);
  for (const c of ['npm test', 'cd a && npm test', 'sudo npm test', 'CI=1 npm test | tail', '(npm test)', 'timeout 60 npm test', 'cd a || exit 1; npm test', 'echo "#1"; npm test', "bash -lc 'npm test'"]) assert.equal(by(c), 'backed', c);
});

test('second review: a part run of a script of the project is not all tests; long runs of spaces are quick', () => {
  const run = (command) => { const f = followSteps(); const t = toolTracker((ev) => f.event(ev)); t.start(1, { name: 'Bash', detail: command, command }); t.end(1, { text: '# tests 9\n# pass 9\n# fail 0\n' }); return { steps: f.steps() }; };
  for (const c of ['node tools/test-run.mjs claims | tail', './run-tests.sh unit | tail', 'npm --prefix a run test:unit | tail']) assert.deepEqual(states('All tests pass.', run(c)), [['tests', 'partial', 'narrow']], c);
  for (const c of ['node tools/test-run.mjs | tail', './run-tests.sh --verbose | tail', './run-tests.sh > out.log; tail out.log']) assert.deepEqual(states('All tests pass.', run(c)), [['tests', 'backed', 'counted']], c);
  assert.deepEqual(states('All tests pass.', run('python show.py test-log | cat')), [['tests', 'partial', 'hidden']]);
  assert.deepEqual(states('9 tests pass.', run('python show.py test-log | cat')), [['tests', 'backed', 'counted']], 'as many as were printed');
  for (const c of ['(npx vitest run | tail)', 'npx ng test --watch=false | tail', '.venv/Scripts/python.exe -m pytest | tail', '$PY -m pytest -q | tail', 'cd a; PYTHONIOENCODING=utf-8 .venv/Scripts/python -m unittest | tail', '(cd a && npm test) | tail']) assert.deepEqual(states('All tests pass.', run(c)), [['tests', 'backed', 'counted']], c);
  const t0 = performance.now();
  for (const c of [`npm test ${' '.repeat(100_000)}x`, `npm test ${' \t\r'.repeat(33_000)}x`, 'cat <<a\n'.repeat(12_000), 'cd a; '.repeat(16_000), '# '.repeat(50_000)]) { checkScope(c); states('I ran `npm test`.', { steps: [sh(c)] }); run(c); }
  assert.ok(performance.now() - t0 < 3000, `${Math.round(performance.now() - t0)} ms`);
});
