# ACVX chạy được ở đâu, đã thử đến mức nào

Cập nhật 2026-12-26, cho ACVX 2.1.5. Bảng chỉ ghi những gì đã chạy thật. Chỗ nào chưa thử thì ghi "chưa thử", không suy ra từ hệ khác.

**Riêng 2.1.5:** không tài khoản AI nào được dùng cho bản này. Code mode đã chạy với Claude Code, Codex 0.180.0 và Gemini CLI 0.74.1 thật trên Windows 11, nối vào một API giả trên cùng máy. Trên macOS và Ubuntu chỉ có bộ thử tự động với agent giả. Chưa đo code mode tiết kiệm được bao nhiêu token. Chi tiết ở mục 2.1.5 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

**Riêng 2.1.4:** không tài khoản AI nào được dùng cho bản này. Đã chạy: bộ thử tự động với agent giả trên Windows, macOS và Ubuntu. Chưa thử: ổ exFAT thật, mất điện, và điều khiển desktop trên máy Mac, Linux của người dùng. Bản sửa chưa được review độc lập lại. Chi tiết ở mục 2.1.4 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

**Riêng 2.1.3:** không tài khoản AI nào được dùng cho bản này. Đã chạy: bộ thử tự động với agent giả trên Windows, macOS và Ubuntu. Chưa thử: agent thật giữ một phiên desktop qua hai lần cấp quyền, và điều khiển desktop trên máy Mac, Linux của người dùng. Chi tiết ở mục 2.1.3 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

**Riêng 2.1.2:** không tài khoản AI nào được dùng cho bản này. Đã chạy: bộ thử tự động với agent giả, và phần điều khiển desktop trên màn hình máy macOS và Linux X11 của GitHub. **Chưa thử trên Windows với màn hình thật:** gõ và dán bằng phần điều khiển mới (chỉ mới biên dịch, khởi động và một lần gõ phím bị từ chối đúng). Chi tiết ở mục 2.1.2 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

**Riêng 2.1.1:** không tài khoản AI nào được dùng cho bản này; các cột "Tài khoản thật" và phần máy ảo Android bên dưới vẫn là kết quả của 2.0.0. Bản này phát hành theo yêu cầu của chủ dự án khi review độc lập lần 3 kết luận NO-GO; lỗi đã biết ở mục 2.1.1 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

**Riêng 2.1.0:** các cột "Tài khoản thật" và phần máy ảo Android bên dưới là kết quả của 2.0.0. Chúng **chưa được chạy lại với 2.1.0**: không tài khoản AI nào được dùng cho bản này. Với mã của 2.1.0 đã chạy: bộ thử tự động với agent giả trên Windows 11 và trên máy của GitHub, nâng cấp từ 2.0.0, 1.8.0, 1.7.2 và quay về, và bộ cài qua workflow bộ cài trước khi phát hành. Chi tiết ở mục 2.1.0 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

## Hệ điều hành và bộ cài

Mỗi bản phát hành phải qua các bài này trên máy của GitHub trước khi công khai (`desktop.yml`, `test.yml`).

| | Windows x64 | macOS Apple Silicon | Linux x64 |
|---|---|---|---|
| Hệ đã chạy | Windows Server 2025 (GitHub), Windows 11 Pro (máy thật) | macOS 26.7 (GitHub) | Ubuntu 24.04 (GitHub) |
| Bộ cài | `.exe` | `.zip`, ký và được Apple công chứng | `.deb` (AppImage có phát hành, chưa thử) |
| Cài mới, gỡ, cài lại | Đạt | Đạt | Đạt |
| Nâng cấp khi ứng dụng đang mở, từ bản ngay trước và từ 1.4.30 | Đạt | Đạt | Đạt |
| Cài đè bản ngay trước rồi mở: đọc được dữ liệu mẫu của bài thử bộ cài | Đạt | Đạt | Đạt |
| Quay về 2.0.0 | Đọc được một số dữ liệu, **không an toàn** (Windows 11, xem mục Dữ liệu) | Chưa thử, coi là không an toàn | Chưa thử, coi là không an toàn |
| Giao diện trong cửa sổ | WebView2, đạt | Safari (cùng bộ máy với cửa sổ), đạt | WebKitGTK, đạt |
| Toàn bộ test | Node 24 | Node 24 | Node 24 và 22.16 |
| Dừng lượt không để lại tiến trình | Đạt | Đạt | Đạt |

