// T5: a command line that only reads is not a step "in doubt" after a turn is cut off, so ACVX does
// not stop to ask about it. Anything it cannot be sure of still counts as able to change something.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { isReadStep, readOnlyCommand, resumeDecision, stepNames, stepTracker } from '../src/step-ledger.mjs';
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
  // F01: $null is nothing in PowerShell only; to bash it is a variable, and here it names a file
  'echo hello >$null', 'cat input.txt > $null', 'cat input.txt missing.txt 2>$null', 'cat input.txt missing.txt 2> $null',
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
    const todo = [...HIDDEN, ...PLAIN, ...LOOKS.filter((c) => !/^(Get-|jq|rg|git -C|git remote)/.test(c))].filter((c) => !/[\u0001\u201c\u201d^]|^(Get-|jq|rg|tree)/.test(c))
      // never for real: whoever may do so (an administrator, a CI computer) would set the clock of the whole computer
      .filter((c) => !/^date .*-s/.test(c));
    assert.ok(HIDDEN.includes('date --set=10:00') && !todo.some((c) => /^date .*(-s|set)/.test(c)));
    const wrote = new Set();
    await Promise.all([0, 1, 2, 3].map(async (lane) => {
      for (let i = lane; i < todo.length; i += 4) {
        const dir = join(base, String(i));
        mkdirSync(dir);
        writeFileSync(join(dir, 'input.txt'), 'one\ntwo\n');
        writeFileSync(join(dir, 'run.sed'), 'w copy.txt\n');
        if (todo[i].startsWith('git')) { git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'a'); writeFileSync(join(dir, 'input.txt'), 'one\nthree\n'); }
        const before = look(dir);
        await new Promise((ok) => execFile(sh, ['-c', `PATH=/usr/bin:$PATH; ${todo[i]}`], { cwd: dir, env: { ...process.env, null: 'copy.txt' }, timeout: 20_000, windowsHide: true }, ok).stdin?.end());
        if (look(dir) !== before) wrote.add(todo[i]);
      }
    }));
    for (const c of wrote) assert.equal(readOnlyCommand(c), false, `it wrote, so it is not read-only: ${c}`);
    for (const c of [HIDDEN[0], 'echo hello >$null', 'cat input.txt missing.txt 2>$null']) assert.ok(wrote.has(c), `the reviewed command really writes its file here: ${c}`);
    t.diagnostic(`${todo.length} commands run, ${wrote.size} wrote: ${[...wrote].join(' | ')}`);
  } finally { rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
});

test('F01: output into $null is thrown away only where the CLI says it is PowerShell', () => {
  const looks = (name, command, shell) => isReadStep(name, command, shell);
  assert.equal(looks('PowerShell', 'Get-Content a.txt 2>$null'), true);
  assert.equal(looks('PowerShell', 'Get-Content a.txt > $NULL'), true);
  assert.equal(looks('PowerShell', 'Get-Content a.txt > $nul'), false);
  for (const name of ['Bash', 'shell', 'run_shell_command', 'exec_command']) assert.equal(looks(name, 'Get-Content a.txt 2>$null'), false, `${name}: may be any shell`);
  // Codex names the shell in the command itself
  const seen = (command) => { const out = []; codexStep(toolTracker((e) => out.push(e)), { type: 'commandExecution', id: 'a', command }, false); return Boolean(out[0].look); };
  assert.equal(seen('"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "Get-Content a.txt 2>$null"'), true);
  assert.equal(seen('bash -lc "cat a.txt 2>$null"'), false);
  assert.equal(seen('cat a.txt 2>$null'), false);
  assert.equal(seen('bash -lc "cat a.txt 2>/dev/null"'), true);
});

/** Steps as a CLI reports them: [id, name, command or file, status]; a step with no status goes on running. */
function follow(steps, options) {
  const t = stepTracker(options);
  const tools = toolTracker((e) => t.event(e));
  for (const [id, name, what, status, more] of steps) {
    const shell = /^(Bash|PowerShell)$/.test(name);
    tools.start(id, { name, detail: what, ...(shell ? { command: what } : {}), ...more });
    if (status) tools.end(id, { status });
  }
  return { asks: resumeDecision({ open: t.open() }), open: t.open().map((s) => s.detail), done: t.done().map((s) => s.status) };
}

test('F03: a step that failed stays in doubt, whatever the agent does next, until something tells about that very step', () => {
  assert.equal(follow([['1', 'Bash', 'migrate --apply', 'error']]).asks, 'step', 'it may have applied a part');
  // the agent read a log and went on: that does not tell what the step did (this used to count as settled)
  const read = follow([['1', 'Bash', 'migrate --apply', 'error'], ['2', 'Bash', 'cat log.txt', 'ok'], ['3', 'Read', 'log.txt', 'ok'], ['4', 'Bash', 'npm run build', 'ok']]);
  assert.deepEqual([read.asks, read.open], ['step', ['migrate --apply']]);
  assert.deepEqual(read.done, ['error', 'ok'], 'and whoever goes on hears what ended');
  // the same command, started after it, went well: it is done now
  assert.equal(follow([['1', 'Bash', 'migrate --apply', 'error'], ['2', 'Bash', 'migrate --apply 2>&1', 'ok']]).asks, null);
  assert.equal(follow([['1', 'Bash', 'migrate --apply', 'error'], ['2', 'Bash', 'migrate --apply --dry-run', 'ok']]).asks, 'step', 'not the same command');
  assert.equal(follow([['1', 'Bash', 'migrate --apply', 'error'], ['2', 'PowerShell', 'migrate --apply', 'ok']]).asks, 'step', 'not the same shell');
  assert.equal(follow([['1', 'Bash', 'migrate --apply', 'error'], ['2', 'Bash', 'migrate --apply', 'error']]).open.length, 2, 'it failed again: two of them');
  assert.equal(follow([['1', 'Bash', 'git status', 'error']]).asks, null, 'a look that failed is still a look');
  assert.equal(follow([['1', 'Bash', 'npm publish', 'refused']]).asks, null, 'it never ran');
  assert.deepEqual(follow([['1', 'Bash', 'npm publish', 'refused']]).done, ['refused']);
});

