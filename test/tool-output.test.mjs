/* What a Codex step printed, changed and thought is shown and saved, within limits. */
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { runCodexTurn, runTurn } from '../src/runners.mjs';
import { toolTracker } from '../src/tool-events.mjs';
import { commandText, DIFF_MAX, keepChanges, keepOutput, OUTPUT_MAX, plainText } from '../src/tool-output.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
after(closeWarmCodex);

/* Says what says.json holds, and writes down how it was asked. */
const says = join(root, 'says.json');
const asked = join(root, 'asked.json');
const fake = join(root, 'fake.mjs');
writeFileSync(fake, `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const say = async () => {
  for (const l of JSON.parse(readFileSync(${JSON.stringify(says)}, 'utf8'))) {
    if (l.wait) await new Promise((ok) => setTimeout(ok, l.wait)); else out(l);
  }
};
if (process.argv[2] !== 'app-server') { writeFileSync(${JSON.stringify(asked)}, JSON.stringify(process.argv.slice(2))); await say(); process.exit(0); }
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start') out({ id, result: { thread: { id: 'th', path: ${JSON.stringify(fake)} }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'readOnly' } } });
  if (method === 'turn/start') { writeFileSync(${JSON.stringify(asked)}, JSON.stringify(p)); out({ id, result: { turn: { id: 'tu' } } }); say(); }
}
`);
chmodSync(fake, 0o755);
const bin = process.platform === 'win32' ? join(root, 'fake.cmd') : fake;
if (bin !== fake) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');

const note = (method, params) => ({ method, params: { threadId: 'th', turnId: 'tu', ...params } });
const item = (method, i) => note(`item/${method}`, { item: i });
const cmd = { type: 'commandExecution', id: 'c', command: '"C:\\\\W\\\\powershell.exe" -Command \'npm test\'' };
const printed = (delta) => note('item/commandExecution/outputDelta', { itemId: 'c', delta });
const end = { method: 'turn/completed', params: { threadId: 'th', turn: { id: 'tu', status: 'completed' } } };
const answer = item('completed', { type: 'agentMessage', id: 'm', text: 'ok' });

async function codex(lines, { home = root, onEvent } = {}) {
  writeFileSync(says, JSON.stringify(lines));
  const events = [];
  const result = await runTurn({
    cfg: { ...cfg, providers: { ...cfg.providers, codex: { ...cfg.providers.codex, bin, appServer: true } } },
    profile: { name: 'x', provider: 'codex', home }, settings: { extraArgs: [], sandbox: 'read-only' }, cwd: root, prompt: 'x',
    vendorSessionId: null, inject: {}, onEvent: (e) => { events.push(e); onEvent?.(e); },
  });
  return { result, events };
}

test('a running command shows what it prints; its result, the diff and the summary are saved with the reply', async () => {
  const chat = createChat(cfg, { cwd: root, title: 't' });
  const order = [];
  await sendMessage(cfg, loadChat(cfg, chat.id), 'x', { runTurn: async ({ onEvent }) => {
    const { result, events } = await codex([
      item('completed', { type: 'reasoning', id: 'r', summary: ['**Plan**', 'Run the tests'], content: ['RAW'] }),
      item('completed', { type: 'reasoning', id: 'r2', summary: [], content: ['RAW'] }),
      item('started', cmd), printed('\u001b[31mone\u001b[0m\r\n'), printed('two\n'), { wait: 400 }, printed('three\n'),
      item('completed', { ...cmd, status: 'failed', exitCode: 1, durationMs: 400, aggregatedOutput: 'one\r\ntwo\nthree\n' }),
      item('completed', { type: 'fileChange', id: 'f', status: 'completed', changes: [
        { path: 'a.txt', kind: { type: 'update', move_path: null }, diff: '@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n' }, { path: 'b.txt', kind: { type: 'add' }, diff: 'hi\n' }] }),
      answer, end], { onEvent });
    order.push(...events);
    return { ...result, vendorSessionId: 's' };
  } });
  const live = order.filter((e) => e.type === 'tool-output');
  assert.equal(live[0].text, 'one\ntwo\n'); // together, not a message for each line
  assert.ok(order.indexOf(live[0]) < order.findIndex((e) => e.type === 'tool-end'));
  assert.ok(live.every((e) => e.id === order.find((x) => x.type === 'tool').id));
  const saved = readChatTranscript(cfg, chat.id).find((e) => e.role === 'assistant').flow;
  assert.deepEqual(saved.slice(0, 3), [
    { k: 'think', text: '**Plan**\n\nRun the tests' },
    { k: 'tool', name: 'shell', detail: 'npm test', status: 'error', ms: 400, exit: 1, output: 'one\ntwo\nthree' },
    { k: 'tool', name: 'edit', detail: 'a.txt, b.txt', files: [
      { path: 'a.txt', kind: 'update', add: 1, del: 1, diff: '@@ -1,2 +1,2 @@\n one\n-two\n+TWO' },
      { path: 'b.txt', kind: 'add', add: 1, del: 0, diff: '@@ -0,0 +1,1 @@\n+hi' }] },
  ]);
  assert.ok(!JSON.stringify(order).includes('RAW'));
});

