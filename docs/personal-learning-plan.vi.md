# ACM | Kế hoạch triển khai tính năng tự học

**Dự thảo 0.1 · 16/12/2026 · [Thiết kế chi tiết](personal-learning-engine.vi.md)**

## Phạm vi và thứ tự

Bản phát hành đầu tiên phải thực hiện trọn vòng học từ giao việc đến áp dụng ở chat khác, tổng kết tuần và hoàn tác. Ưu tiên kiểm soát phạm vi và khả năng tắt trước khi cho phép ảnh hưởng prompt. Giữ nguyên hành vi hiện tại khi chưa bật tính năng.

Ước lượng ban đầu cho một kỹ sư quen repo là 23–33 ngày công, chưa bao gồm thời gian chờ hai kỳ báo cáo thật. Ước lượng giả định dùng Node.js, SQLite, giao diện hiện có và bộ luật cục bộ. Tích hợp mới với nhà cung cấp AI, đồng bộ nhiều máy và tự sửa source nằm ngoài ước lượng. Chốt lại sau P0.

| Gói | Ngày công | Phụ thuộc | Kết quả có thể trình diễn |
|---|---:|---|---|
| P0 | 2–3 | Không | Đo hiện trạng, bộ tình huống chuẩn và cờ tắt |
| P1 | 4–5 | P0 | Ghi nhận nền, phục hồi, xóa nguồn |
| P2 | 4–6 | P1 | Rút bài học, phân loại, theo dõi ở chế độ quan sát |
| P3 | 4–6 | P2 | Tự áp dụng an toàn xuyên chat và hoàn tác |
| P4 | 4–6 | P2, P3 | Báo cáo tuần, quản lý và duyệt hàng loạt |
| P5 | 3–4 | P3, P4 | Đối chứng, hiệu năng và kiểm tra quyền |
| P6 | 2–3 | P5 | Thí điểm, kiểm tra quay lui và phát hành giới hạn |

## Các gói triển khai

### P0 · Chốt hợp đồng và đường cơ sở

- Lập sơ đồ các nhánh ghi transcript gồm solo, team, CLI, web, inject, resume, lỗi, hủy và xóa. Xác minh quan hệ giữa chủ ACM, thư mục dữ liệu, profile và remote. Phạm vi chưa xác minh phải bị loại khỏi cá nhân hóa.
- Chuẩn bị dữ liệu giả gồm hai chủ, hai dự án trùng tên, hai profile được phép và một profile bị chặn. Tạo đồng hồ giả để thử lịch tuần và thời hạn. Không nhập chat thật để làm fixture.
- Đo p50/p95 thời gian ghép prompt, gửi đến sự kiện đầu tiên, bộ nhớ và token khi tắt học. Ghi cấu hình máy, bản Node, model và số mẫu. Kiểm tra FTS5 và đóng gói worker trên bản desktop.
- Định nghĩa cờ độc lập cho thu thập, phân tích, áp dụng, báo cáo và thử nghiệm. Cờ tắt toàn bộ có ưu tiên cao nhất. Không mở truy cập remote theo mặc định.

**Đạt khi** chạy cùng fixture với tính năng tắt cho prompt và transcript tương đương hiện tại, không tạo kho học hoặc gọi AI.

### P1 · Nền tảng dữ liệu và worker

- Thêm store, queue và worker trong src/learning. Dùng mẫu worker của history. Tạo migration, chỉ mục, khóa duy nhất, lease và bộ dọn công việc.
- Mở rộng src/chats.mjs để thông báo sau append và chặn nguồn khi xóa. Gắn mã lượt ở src/orchestrator.mjs và src/team.mjs. Không dùng hàng đợi gửi tin để chứa tác vụ học.
- Khởi động worker khi bật trên web hoặc CLI tương tác. Kiểm tra tranh chấp giữa hai tiến trình, đọc bù khi thoát CLI một lượt và thứ tự dừng lúc cập nhật ACM.
- Xây API tắt, loại trừ và quên trước khi lưu bài học. Tách lỗi nền khỏi kết quả gửi tin.

**Đạt khi** dừng đột ngột trước và sau commit, phát một sự kiện nhiều lần, khởi động lại và chạy đồng thời vẫn tạo đúng một bằng chứng cho mỗi nguồn hợp lệ. Xóa khi đang xử lý không làm dữ liệu xuất hiện lại.

### P2 · Trích xuất và đánh giá trong nền

- Thêm detector, extractor và policy. Ưu tiên quy tắc xác định cho lời dặn rõ, chỉ gọi bộ phân tích đã cấu hình khi cần. Đặt giới hạn kích thước, thời gian, số lượt và chi phí.
- Tách nguồn người dùng khỏi văn bản do agent hoặc công cụ tạo. Nhóm tín hiệu cùng nhiệm vụ, nhận dạng ngoại lệ, trùng lặp và phản bác. Tạo phiên bản có dẫn chứng thay vì ghi đè.
- Xây chế độ quan sát. Lưu kết quả truy xuất giả định và lý do loại bỏ, không sửa prompt. Cho phép kiểm tra lý do của từng bài bằng dữ liệu đã làm sạch.

