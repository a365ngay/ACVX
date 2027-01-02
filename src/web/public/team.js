/* Agent teams in the page: the choice per chat, the editor and the live board of a run. */

import { serverText } from './server-text.js';
import { S, app, h, api, toast, guard, DEFAULT_KINDS } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';
import { STATES } from './verdict.js';

const getKindLabel = () => ({ planner: tr('lập kế hoạch'), worker: tr('làm việc'), reviewer: 'review' });

function agentOptions(value) {
  const on = S.ov.profiles.filter((p) => p.enabled);
  const kinds = (S.ov.kinds ?? DEFAULT_KINDS).filter((k) => k.id === 'claude' || k.id === 'codex' || on.some((p) => (p.kind ?? p.provider) === k.id) || k.id === value);
  const opts = [['auto', tr('Tự chọn')], ...kinds.map((k) => [k.id, tf`${k.title ?? k.label} (mọi tài khoản)`]),
    ...on.map((p) => [p.name, tf`Tài khoản ${p.name}`])];
  return opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l));
}

async function patchTeam(patch) {
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { team: patch } });
    S.chat = r.chat;
    app.renderChatHead(); app.renderChatSettings();
  });
}

/**
 * Chat panel: only which team this chat uses, by name. What each team does and its setup
 * (roles, agents, instructions, numbers) live in Settings → Nhóm agent.
 */
export const presetName = p => p?.builtin ? tr(p.name) : p?.name;

export function teamSettings(chat) {
  const t = chat.team;
  const g = S.ov?.team ?? { mode: 'off', preset: 'default' };
  const wrap = h('div', { class: 'team-settings' });
  const nameOf = (id) => presetName(S.presets?.find((p) => p.id === id)) ?? tr('Mặc định');
  // an older chat may still carry its own roles or mode: keep it as is until another team is picked
  const legacy = !t.preset && (t.custom || t.mode === 'auto' || t.mode === 'always');
  const value = t.mode === 'off' ? 'off' : t.preset ? `p:${t.preset}` : legacy ? 'custom' : 'inherit';
  const sel = h('select', {
    'aria-label': tr('Nhóm agent của chat này'),
    onchange: (e) => {
      const v = e.target.value;
      if (v === 'custom') return;
      patchTeam(v === 'off' ? { mode: 'off', preset: null } : v === 'inherit' ? { mode: 'inherit', preset: null } : { mode: 'inherit', preset: v.slice(2) });
    },
  });
  const fill = () => {
    sel.replaceChildren(
      h('option', { value: 'inherit' }, g.mode === 'off' ? tr('Theo cài đặt chung') + ' (1 agent)' : `${tr('Theo cài đặt chung')} (${nameOf(g.preset)})`),
      h('option', { value: 'off' }, tr('Không dùng nhóm (1 agent)')),
      ...(legacy ? [h('option', { value: 'custom' }, tr('Cấu hình riêng (cũ) của chat này'))] : []),
      ...(S.presets ?? []).map((p) => h('option', { value: `p:${p.id}` }, presetName(p))));
    sel.value = value;
  };
  fill();
  if (!S.presets) api('team-presets').then((r) => { S.presets = r.presets; fill(); }).catch(() => {});
  const when = { off: tr('Mỗi tin một agent làm.'), auto: tr('Tự quyết theo từng tin: việc nhỏ một agent, việc lớn cả nhóm.'), always: tr('Mọi tin chạy cả nhóm.') }[t.effective] ?? '';
  const focus = t.preset ?? (value === 'inherit' ? g.preset : null);
  const modeLabel = { off: 'Solo · 1 agent', auto: tr('Nhóm · tự quyết'), always: tr('Nhóm · luôn chạy') }[t.effective];
  // The explanation sits in tooltips: the panel keeps one row for the picker.
  const about = `${when} ${tr('Gõ /team hoặc /solo ở đầu tin để chọn riêng tin đó.')}`;
  sel.title = about;
  const edit = tr('Xem nhóm làm việc thế nào, sửa trong Cài đặt');
  wrap.append(
    h('div', { class: 'team-head' },
      h('b', {}, tr('Nhóm agent')),
      modeLabel ? h('span', { class: `pill${t.effective === 'off' ? '' : ' on'}`, title: `${tr('Chế độ đang áp dụng cho chat này')}: ${about}` }, modeLabel) : null),
    h('div', { class: 'team-pick' }, sel,
      h('button', {
        type: 'button', class: 'btn ghost icon small', title: edit, 'aria-label': edit,
        onclick: () => { S.teamFocus = focus; app.openSettings('team'); },
      }, icon('settings', { size: 14 }))));
  return wrap;
}

