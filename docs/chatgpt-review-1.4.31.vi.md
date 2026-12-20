# PROMPT

Bạn là kiến trúc sư phần mềm kiêm reviewer độc lập. Trước đây bạn đã viết bản "Đánh giá kiến trúc và trải nghiệm ACVX v1.4.26". Từ bản đó, chúng tôi lập một kế hoạch cải tiến gồm các nhóm A, B, C (1.4.27–1.4.29), D (1.5.0) và E (1.6.0). Toàn bộ đã được làm và phát hành trong v1.4.30; v1.4.31 làm nốt ba việc còn sót và là bản cần kiểm tra. Báo cáo ở dưới do chính agent viết mã soạn, nên hãy coi là lời khai cần kiểm chứng, không phải sự thật.

Nguồn để kiểm tra:
- Mã nguồn công khai: https://github.com/a365ngay/ACVX, tag `v1.4.31`
- Toàn bộ thay đổi: https://github.com/a365ngay/ACVX/compare/v1.4.26...v1.4.31
- Riêng phần mới của bản này: https://github.com/a365ngay/ACVX/compare/v1.4.30...v1.4.31
- File kế hoạch gốc `acvx-improvement-plan.vi.md` (nếu tôi có đính kèm)

Việc cần làm:
1. Với từng mã A1–E5, đọc code và test rồi kết luận: **Đạt**, **Đạt một phần**, **Chưa đạt** hoặc **Không kiểm tra được**. Dẫn file và hàm cụ thể. So với đúng tiêu chí "hoàn thành khi", không so với tên mục.
2. Tìm lỗi thật trong phần mới, ưu tiên: thẻ xin quyền và sandbox của Codex, trình duyệt của Gemini, kho bí mật, nối lại stream, Stop, cách chấm bài học của nhóm agent, việc xoá bản sao dự án (`src/team-copies.mjs`: có đường nào xoá nhầm thư mục dự án, thư mục được liên kết vào, hoặc bản đang chạy không). Mỗi lỗi cần có tình huống gây lỗi cụ thể.
3. Kiểm tra commit `7c98cdc` (tách file) có đúng là chỉ chuyển chỗ, không đổi hành vi.
4. Chỉ ra test nào chỉ chứng minh trên dữ liệu giả lập mà chưa chứng minh được hành vi thật.
5. Nhận xét phép đo ở mục 3 của báo cáo: thiết kế có công bằng không, kết luận có đúng với số liệu không, cần đo thêm gì.
6. Xếp lại danh sách "Còn thiếu" ở mục 4: việc nào đáng làm, việc nào nên bỏ, còn thiếu việc gì.
7. Đề xuất kế hoạch cho bản tiếp theo, tối đa 10 việc. Mỗi việc có: lý do, bằng chứng, file chính, cỡ S/M/L, tiêu chí hoàn thành đo được, rủi ro và cách tắt.

Quy tắc:
- Không truy cập được repo hoặc một file thì nói rõ. Không suy đoán nội dung code.
- Tách riêng "đã thấy trong code" với "suy luận".
- Không đề xuất viết lại bằng framework, thêm thư viện npm nặng, đổi lệnh `acm`/`acvx`, biến `ACM_*` hay thư mục `~/.acm`.
- Ưu tiên độ ổn định và trải nghiệm hằng ngày hơn tính năng AI mới.
- Không khen xã giao. Mục nào ổn thì ghi ngắn "ổn" và lý do.

Trả lời bằng tiếng Việt, theo thứ tự: kết luận trong 5 dòng, bảng A1–E5, danh sách lỗi theo mức độ, nhận xét phép đo, kế hoạch tiếp theo.

---

# BÁO CÁO: ACVX v1.4.31 (20/12/2026)

ACVX là ứng dụng desktop và dòng lệnh, chạy các CLI chính thức (Claude Code, Codex, Gemini, Antigravity, ZCode) bằng tài khoản của người dùng trong một cửa sổ. Viết bằng Node ESM, vanilla JS và Tauri 2.

