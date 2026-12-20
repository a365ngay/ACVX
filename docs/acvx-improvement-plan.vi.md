# Kế hoạch cải tiến toàn diện ACVX

Lập ngày 19/12/2026 trên commit `1c770e6` (v1.4.26). Đầu vào là bản "Đánh giá kiến trúc và trải nghiệm ACVX v1.4.26", đã đối chiếu lại với code.

## 1. Mục tiêu

Người dùng mở ACVX mỗi ngày thay cho từng app riêng. Muốn vậy, năm việc phải đạt mức app gốc: gửi là chạy ngay, thấy rõ agent đang làm gì, được hỏi quyền đúng lúc, kết quả báo đúng sự thật, và gặp lỗi thì tiếp tục được.

Thứ tự ưu tiên:

1. Sửa chỗ ACVX báo sai kết quả.
2. Đo độ trễ và độ ổn định thật.
3. Sửa độ ổn định.
4. Đưa Codex lên ngang app gốc.
5. Tối ưu ngữ cảnh, chi phí, Team và tự học.

Trong 1.4.27–1.4.29 không thêm tính năng AI mới.

## 2. Kết quả kiểm chứng

Mốc hiện tại: `npm test` đạt 328/328 trên Windows, Node 24.19.

### Phát hiện trong bản đánh giá

| Phát hiện | Kết luận | Điều chỉnh |
|---|---|---|
| Probe tự chọn bản A khi review không chọn được | **Đã tái hiện**: JSON hỏng hoặc review lỗi đều gộp A và báo thành công | Sửa ngay. Probe mặc định tắt nên ít người gặp |
| File nhạy cảm không đặt quyền riêng | Đúng trong code | Sửa, nhưng `0600` chỉ có tác dụng trên macOS/Linux |
| Preview xử lý lại toàn bộ theo từng chunk | Đúng trong code | Sửa, thay đổi nhỏ |
| Handoff vượt giới hạn | **Đã tái hiện**: giới hạn 6.000 cho ra 6.498 ký tự khi có nhiều tin ngắn | Sửa, mức độ nhẹ |
| Reload mất event mới sau 20.000 event | Đúng trong code | Mất cả thẻ xin quyền mới, nên lượt có thể treo chờ duyệt tới 30 phút |
| Codex không hỏi quyền được | Đúng: `approvalPolicy: 'never'`, mọi request từ server bị từ chối | Codex CLI 0.177.1 trên máy đã có đủ giao thức |
| Tool của Codex thiếu kết quả | Đúng: chỉ xử lý `item/started` | Làm cùng phần hỏi quyền |
| Không kiểm soát client chậm | Đúng trong code | Chưa đo được mức tăng bộ nhớ |
| Tự học đánh giá lệch | Đúng về phương pháp | Mặc định là `shadow`, chỉ tự tắt bài học ở chế độ áp dụng. Hạ ưu tiên |
| Stop để sót process con | **Không xảy ra trên Windows**: cả cây dừng sau khoảng 0,2 giây | Chỉ còn rủi ro trên macOS/Linux, chưa kiểm tra |
| Nên chuyển Probe thành opt-in | Đã như vậy: mặc định tắt, tối đa một task mỗi lượt | Không cần làm |

### Phát hiện thêm

| # | Phát hiện | Tác động |
|---|---|---|
| N1 | **Review không có JSON hợp lệ vẫn được tính là đạt.** Đã tái hiện với câu trả lời "KHÔNG ĐẠT. Còn lỗi nghiêm trọng": ACVX báo `review.ok = true`. Nguyên nhân là `extractJson(...) ?? {}` rồi `parsed.ok !== false` trong `src/team.mjs` | Ảnh hưởng mọi lượt Team, không riêng Probe. Dữ liệu tự học cũng bị ghi `firstPass = true` |
| N2 | CI chỉ chạy 2 file test (`i18n`, `chat-navigation`), chỉ chạy bằng tay và không chạy trên PR | Lỗi trên macOS/Linux không được phát hiện trước khi phát hành |
| N3 | Claude warm session luôn trượt khi chat có trình duyệt đi qua relay: token relay đổi mỗi lượt và nằm trong chữ ký so khớp | Những chat này khởi động lại CLI ở mọi lượt |
| N4 | Nút Stop của Codex tắt hẳn app-server, trong khi giao thức có `turn/interrupt` | Lượt sau Stop phải khởi động lại |
| N5 | Tin nhắn gửi giữa lượt của Codex chưa dùng `turn/steer` | Codex xử lý kém mượt hơn Claude |
| N6 | Task phụ thuộc vẫn chạy khi task trước đó thất bại: `taskScheduler` chỉ chờ task kết thúc, không xét kết quả | Nếu chỉ sửa Probe theo bản vá đề xuất, các task sau sẽ chạy trên code chưa được gộp |

