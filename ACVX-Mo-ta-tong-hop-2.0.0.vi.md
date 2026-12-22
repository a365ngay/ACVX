# ACVX 2.0.0: mô tả tổng hợp để đánh giá (22/12/2026)

Báo cáo do chính agent viết mã (Claude Code) soạn. Hãy coi là lời khai cần kiểm tra, không phải kết luận.

**Nguồn để kiểm tra**

- Mã nguồn: https://github.com/a365ngay/ACVX/tree/6ee369c6f4f441b9bd66ebb1ca8f40c98208374f
- Thay đổi so với bản công khai 1.8.0: https://github.com/a365ngay/ACVX/compare/v1.8.0...6ee369c6f4f441b9bd66ebb1ca8f40c98208374f
- Thay đổi của cả kế hoạch: https://github.com/a365ngay/ACVX/compare/v1.6.3...6ee369c6f4f441b9bd66ebb1ca8f40c98208374f
- Kế hoạch gốc: `ACVX-Implementation-Plan.vi.md`
- Nhật ký chi tiết từng mốc: `docs/acvx-upgrade-status.vi.md`
- Đã thử ở đâu, đến mức nào: `docs/acvx-support-matrix.vi.md`

## 1. ACVX là gì

Ứng dụng desktop miễn phí, mã nguồn mở (MIT), gom nhiều agent viết mã vào một cửa sổ: Claude Code, Codex, Gemini CLI, Antigravity, ZCode, và GLM, DeepSeek hoặc API tương thích Anthropic chạy qua Claude Code. ACVX chạy CLI chính thức bằng tài khoản của người dùng, dữ liệu nằm trên máy họ.

Các phần chính:

- Chat, duyệt quyền từng thao tác, xem diff và hoàn tác từng lượt.
- Tự chuyển tài khoản khi hết quota.
- Nhóm agent.
- Bộ nhớ theo dự án.
- Trình duyệt điều khiển được.
- Trang điều khiển trên điện thoại.

Viết bằng Node ESM (từ 22.16, không có thư viện npm lúc chạy), JavaScript thuần cho giao diện và Tauri 2 cho desktop. Khoảng 25.700 dòng mã chạy trên Node, 14.100 dòng giao diện, 18.600 dòng test trong 115 tệp.

## 2. Tình trạng lúc viết (tối 22/12, giờ Việt Nam)

- **Bản công khai mới nhất là 1.8.0. Bản 2.0.0 chưa phát hành.** Thẻ `v2.0.0` đã gắn ở commit `6ee369c`. README trên `main` đã ghi 2.0.0.
- Commit này đạt toàn bộ test trên GitHub ở Windows, Ubuntu và macOS.
- Bộ cài Windows và Linux đã dựng xong. Bộ cài macOS bị huỷ vì GitHub không có máy Mac trống, nên bước cài thử, nâng cấp và quay lui bằng bộ cài của 2.0.0 chưa chạy ở hệ nào. Chủ dự án yêu cầu đủ cả Mac mới phát hành.
- Các mốc 1.8.1, 1.9.0 và 1.9.1 trong kế hoạch không phát hành riêng. Chủ dự án chọn gộp tất cả vào 2.0.0, nên người dùng đi thẳng từ 1.8.0.
- Tốc độ rất nhanh: 1.6.3 ra ngày 21/12, tám bản từ 1.6.4 đến 1.8.0 ra trong khoảng 30 giờ sau đó. Các bản này gần như chưa có thời gian dùng thực tế để lộ lỗi.
- So với 1.8.0: 141 tệp, thêm 13.440 và bớt 3.284 dòng. So với 1.6.3: 180 tệp, thêm 17.731 và bớt 3.757 dòng, tính cả tài liệu.

## 3. Đối chiếu với kế hoạch

Cột "Tự đánh giá" là ý kiến của agent viết mã.

