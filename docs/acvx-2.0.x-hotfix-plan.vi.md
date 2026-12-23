# ACVX 2.0.x: phạm vi bản vá từ `v2.0.0`

Tài liệu này là danh sách thay đổi có thể đưa về nhánh 2.0.x, tách theo nhóm độc lập. Nó chưa phải bản vá: chưa có nhánh 2.0.x, chưa có commit nào trên nhánh đó, chưa đổi phiên bản, chưa phát hành. Cơ sở so sánh là `v2.0.0` (`ce81c85`); mã nguồn của các thay đổi nằm ở `main`: `95ae26b` và commit xử lý review ngay sau `df7c4db` (chưa push).

Không đưa vào bản vá: bản sao nội dung chat (B01), công cụ đo chi phí (C01), sắp xếp lại giao diện, kiểm chứng "đạt một phần" (B02), nhập gói kiểu mới (`take-in.mjs`), khoá kho hoàn tác kiểu mới (`store-lock.mjs`). Các phần này là tính năng hoặc viết lại lớn của 2.x.

## 1. Phát hiện nào của review có trong 2.0.0

| Phát hiện | Có trong 2.0.0? | Ghi chú |
|---|---|---|
| F01–F03 phân loại lệnh, bước lỗi | Có, ở dạng nặng hơn | 2.0.0 còn coi nhiều lệnh có ghi là chỉ đọc (mục 2 trong danh sách lỗi đã phát hành) |
| F04 hoàn tác ghi đè nội dung của bạn | Không | Cách đoán theo nhật ký `acvx-undo` chỉ có từ `95ae26b`. 2.0.0 có lỗi khác: hoàn tác bị cắt để lại tệp rỗng (mục 12) |
| F05 hoàn tác khi không có khoá | Không | 2.0.0 chưa có khoá kho. Lỗi tương ứng là khoá git sót lại (mục 13) |
| F06 `App` và `app` chung kho | Có | Kiểm lại hôm nay bằng mã 2.0.0: hai thư mục cùng một kho |
| F07, F14 bản sao chat | Không | Tính năng của 2.x |
| F08 dọn thư mục tạm của trình chạy thử | Không | Trình chạy thử cách ly là của 2.x |
| F09 kết thúc nhầm git | Không | `store-lock.mjs` là của 2.x |
| F10 nhận diện tiến trình bằng số và thời gian | Có | Truy cập từ điện thoại (mục 11) và ghi chú cập nhật CLI |
| F11 nhập chat ghi đè lúc đang ghi | Không ở dạng này | 2.0.0 có lỗi nặng hơn: gói mới hơn thay chat trên máy (mục 4) |
| F12 cài CLI khi ACVX bị tắt | Có một phần | 2.0.0 chưa có khoá thư mục npm (mục 10) |
| F13 quyền khi "Thử lại" bước chỉ xem | Có | Mục 6 |
| F15 tên tệp kiểm chứng | Không | `check-inputs.mjs` là của 2.x |
| F16 bài thử trên CI | Không | Bài thử của 2.x |
| F17 kết quả đổi thư mục mâu thuẫn | Có | Mục 8 |
| F18 giao diện | Không | Giao diện của 2.x |

## 2. Các nhóm vá, theo thứ tự ưu tiên của reviewer

Mỗi nhóm tự đứng được: có bài thử riêng, không cần nhóm khác. "Chép" nghĩa là lấy được phần lớn từ `main`; "viết tay" nghĩa là mã 2.0.0 ở chỗ đó khác nhiều, phải viết bản vá nhỏ riêng.

