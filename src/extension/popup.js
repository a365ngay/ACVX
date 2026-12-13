const { status, name } = await chrome.storage.session.get(['status', 'name']);
const { id } = await chrome.storage.local.get('id');
const label = { online: 'Đã nối với ACVX', connecting: 'Đang nối tới ACVX…', offline: 'Chưa nối được: ACVX có đang chạy không?' };
document.getElementById('st').className = status ?? 'offline';
document.getElementById('txt').textContent = label[status] ?? label.offline;
document.getElementById('name').textContent = name ? `Tên trong ACVX: ${name}` : 'Đặt tên cho profile này trong ACVX → Cài đặt → Trình duyệt.';
document.getElementById('id').textContent = id ? id.slice(0, 8) : '—';
