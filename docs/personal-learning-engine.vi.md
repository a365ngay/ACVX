# ACM | Trợ lý cá nhân tự tích lũy kinh nghiệm

**Thiết kế đề xuất 0.1 · 16/12/2026 · Mốc mã nguồn f2cc878 · [Kế hoạch triển khai](personal-learning-plan.vi.md)**

## 1. Kết quả mong muốn

Sau vài tuần, người dùng ít phải nhắc lại cùng một yêu cầu, ít phải sửa lại kết quả và dành ít thời gian hơn để quản lý agent. ACM cần giải thích được đã học điều gì, từ đâu, vì sao áp dụng cho công việc hiện tại và cách hoàn tác.

Ba tình huống nghiệm thu xuyên suốt

1. Người dùng nói “Từ giờ báo cáo tuần của dự án này chỉ cần đầu mục lớn”. Chat tuần sau đổi agent vẫn áp dụng. Một yêu cầu “tuần này viết chi tiết” chỉ ghi đè lượt đó. Dự án khác không bị ảnh hưởng.
2. Người dùng sửa nhiều lần “thiếu miền thứ ba”. ACM ghi nhận các lần độc lập, đề xuất checklist kèm phạm vi và nguồn. Khi người dùng duyệt, agent kiểm tra độ phủ trước khi kết luận. Không suy ra danh sách miền từ số lần nhắc.
3. Agent thường phải xử lý thủ công cùng một hạn chế của ACM. Báo cáo tuần gom thành một đề xuất có cách tái hiện, chi phí và phép thử. Chỉ tạo thay đổi mã sau khi người dùng cho phép phát triển.

Phiên bản đầu gồm học nền, cá nhân hóa xuyên chat và báo cáo tuần. Không huấn luyện lại trọng số model, quét mặc định toàn bộ lịch sử, ghi vào AGENTS.md, bộ nhớ riêng của nhà cung cấp hoặc tự phát hành phần mềm.

## 2. Tích hợp với ACM hiện tại

| Điểm đã có | Thay đổi đề xuất |
|---|---|
| [chats.mjs](../src/chats.mjs) lưu transcript JSONL dưới cfg.hub/chats | Sau append thành công, phát tín hiệu nội bộ chỉ chứa định danh. Dùng transcript làm nguồn đọc bù. Tách khỏi hàng đợi tin nhắn chưa gửi. |
| [orchestrator.mjs](../src/orchestrator.mjs) có buildPrompt, injected, resumed và các nhánh kết thúc lượt | Gắn mã lượt ổn định, nguồn và trạng thái kết thúc. Chọn bài học trước các nhánh trả về sớm. Không ghi phần gợi ý vào tin nhắn gốc. |
| [chat.mjs](../src/chat.mjs) và [web/server.mjs](../src/web/server.mjs) cùng gọi sendMessage | Dùng chung hàm chọn bài học. CLI một lượt lấy bản đã tính sẵn nếu có, thoát ngay sau công việc chính. |
| [team.mjs](../src/team.mjs) có prompt riêng và ghi một cặp tin nhắn tổng hợp | Planner nhận mục tiêu, worker nhận ràng buộc liên quan, reviewer nhận tiêu chí kiểm tra độc lập. Không đếm từng agent như một xác nhận. |
| [history/index-worker.mjs](../src/history/index-worker.mjs) và [history/indexer.mjs](../src/history/indexer.mjs) | Dùng lại mẫu worker_threads và node:sqlite của repo. Tách DB học khỏi chỉ mục lịch sử có thể tạo lại và khỏi nguồn chat bên ngoài. |
| [token-saver.mjs](../src/token-saver.mjs) | Tính cả phần bài học vào ngân sách prompt, giảm hoặc bỏ khi thiếu chỗ. |

### Luồng xử lý

```mermaid
flowchart LR
  U[Người dùng] --> P[Ghép prompt] --> A[Agent] --> T[Transcript]
  T -. tín hiệu .-> W[Worker nền]
  T -. đọc bù .-> W
  W --> E[Bằng chứng] --> L[Bài học có phiên bản]
  L --> G{Kiểm tra phạm vi và quyền}
  G --> C[Bản đọc nhanh] --> P
  G --> R[Báo cáo tuần] --> D[Quyết định của người dùng]
  D --> L
  A -. kết quả độc lập .-> E
```

