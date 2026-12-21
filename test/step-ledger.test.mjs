// T5: a command line that only reads is not a step "in doubt" after a turn is cut off, so ACVX does
// not stop to ask about it. Anything it cannot be sure of still counts as able to change something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isReadStep, readOnlyCommand, resumeDecision, stepTracker } from '../src/step-ledger.mjs';

const LOOKS = ['git status', 'git diff --stat', 'git -C repo log --oneline -5', 'git branch --show-current', 'git remote -v',
  'rg -n foo src', 'cat a.txt | head -20', 'ls -la && pwd', 'sed -n 1,40p x.mjs', 'find . -name "*.js"', 'grep -c x f; wc -l f',
  'Get-Content a.txt', 'Get-ChildItem src | Select-String foo', 'jq .version package.json'];
const CHANGES = ['rm -rf x', 'echo hi > f', 'cat a >> b', 'npm test', 'git commit -m x', 'git push', 'git branch -D foo',
  'git remote add x y', 'git config user.name x', 'git -c core.pager=rm log', 'sed -i s/a/b/ f', "sed -n 'w out' f",
  'find . -delete', 'find . -exec rm {} ;', 'ls $(rm x)', 'cat `rm x`', 'python x.py', 'sort -o out in', 'tail -f log &',
  'awk \'{system("rm x")}\' f', 'cat x | tee y', 'cat <<EOF', 'migrate --apply', 'git status…', 'ls\nrm x', 'Get-Content a | Set-Content b',
  `cat ${'a'.repeat(400)}`, ''];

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
  look.event({ type: 'tool', id: '1', name: 'shell', detail: 'git diff --stat' });
  assert.deepEqual(look.open(), []);
  assert.equal(resumeDecision({ phase: 'run', open: look.open() }), null);
  const act = stepTracker();
  act.event({ type: 'tool', id: '1', name: 'shell', detail: 'npm run migrate' });
  assert.equal(act.open().length, 1);
  assert.equal(resumeDecision({ phase: 'run', open: act.open() }), 'step');
});
