# ACVX — Trạng thái nâng cấp theo kế hoạch 1.6.3 → 2.0

Tài liệu bàn giao giữa các phiên làm việc. Kế hoạch gốc: `ACVX-Implementation-Plan.vi.md` (thư mục gốc checkout, chưa commit). Báo cáo chi tiết đợt G1/G2 để review độc lập: [acvx-g1-g2-review-report.vi.md](acvx-g1-g2-review-report.vi.md).

## Đợt G1 + G2 (mốc dự kiến 1.6.4–1.6.5) — ngày 2026-12-21

| Mục | Nội dung |
|---|---|
| Môi trường | Nhánh `acvx-g1-g2-resume`, tạo từ `next-1.6.0` @ `5556ba0` (= tag `v1.6.3` `827bebe` + 1 commit trạng thái). `package.json` 1.6.3, không đổi. Windows 11 Pro 10.0.26300 (win32 x64), Node v24.19.0, npm 11.17.0 (`engines` ≥ 22.16). CLI giả trong test, không dùng CLI thật, tài khoản thật hay dữ liệu `~/.acm` thật. Chưa commit, chưa push. |
| Phát hiện | Xem bảng "Phát hiện" bên dưới (F1–F7). |
| Thay đổi | `src/step-ledger.mjs` (mới), `src/web/recover.mjs`, `src/orchestrator.mjs`, `src/team.mjs`, `src/web/server.mjs`, `src/team-copies.mjs`, UI `src/web/public/{app,team-copies,catalog,server-text}.js` + bản sao `remote/public/{catalog,server-text}.js`. Test: `test/safe-resume.test.mjs` (mới, 16 test), cập nhật `test/crash-points.test.mjs`, `test/resume.test.mjs`, `test/switches.test.mjs`. |
| Kiểm chứng | Baseline `npm test`: 638 test, 632 đạt, 0 lỗi, 6 skip (Windows), 84 s. Sau sửa: 654 test, 648 đạt, 0 lỗi, 6 skip (giống baseline), 91 s. `test/safe-resume.test.mjs` trước sửa: 15 test, 2 đạt, 13 lỗi; sau sửa: 16/16 đạt, chạy lặp 3 lần + 1 lần trong bộ đầy đủ (R05 lặp 20 vòng mỗi lần). `git diff --check`: sạch. |
| Phạm vi chưa xác minh | macOS/Linux và Node 22.16 (chỉ chạy Windows + Node 24; CI `test.yml` sẽ phủ khi mở PR). CLI thật (Claude/Codex/Gemini/agy/zcli) — chỉ có CLI giả và `toolTracker` thật của runner. UI desktop sau restart chưa kiểm tra bằng mắt; giao diện điện thoại (remote) không hiển thị thẻ "Tiếp tục". |
| Quay lui | `git checkout next-1.6.0 -- src test remote` rồi `git clean` 2 file mới (hoặc bỏ nhánh). Đã thử: dữ liệu do bản mới ghi (`interrupted.ask/steps/why`, bản sao Team `why: "uncertain"`) được bản 1.6.3 đọc bình thường; bản cũ không tự chạy lại lượt có `ask`, nút "Tiếp tục" vẫn chạy (chỉ không liệt kê tên bước). Không có migration schema. |
| Kết luận | **G1: Đạt** (baseline, ca tái hiện lặp lại được, phân loại từng đường). **G2: Đạt cho các ca áp dụng R01–R12 với CLI giả**, xem ma trận (T1, T4 đã xử lý ở lượt 2). Đề nghị review trước G3. |

### Phát hiện