const getAgentName = () => ({ auto: tr('tự chọn'), claude: 'Claude', codex: 'Codex', gemini: 'Gemini', agy: 'Antigravity', zcli: 'ZCode', glm: 'GLM', deepseek: 'DeepSeek', custom: tr('API tuỳ chỉnh') });
const agentName = (a) => getAgentName()[a] ?? tf`tài khoản ${a}`;

/** How a team works, step by step, in plain words. */
export function teamFlow(team, builtin) {
  const planner = team.roles.find((r) => r.kind === 'planner');
  const reviewer = team.roles.find((r) => r.kind === 'reviewer');
  const workers = team.roles.filter((r) => r.kind === 'worker');
  const note = (r) => [
    r.instructions ? h('div', { class: 'hint flow-note' }, r.instructions) : null,
    r.commands?.length ? h('div', { class: 'hint flow-note' }, tf`Được chạy không cần hỏi: ${r.commands.join(', ')}`) : null,
  ];
  const who = (r) => h('b', {}, `${builtin ? tr(r.label) : r.label} `, h('span', { class: 'hint' }, `(${agentName(r.agent)})`));
  const facts = [planner ? tr('1 lập kế hoạch') : null, tf`${workers.length} vai làm việc`, reviewer ? '1 review' : null,
    `${tr('song song')} ${team.parallel}`, tf`tối đa ${team.maxTasks} task`].filter(Boolean).join(' · ');
  return h('div', { class: 'team-flow-wrap' }, h('p', { class: 'hint team-facts' }, facts), h('ol', { class: 'team-flow' },
    planner ? h('li', {}, who(planner), tf` đọc yêu cầu và chia thành tối đa ${team.maxTasks} task${team.stream ? tr(', gửi từng task đi làm ngay khi vừa chốt') : ''}.`, ...note(planner)) : null,
    h('li', {}, tf`Làm các task, tối đa ${team.parallel} task cùng lúc${team.isolate ? tr(', mỗi task trong một bản sao git riêng rồi gộp lại') : ''}:`,
      h('ul', {}, ...workers.map((r) => h('li', {}, who(r), ...note(r))))),
    reviewer ? h('li', {}, who(reviewer), team.reviewRounds ? tf` kiểm kết quả; chưa đạt thì giao sửa lại, tối đa ${team.reviewRounds} vòng.` : tr(' kiểm kết quả (không có vòng sửa).'), ...note(reviewer)) : null));
}

