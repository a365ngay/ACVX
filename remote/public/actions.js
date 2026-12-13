import { decode, encode } from './wire.js';

const $ = id => document.getElementById(id);

async function photo(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw Error('Chọn ảnh JPEG, PNG hoặc WebP tối đa 20 MB.');
  }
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
    throw Error('Không thể thu nhỏ ảnh. Hãy chọn ảnh khác.');
  } finally { source.close(); }
}

export function actions(request, notice) {
  let image = null, preview, preparing = false, permission, pushKey, subscribed;
  const img = $('preview').querySelector('img');
  function clearPhoto() {
    if (preview) URL.revokeObjectURL(preview);
    preview = image = null;
    img.removeAttribute('src');
    $('preview').hidden = true;
    $('file').value = '';
  }
  $('remove').onclick = clearPhoto;
  $('pick').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (!file || preparing) return;
    clearPhoto();
    preparing = $('pick').disabled = true;
    try {
      notice('Đang xử lý ảnh…');
      const blob = await photo(file);
      image = encode(await blob.arrayBuffer());
      preview = URL.createObjectURL(blob);
      img.src = preview;
      $('preview').hidden = false;
      notice();
    } catch (error) { notice(error.message); }
    finally { preparing = $('pick').disabled = false; }
  };
  $('compose').onsubmit = e => {
    e.preventDefault();
    if (preparing) return notice('Đợi ảnh xử lý xong trước khi gửi.');
    const text = $('text').value;
    if (text.trim() || image) request('send', { text, image });
  };
  $('allow').onclick = () => {
    if (!permission || permission.truncated || !confirm('Cho phép chạy ' + permission.tool + ' một lần trên PC?')) return;
    request('approve', { approvalId: permission.id, turn: permission.turn, allow: true });
  };
  $('deny').onclick = () => {
    if (permission) request('approve', { approvalId: permission.id, turn: permission.turn, allow: false });
  };
  $('push').onclick = async () => {
    try {
      if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
        throw Error('Trình duyệt chưa hỗ trợ thông báo. Hãy thử mở từ màn hình chính.');
      }
      if (!subscribed && await Notification.requestPermission() !== 'granted') throw Error('Chưa được cấp quyền thông báo.');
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
    hasDraft: () => preparing || image || $('text').value.trim(),
    sent(ack) {
      if (ack.image && ack.image === image) clearPhoto();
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
      $('push').textContent = subscribed ? 'Tắt báo' : 'Bật báo';
      $('push').title = subscribed ? 'Tắt thông báo' : 'Bật thông báo';
      if (!data.messages) return;
      permission = data.approval && { ...data.approval, turn: data.turn };
      $('approval').hidden = !permission;
      if (!permission) { $('input').textContent = ''; return; }
      $('tool').textContent = 'Cần duyệt · ' + permission.tool;
      if ($('input').textContent !== permission.input) $('input').textContent = permission.input;
      $('allow').hidden = permission.truncated;
      $('limit').hidden = !permission.truncated;
    },
  };
}
