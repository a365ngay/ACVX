// T5: a command line that only reads is not a step "in doubt" after a turn is cut off, so ACVX does
// not stop to ask about it. Anything it cannot be sure of still counts as able to change something.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { isReadStep, readOnlyCommand, resumeDecision, stepTracker } from '../src/step-ledger.mjs';
import { codexStep, toolTracker } from '../src/tool-events.mjs';

const LOOKS = ['git status', 'git diff --stat', 'git -C repo log --oneline -5', 'git branch --show-current', 'git remote -v',
  'rg -n foo src', 'cat a.txt | head -20', 'ls -la && pwd', 'sed -n 1,40p x.mjs', 'find . -name "*.js"', 'grep -c x f; wc -l f',
  'Get-Content a.txt', 'Get-ChildItem src | Select-String foo', 'jq .version package.json',
  'git status 2>/dev/null', 'rg "a|b" src 2>&1 | head', "awk '{print $1}' f", "sed -n '/a/,/b/p' f", 'date +%F', 'git config --get user.name'];
const CHANGES = ['rm -rf x', 'echo hi > f', 'cat a >> b', 'npm test', 'git commit -m x', 'git push', 'git branch -D foo',
  'git remote add x y', 'git config user.name x', 'git -c core.pager=rm log', 'sed -i s/a/b/ f', "sed -n 'w out' f",
  'find . -delete', 'find . -exec rm {} ;', 'ls $(rm x)', 'cat `rm x`', 'python x.py', 'sort -o out in', 'tail -f log &',
  'awk \'{system("rm x")}\' f', 'cat x | tee y', 'cat <<EOF', 'migrate --apply', 'git status…', 'ls\nrm x', 'Get-Content a | Set-Content b',
  `cat ${'a'.repeat(2000)}`, '',
  // looks like a look: a second command on the next line, or hidden in an argument
  'cat a\nrm b', 'echo (Remove-Item x)', 'dir | sort { Remove-Item $_ }', 'dir | where { rm x }', "sed -n '1w out' f", "sed -n '1e rm x' f", 'sed -n -i p f',
  'rg --pre ./run.sh x', 'git remote -v remove origin', 'git diff --ext-diff', 'git grep -Oless x', 'git config --get x --unset', 'tree -o out', 'date -s 10:00',
  'find "x| cat " -delete', "echo ' | rm x '", 'cat "a\\" | rm x "', "awk -f run.awk f", "awk '{print | \"rm x\"}' f", 'cat "a', 'git show --output=x', 'cat x 2> err'];

test('a command line counts as read-only only when every part of it only looks', () => {
  for (const c of LOOKS) assert.equal(readOnlyCommand(c), true, c);
  for (const c of CHANGES) assert.equal(readOnlyCommand(c), false, c);
});

test('only shell tools are judged by their command; other tools keep their name rule', () => {
  assert.equal(isReadStep('shell', 'git status'), true);
  assert.equal(isReadStep('Bash', 'rg foo'), true);
  assert.equal(isReadStep('PowerShell', 'Get-Content a.txt'), true);
  assert.equal(isReadStep('Bash', 'npm install'), false);
  assert.equal(isReadStep('Bash'), false, 'no command known: not sure');
  assert.equal(isReadStep('Edit', 'cat x'), false);
  assert.equal(isReadStep('Read'), true);
});

test('a turn cut off in a read-only command goes on by itself; in any other command it asks', () => {
  const look = stepTracker();
  look.event({ type: 'tool', id: '1', name: 'shell', detail: 'git diff --stat', look: true });
  assert.deepEqual(look.open(), []);
  assert.equal(resumeDecision({ phase: 'run', open: look.open() }), null);
  const act = stepTracker();
  act.event({ type: 'tool', id: '1', name: 'shell', detail: 'npm run migrate' });
  assert.equal(act.open().length, 1);
  assert.equal(resumeDecision({ phase: 'run', open: act.open() }), 'step');
});

test('a step is judged on its whole command, not on the line that is shown', () => {
  const judged = (name, command, shown) => {
    const events = [];
    const tools = toolTracker((e) => events.push(e));
    if (shown === undefined) codexStep(tools, { type: 'commandExecution', id: 'a', command }, false);
    else tools.start('a', { name, command, detail: shown });
    const t = stepTracker();
    t.event(events[0]);
    return t.open().length ? 'asks' : 'goes on';
  };
  assert.equal(judged('Bash', 'git status', 'git status'), 'goes on');
  assert.equal(judged('Bash', 'cat a\nrm b', 'cat a rm b'), 'asks', 'the second line is lost in what is shown');
  assert.equal(judged('shell', `cat ${'a '.repeat(150)}; rm b`), 'asks', 'the end is cut off in what is shown');
  assert.equal(judged('shell', 'git diff --stat'), 'goes on');
  const t = stepTracker();
  t.event({ type: 'tool', id: '1', name: 'Bash', detail: 'git status' });
  assert.equal(t.open().length, 1, 'only what is shown is known: not sure');
});