/** Editor for one team's setup; calls onChange with the whole new team. */
export function teamEditor(team, onChange) {
  const wrap = h('div', { class: 'team-settings' });
  const roles = team.roles.map((r) => ({ ...r }));
  const commit = (patch) => onChange({ ...team, roles, ...patch });
  const save = () => commit({ roles });
  for (const [i, r] of roles.entries()) {
    const removable = r.kind === 'worker' && roles.filter((x) => x.kind === 'worker').length > 1;
    wrap.append(h('div', { class: 'role' },
      h('div', { class: 'role-head' },
        h('input', { class: 'role-label', value: r.label, 'aria-label': tr('Tên vai'), onchange: (e) => { r.label = e.target.value; save(); } }),
        h('span', { class: 'hint' }, getKindLabel()[r.kind]),
        removable ? h('button', { class: 'btn ghost icon', title: tr('Bỏ vai này'), 'aria-label': tf`Bỏ vai ${r.label}`, onclick: () => { roles.splice(i, 1); save(); } }, '×') : null),
      h('select', { 'aria-label': `Agent cho ${r.label}`, onchange: (e) => { r.agent = e.target.value; save(); } }, ...agentOptions(r.agent)),
      h('textarea', { class: 'role-instr', rows: 2, placeholder: tr('Chỉ dẫn riêng cho vai này (tuỳ chọn)'), onchange: (e) => { r.instructions = e.target.value; save(); } }, r.instructions),
      r.kind === 'planner' ? null : h('input', {
        class: 'role-cmds', value: (r.commands ?? []).join(', '), placeholder: tr('Lệnh Claude được chạy không cần hỏi, VD: npm, ffmpeg (tuỳ chọn)'),
        'aria-label': tf`Lệnh được phép cho ${r.label}`,
        title: tr('Claude chạy các lệnh bắt đầu bằng những chương trình này mà không hỏi; lệnh khác vẫn hiện thẻ Cho phép/Từ chối. Codex chạy lệnh theo sandbox của nó.'),
        onchange: (e) => { r.commands = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); save(); },
      })));
  }
  const num = (key, min, max) => h('input', { type: 'number', min, max, value: team[key], class: 'num', onchange: (e) => commit({ [key]: Number(e.target.value) }) });
  const cap = (key, min, max) => h('input', { type: 'number', min, max, value: team.limits?.[key] || '', class: 'num', onchange: (e) => commit({ limits: { ...team.limits, [key]: Number(e.target.value) } }) });
  const addWorker = () => {
    roles.splice(roles.findIndex((r) => r.kind === 'reviewer'), 0, { id: `worker${Date.now() % 100000}`, label: tr('Agent làm việc'), kind: 'worker', agent: 'auto', instructions: '' });
    save();
  };
  // numbers and git/stream switches are rarely touched: keep them folded, remembering the fold across saves
  const adv = h('details', { class: 'team-adv', open: Boolean(S.teamAdvOpen), ontoggle: (e) => { S.teamAdvOpen = e.target.open; } },
    h('summary', {}, h('b', {}, tr('Tuỳ chọn nâng cao')),
      h('span', { class: 'hint' }, tf` · song song ${team.parallel}, tối đa ${team.maxTasks} task, ${team.reviewRounds} vòng sửa${team.isolate ? tr(', worktree riêng') : ''}${team.stream ? tr(', chạy ngay khi có task') : ''}${team.experience === 'apply' ? tr(', áp dụng kinh nghiệm') : team.experience === 'off' ? tr(', không ghi kinh nghiệm') : ''}${team.probe ? tr(', thử hai cách') : ''}`)),
    h('div', { class: 'grid3' },
      h('label', { class: 'field' }, tr('Chạy song song'), num('parallel', 1, 4)),
      h('label', { class: 'field' }, tr('Tối đa task'), num('maxTasks', 1, 8)),
      h('label', { class: 'field' }, tr('Vòng sửa'), num('reviewRounds', 0, 3))),
    h('div', { class: 'grid3' },
      h('label', { class: 'field' }, tr('Tối đa lượt gọi agent'), cap('calls', 3, 200)),
      h('label', { class: 'field' }, tr('Tối đa phút'), cap('minutes', 1, 600)),
      h('label', { class: 'field' }, tr('Tối đa token mới'), cap('tokens', 1000, 1e9))),
    h('p', { class: 'hint' }, tr('Để trống: không giới hạn. Hết mức thì nhóm không giao thêm việc, giữ phần đã làm và báo chưa kiểm chứng nếu chưa kịp review. Phút và token chỉ biết sau mỗi lượt nên có thể vượt một ít.')),
    h('label', { class: 'field', title: tr('Cổng tích hợp: ACVX tự chạy lệnh kiểm tra của dự án trên kết quả đã gộp, trước mỗi vòng review. Chưa qua thì nhóm không được tính là đạt.') },
      tr('Trước khi tính là xong'),
      h('select', { onchange: (e) => commit({ gate: e.target.value }) },
        ...[['off', tr('Chỉ agent review')], ['check', tr('Chạy lệnh kiểm tra của dự án')], ['hold', tr('Làm trong bản sao, kiểm tra, chờ bạn duyệt')]]
          .map(([v, label]) => h('option', { value: v, selected: (team.gate ?? 'off') === v }, label)))),
    team.gate === 'hold' ? h('p', { class: 'hint' }, tr('Dự án chỉ thay đổi khi bạn bấm áp dụng. Cần thư mục là repo git có ít nhất một commit.')) : null,
    h('label', { class: 'check', title: tr('Mỗi task song song chạy trong một bản sao riêng của dự án (git worktree) rồi gộp lại, nên các agent không giẫm lên file của nhau. Cần thư mục là repo git có ít nhất một commit.') },
      h('input', { type: 'checkbox', checked: Boolean(team.isolate), onchange: (e) => commit({ isolate: e.target.checked }) }),
      tr('Mỗi task một worktree riêng (git), gộp lại khi xong')),
    h('label', { class: 'check', title: tr('Agent lập kế hoạch gửi từng task ngay khi chốt xong; task đó bắt đầu chạy trong lúc kế hoạch còn đang viết. Nhanh hơn với việc nhiều phần độc lập (ảnh, section, cảnh).') },
      h('input', { type: 'checkbox', checked: Boolean(team.stream), onchange: (e) => commit({ stream: e.target.checked }) }),
      tr('Bắt đầu task ngay khi kế hoạch vừa có (không chờ lập xong)')),
    h('label', { class: 'field', title: tr('Sau mỗi vòng sửa, agent review so sánh trước và sau để ghi lại thay đổi nào giúp ích và rút tối đa một bài học cho dự án. Khi áp dụng, agent lập kế hoạch thấy tối đa 3 bài học khớp yêu cầu, chỉ để tham khảo.') },
      tr('Kinh nghiệm thực thi'),
      h('select', { onchange: (e) => commit({ experience: e.target.value }) },
        ...[['off', tr('Tắt')], ['shadow', tr('Chỉ ghi nhận')], ['apply', tr('Ghi nhận và áp dụng')]]
          .map(([v, label]) => h('option', { value: v, selected: (team.experience ?? 'shadow') === v }, label)))),
    h('label', { class: 'check', title: tr('Agent lập kế hoạch được đánh dấu tối đa một task khó. Hai agent làm task đó song song theo hai cách (quy trình và kiến thức chuyên môn), mỗi bản trong một git worktree, rồi agent review chọn bản tốt hơn. Tốn gần gấp đôi cho task đó; cần thư mục là repo git có ít nhất một commit.') },
      h('input', { type: 'checkbox', checked: Boolean(team.probe), onchange: (e) => commit({ probe: e.target.checked }) }),
      tr('Thử hai cách làm cho task khó nhất rồi chọn bản tốt hơn')));
  wrap.append(
    h('button', { class: 'btn small ghost', style: 'justify-self:start', onclick: addWorker }, tr('+ Thêm vai làm việc')),
    adv,
    h('p', { class: 'hint' }, tr('Task song song được chia theo file khác nhau. Agent hết quota tự chuyển tài khoản như chat thường.')));
  return wrap;
}