| ID | Tình trạng trước sửa | File / hàm | Bằng chứng trước sửa |
|---|---|---|---|
| F1 | Failover chat khi hết quota/mất đăng nhập: tài khoản sau **không được biết** bước nào đã chạy xong, chỉ nhận câu chung "kiểm tra phần đã làm dở" → có thể chạy lại (vd. `npm publish`) | `orchestrator.mjs` `sendMessageOnce`, `buildPrompt` | R03 chat: bộ đếm = 2 |
| F2 | Failover chat/Team vẫn chuyển tài khoản khi bước có tác động **chưa có kết quả** | `orchestrator.mjs` `sendMessageOnce`; `team.mjs` `runAgent` | R03 chat (bước mở): 2 lần gọi CLI; R04: worktree bị xoá |
| F3 | Một file `<chat>.run` hỏng làm `recoverInterrupted` ném lỗi → **mọi chat** sau nó không được phục hồi khi khởi động (server nuốt lỗi) | `web/recover.mjs` `whyAsk`/`recoverInterrupted`; `web/server.mjs` khởi động | R07, và R12/R06-off đỏ dây chuyền |
| F4 | Không ghi được bản ghi bước (đĩa đầy/khoá) → bản ghi cũ "không có bước mở" còn nguyên → **tự chạy lại** | `web/recover.mjs` `followRun` | R10: `ask = 'step'` không phải `'unknown'`, phiên bản chạy mô phỏng tự resume |
| F5 | `pendingTurn` của ACVX cũ (không có `turn`) được tự chạy lại dù không có dấu vết | `web/recover.mjs` `whyAsk` | R07 legacy tự resume |
| F6 | Bấm Stop đúng lúc chuyển tài khoản: vẫn gọi CLI ở tài khoản sau | `orchestrator.mjs` `sendMessageOnce` | R06: 3 lần gọi CLI |
| F7 | Runner thật đóng mọi bước đang mở bằng `tool-end` status `stopped`/`unknown` khi CLI kết thúc (`tool-events.mjs` `finish`) — logic nào coi mọi `tool-end` là "có kết quả" sẽ sai | `tool-events.mjs`, `step-ledger.mjs` | Phát hiện khi đọc mã; khoá bằng test dùng `toolTracker` thật |

Đã có từ trước (không làm lại): R01 tự tiếp tục một lần/24 h; R02 chat khi ACVX bị kill (`ask: 'step'`); Team sau restart (`ask: 'team'`); R05/R08 chỉ một bên nhận quyền tiếp tục (kiểm `running` đồng bộ — xác nhận lại 5/5 trên mã 1.6.3); R06 Stop/chờ duyệt/tắt tự chạy/quá 24 h; R09 ngân sách (`test/team-spending.test.mjs`); R11 chẩn đoán chỉ chứa số đếm.

### Ma trận nghiệm thu G2

| ID | Kết quả | Test |
|---|---|---|
| R01 | Đạt (có sẵn) | `safe-resume` R01, `crash-points` |
| R02 | Đạt — chat: bộ đếm 1, `ask: step`, thẻ nêu tên bước, lời nhắc tiếp tục liệt kê bước chưa rõ | `safe-resume` R02 ×2 |
| R03 | Đạt — chat + Team: bước đã xong được bàn giao, bộ đếm 1 | `safe-resume` R03 ×4 |
| R04 | Đạt — Team: không giao tài khoản khác, giữ worktree `why: uncertain`, không giao lại ở vòng sửa | `safe-resume` R04 |
| R05 | Đạt (có sẵn), 20 vòng × 4 lần chạy | `safe-resume` R05/R08 |
| R06 | Đạt — thêm chặn Stop khi chuyển tài khoản; tắt tự chạy | `safe-resume` R06 ×2, `crash-points`, `resume` |
| R07 | Đạt — bản ghi cũ/hỏng → `ask: unknown`, các chat khác vẫn phục hồi | `safe-resume` R07 |
| R08 | Đạt (cùng ca R05; quyền duyệt công cụ không đổi) | `safe-resume` R05/R08 |
| R09 | Đạt (có sẵn) | `team-spending` "limits: retries…" |
| R10 | Đạt — lỗi ghi → xoá bản ghi và đánh dấu `pendingTurn.ledgerBroken` trong file chat → `unknown`; duyệt công cụ (thẻ Allow và luật "luôn cho phép") bị từ chối khi không ghi được. Giới hạn: bước không qua duyệt của ACVX (chế độ toàn quyền) vẫn do CLI tự chạy | `safe-resume` R10 ×3 |
| R11 | Đạt — chỉ lưu tên bước, không lưu dòng lệnh; che chuỗi giống khoá trong lời bàn giao | `safe-resume` R02, stepNote |
| R12 | Đạt (có sẵn) | `safe-resume` R12 |

Ca không mô phỏng được: CLI thật mất kết nối giữa chừng (tín hiệu mạng), approval của Codex app-server khi đổi tài khoản, R02/R05 cho Team khi ACVX bị kill (Team luôn `ask: team`).