N3–N6 rút ra từ đọc code, chưa đo trên phiên thật.

## 3. Lộ trình

Cỡ việc: **S** là một PR nhỏ trong một module. **M** là một PR qua vài module. **L** cần tách thành nhiều PR.

### 1.4.27 · Kết quả đúng và có số đo

| Mã | Việc | File chính | Cỡ | Hoàn thành khi |
|---|---|---|---|---|
| A1 | Review thiếu kết luận hợp lệ: hỏi lại một lần trong cùng phiên, vẫn hỏng thì ghi "chưa kiểm chứng" | `team.mjs` | S | Không JSON, thiếu `ok` hoặc `ok` sai kiểu đều không thành "đạt"; không ghi outcome tự học |
| A2 | Probe chỉ gộp bản được chọn hợp lệ. Review lỗi thì thử một lần với agent khác, vẫn hỏng thì giữ hai worktree và báo đường dẫn | `team.mjs`, `team-probe.mjs` | S | Test toàn tuyến cho JSON sai, chọn C, hết quota; thư mục dự án không đổi |
| A2b | Task phụ thuộc vào task thất bại thì không chạy, ghi rõ bị chặn bởi task nào | `team.mjs` | S | Test chuỗi ba task, task đầu hỏng; task độc lập vẫn chạy |
| A3 | Quyền `0600` cho API key, cấu hình MCP tạm, credentials và file prompt tạm; sửa cả file đã có | `fsx.mjs`, `profiles.mjs`, `runners.mjs`, `quota.mjs` | S | Test quyền trên Linux/macOS; đọc và cập nhật key trên Windows vẫn chạy |
| A4 | Handoff không vượt giới hạn, không cắt đôi emoji | `orchestrator.mjs` | S | Đúng với mọi giới hạn từ 0 tới độ dài đầy đủ |
| A5 | Preview vẽ tối đa một lần mỗi frame | `app.js` | S | Nội dung cuối giống hệt cách cũ; kiểm tra trên UI thật |
| A6 | CI chạy toàn bộ test trên PR với Windows, Linux, macOS, chia phần chạy song song | `.github/workflows` | M | PR lỗi test thì CI đỏ |
| A7 | Đo từng lượt: chuẩn bị, runner sẵn sàng, chữ đầu tiên, vẽ đầu tiên, tổng; kèm lý do warm trúng/trượt | `server.mjs`, `runners.mjs`, `codex-server.mjs`, `app.js` | M | Có p50/p95 theo provider; lưu tại `~/.acm`, có hạn lưu, không chứa prompt, nội dung file hay key |

**Tiến độ 19/12/2026:** A1, A2 và A2b đã sửa, có test trong `test/team-verdict.test.mjs`, nằm trong bản 1.4.27. A6 đã chạy và đạt trên Windows, Linux, macOS. A5 đã sửa (`test/stream-paint.test.mjs`), A4 đã sửa (`test/handoff-limit.test.mjs`) và A3 đã sửa (`test/private-files.test.mjs`), đều nằm trong bản 1.4.28. B1 (`test/turn-log.test.mjs`), B2 (`test/stream-resume.test.mjs`), B3 (`test/slow-page.test.mjs`), B4 (`test/stop-tree.test.mjs`) và B5 (`test/warm-browser.test.mjs`, đã qua review bảo mật độc lập) đã sửa, nằm trong bản 1.4.29. C1 (`test/tool-events.test.mjs`), C2 (`test/tool-output.test.mjs`), C3 (`test/codex-approvals.test.mjs`, công tắc mặc định tắt, đã qua review bảo mật độc lập), C4 (`test/codex-steer.test.mjs`) và C5 (`test/permission-guarantees.test.mjs`, kèm vá Gemini tự lên toàn quyền: `test/gemini-policy.test.mjs`) đã sửa, ở `main`, chưa phát hành. A3: API key, cấu hình và đăng nhập là `0600`, `~/.acm` là `0700`, file cũ được siết quyền khi mở ACVX. Cần đặt **All tests** làm mục bắt buộc trong branch protection của `main`.

