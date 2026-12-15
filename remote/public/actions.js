import { tr } from './i18n.js';
import { decode, encode } from './wire.js';

const $ = id => document.getElementById(id);

const MAX = 100 * 1024 * 1024, CHUNK = 384 * 1024, PHOTO = ['image/jpeg', 'image/png', 'image/webp'];
const size = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// Phone photos are shrunk to a JPEG before upload; other files go as they are.
async function photo(file) {
  const source = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    for (const edge of [1920, 1440, 1024, 720]) {
      const scale = Math.min(1, edge / Math.max(source.width, source.height));
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      if (blob?.size && blob.size <= 1048576) return blob;
    }
    throw Error(tr('Không thể thu nhỏ ảnh. Hãy chọn ảnh khác.'));
  } finally { source.close(); }
}

export function actions(request, notice) {
  let preparing = false, permission, pushKey, subscribed;
  // Files of the next message, uploaded at once in chunks (like the desktop's paperclip).
  // { name, size, bytes, url, got, uploadId, id, state: wait | sending | done | error }
  let items = [], sending = null;
  function drop(item) {
    if (item.url) URL.revokeObjectURL(item.url);
    items = items.filter(x => x !== item);
    if (sending === item) sending = null;
    paint();
  }
  function paint() {
    const list = $('attachments');
    list.hidden = !items.length;
    list.replaceChildren(...items.map(item => {
      const li = document.createElement('li');
      li.dataset.state = item.state;
      if (item.url) li.append(Object.assign(document.createElement('img'), { src: item.url, alt: '' }));
      const pct = item.state === 'done' ? '' : item.state === 'error' ? tr(' · lỗi') : ' · ' + Math.floor(item.got * 100 / item.size) + '%';
      li.append(Object.assign(document.createElement('span'), { textContent: item.name + ' · ' + size(item.size) + pct }));
      if (item.state === 'error') {
        const again = Object.assign(document.createElement('button'), { type: 'button', textContent: tr('Thử lại') });
        again.onclick = () => { Object.assign(item, { state: 'wait', got: 0, uploadId: null }); paint(); };
        li.append(again);
      }
      const x = Object.assign(document.createElement('button'), { type: 'button', textContent: '×' });
      x.setAttribute('aria-label', tr('Bỏ tệp ') + item.name);
      x.onclick = () => drop(item);
      li.append(x);
      return li;
    }));
  }
  $('pick').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const files = [...$('file').files];
    $('file').value = '';
    if (!files.length || preparing) return;
    preparing = $('pick').disabled = true;
    try {
      for (const file of files) {
        if (items.length >= 10) { notice(tr('Mỗi tin tối đa 10 tệp.')); break; }
        if (!file.size || file.size > MAX) { notice(file.name + tr(': chỉ gửi được tệp từ 1 byte đến 100 MB.')); continue; }
        let blob = file, name = file.name || 'tep';
        if (PHOTO.includes(file.type)) {
          notice(tr('Đang xử lý ảnh…'));
          try {
            blob = await photo(file);
            name = name.replace(/\.[^.]*$/, '') + '.jpg';
          } catch { blob = file; } // keep the original picture if it cannot be shrunk
        }
        items.push({ name, size: blob.size, bytes: await blob.arrayBuffer(), got: 0, state: 'wait',
          url: file.type.startsWith('image/') ? URL.createObjectURL(blob) : null });
        notice();
      }
    } catch (error) { notice(error.message || tr('Không đọc được tệp.')); }
    finally { preparing = $('pick').disabled = false; paint(); }
  };
  $('compose').onsubmit = e => {
    e.preventDefault();
    if (preparing || items.some(x => x.state === 'wait' || x.state === 'sending')) return notice(tr('Đợi tải tệp xong rồi gửi.'));
    if (items.some(x => x.state === 'error')) return notice(tr('Có tệp tải lỗi. Thử lại hoặc bỏ tệp đó.'));
    const text = $('text').value;
    const attachments = items.map(x => x.id);
    if (text.trim() || attachments.length) request('send', { text, attachments });
  };
  $('allow').onclick = () => {
    if (!permission || permission.truncated || !confirm(tr('Cho phép chạy ') + permission.tool + tr(' một lần trên PC?'))) return;
    request('approve', { approvalId: permission.id, turn: permission.turn, allow: true });
  };
  $('deny').onclick = () => {
    if (permission) request('approve', { approvalId: permission.id, turn: permission.turn, allow: false });
  };
  $('push').onclick = async () => {
    try {
      if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
        throw Error(tr('Trình duyệt chưa hỗ trợ thông báo. Hãy thử mở từ màn hình chính.'));
      }
      if (!subscribed && await Notification.requestPermission() !== 'granted') throw Error(tr('Chưa được cấp quyền thông báo.'));
      const registration = await navigator.serviceWorker.ready;
      const manager = registration.pushManager;
      let sub = await manager.getSubscription();
      if (sub && (subscribed || encode(sub.options.applicationServerKey) !== pushKey)) {
        await sub.unsubscribe();
        sub = null;
      }
      if (!subscribed && !sub) sub = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(pushKey) });
      request('push', { subscription: sub ? sub.toJSON() : null });
    } catch (error) { notice(error.message); }
  };
  return {
    hasDraft: () => preparing || items.length || $('text').value.trim(),
    /** The next chunk to upload, or null. */
    nextUpload() {
      if (sending) return null;
      const item = items.find(x => x.state === 'wait');
      if (!item) return null;
      sending = item;
      item.state = 'sending';
      return { op: 'upload', name: item.name, size: item.size, offset: item.got, uploadId: item.uploadId ?? null,
        data: encode(item.bytes.slice(item.got, item.got + CHUNK)) };
    },
    uploaded(data) {
      const item = sending;
      sending = null;
      if (!item || !items.includes(item)) return;
      const up = data.upload;
      if (data.error || !up || up.got <= item.got) item.state = 'error';
      else if (up.attachment) Object.assign(item, { state: 'done', got: up.got, id: up.attachment.id, bytes: null });
      else Object.assign(item, { state: 'wait', got: up.got, uploadId: up.uploadId });
      paint();
    },
    /** A dropped connection: the chunk in flight may or may not have arrived, so that file starts over. */
    lost() {
      if (sending) Object.assign(sending, { state: 'error' });
      sending = null;
      paint();
    },
    sent(ack) {
      if (ack.attachments?.length) for (const item of items.filter(x => ack.attachments.includes(x.id))) drop(item);
      if (ack.text === $('text').value) { $('text').value = ''; $('text').style.height = 'auto'; }
    },
    reset() {
      permission = null;
      $('approval').hidden = $('push').hidden = true;
      $('input').textContent = '';
    },
    render(data) {
      pushKey = data.pushKey;
      subscribed = data.subscribed;
      $('push').hidden = !pushKey;
      $('push').textContent = subscribed ? tr('Tắt báo') : tr('Bật báo');
      $('push').title = subscribed ? tr('Tắt thông báo') : tr('Bật thông báo');
      if (!data.messages) return;
      permission = data.approval && { ...data.approval, turn: data.turn };
      $('approval').hidden = !permission;
      if (!permission) { $('input').textContent = ''; return; }
      $('tool').textContent = tr('Cần duyệt · ') + permission.tool;
      if ($('input').textContent !== permission.input) $('input').textContent = permission.input;
      $('allow').hidden = permission.truncated;
      $('limit').hidden = !permission.truncated;
    },
  };
}