### Tồn đọng / việc tiếp theo

- ~~T1~~ Đã xử lý (lượt 2): `requestApproval` gọi `run.writable()` trước khi cho bước có tác động chạy; không ghi được → từ chối, báo lý do.
- ~~T2~~ Đã xử lý (1.6.4): `runTeam` ghi `chat.interrupted {ask:'team', why, steps:['t1: Bash'], text: pendingTurn.text}` khi có task `uncertain` (không ghi nếu bạn bấm Dừng). Chat hiện gợi ý kèm tên bước và nút "Tiếp tục lượt bị ngắt"; không tự chạy lại. Tiếp tục = chạy lại cả lượt nhóm, có ghi chú bước nghi ngờ. Test: R03/R04 trong `safe-resume` (kiểm ngược trên `team.mjs` cũ: đỏ).
- ~~T3~~ Đã xử lý (1.6.4): điện thoại có quyền điều khiển nhận `interrupted {at, ask, steps}` (không kèm nội dung tin) và lệnh mới `resume` (cùng đường với nút trên PC, kiểm tra chat không chạy và còn lượt bị ngắt). Trang điện thoại hiện ô lý do + nút "Tiếp tục lượt bị ngắt". Điện thoại chỉ xem không thấy và không gọi được. Thêm bản dịch còn thiếu "Bị ngắt". Test: `remote/remote.test.mjs` (chạy riêng `cd remote && npm test`: 18/18, 2 lần). Chưa xem giao diện điện thoại bằng mắt.
- ~~T4~~ Đã xử lý (lượt 2): ghi lỗi → `onBroken` đánh dấu `pendingTurn.ledgerBroken` trong file chat (file khác). Còn lại: cả hai file cùng không ghi được.
- ~~T5~~ Đã xử lý (sau 1.6.4): công cụ chạy lệnh (shell, Bash, PowerShell…) được xét theo cả dòng lệnh (`readOnlyCommand` trong `src/step-ledger.mjs`). Chỉ coi là chỉ đọc khi mọi phần (tách ở `|`, `&&`, `||`, `;`) là lệnh xem (cat, rg, ls, git status/diff/log…, sed -n, find không -exec/-delete…) và không có chuyển hướng, `$(...)`, backtick, `&`, here-doc, xuống dòng, không bị cắt; `git -c` bị coi là có tác động. Áp dụng cho bản ghi bước (lượt bị cắt khi đang đọc thì tự tiếp tục được) và cho phần từ chối khi không ghi được trạng thái. Test: `test/step-ledger.test.mjs`.
- ~~T6~~ Đã xử lý (sau 1.6.4): job `tested` đầu `desktop.yml` dừng build nếu commit chưa có lần chạy `Tests` thành công (đã thử truy vấn trên dữ liệu thật: `21b9f1b` → 1, `bda6409` → 0). Test: `test/desktop-update.test.mjs`. Chưa chạy workflow thật với job mới.
- **G3 việc đầu tiên**: định nghĩa bản ghi kết quả kiểm chứng (lệnh test/build được phép, mã thoát, phạm vi, thời điểm, hash nội dung) gắn vào checkpoint hiện có (`checkpoint.mjs` `turnChanges`), dựa trên `team-evidence.mjs` `checkWatcher` đã có.

## Lượt 2 (cùng ngày) — T1, T4 và chuẩn bị 1.6.4

- Commit `f7e899b` (G1/G2) đã push lên `origin/acvx-g1-g2-resume`.
- T1, T4 xử lý như trên; thêm 2 test R10. Kiểm ngược: bỏ phần chặn thì thẻ duyệt treo chờ người bấm (test không qua).
- Nâng phiên bản 1.6.4 theo đúng mẫu commit phát hành 1.6.3: `package.json`, `src-tauri/{tauri.conf.json,Cargo.toml,Cargo.lock}`, tin mới trong `src-tauri/src/intro.js` (thêm 1 câu × 10 ngôn ngữ), bài kiểm nâng cấp trong `desktop.yml` chạy từ 1.6.3.
- `npm test`: 656 test, 650 đạt, 0 lỗi, 6 skip (Windows). `git diff --check` sạch.
- **Chưa phát hành.** Còn: CI `Tests` qua pull request (14 job), chạy `desktop.yml` (build + kiểm nâng cấp từ 1.6.3, 12 job), review độc lập, rồi mới tag `v1.6.4`, ký/công chứng, `latest.json`. Không có `gh` trên máy này nên các bước GitHub do chủ dự án bấm.
- Ghi chú phát hành cần nêu: failover dừng khi bước chưa có kết quả; lượt dở của bản ACVX rất cũ phải xác nhận; bước bị từ chối khi không ghi được trạng thái; chưa thử CLI thật, macOS/Linux tại máy.

