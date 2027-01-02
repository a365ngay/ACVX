/*
 * The board: what waits for you in every project, what runs, what was done lately.
 *
 * A step that asks for permission is answered here on the same card as in its chat. Its "allow"
 * button never moves to another card's place: new cards go last, and an answered one keeps its
 * size until the board is closed, so a second click cannot allow something you have not read.
 */
import { S, $, h, api, ago, baseName, guard } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon, toolIcon } from './icons.js';
import { STATES, WHYS } from './verdict.js';
import { initBrief } from './brief.js';
import { openDoubts } from './doubts.js';
import { initReviews, openReview } from './review.js';
import { initNights } from './night.js';
import { OUTCOMES, openHeld } from './held.js';
import { drawResources, workRow } from './works.js';

const OPEN_MS = 2500;
const HIDDEN = 'acm.board.hidden'; // rows you put away: kind + chat -> when it was asked

const hidden = () => { try { return JSON.parse(localStorage.getItem(HIDDEN)) ?? {}; } catch { return {}; } };
const keyOf = (x) => (['approval', 'review', 'approve'].includes(x.kind) ? `${x.kind}:${x.id}` : `${x.kind}:${x.chat}`);
const nameOf = (x) => x.title || tr('Chat chưa đặt tên');
/** The names two folders are told apart by: "api", or "shop/api" when there is another "api". */
function projectNames(folders) {
  const short = (p, n) => String(p).replaceAll('\\', '/').split('/').filter(Boolean).slice(-n).join('/') || p;
  return new Map(folders.map((p) => [p, short(p, folders.some((o) => o !== p && baseName(o) === baseName(p)) ? 2 : 1)]));
}