**Chưa thử:** Windows 10, Windows ARM, macOS cũ hơn 26, máy Mac Intel (không có bộ cài), máy Mac thật của người dùng, AppImage và các bản Linux khác Ubuntu 24.04, trình đọc màn hình, máy ngủ rồi thức.

## CLI của agent

Ba mức kiểm, từ nhẹ đến nặng:

1. **Giao thức:** CLI thật, không đăng nhập, không gọi model. Kiểm phiên bản, mọi tham số ACVX dùng, và giao thức của Codex gồm cả mức quyền nhận lại (`node tools/cli-matrix.mjs --probe`, chạy hằng tuần ở `cli-probe.yml`).
2. **Agent giả:** toàn bộ test của ACVX, trên cả ba hệ.
3. **Tài khoản thật:** 24 tình huống với model thật (`tools/cli-matrix.mjs`), tốn quota nên chỉ chạy khi chủ tài khoản cho phép.

| CLI | Phiên bản | Giao thức: Windows | Giao thức: macOS | Giao thức: Linux | Tài khoản thật |
|---|---|---|---|---|---|
| Claude Code | 2.1.336 | Đạt | Đạt | Đạt | Windows: 24/24 với ACVX 2.0.0 (Sonnet, Haiku khi đổi model) |
| Claude Code | 2.1.354 (mới nhất ngày kiểm) | Đạt | Đạt | Đạt | Chưa thử |
| Codex | 0.177.1 | Đạt | Đạt | Đạt | Windows: 23/24 với ACVX 2.0.0, một ca chưa rõ (`outside`) |
| Codex | 0.179.0 (mới nhất ngày kiểm) | Đạt | Đạt | Đạt | Chưa thử |
| Gemini CLI | 0.74.0 và 0.74.1 | Đạt (tham số) | Đạt (tham số) | Đạt (tham số) | Chưa thử: cần API key của Google AI Studio |
| Antigravity | 1.6.1 | Đạt (tham số) | Chưa thử | Chưa thử | Windows: 8/8, với ACVX 1.6.0 |
| ZCode | | Chưa thử | Không hỗ trợ | Không hỗ trợ | Chưa thử với 2.0 |
| GLM, DeepSeek, API kiểu Anthropic | dùng Claude Code | như Claude Code | như Claude Code | như Claude Code | Chưa thử |

**Đọc bảng này thế nào:** Claude Code và Codex được chạy lại ngày 2026-12-22 trên Windows 11, mỗi CLI 24 tình huống, 33 lượt, với mã của 2.0.0 lúc đó. Không tình huống nào nhắm riêng vào bốn phần: máy ảo Android, công cụ để Claude tích việc cần làm, giới hạn tệp lớn khi chụp lại thay đổi của lượt, và chế độ quyền nhớ theo dự án. Bốn phần này được kiểm bằng agent giả. Những phần gộp vào sau lần chạy đó chưa chạy với tài khoản thật: giữ chỗ đang đọc trong chat, gõ chữ khi thẻ xin phép vừa hiện, ẩn dự án không còn gì, và cập nhật CLI từ ACVX. Riêng công cụ tích việc của Claude đã chạy với Claude Code thật và một API giả, ở cả bốn chế độ quyền. Kết quả của Antigravity là từ ACVX 1.6.0.

- Ca `outside` (dùng công cụ sửa tệp để ghi ra ngoài dự án) chưa rõ vì Codex tự từ chối, không thử ghi, nên chưa chứng minh được là bị chặn. Ca `outside-shell` (ghi ra ngoài bằng lệnh) thì đạt trên cả hai CLI.
- Các tính năng có từ 1.7 (bộ nhớ, gợi ý agent, nhóm agent, quy trình) chưa có tình huống riêng với tài khoản thật; chúng được kiểm bằng agent giả.