test('a command cut off keeps what it printed until then', async () => {
  const { events } = await codex([item('started', cmd), printed('so far\n'), answer, end]);
  const over = events.find((e) => e.type === 'tool-end');
  assert.equal(over.output, 'so far');
});

test('a summary of the thinking is asked for only where it is safe, and your own setting stays', async () => {
  const home = join(root, 'codex-home');
  mkdirSync(home);
  const ask = async () => { await codex([answer, end], { home }); return JSON.parse(readFileSync(asked, 'utf8')).summary; };
  const exec = async () => {
    writeFileSync(says, JSON.stringify([{ type: 'turn.completed' }]));
    await runCodexTurn({ cfg: { providers: { codex: { bin } } }, profile: { provider: 'codex', home }, settings: { extraArgs: [] }, prompt: 'x', cwd: root });
    return JSON.parse(readFileSync(asked, 'utf8')).some((a) => a.includes('model_reasoning_summary'));
  };
  writeFileSync(join(home, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'demo' }));
  assert.equal(await ask(), undefined);
  assert.equal(await exec(), false);
  writeFileSync(join(home, 'auth.json'), JSON.stringify({ tokens: { id_token: 'a.b.c' } }));
  assert.equal(await ask(), 'detailed');
  assert.equal(await exec(), true);
  writeFileSync(join(home, 'config.toml'), 'model = "x"\nmodel_reasoning_summary = "none"\n');
  assert.equal(await ask(), undefined);
  assert.equal(await exec(), false);
});

test('one turn never sends or keeps more than its limits', async () => {
  const got = [];
  const tools = toolTracker((e) => got.push(e));
  const big = 'x'.repeat(99) + '\n';
  for (let s = 0; s < 60; s += 1) {
    tools.start(s, { name: 'shell' });
    for (let i = 0; i < 1000; i += 1) tools.output(s, big);
  }
  await new Promise((ok) => setTimeout(ok, 350));
  for (let s = 0; s < 60; s += 1) tools.end(s);
  const size = (type, f) => got.filter((e) => e.type === type).reduce((n, e) => n + (e[f]?.length ?? 0), 0);
  assert.ok(size('tool-output', 'text') <= 256_000);
  assert.ok(size('tool-end', 'output') <= 128_000);
  const ends = got.filter((e) => e.type === 'tool-end');
  assert.ok(ends.every((e) => e.cut > 0), 'each says how much is missing');
  const first = ends[0];
  assert.ok(Math.abs(first.output.length + first.cut - 100_000) < 5, `${first.output.length} + ${first.cut}`);
});

test('long output keeps its beginning and end; a long diff its beginning', () => {
  const text = Array.from({ length: 5000 }, (_, i) => `line ${i} 😀`).join('\n');
  const o = keepOutput(text);
  assert.ok(o.output.length <= OUTPUT_MAX);
  assert.ok(o.output.startsWith('line 0 ') && o.output.endsWith('line 4999 😀'));
  assert.equal(o.output.length + o.cut, text.length);
  assert.ok(o.output.isWellFormed?.() ?? true);
  assert.deepEqual(keepOutput(' \n'.repeat(3)), {});
  const [f] = keepChanges([{ path: 'a', kind: { type: 'add' }, diff: 'y\n'.repeat(9000) }]);
  assert.ok(f.diff.length <= DIFF_MAX && f.cut);
  assert.equal(f.add, 9000);
  assert.deepEqual(keepChanges([{ path: 'a', kind: 'update' }]), [{ path: 'a', kind: 'update' }]); // codex exec gives no diff
  assert.equal(plainText('10%\r50%\r100%\r\n\u001b]0;title\u0007end\u0000'), '100%\nend');
});

test('a command is shown without the shell around it', () => {
  for (const [from, to] of [
    ['"C:\\\\W\\\\powershell.exe" -Command "node -e \\"x(1)\\""', 'node -e "x(1)"'], ["/bin/zsh -lc 'echo '\\''a'\\'''", "echo 'a'"],
    ['bash -lc "git status && ls"', 'git status && ls'], ['npm test', 'npm test'], ["bash -c 'a' 'b'", "bash -c 'a' 'b'"], [null, ''],
  ]) assert.equal(commandText(from), to);
});

test('what steps print does not push other steps out of the recent ones, nor count as steps', () => {
  const log = createTurnLog([], 8);
  log.add({ type: 'tool', id: '1', name: 'x' });
  for (let i = 0; i < 6; i += 1) log.add({ type: 'tool-output', id: '1', text: 'x' });
  assert.deepEqual(log.recent(1).map((e) => e.type), ['tool']);
  for (let i = 0; i < 3; i += 1) log.add({ type: 'tool-output', id: '1', text: 'x' });
  assert.equal(log.replay().find((e) => e.type === 'trimmed').count, 1);
});
