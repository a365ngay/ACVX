/*
 * Handing a chat to another account or agent while its work is under way. You see what the next one is told and change it
 * first; then the turn that runs is stopped, and only when it is over does the other one begin: two never write at once.
 * A step that was under way when it was stopped may or may not have run. It is named, and nobody begins until you said so.
 */
import { chatPaths, loadChat, readChatTranscript, saveChat } from '../chats.mjs';
import { unavailableReason } from '../orchestrator.mjs';
import { loadState } from '../config.mjs';
import { readJson } from '../fsx.mjs';
import { takeoverBrief } from '../handoff.mjs';
import { stepNames } from '../step-ledger.mjs';
import { readRun, tasksOf } from '../team-run.mjs';
import { chatTeamMode, normalizeTeam } from '../team.mjs';
import { HttpError } from './http.mjs';

const BRIEF_MAX = 20_000;
const STOP_MS = 30_000;

export function createTakeover({ cfg, env, running, turns, acceptance, streamTurn, externalOf = () => null, stopMs = STOP_MS }) {
  const moving = new Set(); // chats that are being handed over right now

  /** Steps nobody knows the end of: of the turn that runs, else of the one that was cut off. null: that cannot be told. */
  function openSteps(c, chat) {
    if (!running.has(chat.id)) return stepNames(chat.interrupted?.steps?.map((name) => ({ name })) ?? []);
    let run = null;
    try { run = readJson(chatPaths(c, chat.id).run, null); } catch { /* not readable */ }
    if (!Array.isArray(run?.open)) return null;
    const live = turns.get(chat.id)?.open?.(); // what they do too: the record has names only
    return live ? [...new Set(live.map((s) => [s.name, s.detail].filter(Boolean).join(': ')))].slice(0, 20) : run.open.filter((x) => typeof x === 'string').slice(0, 20);
  }
  /** What such a team made is in its copy until you approve: one agent alone would write into the project, and not see it. */
  const mayGo = (c, chat) => {
    if (chatTeamMode(c, chat) !== 'off' && normalizeTeam(chat.team, c).gate === 'hold') throw new HttpError(409, 'Nhóm của chat này chỉ đưa thay đổi vào dự án sau khi bạn duyệt, nên không chuyển cho một agent riêng được. Tắt nhóm hoặc đổi cổng tích hợp của chat trước.');
  };
  const inDoubt = (open) => open ?? ['không ghi lại được bước đang chạy'];

  async function preview(id) {
    const c = cfg();
    const chat = loadChat(c, id);
    mayGo(c, chat);
    const live = running.has(id);
    const from = (live ? turns.get(id)?.agent : null) ?? chat.current ?? null;
    const run = readRun(c, id);
    const accept = chat.accept ? (await acceptance.view(id)).items : [];
    const open = inDoubt(openSteps(c, chat));
    const state = loadState(env);
    return {
      running: live, open, from,
      text: takeoverBrief(readChatTranscript(c, id), {
        checkpoints: chat.checkpoints ?? [], cwd: chat.cwd, from, open, accept,
        now: live ? chat.pendingTurn?.text ?? null : chat.interrupted?.text ?? null, tasks: run && !run.over && !run.hold ? tasksOf(run) : [], // what is done in a copy is not in the project
      }),
      to: Object.entries(c.profiles).filter(([, p]) => p.enabled !== false).map(([name, p]) => ({ name, provider: p.provider, now: name === from, why: unavailableReason(c, state, { name, ...p }) ?? null })),
    };
  }

  /** `known`: the steps in doubt you were shown and said to go on with. Answers { ask } when there are others: nobody has begun. */
  async function start(id, { to, text, known = null }, { host, localPort }) {
    const brief = typeof text === 'string' ? text.trim() : '';
    if (!brief) throw new HttpError(400, 'Bản bàn giao trống');
    if (brief.length > BRIEF_MAX) throw new HttpError(413, 'Bản bàn giao quá dài');
    let c = cfg();
    const profile = c.profiles[to];
    if (!profile || profile.enabled === false) throw new HttpError(400, `Không có tài khoản ${to}`);
    const why = unavailableReason(c, loadState(env), { name: to, ...profile });
    if (why) throw new HttpError(409, `${to} chưa dùng được: ${why}`);
    if (externalOf(id)) throw new HttpError(409, 'Phiên này đang chạy ngoài ACVX. Dừng nó ở đó trước.');
    if (moving.has(id)) throw new HttpError(409, 'Chat này đang được chuyển sang agent khác');
    moving.add(id);
    try {
      const chat = loadChat(c, id);
      mayGo(c, chat);
      const agreed = (open) => open.every((s) => known?.includes(s));
      let open = inDoubt(openSteps(c, chat));
      if (open.length && !agreed(open)) return { ask: open };
      let late = []; // another step may have begun between your look and the stop
      if (running.has(id)) {
        running.get(id).abort();
        late = inDoubt(openSteps(c, chat)); // as it was at that very moment: what ends from now on may have been cut off
        for (const end = performance.now() + stopMs; running.has(id);) {
          if (performance.now() > end) throw new HttpError(504, 'Agent cũ chưa dừng hẳn nên chưa chuyển. Thử lại sau ít giây.');
          await new Promise((r) => { setTimeout(r, 50); });
        }
      }
      c = cfg();
      const fresh = loadChat(c, id);
      open = [...new Set([...open, ...late])];
      if (!agreed(open)) return { ask: open, stopped: true };
      const { interrupted, pinned, current } = fresh;
      fresh.pinned = true;
      fresh.current = to;
      delete fresh.interrupted; // it goes on as this turn
      saveChat(c, fresh);
      const untold = (known ?? []).filter((s) => typeof s === 'string' && !brief.includes(s)).slice(0, 20);
      const told = untold.length ? `${brief}\n\nCHƯA RÕ đã chạy xong hay chưa, không tự chạy lại; xem trạng thái thật trước:\n${untold.map((s) => `- ${s.slice(0, 200)}`).join('\n')}` : brief;
      const team = chatTeamMode(c, fresh) !== 'off';
      const turn = streamTurn({ acmBody: { text: `${team ? '/solo ' : ''}${told}` }, localLearning: true, headers: { host }, socket: { localPort } }, null, c, fresh);
      turn.catch(() => {});
      if (!running.has(id)) {
        try { await turn; } catch (e) { // it did not begin: says why, and the chat is as it was, with what you can go on with
          const back = loadChat(cfg(), id);
          Object.assign(back, { pinned, current, ...(interrupted && !back.interrupted ? { interrupted } : {}) });
          saveChat(cfg(), back);
          throw e;
        }
      }
      return { ok: true };
    } finally { moving.delete(id); }
  }
  return { preview, start };
}
