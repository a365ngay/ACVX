import { tr, tf } from './i18n.js';
// Chat messages on the phone, laid out like the desktop app: Markdown, code, tables, pictures,
// videos and the agent's question cards. Media come from the PC in encrypted chunks.
import { markdown } from './markdown.js';
import { decode } from './wire.js';

const MARK = 'acvx-media:';
const VIDEO = /\.(mp4|webm|m4v|ogv)$/i;

function normQuestions(list) {
  const arr = Array.isArray(list) ? list : list ? [list] : [];
  return arr.map(x => ({
    question: String(x?.question ?? '').trim(),
    header: x?.header ? String(x.header) : null,
    multi: !!(x?.multiSelect ?? x?.multi),
    options: (Array.isArray(x?.options) ? x.options : [])
      .map(o => (typeof o === 'string' ? { label: o } : { label: String(o?.label ?? ''), description: o?.description ? String(o.description) : null }))
      .filter(o => o.label).slice(0, 6),
  })).filter(q => q.question).slice(0, 6);
}

/** Same rules as the desktop: acm-ask becomes a question card, acm-next a suggestion. */
export function extractAsk(text) {
  let s = String(text ?? '');
  const questions = [], seen = new Set();
  let next = null;
  s = s.replace(/```acm-ask[^\n]*\n([\s\S]*?)```/g, (_, body) => {
    try {
      const j = JSON.parse(body);
      for (const q of normQuestions(j.questions ?? j)) if (!seen.has(q.question)) { seen.add(q.question); questions.push(q); }
    } catch { /* not JSON: drop the block */ }
    return '';
  });
  s = s.replace(/```acm-next[^\n]*\n([\s\S]*?)```/g, (_, body) => {
    const t = body.replace(/\s+/g, ' ').trim().replace(/^["“'`]+|["”'`]+$/g, '').trim();
    if (t) next = t.slice(0, 300);
    return '';
  });
  let open = s.search(/```acm-(ask|next)/);
  if (open < 0) open = s.search(/```a(c(m(-[a-z]*)?)?)?$/);
  if (open >= 0) s = s.slice(0, open);
  return { clean: s.trim(), questions: questions.length ? questions : null, next: questions.length ? null : next };
}

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter(k => k != null && k !== false));
  return node;
};
const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';

