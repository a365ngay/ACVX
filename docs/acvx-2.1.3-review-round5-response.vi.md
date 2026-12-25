# ACVX 2.1.3 — Trả lời review độc lập lần 5

Nền: tag `v2.1.3` (`b7c148a`). Phát hành trong 2.1.4. Không có tính năng mới.

**Cổng M0: chưa đạt đủ.** Chín bài của reviewer và cả bộ thử đã xanh trên Windows, macOS và Ubuntu (Node 24, thêm Node 22.16 trên Ubuntu). Còn thiếu Node 22.16 trên Windows và macOS, và một lượt review độc lập cho bản sửa. Chủ dự án quyết định gộp và phát hành trước (2026-12-26). Chưa làm M1 (L01–L06).

## Kết quả

Cả chín lỗi đều đúng. Trên tag sạch, chín bài đều đỏ với đúng giá trị mà reviewer đã ghi. Không bài nào của reviewer bị sửa.

| ID | Mã việc | Cách sửa |
|---|---|---|
| R5-01, 02, 08 | F01 | Trước khi đưa một tệp chờ vào lịch sử, ACVX ghi lại sẽ đặt nó ở đâu (vị trí và mã băm). Lần sau so đúng chỗ đó, không đoán từ nội dung giống nhau. Thứ tự theo số tăng dần của từng chat, không theo giờ |
| R5-03 | F02 | Gói chuyển máy đưa hết tin đang chờ vào lịch sử trước, rồi chép từng chat khi không ai ghi được. Chat nào chưa trọn thì không tạo gói |
| R5-04 | F03 | Khi xoá chat, ACVX ghi lại dự án đã chuyển những lần nào. Khôi phục thì áp đúng những lần sau đó. Không đủ căn cứ thì hỏi bạn chọn thư mục, chưa chọn thì chưa gửi được tin |
| R5-07 | F03 | Tìm dấu của lượt trong toàn bộ lịch sử, không chỉ 60 tin cuối. Lượt khác bị ngắt không còn tính cho lượt này |
| R5-05 | F04 | MCP trả lời hết những gì đã được hỏi rồi mới thoát: chờ tối đa 12 giây, trong giới hạn 30 giây như cũ. Việc chưa xong thì báo lỗi theo đúng mã yêu cầu |
| R5-06 | F04 | Việc lúc thoát chạy riêng từng cái trên mọi hệ, kể cả khi không có `execve` |
| R5-09 | F05 | Quyền desktop được kiểm ngay trước mỗi lần gửi xuống máy, và mỗi lúc chỉ một yêu cầu. Gỡ quyền thì việc đang chờ tay bạn rời chuột cũng dừng |

Đổi cách làm so với 2.1.3:

- Tin cũ chưa đưa vào được thì không ghi tiếp phía sau, để không sai thứ tự. Tin mới được giữ lại và ghi sau.
- Tệp khoá không mở được: tin nằm trong tệp riêng cạnh lịch sử, vẫn hiện trong chat, và được nhập khi khoá dùng được. Trước đây ghi thẳng không có khoá.
- Quyền desktop không có mã (cài đặt do bản tới 2.1.0 ghi, ACVX chưa mở lại): server tự xem lại mỗi 0,25 giây. Đã thấy quyền bị gỡ thì nó hết hiệu lực hẳn, kể cả khi quyền được cấp lại y hệt.

## Dữ liệu cũ không phân biệt được

Ở 2.1.3, "đã ghi `a` rồi bị ngắt" và "có tin `a` riêng, rồi tới lô `a, b`" để lại những byte giống hệt nhau. ACVX chỉ còn giờ sửa tệp để dựa vào:

- Lịch sử được ghi sau tệp chờ và kết thúc bằng phần đầu của tệp đó: coi là đã ghi dở, chỉ thêm phần còn thiếu.
- Còn lại: đưa cả tệp vào.
- Trường hợp đầu là phán đoán, nên tệp gốc được giữ trong `chat-left/doubt`, không xoá.

Đồng hồ sai thì phán đoán này có thể sai: một tin bị thiếu trong chat, nhưng vẫn còn trong `doubt`. ACVX chưa hiện thông báo về thư mục này. Tệp chờ do bản mới tạo ra không gặp vấn đề này.

## Kiểm chứng

Windows 11, Node 24.19.0, mã của `30355c6`. Dữ liệu tạm, agent giả. Kết quả CI: mục 2.1.4 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