**Tiến độ 20/12/2026:** mọi mục A–E đã làm xong, ở `main`, phát hành trong bản 1.4.30. Trình duyệt của chat Gemini chạy lại (`test/gemini-browser.test.mjs`). C6 (`test/approval-focus.test.mjs`), A7 (`test/turn-timing.test.mjs`, xem ở Báo cáo), D1 (`test/handoff-brief.test.mjs`).

- **D2:** đo bằng bộ task của E5, Haiku 5.5, 60 lượt mỗi chế độ: Gọn nhất 12.521 token mới mỗi task đạt, Bình thường 13.478 (−4%, khoảng tin cậy 95% từ −12% đến +7%). Không đạt mục tiêu 15%, nên đã bỏ chữ "tiết kiệm" trong app và README, ghi số đo thật.
- **D3:** trong lịch sử chat, 241/490 gợi ý (49%) được dùng ở tin kế tiếp, nên vẫn bật mặc định; có công tắc tắt và số liệu ở Báo cáo.
- **D4:** Nhóm agent, Skill & MCP, Trình duyệt, Điện thoại và Tự học nằm trong "Nâng cao".
- **D5:** công tắc mặc định tắt (`test/secret-store.test.mjs`, đã qua review bảo mật độc lập). Chạy thật với DPAPI và Keychain của macOS; keyring của Linux chưa thử trên máy thật.
- **E1, E2, E3:** `test/team-evidence.test.mjs`. Mô phỏng 200 lần có độ khó lệch: bài học tốt bị tắt 4 lần (cách cũ 166), bài học xấu bị tắt 185 lần.
- **E4:** một danh sách ở Nâng cao → Tự học. **E5:** `tools/acvx-eval.mjs`, 20 task ở `tools/eval-tasks.mjs`. Team đạt 20/20 nhưng tốn khoảng ba lần token.
- **Còn lại:** phần chuẩn bị của lượt đầu đo được khoảng 340 ms trong một lần thử, cao hơn mục tiêu p95 < 100 ms (chủ yếu do chụp mốc thư mục); cần số liệu thật từ A7 rồi mới tối ưu.

**Bản 1.4.31:** danh sách bản sao Probe để lại và nút xoá có xác nhận (`test/team-copies.test.mjs`); tỷ lệ lượt nhóm agent chưa kiểm chứng ở Báo cáo; `app.js` còn 4.000 dòng, `server.mjs` còn 1.978 dòng.

### 1.4.28 · Không mất, không treo

| Mã | Việc | File chính | Cỡ | Hoàn thành khi |
|---|---|---|---|---|
| B1 | Giữ riêng trạng thái mới nhất (quyền đang chờ, checklist, việc chạy nền, bản nháp), gửi lại khi kết nối | `server.mjs`, `app.js` | M | Sau 20.000 event, reload vẫn thấy và trả lời được thẻ xin quyền |
| B2 | Event có số thứ tự, client nối lại từ `lastSeq`; quá giới hạn thì gộp phần cũ và báo rõ | `server.mjs`, `app.js` | L | Phát 50.000 event, ngắt ở nhiều điểm: không trùng, không sai thứ tự, kết quả cuối khớp |
| B3 | Client chậm: gộp preview, quá ngưỡng thì ngắt riêng client đó để nối lại | `server.mjs` | M | Một client không đọc không làm chậm runner; bộ nhớ có trần |
| B4 | Stop trên macOS/Linux dừng cả cây process: dừng mềm, chờ, rồi buộc dừng | `spawnx.mjs` | M | CLI giả có process con và cháu không còn sót trên cả ba hệ điều hành |
| B5 | Giữ warm session khi chat có trình duyệt: token relay ổn định theo chat, thu hồi khi đóng process hoặc đổi trình duyệt | `server.mjs`, `cdp-relay.mjs`, `runners.mjs` | M | Lượt thứ hai trúng warm; token của chat khác hoặc đã thu hồi bị từ chối |

