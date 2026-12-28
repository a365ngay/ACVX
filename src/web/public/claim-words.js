/* What was found about an agent's claims, in words: Vietnamese, which the page translates. No page code here: the command line uses it too. */

export const CLAIM_STATES = { backed: 'có bằng chứng', partial: 'bằng chứng chưa đủ', unclear: 'không nhìn thấy được', unbacked: 'chưa thấy bằng chứng', contradicted: 'trái với ghi nhận' };

/** What is not here is in verdict.js (WHYS): a check is worth the same here as on the change card. */
export const CLAIM_WHYS = {
  earlier: 'đã chạy ở lượt trước, từ đó chưa có tệp nào đổi',
  counted: 'đếm từ kết quả in ra, vì mã thoát của lệnh không nói lên test có đạt không',
  hidden: 'có lệnh giống như vậy, nhưng không đọc được kết quả',
  unseen: 'việc nằm trong lệnh, công cụ hoặc agent phụ mà ACVX không nhìn vào được',
  notests: 'không thấy lệnh test nào trong lượt này',
  nobuild: 'không thấy lệnh build hay lint nào trong lượt này',
  failed: 'lần chạy cuối thất bại',
  failedBefore: 'có lần chạy thất bại mà chưa thấy chạy lại đạt',
  count: 'số test nêu ra nhiều hơn số ACVX đếm được',
  refused: 'bước đó đã bị từ chối',
  editFailed: 'bước sửa tệp đó báo lỗi',
  nofile: 'không có tệp này',
  untouched: 'tệp này không đổi trong lượt',
  exit: 'lệnh có chạy nhưng báo lỗi',
  norun: 'không thấy lệnh này trong lượt',
  nostep: 'cả lượt không có bước nào ngoài sửa tệp',
  otherkind: 'mới chạy lệnh kiểm tra loại khác',
  lookonly: 'mới đọc hoặc tìm trong mã, chưa chạy gì',
};

/** What is wrong with a chat's log (claim-log.mjs). */
export const LOG_WHYS = {
  unreadable: 'có dòng không đọc được',
  changed: 'có bản ghi đã bị sửa',
  order: 'có bản ghi bị xoá, chèn thêm hoặc đổi chỗ',
  cut: 'các bản ghi cuối đã bị cắt mất',
  other: 'bản ghi cuối không phải bản ghi mà chat đã lưu',
  extra: 'có bản ghi thêm vào mà chat không biết',
  card: 'thẻ trong chat khác với bản ghi',
  gone: 'tệp nhật ký không còn',
};
/** No damage by itself, but told: { torn } and { extra } of a log that holds. */
export const LOG_NOTES = {
  torn: 'Có dòng ghi dở vì ACVX tắt giữa chừng; dòng đó không được tính.',
  extra: 'Bản ghi cuối không có trong chat: ACVX tắt giữa lúc lưu, hoặc có ai đó thêm vào.',
};