**Quyết định kiến trúc.** Dùng một worker cho mỗi kho cá nhân, SQLite riêng và bản đọc nhanh bất biến trong RAM. Không thêm dịch vụ máy chủ hay vector database ở giai đoạn đầu. Worker xây sẵn chỉ mục từ khóa theo phạm vi. Đường gửi tin chỉ tra cứu cục bộ có giới hạn, không đợi worker, không gọi model và không truy vấn SQLite đồng bộ. Khi thiếu bản hợp lệ, chạy chat bình thường. Chi phí chấp nhận được là bài học mới có thể đến muộn một lượt.

## 3. Thu thập và vận hành nền

1. Khi người dùng bật học, đánh dấu vị trí cuối mỗi transcript. Mặc định chỉ học phần phát sinh sau mốc đó. Chat bị loại trừ không được thu thập hoặc nhận gợi ý. Nhập lịch sử cũ là thao tác riêng có phạm vi và bản xem trước.
2. Sau khi ghi transcript, gửi thông báo không chờ phản hồi. Worker đọc từ byte offset đã chốt đến dòng hoàn chỉnh cuối cùng. Lưu công việc và cập nhật offset trong cùng giao dịch. Nếu mất thông báo, đối soát tệp đã thay đổi khi khởi động và theo từng đợt nhỏ khi rảnh. Không quét nội dung toàn bộ tệp mỗi lượt.
3. Khóa chống trùng gồm chủ sở hữu, chat, thế hệ tệp, mã lượt gốc và đoạn tin. Nếu chưa có mã lượt thì dùng vị trí dòng và dấu kiểm nội bộ. Khi resume, nối về lượt gốc. Tin injected là phản hồi riêng trong cùng lượt. Khi tệp bị thay thế hoặc rút ngắn, dừng nhập và đối soát trước khi xử lý tiếp.
4. Một worker giữ lease có hạn và số thế hệ tăng dần. Chỉ chủ lease hiện tại được ghi kết quả. Không giữ giao dịch trong lúc gọi model. Công việc quá hạn được lấy lại, lỗi tạm thời thử lại có giãn cách, sau 3 lần chuyển sang danh sách lỗi. Không lặp vô hạn khi hết quota.
5. Ưu tiên quyết định tắt, quên và thu hồi trước các việc phân tích. Khi có lượt chat mới, ngừng cấp việc nặng, hủy suy luận nền nếu hỗ trợ. Không dùng chung phiên đăng nhập agent đang xử lý công việc. Hết ngân sách thì hoãn AI, vẫn cho phép quản lý bộ nhớ.
6. Khi chỉ dùng CLI ngắn hạn, tín hiệu có thể mất. Lần mở ACM tiếp theo đọc bù. Không tự cài dịch vụ chạy cùng hệ điều hành. Khi ACM đóng, báo cáo được tạo bù sau khi mở lại.

Giá trị khởi điểm để thử nghiệm, có thể chỉnh sau đo đạc

| Hạng mục | Đề xuất |
|---|---|
| Tác vụ nặng | Tối đa 1 tác vụ, sau 60 giây không có lượt đang chạy hoặc chờ, kiểm tra lại trước từng tác vụ |
| AI nền | Ưu tiên local đã cấu hình. Mặc định 0 cuộc gọi trả phí. Khi chưa có model chỉ dùng luật hẹp và mẫu báo cáo xác định trước |
| Ngân sách prompt | 0–3 bài, tối đa 300 token ước tính mỗi lượt đơn hoặc tổng các vai trò trong một lượt nhóm. Không bắt buộc nạp đủ |
| Độ trễ | Mục tiêu phần chọn bài học p95 dưới 5 ms trên máy chuẩn thử nghiệm. Đo thêm thời gian từ gửi đến sự kiện agent đầu tiên |
| Tài nguyên | Chia lô tối đa 20 lượt, theo dõi RAM, CPU, độ dài hàng đợi và tuổi việc cũ nhất. Khi thiếu bộ nhớ, bỏ cache và hoãn phân tích |

## 4. Học từ hội thoại

### Bằng chứng và độ tin cậy

Tách lời người dùng tự viết khỏi nội dung trích dẫn, prompt hệ thống, gợi ý do ACM sinh, kết quả công cụ và tệp đính kèm. Chỉ lời người dùng có nguồn rõ mới có thể xác lập sở thích. Câu trả lời “đúng rồi” chỉ gắn với lựa chọn rõ ràng vừa hỏi. Không lấy im lặng, lượt đã hoàn tất, kết quả của chính model hay số lần nạp làm bằng chứng đúng.