/* ---------------- A01: only what is proven to read ---------------- */

// each of these passed for a look, or hides an option or a script that writes or runs something
const HIDDEN = [
  "sed -ne '1p' -e 'w copy.txt' input.txt", "sed -n 1p -e 'w copy.txt' input.txt", "sed -n -e 1p -e 'w copy.txt' input.txt", "sed -n '1p;w copy.txt' input.txt",
  "sed -nE '1p' -e 'w copy.txt' input.txt", 'sed -ne 1p -e 1e input.txt', "sed -n 1p input.txt -i", "sed -n --expression='w copy.txt' input.txt", "sed -n --expr='w copy.txt' input.txt", "sed -nE 1p -f run.sed input.txt", "sed -n \"$P\" input.txt", "sed -n \"1,$p\" input.txt",
  'sort input.txt -ocopy.txt', 'sort -uo copy.txt input.txt', 'sort --outp=copy.txt input.txt', 'sort --compress-prog=./run.sh input.txt', 'sort \\-o copy.txt input.txt', 'sort input.txt /O copy.txt', 'sort $OPTS input.txt',
  'git diff --outp=copy.txt HEAD', 'git log --outp=copy.txt', 'git diff --ext-dif', 'git diff --textcon', 'git grep -nO./run.sh one', 'git grep --open-files=./run.sh one', 'git grep --open one', 'git cat-file --filter HEAD:input.txt', 'git log $OPTS',
  "awk -ocopy.txt '{print}' input.txt", "awk -dcopy.txt '{print}' input.txt", "awk --dump-variables=copy.txt '{print}' input.txt", "awk --prof=copy.txt '{print}' input.txt", "awk 'BEGIN{f=\"system\"; @f(\"touch copy.txt\")}'", "awk --source 'BEGIN{}' input.txt",
  'find . -name input.txt -\\delete', "find . -name input.txt $'-delete'", 'find . $OPTS', 'find * -name x', 'file -bC', 'file --compil', 'tree -ao copy.txt', 'tree -R -L 1', 'tree --outp copy.txt', 'rg --pr\\e ./run.sh one', 'date --set=10:00',
  'cat ^"a|rm x^"', 'cat "a\u201d ; rm x ; "b"', 'cat \u201ca\u201d', 'cat \u00010\u0001 "x"', 'jq -i . a.json',
];
const PLAIN = ['sed -n -e 1p input.txt', "sed -nE '/one/p' input.txt", "sed -ne '1,2p' input.txt", 'sed -n "1p;2p" input.txt', 'sort -t, -k2,2n input.txt', 'sort -rnu input.txt', 'sort --reverse input.txt', "awk -F, -v n=2 '{print $1}' input.txt",
  'git log --oneline -n 5 -- input.txt', 'git diff --stat --text HEAD', 'git grep -n one', 'git ls-files --others', 'git cat-file -p HEAD', 'find . -type f -name "*.txt"', 'file -b input.txt', 'tree -a -L 2', 'cat "$F"', 'ls $DIR', 'Get-Content C:\\src\\a.txt', 'rg one src\\web', 'date -u +%F'];

test('A01-01: an option, a second script or an unusual quote that writes is never read-only; plain looks still are', () => {
  for (const c of HIDDEN) assert.equal(readOnlyCommand(c), false, c);
  for (const c of PLAIN) assert.equal(readOnlyCommand(c), true, c);
});

test('A01-01: a long number in a sed script is judged at once', () => {
  const t = Date.now();
  assert.equal(readOnlyCommand(`sed -n ${'1'.repeat(1500)}x f`), false);
  assert.equal(readOnlyCommand(`sed -n ${'/a/'.repeat(500)}x f`), false);
  assert.ok(Date.now() - t < 500, `${Date.now() - t} ms`);
});