| # | Nhóm | Thay đổi tối thiểu | Cách làm | Bài thử đi kèm | Rủi ro |
|---|---|---|---|---|---|
| H1 | Không tự dọn khi chưa đồng ý | `src/storage.mjs`: `storageSettings` chỉ coi là bật khi `storage.auto === true`; `tick` ghi `auto: false` một lần. Chữ ở `web/public/storage.js`. Kho của dự án lâu không dùng không bị xoá nguyên khi tự dọn | Viết tay, khoảng 10 dòng. Không kèm "Xem trước khi dọn" | `fresh-defaults` (bài đầu), `storage`, `checkpoint-tidy` A02-01 | Thấp. Người đang dựa vào tự dọn mặc định sẽ thấy đĩa đầy dần: ghi trong ghi chú phát hành |
| H2 | Stop trước khi CLI mở | `src/runners.mjs`: mỗi đường gọi agent (sáu đường) kiểm tín hiệu dừng trước khi mở CLI; phần giữ lại tin nhắn của lượt bị dừng ở nơi gọi | Chép từng đoạn; cần đối chiếu lại nơi gọi trong mã 2.0.0 | `stop-first` (A01-03, A01-04) | Vừa: sáu chỗ, cần chạy cả `safe-resume` |
| H3 | Sổ bước và phân loại lệnh | `src/step-ledger.mjs` mới, `tool-events.mjs`, `tool-output.mjs`, `team-evidence.mjs`, `web/recover.mjs` | Chép nguyên mô-đun. Định dạng tệp `.run` không đổi | `step-ledger`, `safe-resume`, `team-evidence`, `tool-events` | Vừa. ACVX hỏi nhiều hơn sau một lệnh lỗi: thay đổi hành vi nhìn thấy được |
| H4 | Quyền của bước quy trình và của gói nhập | `web/flows.mjs` (quyền lấy từ quy trình trên đĩa), `web/api-chat.mjs`, `config.mjs` (`narrower`, `ceilingWith`, `heldBack`, `resolveRunSettings`), `orchestrator.mjs`, `team.mjs`, `web/server.mjs`. Phần nhập: không nhận `permission` và danh sách lệnh được phép từ gói | Phần quy trình: chép. Phần nhập: viết tay trong `transfer.mjs` của 2.0.0 | `workflow` A04-01/02, `permission-ceiling`, `take-in` A03-03 (viết lại cho mã nhập cũ) | Vừa. Trường mới `overrides.ceiling` trong tệp chat: 2.0.0 bỏ qua và giữ nguyên nó (đã kiểm) |
| H5 | Android đọc lại màn hình sau khi duyệt | `src/mobile/desk.mjs` (`act`) | Chép | `mobile` A04-03 | Thấp |
| H6 | Chứng minh tiến trình là của mình trước khi kết thúc | `src/proc-tree.mjs` (`identify`), `remote/tunnel.mjs` (`stop`, `autostart`), đoạn kết thúc npm trong `cli-update.mjs` | `proc-tree` và `tunnel`: chép. `cli-update`: viết tay, vì 2.0.0 chưa có khoá | `remote.test` (C01-02, F10), `cli-update-lock` F10-03 | Vừa. Khi không đọc được danh sách tiến trình, ACVX giữ nguyên tiến trình và nói rõ; người dùng có thể phải tự tắt |
| H7 | Chụp mốc và hoàn tác an toàn | (a) `App` và `app` có kho riêng: `repoFor`, `ensureRepo` trong `checkpoint.mjs`. (b) Tệp đang bị giữ lúc chụp: báo, không giữ nội dung cũ hơn (mục 14). (c) Khoá git sót: chỉ dọn khi không còn git nào dùng kho đó (mục 13). (d) Hoàn tác bị cắt không để lại tệp rỗng (mục 12) | (a) chép, khoảng 30 dòng. (b), (c), (d): viết tay; trên `main` chúng dựa vào `store-lock.mjs` | `path-case`, phần F04-04 và F05 của `store-lock` viết lại cho mã cũ | Cao nhất trong bảng: đụng vào dữ liệu hoàn tác. Nên ra sau H1–H6, sau một vòng chạy tải |
| H8 | Kết quả đổi thư mục nói đúng | `relocate.mjs`: `undo` chỉ đúng khi kho thật sự theo sang; trang không báo "Đã đổi" khi còn phần bắt buộc | Viết tay, nhỏ | `relocate-cut` F17 | Thấp |

**Đề xuất chia đợt:** 2.0.1 gồm H1, H2, H5, H6 (phần `tunnel`), H8. 2.0.2 gồm H3, H4. H7 và phần khoá npm (A06) ra sau cùng hoặc để 2.1, vì cần phần lớn mã khoá mới.

## 3. Điều kiện cho mỗi đợt

- Bài thử chạy bằng trình chạy cách ly của 2.x (`tools/test-run.mjs`, `tools/test-env.mjs`, `tools/test-guard.cjs`). Ba tệp này là công cụ phát triển, không nằm trong bộ cài. Không chạy `npm test` của 2.0.0 trên máy thật: nó chưa cách ly.
- Mỗi bài thử của nhóm phải đỏ trên `v2.0.0` trước khi áp bản vá.
- Kiểm quay về trên bản sao: dữ liệu do bản vá ghi phải mở được bằng `v2.0.0`. Thay đổi dữ liệu duy nhất của các nhóm trên là `storage.auto: false` trong cấu hình (H1) và `overrides.ceiling` trong tệp chat (H4); cả hai đã được kiểm với mã 2.0.0.
- macOS và Linux: cần CI. Chưa có kết quả thì ghi là chưa kiểm, không suy từ Windows.

## 4. Chưa làm

- Chưa tạo nhánh hay cây làm việc từ `v2.0.0`, chưa có tệp vá nào. Bảng ở mục 2 là danh sách thay đổi, lập từ việc so `v2.0.0` với mã hiện tại.
- Các ô "viết tay" chưa được viết. Ước lượng số dòng là phỏng đoán từ mã hiện tại.
- Chưa có quyết định của bạn về việc có ra 2.0.x hay đi thẳng lên 2.1.
