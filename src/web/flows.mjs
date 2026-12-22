/*
 * Runs workflows (../workflow.mjs) in chats: a step is an ordinary turn, with the step's permission,
 * or the project's check command. When one is over the next one starts, or the run waits for you.
 *
 * Where a run is stands in its own small file beside the chat (the running turn saves its own copy
 * of the chat and would undo a change made there meanwhile). A step that was under way when ACVX
 * closed is never started again by itself from here: the turn goes on, or asks, as any cut-off turn
 * does (recover.mjs), and carries its step and permission along.
 */
import { readdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

import { chatPaths, loadChat, saveChat } from '../chats.mjs';
import { readJson, writeJsonAtomic } from '../fsx.mjs';
import { titleFrom } from '../orchestrator.mjs';
import { projectCheck } from '../projects.mjs';
import { judgeRun } from '../verify.mjs';
import { backToStep, beginRun, endRun, goOn, isOpen, listWorkflows, skipStep, stepMessage, stepOver } from '../workflow.mjs';
import { WHYS } from './public/verdict.js';

/** `start(chatId, { text, flow })` sends a step as a turn; `resume(chatId)` goes on with a cut-off one. */
export function createFlows({ cfg, running, start, resume, checks }) {
  const checking = new Set(); // chats whose step is the project's check

  const file = (chatId) => chatPaths(cfg(), chatId).flow;
  function read(chatId) {
    try { const r = readJson(file(chatId)); return r?.steps?.length ? r : null; } catch { return null; }
  }
  function save(chatId, run) {
    const now = { ...run, since: Date.now() };
    writeJsonAtomic(file(chatId), now);
    return now;
  }
  const tagOf = (run) => ({ run: run.id, step: run.at, permission: run.steps[run.at].permission });

  /** The next step starts, unless the chat is busy: then once it is not. */
  function kick(chatId) {
    const run = read(chatId);
    if (run?.state !== 'running' || running.has(chatId) || checking.has(chatId)) return false;
    if (run.steps[run.at].kind === 'check') { check(chatId, run); return true; }
    try {
      if (start(chatId, { text: stepMessage(run), flow: tagOf(run) })) return true;
      save(chatId, stepOver(run, 'failed'));
    } catch (e) { save(chatId, stepOver(run, 'failed', e.message)); }
    return false;
  }

  async function check(chatId, run) {
    checking.add(chatId);
    let end;
    try {
      const c = cfg();
      const chat = loadChat(c, chatId);
      const cp = chat.checkpoints?.at(-1);
      const mine = cp && Date.parse(cp.at) >= run.startedAt && !cp.undone;
      if (!mine && run.blind) end = ['check', 'Không ghi lại được thay đổi của các bước trước nên không biết cần kiểm tra gì'];
      else if (!mine) end = ['nothing'];
      else if (!projectCheck(c, chat.cwd)) end = ['nocheck'];
      else {
        const got = judgeRun(await checks.start(chatId, cp.id).done);
        // a check that only builds, or leaves some tests out, is what this project calls its check
        end = got.state === 'passed' || got.state === 'partial' ? ['ok'] : ['check', got.why ? WHYS[got.why] : ''];
      }
    } catch (e) { end = ['check', e.message]; }
    checking.delete(chatId);
    settle(chatId, run, end[0], end[1]);
  }

  /** What was started for `run` is over; what became of the run meanwhile (ended, another one) counts. */
  function settle(chatId, { id, at }, outcome, note = '', more = {}) {
    try {
      const run = read(chatId);
      if (run?.id === id && run.at === at && run.state === 'running') save(chatId, stepOver({ ...run, ...more }, outcome, note));
    } catch { /* cannot be written, or the chat is gone: it stays where it was, and nothing starts */ return; }
    kick(chatId);
  }

  return {
    view: read,
    kick,
    list: (lang) => listWorkflows(cfg(), lang),

    begin(chatId, { id, input, lang }) {
      if (isOpen(read(chatId))) throw Object.assign(new Error('Chat này đang có một quy trình chưa xong'), { status: 409 });
      const w = listWorkflows(cfg(), lang).find((x) => x.id === id);
      if (!w) throw Object.assign(new Error('Không còn quy trình này'), { status: 404 });
      const run = save(chatId, beginRun(w, input, { lang }));
      const chat = loadChat(cfg(), chatId);
      if (!chat.title && !running.has(chatId)) { // by what it is for, not by the words of the first step
        chat.title = titleFrom(`${run.name}${run.input ? `: ${run.input}` : ''}`);
        saveChat(cfg(), chat);
      }
      kick(chatId);
      return read(chatId) ?? run;
    },

    /** You: go on (or do the step again), leave the step out, end it, put the finished card away. */
    act(chatId, what) {
      const run = read(chatId);
      if (!run) throw Object.assign(new Error('Chat này không có quy trình'), { status: 404 });
      if (what === 'close' && !isOpen(run)) { rmSync(file(chatId), { force: true }); return null; }
      if (what === 'end') return save(chatId, endRun(run));
      if (what === 'skip') save(chatId, skipStep(run));
      else if (what === 'go') {
        // cut off in the middle: the same turn goes on, and is told which steps are in doubt
        const it = run.state === 'paused' ? loadChat(cfg(), chatId).interrupted : null;
        if (it?.text && it.flow?.run === run.id && it.flow.step === run.at) { if (resume(chatId)) return read(chatId); }
        save(chatId, goOn(run));
      } else throw Object.assign(new Error('Thao tác không hỗ trợ'), { status: 400 });
      kick(chatId);
      return read(chatId);
    },

    /**
     * A turn begins. Returns the step it belongs to: its own (`flow`), or, when the run waits for your
     * answer (`yours`: you sent it), the step that asked. null: nothing to do with a workflow.
     */
    turn(chatId, flow, yours) {
      const run = read(chatId);
      const mine = flow ? run?.id === flow.run && run.at === flow.step : yours && run?.state === 'paused' && run.why === 'question';
      if (mine && run.state === 'paused') save(chatId, backToStep(run));
      return flow ?? (mine ? tagOf(run) : null);
    },

    /** The turn is over. `asked`: it ends with a question for you. `seen`: what it changed was recorded. */
    turnOver(chatId, flow, { ok, stopped, asked, seen, error }) {
      if (!flow) {
        // a message of yours went between two steps. Stopped, not done, or with a question for you: the
        // next step does not start on top of that
        const run = ok && !stopped && !asked ? null : read(chatId);
        try { if (run?.state === 'running') save(chatId, stepOver(run, 'pause')); } catch { return; }
        kick(chatId);
        return;
      }
      const blind = !seen && flow.permission !== 'plan' ? { blind: true } : {};
      settle(chatId, { id: flow.run, at: flow.step }, stopped ? 'stopped' : !ok ? 'failed' : asked ? 'question' : 'ok', ok ? '' : error, blind);
    },

    /** ACVX starts: what was under way when it closed waits for you, unless its turn goes on by itself. */
    recover() {
      let names = [];
      try { names = readdirSync(dirname(file('x'))).filter((f) => f.endsWith('.flow')); } catch { return; }
      for (const f of names) {
        const chatId = f.slice(0, -5);
        const run = read(chatId);
        try { if (run?.state === 'running') writeJsonAtomic(file(chatId), stepOver(run, 'closed')); } catch { /* asked again at the next start */ }
      }
    },
  };
}