export function initBoard({ button, openChat, approvalCard, onWaiting = () => {} }) {
  let data = null;
  let timer = null;
  let project = ''; // '' = all
  let told = null; // approvals already announced
  const brief = initBrief({ openChat });
  const reviews = initReviews({ openChat });
  const nights = initNights();
  let briefed = ''; // what waited when the brief was read last
  const cards = new Map(); // approval id -> { el, card, open }
  const count = h('span', { class: 'board-count', hidden: true });
  button.append(count);

  const shown = (d) => { const put = hidden(); return d.waiting.filter((x) => x.kind === 'approval' || put[keyOf(x)] !== x.at); };

  async function refresh() {
    const d = await api('board');
    data = d;
    const waiting = shown(d);
    count.textContent = String(waiting.length);
    count.hidden = !waiting.length;
    count.classList.toggle('now', waiting.some((x) => x.kind === 'approval'));
    button.title = waiting.length ? tf`${waiting.length} việc đang chờ bạn` : tr('Việc của mọi dự án: chờ bạn, đang chạy, vừa xong');
    const asks = d.waiting.filter((x) => x.kind === 'approval');
    if (told) for (const x of asks) if (!told.has(x.id)) onWaiting(x);
    told = new Set(asks.map((x) => x.id));
    if ($('#board').open) {
      draw();
      const key = JSON.stringify([d.waiting.map(keyOf), d.running.map((x) => x.chat)]);
      if (key !== briefed) { briefed = key; brief.refresh().catch(() => {}); reviews.refresh().catch(() => {}); nights.refresh().catch(() => {}); }
    }
  }

  const go = (x) => { $('#board').close(); guard(() => openChat(x.chat)); };
  const chatLink = (x, names) => h('button', { type: 'button', class: 'board-chat', 'data-focus-key': `${keyOf(x)}/chat`, title: x.cwd, onclick: () => go(x) },
    h('span', { class: 'board-project' }, names.get(x.cwd)), h('span', { class: 'board-title' }, nameOf(x)));

  function approval(x, names) {
    let a = cards.get(x.id);
    if (!a) {
      const over = (text, allow = null) => {
        if (!a.open) return;
        a.open = false;
        a.el.style.minHeight = `${a.el.offsetHeight}px`; // what is under the pointer stays there
        if (allow === null) {
          a.card.classList.remove('waiting');
          a.card.querySelector('.appr-status').textContent = text;
          a.card.querySelector('.appr-actions').remove();
        } else a.card.settle(allow);
      };
      const card = approvalCard(x.ev, x.account, x.chat, {
        onKey() {},
        answered: (allow) => { over('', allow); refresh().catch(() => {}); },
        settled(mine) { if (mine) ([...cards.values()].find((o) => o.open)?.card ?? $('#board-close')).focus({ preventScroll: true }); },
      });
      card.removeAttribute('aria-keyshortcuts');
      a = { card, cwd: x.cwd, open: true, over, el: h('li', { class: 'board-item board-approval' }, h('div', { class: 'board-line' }, chatLink(x, names), h('span', { class: 'board-when' }, ago(x.at))), card) };
      cards.set(x.id, a);
    }
    return a.el;
  }

  // why a workflow waits, where its check is what you decide on
  const HELD = { check: STATES.failed, partial: STATES.partial, policy: STATES.partial, stale: WHYS.stale };
  const WAITS = {
    ask: (x) => [tr('Agent hỏi bạn'), x.text],
    cut: (x) => [x.ask === 'undo' ? tr('Chưa chạy vì chưa giữ được trạng thái thư mục để hoàn tác, nên ACVX chờ bạn') : x.ask ? tr('Lượt bị ngắt, có bước chưa rõ đã chạy hay chưa') : tr('Lượt bị ngắt, chưa tiếp tục'), x.text],
    delivery: (x) => [tf`${x.n} tin chưa rõ agent đã nhận chưa`, ''],
    flow: (x) => [tf`Quy trình chờ bạn ở bước ${x.flow.at}/${x.flow.of}`, [`${x.flow.name} · ${x.flow.title}`, HELD[x.why] ? tr(HELD[x.why]) : ''].filter(Boolean).join(': ')],
    doubt: (x) => [tr('Có tin chưa rõ đã vào lịch sử chưa'), tf`${x.n} phần được giữ riêng`],
    review: () => [tr('Gói duyệt chờ bạn quyết định'), ''],
    approve: (x) => [tr('Kết quả của nhóm chờ bạn duyệt'), tr(OUTCOMES[x.outcome])],
    failed: (x) => [tr('Kiểm tra thất bại'), x.files ? tf`${x.files} tệp đã đổi` : ''],
  };
  function waitingRow(x, names) {
    const [what, text] = WAITS[x.kind](x);
    return h('li', { class: 'board-item' },
      h('div', { class: 'board-line' }, chatLink(x, names), h('span', { class: 'board-when' }, ago(x.at)),
        x.kind === 'review' ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': `${keyOf(x)}/open`, onclick: () => openReview(x.id, openChat) }, tr('Xem gói')) : null,
        x.kind === 'approve' ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': `${keyOf(x)}/open`, onclick: () => openHeld(x.id, () => refresh().catch(() => {})) }, tr('Xem và áp dụng…')) : null,
        x.kind === 'doubt' ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': `${keyOf(x)}/open`, onclick: () => openDoubts(x, () => refresh().catch(() => {})) }, tr('Xem các tin')) : null,
        h('button', { type: 'button', class: 'btn ghost icon small', 'data-focus-key': `${keyOf(x)}/hide`, title: tr('Ẩn tới khi chat này có gì mới'), 'aria-label': tr('Ẩn tới khi chat này có gì mới'), onclick: () => {
          const put = hidden();
          for (const k of Object.keys(put)) if (!data.waiting.some((w) => keyOf(w) === k)) delete put[k];
          localStorage.setItem(HIDDEN, JSON.stringify({ ...put, [keyOf(x)]: x.at }));
          refresh().catch(() => {});
        } }, icon('eyeOff', { size: 13 }))),
      h('p', { class: 'board-what' }, h('b', {}, what), text ? ` · ${text}` : ''));
  }

  function runningRow(x, names) {
    const stopped = data.waiting.some((w) => w.kind === 'approval' && w.chat === x.chat);
    const bits = [x.account, x.flow ? `${x.flow.name}: ${tf`Bước ${x.flow.at}/${x.flow.of} · ${x.flow.title}`}` : null, stopped ? tr('Chờ bạn duyệt') : null, x.todos ? tf`${x.todos.done}/${x.todos.all} bước` : null, x.step ? `${toolIcon(x.step.name).label}${x.step.detail ? `: ${x.step.detail}` : ''}` : null].filter(Boolean);
    return h('li', { class: 'board-item' },
      h('div', { class: 'board-line' }, h('i', { class: 'pulse', 'aria-hidden': 'true' }), chatLink(x, names), h('span', { class: 'board-when' }, ago(x.at))),
      bits.length ? h('p', { class: 'board-what one' }, bits.join(' · ')) : null,
      x.beside ? h('p', { class: 'board-what warn' }, tf`Cùng thư mục với: ${x.beside.map(nameOf).join(', ')}`) : null);
  }

  /** How it ended, in a word: a team's own conclusion, else what was checked. */
  function ended(x) {
    if (!x.files) return ['', tr('không đổi tệp')];
    if (x.outcome) return x.outcome === 'passed' ? ['ok', tr('đạt')] : x.outcome === 'unverified' ? ['', tr('chưa kiểm chứng')] : ['bad', tr('chưa đạt')];
    if (!x.ok) return ['bad', tr('dừng giữa chừng')];
    return [{ passed: 'ok', failed: 'bad' }[x.check?.state] ?? '', `${tr(STATES[x.check?.state ?? 'unverified'])}${x.check?.why ? `: ${tr(WHYS[x.check.why])}` : ''}`];
  }
  function doneRow(x, names) {
    const [cls, word] = ended(x);
    return h('li', { class: 'board-item' }, h('div', { class: 'board-line' }, chatLink(x, names),
      h('span', { class: `board-end ${cls}` }, x.files ? tf`${x.files} tệp · ${word}` : word), h('span', { class: 'board-when' }, ago(x.at))));
  }

  function draw() {
    const body = $('#board-body');
    const waiting = shown(data);
    const everything = [...waiting, ...data.running, ...data.done, ...(data.works ?? [])];
    const folders = [...new Set(everything.map((x) => x.cwd))];
    const names = projectNames(folders);
    if (project && !folders.includes(project)) project = '';
    const pick = $('#board-project');
    const options = [['', tr('Mọi dự án')], ...folders.map((p) => [p, names.get(p)]).sort((a, b) => a[1].localeCompare(b[1]))];
    const sig = JSON.stringify(options);
    if (pick.dataset.sig !== sig) { pick.dataset.sig = sig; pick.replaceChildren(...options.map(([value, label]) => h('option', { value }, label))); }
    pick.value = project;
    pick.hidden = folders.length < 2;
    const mine = (list) => (project ? list.filter((x) => x.cwd === project) : list);

    const asks = data.waiting.filter((x) => x.kind === 'approval');
    for (const x of asks) approval(x, names);
    for (const [id, a] of cards) if (a.open && !asks.some((x) => x.id === id)) a.over(tr('Đã trả lời nơi khác hoặc hết hạn'));
    const list = $('#board-approvals');
    for (const a of cards.values()) {
      if (!a.el.isConnected) list.append(a.el); // the ones already here stay where they are
      a.el.hidden = Boolean(project && a.cwd !== project);
    }
    const others = mine(waiting.filter((x) => x.kind !== 'approval'));
    $('#board-waiting').replaceChildren(...others.map((x) => waitingRow(x, names)));
    const none = !others.length && ![...cards.values()].some((a) => !a.el.hidden);
    $('#board-none').hidden = !none;
    const section = (id, rows, empty) => $(id).replaceChildren(...(rows.length ? rows : [h('li', { class: 'hint' }, empty)]));
    section('#board-running', mine(data.running).map((x) => runningRow(x, names)), tr('Không có lượt nào đang chạy.'));
    const works = mine(data.works ?? []);
    $('#board-works-box').hidden = !works.length; // no team has run: nothing to say about it
    $('#board-works').replaceChildren(...works.map((w) => workRow(w, chatLink({ ...w, kind: 'work' }, names))));
    section('#board-done', mine(data.done).map((x) => doneRow(x, names)), tr('Chưa có gì trong 7 ngày qua.'));
    const shared = data.shared.filter((s) => !project || s.chats.some((x) => x.cwd === project));
    const box = $('#board-shared');
    box.hidden = !shared.length;
    box.replaceChildren(...shared.map((s) => h('li', {}, tf`${s.chats.map(nameOf).join(', ')} cùng sửa ${s.path}`)));
    body.setAttribute('aria-busy', 'false');
  }
  const redraw = () => {
    const active = document.activeElement?.dataset?.focusKey;
    draw();
    if (active) $('#board-body').querySelector(`[data-focus-key="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  };

  async function open() {
    const dlg = $('#board');
    cards.clear();
    briefed = ''; // read anew each time it is opened
    $('#board-approvals').replaceChildren();
    if (!dlg.open) dlg.showModal();
    if (data) draw();
    drawResources();
    await guard(refresh);
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) { refresh().catch(() => {}); drawResources(); } }, OPEN_MS);
  }
  $('#board').addEventListener('close', () => { clearInterval(timer); timer = null; brief.reset(); });
  $('#board-close').addEventListener('click', () => $('#board').close());
  $('#board-project').addEventListener('change', (e) => { project = e.target.value; redraw(); });
  button.addEventListener('click', open);
  return { refresh, open };
}