B5 chạm ranh giới bảo mật nên cần review riêng trước khi merge. B1 làm trước B2.

### 1.4.29 · Codex ngang app gốc

| Mã | Việc | File chính | Cỡ | Hoàn thành khi |
|---|---|---|---|---|
| C1 | Hợp đồng event chung cho tool: cùng `id` từ lúc chạy tới lúc xong hoặc lỗi, có thời lượng và exit code | `runners.mjs`, `codex-server.mjs`, `app.js` | M | Hết lượt không còn tool nào "đang chạy"; lịch sử cũ vẫn mở được |
| C2 | Hiện output lệnh, tóm tắt suy nghĩ và diff của Codex, có giới hạn dung lượng | `codex-server.mjs`, `app.js` | M | Thấy lệnh chạy ra gì và file nào đổi ngay trong lượt |
| C3 | Hỏi quyền tương tác cho lệnh và sửa file | `codex-server.mjs`, `server.mjs`, `config.mjs` | L | Test JSON-RPC giả: cho phép, từ chối, Stop, reload, hết giờ, request trùng, sai thread |
| C4 | Stop dùng `turn/interrupt`, tin giữa lượt dùng `turn/steer`, có đường lui như hiện nay | `codex-server.mjs`, `runners.mjs` | M | Sau Stop phiên vẫn ấm; tin giữa lượt không bị gửi hai lần |
| C5 | Cài đặt ghi rõ mức bảo đảm thật của từng provider: hỏi được, từ chối ngầm, hay chặn bằng sandbox | `config.mjs`, `app.js` | S | Không dùng chung nhãn "chỉ đọc" cho các cơ chế khác nhau |
| C6 | Thẻ xin quyền dùng trọn bằng bàn phím, focus đúng, không kéo màn hình khi đang đọc phía trên | `app.js`, `style.css` | S | Đi hết luồng không cần chuột |

Ánh xạ đề xuất cho C3:

| Chế độ ACVX | Codex |
|---|---|
| Hỏi trước | `workspace-write` + `untrusted` |
| Tự sửa file | `workspace-write` + `on-request` |
| Lập kế hoạch | `read-only` + `never` |
| Toàn quyền | `danger-full-access` + `never` |

C3 bật sau một cờ. Khi ACVX phải quay về `codex exec`, hoặc khi chạy Team, giữ hành vi hiện tại và nói rõ là không hỏi được. Request không nhận ra thì từ chối.

### 1.5.0 · Ngữ cảnh, chi phí và giao diện gọn

| Mã | Việc | Cỡ | Hoàn thành khi |
|---|---|---|---|
| D1 | Handoff có cấu trúc: mục tiêu, ràng buộc, quyết định, file đã đổi, test đạt/hỏng, việc còn lại; lấy từ event sẵn có, chưa gọi thêm AI | L | Bộ chat mẫu chuyển provider không mất yêu cầu gốc và ràng buộc |
| D2 | Đo Token Saver trên cùng bộ task; gộp vào mục "Ngữ cảnh và chi phí" | M | Công bố số token trên mỗi task thành công. Không tiết kiệm được thì bỏ lời hứa đó |
| D3 | Đo tỷ lệ dùng gợi ý tin tiếp theo, thấp thì tắt mặc định | S | Quyết định dựa trên số đo từ A7 |
| D4 | Gom Remote, Browser, Desktop MCP và tuỳ chọn Team vào "Nâng cao" | M | Không tính năng nào bị xoá, cài đặt cũ giữ nguyên |
| D5 | Lưu API key bằng kho bí mật của hệ điều hành, có đường lui | L | Chuyển key cũ không mất; xuất/nhập sang máy khác vẫn chạy |

### 1.6.0 · Team và tự học có bằng chứng