Bản 1.5.0 và 1.6.0 không phát hành riêng: nội dung của chúng (D1–D5, E1–E5) nằm trong 1.4.30. Bản 1.4.31 thêm ba việc ở mục 1b.

## 1. Trạng thái từng mục

| Mã | Đã làm | Bằng chứng chính |
|---|---|---|
| A1, A2, A2b | Review không có kết luận hợp lệ thì hỏi lại một lần, vẫn hỏng thì ghi "chưa kiểm chứng". Probe chỉ gộp bản được chọn. Task phụ thuộc bị chặn khi task trước hỏng | `test/team-verdict.test.mjs` |
| A3 | File nhạy cảm `0600`, `~/.acm` là `0700` | `test/private-files.test.mjs` |
| A4 | Handoff không vượt giới hạn, không cắt đôi emoji | `test/handoff-limit.test.mjs` |
| A5 | Vẽ bản nháp tối đa một lần mỗi frame | `test/stream-paint.test.mjs` |
| A6 | CI chạy toàn bộ test trên Windows, Linux, macOS | `.github/workflows/test.yml` |
| A7 | Đo từng chặng của lượt, p50/p95 theo agent, lý do trúng/trượt phiên ấm; lưu trên máy 30 ngày, không chứa nội dung | `src/turn-timing.mjs`, `test/turn-timing.test.mjs` |
| B1, B2 | Tải lại trang vẫn còn thẻ xin quyền; nối lại từ số thứ tự cuối | `test/turn-log.test.mjs`, `test/stream-resume.test.mjs` (50.000 event) |
| B3 | Trang đọc chậm không giữ runner, bộ nhớ có trần | `test/slow-page.test.mjs` |
| B4 | Stop dừng cả cây tiến trình trên macOS/Linux | `test/stop-tree.test.mjs` |
| B5 | Giữ phiên ấm khi chat có trình duyệt, token bị khoá giữa hai lượt | `test/warm-browser.test.mjs`, có review bảo mật riêng |
| C1, C2 | Mỗi bước có kết quả, thời lượng, mã thoát; Codex hiện output, diff và tóm tắt suy nghĩ, có trần dung lượng | `test/tool-events.test.mjs`, `test/tool-output.test.mjs` |
| C3 | Codex xin quyền ngay trong chat. **Thử nghiệm, mặc định tắt** | `test/codex-approvals.test.mjs` |
| C4 | Stop dùng `turn/interrupt` và giữ phiên ấm, quá 2 giây thì buộc dừng; tin giữa lượt dùng `turn/steer` | `test/codex-steer.test.mjs` |
| C5 | Cài đặt ghi mức bảo đảm thật của từng agent. Phát hiện và vá lỗi Gemini CLI tự duyệt kế hoạch rồi lên toàn quyền | `test/permission-guarantees.test.mjs`, `test/gemini-policy.test.mjs` |
| C6 | Thẻ xin quyền dùng được bằng bàn phím, Alt+A nhảy tới thẻ; focus không bao giờ đặt vào nút cho phép | `test/approval-focus.test.mjs` |
| D1 | Khi đổi agent, bản bàn giao luôn có yêu cầu gốc, ràng buộc, lựa chọn, file đã đổi, kết quả kiểm tra, việc còn lại; không gọi thêm AI | `test/handoff-brief.test.mjs` |
| D2 | Đã đo: không tiết kiệm rõ. Đã bỏ chữ "tiết kiệm", đổi "Tiết kiệm tối đa" thành "Gọn nhất" | Mục 3 |
| D3 | 241/490 gợi ý (49%) được dùng trong lịch sử chat của một người dùng, nên giữ bật; có công tắc tắt | `src/stats.mjs` |
| D4 | Nhóm agent, Skill & MCP, Trình duyệt, Điện thoại, Tự học nằm trong "Nâng cao". Không xoá tính năng nào | `SETTINGS_TABS` trong `app.js` |
| D5 | API key cất được trong DPAPI, macOS Keychain hoặc libsecret. **Mặc định tắt** | `src/secret-store.mjs`, `test/secret-store.test.mjs`, có review bảo mật riêng |
| E1 | Bài học chỉ được so với lượt cùng loại việc, cùng nền tảng; thiếu dữ liệu thì ghi "chưa đủ bằng chứng" | `test/team-evidence.test.mjs` |
| E2 | Thứ tự bằng chứng: test và build, người dùng hoàn tác, rồi mới tới review của AI; mỗi kết quả ghi nguồn | `src/team-evidence.mjs` |
| E3 | Mọi tài khoản đã dùng từ 85%: chạy từng task, tắt Probe. Chỉ còn một tài khoản còn rộng và đã dùng từ 70%: tối đa 2 task. Planner không vượt được | `src/team-budget.mjs` |
| E4 | Một danh sách chung cho hai loại kinh nghiệm: xem bằng chứng, tạm tắt, xoá | `src/web/public/learning.js` |
| E5 | 20 task cố định, mỗi task có bài kiểm ẩn; so được bốn chế độ | `tools/acvx-eval.mjs`, `tools/eval-tasks.mjs` |

