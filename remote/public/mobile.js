import { tr, tf, localizeTemplate } from './i18n.js';
import { serverText } from './server-text.js';
import { agree, endpoint, identity, importKey, inviteRoom, nonce, open, seal } from './wire.js';
import { actions } from './actions.js';
import { createView } from './view.js';
import { controls } from './controls.js';

localizeTemplate(document);

const $ = id => document.getElementById(id);
const origin = location.origin;
const invitation = new URLSearchParams(location.hash.slice(1)).get('pair');
history.replaceState(null, '', '/');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
const store = new Promise((resolve, reject) => {
  const req = indexedDB.open('acvx-remote', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('links');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => resolve(req.result);
});
async function device(value) {
  const db = await store;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('links', value === undefined ? 'readonly' : 'readwrite');
    const links = tx.objectStore('links');
    const request = value === undefined ? links.get('active') : value ? links.put(value, 'active') : links.delete('active');
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
function notice(message = '') {
  $('notice').textContent = serverText(message);
  $('notice').hidden = !message;
}
function status(text, live = false) {
  $('status').textContent = text;
  $('status').toggleAttribute('data-live', live);
  for (const id of ['send', 'stop', 'allow', 'deny', 'push', 'chats', 'agent', 'flush', 'unqueue', 'resume-go', 'newchat']) $(id).disabled = !live;
}
$('forget').onclick = async () => {
  if (!confirm(tr('Xoá kết nối trên điện thoại này? Bạn cũng có thể thu hồi quyền trên PC.'))) return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const sub = await registration?.pushManager?.getSubscription();
    await sub?.unsubscribe();
  } catch { /* The PC can also revoke the registration. */ }
  await device(null);
  location.replace('/');
};
$('join').onsubmit = e => {
  e.preventDefault();
  const url = new URL($('link').value);
  if (url.origin !== origin || !/^#pair=[\w-]{87}$/.test(url.hash)) return notice(tr('Liên kết không thuộc Relay này.'));
  location.replace('/' + url.hash);
  location.reload();
};

let current, challenge, version, turn, pending, action, candidate, pairTimer, approved = false;
let scope, optionsStamp;
const features = actions(request, notice);
const panel = controls(request);
const view = createView({ notice, send: text => request('send', { text }), query: (op, fields) => request(op, fields) });
let nextFile = 0;
$('suggest').onclick = () => {
  const text = $('suggest').dataset.text;
  if (!text || $('text').readOnly) return;
  $('text').value = text;
  $('text').oninput();
  $('text').focus();
};
function lockSwitch(locked) {
  $('text').readOnly = locked;
  for (const id of ['pick', 'send', 'stop', 'allow', 'deny', 'chats', 'agent', 'flush', 'unqueue', 'resume-go', 'newchat']) $(id).disabled = locked;
}
$('newchat').onclick = () => {
  if (features.hasDraft()) return notice(tr('Gửi hoặc xoá bản nháp trước khi mở chat mới.'));
  if ($('chats').options.length >= 20) return notice(tr('Điện thoại đã có 20 chat. Thu hồi và ghép lại trên PC để thay danh sách.'));
  if (request('newchat')) lockSwitch(true);
};
$('chats').onchange = () => {
  const target = $('chats').value;
  $('chats').value = scope;
  if (features.hasDraft()) return notice(tr('Gửi hoặc xoá bản nháp trước khi đổi chat.'));
  if (request('read', { scope: target, version: null })) lockSwitch(true);
};
function render(data) {
  if (data.error) return notice(data.error);
  const stamp = JSON.stringify(data.scopes);
  if (stamp !== optionsStamp) {
    $('chats').replaceChildren(...data.scopes.map(s => {
      const option = document.createElement('option');
      option.value = s.chat;
      option.textContent = (s.waiting ? tr('Cần duyệt · ') : s.running ? tr('Đang chạy · ') : '') + s.title;
      return option;
    }));
    optionsStamp = stamp;
  }
  $('chats').hidden = data.scopes.length < 2;
  $('chats').value = data.scope;
  const switching = scope !== data.scope;
  scope = data.scope;
  features.render(data);
  if (!data.messages) return;
  version = data.version;
  turn = data.turn;
  $('pair').hidden = true;
  $('thread').hidden = $('controls').hidden = false;
  $('title').textContent = data.title;
  $('compose').hidden = !data.control;
  $('newchat').hidden = !data.control;
  $('stop').hidden = !turn;
  panel.render(data);
  const live = data.live?.background?.length ? tr('Chờ ') + data.live.background.length + tr(' tác vụ chạy ngầm') : serverText(data.live?.status);
  $('activity').textContent = [data.agent, turn ? live || tr('Đang chạy') : tr('Sẵn sàng'), data.control ? '' : data.canApprove ? tr('Xem và duyệt') : tr('Chỉ xem'),
    data.queued ? data.queued + tr(' tin chờ') : ''].filter(Boolean).join(' · ');
  const thread = $('thread');
  const bottom = thread.scrollHeight - thread.clientHeight - thread.scrollTop < 90;
  const { nodes, next } = view.render(data.messages, { scope, canAnswer: Boolean(data.control && !turn), control: Boolean(data.control), running: Boolean(turn) });
  $('suggest').hidden = !next;
  $('suggest').dataset.text = next ?? '';
  $('suggest').textContent = next ? '↳ ' + next : '';
  if (data.partial || !nodes.length) {
    const info = document.createElement('small');
    info.textContent = data.partial ? tr('Đang hiển thị phần gần nhất của chat.') : tr('Chat này chưa có tin nhắn.');
    nodes.unshift(info);
  }
  thread.replaceChildren(...nodes);
  if (bottom || switching) thread.scrollTop = thread.scrollHeight;
}
function request(op, fields = {}) {
  if (!challenge || current?.readyState !== 1 || action || pending?.manual) return notice(tr('Đợi kết nối sẵn sàng rồi thử lại.'));
  notice();
  action = { op, scope, ...fields };
  tick();
  return true;
}
$('stop').onclick = () => request('stop', { turn });
$('text').oninput = () => {
  $('text').style.height = 'auto';
  $('text').style.height = $('text').scrollHeight + 'px';
};

let link, nextRead = 0, reconnect;
async function tick() {
  if (pending && Date.now() - pending.at > (['file', 'upload'].includes(pending.op) ? 30000 : 6500)) current?.close();
  if (current?.readyState !== 1 || pending || (!action && document.hidden)) return;
  // Reads keep their pace; picture and video chunks fill the gaps, spaced to respect the Relay's rate limit.
  const due = Date.now() >= nextRead || !challenge;
  const chunk = !action && !due && Date.now() >= nextFile ? (features.nextUpload() ?? view.next()) : null;
  if (!action && !due && !chunk) return;
  const ws = current;
  const msg = action ?? chunk ?? { op: challenge ? 'read' : 'hello' };
  pending = { ...msg, manual: Boolean(action), id: nonce(), at: Date.now() };
  action = null;
  try {
    const frame = await seal(link.key, 'phone', { scope, version, ...msg, challenge, id: pending.id });
    if (current === ws && ws.readyState === 1) ws.send(frame);
  } catch { ws.close(); }
}
function listen() {
  const ws = current = new WebSocket(endpoint(origin, link.room, 'phone'));
  ws.onopen = () => { nextRead = 0; tick(); };
  ws.onerror = () => ws.close();
  ws.onclose = () => {
    if (current !== ws) return;
    if (pending?.manual || action) notice(tr('Mất kết nối. Kiểm tra lịch sử trước khi gửi lại.'));
    view.lost();
    features.lost();
    pending = action = challenge = null;
    lockSwitch(false);
    if (approved) {
      version = turn = null;
      $('thread').replaceChildren();
      $('chats').replaceChildren();
      optionsStamp = null;
      $('chats').hidden = true;
      features.reset();
      panel.reset();
      view.reset();
      $('suggest').hidden = true;
      $('title').textContent = 'ACVX Remote';
      $('thread').hidden = $('controls').hidden = $('newchat').hidden = true;
      $('pair').hidden = false;
      $('code').textContent = '';
      $('heading').textContent = tr('Đang tìm PC');
      $('guide').textContent = tr('Kiểm tra kết nối và quyền truy cập trên PC. Nếu đã thu hồi quyền, chọn Ngắt để ghép nối lại.');
    }
    status(approved ? tr('Đang kết nối lại…') : tr('Đang chờ duyệt…'));
    reconnect = setTimeout(listen, 2000);
  };
  ws.onmessage = async e => {
    let data;
    try { data = await open(link.key, 'desktop', e.data); } catch { return; }
    if (ws !== current || !pending || data.id !== pending.id) return;
    const ack = pending;
    pending = null;
    if (ack.manual && ['read', 'newchat'].includes(ack.op)) lockSwitch(false);
    challenge = data.challenge;
    if (ack.op === 'upload') {
      features.uploaded(data);
      nextFile = Date.now() + 250;
      if (!data.error) render(data);
      if (action) tick();
      return;
    }
    if (ack.op === 'file') {
      view.received(data);
      nextFile = Date.now() + 450;
      if (action) tick();
      return;
    }
    if (!approved) {
      approved = true;
      clearInterval(pairTimer);
      candidate?.close();
      device(link).catch(() => notice(tr('Không thể lưu ghép nối trên máy này.')));
    }
    if (ack.op === 'send' && !data.error) features.sent(ack);
    if (ack.op === 'diff') view.diffed(ack, data);
    if (ack.op === 'undo' && data.undo) {
      const kept = data.undo.conflicts.length;
      notice(tf`Đã hoàn tác ${data.undo.files} tệp` + (kept ? tf`, giữ nguyên ${kept} tệp đã bị sửa tiếp: ${data.undo.conflicts.slice(0, 3).join(', ')}` : '.') + (data.undo.large ? ' ' + tf`${data.undo.large} tệp quá lớn được giữ nguyên.` : '')
        + (data.undo.held ? ' ' + tf`${data.undo.held} tệp đang được chương trình khác mở nên chưa đưa về. Đóng chương trình đó rồi hoàn tác lần nữa.` : ''));
    }
    if (ack.op === 'push' && !data.error) notice(data.subscribed ? tr('Đã bật thông báo.') : tr('Đã tắt thông báo.'));
    status(tr('Đã kết nối'), true);
    if (action?.op === 'read') lockSwitch(true);
    render(data);
    nextRead = Date.now() + (turn ? 850 : 2400);
    if (action) tick();
  };
}
async function start() {
  const saved = await device();
  if (invitation && (!saved || confirm(tr('Thay kết nối hiện tại bằng một kết nối mới?')))) {
    const pair = await identity();
    const shared = await agree(pair.privateKey, invitation);
    link = { key: await importKey(shared.secret), room: shared.room };
    const url = endpoint(origin, await inviteRoom(invitation), 'phone');
    $('heading').textContent = tr('Xác nhận trên PC');
    $('guide').textContent = tr('So sánh mã này với mã trong ACVX trên PC. Chỉ cho phép nếu cả hai trùng nhau.');
    $('tip').hidden = $('join').hidden = true;
    $('code').textContent = shared.code;
    status(tr('Đang chờ duyệt…'));
    const offer = () => {
      if (!candidate || candidate.readyState === 3) candidate = new WebSocket(url);
      if (candidate.readyState === 1) candidate.send(pair.pub);
    };
    offer();
    pairTimer = setInterval(offer, 1200);
    setTimeout(() => {
      if (approved) return;
      clearInterval(pairTimer);
      clearTimeout(reconnect);
      candidate?.close();
      const ws = current;
      current = null;
      ws?.close();
      $('code').textContent = '';
      status(tr('Hết hạn'));
      notice(tr('Chưa ghép nối được. Hãy tạo mã QR mới trên PC.'));
    }, 125000);
  } else if (saved) {
    link = saved;
    approved = true;
    $('heading').textContent = tr('Đang tìm PC');
    $('guide').textContent = tr('Giữ ACVX chạy trên PC. Nếu đã thu hồi quyền, chọn Ngắt rồi ghép nối lại.');
    $('tip').hidden = $('join').hidden = true;
  } else return status(tr('Chưa kết nối'));
  $('forget').hidden = false;
  listen();
  setInterval(tick, 300);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { nextRead = 0; challenge = null; tick(); }
  });
}
start().catch(() => notice(tr('Không thể kết nối. Kiểm tra liên kết HTTPS và quyền lưu dữ liệu của trình duyệt.')));