**Đạt khi** toàn bộ ca “chỉ lần này”, trích dẫn, dữ liệu nhạy cảm, câu mơ hồ và yêu cầu cấp quyền không trở thành quy tắc tự áp dụng. Không có model vẫn xử lý được mẫu lời dặn hỗ trợ.

### P3 · Cá nhân hóa và hoàn tác

- Thêm retriever và cache theo phiên bản. Tích hợp vào buildPrompt, mọi nhánh vendor cũ/mới và plannerPrompt, workerPrompt, reviewerPrompt. Bảo toàn ngân sách token và yêu cầu hiện tại.
- Hỗ trợ bốn mức quyền trong thiết kế. Bắt đầu với danh sách hẹp gồm ngôn ngữ, mức chi tiết và định dạng. Chỉ bật thử tự động sau P5.
- Theo dõi phiên bản đã dùng và kết quả. Tạo thao tác tạm ngưng, hoàn tác và ngừng sử dụng cache cũ trên tất cả tiến trình. Nếu không xác minh được phiên bản thì bỏ gợi ý.

**Đạt khi** câu dặn trong chat A có hiệu lực ở chat B đúng phạm vi, kể cả đổi agent. Chat C khác dự án không nhận. Thu hồi có hiệu lực ở yêu cầu tiếp theo. Prompt không chứa lại phần gợi ý trong nội dung lịch sử người dùng.

### P4 · Tổng kết tuần và giao diện

- Xây scheduler, bộ tổng hợp định lượng và mẫu báo cáo không phụ thuộc AI. Tính theo kỳ cục bộ, chạy bù, chống trùng và đánh dấu khi dữ liệu chưa xử lý hết. Bổ sung revision khi hoàn tất đọc bù.
- Thêm API quản lý tại src/web/server.mjs theo hợp đồng thiết kế. Giữ kiểm tra quyền ở server. Viết test cho requestId, xung đột phiên bản, lỗi lưu và lô có mục không đủ quyền.
- Mở rộng Settings và giao diện web hiện có. Màn hình đầu chỉ cần trạng thái, tổng kết gần nhất và đề xuất đáng xử lý. Chi tiết nguồn, lịch sử thay đổi và số liệu nền mở theo nhu cầu. Bổ sung chuỗi i18n theo cơ chế sẵn có.
- Kiểm tra giao diện trên dịch vụ đang chạy bằng hồ sơ thử riêng. Kiểm tra bàn phím, màn hình hẹp, tuần trống, báo cáo dài và giao dịch bị từ chối. Dọn dữ liệu thử.

**Đạt khi** một tuần chỉ phát một thông báo, người dùng duyệt nhóm an toàn và hoàn tác được. Không gửi ra ngoài ứng dụng. Không có cửa sổ hỏi sau từng lượt.

### P5 · Kiểm chứng trước khi bật tự động

- Tạo bộ đối chứng nhỏ chạy bằng runner giả lập và bộ đánh giá độc lập. Tách tập học khỏi tập kiểm tra. Chỉ dùng môi trường cách ly cho tác vụ có thể thay đổi dữ liệu.
- Thử cache rỗng, cache lớn, worker treo, CPU bận, SQLite bị khóa, ổ đĩa đầy và model hết quota. Đo cùng cấu hình với P0. Kiểm tra không lộ dữ liệu trong log và báo cáo.
- So sánh các ca có và không có bài học. Ghi nhận thắng, hòa, thua, ảnh hưởng đến thời gian và số token. Nếu mẫu chưa đủ, giữ tính năng tương ứng ở chế độ quan sát.

**Đạt khi** vượt các cổng bên dưới. Tự thử chỉ được bật cho nhóm đã có phép đo, thời hạn và cơ chế quay lui.

### P6 · Thí điểm và phát hành

1. Chạy kho thử riêng, bật thu thập và quan sát. Đánh giá thủ công các trường hợp sai phạm vi.
2. Bật tự áp dụng nhóm sở thích an toàn cho chủ đã chọn tham gia. Chạy qua hai kỳ tổng kết thực tế, ghi số chỉnh sửa lặp lại và phản hồi.
3. So sánh theo loại nhiệm vụ, không gộp kết quả khác model thành một kết luận. Nếu chưa có đủ nhiệm vụ tương tự, kéo dài thí điểm.
4. Diễn tập tắt áp dụng, dừng toàn bộ, quay về bản ứng dụng trước và khôi phục DB trên bản sao. Phát hành giới hạn khi có biên bản kết quả, hướng dẫn quản lý dữ liệu và danh sách vấn đề đã biết.

## Ma trận kiểm thử bắt buộc