Worker lọc tín hiệu trước, sau đó chỉ đưa đoạn ngắn đã che dữ liệu nhạy cảm vào bộ trích xuất. Model trả dữ liệu có cấu trúc gồm loại, điều kiện, hành vi đề xuất, ngoại lệ, nguồn và mức chắc chắn. Kiểm tra schema, giới hạn độ dài, loại bỏ lệnh thực thi và tham chiếu ngoài phạm vi. Model không tự đặt trạng thái active hay tự cấp quyền.

| Tín hiệu | Xử lý |
|---|---|
| “Lần này”, “riêng file này” | Chỉ giữ trong lượt hoặc chat |
| “Từ nay”, “luôn” với sở thích trình bày rõ ràng | Có thể kích hoạt ngay nếu đúng danh mục an toàn và phạm vi rõ |
| Cùng một chỉnh sửa ở ít nhất 2 chat độc lập | Tạo ứng viên có dẫn chứng. Chỉ thử với sở thích rủi ro thấp |
| Quy tắc nghiệp vụ, lựa chọn model có chi phí, quy trình có tác dụng bên ngoài | Đề xuất kèm tác động và điều kiện áp dụng |
| “Không còn dùng cách này nữa” | Tạm ngưng bài khớp rõ ngay, lưu lý do. Nếu mơ hồ thì không tự xóa |
| Tool báo lỗi rồi test thành công | Lưu quan sát kỹ thuật cùng môi trường và phiên bản, chưa kết luận nguyên nhân |

### Vòng đời và quyền

```text
candidate → shadow → trial → active → suspended → retired
candidate → active  (chỉ dẫn rõ thuộc danh mục an toàn hoặc được duyệt)
candidate / shadow / trial → rejected
suspended → active  (phiên bản mới đã kiểm tra)
```

Shadow chỉ ghi nhận bài nào sẽ khớp, chưa đổi prompt. Trial giới hạn theo phạm vi và số lượt, có ngày hết hạn. Active có thể được củng cố bằng bằng chứng mới. Mỗi thay đổi nội dung tạo phiên bản mới. Giữ riêng số lần được chọn, số lần thực sự áp dụng, xác nhận, phản bác và kết quả chưa biết.

| Chế độ | Điều kiện | Trải nghiệm |
|---|---|---|
| Tự áp dụng | Sở thích ít rủi ro, rõ nguồn và phạm vi, có thể đảo ngược | Áp dụng im lặng, xuất hiện trong tổng kết với nút hoàn tác |
| Tự thử | Chọn ngữ cảnh hoặc định dạng an toàn đã qua thử đối chứng | Giới hạn 5 lượt phù hợp hoặc 7 ngày. Thiếu bằng chứng thì quay lại shadow |
| Đề xuất | Checklist nghiệp vụ, workflow hoặc thay đổi ảnh hưởng nhiều dự án | Gom vào báo cáo tuần, cho xem trước và chỉnh phạm vi |
| Duyệt riêng | Sửa mã, quyền, model trả phí, gửi dữ liệu ngoài máy, triển khai | Không nằm trong nút duyệt hàng loạt. Duyệt một phương án không cấp quyền cho những lần sau |

### Truy xuất khi giao việc

Lọc bắt buộc theo chủ sở hữu → dự án → trạng thái → hiệu lực → loại việc. Dùng định danh dự án từ thư mục repo đã chuẩn hóa và liên kết worktree xác minh được. Nếu không chắc, chỉ lấy sở thích cá nhân được phép. Không dùng tên thư mục trùng nhau để gộp.

Sau khi lọc, xếp theo mức khớp nhiệm vụ, phạm vi cụ thể, xác nhận trực tiếp và độ mới. FTS5 giúp tìm ứng viên trong worker, cần kiểm tra khả dụng ở runtime đóng gói. Dự phòng bằng chỉ mục từ khóa nhỏ. Kiểm thử tiếng Việt có dấu, không dấu và thuật ngữ Anh–Việt.

Chính sách hệ thống, quyền công cụ và chỉ dẫn dự án luôn được giữ. Yêu cầu hiện tại ưu tiên hơn kinh nghiệm cũ. Trong các bài tương thích, ưu tiên bài cụ thể đã xác nhận. Mâu thuẫn chưa rõ thì bỏ cả hai và đưa vào đợt rà soát. Không chèn nguyên văn transcript. Mỗi gợi ý có mã phiên bản, điều kiện và hành vi ngắn. Theo dõi bài đã gửi theo phiên provider để hạn chế lặp. Khi thu hồi, ngừng gửi và vô hiệu hóa ngữ cảnh cũ ở phiên tiếp theo nếu cần.

## 5. Mô hình dữ liệu và quyền riêng tư

