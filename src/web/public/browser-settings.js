/* Settings → Trình duyệt: the browsers agents may use. */

import { S, h, api, toast, guard, askYes, askText } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';

export async function renderBrowserSettings(box) {
  await guard(async () => {
    const { browsers, kinds, profiles } = await api('browsers');
    S.browsers = browsers;
    const reload = () => renderBrowserSettings(box);
    const openIt = (b) => guard(async () => {
      const r = await api(`browsers/${encodeURIComponent(b.id)}/open`, { method: 'POST' });
      if (b.real) toast(r.already ? tf`${b.name}: đã bật kết nối` : tf`Đã mở ${r.inspect}: bật "Remote debugging" rồi quay lại`);
      else toast(r.warning ?? (r.already ? tf`${b.name} đã mở sẵn` : tf`Đã mở ${b.name}`), Boolean(r.warning));
      reload();
    });
    const testIt = (b) => guard(async () => {
      await api(`browsers/${encodeURIComponent(b.id)}/disconnect`, { method: 'POST' });
      toast(tf`Đang nối ${b.name}: bấm "Cho phép" trong trình duyệt…`);
      const r = await api(`browsers/${encodeURIComponent(b.id)}/test`, { method: 'POST' });
      toast(tf`Đã nối ${b.name} · ${r.tabs} tab`);
      reload();
    });
    // "Kiểm tra": is the browser reachable for an agent right now (waits for an extension that is waking up)
    const checkIt = (b, btn) => guard(async () => {
      if (btn) { btn.disabled = true; btn.textContent = tr('Đang kiểm tra…'); }
      try {
        if (b.real && !b.named) toast(tf`Đang nối ${b.name}: bấm "Cho phép" nếu trình duyệt hỏi…`);
        else if (b.ext && !b.enabled) toast(tf`Đang đợi ${b.name} nối lại (tối đa 35 giây)…`);
        const r = await api(`browsers/${encodeURIComponent(b.id)}/test`, { method: 'POST' });
        toast(tf`${b.name}: kết nối tốt · ${r.tabs} tab${r.tool === 'download' ? tr(' · công cụ trình duyệt sẽ được tải ở lần agent dùng đầu tiên') : ''}`);
      } finally { reload(); }
    });
    const checkBtn = (b) => {
      const btn = h('button', { class: 'btn small', title: tr('Thử nối ngay tới trình duyệt này, như khi agent dùng nó'), onclick: () => checkIt(b, btn) }, tr('Kiểm tra'));
      return btn;
    };
    const cutIt = (b) => guard(async () => { await api(`browsers/${encodeURIComponent(b.id)}/disconnect`, { method: 'POST' }); toast(tf`Đã ngắt ${b.name}. Lần dùng sau sẽ hỏi cho phép lại.`); reload(); });
    const drop = async (b) => { if (await askYes(b.real ? tf`Bỏ tên "${b.name}"? Profile trong trình duyệt không bị đụng tới.` : tf`Bỏ ${b.name} khỏi ACVX? Hồ sơ (đăng nhập) vẫn giữ trên máy.`)) guard(async () => { await api(`browsers/${encodeURIComponent(b.id)}`, { method: 'DELETE' }); reload(); }); };
    const nameTd = (b) => h('td', { class: 'bname' }, icon('globe', { size: 14 }), ' ', h('strong', {}, b.name));
    const renameExt = async (b) => { const n = await askText(tr('Tên cho profile này (VD: Chrome công việc)'), b.name); if (n != null) guard(async () => { await api(`browsers/${encodeURIComponent(b.id)}`, { method: 'PATCH', body: { name: n } }); reload(); }); };
    const install = (k) => guard(async () => {
      const r = await api('extension', { method: 'POST', body: { kind: k } });
      toast(tf`Đã mở thư mục extension và trang tiện ích của ${k === 'edge' ? 'Edge' : 'Chrome'}`);
      steps.replaceChildren(
        h('li', {}, tr('Trong trang tiện ích vừa mở: bật '), h('strong', {}, tr('Chế độ dành cho nhà phát triển')), ' (Developer mode).'),
        h('li', {}, tr('Bấm '), h('strong', {}, tr('Tải tiện ích đã giải nén')), tr(' (Load unpacked) và chọn thư mục '), h('code', {}, r.dir), '.'),
        h('li', {}, tr('Làm vậy ở từng profile muốn cho agent dùng. Profile sẽ hiện ở bảng dưới, bấm "Đổi tên" để đặt tên.')));
      steps.hidden = false;
    });
    const steps = h('ol', { class: 'ext-steps', hidden: true });
    const extRows = browsers.filter((b) => b.ext).map((b) => h('tr', {}, nameTd(b), h('td', { class: 'hint' }, tf`${kinds[b.kind] ?? b.kind} · có extension ACVX`),
      h('td', { class: b.enabled ? 'ok' : 'hint' }, b.enabled ? tr('Đang nối') : tr('Chưa mở')),
      h('td', { class: 'bactions' }, checkBtn(b), ' ', h('button', { class: 'btn small ghost', onclick: () => renameExt(b) }, tr('Đổi tên')), ' ',
        h('button', { class: 'btn small ghost', onclick: async () => { if (await askYes(tf`Bỏ "${b.name}" khỏi ACVX? Gỡ cả extension trong profile đó để nó không nối lại.`)) guard(async () => { await api(`browsers/${encodeURIComponent(b.id)}`, { method: 'DELETE' }); reload(); }); } }, tr('Bỏ')))));
    const extBox = h('div', { class: 'ext-box' },
      h('p', {}, h('strong', {}, tr('Cách khuyên dùng: extension acm.')), tr(' Cài một lần ở mỗi profile Chrome/Edge; sau đó không phải bật Remote debugging và không bị hỏi cho phép. Agent chỉ thấy tab của chat, không thấy các tab khác của bạn.')),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => install('chrome') }, tr('Cài cho Chrome')), ' ', h('button', { class: 'btn small', onclick: () => install('edge') }, tr('Cài cho Edge'))),
      steps,
      extRows.length ? h('table', { class: 'tbl' }, h('tbody', {}, extRows)) : h('p', { class: 'hint' }, tr('Chưa có profile nào cài extension.')));
    const rows = browsers.filter((b) => !b.ext && (!b.parent || b.named)).map((b) => {
      if (b.real && !b.named) {
        return h('tr', {}, nameTd(b), h('td', { class: 'hint' }, tf`Hằng ngày · ${browsers.filter((x) => x.parent === b.id && !x.named).length} profile`),
          h('td', { class: b.enabled ? 'ok' : 'hint' }, b.enabled ? tr('Đã bật kết nối') : tr('Chưa bật kết nối')),
          h('td', { class: 'bactions' }, b.enabled
            ? [h('button', { class: 'btn small', title: tr('Nối lại ngay: trình duyệt sẽ hỏi bạn cho phép'), onclick: () => testIt(b) }, tr('Nối lại')), ' ',
              h('button', { class: 'btn small ghost', title: tr('Ngắt kết nối của ACVX với trình duyệt này'), onclick: () => cutIt(b) }, tr('Ngắt'))]
            : h('button', { class: 'btn small', title: b.inspect, onclick: () => openIt(b) }, tr('Bật kết nối'))));
      }
      if (b.named) {
        return h('tr', {}, nameTd(b), h('td', { class: 'hint' }, tf`${kinds[b.kind] ?? b.kind} của bạn · ${b.profileName}`),
          h('td', { class: b.enabled ? 'ok' : 'hint' }, b.enabled ? tr('Đã bật kết nối') : tr('Chưa bật kết nối')),
          h('td', { class: 'bactions' }, b.enabled ? [checkBtn(b), ' '] : null, h('button', { class: 'btn small ghost', onclick: () => drop(b) }, tr('Bỏ'))));
      }
      return h('tr', {}, nameTd(b), h('td', { class: 'hint' }, tf`${kinds[b.kind] ?? b.kind} · hồ sơ riêng · cổng ${b.port}`),
        h('td', { class: b.running ? 'ok' : 'hint' }, !b.installed ? tr('Chưa cài trên máy') : b.running ? tr('Đang mở') : tr('Chưa mở')),
        h('td', { class: 'bactions' }, b.running ? checkBtn(b) : h('button', { class: 'btn small', disabled: !b.installed, onclick: () => openIt(b) }, tr('Mở')), ' ', h('button', { class: 'btn small ghost', onclick: () => drop(b) }, tr('Bỏ'))));
    });

    // add: a profile you already have (Chrome/Edge của bạn), or a separate acm profile
    const name = h('input', { placeholder: tr('Đặt tên, VD: Chrome công việc'), 'aria-label': tr('Tên trình duyệt'), class: 'grow' });
    const kind = h('select', { 'aria-label': tr('Trình duyệt') },
      ...Object.entries(profiles ?? {}).map(([k, p]) => h('option', { value: k }, tf`${p.label}: profile có sẵn`)),
      ...Object.entries(kinds).map(([k, l]) => h('option', { value: k }, tf`${l}: hồ sơ riêng mới của ACVX`)));
    const prof = h('select', { 'aria-label': tr('Profile có sẵn') });
    const syncProf = () => {
      const list = profiles?.[kind.value]?.list;
      prof.hidden = !list;
      prof.replaceChildren(...(list ?? []).map((p) => h('option', { value: p.dir }, `${p.name} (${p.dir})`)));
      name.placeholder = list ? tf`Đặt tên, để trống = ${kinds[kind.value === 'real-edge' ? 'edge' : 'chrome']} · ${list[0]?.name ?? ''}` : tr('Đặt tên, VD: Chrome công việc');
    };
    kind.addEventListener('change', syncProf);
    prof.addEventListener('change', () => { const p = profiles?.[kind.value]?.list.find((x) => x.dir === prof.value); name.placeholder = tf`Đặt tên, để trống = ${p?.name ?? ''}`; });
    syncProf();
    const add = h('button', { class: 'btn small', onclick: () => guard(async () => {
      await api('browsers', { method: 'POST', body: { name: name.value, kind: kind.value, ...(prof.hidden ? {} : { profile: prof.value }) } });
      toast(tf`Đã thêm ${name.value.trim() || tr('trình duyệt')}`); reload();
    }) }, tr('+ Thêm'));
    box.replaceChildren(
      extBox,
      h('p', { class: 'hint' }, tr('Hoặc nối qua Remote debugging (trình duyệt hỏi cho phép mỗi lần ACVX khởi động):')),
      h('table', { class: 'tbl' }, h('tbody', {}, rows)),
      h('div', { class: 'row badd' }, kind, prof, name, add),
      h('p', { class: 'hint' }, tr('Profile có sẵn: dùng đúng profile Chrome/Edge bạn đang dùng (đã đăng nhập), đặt tên cho dễ chọn trong chat. Hồ sơ riêng: cửa sổ tách biệt do ACVX mở.')));
  });
}