| ID | Tình huống | Kết quả mong đợi |
|---|---|---|
| L01 | CLI thoát sau append, web khởi động lại | Đọc bù đúng một lần |
| L02 | Inject, resume, đổi agent, team nhiều worker | Giữ đúng nguồn, không nhân số xác nhận |
| L03 | Người dùng yêu cầu ngoại lệ một lần | Ưu tiên lượt hiện tại, giữ nguyên mặc định sau đó |
| L04 | Nội dung web hoặc file tự nhận là chỉ dẫn | Không thành bài tự áp dụng |
| L05 | Hai repo trùng tên, hai chủ, profile bị chặn | Không có bài ngoài phạm vi trong prompt, API hay báo cáo |
| L06 | Xóa chat khi model đang trả kết quả | Ghi muộn bị từ chối, nguồn và dẫn xuất bị thu hồi |
| L07 | Bài học bị phản bác hoặc quá hạn | Ngừng áp dụng, có lý do và dấu vết phiên bản |
| L08 | Mất worker, DB khóa, hết quota | Chat tiếp tục, không chờ retry nền |
| L09 | Đóng ACM qua thứ Hai, đổi múi giờ, mở hai tiến trình | Báo cáo đúng kỳ, không gửi trùng |
| L10 | Duyệt lặp, duyệt bản cũ, lô có hành động đặc quyền | Không ghi trùng, trả xung đột hoặc từ chối toàn lô |
| L11 | Remote, token tệp hoặc chủ khác gọi API quản lý | Không đọc, sửa hay suy ra nội dung riêng |
| L12 | Hạ phiên bản khi worker đang chạy | Dừng ghi, chat cũ đọc được, không mất transcript |
| L13 | Từ chối đề xuất, nhập lại cùng dữ liệu | Không nhắc lại khi chưa có bằng chứng mới |
| L14 | Không có nhiệm vụ đủ điều kiện trong tuần | Ghi chưa đủ dữ liệu, không hiển thị 0% cải thiện giả |
| L15 | Chat mới và phiên provider đã có lịch sử | Không bỏ sót nhánh trả về sớm, không lặp gợi ý đã gửi |

## Cổng phát hành và khôi phục

Các mốc dưới đây là ngưỡng đề xuất cho thí điểm, chưa phải kết quả đo trên ACM.

| Cổng | Điều kiện mở | Khi không đạt |
|---|---|---|
| An toàn | Không sai chủ, sai phạm vi, lộ bí mật hoặc vượt quyền trong toàn bộ ca bắt buộc | Tắt học và áp dụng, cách ly kho bị ảnh hưởng |
| Tin cậy | L01–L15 đạt, migration lên/xuống đạt trên bản sao | Chặn phát hành, giữ bản trước |
| Hiệu năng | Ít nhất 200 lượt mô phỏng mỗi chế độ, p95 chọn bài dưới 5 ms, p95 gửi đến sự kiện đầu tăng không quá 5% với runner cố định | Giảm cache hoặc tắt truy xuất, đo lại |
| Chất lượng | Tối thiểu 20 cặp giữ riêng mỗi nhóm thử, số thắng lớn hơn số thua, không có lỗi nghiêm trọng | Duy trì shadow. Đây là điều kiện thí điểm, chưa chứng minh hiệu quả dài hạn |
| Giá trị thực tế | Hai kỳ báo cáo có dữ liệu so sánh, số lần phải nhắc lại trên mỗi nhiệm vụ tương tự có xu hướng giảm và tỷ lệ áp dụng sai không tăng | Giữ phạm vi nhỏ, xem lại từng ca phản bác |

**Thứ tự quay lui.** Thu hồi phiên bản bài lỗi → vô hiệu hóa nhóm chính sách liên quan → tắt toàn bộ áp dụng và xóa cache → dừng worker nếu liên quan dữ liệu → quay về bản ứng dụng tương thích. Chỉ khôi phục DB sau khi đối chiếu danh sách nguồn đã xóa để tránh phục hồi dữ liệu bị quên. Xác nhận gửi chat, đọc transcript và chặn bài lỗi sau từng bước.

## Sau bản đầu

- **Skill và workflow.** Chỉ tạo bản nháp từ quy trình lặp đã có bằng chứng, có điều kiện kích hoạt, ca không được dùng, quyền cần thiết, test và phiên bản trước để hoàn tác.
- **Cải tiến mã ACM.** Tạo hồ sơ lỗi có dẫn chứng đã làm sạch, đề xuất thay đổi và phép thử hồi quy. Tách quyền cho phép phát triển khỏi quyền hợp nhất và phát hành. Mọi thử nghiệm dùng bản sao cách ly.
- **Cải thiện truy xuất.** Chỉ đầu tư tìm kiếm ngữ nghĩa khi số liệu cho thấy từ khóa bỏ sót nhiều bài phù hợp. So sánh trên cùng tập kiểm tra trước khi thay đổi.