### Quan sát ngoài phạm vi: checklist đứng ở 0/4 dù lượt "Xong"

Claude Code 2.1.336 không còn `TodoWrite`, nên ACVX yêu cầu agent tự gửi khối `acm-plan` và gửi lại mỗi khi đổi bước (`src/plan.mjs` `PLAN_NOTE`; `NATIVE_TODOS` chỉ còn codex, gemini). Ở chat fsel_game, agent gửi khối một lần ở đầu lượt rồi không gửi lại, nên thẻ giữ trạng thái đầu và ACVX hiện ghi chú "Đây là lần cập nhật cuối của agent…". Lượt không bị lỗi (xong sau 12 phút, đổi 5 tệp). **Đã sửa trong 1.6.4:** kiểm 8 phiên Claude gần nhất (desktop, cli, sdk-cli 2.1.321–2.1.336) thì không phiên nào gọi `TaskCreate`/`TaskUpdate`, nên không thêm đường đọc này (chưa có dữ liệu thật để kiểm). Thay vào đó: lượt kết thúc mà còn bước chưa đánh dấu xong thì trên máy tính lẫn điện thoại, các bước đó hiện là "chưa rõ" (ô viền chấm, chữ nhạt, đọc màn hình: "chưa rõ:"), tiêu đề thêm "· chưa cập nhật". ACVX không tự đánh dấu xong thay agent. Test: `live-cards` (2 test mới; kiểm ngược trên `app.js` cũ thì đỏ). `npm test`: 658 test, 652 đạt, 0 lỗi, 6 skip.

## Lượt 3 — T2, T3 vào 1.6.4

- `npm test`: 658 test, 652 đạt, 0 lỗi, 6 skip. `remote` (chạy riêng): 18/18 ×2. `git diff --check` sạch.
- `remote/remote.test.mjs` không nằm trong `npm test` gốc nhưng CI `Tests` có job `remote` riêng chạy nó.
- Còn mở: T5 (phân loại chỉ đọc theo tên công cụ), T6 (`desktop.yml`), phần dư T4 (cả hai file cùng không ghi được), chế độ toàn quyền không qua duyệt của ACVX.

## Đã phát hành 1.6.4 (2026-12-21)

Theo yêu cầu của chủ dự án: các commit được đặt lên `main` (push thẳng, tài khoản chủ dự án vượt luật PR), tag `v1.6.4` tại `21b9f1b`. CI lần đầu đỏ ở test điện thoại mới (`resume` đầu tiên không có trả lời khi lượt từ hàng chờ còn đang kết thúc), đã sửa thứ tự chờ trong test; nguyên nhân gốc phía desktop (khung tin bị bỏ khi đang xử lý khung trước, hoặc mã thử thách lệch) chưa xác định chắc — theo dõi nếu lặp lại. Xem `docs/acvx-roadmap-status.vi.md` cho số run.

## Sau 1.6.4 — T5, T6

- `npm test`: 662 test, 656 đạt, 0 lỗi, 6 skip. `remote` 18/18. `git diff --check` sạch.
- Còn mở: phần dư T4 (file chat và `.run` cùng không ghi được), chế độ toàn quyền không qua duyệt của ACVX.
- Test điện thoại không có trả lời trên CI: đã tìm ra nguyên nhân gốc. Tái hiện trong Docker Linux (Node 24) được 3/6 lần; log cho thấy relay cắt phía điện thoại vì gửi 17 khung trong 1 giây (giới hạn 16). Máy CI nhanh nên test gửi dồn. App điện thoại thật gửi theo nhịp 300 ms nên không bị. Đã sửa test: giãn tối thiểu 80 ms giữa các khung; Docker Linux 10/10 đạt, Windows 18/18.