test('F03: two steps in doubt are two, one settled leaves the other; one that began before the failure tells nothing of it', () => {
  const two = [['1', 'Bash', 'migrate --apply', 'error'], ['2', 'Bash', 'deploy --all', 'error']];
  assert.deepEqual(follow(two).open, ['migrate --apply', 'deploy --all']);
  assert.deepEqual(follow([...two, ['3', 'Bash', 'deploy --all', 'ok']]).open, ['migrate --apply']);
  assert.deepEqual(stepNames([{ name: 'Bash' }, { name: 'Edit' }, { name: 'Bash' }]), ['Bash ×2', 'Edit'], 'the card tells how many');
  assert.deepEqual(stepNames(stepNames([{ name: 'Bash' }, { name: 'Bash' }])), ['Bash ×2'], 'read back from disk');
  const t = stepTracker();
  const tools = toolTracker((e) => t.event(e));
  tools.start('a', { name: 'Bash', command: 'deploy --all' });
  tools.start('b', { name: 'Bash', command: 'deploy --all' });
  tools.end('a', { status: 'error' });
  tools.end('b', { status: 'ok' });
  assert.equal(t.open().length, 1, 'both ran at once');
  // the same in another part of a team is another step
  const team = stepTracker();
  for (const [task, id, status] of [['t1', '1', 'error'], ['t2', '2', 'ok']]) { team.event({ type: 'tool', id, task, name: 'Bash', mark: 'm' }); team.event({ type: 'tool-end', id, task, status }); }
  assert.equal(team.open().length, 1);
});

test('F03: an edit that failed is settled by an edit of that file that went well since, not by reading it, another file or a helper agent', () => {
  const failed = ['1', 'Edit', 'src/a.js', 'error'];
  assert.equal(follow([failed]).asks, 'step');
  // review 2: that the agent read the file tells nothing of what the edit did (this used to count as settled)
  assert.deepEqual([follow([failed, ['2', 'Read', 'src/a.js', 'ok']]).asks, follow([failed, ['2', 'Read', 'src/a.js', 'ok']]).open], ['step', ['src/a.js']]);
  assert.equal(follow([failed, ['2', 'Read', 'src/a.js', 'ok'], ['3', 'Bash', 'npm run build', 'ok']]).asks, 'step', 'nor that it went on');
  assert.equal(follow([failed, ['2', 'Edit', 'src/a.js', 'ok']]).asks, null);
  assert.equal(follow([failed, ['2', 'Read', 'src/a.js', 'ok'], ['3', 'Edit', 'src/a.js', 'ok']]).asks, null, 'read, then edited: the edit says it');
  assert.equal(follow([failed, ['2', 'Edit', 'src/a.js', 'error']]).open.length, 2, 'it failed again: two of them');
  assert.equal(follow([failed, ['2', 'Edit', 'src/a.js', 'ok', { sub: true }]]).asks, 'step', 'a helper agent edited it, not this one');
  assert.equal(follow([failed, ['2', 'Read', 'src/a.js', 'error']]).asks, 'step', 'it could not be read');
  assert.equal(follow([failed, ['2', 'Read', 'src/a.js']]).asks, 'step', 'not read yet');
  assert.equal(follow([failed, ['2', 'Read', 'src/b.js', 'ok']]).asks, 'step');
  assert.equal(follow([failed, ['2', 'Read', 'src/a.js', 'ok', { sub: true }]]).asks, 'step', 'a helper agent read it, not this one');
  assert.equal(follow([['1', 'Bash', 'node fill.js src/a.js', 'error'], ['2', 'Read', 'src/a.js', 'ok']]).asks, 'step', 'a command may have done more than one file tells');
});

test('F02: the name of a test or a build says nothing about what it does; only a check you set to repeat may be run again', () => {
  for (const c of ['npm test', 'node --test > result.txt', 'npm test > result.txt', 'cd . > result.txt', 'npm run build', 'pytest -q', 'cd api && npm test', 'npx tsc --noEmit', 'make test deploy']) {
    assert.equal(follow([['1', 'Bash', c, 'error']]).asks, 'step', c);
    assert.equal(follow([['1', 'Bash', c, 'error'], ['2', 'Bash', c, 'ok']]).asks, null, `${c}: went well since`);
  }
  // still told apart as a test or a build, for what is shown and judged
  const kinds = []; const tools = toolTracker((e) => { if (e.type === 'tool') kinds.push(e.check?.kind ?? null); });
  for (const c of ['npm test > result.txt', 'npm run build', 'deploy --all']) tools.start(c, { name: 'Bash', command: c });
  assert.deepEqual(kinds, ['tests', 'build', null]);
  // the command of the project's own check, set to run by itself after each turn
  const again = { again: 'npm test' };
  assert.equal(follow([['1', 'Bash', 'npm test', 'error']], again).asks, null);
  assert.equal(follow([['1', 'Bash', 'npm test 2>&1', 'error']], again).asks, null);
  assert.equal(follow([['1', 'Bash', 'npm test > result.txt', 'error']], again).asks, 'step', 'not that command');
  assert.equal(follow([['1', 'Bash', 'npm test']], again).asks, 'step', 'no result: it may still be running');
});
