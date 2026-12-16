# Dùng thử Tự học trên máy cá nhân

Mở [bản chạy thử](http://127.0.0.1:43591/) trên máy đang chạy ACM. Nếu đã tắt, từ thư mục dự án chạy `node tools/learning-pilot.mjs`. Cần Node từ 22.13. Máy thử dùng Node 24.19.0.

## Thử trong năm phút

1. Mở Cài đặt → Tự học. Chọn **Tự áp dụng an toàn**, đánh dấu các tài khoản được dùng chung kinh nghiệm, bấm **Lưu cài đặt**. Nếu muốn xem trước mà không đổi prompt, chọn **Chỉ quan sát**.
2. Trong một chat mới gửi riêng câu “Từ nay trả lời ngắn gọn”. Đợi lượt hoàn thành. Chọn **Chạy ngay** hoặc đợi đợt tự động hằng ngày. Mở Tự học và bấm Làm mới để xem bài đã chọn.
3. Mở chat khác cùng thư mục, dùng một tài khoản đã chọn. Gửi “Giải thích chức năng của dự án”. Sau đó thử “Riêng lần này viết chi tiết”. So sánh với chat khác thư mục.
4. Gửi “Sai rồi, phải lấy đủ cả 3 miền”. Trong phần Đề xuất, xem nguồn, thử Duyệt rồi Tạm ngưng. Chỉ bài đã duyệt mới được gợi ý khi giao việc báo cáo.
5. Thử hoãn, loại trừ chat hoặc dự án. Tắt để ngừng học và áp dụng. Quên tất cả và tắt sẽ xóa dữ liệu học trong kho thử, vẫn giữ transcript. Mở chat mới để kiểm tra vì model có thể còn nhớ nội dung của phiên cũ.

## Phân tích bằng tài khoản của chat gốc

Chọn chế độ học, chọn tài khoản, bật **Phân tích nền bằng agent của chat gốc** và lưu. Bật thêm **Dùng tài khoản khác khi tài khoản gốc hết hạn mức** nếu chấp nhận gửi câu cần xét sang tài khoản Codex hoặc Claude khác trên máy. Mỗi kho thử có tối đa 100 lần gọi nền mỗi ngày, tính cả lần thử lại. Lượt gọi dùng quota Codex hoặc Claude. Thống kê token chỉ gồm số CLI trả về trong các lượt đã ghi nhận.

ACM chỉ chuyển các câu ngắn có dấu hiệu góp ý hoặc chỉ dẫn lâu dài tới tài khoản gốc trong phiên CLI riêng. CLI có thể dùng model khác lựa chọn trong chat. Không chuyển sang tài khoản khác. Không cần Ollama. Từng bài học AI vẫn phải được duyệt.

Khi chuyển từ bản cũ, hàng đợi lịch sử tạm dừng. Bật tùy chọn trên, lưu rồi chọn **Tiếp tục** để cho phép xử lý các lượt còn lại bằng nhà cung cấp gốc.

## Học từ hội thoại trước đây

1. Lưu chế độ học, các tài khoản muốn dùng chung kinh nghiệm và tùy chọn dùng agent của chat gốc. **Chỉ quan sát** cho phép phân tích nhưng chưa chèn gợi ý vào chat mới.
2. Tại **Học từ lịch sử hội thoại**, chọn **ACM chính** hoặc **Bản thử**, chọn 7 ngày, 30 ngày, 90 ngày hoặc tất cả thời gian. Bấm **Xem trước lịch sử**. Bước này đọc và lọc tệp trên máy, chưa gửi nội dung tới model.
3. Chọn dự án rồi đánh dấu các chat cần học, hoặc chọn tất cả đang hiện. Kiểm tra số lượt và bấm **Học từ chat đã chọn**. Nếu nguồn thay đổi sau khi xem trước, hãy xem trước lại. Các lượt đã nhập được nhận diện theo kho, chat, vị trí và dấu kiểm nội dung.
4. Mỗi ngày lúc 08:00 giờ máy hoặc khi mở ACM sau giờ này, một đợt chạy nền xử lý các lượt đang chờ. Chat mới phát sinh trong đợt sẽ chờ đợt sau. **Chạy ngay** xử lý hàng đợi hiện có ngay cả khi đang chat, giữ nguyên lịch sử đã tạm dừng. Nhập lịch sử, tiếp tục hoặc thử lại sẽ bắt đầu ngay. Mỗi đợt ưu tiên chat mới trước, sau đó xét lịch sử theo nhóm tối đa 64 lượt cùng chat, dự án và tài khoản. Đọc theo thứ tự lưu, bao gồm lời bổ sung giữa lượt có thể xác minh. Chỉ gửi các câu người dùng đã lọc có dấu hiệu góp ý. Các câu trùng chỉ tính một lần. Mỗi nhóm gửi đi dùng một lần gọi agent. Khi mở mục Tự học, tiến độ cập nhật mỗi 5 giây. Số đã xét bao gồm lượt AI phân tích, lượt lọc tại máy và lượt lỗi. Có thể tạm dừng, tiếp tục và thử lại lượt lỗi. Việc đổi chế độ, tắt AI hoặc thu hẹp tài khoản có thể hủy phần hàng đợi chưa chạy. Chọn nhập lại để tiếp tục.
5. Mỗi nhóm cho tối đa một đề xuất dưới dạng “Khi …, …”. Cần trích dẫn khớp từ hai lời nhắn khác nhau hoặc một chỉ dẫn rõ ràng cho tương lai. Agent có thể trả về rỗng. Kiểm tra tự động chỉ xác thực nguồn và từ khóa, người dùng vẫn cần đánh giá ý nghĩa trước khi duyệt. **Quên phần đã nhập** gỡ hàng đợi và bằng chứng lịch sử trong kho học. Bài còn bằng chứng độc lập từ chat mới vẫn được giữ. Các tệp gốc không bị sửa.

Chỉ đọc các cặp tin người dùng và trả lời hoàn chỉnh trong thư mục chats của ACM, có cùng tài khoản xác định và dự án được phép. Bỏ qua lượt nhóm, tin chèn giữa lượt, lượt khôi phục, tệp đính kèm và nội dung không đạt bộ lọc. Không quét trực tiếp kho riêng của nhà cung cấp. Lịch sử cũ không tính vào số lượt làm việc mới trong báo cáo tuần. Giới hạn 7 ngày của AI trực tiếp không áp dụng cho phần nhập đã chọn.

## Phạm vi dữ liệu

- Cấu hình, chat ACM và dữ liệu học của bản thử nằm trong `%USERPROFILE%\.acm-learning-pilot`. SQLite nằm dưới `shared\learning-v1`. Tài khoản Claude và Codex dùng thư mục CLI đã có. Tin nhắn thật vẫn có thể dùng quota và tạo lịch sử của nhà cung cấp.
- Chỉ làm việc với những tài khoản được phép chia sẻ kinh nghiệm. Phạm vi dự án dựa trên đường dẫn thư mục. Thêm “Mọi dự án, ” trước một sở thích an toàn nếu cần dùng chung.
- Mỗi thứ Hai sau 08:00 giờ máy, khi ACM rảnh, tổng kết tuần trước được tạo nếu có dữ liệu. Khi mở lại, worker kiểm tra tối đa 12 tuần gần nhất. Không gửi ra ngoài. Lượt có gợi ý là số lượt ACM đưa bài vào prompt, chưa xác nhận model làm theo.
- Khi không bật AI, ACM dùng các mẫu câu ngắn trong [policy.mjs](../src/learning/policy.mjs). Không tự sửa code hoặc cấp quyền.

## Kiểm tra và quay lui

Chạy `node --test --test-concurrency=1 test/learning.test.mjs test/learning-pilot.test.mjs` để dùng dữ liệu giả lập. Bài đo đối chứng chỉ chấm việc đưa đúng gợi ý vào prompt. Hai kỳ báo cáo thật cần theo dõi riêng số lần nhắc lại, gợi ý sai và thời gian phản hồi với cùng nhóm nhiệm vụ.

Để quay về ACVX đã cài, tắt học và dùng lại ứng dụng chính. Nếu chạy từ terminal, chờ hết lượt đang xử lý trước khi bấm Ctrl+C. Chỉ sao lưu hoặc khôi phục kho thử sau khi đóng bản thử. Không khôi phục bản sao chứa nguồn đã yêu cầu quên.