/** bash as an agent would use it: the one in PATH, on Windows the one that comes with Git. */
function bash() {
  if (process.platform !== 'win32') return ['/bin/bash', '/usr/bin/bash'].find(existsSync) ?? null;
  try { return [resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../usr/bin/bash.exe')].find(existsSync) ?? null; } catch { return null; }
}

test('A01-01: run for real: whatever writes a file is not read-only, whatever is read-only changes nothing', { timeout: 120_000 }, async (t) => {
  const sh = bash();
  if (!sh) return t.skip('no bash here');
  const base = mkdtempSync(join(tmpdir(), 'acm-looks-'));
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd });
  const look = (dir) => readdirSync(dir).filter((n) => n !== '.git').sort().map((n) => `${n}:${readFileSync(join(dir, n), 'utf8')}`).join('\n');
  try {
    // one after the other in each lane, some lanes at once: a new bash takes a while on Windows
    const todo = [...HIDDEN, ...PLAIN, ...LOOKS.filter((c) => !/^(Get-|jq|rg|git -C|git remote)/.test(c))].filter((c) => !/[\u0001\u201c\u201d^]|^(Get-|jq|rg|tree)/.test(c));
    const wrote = new Set();
    await Promise.all([0, 1, 2, 3].map(async (lane) => {
      for (let i = lane; i < todo.length; i += 4) {
        const dir = join(base, String(i));
        mkdirSync(dir);
        writeFileSync(join(dir, 'input.txt'), 'one\ntwo\n');
        writeFileSync(join(dir, 'run.sed'), 'w copy.txt\n');
        if (todo[i].startsWith('git')) { git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'a'); writeFileSync(join(dir, 'input.txt'), 'one\nthree\n'); }
        const before = look(dir);
        await new Promise((ok) => execFile(sh, ['-c', `PATH=/usr/bin:$PATH; ${todo[i]}`], { cwd: dir, timeout: 20_000, windowsHide: true }, ok).stdin?.end());
        if (look(dir) !== before) wrote.add(todo[i]);
      }
    }));
    for (const c of wrote) assert.equal(readOnlyCommand(c), false, `it wrote, so it is not read-only: ${c}`);
    assert.ok(wrote.has(HIDDEN[0]), 'the reviewed command really writes its file here');
    t.diagnostic(`${todo.length} commands run, ${wrote.size} wrote: ${[...wrote].join(' | ')}`);
  } finally { rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
});

test('A01-03: a step that failed may have done half of it: asked about, unless the agent went on after it or it only tests', () => {
  const follow = (...steps) => {
    const t = stepTracker();
    const tools = toolTracker((e) => t.event(e));
    for (const [id, command, status] of steps) { tools.start(id, { name: 'Bash', command, detail: command }); if (status) tools.end(id, { status }); }
    return { asks: resumeDecision({ open: t.open() }), names: t.open().length, done: t.done().map((s) => s.status) };
  };
  assert.equal(follow(['1', 'migrate --apply', 'error']).asks, 'step', 'it may have applied a part');
  assert.equal(follow(['1', 'migrate --apply', 'error'], ['2', 'cat log.txt', 'ok']).asks, null, 'the agent saw it fail and went on');
  assert.deepEqual(follow(['1', 'migrate --apply', 'error'], ['2', 'cat log.txt', 'ok']).done, ['error'], 'and whoever goes on hears that it failed');
  assert.equal(follow(['1', 'npm test', 'error']).asks, null, 'a red test changes nothing');
  assert.equal(follow(['1', 'cd api && npm test', 'error']).asks, null);
  assert.equal(follow(['1', 'migrate --apply && npm test', 'error']).asks, 'step', 'the test is not all it ran');
  for (const c of ['npm test & node deploy.js', 'node send.js & npm test', 'make test deploy', 'make check push-image', './gradlew test publish', './gradlew :app:test :app:publishToMavenLocal', 'mvn clean verify deploy', 'npm run build:deploy', 'npm run test-and-release',
    'npm test $(node deploy.js)', 'npm test `node deploy.js`', 'cd $(node deploy.js) && npm test', 'pytest <(node deploy.js)', 'dotnet build -t:Publish']) assert.equal(follow(['1', c, 'error']).asks, 'step', c);
  for (const c of ['npm run test:unit -- src/deploy.test.js', 'CI=1 npx jest deploy', 'make test V=1', 'make check', './gradlew clean test --info', 'mvn -q clean verify -DskipITs', 'pytest tests/test_release.py 2>&1', 'npm run build:prod', 'dotnet test -c Release', 'cd "$HOME/app" && npm test', "bash -lc 'cd app && npm test'"]) assert.equal(follow(['1', c, 'error']).asks, null, c);
  assert.equal(follow(['1', 'git status', 'error']).asks, null, 'a look that failed is still a look');
  assert.equal(follow(['1', 'npm publish', 'refused']).asks, null, 'it never ran');
  // two steps at once: the second started before the first failed, so nobody has read the failure yet
  const t = stepTracker();
  t.event({ type: 'tool', id: 'a', name: 'Bash' });
  t.event({ type: 'tool', id: 'b', name: 'Bash' });
  t.event({ type: 'tool-end', id: 'a', status: 'error' });
  t.event({ type: 'tool-end', id: 'b', status: 'ok' });
  assert.equal(t.open().length, 1);
  // a helper agent starting something says nothing about a step of the main one
  t.event({ type: 'tool', id: 'c', name: 'Read', sub: true });
  assert.equal(t.open().length, 1);
  t.event({ type: 'tool', id: 'd', name: 'Read' });
  assert.equal(t.open().length, 0);
});
