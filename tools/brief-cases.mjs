/*
 * Twelve situations with their right answers, for the daily brief: what the board shows, what was written down, and which
 * chats need your permission or failed. Used by test/brief.test.mjs and tools/brief-bench.mjs. All made up.
 */
const MIN = 60_000;
export const HOME = 'D:\\viec\\cua-hang';
const OTHER = 'D:\\viec\\khac';

const at = (now, minutes) => now - minutes * MIN;
const wait = (kind, chat, when, more = {}) => ({ kind, chat, cwd: HOME, title: `Việc ${chat}`, at: when, ...more });
const event = (kind, chat, turn, state, when, more = {}) => ({ source: 'acvx', chat, turn, kind, revision: 'end', state, tree: null, at: when, ...more });
const fresh = (now, used) => ({ quota: { fetchedAt: now - 2 * MIN, windows: [{ usedPercent: used, resetsAt: now + 600 * MIN }] } });

/** [{ name, build(now) -> { waiting, running, events, accounts }, needs: [chats], failed: [chats], done, quota }] */
export const CASES = [
  { name: 'Yêu cầu duyệt đã chờ 25 phút', needs: ['01'], failed: [], done: 0,
    build: (now) => ({ waiting: [wait('approval', '01', at(now, 25), { id: 'a1' })], running: ['01'] }) },
  { name: 'Yêu cầu duyệt mới 2 phút: chưa nhắc', needs: [], failed: [], done: 0,
    build: (now) => ({ waiting: [wait('approval', '02', at(now, 2), { id: 'a2' })], running: ['02'] }) },
  { name: 'Hết giờ chờ duyệt trong đêm, lượt vẫn kết thúc', needs: ['03'], failed: [], done: 1,
    build: (now) => ({ events: [event('approval', '03', 't3', 'expired', at(now, 400), { revision: 'a3' }), event('turn', '03', 't3', 'ok', at(now, 390))] }) },
  { name: 'Hết giờ chờ duyệt, sau đó bạn đã quay lại chat', needs: [], failed: [], done: 2,
    build: (now) => ({ events: [event('approval', '04', 't4', 'expired', at(now, 400), { revision: 'a4' }), event('turn', '04', 't4', 'ok', at(now, 390)), event('turn', '04', 't5', 'ok', at(now, 60))] }) },
  { name: 'Tin chưa rõ agent đã nhận: nhắc ngay', needs: ['05'], failed: [], done: 0,
    build: (now) => ({ waiting: [wait('delivery', '05', at(now, 1), { n: 1 })] }) },
  { name: 'Kiểm tra của thay đổi hiện tại thất bại', needs: [], failed: ['06'], done: 1,
    build: (now) => ({ waiting: [wait('failed', '06', at(now, 30))], events: [event('turn', '06', 't6', 'ok', at(now, 31)), event('check', '06', 'c6', 'failed', at(now, 30), { tree: 'x' })] }) },
  { name: 'Kiểm tra hỏng rồi đạt trên cùng cây tệp', needs: [], failed: [], done: 1,
    build: (now) => ({ events: [event('turn', '07', 't7', 'ok', at(now, 50)), event('check', '07', 'c7', 'passed', at(now, 20), { tree: 'x', revision: '2' }), event('check', '07', 'c7', 'failed', at(now, 40), { tree: 'x', revision: '1' })] }) },
  { name: 'Lượt kết thúc với lỗi, không đổi tệp nào', needs: [], failed: ['08'], done: 0,
    build: (now) => ({ events: [event('turn', '08', 't8', 'failed', at(now, 45))] }) },
  { name: '34 lượt xong, nhiều hơn số Bảng việc hiện', needs: [], failed: [], done: 34,
    build: (now) => ({ events: Array.from({ length: 34 }, (_, i) => event('turn', `d${i}`, `x${i}`, 'ok', at(now, 100 + i))) }) },
  { name: 'Agent hỏi, quy trình dừng, lượt bị ngắt', needs: ['10', '11', '12'], failed: [], done: 0,
    build: (now) => ({ waiting: [wait('ask', '10', at(now, 90)), wait('flow', '11', at(now, 80)), wait('cut', '12', at(now, 70))] }) },
  { name: 'Việc của dự án không chọn thì bỏ qua', needs: ['13'], failed: [], done: 0,
    build: (now) => ({ waiting: [{ ...wait('approval', '14', at(now, 40), { id: 'a14' }), cwd: OTHER }, { ...wait('failed', '15', at(now, 40)), cwd: OTHER }, wait('approval', '13', at(now, 40), { id: 'a13' })], running: ['13'], events: [event('turn', '15', 't15', 'ok', at(now, 40))], elsewhere: ['14', '15'] }) },
  { name: 'Quota: một tài khoản sắp hết, một số liệu cũ', needs: [], failed: [], done: 0, quota: { known: 1, unknown: 1, low: 1 },
    build: (now) => ({ accounts: [fresh(now, 94), { quota: { ...fresh(now, 97).quota, fetchedAt: now - 600 * MIN } }] }) },
];

/** What makeBrief() takes, for one of them. */
export function inputOf(c, now) {
  const { waiting = [], running = [], events = [], accounts = [], elsewhere = [] } = c.build(now);
  const chats = new Map([...waiting, ...events, ...running.map((chat) => ({ chat }))].map((x) => [x.chat, elsewhere.includes(x.chat) ? OTHER : HOME]));
  const view = { waiting, running: running.map((chat) => ({ chat, cwd: chats.get(chat), at: now - 60 * MIN })), done: [], shared: [] };
  return { now, from: now - 24 * 60 * MIN, since: 0, view, mine: (cwd) => cwd === HOME, chats, events, accounts };
}

export const NEEDS = ['approval', 'delivery', 'ask', 'cut', 'flow', 'expired'];
export const FAILED = ['failed', 'turn-failed'];
/** The chats of a brief that need you, and those that failed. */
export const answerOf = (b) => { const of = (kinds) => b.rows.filter((r) => kinds.includes(r.kind)).map((r) => r.chat).sort(); return { needs: of(NEEDS), failed: of(FAILED) }; };