| Mốc | Điều kiện nghiệm thu, rút gọn | Đã làm | Tự đánh giá | Còn hở |
|---|---|---|---|---|
| G1, G2 · 1.6.4 | Bị ngắt hoặc đổi tài khoản thì không tự chạy lại thao tác chưa rõ kết quả; 12 ca R01–R12 | Sổ ghi từng bước (`src/step-ledger.mjs`), dùng chung cho khởi động lại, tiếp tục và chuyển tài khoản. Bước chưa rõ thì dừng, nêu tên bước, chờ người dùng. Bài test mới: trước sửa 13/15 lỗi, sau sửa 16/16 đạt | Đạt với agent giả | Ở chế độ toàn quyền, CLI tự chạy nên ACVX chỉ quan sát được. Chưa thử mất mạng giữa chừng với CLI thật |
| G3 · 1.6.6 | Kiểm chứng bằng lệnh test/build thật; phân biệt đạt, một phần, chưa kiểm chứng, thất bại; sửa tệp sau test thì kết quả hết hiệu lực | Thẻ thay đổi dựa vào mã thoát và ảnh chụp nội dung, không dựa vào lời agent. Quá giờ hoặc 0 test không tính là đạt | Đạt | Tệp bị `.gitignore` bỏ qua thay đổi thì kết quả cũ vẫn còn hiệu lực |
| G4 · 1.6.7 | Giảm 25% token ACVX thêm vào, tỷ lệ hoàn thành không giảm, so cùng model và task | Chỉ gửi ghi chú khi liên quan. Ước tính giảm 22–46% ở dự án không có giao diện; dự án có giao diện giảm 0–39% | **Đạt một phần** | Chỉ là ước tính từ độ dài văn bản. Chưa so sánh thật nên chưa biết tỷ lệ hoàn thành có giữ nguyên |
| 1.7.0 | Tách bộ nhớ người dùng, dự án, nhiệm vụ, kinh nghiệm; hai repo không lẫn nhau | Bốn loại tách riêng, xem được nguồn, sửa và xoá được | Đạt | Chưa thử với model thật xem agent có làm theo không |
| 1.7.1 | So nhóm có và không có bài học; báo số mẫu | Công cụ đo có đối chứng, mặc định tắt, chỉ kết luận ở 40, 80 và 120 chat | **Đạt phần công cụ** | Chưa có dữ liệu thật, nên chưa thể nói bài học có ích |
| 1.7.2 | Gợi ý agent có lý do, không tự chuyển | Cần ít nhất 8 kết quả mỗi bên; không gợi ý khi người dùng đã tự chọn | Đạt | Là quan sát, không phải thí nghiệm: việc giao cho mỗi agent có thể khó dễ khác nhau |
| 1.8.x | Bảng việc nhiều repo, hàng chờ duyệt; hai worker không ghi đè âm thầm; khôi phục được phần dở | Task ghi cùng tệp thì chạy nối tiếp, trùng thì báo, phần dở giữ thành bản vá. Bảng việc duyệt ngay tại chỗ | Đạt với agent giả | Tệp bị đổi bởi một lệnh thì không phát hiện được. Điện thoại chưa có bảng việc |
| 1.9.x | Quy trình dùng lại, quyền từng bước rõ ràng; tách module lớn | Tối đa 12 bước, mỗi bước có quyền riêng; dừng khi lỗi, khi agent hỏi, khi bị ngắt. `server.mjs` từ 2.317 xuống 1.319 dòng, `app.js` từ 4.371 xuống khoảng 2.660 | Đạt với agent giả | Hai tệp đã phình lại thành 1.405 và 2.750 dòng. `team.mjs` và `runners.mjs` chưa tách |
| 2.0 | Nghiệm thu bộ cài, CLI thật, nâng cấp, quay lui, chạy dài; công bố ma trận; không còn lỗi mất dữ liệu đang mở | Ma trận công khai ghi cả phần chưa thử. Sửa mất dữ liệu khi ổ đầy, tệp bị khoá, tệp hỏng sau mất điện | **Chưa xong**: chờ bộ cài macOS | Tệp nội dung của một chat (`.jsonl`) không có bản sao thứ hai |

**Việc ngoài kế hoạch, thêm vào 2.0.0 theo yêu cầu của chủ dự án:**

