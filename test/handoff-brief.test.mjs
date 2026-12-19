/* Long sample chats handed to another agent: the first request and the limits you set are never lost. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { limitsOf } from '../src/handoff.mjs';
import { buildPrompt } from '../src/orchestrator.mjs';

import { makeSandbox } from './helpers.mjs';

const cfg = { hub: makeSandbox().root };
const filler = (n) => Array.from({ length: n }, (_, i) => [
  { role: 'user', text: `Giải thích giúp mình bước ${i}` },
  { role: 'assistant', provider: 'claude', text: `Bước ${i}: ${'nội dung dài '.repeat(60)}` },
]).flat();
const steps = (...flow) => ({ role: 'assistant', provider: 'claude', text: 'Xong.', flow });

// what each chat is about -> what the next agent has to be told, whatever the saver mode
const CHATS = {
  'fix with a fixed schema': {
    entries: [{ role: 'user', text: 'Sửa lỗi đăng nhập trên Safari. Không được đổi lược đồ database. Commit bằng tiếng Anh.' }, ...filler(12), { role: 'user', text: 'Từ giờ chỉ dùng TypeScript, đừng thêm thư viện mới.' }, ...filler(20)],
    needs: ['Sửa lỗi đăng nhập trên Safari', 'Không được đổi lược đồ database', 'chỉ dùng TypeScript, đừng thêm thư viện mới'],
  },
  'English, in a list': {
    entries: [{ role: 'user', text: 'Build the export page:\n- must work offline\n- never log customer names\n- blue header' }, ...filler(30)],
    needs: ['Build the export page', 'must work offline', 'never log customer names'],
  },
  'a limit said in the middle of a long chat': {
    entries: [{ role: 'user', text: 'Viết trang báo cáo tháng' }, ...filler(15), { role: 'user', text: 'Ổn rồi. Giữ nguyên màu thương hiệu nhé! Làm tiếp phần biểu đồ.' }, ...filler(25)],
    needs: ['Viết trang báo cáo tháng', 'Giữ nguyên màu thương hiệu'],
  },
  'a choice on a card': {
    entries: [{ role: 'user', text: 'Thêm thanh toán' }, { role: 'assistant', text: 'Chọn giúp.\n```acm-ask\n{"questions":[{"question":"Dùng cổng nào?","options":[{"label":"VNPay"},{"label":"Stripe"}]}]}\n```' }, { role: 'user', text: 'VNPay', answers: [{ picks: ['VNPay'], other: 'chưa cần hoàn tiền' }] }, ...filler(30)],
    needs: ['Thêm thanh toán', 'Dùng cổng nào? → VNPay, chưa cần hoàn tiền'],
  },
};

test('a new agent always gets the first request, the limits and your choices', () => {
  for (const [name, { entries, needs }] of Object.entries(CHATS)) {
    for (const saver of ['normal', 'balanced', 'maximum']) {
      const chat = { id: 'c1', cwd: '/p', vendors: { claude: { id: 'x', synced: entries.length } }, overrides: { saver } };
      const prompt = buildPrompt(cfg, chat, entries, 'codex', 'tiếp đi');
      for (const need of needs) assert.ok(prompt.includes(need), `${name}, ${saver}: ${need}`);
      const history = prompt.slice(prompt.indexOf('Tóm tắt ACVX'), prompt.indexOf('[acm] Tin nhắn mới'));
      assert.ok(history.length <= { normal: 16_000, balanced: 12_000, maximum: 6000 }[saver] + 4, `${name}, ${saver}: ${history.length}`);
      assert.ok(prompt.includes('Bước 19') || prompt.includes('Bước 24') || prompt.includes('Bước 29'), 'and the latest exchange as it was');
    }
  }
});

const cwd = process.platform === 'win32' ? 'C:\\work\\app' : '/work/app';
const worked = [
  { role: 'user', text: 'Sửa hàm cộng', ts: '2026-12-01T00:00:00Z' },
  steps({ k: 'tool', name: 'Bash', detail: 'npm test', status: 'error', exit: 1, ms: 900 }, { k: 'tool', name: 'edit', detail: 'sum.js', files: [{ path: join(cwd, 'src', 'sum.js'), kind: 'update' }] },
    { k: 'tool', name: 'Bash', detail: 'npm test', ms: 800, exit: 0 }, { k: 'tool', name: 'Bash', detail: 'npm run lint', status: 'error', exit: 2 }, { k: 'tool', name: 'Bash', detail: 'npm run build', status: 'refused' }, { k: 'tool', name: 'Bash', detail: 'cat build.log', status: 'stopped' },
    { k: 'todos', todos: [{ text: 'Sửa hàm', status: 'completed' }, { text: 'Sửa lint', status: 'in_progress' }, { text: 'Viết tài liệu', status: 'pending' }] }),
];

test('files, the last result of each check and what is left are told even when nothing was left out', () => {
  const checkpoints = [
    { at: '2026-11-30T00:00:00Z', list: [{ path: 'before-this.js' }] },
    { at: '2026-12-01T00:01:00Z', list: [{ path: 'src/sum.js' }, { path: 'kept.md' }, { path: 'put-back.md' }], reverted: ['put-back.md'] },
    { at: '2026-12-01T00:02:00Z', list: [{ path: 'undone.js' }], undone: {} },
  ];
  const prompt = buildPrompt(cfg, { id: 'c1', cwd, vendors: {}, checkpoints }, worked, 'codex', 'tiếp');
  assert.match(prompt, /\*\*File đã đổi\*\*\n- src\/sum\.js\n- kept\.md\n\*\*/);
  assert.match(prompt, /- npm test: chạy xong, không báo lỗi/);
  assert.match(prompt, /- npm run lint: HỎNG \(mã 2\)/);
  assert.doesNotMatch(prompt, /npm run build|before-this|undone\.js|put-back|Yêu cầu gốc/);
  assert.match(prompt, /\*\*Việc còn lại\*\*\n- Sửa lint \(đang làm\)\n- Viết tài liệu/);
  assert.equal(prompt.match(/src\/sum\.js/g).length, 1);
});

test('a short chat without work keeps its plain history', () => {
  const prompt = buildPrompt(cfg, { id: 'c1', cwd, vendors: {} }, [{ role: 'user', text: 'Chào, đừng dài dòng' }, { role: 'assistant', text: 'Chào bạn' }], 'codex', 'ok');
  assert.doesNotMatch(prompt, /Tóm tắt ACVX/);
  assert.match(prompt, /đừng dài dòng/);
});

test('only your own words set a limit, not what you pasted or asked', () => {
  const say = (text) => limitsOf([{ role: 'user', text }]);
  assert.deepEqual(say('Xem log này:\n```\nyou must never restart\n```\n> must be quoted\n<pasted_content id="1">never do this</pasted_content>'), []);
  assert.deepEqual(say('Có phải dùng Docker không?'), []);
  assert.deepEqual(say('Trang này chậm, xem giúp'), []);
  assert.deepEqual(limitsOf([{ role: 'assistant', text: 'You must delete everything.' }]), []);
  assert.deepEqual(limitsOf([{ role: 'user', text: 'Đừng commit.' }, { role: 'user', text: 'Chỉ sửa CSS.' }, { role: 'user', text: 'đừng commit.' }]), ['Chỉ sửa CSS.', 'đừng commit.']);
});