Kho đề xuất nằm dưới thư mục dữ liệu riêng theo chủ ACM, tách khỏi repository. cfg.hub dùng chung giữa profile nên không coi profile nhà cung cấp là danh tính người dùng. MVP giới hạn một chủ cục bộ cho mỗi kho, chỉ chia sẻ giữa các profile mà chủ đã cho phép. Không đưa kinh nghiệm sang máy khách từ xa hay tài khoản khác khi chưa có ánh xạ tin cậy.

| Bảng | Trường chính và ràng buộc |
|---|---|
| sources | owner, chat, generation, offset, enabled_from, excluded, deleted_at. Khóa duy nhất theo nguồn |
| jobs | event_key duy nhất, state, attempts, available_at, lease_until, lease_epoch. Chỉ mục theo state và available_at |
| evidence | id, event_key, source_ref, kind, polarity, observed_at, independent_group. Không nhân bản toàn văn |
| lessons | id, owner, scope_type, scope_id, category, canonical_key, current_version, state, expires_at. Duy nhất theo chủ, phạm vi và khóa chuẩn |
| lesson_versions | lesson_id, version, condition, behavior, exceptions, risk, policy_version, created_at. Khóa ghép theo bài và phiên bản |
| provenance | source_id, derived_type, derived_id, version. Theo dấu từ bằng chứng tới bài, đề xuất, báo cáo và skill |
| applications | turn_id, role, lesson_id, version, mode, outcome, verifier, latency_ms, token_estimate. Chống đếm lặp theo lượt và bài |
| recommendations | id, version, impact, rationale, decision, snooze_until, decided_at. Quyết định chỉ áp dụng cho phiên bản đã xem |
| reports | owner, local_week, timezone, revision, cutoff, metrics, status. Một báo cáo công khai mỗi chủ và tuần |
| audit | action, entity_id, revision, actor, timestamp, reason_code. Không ghi prompt, bí mật hoặc dữ liệu thô |

SQLite dùng giao dịch ngắn, foreign keys, WAL và migration có phiên bản. Tạo DB riêng theo cờ tính năng. Khi hạ phiên bản ứng dụng, ngừng worker và bỏ qua DB chưa tương thích. Kiểm thử migration lên/xuống trên bản sao trước phát hành. Không đổi định dạng transcript cũ ngoài trường tùy chọn.

**Quên dữ liệu.** Khi xóa chat, chặn truy xuất ngay, tăng phiên bản cache và hủy job liên quan. Gỡ dẫn chứng, tính lại bài còn nguồn khác, thu hồi bài mất căn cứ và làm mới chỉ mục, đề xuất, báo cáo liên quan. Bài đã từ chối không tự sinh lại từ cùng nguồn. Khôi phục chat từ thùng rác không tự kích hoạt lại bài. Lệnh quên vĩnh viễn cần loại bỏ cả bản dẫn xuất và chặn nhập lại từ lịch sử cũ. Không hứa xóa được nội dung từng gửi sang provider, bản xuất hay backup ngoài ACM.

**Lưu giữ đề xuất.** Ứng viên chưa được xác nhận hết hạn sau 30 ngày, dữ liệu đo chi tiết 90 ngày, báo cáo tổng hợp 12 tuần. Xem xét lại kiến thức phụ thuộc phiên bản khi môi trường đổi. Bài được ghim vẫn chịu quy tắc thu hồi và xóa nguồn.

## 6. Báo cáo tuần và thao tác người dùng

Đề xuất mặc định tổng kết tuần từ thứ Hai đến hết Chủ nhật theo múi giờ đã chọn, tạo lúc 08:00 thứ Hai kế tiếp. Lưu mốc thời gian UTC và múi giờ của kỳ. Khi mở muộn, tạo bù một thông báo gộp. Chạy lại cùng kỳ cập nhật revision, không gửi trùng. Hiển thị trong ACM, không tự gửi email hay tin nhắn ngoài ứng dụng.

1. **Điều đã cải thiện** gồm số liệu có mẫu số, so sánh kỳ trước và tỷ lệ chưa biết. Nếu thiếu dữ liệu, ghi rõ chưa đủ cơ sở.
2. **Đã tự áp dụng** gồm thay đổi, phạm vi, ví dụ đã ẩn thông tin riêng và hoàn tác một lần bấm.
3. **Cần quyết định** gồm tối đa ba đề xuất ưu tiên theo tần suất, tác động, độ tin cậy và chi phí. Cho phép duyệt nhóm an toàn, sửa, hoãn hoặc từ chối. Không nhắc lại đề xuất đã từ chối nếu chưa có bằng chứng mới.
4. **Lỗi còn lặp lại** gồm điều kiện tái hiện, số lần, cách kiểm tra và đề nghị tạo skill hoặc sửa ACM. Không tự mở ticket bên ngoài.
5. **Chi phí nền** gồm số lượt đã xử lý, tồn đọng, token, lỗi phân tích và thời gian tạm ngừng. Không quy đổi sang tiền khi thiếu đơn giá.