- **Máy ảo Android:** agent đọc màn hình, chạm, cuộn, gõ; người dùng xem và tự chạm trong ACVX.
- **Cập nhật CLI trong Cài đặt:** chỉ bản cài bằng npm, chỉ khi không có lượt nào chạy; bản mới không chạy được thì trả lại bản cũ. Tự cập nhật mặc định tắt.
- **Tự dọn dung lượng mỗi ngày, mặc định bật.** Kho hoàn tác của một máy thật chiếm 49,7 GB, gần như toàn bộ là bản chép tệp lớn. Việc dọn bỏ bản chép của tệp trên 50 MB và của các tệp lớn nhất khi một dự án vượt 1 GB, cùng các mốc quá 30 ngày khi việc đó giải phóng từ 50 MB. Phần đã dọn không hoàn tác được nữa.
- **Đổi thư mục dự án:** chat, mốc hoàn tác và lịch sử Claude, Codex, Gemini đi theo.
- **Mang lịch sử một dự án sang máy khác:** gói nằm trong thư mục dự án, máy kia nhận và tự đổi đường dẫn.
- **Nối lại tiện ích Chrome** (`src/ext-hub.mjs`, commit cuối cùng, thêm sau các đợt kiểm ở mục 4): mất tín hiệu 50 giây thì tự nối lại; chỉ lệnh đọc danh sách tab được tự gửi lại; câu trả lời của kết nối cũ không lẫn sang kết nối mới. Có 8 bài test riêng.

## 4. Bằng chứng

Bộ test chính chạy trên đúng commit `6ee369c`. Các kiểm tra khác chạy trên mã trước đó, chưa có phần nối lại tiện ích Chrome.

| Kiểm tra | Kết quả | Cách hiểu đúng |
|---|---|---|
| Bộ test chính, 859 bài, trên GitHub | Windows 850 đạt, Ubuntu 848, macOS 851; 0 lỗi; còn lại bỏ qua | Gần như toàn bộ dùng agent giả |
| Trang điện thoại | 18/18 | Agent giả |
| Giao diện bằng bàn phím trong Edge | 22/22 | Chạy trước lần sửa đường dẫn cuối cùng; lần sửa đó không đụng tới giao diện |
| Tài khoản thật, Windows, 24 tình huống mỗi CLI | Claude Code 24/24; Codex 23/24, một ca chưa rõ | Chạy trước khi gộp phần cập nhật CLI, dọn dung lượng, đổi thư mục và chuyển máy. Không có tình huống riêng cho bộ nhớ, gợi ý agent, nhóm agent, quy trình hay Android |
| Nâng cấp rồi quay về bản cũ | 19 bản, từ 1.4.14 đến 1.9.1, đều đạt | Dữ liệu thử, không phải dữ liệu người dùng |
| Tắt đột ngột | Đợt lớn nhất: 170 lần tắt, 2.964 tin; không mất tin, không giao việc hai lần. Lần cuối: 52 lần, đạt | Giết tiến trình, không phải mất điện thật |
| Tệp dữ liệu rỗng hoặc toàn số 0 | 22/22 ca vẫn mở và gửi được | Dựng lại tệp hỏng, không phải mất điện thật |
| Chạy dài | 30 phút, 3.535 lượt, bộ nhớ dùng tăng 1,1 MB | Bài 8 giờ chỉ chạy ở thời 1.6.0, chưa chạy lại |
| Dọn dung lượng, bản sao bốn kho thật | 12.209 còn 335 MB; 13.064 còn 1.063; 2.249 còn 633; 429 còn 115. `git fsck` sạch | Chưa chạy trên kho thật nào |
| Đổi thư mục và chuyển máy, bản sao bốn dự án thật (5 đến 65 chat) | Số chat, số tin, phiên Claude và Codex khớp | Hai "máy" giả trên cùng một máy Windows |
| Nhóm agent so với một agent, 24 lượt thật (thời 1.5.1) | Cùng đạt 12/12, nhóm tốn gấp 2,55 lần token | Bộ việc quá dễ nên chưa biết nhóm có lợi ở việc khó không |

**Lỗi đáng chú ý tìm ra trong chính quá trình kiểm, đều đã sửa:**

- Ổ đầy hoặc tệp bị khoá lúc lượt kết thúc làm mất câu hỏi và câu trả lời của lượt đó.
- Một tệp chat hỏng làm cả danh sách chat không mở được.
- `D:\a\b` và `D:\a-b` có cùng tên thư mục lịch sử trong Claude Code, nên một gói lịch sử lạ có thể ghi vào bộ nhớ của dự án kế bên.
- Chuyển từ Windows sang Mac hoặc Linux, chat trong thư mục con bị ghi vào một đường dẫn không có thật. Lỗi này có từ 1.8.0 trở về trước; dữ liệu đã nhập bằng bản cũ không tự được sửa.
- Một bài test từng gọi Codex thật bằng tài khoản thật ở mỗi lần chạy. Nay các máy giả trong bộ test chặn mọi CLI thật.

