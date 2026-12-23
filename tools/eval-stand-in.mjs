/*
 * The agent CLI of an offline comparison (tools/acvx-eval.mjs without --real): it speaks Claude's stream-json,
 * needs no account and no network, and answers the same for the same task and seed.
 *
 * What is real in such a run is the text ACVX sends: it is counted as the message's input tokens. What
 * is made up is the agent: it knows each task's right answer, never does one task in eight, and in a team needs a
 * second round for one in four. That depends on the task alone, not on the mode, so no mode looks better
 * than another by it. Nothing it does says how a model would do.
 */
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { estimateTokens } from '../src/notes.mjs';

import { TASKS } from './eval-tasks.mjs';

export const VERSION = '0.0.0 (ACVX stand-in)';
const MISSING = 'CÒN THIẾU';

/** The message that asks for the result. Two tasks may end with the same one: then they are done, or not, alike. */
const last = (task) => task.then?.at(-1) ?? task.prompt;

/** 'fail': never done; 'again': a team's first try is not enough; 'ok'. */
export function fate(task, seed) {
  const n = createHash('sha256').update(`${seed} ${last(task)}`).digest()[0] % 8;
  return n === 0 ? 'fail' : n < 3 ? 'again' : 'ok';
}

/** Puts a `claude` into <dir> that is this stand-in. Returns the folder to put in front of PATH. */
export function installStandIn(dir, seed) {
  mkdirSync(join(dir, 'sessions'), { recursive: true });
  const text = `#!/usr/bin/env node\nimport { answerAsClaude } from ${JSON.stringify(import.meta.url)};\nanswerAsClaude(${JSON.stringify({ dir, seed })});\n`;
  if (process.platform === 'win32') {
    writeFileSync(join(dir, 'claude.mjs'), text);
    writeFileSync(join(dir, 'claude.cmd'), '@ECHO off\r\nSET dp0=%~dp0\r\nnode "%dp0%\\claude.mjs" %*\r\n');
  } else {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    writeFileSync(join(dir, 'claude'), text);
    chmodSync(join(dir, 'claude'), 0o755);
  }
  return dir;
}

const flat = (text) => text.replaceAll('\r\n', '\n');
const block = (value) => `\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;

/** What it does with one message in the folder it runs in: { text, wrote, task }. `before`: the task its session was on. */
export function act(text, seed, cwd = process.cwd(), before = '') {
  const task = TASKS.find((t) => text.includes(last(t))) ?? (text.includes(MISSING) ? TASKS.find((t) => t.id === before) : undefined);
  const how = task ? fate(task, seed) : 'ok';
  const files = Object.keys(task?.solution ?? {});
  const write = (names) => names.map((name) => {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), task.solution[name]);
    return task.solution[name];
  }).join('\n');

  if (text.includes('Bạn là agent LẬP KẾ HOẠCH')) {
    const role = /Vai làm việc có thể giao:\n- (\S+) \(/.exec(text)?.[1];
    // files that do not touch each other go to two workers, as a planner is asked to
    const parts = files.length > 1 ? [files.slice(0, 1), files.slice(1)] : [files];
    return { wrote: '', text: block({ summary: 'Kế hoạch giả', tasks: parts.map((p, i) => ({ id: `t${i + 1}`, title: `Phần ${i + 1}`, role, kind: 'bugfix', detail: 'Làm phần được giao.', files: p, after: [] })) }) };
  }
  if (text.includes('Bạn là agent REVIEW')) {
    const left = files.filter((name) => { try { return flat(readFileSync(join(cwd, name), 'utf8')) !== flat(task.solution[name]); } catch { return true; } });
    const first = files[0];
    return { wrote: '', text: block({ ok: !left.length, summary: 'Review giả', fixes: left.map((name) => ({ task: name === first ? 't1' : 't2', detail: `${MISSING}: ${name}` })), suggestions: [] }) };
  }
  if (!task || how === 'fail') return { text: 'xong', wrote: '', task: task?.id };
  const given = /TASK CỦA BẠN: [^\n]*\n[\s\S]*?\nFile dự kiến: ([^\n]+)/.exec(text)?.[1];
  const inTeam = text.includes('[acm · nhóm agent]') || text.includes(MISSING);
  if (inTeam && how === 'again' && !text.includes(MISSING)) return { text: 'xong', wrote: '', task: task.id };
  const asked = text.includes(MISSING) ? files.filter((name) => text.includes(`${MISSING}: ${name}`)) : given ? files.filter((name) => given.split(', ').includes(name)) : files;
  return { text: 'xong', wrote: write(asked), task: task.id };
}

export function answerAsClaude({ dir, seed }) {
  const args = process.argv.slice(2);
  if (args.includes('--version')) { console.log(VERSION); return; }
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const stream = value('--input-format') === 'stream-json';
  const id = value('--resume') ?? randomUUID();
  const kept = join(dir, 'sessions', `${id}.json`); // how much this conversation holds by now, and what it was about
  let begun = false;
  const answer = (text, message) => {
    const { held, task } = existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : { held: 0, task: '' };
    const said = act(text, seed, process.cwd(), task);
    const input = estimateTokens(text);
    const output = estimateTokens(said.text) + estimateTokens(said.wrote);
    writeFileSync(kept, JSON.stringify({ held: held + input + output, task: said.task ?? task }));
    if (!begun) out({ type: 'system', subtype: 'init', session_id: id });
    begun = true;
    if (message?.uuid) out({ type: 'user', isReplay: true, uuid: message.uuid, message: message.message });
    out({ type: 'assistant', session_id: id, message: { content: [{ type: 'text', text: said.text }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: said.text, session_id: id, usage: { input_tokens: input, cache_read_input_tokens: held, output_tokens: output } });
  };
  const words = (content) => (typeof content === 'string' ? content : content.map((c) => c.text ?? '').join(''));
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    if (!stream) return;
    for (let i; (i = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
      const o = line.trim() && JSON.parse(line);
      if (o?.type === 'user') answer(words(o.message.content), o);
      else if (o?.type === 'control_request') out({ type: 'control_response', response: { subtype: 'success', request_id: o.request_id, response: {} } });
    }
  });
  process.stdin.on('end', () => { if (!stream) answer(buffer); process.exitCode = 0; });
}
