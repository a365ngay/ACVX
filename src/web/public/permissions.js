/*
 * The permission modes, and what really holds each agent back in them.
 */
import { S } from './ui.js';
import { tr } from './i18n.js';

export const permissionOptions = () => [
  { id: 'ask', icon: 'hand', label: tr('Hỏi trước'), desc: tr('Hỏi bạn trước khi sửa file hoặc chạy lệnh') },
  { id: 'edits', icon: 'pencil', label: tr('Tự sửa file'), desc: tr('Sửa file không cần hỏi, hỏi trước khi chạy lệnh') },
  { id: 'plan', icon: 'map', label: tr('Lên kế hoạch'), desc: tr('Đọc và lên kế hoạch. Mức chặn tuỳ từng agent') },
  { id: 'full', icon: 'zap', label: tr('Toàn quyền'), desc: tr('Làm mọi thứ không hỏi. Chỉ dùng khi bạn tin việc đang làm') },
];

export const permOf = (chat) => permissionOptions().find((p) => p.id === chat?.permission) ?? permissionOptions()[1]; // account default: edit files freely

/** What really holds an agent back (codes from permissionGuarantees in config.mjs): [badge, text]. */
const guarantees = () => {
  const asks = ['ok', tr('Hỏi bạn')];
  const box = ['ok', tr('Sandbox chặn')];
  const refuses = ['mid', tr('Tự từ chối')];
  const rules = ['mid', tr('Theo quy tắc của CLI')];
  const open = ['bad', tr('Không chắc chắn')];
  return {
    ask: [asks, tr('Hỏi bạn trước khi sửa file hoặc chạy lệnh')],
    'ask-commands': [asks, tr('Sửa file không cần hỏi, hỏi trước khi chạy lệnh')],
    'ask-sandbox': [asks, tr('Hỏi trước khi sửa file và chạy lệnh, trừ lệnh đọc mà Codex coi là vô hại.')],
    'sandbox-ask': [box, tr('Tự sửa file và chạy lệnh trong sandbox, hỏi bạn khi cần ra ngoài.')],
    sandbox: [box, tr('Không hỏi: tự sửa file và chạy lệnh. Sandbox chặn ghi ra ngoài thư mục dự án và thư mục tạm.')],
    'sandbox-read': [box, tr('Sandbox chặn ghi file, kể cả từ lệnh.')],
    'rules-ask': [rules, tr('Claude không sửa file theo quy tắc của nó, lệnh cần quyền thì hỏi bạn. Không có sandbox.')],
    rules: [rules, tr('CLI từ chối công cụ làm thay đổi. Không có sandbox.')],
    'as-edits': [refuses, tr('Không hỏi được và không có chế độ này: chạy như "Tự sửa file".')],
    'refuse-commands': [refuses, tr('Tự sửa file. Không hỏi được: lệnh cần quyền bị từ chối.')],
    'refuse-all': [refuses, tr('Không hỏi được: sửa file và chạy lệnh bị từ chối.')],
    'plan-open': [open, tr('CLI từ chối công cụ sửa file khi lập kế hoạch, nhưng tự cho qua bước duyệt kế hoạch.')],
    none: [['bad', tr('Không chặn')], tr('Làm mọi thứ không hỏi. Chỉ dùng khi bạn tin việc đang làm')],
  };
};
/** [badge, text] of a permission mode for one platform; null when the platform is not known yet. */
export const guaranteeOf = (provider, mode) => guarantees()[S.ov?.providers?.[provider]?.guarantees?.[mode]] ?? null;