| Mã | Việc | Cỡ | Hoàn thành khi |
|---|---|---|---|
| E1 | So bài học trong cùng loại task và provider; thiếu dữ liệu thì ghi "chưa đủ bằng chứng" | M | Dữ liệu mô phỏng có độ khó lệch không làm tắt bài học tốt |
| E2 | Ưu tiên bằng chứng khách quan: test, build, người dùng hoàn tác, rồi mới tới review của AI | M | Mỗi outcome ghi rõ nguồn bằng chứng |
| E3 | Ngân sách Team do ACVX quyết định: gần hết quota thì tắt Probe và giảm song song | M | Planner không thể vượt trần |
| E4 | Một màn hình chung cho hai loại kinh nghiệm, kho lưu bên dưới giữ nguyên | M | Xem bằng chứng, tạm tắt, xoá ở một chỗ |
| E5 | Bộ đánh giá cố định, bắt đầu với 20 task | L | So được CLI gốc, ACVX, ACVX + Saver và ACVX + Team trên cùng task |

Bản đánh giá đề xuất 100 task ở sáu chế độ, tức 600 lượt chạy cho mỗi lần đo. Nên bắt đầu với 20 task và mở rộng khi kết quả còn nhiễu.

## 4. Nguyên tắc kỹ thuật

- Giữ Node ESM, vanilla JS và chính sách không thêm thư viện npm nặng. Không viết lại bằng framework.
- Tách `app.js` (4.835 dòng) và `server.mjs` (2.334 dòng) **theo phần đang sửa**: B1–B3 tách replay và stream, C1–C3 tách tool và approval. PR tách file không đổi hành vi.
- Không đổi lệnh `acm`/`acvx`, biến `ACM_*`, thư mục `~/.acm` và đăng nhập của CLI.
- Mỗi PR một việc, kèm test hỏng trước và đạt sau. Thay đổi rủi ro (B5, C3, C4, D5) có cờ tắt.
- Thử phiên bản đang phát triển với thư mục dữ liệu riêng, không dùng `~/.acm` thật.

## 5. Điều kiện phát hành

Áp dụng ngay:

- Toàn bộ test đạt trên ba hệ điều hành (từ khi có A6).
- Không có lượt nào chưa kiểm chứng mà báo đạt.
- Không gửi trùng yêu cầu, không nối nhầm phiên, không mất thẻ xin quyền trong bộ test.

Chỉ dùng làm mục tiêu cho tới khi A7 có số liệu nền:

| Chỉ số | Mục tiêu tạm |
|---|---|
| Phần trễ do ACVX trước khi gọi CLI, p95 | < 100 ms |
| Từ runner tới giao diện, p95 | < 50 ms |
| Tỷ lệ trúng warm ở phiên đủ điều kiện | ≥ 85% |
| Chữ đầu tiên so với CLI gốc, phiên ấm | Chậm hơn ≤ 200 ms |
| Token trên mỗi task thành công khi bật Saver | Giảm ≥ 15% |

Sau khoảng 100–200 lượt thật, xem lại bảng này và thứ tự của 1.4.28.

## 6. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Review chặt hơn làm nhiều lượt Team báo "chưa kiểm chứng" | Hỏi lại một lần trước khi kết luận; đo tỷ lệ này |
| Worktree của Probe tồn đọng | Hiện danh sách, chỉ xoá khi người dùng xác nhận |
| Giao thức Codex đổi giữa các bản CLI | Kiểm tra khả năng lúc khởi tạo, không khớp thì dùng `codex exec` |
| Số liệu đo lộ dữ liệu riêng | Chỉ lưu thời gian, số token và mã lý do; không gửi ra ngoài |
| Phạm vi phình ra | Việc mới vào danh sách chờ, không chen vào 1.4.27–1.4.29 |

## 7. Chưa kiểm chứng

- Phiên Claude/Codex thật, ứng dụng Tauri và độ mượt của chat dài.
- Mọi hành vi trên macOS và Linux.
- File `ACVX-v1.4.26.patch` đi kèm bản đánh giá chưa được mở. A2–A5 nên viết lại từ mô tả rồi kiểm bằng test của repo.