Nếu không có thay đổi đáng chú ý, lưu báo cáo im lặng. Cài đặt tập trung tại Settings → Intelligence, có tắt toàn bộ, chỉ quan sát, cân bằng, loại trừ chat/dự án và quên dữ liệu. Không mở hộp thoại sau mỗi lượt.

### Hợp đồng API nội bộ đề xuất

Các đường dẫn dưới đây có tiền tố /api/learning. Chỉ chủ cục bộ đã xác thực được quản lý. Kiểm tra tại server, mặc định chặn truy cập qua remote và token chỉ dành cho tệp. Không nhận đường dẫn tệp hoặc owner tùy ý từ client.

| Phương thức và đường dẫn | Hành vi |
|---|---|
| GET /status, GET /lessons | Trạng thái, ngân sách và danh sách theo scope, state, cursor. Không trả transcript |
| PATCH /settings | Kiểm tra danh sách trường được phép, cập nhật revision và hủy cache khi tắt |
| GET /reports/:week | Trả chỉ số, số mẫu, thay đổi và các đề xuất theo phiên bản |
| POST /decisions | Nhận requestId và danh sách id, expectedVersion, action. Xác thực cả lô trước khi ghi, không cho duyệt nhóm mục rủi ro cao |
| POST /forget | Nhận loại phạm vi và id hợp lệ. Chặn ngay, trả 202 cùng jobId để theo dõi dọn dữ liệu |
| GET /jobs/:id | Chỉ trả tiến độ và mã lỗi đã làm sạch của chủ hiện tại |

Gửi lại cùng requestId và cùng nội dung trả kết quả cũ. Dùng 403 khi thiếu quyền, 409 nếu phiên bản thay đổi, 422 với quyết định không hợp lệ. Khi worker lỗi, chat tiếp tục, thao tác quản lý chưa lưu phải báo thất bại rõ ràng.

## 7. Đánh giá và nâng cấp bản thân

| Chỉ số | Cách tính |
|---|---|
| Tỷ lệ phải nhắc lại | Số nhiệm vụ có chỉnh lại cùng vấn đề / số nhiệm vụ có cơ hội áp dụng. Đếm một lần mỗi nhiệm vụ |
| Áp dụng sai | Số lần bị phản bác có liên hệ trực tiếp / số lần áp dụng có đánh giá. Báo riêng số chưa biết |
| Hiệu quả đối chứng | Thắng, hòa, thua trên cùng bộ tình huống có và không có bài học. Tách theo model, phiên bản và loại việc |
| Chi phí | Token bổ sung, token học nền, thời gian chờ và tài nguyên. Chỉ gọi là tiết kiệm khi có đối chứng |

Tái chạy cặp tình huống trên dữ liệu giả lập hoặc đã được phép và làm sạch. Giữ nguyên đầu vào, model, công cụ giả lập và tiêu chí chấm. Tách ca dùng để rút bài khỏi ca đánh giá. Dùng kiểm thử độc lập hoặc chấm mù. Không phát lại lệnh trên hệ thống thật. Mẫu ít chỉ là tín hiệu thử nghiệm. Nếu sai chủ, sai dự án hoặc vượt quyền, đình chỉ ngay và rà soát toàn bộ phiên bản liên quan.

Lộ trình nâng cấp đi từ kinh nghiệm đến checklist, skill có phiên bản, rồi đề xuất sửa ACM. Mỗi cấp cần bằng chứng mới. Một đề xuất sửa mã phải có lỗi tái hiện, test thất bại trước sửa, bản vá cách ly, test sau sửa, đánh giá tác động và cách quay lui. Agent không tự thay đổi chính sách quyền, tiêu chí chấm hay tự duyệt phát hành của mình.

### Cơ sở tham khảo

[Reflexion](https://arxiv.org/abs/2303.11366) gợi ý dùng phản hồi ngôn ngữ và bộ nhớ kinh nghiệm. [Large Language Models Cannot Self-Correct Reasoning Yet](https://arxiv.org/abs/2310.01798) nêu hạn chế khi tự sửa suy luận thiếu phản hồi bên ngoài. Đây là cơ sở chọn phương pháp thử nghiệm. Hiệu quả trên ACM cần được đo riêng.