Phần Android, cập nhật CLI, đổi thư mục và chuyển máy có các lượt soát riêng, nhưng bên soát cũng là agent AI. Báo cáo này không có bằng chứng nào cho thấy đã có người đọc soát toàn bộ mã.

## 5. Chưa thử

- Tài khoản thật trên macOS và Linux; Gemini thật (cần API key); ZCode với 2.0; Claude Code và Codex bản mới nhất với model thật.
- Bộ nhớ, gợi ý agent, nhóm agent, quy trình và Android với model thật ở bản này.
- Mang lịch sử giữa hai máy thật, hoặc giữa hai hệ điều hành với dữ liệu thật.
- Máy Mac thật của người dùng, Mac Intel, Windows 10, Windows ARM, AppImage.
- Máy ngủ rồi thức, mất điện thật, trình đọc màn hình.
- Điện thoại thật và iPhone (chưa hỗ trợ).

## 6. Chỗ nên soi kỹ nhất

1. **Dọn kho hoàn tác** (`src/checkpoint-tidy.mjs`, `src/storage.mjs`): tự chạy, viết lại lịch sử git của kho, xoá thứ không lấy lại được. Có đường nào mất mốc còn cần, hoặc đụng nhau khi hai ACVX cùng chạy không?
2. **Nhận gói lịch sử** (`src/project-pack.mjs`, `src/transfer.mjs`): gói có thể nằm sẵn trong một repo của người lạ. Có đường nào ghi ra ngoài dự án, chiếm chat có sẵn, hoặc đưa tham số lạ vào dòng lệnh của agent không?
3. **Đổi thư mục dự án** (`src/relocate.mjs`, `src/path-map.mjs`): đổi nhiều lần, dùng lại thư mục cũ, tên chỉ khác ký tự đặc biệt, hỏng giữa chừng.
4. **Không chạy lại thao tác chưa rõ** (`src/step-ledger.mjs`, `src/web/recover.mjs`, `src/orchestrator.mjs`): bước nào bị xếp nhầm là chỉ đọc?
5. **Cập nhật CLI** (`src/cli-update.mjs`): bị ngắt giữa chừng, npm treo, hai ACVX cùng cập nhật.
6. **Quyền từng bước của quy trình** (`src/workflow.mjs`, `src/web/flows.mjs`): có lúc nào bước sau chạy với quyền rộng hơn đã ghi không?
7. **Android** (`src/mobile/`, `src/mobile-mcp.mjs`): màn hình đổi giữa lúc duyệt và lúc bấm.

## 7. Câu hỏi cần ý kiến

1. Dọn dung lượng mặc định bật và xoá thứ không lấy lại được. Nên giữ, hay hỏi người dùng ở lần đầu?
2. Gộp nhiều mốc vào một bản 2.0.0 trong khi các bản trước mới ra một hai ngày: rủi ro này có chấp nhận được không? Nên có bản thử nghiệm cho một nhóm nhỏ trước không?
3. Với ngân sách tài khoản thật có hạn, nên đo gì trước: token (G4), bài học (1.7.1), nhóm agent ở việc khó, hay 24 tình huống trên mã cuối cùng?
4. Nhóm agent tốn gấp 2,55 lần token mà chưa thấy lợi ích. Nên giữ, thu nhỏ hay bỏ?
5. ACVX có đang quá nhiều tính năng cho một người bảo trì không? Phần nào nên bỏ hoặc chuyển thành tuỳ chọn?
6. Tệp nội dung chat không có bản sao thứ hai. Có đáng làm bản sao không, và làm thế nào để không phình dung lượng?

## 8. Quay lui

Bản cũ mở được dữ liệu của 2.0.0. Ba điều cần biết trước khi quay về:

- Kết thúc quy trình đang dừng giữa bước; bản cũ sẽ tiếp tục bước đó bằng quyền của chat.
- Bản cũ không biết dự án đã đổi thư mục, nên phiên Codex và Gemini cũ có thể hiện lại ở đường dẫn cũ.
- Tệp đã dọn khỏi kho hoàn tác không lấy lại được.
