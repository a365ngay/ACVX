# ACVX chạy được ở đâu, đã thử đến mức nào

Cập nhật 2026-12-22, cho ACVX 2.0.0. Bảng chỉ ghi những gì đã chạy thật. Chỗ nào chưa thử thì ghi "chưa thử", không suy ra từ hệ khác.

## Hệ điều hành và bộ cài

Mỗi bản phát hành phải qua các bài này trên máy của GitHub trước khi công khai (`desktop.yml`, `test.yml`).

| | Windows x64 | macOS Apple Silicon | Linux x64 |
|---|---|---|---|
| Hệ đã chạy | Windows Server 2025 (GitHub), Windows 11 Pro (máy thật) | macOS 26.7 (GitHub) | Ubuntu 24.04 (GitHub) |
| Bộ cài | `.exe` | `.zip`, ký và được Apple công chứng | `.deb` |
| Cài mới, gỡ, cài lại | Đạt | Đạt | Đạt |
| Nâng cấp khi ứng dụng đang mở, từ bản ngay trước và từ 1.4.30 | Đạt | Đạt | Đạt |
| Quay về bản cũ, dữ liệu còn nguyên | Đạt | Đạt | Đạt |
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
| Claude Code | 2.1.336 | Đạt | Đạt | Đạt | Windows: 23/23 sau khi sửa một lỗi, với ACVX 1.5.0 (bỏ một tình huống để giữ trần quota) |
| Claude Code | 2.1.354 (mới nhất ngày kiểm) | Đạt | Đạt | Đạt | Chưa thử |
| Codex | 0.177.1 | Đạt | Đạt | Đạt | Windows: 23/24, một ca chưa rõ (`outside`), với ACVX 1.5.0 |
| Codex | 0.179.0 (mới nhất ngày kiểm) | Đạt | Đạt | Đạt | Chưa thử |
| Gemini CLI | 0.74.0 và 0.74.1 | Đạt (tham số) | Đạt (tham số) | Đạt (tham số) | Chưa thử: cần API key của Google AI Studio |
| Antigravity | 1.6.1 | Đạt (tham số) | Chưa thử | Chưa thử | Windows: 8/8, với ACVX 1.6.0 |
| ZCode | | Chưa thử | Không hỗ trợ | Không hỗ trợ | Chưa thử với 2.0 |
| GLM, DeepSeek, API kiểu Anthropic | dùng Claude Code | như Claude Code | như Claude Code | như Claude Code | Chưa thử |

**Đọc bảng này thế nào:** cột "Tài khoản thật" là kết quả của ACVX 1.5 và 1.6. Các tình huống đó **chưa được chạy lại với 2.0.0**. Phần gọi CLI (`runners.mjs`) sau đó có thay đổi nhỏ và được kiểm bằng agent giả.

Codex trên Windows cần mục `[windows] sandbox` trong `config.toml`. Thiếu nó thì Codex chỉ đọc; ACVX từ chối phiên lệch quyền và báo cách sửa.

## Dữ liệu: nâng cấp, quay lui, sự cố

| Tình huống | Cách thử | Kết quả |
|---|---|---|
| Dữ liệu của bản cũ mở bằng 2.0, rồi mở lại bằng bản cũ | `tools/upgrade-check.mjs` với 1.4.14, 1.4.20, 1.4.25, 1.4.30, 1.4.33, 1.5.1, 1.6.0, 1.6.3 đến 1.6.7, 1.7.0, 1.7.1, 1.9.1 | Đạt cả 15 bản: lịch sử, tên, quyền, lịch hẹn, tài khoản, tin chờ, hoàn tác |
| Bị tắt đột ngột | `tools/kill-soak.mjs`: giết tiến trình ở thời điểm ngẫu nhiên rồi mở lại | KILLS |
| Ổ đĩa đầy hoặc tệp bị khoá | `test/full-disk.test.mjs` | Không mất tin; lượt đã trả lời được giữ và ghi sau |
| Mất điện để lại tệp rỗng hoặc toàn số 0 | `test/damaged-files.test.mjs`, và làm hỏng lần lượt từng tệp dữ liệu | Mở được bình thường; cấu hình, chat, dự án lấy lại từ bản sao |
| Chạy lâu | `tools/server-soak.mjs`, agent giả | SOAK |

Khi quay về bản cũ: nếu một quy trình đang dừng giữa bước, hãy kết thúc nó trước. Bản cũ không biết quy trình và sẽ tiếp tục bước đó với quyền của chat.

## Giới hạn đã biết

- Chế độ "Toàn quyền" để CLI tự chạy, không qua thẻ duyệt của ACVX.
- Nếu thư mục dữ liệu không ghi được **và** ACVX bị tắt trước khi ghi lại được, phần trả lời của lượt cuối chỉ còn trong phiên gốc của agent; ACVX đọc lại từ đó khi mở.
- Tệp do một lệnh sửa (không phải công cụ sửa tệp của agent) không được cảnh báo khi hai chat cùng sửa.
- Trang trên điện thoại chưa có bảng việc và thẻ quy trình.
- "Lên kế hoạch" chặn ghi đến đâu là do từng CLI.