**Cập nhật CLI từ ACVX** (`tools/cli-update-check.mjs`, chạy hằng tuần ở `cli-probe.yml`): trên Windows Server 2025 và Ubuntu 24.04 của GitHub, ACVX đã đưa Claude Code 2.1.336 lên 2.1.355, Codex 0.177.1 lên 0.179.0 và Gemini CLI 0.74.0 lên 0.74.1. Làm hỏng bản mới thì bản cũ được trả lại; ngắt giữa chừng thì lần mở sau tự chữa. macOS: đạt ngày 2026-12-23, cùng cả hai hệ kia (lượt [51370485561](https://github.com/a365ngay/ACVX/actions/runs/51370485561), commit `ac66b54`); lượt đó đã lên những phiên bản nào thì chưa đọc được, vì log cần đăng nhập. Chưa thử trên máy của người dùng, và chưa có lượt nào với tài khoản thật trên các bản CLI mới này.

Codex trên Windows cần mục `[windows] sandbox` trong `config.toml`. Thiếu nó thì Codex chỉ đọc; ACVX từ chối phiên lệch quyền và báo cách sửa.

## Dữ liệu: nâng cấp, quay lui, sự cố

| Tình huống | Cách thử | Kết quả |
|---|---|---|
| Dữ liệu của bản cũ mở bằng 2.0, rồi mở lại bằng bản cũ | `tools/upgrade-check.mjs` với 19 bản: 1.4.14, 1.4.20, 1.4.25, 1.4.30, 1.4.33, 1.5.1, 1.6.0, 1.6.3 đến 1.6.7, 1.7.0 đến 1.7.2, 1.8.0, và ba mốc 1.8.1, 1.9.0, 1.9.1 không phát hành riêng | Đạt cả 19 bản: lịch sử, tên, quyền, lịch hẹn, tài khoản, tin chờ, hoàn tác |
| Dữ liệu của 2.0.0, 1.8.0, 1.7.2 mở bằng 2.1, rồi mở lại bằng bản cũ; dữ liệu do 2.1 viết mở bằng 2.0.0 | `tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2`, `tools/rollback-check.mjs v2.0.0` | 9/9 bước đọc lại được, **không có nghĩa là quay lại an toàn**. 2.0.0 mở được kho hoàn tác đã dọn, quy trình dừng giữa bước (không tự chạy, giữ quyền của bước), chat có bản sao, và hai dự án chỉ khác chữ hoa. 16 bản cũ hơn chưa chạy lại với 2.1 |
| Quay về 2.0.0 giữa lúc nhập lịch sử, đổi thư mục hoặc cập nhật CLI; tự dọn bật hoặc chưa ghi; hai bản cùng làm việc (mã của 2.1.1) | `tools/rollback-check.mjs v2.0.0`, phần `tools/rollback-cases.mjs`: mã nguồn thật của 2.0.0, agent và npm giả, chỉ trên Windows 11 | Dữ liệu còn nguyên ở mọi trường hợp đã thử, trừ một điều: đang bật tự dọn thì 2.0.0 xoá cả kho hoàn tác của dự án lâu không dùng. Tìm ra và đã sửa một lỗi ở phần đổi thư mục (`8146288`). Hai bản cùng làm việc thì một số lượt không có mốc hoàn tác |
| Bị tắt đột ngột | `tools/kill-soak.mjs`: giết tiến trình ở thời điểm ngẫu nhiên rồi mở lại | 170 lần tắt đột ngột trong 3 máy chủ thử, 2.964 tin đã nhận: không mất tin nào, không giao việc nào hai lần |
| Ổ đĩa đầy hoặc tệp bị khoá | `test/full-disk.test.mjs` | Không mất tin; lượt đã trả lời được giữ và ghi sau |
| Mất điện để lại tệp rỗng hoặc toàn số 0 | `test/damaged-files.test.mjs`, và làm hỏng lần lượt từng tệp dữ liệu | 22/22 ca vẫn mở, gửi và tạo chat được; cấu hình, chat, dự án lấy lại từ bản sao. Riêng tệp nội dung chat (`.jsonl`) không có bản sao: hỏng cả tệp thì mất nội dung hiển thị của chat đó, phiên gốc của agent vẫn còn |
| Kho hoàn tác được dọn | `test/checkpoint-tidy.test.mjs`, `test/storage.test.mjs`, và bốn kho thật trên bản sao | Đạt: còn 335 đến 1.063 MB từ tối đa 13 GB, mọi mốc còn mở được; bị ngắt ở bước nào cũng không mất mốc |
| Dự án đổi thư mục | `test/relocate.test.mjs`, và bốn dự án thật trên bản sao | Đạt: chat, mốc hoàn tác, bài học, phiên Claude, Codex, Gemini đi theo; dự án khác không đổi |
| Lịch sử một dự án mang sang máy khác | `test/project-pack.test.mjs`, và bốn dự án thật trên bản sao, hai máy giả trên cùng một máy Windows | Đạt: đủ chat, tin và phiên; nhận hai lần không thêm gì; gói của người lạ không ghi được ra ngoài dự án. Chưa thử giữa hai máy thật hay giữa hai hệ điều hành |
| Chạy lâu | `tools/server-soak.mjs`, agent giả | 30 phút, 3 chat song song: 3.535 lượt, 459 lần dừng, 553 tin chờ, 320 lần trang bị đóng giữa lượt; mỗi câu trả lời có đúng một lần; bộ nhớ dùng tăng 1,1 MB, tổng bộ nhớ của tiến trình giữ quanh 250 MB |
| Chạy lâu, mã 2.1 | như trên | 3 phút với mã sau phần xử lý review: 170 lượt, 24 lần dừng, 28 tin chờ, bộ nhớ dùng không tăng. Lần chạy 8 giờ (7.123 lượt) là trên `95ae26b`, trước phần xử lý review, chưa chạy lại |

Khi quay về bản cũ: nếu một quy trình đang dừng giữa bước, hãy kết thúc nó trước. Bản cũ không biết quy trình và sẽ tiếp tục bước đó với quyền của chat.

## Máy ảo Android

Chạy ngày 2026-12-22 trên Windows 11 Pro, emulator 36.3.10, một máy ảo Android 15 (API 35) dựng riêng để thử.

| Tình huống | Kết quả |
|---|---|
| Chat mở máy ảo đang tắt, hỏi từng bước, "luôn cho phép", từ chối, bốn chế độ quyền | Đạt, với agent giả |
| Bạn cho phép sau hơn 4 giây | Đạt: màn hình còn nguyên thì làm, đã đổi thì không làm gì |
| Màn hình đổi khi thẻ đang chờ bạn | Đạt: không bấm, agent nhận danh sách mới để chọn lại |
| Danh sách đổi dòng ngay trước khi agent bấm theo số | Đạt trong test tự động với màn hình giả lập, chưa dựng lại được trên máy ảo thật |
| Màn hình có đồng hồ nhảy từng giây | Thường không có danh sách nút, vì Android chỉ đưa ra khi màn hình đứng yên; agent phải bấm theo vị trí trên ảnh |
| Tự chạm, vuốt, kéo, cuộn, gõ có dấu, xoay ngang trong tab Android | Đạt |
| Ghi dữ liệu, tắt bằng ACVX, mở lại, kể cả mở lại ngoài ACVX | Dữ liệu còn nguyên |
| Thoát ACVX khi Android còn đang khởi động (0,3, 2,5 và 7 giây sau khi mở) | Máy ảo tắt theo, dữ liệu còn nguyên |
| Tắt rồi cần lại ngay; khoá cũ của máy ảo trỏ sang chương trình khác | Đạt: tắt xong mới mở lại; chương trình kia không bị đụng tới |
| Hai máy ảo cùng chạy, một do ACVX mở và một mở ở ngoài | Đạt: ACVX chỉ điều khiển và chỉ tắt máy nó mở |
| Máy ảo mở sẵn ở ngoài, có và không có cổng điều khiển | Đạt. Không có cổng thì ảnh chậm hơn (1 đến 1,5 giây) và chỉ gõ được chữ không dấu |
| CLI thật nối vào bộ công cụ, không gọi model | Đạt: Claude Code 2.1.336, Codex 0.177.1, Gemini CLI 0.74.0 |

**Chưa thử:** lượt chạy với model thật, macOS và Linux, máy ảo do chính Android Studio mở, app Flutter. Điện thoại thật và iPhone chưa được hỗ trợ.

## Điều khiển desktop

Phần macOS và Linux chạy ngày 2026-12-24 trên máy của GitHub, có từ 2.1.1. Bài thử mở một trình soạn thảo thật rồi nhìn, bấm, gõ, kéo trên màn hình đó (`tools/mac-desktop-check.mjs`, `tools/x11-desktop-check.mjs`).

| | macOS 26.7.3 (TextEdit) | Linux X11: Ubuntu 22.04 và 24.04 (Mousepad, xterm) |
|---|---|---|
| Chạy trên | Màn hình của máy Mac GitHub | Xvfb với Openbox, và Xfwm4 có bật hiệu ứng (24.04) |
| Ảnh màn hình, ảnh một cửa sổ, danh sách cửa sổ, đưa lên trước | Đạt | Đạt, kể cả cửa sổ đang thu nhỏ hoặc ở phía sau |
| Bấm đúng chỗ trên ảnh, kéo, cuộn, phím tắt | Đạt | Đạt |
| Gõ tiếng Việt, clipboard được trả lại | Đạt | Đạt, cả trong terminal; thứ đã chép còn dán được sau khi agent tắt |
| Lớp phủ hiện cho bạn, không vào ảnh của agent | Đạt | Đạt, cả với hai màn hình (chia từ một) |
| Cửa sổ khác giành lên trước: nhận ra và lấy lại | Đạt | Đạt |
| Bạn giành chuột, kể cả giữa lúc agent đang di | Chưa thử được (máy GitHub không có chuột thật) | Đạt, với `xdotool` đóng vai tay bạn |
| Ứng dụng trong danh sách chặn | Đạt | Đạt |
| Lệnh dán dành cho cửa sổ khác với cửa sổ đang ở trước (từ 2.1.2) | Bị từ chối, clipboard được trả lại | Bị từ chối, clipboard và phần bôi đen được trả lại |
| Wayland | | Bị từ chối, với Weston và Xwayland thật |
| Host nằm trong tệp của app | Đạt, chưa ký và công chứng thử | Đạt, chưa thử cài từ `.deb` |

**Chưa thử:** máy Mac thật của người dùng (kể cả lần đầu macOS hỏi quyền), máy Linux thật, GNOME, KDE, Cinnamon, bộ gõ tiếng Việt đang bật (ibus, fcitx), màn hình mật độ cao, lượt chạy với model thật, clipboard không sao lưu được (trên màn hình thật), cửa sổ khác lên trước giữa lúc gõ một đoạn dài (chỉ thử với host giả).

## Giới hạn đã biết

- Chế độ "Toàn quyền" để CLI tự chạy, không qua thẻ duyệt của ACVX.
- Nếu thư mục dữ liệu không ghi được **và** ACVX bị tắt trước khi ghi lại được, phần trả lời của lượt cuối chỉ còn trong phiên gốc của agent; ACVX đọc lại từ đó khi mở.
- Tệp do một lệnh sửa (không phải công cụ sửa tệp của agent) không được cảnh báo khi hai chat cùng sửa.
- Trang trên điện thoại chưa có bảng việc và thẻ quy trình.
- "Lên kế hoạch" chặn ghi đến đâu là do từng CLI.