export function createView({ send, notice, query }) {
  const files = new Map(); // scope + ref -> { ref, scope, video, state, size, got, parts, url, views }
  const nodes = new Map(); // message key -> article, so playing videos and loaded pictures survive polling
  let inFlight = null;

  function entry(scope, ref, video) {
    const key = scope + '\n' + (ref.path ? 'p:' + ref.path : 'a:' + ref.attachment);
    let f = files.get(key);
    if (!f) files.set(key, f = { ref, scope, video, state: 'idle', size: 0, got: 0, parts: [], views: new Set() });
    return f;
  }
  function paint(f) {
    for (const view of f.views) {
      if (!view.isConnected && view.dataset.bound) { f.views.delete(view); continue; }
      view.dataset.bound = '1';
      view.dataset.state = f.state;
      if (f.state === 'done') {
        const media = f.video
          ? el('video', { src: f.url, controls: true, playsInline: true, preload: 'metadata', className: 'md-video' })
          : el('a', { href: f.url, target: '_blank', rel: 'noopener', className: 'md-img-link' },
            el('img', { src: f.url, alt: view.dataset.alt || '', className: 'md-img' }));
        view.replaceChildren(media);
      } else if (f.state === 'loading') {
        const pct = f.size ? Math.floor(f.got * 100 / f.size) : 0;
        view.replaceChildren(el('span', { className: 'media-note', textContent: (f.video ? tr('Đang tải video') : tr('Đang tải ảnh')) + (f.size ? ` · ${pct}% / ${mb(f.size)}` : '…') }));
      } else if (f.state === 'large') {
        view.replaceChildren(el('span', { className: 'media-note', textContent: tf`Tệp ${mb(f.size)} quá lớn để xem trên điện thoại. Hãy mở trên PC.` }));
      } else if (f.state === 'error') {
        view.replaceChildren(el('button', { type: 'button', className: 'media-load', textContent: tr('Không tải được · Thử lại'), onclick: () => start(f) }));
      } else {
        view.replaceChildren(el('button', { type: 'button', className: 'media-load', textContent: tr('▶ Tải video để xem'), onclick: () => start(f) }));
      }
    }
  }
  function start(f) {
    if (f.state === 'loading' || f.state === 'done') return;
    Object.assign(f, { state: 'loading', got: 0, parts: [] });
    paint(f);
  }
  function mediaView(scope, ref, alt) {
    const f = entry(scope, ref, VIDEO.test(ref.path ?? ''));
    const view = el('div', { className: 'media' });
    view.dataset.alt = alt;
    f.views.add(view);
    if (f.state === 'idle' && !f.video) start(f);
    else paint(f);
    return view;
  }

  function body(text, scope) {
    const tpl = document.createElement('template'); // inert: nothing loads until it is rewritten
    tpl.innerHTML = markdown(text, { projectFileBase: MARK });
    for (const media of tpl.content.querySelectorAll('img.md-img, video.md-video')) {
      const src = media.getAttribute('src') ?? '';
      const target = media.closest('a.md-img-link') ?? media;
      const alt = media.getAttribute('alt') ?? media.getAttribute('aria-label') ?? '';
      if (src.startsWith(MARK)) {
        const path = src.slice(MARK.length).split('/').map(decodeURIComponent).join('/');
        target.replaceWith(mediaView(scope, { path }, alt));
      } else {
        // The Relay's page may not load other sites: show web media as a link instead.
        target.replaceWith(el('a', { href: src, target: '_blank', rel: 'noopener noreferrer', textContent: alt || src }));
      }
    }
    for (const block of tpl.content.querySelectorAll('.code')) {
      const copy = el('button', { type: 'button', className: 'code-copy', textContent: tr('Chép') });
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(block.querySelector('code')?.textContent ?? '');
          copy.textContent = tr('Đã chép');
          setTimeout(() => { copy.textContent = tr('Chép'); }, 1500);
        } catch { notice(tr('Trình duyệt không cho chép. Nhấn giữ để chọn văn bản.')); }
      };
      block.querySelector('.code-head')?.append(copy);
    }
    const div = el('div', { className: 'md' });
    div.append(tpl.content);
    return div;
  }

  function askCard(questions, active) {
    const picks = questions.map(() => new Set());
    const others = questions.map(() => '');
    const card = el('section', { className: 'ask' + (active ? '' : ' done') });
    card.setAttribute('aria-label', tr('Agent cần bạn quyết định'));
    const submit = el('button', { type: 'button', className: 'primary', textContent: tr('Gửi trả lời'), disabled: true });
    const sync = () => { submit.disabled = !questions.every((_, i) => picks[i].size || others[i].trim()); };
    card.append(el('p', { className: 'ask-head', textContent: active ? tr('Agent cần bạn quyết định') : tr('Câu hỏi trước') }));
    questions.forEach((q, i) => {
      const opts = el('div', { className: 'ask-opts' });
      q.options.forEach((o, k) => {
        const b = el('button', { type: 'button', className: 'ask-opt', disabled: !active },
          el('span', { className: 'ask-mark', textContent: q.multi ? '' : String(k + 1) }),
          el('span', { className: 'ask-text' }, el('strong', { textContent: o.label }), o.description ? el('small', { textContent: o.description }) : null));
        b.setAttribute('aria-pressed', 'false');
        b.onclick = () => {
          const had = picks[i].has(o.label); // a second tap takes the choice back
          if (!q.multi) picks[i].clear();
          if (had) picks[i].delete(o.label); else picks[i].add(o.label);
          [...opts.children].forEach((x, n) => x.setAttribute('aria-pressed', String(picks[i].has(q.options[n].label))));
          sync();
          if (!had && questions.length === 1 && !q.multi && !others[0].trim()) submit.click();
        };
        opts.append(b);
      });
      const other = el('input', { type: 'text', className: 'ask-other', placeholder: tr('Khác: tự nhập…'), disabled: !active });
      other.setAttribute('aria-label', tr('Câu trả lời khác cho: ') + q.question);
      other.oninput = () => { others[i] = other.value; sync(); };
      card.append(el('div', { className: 'ask-q' },
        el('p', { className: 'ask-question' }, q.header ? el('span', { className: 'ask-chip', textContent: q.header }) : null,
          q.question, q.multi ? el('small', { textContent: tr(' (chọn nhiều)') }) : null),
        opts, active ? other : null));
    });
    if (active) {
      submit.onclick = () => {
        const text = questions.map((q, i) => {
          const ans = [...picks[i], others[i].trim()].filter(Boolean).join('; ');
          return questions.length === 1 ? ans : `${q.header ?? q.question}: ${ans}`;
        }).join('\n');
        if (!send(text)) return;
        card.classList.add('done');
        for (const x of card.querySelectorAll('button, input')) x.disabled = true;
        submit.textContent = tr('Đang gửi…');
      };
      card.append(submit);
    }
    return card;
  }

  /** Message nodes for one read. canAnswer: the phone may send and no turn is running. */
  // Tool steps and thinking fold into one line like the desktop's step group; the task list stays open.
  const TOOL = { Read: tr('Đọc'), NotebookRead: tr('Đọc'), Write: 'Ghi', Edit: tr('Sửa'), MultiEdit: tr('Sửa'), NotebookEdit: tr('Sửa'), edit: tr('Sửa'),
    Bash: tr('Lệnh'), shell: tr('Lệnh'), PowerShell: tr('Lệnh'), Grep: tr('Tìm'), Glob: tr('Tìm'), WebFetch: 'Web', WebSearch: 'Web', Task: 'Agent', Agent: 'Agent' };
  const opened = new Set(); // step groups you opened, kept open while the reply grows
  function stepsEl(steps, scope) {
    const out = [];
    const list = steps.findLast(s => s.k === 'todos');
    const todos = list?.todos;
    const rows = steps.filter(s => s.k !== 'todos');
    if (rows.length) {
      const first = rows[0];
      const id = scope + '\n' + (first.name ?? '') + (first.detail ?? first.text ?? '').slice(0, 80);
      const tools = rows.filter(s => s.k === 'tool').length;
      const box = el('details', { className: 'steps', open: opened.has(id) });
      box.ontoggle = () => { if (box.open) opened.add(id); else opened.delete(id); };
      const label = [tools ? tools + tr(' bước') : '', rows.some(s => s.k === 'think') ? tr('Suy nghĩ') : ''].filter(Boolean).join(' · ');
      const last = rows.findLast(s => s.k === 'tool');
      box.append(el('summary', {}, el('span', { textContent: label }),
        last ? el('small', { textContent: (TOOL[last.name] ?? last.name) + (last.detail ? ' ' + last.detail : '') }) : null));
      box.append(el('div', { className: 'step-list' }, rows.map(s => s.k === 'think'
        ? el('div', { className: 'step-think', textContent: s.text })
        : el('div', { className: 'step' + (s.sub ? ' sub' : '') }, el('b', { textContent: TOOL[s.name] ?? s.name }),
          s.detail ? el('span', { textContent: s.detail }) : null))));
      out.push(box);
    }
    if (todos?.length) {
      const done = todos.filter(t => t.status === 'completed').length;
      // over, with steps left unticked: not known whether they were done, none shows as running
      const shown = t => (list.ended && t.status !== 'completed' ? 'unknown' : t.status);
      out.push(el('section', { className: 'todos' }, el('p', { className: 'todos-head', textContent: tf`Việc cần làm · ${done}/${todos.length}` + (list.ended ? ' · ' + tr('chưa cập nhật') : '') }),
        el('ul', {}, todos.map(t => el('li', { className: 'todo ' + shown(t) },
          el('span', { className: 'sr-only', textContent: shown(t) === 'completed' ? tr('xong: ') : shown(t) === 'in_progress' ? tr('đang làm: ') : shown(t) === 'unknown' ? tr('chưa rõ: ') : tr('chưa làm: ') }),
          t.text))),
        list.ended ? el('p', { className: 'media-note', textContent: tr('Lượt đã kết thúc. Đây là lần cập nhật cuối của agent, có thể chưa khớp với việc đã làm.') }) : null));
    }
    return out;
  }
  function copyEl(text) {
    const b = el('button', { type: 'button', className: 'msg-copy', textContent: tr('Chép') });
    b.setAttribute('aria-label', tr('Chép tin nhắn'));
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = tr('Đã chép');
        setTimeout(() => { b.textContent = tr('Chép'); }, 1500);
      } catch { notice(tr('Trình duyệt không cho chép. Nhấn giữ để chọn văn bản.')); }
    };
    return b;
  }

  /** Message nodes for one read. canAnswer: the phone may send and no turn is running. */
  // Files a turn changed: open a file for its diff, or undo the whole turn (with control, when idle).
  const STATUS = { A: [tr('Mới'), 'add'], M: [tr('Sửa'), 'mod'], D: [tr('Xoá'), 'del'] };
  const diffs = new Map(); // checkpoint id + path -> { text, cut } | 'loading' | 'error'
  const diffSlots = new Map(); // same key -> slot nodes waiting for it
  function diffBody(d) {
    if (d === 'loading') return el('p', { className: 'media-note', textContent: tr('Đang tải thay đổi…') });
    if (d === 'error') return el('p', { className: 'media-note', textContent: tr('Không tải được thay đổi.') });
    if (!d.text.trim()) return el('p', { className: 'media-note', textContent: tr('Không có khác biệt về nội dung.') });
    const code = el('code');
    for (const line of d.text.split('\n')) {
      if (/^(diff --git|index |--- |\+\+\+ )/.test(line)) continue;
      const cls = line.startsWith('@@') ? 'd-hunk' : line.startsWith('+') ? 'd-add' : line.startsWith('-') ? 'd-del' : '';
      code.append(cls ? el('span', { className: cls, textContent: line }) : line, '\n');
    }
    return el('div', { className: 'cp-diff' }, el('pre', {}, code), d.cut ? el('p', { className: 'media-note', textContent: tr('Diff quá dài, đã cắt. Xem đầy đủ trên PC.') }) : null);
  }
  function checkpointEl(cp, { control, running }) {
    const card = el('details', { className: 'cp' + (cp.undone ? ' undone' : '') });
    const state = [cp.outcome === 'unverified' ? tr('chưa kiểm chứng') : cp.outcome === 'failed' ? tr('chưa đạt') : '',
      cp.check && !cp.undone ? tr(cp.check.label) + (cp.check.why ? ' (' + tr(cp.check.why) + ')' : '') : '',
      cp.undone ? tr('đã hoàn tác') + (cp.undone.conflicts ? tf`, giữ ${cp.undone.conflicts} tệp đã sửa tiếp` : '') + (cp.undone.large ? tf`, giữ ${cp.undone.large} tệp quá lớn` : '') : ''].filter(Boolean).join(' · ');
    card.append(el('summary', {},
      el('span', { className: 'cp-title', textContent: tf`${cp.ok || cp.outcome ? tr('Đã đổi') : tr('Lượt dừng giữa chừng đã đổi')} ${cp.files} tệp` }),
      el('span', { className: 'cp-stat' }, el('b', { className: 'add', textContent: '+' + cp.add }), ' ', el('b', { className: 'del', textContent: '−' + cp.del })),
      state ? el('small', { textContent: state }) : null));
    const list = el('ul', { className: 'cp-files' });
    for (const f of cp.list) {
      const [label, cls] = STATUS[f.status] ?? ['?', ''];
      const key = cp.id + '\n' + f.path;
      const slot = el('div', { hidden: true });
      const row = el('button', { type: 'button', className: 'cp-file', disabled: !control || f.binary },
        el('span', { className: 'cp-badge ' + cls, textContent: label }), el('span', { className: 'cp-path', textContent: f.path }),
        f.binary ? el('small', { textContent: f.large ? tr('tệp quá lớn') : tr('nhị phân') }) : el('span', { className: 'cp-stat' }, el('b', { className: 'add', textContent: '+' + f.add }), ' ', el('b', { className: 'del', textContent: '−' + f.del })));
      row.onclick = () => {
        if (!slot.hidden) { slot.hidden = true; return; }
        slot.hidden = false;
        if (!diffs.has(key) || diffs.get(key) === 'error') {
          if (!query('diff', { checkpointId: cp.id, path: f.path })) { slot.hidden = true; return; }
          diffs.set(key, 'loading');
        }
        slot.replaceChildren(diffBody(diffs.get(key)));
        diffSlots.set(key, [...(diffSlots.get(key) ?? []).filter(x => x.isConnected), slot]);
      };
      list.append(el('li', {}, row, slot));
    }
    if (cp.files > cp.list.length) list.append(el('li', { className: 'media-note', textContent: tf`… và ${cp.files - cp.list.length} tệp khác. Xem đầy đủ trên PC.` }));
    card.append(list);
    if (control && !cp.undone) {
      const undo = el('button', { type: 'button', className: 'cp-undo', textContent: tr('Hoàn tác lượt này'), disabled: running });
      if (running) undo.title = tr('Đợi lượt đang chạy xong rồi hoàn tác');
      undo.onclick = () => {
        if (!confirm(tf`Hoàn tác ${cp.files} tệp mà lượt này đã đổi?\n\nTệp mới tạo sẽ bị xoá, tệp đã sửa hoặc xoá được đưa về như trước lượt. Tệp đã bị sửa tiếp sau đó được giữ nguyên. ACVX chụp lại thư mục trước khi hoàn tác.`)) return;
        if (query('undo', { checkpointId: cp.id })) { undo.disabled = true; undo.textContent = tr('Đang hoàn tác…'); }
      };
      card.append(undo);
    }
    return card;
  }

  function render(messages, { scope, canAnswer, control = false, running = false }) {
    let next = null;
    const lastIndex = messages.length - 1;
    const seen = new Set();
    const out = messages.map((m, index) => {
      const last = index === lastIndex && m.role === 'assistant';
      const ask = m.role === 'assistant' ? extractAsk(m.text) : { clean: m.text, questions: null };
      if (last) next = canAnswer ? ask.next : null;
      const active = last && canAnswer && Boolean(ask.questions);
      const key = [scope, m.role, active, (m.files ?? []).join(','), (m.docs ?? []).join('/'), m.text, m.steps ? JSON.stringify(m.steps) : '', m.checkpoints ? JSON.stringify(m.checkpoints) + control + running : '', m.doubts ?? ''].join('\u0000');
      seen.add(key);
      let row = nodes.get(key);
      if (!row) {
        row = el('article', { className: m.role });
        if (m.files?.length) row.append(el('div', { className: 'files' }, m.files.map(id => mediaView(scope, { attachment: id }, tr('Ảnh đính kèm')))));
        if (m.docs?.length) row.append(el('div', { className: 'docs' }, m.docs.map(name => el('span', { className: 'doc-chip', textContent: name }))));
        if (m.steps?.length) row.append(...stepsEl(m.steps, scope));
        if (ask.clean) row.append(m.role === 'assistant' ? body(ask.clean, scope) : el('div', { className: 'plain', textContent: ask.clean }));
        if (ask.questions) row.append(askCard(ask.questions, active));
        if (ask.clean) row.append(copyEl(ask.clean));
        for (const cp of m.checkpoints ?? []) row.append(checkpointEl(cp, { control, running }));
        if (Number.isInteger(m.doubts)) row.append(el('p', { className: 'doubts', textContent: tf`${m.doubts} ý chưa khớp với bằng chứng. Xem trên máy tính.` }));
        nodes.set(key, row);
      }
      return row;
    });
    for (const key of nodes.keys()) if (!seen.has(key)) nodes.delete(key);
    return { nodes: out, next };
  }

  return {
    render,
    /** The PC's answer to a diff request. */
    diffed(ack, data) {
      const key = ack.checkpointId + '\n' + ack.path;
      const d = data.diff && data.diff.checkpointId === ack.checkpointId && data.diff.path === ack.path ? data.diff : 'error';
      diffs.set(key, d);
      for (const slot of diffSlots.get(key) ?? []) if (slot.isConnected) slot.replaceChildren(diffBody(d));
      diffSlots.delete(key);
    },
    /** The next chunk to ask the PC for, or null. */
    next() {
      if (inFlight) return null;
      for (const f of files.values()) {
        if (f.state !== 'loading') continue;
        inFlight = f;
        return { op: 'file', scope: f.scope, ...f.ref, offset: f.got };
      }
      return null;
    },
    received(data) {
      const f = inFlight;
      inFlight = null;
      if (!f) return;
      if (data.error || (!data.tooLarge && (typeof data.data !== 'string' || data.offset !== f.got))) f.state = 'error';
      else if (data.tooLarge) Object.assign(f, { state: 'large', size: data.size });
      else {
        const bytes = decode(data.data);
        f.parts.push(bytes);
        f.got += bytes.length;
        f.size = data.size;
        if (!bytes.length && f.got < f.size) f.state = 'error';
        else if (f.got >= f.size) {
          f.url = URL.createObjectURL(new Blob(f.parts, { type: data.mime || '' }));
          Object.assign(f, { state: 'done', parts: [] });
        }
      }
      paint(f);
    },
    /** A dropped connection: retry the chunk that had no answer. */
    lost() { inFlight = null; },
    reset() {
      inFlight = null;
      for (const f of files.values()) if (f.url) URL.revokeObjectURL(f.url);
      files.clear();
      nodes.clear();
      opened.clear();
      diffs.clear();
      diffSlots.clear();
    },
  };
}