Ngoài kế hoạch: chat Gemini dùng lại được trình duyệt (`test/gemini-browser.test.mjs`).

## 1b. Mới trong 1.4.31

| Việc | Đã làm | Bằng chứng chính |
|---|---|---|
| Bản sao dự án mà nhóm agent để lại | Cài đặt → Nâng cao → Nhóm agent liệt kê từng bản kèm task, dự án, thời gian; xem được thay đổi; xoá từng bản sau khi xác nhận. Không xoá được bản đang có nhóm làm việc. `node_modules` và các thư mục được liên kết vào được gỡ liên kết trước, nên không bị xoá theo | `src/team-copies.mjs`, `src/worktree.mjs`, `test/team-copies.test.mjs` |
| Tỷ lệ lượt nhóm agent chưa kiểm chứng | Báo cáo đếm số lượt đạt, còn điểm cần sửa, chưa kiểm chứng | `src/stats.mjs`, `test/team-copies.test.mjs` |
| Tách file lớn | `app.js` từ 5.071 xuống 4.000 dòng, `server.mjs` từ 2.421 xuống 1.978 dòng, mã chuyển sang file riêng theo chức năng | commit `7c98cdc` |

Giới hạn của ba việc này:

- ACVX nhận biết bản đang chạy bằng mã tiến trình. Nếu ACVX tắt đột ngột và hệ điều hành cấp lại mã đó cho chương trình khác, bản sao vẫn bị coi là đang chạy và chưa xoá được cho tới khi chương trình kia tắt.
- Một nhóm đang chạy bằng bản ACVX cũ hơn 1.4.31 không ghi mã tiến trình, nên bản sao của nó không được đánh dấu là đang chạy.
- Lượt nhóm agent chạy trước 1.4.27 có thể đã bị ghi "đạt" sai, vì lỗi review không có kết luận chưa được sửa lúc đó. Con số ở Báo cáo gồm cả các lượt này.
- `app.js` vẫn còn 4.000 dòng.

## 2. Kiểm tra đã chạy

- 468 test chính và 18 test của phần điện thoại đạt trên Windows, chạy ở nội dung của commit phát hành `eb0e905`. CI đạt trên cả ba hệ điều hành ở đúng commit này.
- Keychain thật được chạy trên máy CI macOS, DPAPI thật trên Windows. Máy CI Linux không có keyring nên các test đó bị bỏ qua.
- Bản macOS đã ký và được Apple công chứng. 10 file cài và chữ ký cập nhật trên GitHub khớp SHA-256 với bản đã kiểm trên máy; cả 15 link tải hoạt động.
- Giao diện sau khi tách file được mở trong Chrome không cửa sổ, với dữ liệu thử và CLI giả lập: 12 trang cài đặt, thẻ câu hỏi, một lượt nhóm agent, xem và xoá bản sao, màn hình rộng 390 px. Không có lỗi mới trên trang.
- CI lần đầu của bản này trượt trên Ubuntu. Một test Stop của Codex giả định danh sách tiến trình luôn chậm hơn 1 ms, điều chỉ đúng trên Windows. Test đó giờ chỉ chạy trên Windows; trên macOS và Linux, nhánh hết giờ được kiểm bằng test "no answer to the interrupt".
- Mô phỏng E1, 200 lần, độ khó lệch: bài học tốt bị tắt nhầm 4 lần (cách cũ 166); bài học xấu bị tắt 185 lần (cách cũ 200).