| Lệnh | Kết quả |
|---|---|
| `node tools/test-run.mjs --test-shard=1/3` (rồi 2/3, 3/3) `"test/*.test.mjs"` | 1.213 bài: 1.201 đạt, 1 lỗi, 11 bỏ qua. Bài lỗi là A02-02, xem dưới |
| `node tools/test-run.mjs test/review5.test.mjs` | 9/9 |
| `test/review5-history.test.mjs`, `test/review5-end.test.mjs` (đối chứng mới) | 19 và 9 bài, đạt hết |
| F01 lặp 100 vòng (R5-01, R5-02, R5-08 và đối chứng) | 100/100. Mỗi vòng giết tiến trình ở 62 điểm khác nhau |
| `npm test` trong `remote` | 19/19 khi chạy riêng. Khi chạy chung với cả bộ thì 2 bài hỏng vì chậm |
| `node tools/rollback-check.mjs v2.0.0` | Đọc lại được, `SAFE_WAY_BACK: NO` |
| `node tools/upgrade-check.mjs v2.1.3` | Đạt cả ba bước: 2.1.3 ghi, bản này mở, 2.1.3 mở lại |
| Hộp thoại chọn thư mục, trên trang thật với dữ liệu giả | Chọn được. Đã sửa đường dẫn dài bị cắt |

- **A02-02** (chụp và dọn kho hoàn tác cùng lúc): ACVX từ chối vì "tiến trình git của lần trước còn chạy" khi máy tải 100%. Mã kho hoàn tác không đổi so với tag. Bài này đạt ở lượt đầy đủ trước đó, và chạy riêng cả tệp thì đạt 47/47 ba lần.
- **Bỏ qua:** 11 bài, đều do hệ hoặc điều kiện máy. Trên tag là 12.
- **Tag chạy cả bộ:** 6 bài hết giờ hoặc lỗi khi máy tải nặng, với giới hạn 180 giây tôi tự đặt. Chạy riêng thì đạt.

## Chờ kiểm

- Node 22.16 trên Windows và macOS. CI chỉ chạy bản này trên Ubuntu.
- Ổ exFAT thật, đĩa đầy thật và mất điện. Chỉ giả lập lỗi ghi, và giết tiến trình.
- Desktop thật và agent thật. Chỉ thử với host giả, không dùng tài khoản AI.
- Review độc lập cho bản sửa.

## Rủi ro còn lại

- Tắt cưỡng bức khi tin còn trong bộ nhớ thì mất tin đó.
- Thao tác desktop đã gửi xuống máy trước khi gỡ quyền thì không rút lại được.
- Khoá lịch sử dùng chung cho nhiều chat. Khi khoá bận quá 0,25 giây, ACVX đọc lịch sử và tin đang chờ mà không cần khoá, và chỉ nhận kết quả khi không gì đổi trong lúc đọc. Nếu tệp đổi liên tục suốt 0,2 giây thì tin đang chờ hiện ở lần đọc sau.
- Quyền desktop không có mã bị gỡ rồi cấp lại trong chưa tới 0,25 giây thì server cũ không nhận ra. Kế hoạch F05 muốn chặn hẳn điều khiển ở trường hợp này, nhưng bài R3-02 có sẵn đòi nó vẫn chạy; tôi giữ bài cũ.
- Quay về 2.0.0 không an toàn.

## Quay lui

Muốn về 2.1.3: đóng ACVX, chép `~/.acm`, mở bản này một lần để `chat-left` không còn tệp `.add-` hay `.cut-`, rồi mới cài đè. 2.1.3 đọc được tên tệp chờ mới nhưng không hiểu ghi chú trong `chat-left/put`, nên các lỗi R5 quay lại.

## Chủ dự án cần quyết định

Bản 2.1.4 đi theo cách hiện tại ở cả ba mục đầu.

1. Cách xử lý dữ liệu cũ ở trên có được chấp nhận không.
2. Có tách điều khiển desktop trên macOS và Linux X11 thành bản beta không. Bản này giữ như 2.1.3: có sẵn, tắt mặc định, ghi là thử nghiệm.
3. Có chặn hẳn điều khiển desktop khi quyền không có mã không. Nếu có thì phải đổi bài R3-02.
4. Đã cho đẩy nhánh để chạy CI (2026-12-25), rồi gộp và phát hành (2026-12-26).

## Ghi chú phát hành nháp

> Bản này sửa lịch sử chat, gói chuyển máy, chat khôi phục từ thùng rác, thoát ACVX và việc gỡ quyền desktop. Ở 2.1.3, tin đang chờ ghi có thể mất, lặp hoặc sai thứ tự sau khi ACVX bị ngắt. Trước khi cập nhật, hãy đóng ACVX và chép `~/.acm` ra chỗ an toàn. Chỉ mở một ACVX trên mỗi thư mục dữ liệu. Quay lại 2.0.0 không an toàn.
