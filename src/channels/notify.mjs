/*
 * What the bot says by itself, and when. Only that something happened and how often: never a word of a chat, its title, a
 * file, a command, an account or an address. The name of the project's folder goes along only when you turned that on.
 * What it answers when you give orders through it is another thing, with a switch of its own: orders.mjs, questions.mjs.
 */
import { basename } from 'node:path';

import { hhmm } from '../schedule.mjs';

export const KINDS = ['approval', 'ask', 'failed', 'check', 'unverified', 'done', 'brief'];
const USUAL = ['approval', 'ask', 'failed', 'check', 'brief'];
const DAY = 86_400_000;
/** You may be answering it at the computer right now. (A request for your permission runs out after 30 minutes.) */
export const WAIT_MS = { approval: 2 * 60_000 };
export const OLD_MS = DAY;
export const PER_DAY = 5; // more than that in a day: together, once an hour
export const THEN_MS = 60 * 60_000;
export const GAP_MS = 1100; // Telegram: not more than one a second to one person
const MAX_TEXT = 3500;
const MAX_LINES = 20;

/** The settings from the page, checked. `projects` null: all. `quiet` null: at any hour. */
export function normalizeTelegram(input, prev = {}) {
  const wrong = () => { throw new Error('Cài đặt Telegram không hợp lệ'); };
  const s = { on: prev.on === true, kinds: prev.kinds ?? USUAL, names: prev.names === true, projects: prev.projects ?? null, quiet: prev.quiet === undefined ? { from: '22:00', to: '07:00' } : prev.quiet, lang: prev.lang ?? 'vi', control: prev.control === true };
  for (const k of ['on', 'names', 'control']) if (input[k] !== undefined) { if (typeof input[k] !== 'boolean') wrong(); s[k] = input[k]; }
  if (input.kinds !== undefined) { if (!Array.isArray(input.kinds) || input.kinds.some((k) => !KINDS.includes(k))) wrong(); s.kinds = KINDS.filter((k) => input.kinds.includes(k)); }
  if (input.projects !== undefined) {
    if (input.projects !== null && (!Array.isArray(input.projects) || input.projects.length > 200 || input.projects.some((p) => typeof p !== 'string' || !p || p.length > 1000))) wrong();
    s.projects = input.projects && [...new Set(input.projects)];
  }
  if (input.quiet !== undefined) {
    if (input.quiet === null) s.quiet = null;
    else { const [from, to] = [hhmm(input.quiet?.from), hhmm(input.quiet?.to)]; if (!from || !to || from === to) wrong(); s.quiet = { from, to }; }
  }
  if (input.lang !== undefined) s.lang = input.lang === 'vi' ? 'vi' : 'en';
  return s;
}

/** Until when it is quiet, by this computer's clock; 0: it is not. */
export function quietUntil(quiet, t) {
  if (!quiet) return 0;
  const on = (day, at) => { const d = new Date(t); const [h, m] = at.split(':').map(Number); d.setDate(d.getDate() + day); d.setHours(h, m, 0, 0); return d.getTime(); };
  for (const day of [-1, 0]) {
    const from = on(day, quiet.from);
    const to = on(quiet.to > quiet.from ? day : day + 1, quiet.to);
    if (t >= from && t < to) return to;
  }
  return 0;
}