## 3. Phép đo

20 task nhỏ, Claude Haiku 5.5, Windows. Token mới là token vào không lấy từ cache cộng token ra; chi phí của lượt trượt vẫn được tính.

| Chế độ | Số lần mỗi task | Đạt | Token mới / task đạt | USD quy đổi / task đạt | Giây / task |
|---|---|---|---|---|---|
| Claude Code gốc | 3 | 57/60 | 13.246 | 0,0056 | 23 |
| ACVX, Bình thường | 3 | 58/60 | 13.478 | 0,0059 | 25 |
| ACVX, Gọn nhất | 3 | 60/60 | 12.521 | 0,0055 | 25 |
| ACVX + nhóm agent | 1 | 20/20 | 42.927 | 0,0158 | 69 |

Khoảng tin cậy 95%, bootstrap theo task, tính trên token trung bình mỗi lượt:

- Bình thường → Gọn nhất: −3,9% token mới (từ −12,4% đến +6,6%).
- CLI gốc → ACVX Bình thường: +3,5% token mới (từ −7,2% đến +16,3%); tính cả cache thì +12,2% (từ +0,2% đến +23,6%).

Giới hạn của phép đo:

- Chỉ một model nhỏ, một nhà cung cấp, task nhỏ. Số lượt đạt quá gần nhau để kết luận chế độ nào làm tốt hơn.
- Chế độ mặc định "Cân bằng" **chưa được đo**.
- Không task nào phải đổi agent, nên chưa đo tác dụng của giới hạn lịch sử và của D1.
- Nhóm agent chỉ chạy một lần mỗi task, và chạy cùng lúc với các chế độ khác nên số giây có nhiễu.

## 4. Còn thiếu

Mục tiêu chưa đạt hoặc chưa có số liệu thật:

| Mục tiêu | Hiện trạng |
|---|---|
| ACVX chuẩn bị trước khi gọi CLI, p95 < 100 ms | Một lần thử lượt đầu mất khoảng 340 ms, chủ yếu do chụp mốc thư mục. Chưa tối ưu |
| Từ runner tới giao diện, p95 < 50 ms | Đã có công cụ đo, chưa có dữ liệu dùng thật |
| Trúng phiên ấm ≥ 85% | Đã có công cụ đo, chưa có dữ liệu dùng thật |
| Chữ đầu tiên chậm hơn CLI gốc ≤ 200 ms | Chưa so |
| Saver giảm token ≥ 15% | Không đạt: khoảng 4%, trong sai số |

Phần chưa kiểm chứng ngoài đời:

- Cài 1.4.31 và cập nhật từ bản trước trên máy thật; dùng hằng ngày trên macOS và Linux; chat rất dài trong ứng dụng Tauri.
- Keyring thật của Linux.
- Test tự động của C3 và C4 dùng máy chủ Codex giả lập. Cần dùng thật một thời gian trước khi bật C3 mặc định.
- Chất lượng bàn giao D1 mới được kiểm bằng test nội dung, chưa đo agent mới có làm đúng hơn không.
- E1 mới được chứng minh trên dữ liệu mô phỏng.
- Danh sách bản sao mới chạy với bản sao tạo trong test, chưa gặp bản sao do một nhóm agent thật để lại.

Giới hạn đã biết: xoá tài khoản không xoá key trong kho bí mật, vì ACVX cố ý giữ lại thư mục tài khoản. Key không đi theo khi chuyển máy, phải nhập lại. README vẫn ghi "mã nguồn 1.4.25" và chưa có mục điểm mới từ 1.4.26.
