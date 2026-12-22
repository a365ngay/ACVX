# ACVX — Kế hoạch triển khai từ 1.6.3 đến 2.0

**Đích của đợt đầu** — Người dùng có thể tiếp tục công việc sau khi ACVX bị tắt hoặc agent hết quota mà không vô tình chạy lại thao tác chưa rõ kết quả.

Các số phiên bản dưới đây là mốc dự kiến. Nếu repository đã đi xa hơn, giữ phiên bản hiện tại và làm theo tiêu chí G1–G4. Không hạ cấp, tạo tag hoặc coi roadmap cũ là danh sách lỗi đã xác nhận.

## 1. Kiểm tra trước khi sửa

| Điểm đọc tại tag v1.6.3 | Điều đã biết | Câu hỏi cần trả lời trên nhánh hiện tại |
|---|---|---|
| [recover.mjs](https://github.com/a365ngay/ACVX/blob/v1.6.3/src/web/recover.mjs#L81-L113) | Có cơ chế tự tiếp tục một lần trong 24 giờ | Khi có thao tác chưa xác nhận, điều kiện nào ngăn chạy lại? |
| [server.mjs](https://github.com/a365ngay/ACVX/blob/v1.6.3/src/web/server.mjs) | Có đường khởi động lại và tiếp tục thủ công | Hai đường cùng tới có tạo hai lượt không? |
| [team.mjs](https://github.com/a365ngay/ACVX/blob/v1.6.3/src/team.mjs#L376-L415) | Có đổi profile sau lỗi quota hoặc xác thực | Agent sau có biết chính xác việc đã làm và phần cần xác nhận không? |
| [team-budget.mjs](https://github.com/a365ngay/ACVX/blob/v1.6.3/src/team-budget.mjs) | Trần số lần gọi, giới hạn mềm thời gian và token, dự phòng review | Retry và phục hồi có làm mất số chi phí đã ghi nhận không? |
| [desktop.yml](https://github.com/a365ngay/ACVX/blob/v1.6.3/.github/workflows/desktop.yml#L38) | Bước trước build gọi hai bộ test | Workflow khác đã bắt buộc chạy đủ test ở cùng SHA chưa? |

Đọc thêm orchestrator, adapter từng CLI, xử lý approval, lưu lịch sử, UI và test liên quan. Vẽ lại đường đi của một lượt trong báo cáo bằng tên hàm thực tế. Phân biệt sự kiện bắt đầu, kết quả công cụ, kết quả agent và trạng thái đã ghi xuống đĩa. Một câu trả lời của agent không chứng minh lệnh đã chạy thành công.

## 2. G1 · Mốc 1.6.4 · Tạo bằng chứng trước khi sửa

- Ghi SHA, Node, OS, phiên bản CLI nếu có. Đọc package.json, dùng Node phù hợp với engines. Chạy npm test trước khi thay đổi và ghi các lỗi có sẵn.
- Tìm bộ giả lập agent sẵn có. Dùng thư mục dữ liệu riêng, Git repo tạm, đồng hồ giả khi cần. Không đọc khóa hay lịch sử thật. Mỗi test tự dọn dữ liệu nó tạo.
- Tạo một lệnh giả ghi mã thao tác vào file đếm bên ngoài worktree thử nghiệm. Cho tiến trình con dừng đúng sau khi ghi nhưng trước khi gửi kết quả. Khởi động lại bằng cùng kho trạng thái, quan sát số lần gọi, nội dung file đếm và trạng thái UI. Không dùng thời gian sleep ngẫu nhiên để mô phỏng lỗi.
- Nếu lỗi tái hiện, giữ test hồi quy và ghi kết quả trước khi sửa. Nếu không, ghi rõ đường nào đã xử lý đúng. Chỉ sửa workflow nếu thiếu kiểm tra và không chạy trùng bộ test đã bắt buộc ở cùng SHA.

**Đạt G1** khi có baseline, ca kiểm thử lặp lại được và bằng chứng phân loại cho từng đường phục hồi. Test đỏ dùng để tái hiện phải được xử lý trong G2 trước khi đề nghị merge.

## 3. G2 · Mốc 1.6.5 · Tiếp tục công việc có kiểm soát

### Quy tắc ra quyết định

| Bằng chứng khi bị ngắt | Hành vi mong muốn |
|---|---|
| Chưa gửi yêu cầu, hoặc chỉ đọc đã được xác định | Tiếp tục theo điều kiện hiện có nếu còn ngân sách và người dùng cho phép |
| Đã ghi nhận thành công | Đưa kết quả và bước còn lại vào nội dung bàn giao, không tự phát lại thao tác đã xong |
| Có khả năng đã gây tác động nhưng thiếu kết quả | Dừng tự động cả khi đổi tài khoản, hiển thị “Chưa rõ kết quả” |
| Lệnh thất bại sau khi có thể đã thay đổi dữ liệu | Kiểm tra tác động một phần trước khi cho chạy lại |
| Đang chờ duyệt, người dùng đã Stop hoặc tắt tự tiếp tục | Giữ quyết định và phạm vi quyền hiện có |
| Dữ liệu cũ thiếu dấu vết cần thiết | Đọc được lịch sử, yêu cầu xác nhận khi không chứng minh được an toàn |

### Yêu cầu triển khai

1. Tận dụng ID của yêu cầu ban đầu xuyên suốt retry. Phân biệt lần thử, tác vụ Team và thao tác công cụ. Không nhận diện chỉ bằng nội dung prompt vì hai lệnh giống nhau có thể là chủ ý.
2. Lưu tối thiểu trạng thái, thời điểm, tham chiếu bằng chứng và bước còn lại. Khi ACVX kiểm soát việc thực thi, ghi ý định bền vững trước khi phát lệnh rồi ghi kết quả. Nếu không lưu được ý định, không phát lệnh có tác động qua đường đó. Với CLI tự thực thi, ghi nhận giới hạn quan sát và xử lý thận trọng khi mất tín hiệu.
3. Dùng chung quy tắc quyết định cho khởi động lại, bấm tiếp tục và failover. Chỉ cho một bên nhận quyền tiếp tục cùng yêu cầu tại một thời điểm. Kiểm tra lại Stop ngay trước khi gọi CLI. Đảm bảo tiến trình chết không khóa vĩnh viễn lượt sau.
4. Hiện bước gần nhất, file thay đổi nếu có và lý do dừng. Cho phép xem diff/log đã lọc, đánh dấu đã xử lý, xác nhận thử lại hoặc kết thúc. Xác nhận chạy lại chỉ có hiệu lực cho thao tác đã chọn và không thay thế quyền duyệt công cụ. Cập nhật chuỗi dịch theo cơ chế hiện tại.
5. Không coi Git diff rỗng là bằng chứng dịch vụ ngoài chưa nhận yêu cầu. Không hứa bảo đảm thực thi đúng một lần với CLI hoặc dịch vụ không hỗ trợ. Không lưu thêm khóa, biến môi trường, toàn bộ prompt hay log thô vào checkpoint.
6. Giữ tương thích dữ liệu cũ. Ưu tiên trường tùy chọn, có test đọc dữ liệu thiếu trường. Nếu cần đổi schema, thử nâng cấp và quay lui trên bản sao trước. Không sửa dữ liệu người dùng thật.

### Ma trận nghiệm thu bắt buộc

| ID | Tình huống | Kết quả quan sát |
|---|---|---|
| R01 | Ngắt sau thao tác chỉ đọc | Tự tiếp tục tối đa theo giới hạn cũ, không nhân đôi tin nhắn |
| R02 | Công cụ đã ghi file đếm rồi tiến trình chết | Sau restart bộ đếm bằng 1, trạng thái chưa rõ, không tự gửi lại |
| R03 | Đã lưu kết quả rồi agent hết quota | Bàn giao giữ kết quả, lệnh giả không chạy lần hai |
| R04 | Team worker mất xác thực giữa thao tác | Worker thay thế không tự phát lại thao tác chưa rõ, giữ worktree |
| R05 | Bấm tiếp tục đồng thời với auto-resume | Chỉ một lần gọi CLI được nhận |
| R06 | Stop, chờ duyệt, tắt tự chạy, quá 24 giờ | Kiểm tra riêng từng trường hợp, không tự chạy sau restart |
| R07 | Dữ liệu cũ, bản ghi thiếu hoặc hỏng | Còn đọc được phần hợp lệ, không suy diễn thành công |
| R08 | Người dùng xác nhận thử lại hai lần liên tiếp | Chỉ một lần thử mới cho cùng xác nhận, vẫn kiểm tra quyền |
| R09 | Hết số lần gọi khi chuyển profile | Không vượt trần, chi phí cũ còn nguyên, thiếu review được ghi rõ |
| R10 | Lỗi ghi checkpoint hoặc mất tín hiệu CLI | Không tự phát lại khi trạng thái không chắc chắn, có thông báo xử lý |
| R11 | Log thử có khóa giả và đường dẫn riêng tư | Không lộ bí mật trong báo cáo hay bản xuất chẩn đoán |
| R12 | Hai nhiệm vụ độc lập có prompt giống nhau | Cả hai chạy đúng, không bị gộp nhầm |

Chạy R02, R03 và R05 cho chat đơn và Team nơi có đường tương ứng. Lặp ca tranh chấp ít nhất 20 lần. Ghi rõ đường nào CLI giả chưa mô phỏng được. Kiểm tra UI sau tải lại và sau restart nếu có môi trường desktop. Nếu thiếu môi trường, đánh dấu chưa kiểm chứng UI.

**Đạt G2** khi các ca áp dụng đạt, không phát sinh test lỗi mới và có bằng chứng cho từng kết luận. Nếu còn lỗi baseline, nêu riêng ảnh hưởng đến quyết định merge. Quay lui bằng cách hoàn nguyên thay đổi của đợt trên nhánh thử và kiểm tra lại lịch sử mẫu. Không tự bật lại thao tác đang chờ xác nhận khi quay lui.

## 4. Các đợt tiếp theo sau khi duyệt G2

| Mốc | Việc triển khai | Điều kiện nghiệm thu |
|---|---|---|
| G3 · 1.6.6 | Xác minh kết quả bằng lệnh test/build đã được phép của dự án. Lưu mã thoát, phạm vi, thời điểm và phiên bản nội dung được kiểm tra | Phân biệt đạt, đạt một phần, chưa kiểm chứng và thất bại. Sửa file sau test làm kết quả cũ hết hiệu lực. Timeout hoặc bỏ qua test không được tính đạt |
| G4 · 1.6.7 | Đo token ACVX thêm theo nhóm nhiệm vụ, chỉ ghép hướng dẫn liên quan, giữ quyền duyệt và quy tắc dự án | So sánh cùng model, task, snapshot và ngân sách. Mục tiêu giảm 25% token bổ sung, tỷ lệ hoàn thành không giảm. Tách số đo thật và ước tính |
| 1.7.0 | Tách trí nhớ người dùng, dự án, nhiệm vụ và kinh nghiệm trên kho hiện có | Hai repo khác nhau không nhận nhầm quy tắc. Người dùng xem được nguồn, sửa và xóa được |
| 1.7.1 | Đánh giá bài học bằng nhóm có và không chèn bài học | Báo số mẫu, lỗi lặp lại, token và tác dụng phụ. Chưa đủ dữ liệu thì giữ chế độ tùy chọn |
| 1.7.2 | Gợi ý agent dựa trên khả năng, quota, chi phí và lịch sử thành công | Có lý do lựa chọn, tôn trọng lựa chọn thủ công, không tự chuyển ra ngoài danh sách cho phép |
| 1.8.x | Bảng nhiệm vụ nhiều repo, hàng chờ duyệt, cảnh báo xung đột và kiểm tra bản vá Team | Hai worker cùng sửa một file không âm thầm ghi đè. Người dùng mở được diff và khôi phục phần việc dở |
| 1.9.x | Workflow tái sử dụng, tách dần module lớn theo ranh giới đã có test | Quyền từng bước rõ ràng, dừng và tiếp tục được, không thay framework chỉ để tổ chức lại mã |
| 2.0 | Nghiệm thu bộ cài, CLI thật, nâng cấp, quay lui, chạy dài trên hệ điều hành được hỗ trợ | Công bố ma trận theo OS và phiên bản CLI, ghi rõ trường hợp chưa thử, không có lỗi mất dữ liệu đang mở |

### Cách đo trước khi bật mặc định

- Tỷ lệ phục hồi bằng số nhiệm vụ hợp lệ hoàn thành sau gián đoạn chia số nhiệm vụ hợp lệ bị gián đoạn. Báo riêng số lượt cần xác nhận và người dùng hủy. Không loại lỗi khỏi mẫu số.
- Chi phí trên nhiệm vụ thành công bằng tổng chi phí của cả lượt thành công, thất bại và retry chia số nhiệm vụ đạt kiểm chứng. Không quy đổi token thành tiền khi chưa có đơn giá đáng tin cậy.
- Đo lỗi lặp lại trên cùng loại tác vụ có cơ hội mắc lỗi. Tách mô phỏng và CLI thật. Đặt mục tiêu giảm tương đối 20% sau khi có baseline. Không suy ra cải thiện từ số lần bài học được chèn.
- Chỉ chạy với tài khoản thật khi có phạm vi và ngân sách được phép. Trước đó dùng dữ liệu tổng hợp. Không đưa dữ liệu riêng tư vào Git.

## 5. Mẫu bàn giao sau mỗi đợt

Ghi vào `docs/acvx-upgrade-status.vi.md` trong checkout triển khai.

| Mục | Nội dung cần ghi |
|---|---|
| Môi trường | SHA gốc, nhánh, OS, Node, CLI thật hoặc giả |
| Phát hiện | ID, cách tái hiện, file và hàm, bằng chứng trước sửa |
| Thay đổi | File, hành vi mới, dữ liệu và tương thích |
| Kiểm chứng | ID test, lệnh, kết quả trước/sau, số lần chạy, lỗi còn lại |
| Phạm vi chưa xác minh | OS, CLI, giao diện, ngân sách hoặc quyền còn thiếu |
| Quay lui | Cách hoàn nguyên và kết quả đọc lại dữ liệu mẫu |
| Kết luận | Đạt, chưa đạt hoặc chưa đủ bằng chứng cho từng mốc. Nêu việc tiếp theo |

Giữ thay đổi nhỏ, dễ review. Không trộn tái cấu trúc diện rộng với sửa lỗi phục hồi. Không sửa README, liên kết tài trợ hay số phiên bản trong đợt này.