const SAY = {
  vi: {
    approval: 'chờ bạn duyệt một bước', ask: 'agent hỏi bạn', failed: 'lượt kết thúc với lỗi', check: 'kiểm tra thất bại', unverified: 'xong nhưng chưa kiểm chứng', done: 'lượt đã xong',
    brief: (n) => `bản tin hằng ngày: ${n.waiting} việc chờ bạn, ${n.failed} việc lỗi, ${n.done} lượt xong`,
    more: (n) => `… và ${n} việc khác`, open: 'Mở ACVX trên máy tính để xem.',
    hello: 'Đã ghép với ACVX. Bot sẽ báo tin ở đây.\n/mute 8: tạm ngừng báo 8 giờ\n/unmute: báo lại', test: 'Tin thử từ ACVX.',
    muted: (h) => `Tạm ngừng báo ${h} giờ. Gửi /unmute để báo lại.`, unmuted: 'Đã báo lại.',
    untitled: 'Chat chưa đặt tên', noChats: 'Chưa có chat nào trong các dự án đã chọn. Tạo chat đầu tiên trên máy tính.', choose: 'Bấm vào chat bạn muốn nhắn:', running: 'đang chạy', idle: 'không có lượt nào đang chạy',
    now: (n) => `Đang nhắn với: ${n}\nGửi tin để giao việc. /stop để dừng.`, fresh: (n) => `Đã tạo chat mới trong ${n}. Gửi tin đầu tiên.`, stopping: 'Đang dừng lượt.',
    sent: (n) => `Đã gửi vào ${n}. Xong sẽ trả lời ở đây.`, added: (n) => `Đã gửi thêm vào lượt đang chạy của ${n}.`, held: (n) => `Chưa gửi: ${n} có việc đang chờ bạn trên máy tính.`,
    help: 'Gửi tin thường để giao việc cho chat đang chọn.\n/chats: chọn chat\n/new: chat mới cùng dự án\n/stop: dừng lượt đang chạy\n/status: chat đang chọn\n/mute 8, /unmute: tạm ngừng báo, báo lại\nDuyệt từng bước: làm trên máy tính hoặc trang điện thoại.',
    answer: 'Trả lời bằng một tin nhắn.', cut: (n) => `… còn ${n} ký tự, xem trên máy tính.`, late: 'Tin này gửi lúc ACVX không chạy nên chưa được thực hiện. Gửi lại nếu bạn vẫn cần.',
    onlyText: 'Bot chỉ nhận tin chữ.', noOrders: 'Chưa bật nhận lệnh. Bật trong ACVX: Cài đặt → Telegram.', notSent: 'Chưa gửi được. Mở ACVX trên máy tính để xem.',
    lost: 'ACVX vừa bị ngắt khi đang nhận tin cuối của bạn. Tin đó có thể đã tới agent hoặc chưa: gửi /status, hoặc xem trên máy tính trước khi gửi lại.',
    overFailed: 'Lượt kết thúc với lỗi. Xem chi tiết trên máy tính.', overStopped: 'Lượt đã dừng.', overUnverified: 'Xong nhưng chưa kiểm chứng.', overEmpty: 'Lượt đã xong, không có câu trả lời.',
    waitsFor: 'Agent đang chờ bạn duyệt một bước. Duyệt trên máy tính hoặc trang điện thoại.',
    pick: 'Bấm để chọn. Muốn trả lời khác: dùng Trả lời (Reply) trên tin này.', reply: 'Dùng Trả lời (Reply) trên tin này để trả lời.', several: '(chọn được nhiều)', sendIt: 'Gửi trả lời',
    pickAll: 'Chọn đủ cho từng câu rồi mới gửi.', askOver: 'Câu hỏi này không còn chờ trả lời.', tapLate: 'Lần bấm vừa rồi tới ACVX quá muộn nên chưa được thực hiện. Bấm lại nếu vẫn cần.', chose: (a, n) => `Đã trả lời ${n}:\n${a}\n\nTin tiếp theo của bạn cũng vào chat này. Xong sẽ trả lời ở đây.`,
    menu: { chats: 'Chọn chat', new: 'Chat mới cùng dự án', stop: 'Dừng lượt đang chạy', status: 'Chat đang chọn', mute: 'Tạm ngừng báo tin', unmute: 'Báo tin lại', help: 'Cách dùng' },
  },
  en: {
    approval: 'a step waits for your permission', ask: 'the agent asks you something', failed: 'a turn ended with an error', check: 'a check failed', unverified: 'done, but not verified', done: 'a turn is done',
    brief: (n) => `daily brief: ${n.waiting} waiting for you, ${n.failed} failed, ${n.done} turns done`,
    more: (n) => `… and ${n} more`, open: 'Open ACVX on your computer to see it.',
    hello: 'Paired with ACVX. This bot tells you things here.\n/mute 8: silent for 8 hours\n/unmute: speak again', test: 'A test message from ACVX.',
    muted: (h) => `Silent for ${h} hours. Send /unmute to hear from it again.`, unmuted: 'You will hear from it again.',
    untitled: 'Untitled chat', noChats: 'There is no chat in the projects you chose. Make the first one on your computer.', choose: 'Tap the chat you want to write to:', running: 'running', idle: 'no turn is running',
    now: (n) => `You are writing to: ${n}\nSend a message to give it work. /stop to stop.`, fresh: (n) => `New chat in ${n}. Send its first message.`, stopping: 'Stopping the turn.',
    sent: (n) => `Sent to ${n}. The reply comes here.`, added: (n) => `Added to the turn that is running in ${n}.`, held: (n) => `Not sent: something in ${n} waits for you on your computer.`,
    help: 'Send a plain message to give work to the chosen chat.\n/chats: choose a chat\n/new: a new chat in the same project\n/stop: stop the running turn\n/status: the chosen chat\n/mute 8, /unmute: silent, speak again\nAllowing a step: on your computer or the phone page.',
    answer: 'Answer with a message.', cut: (n) => `… ${n} more characters, see them on your computer.`, late: 'This was sent while ACVX was not running, so it was not done. Send it again if you still need it.',
    onlyText: 'This bot takes text only.', noOrders: 'Orders are off. Turn them on in ACVX: Settings → Telegram.', notSent: 'It could not be sent. Open ACVX on your computer to see.',
    lost: 'ACVX was cut off while it took your last message. It may or may not have reached the agent: send /status, or look on your computer before you send it again.',
    overFailed: 'The turn ended with an error. See your computer for more.', overStopped: 'The turn was stopped.', overUnverified: 'Done, but not verified.', overEmpty: 'The turn is done, without a reply.',
    waitsFor: 'The agent waits for your permission. Allow it on your computer or the phone page.',
    pick: 'Tap to choose. For another answer, use Reply on this message.', reply: 'Use Reply on this message to answer.', several: '(more than one is possible)', sendIt: 'Send the answer',
    pickAll: 'Choose an answer to each question first.', askOver: 'This question no longer waits for an answer.', tapLate: 'That tap reached ACVX too late, so nothing was done. Tap again if you still need it.', chose: (a, n) => `Answered ${n}:\n${a}\n\nYour next message goes to this chat too. The reply comes here.`,
    menu: { chats: 'Choose a chat', new: 'New chat in the same project', stop: 'Stop the running turn', status: 'The chosen chat', mute: 'Be silent', unmute: 'Speak again', help: 'How it works' },
  },
};
export const say = (lang, what, ...args) => { const x = SAY[lang === 'vi' ? 'vi' : 'en'][what]; return typeof x === 'function' ? x(...args) : x; };

/** A folder's name as one short piece of plain text. */
export const plainName = (cwd) => basename(String(cwd ?? '')).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 60);

/** One message for all of `rows`: [{ kind, cwd, note }]; the same thing in the same place is one line with its number. */
export function textOf(rows, { lang, names }) {
  const lines = new Map();
  for (const r of rows) {
    const what = r.kind === 'brief' ? say(lang, 'brief', r.note ?? { waiting: 0, failed: 0, done: 0 }) : say(lang, r.kind);
    const line = `${names && r.kind !== 'brief' && plainName(r.cwd) ? `${plainName(r.cwd)}: ` : ''}${what}`;
    lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  const list = [...lines].map(([line, n]) => `• ${line}${n > 1 ? ` (${n})` : ''}`);
  const shown = list.slice(0, MAX_LINES);
  return ['ACVX', ...shown, ...(list.length > shown.length ? [say(lang, 'more', list.length - shown.length)] : []), say(lang, 'open')].join('\n').slice(0, MAX_TEXT);
}
