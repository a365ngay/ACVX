import { tr, tf } from './i18n.js';
// What a phone with control can change, like the desktop composer: agent, model and effort of the
// chat, and the queue of messages waiting for the running turn.
const $ = id => document.getElementById(id);
const option = (value, text, selected) => Object.assign(document.createElement('option'), { value, textContent: text, selected });
const OTHER = '\u0000other';

export function controls(request) {
  let options = null, prov = null, data = null;

  function chosenProvider() {
    const ids = Object.keys(options?.providers ?? {});
    if (prov && ids.includes(prov)) return prov;
    return options?.next?.provider ?? options?.profiles.find(p => p.name === options.current)?.provider ?? ids[0];
  }
  function modelLabel(id, model) {
    if (!model) return null;
    return options.providers[id]?.models.find(m => m.id === model)?.label ?? model;
  }
  function paintButton() {
    const button = $('agent');
    button.hidden = !options;
    if (!options) return;
    const id = options.next?.provider ?? chosenProvider();
    const o = options.overrides[id] ?? {};
    const model = modelLabel(id, options.next?.model ?? o.model) ?? tr('Model mặc định');
    const effort = options.next?.effort ?? o.effort;
    const who = options.pinned ? options.current : tr('Tự động');
    button.textContent = [who, model, effort].filter(Boolean).join(' · ') + ' ▾';
    button.setAttribute('aria-label', tf`Agent ${who}, model ${model}${effort ? ', effort ' + effort : ''}. Bấm để đổi`);
  }
  function paintSheet() {
    if (!options || !$('picker').open) return;
    $('pick-agent').replaceChildren(option('', tr('Tự động · đổi khi hết quota'), !options.pinned),
      ...options.profiles.map(p => option(p.name, p.name + ' · ' + (options.providers[p.provider]?.label ?? p.provider),
        options.pinned && options.current === p.name)));
    const id = chosenProvider();
    const ids = Object.keys(options.providers);
    $('pick-prov-row').hidden = ids.length < 2;
    $('pick-prov').replaceChildren(...ids.map(x => option(x, options.providers[x].label, x === id)));
    const info = options.providers[id];
    const o = options.overrides[id] ?? {};
    const list = info?.models ?? [];
    $('pick-model').replaceChildren(
      option('', tr('Mặc định') + (info?.model ? ' (' + modelLabel(id, info.model) + ')' : ''), !o.model),
      ...list.map(m => option(m.id, m.label === m.id ? m.id : m.label + ' · ' + m.id, o.model === m.id)),
      ...(o.model && !list.some(m => m.id === o.model) ? [option(o.model, o.model + tr(' (tự nhập)'), true)] : []),
      option(OTHER, tr('Nhập tên model khác…'), false));
    const efforts = list.find(m => m.id === (o.model ?? info?.model))?.efforts ?? info?.efforts ?? [];
    $('pick-effort').hidden = !efforts.length;
    $('pick-effort').querySelector('.seg').replaceChildren(...[[null, tr('Mặc định')], ...efforts.map(e => [e, e])].map(([value, label]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      b.setAttribute('aria-pressed', String((o.effort ?? null) === value));
      b.onclick = () => request('settings', { provider: id, effort: value });
      return b;
    }));
  }
  $('agent').onclick = () => {
    if (!options) return;
    prov = null;
    $('picker').showModal();
    paintSheet();
  };
  $('picker-close').onclick = () => $('picker').close();
  $('picker').onclick = e => { if (e.target === $('picker')) $('picker').close(); };
  $('pick-agent').onchange = () => request('settings', { profile: $('pick-agent').value });
  $('pick-prov').onchange = () => { prov = $('pick-prov').value; paintSheet(); };
  $('pick-model').onchange = () => {
    const id = chosenProvider();
    let model = $('pick-model').value;
    if (model === OTHER) {
      model = prompt(tr('Tên model (id đầy đủ hoặc alias):'), options.overrides[id]?.model ?? '')?.trim();
      if (!model) return paintSheet();
    }
    request('settings', { provider: id, model: model || null });
  };

  function paintQueue() {
    const list = data?.queue ?? [];
    $('queue').hidden = !list.length;
    if (!list.length) return;
    const idle = !data.turn;
    const handed = list.filter(q => q.inject).length;
    $('queue-info').textContent = idle ? tf`${list.length} tin chưa gửi`
      : handed === list.length ? tr('Agent đang đọc tin của bạn') : tf`${list.length} tin chờ gửi khi lượt này xong`;
    $('flush').hidden = list[0].unknown || list[0].held || (!idle && handed === list.length);
    $('flush').textContent = idle ? tr('Gửi ngay') : tr('Dừng và gửi');
    $('unqueue').hidden = !idle && handed === list.length;
    $('queue-list').replaceChildren(...list.map(q => {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('span'), { textContent: q.text.replace(/\s+/g, ' ') + (q.files ? tf` · ${q.files} tệp` : '') }));
      if (q.unknown || q.held) {
        const again = Object.assign(document.createElement('button'), { type: 'button', textContent: tr('Gửi lại') });
        again.onclick = () => { if (q.held || confirm(tr('Tin này đã chuyển cho agent nhưng không có xác nhận. Gửi lại có thể làm agent nhận hai lần.'))) request('resend', { queueId: q.id }); };
        li.append(Object.assign(document.createElement('small'), { textContent: q.held ? tr('chưa gửi: Telegram không còn được giao việc cho dự án này') : tr('chưa rõ đã nhận') }), again);
      }
      if (q.inject && !idle) li.append(Object.assign(document.createElement('small'), { textContent: tr('đang chèn') }));
      else {
        const x = Object.assign(document.createElement('button'), { type: 'button', textContent: '×' });
        x.setAttribute('aria-label', tr('Bỏ tin khỏi hàng chờ: ') + q.text.slice(0, 40));
        x.onclick = () => request('unqueue', { queueId: q.id });
        li.append(x);
      }
      return li;
    }));
  }
  // a turn cut off on the PC: why it waits, and the same "go on" as there
  function paintResume() {
    const it = !data?.turn && data?.interrupted;
    $('resume').hidden = !it;
    if (!it) return;
    const why = it.ask === 'undo' ? tr('Chưa chạy vì chưa giữ được trạng thái thư mục để hoàn tác, nên ACVX chờ bạn') : it.ask === 'team' ? tr('Lượt nhóm sẽ chạy lại từ đầu, nên ACVX chờ bạn') : it.ask ? tr('Có bước chưa rõ đã xong hay chưa, nên ACVX chờ bạn') : tr('Bị ngắt');
    $('resume-info').textContent = why + (it.steps?.length ? ': ' + it.steps.join(', ') : '');
  }
  $('resume-go').onclick = () => request('resume');
  $('flush').onclick = () => {
    if (data?.turn && !confirm(tr('Dừng lượt đang chạy rồi gửi các tin đang chờ?'))) return;
    request('flush', { turn: data?.turn });
  };
  $('unqueue').onclick = () => request('unqueue', { queueId: 'all' });

  return {
    render(next) {
      data = next;
      options = next.options ?? null;
      paintButton();
      paintSheet();
      paintQueue();
      paintResume();
      if (!options && $('picker').open) $('picker').close();
    },
    reset() {
      data = options = null;
      $('agent').hidden = $('queue').hidden = $('resume').hidden = true;
      if ($('picker').open) $('picker').close();
    },
  };
}