/** Role id → its label in the teams this page knows; falls back to the id. */
function roleLabel(id) {
  for (const p of S.presets ?? []) {
    const r = p.team?.roles?.find((x) => x.id === id);
    if (r) return r.label;
  }
  return S.chat?.team?.roles?.find?.((x) => x.id === id)?.label ?? id ?? '—';
}

/** Live board for one team run: overall progress, plan, each task (owner, deps, files, state, error), review. */
export function teamBoard(box) {
  const progress = h('progress', { class: 'tb-progress', max: 1, value: 0, 'aria-label': tr('Tiến độ nhóm agent') });
  const count = h('span', { class: 'tb-count hint', role: 'status', 'aria-live': 'polite' }, tr('đang chia việc…'));
  const el = h('div', { class: 'team-board' },
    h('div', { class: 'tb-title' }, tr('Nhóm agent'), h('span', { class: 'pulse' }), count),
    progress);
  box.append(el);
  const steps = app.runningSteps();
  const lanes = new Map();
  const tasks = new Map(); // task id -> last status
  const st = { running: tr('đang chạy'), done: 'xong', failed: tr('lỗi'), aborted: tr('đã dừng'), waiting: tr('chờ'), blocked: tr('bị chặn'), unverified: tr('chưa kiểm chứng') };
  const refresh = () => {
    const all = [...tasks.values()];
    if (!all.length) return;
    const n = (s) => all.filter((x) => x === s).length;
    const done = n('done');
    progress.max = all.length;
    progress.value = done;
    count.textContent = [`${done}/${all.length} task xong`, n('running') ? tf`${n('running')} đang chạy` : '', n('failed') ? tf`${n('failed')} lỗi` : '', n('blocked') ? `${n('blocked')} ${tr('bị chặn')}` : '', n('aborted') ? tf`${n('aborted')} đã dừng` : '']
      .filter(Boolean).join(' · ');
  };
  const lane = (key, title, meta = null) => {
    if (lanes.has(key)) return lanes.get(key);
    const status = h('span', { class: 'tb-status' }, tr('chờ'));
    const who = h('span', { class: 'tb-who' });
    const err = h('div', { class: 'tb-error bad', hidden: true, role: 'alert' });
    const log = h('div', { class: 'tb-log' });
    const node = h('details', { class: 'tb-lane' },
      h('summary', {}, h('span', { class: 'tb-name' }, title), who, status), meta, err, log);
    el.append(node);
    const L = {
      node, status, who, log, state: 'waiting',
      set(s, text) { L.state = s; status.textContent = text ?? st[s] ?? s; status.className = `tb-status ${s}`; },
      fail(msg) {
        if (!msg) return;
        err.hidden = false;
        err.textContent = tf`Lỗi: ${msg}`;
        status.title = msg;
        node.open = true; // errors are shown, not hidden behind a click
      },
    };
    lanes.set(key, L);
    return L;
  };
  const addLog = (L, text, cls = '') => {
    L.log.append(h('div', { class: cls }, text));
    while (L.log.children.length > 60) L.log.firstChild.replaceWith();
  };
  const ownerMeta = (label) => (label ? h('div', { class: 'tb-meta hint' }, tr('Phụ trách: '), h('b', {}, label)) : null);
  const taskLane = (t) => {
    const files = t.files ?? [];
    const L = lane(t.id, t.title ? `${t.id} · ${t.title}` : t.id, h('div', { class: 'tb-meta hint' },
      h('span', {}, tr('Phụ trách: '), h('b', {}, roleLabel(t.role))),
      t.after?.length ? h('span', {}, tf` · Cần xong trước: ${t.after.join(', ')}`) : null,
      files.length ? h('span', { class: 'mono', title: files.join('\n') }, ` · ${files.length > 3 ? `${files.slice(0, 3).join(', ')} +${files.length - 3}` : files.join(', ')}`) : null));
    if (!tasks.has(t.id)) { tasks.set(t.id, 'waiting'); L.set('waiting', t.after?.length ? tf`chờ ${t.after.join(', ')}` : tr('chờ')); refresh(); }
    return L;
  };
  return {
    handle(ev) {
      if (ev.type === 'team') {
        if (ev.phase === 'plan') {
          const L = lane('plan', tr('Chia việc'), ownerMeta(ev.label));
          if (ev.profile) L.who.textContent = ` · ${ev.profile}`;
          // stream mode: one task settled while the plan is still being written, it starts now
          if (ev.status === 'task') { taskLane(ev.task); addLog(L, `→ ${ev.task.id} · ${ev.task.title}`); return; }
          if (ev.status === 'skipped') {
            L.set('done', tr('việc nhỏ: 1 agent'));
            count.textContent = tr('việc nhỏ: một agent làm');
            progress.hidden = true;
            el.querySelector('.pulse')?.replaceWith();
            return;
          }
          L.set(ev.status);
          if (ev.status === 'done') {
            if (ev.summary) addLog(L, ev.summary);
            if (ev.fallback) addLog(L, tr('Không đọc được kế hoạch chi tiết, chạy theo phương án dự phòng.'), 'warn');
            for (const t of ev.tasks) taskLane(t);
          }
          if (ev.error) { L.fail(serverText(ev.error)); count.textContent = tr('chia việc bị lỗi'); }
        } else if (ev.phase === 'task') {
          const L = lanes.get(ev.id) ?? taskLane({ id: ev.id });
          L.set(ev.status, `${ev.fix ? tr('sửa: ') : ''}${st[ev.status] ?? ev.status}`);
          if (ev.profile) L.who.textContent = ` · ${ev.profile}`;
          tasks.set(ev.id, ev.status);
          if (ev.error) { L.fail(serverText(ev.error)); }
          refresh();
        } else if (ev.phase === 'probe') {
          const L = lanes.get(ev.id) ?? taskLane({ id: ev.id });
          if (ev.status === 'running') addLog(L, tr('Thử hai cách làm song song: A (quy trình) và B (kiến thức chuyên môn)'));
          else if (ev.pick) addLog(L, ev.why ? tf`Agent review chọn bản ${ev.pick}: ${ev.why}` : tf`Giữ bản ${ev.pick}`);
          else addLog(L, ev.kept?.length ? tr('Review chưa chọn được: chưa gộp gì, giữ cả hai bản') : tr('Không bản nào hoàn tất'), 'warn');
          for (const b of ev.borrow ?? []) addLog(L, `+ ${b}`);
        } else if (ev.phase === 'gate') {
          const L = lane(`gate${ev.round ?? 0}`, tr('Cổng tích hợp'));
          if (ev.status === 'running') { L.set('running'); addLog(L, ev.command); return; }
          L.set(ev.state === 'failed' ? 'failed' : ev.state === 'unverified' ? 'unverified' : 'done', tr(STATES[ev.state]));
          if (ev.counts) addLog(L, tf`test: ${ev.counts.passed} đạt, ${ev.counts.failed} lỗi, ${ev.counts.skipped} bỏ qua`);
          if (ev.state === 'failed' && ev.output?.trim()) addLog(L, ev.output.trim().slice(-800), 'warn');
        } else if (ev.phase === 'strategy') {
          addLog(lanes.get(ev.id) ?? taskLane({ id: ev.id }), tr('Bị trả lại lần hai: yêu cầu đổi cách làm, tìm nguyên nhân gốc và tái hiện lỗi trước khi sửa'), 'warn');
        } else if (ev.phase === 'review') {
          const L = lane(`review${ev.round ?? 0}`, ev.round ? tf`Review lại (vòng ${ev.round + 1})` : 'Review', ownerMeta(ev.label));
          if (ev.profile) L.who.textContent = ` · ${ev.profile}`;
          if (ev.status === 'done') L.set(ev.ok ? 'done' : 'failed', ev.ok ? tr('đạt') : tf`cần sửa ${ev.fixes.length}`);
          else L.set(ev.status);
          if (ev.summary) addLog(L, ev.summary);
          for (const f of ev.fixes ?? []) addLog(L, `[${f.task}] ${f.detail}`, 'warn');
          if (ev.error) { L.fail(serverText(ev.error)); }
        }
        return;
      }
      const key = ev.task === 'review' ? ([...lanes.keys()].filter((k) => k.startsWith('review')).pop() ?? 'review0') : ev.task;
      const L = lanes.get(key) ?? lane(key, key);
      if (ev.type === 'agent') L.who.textContent = ` · ${ev.profile}`;
      else if (ev.type === 'tool-output') steps.print(ev);
      else if (ev.type === 'tool-end') steps.end(ev);
      else if (ev.type === 'tool') { const row = app.toolRow(ev); steps.add(ev, row); L.log.append(row); while (L.log.children.length > 60) L.log.firstChild.replaceWith(); }
      else if (ev.type === 'text') addLog(L, ev.text.length > 400 ? `${ev.text.slice(0, 400)}…` : ev.text);
    },
    finish(r) {
      el.querySelector('.pulse')?.replaceWith();
      steps.clear();
      // a stopped or failed run leaves no lane claiming it is still working
      if (!r?.ok) {
        for (const L of lanes.values()) if (L.state === 'running' || L.state === 'waiting') L.set('aborted', r?.aborted ? tr('đã dừng') : tr('không chạy'));
        for (const [id, s] of tasks) if (s === 'running' || s === 'waiting') tasks.set(id, 'aborted');
        refresh();
        if (r?.error?.message && !r.aborted) count.textContent += ` · ${serverText(r.error.message)}`;
      }
      if (r?.cost) toast(tf`Nhóm agent · $${r.cost.toFixed(4)}`);
    },
  };
}
