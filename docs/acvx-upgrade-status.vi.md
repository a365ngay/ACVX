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
- ~~T4~~ Đã xử lý (lượt 2): ghi lỗi → `onBroken` đánh dấu `pendingTurn.ledgerBroken` trong file chat (file khác). Phần còn lại (cả hai file cùng không ghi được): đã xử lý ở 2.0.0, dấu được giữ trong bộ nhớ và ghi ngay khi ghi được.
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

## 1.6.5 — checklist đứng yên, bước chỉ đọc (T5), chốt chặn phát hành (T6)

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24, Claude Code 2.1.336; CI `Tests` 14 job (Windows, macOS, Ubuntu; Node 22.16 và 24) |
| Phát hiện | 20 lượt Claude thật có checklist (tới 85 thao tác): agent gửi danh sách lúc đầu và nhiều nhất một lần lúc cuối, không gửi giữa chừng. ACVX không đánh rơi khối nào. Khi rà lại T5: hàm phân loại đọc dòng lệnh **đã rút gọn để hiển thị** (một dòng, cắt ở 100–200 ký tự), nên `cat a` + xuống dòng + `rm b` bị coi là chỉ đọc, và `npm test … \| tail` bị cắt trước dấu `\|` thì bị coi là test đạt |
| Thay đổi | Hook `PostToolUse` nhắc agent gửi lại checklist mỗi 5 thao tác (`src/plan.mjs` `planWatch`, `src/runners.mjs`); thẻ checklist tự đếm "đã chạy thêm N thao tác", không phụ thuộc agent. Lệnh được xét trên nguyên văn ngay tại runner (`tool-events.mjs` gửi kèm `look` và `check`); không có nguyên văn thì không coi là chỉ đọc. Luật chỉ đọc chặt hơn (khối lệnh PowerShell, `sed` ghi file, `awk -f`, `rg --pre`, tuỳ chọn git chạy chương trình…). Đếm số test từ kết quả in ra (`test-counts.mjs`): không có test nào chạy thì không tính là đạt, có test bị bỏ qua thì là một phần |
| Kiểm chứng | `npm test`: 668 test, 662 đạt, 0 lỗi, 6 skip; điện thoại 18/18. Claude thật (Opus, bài làm từng bước): có nhắc 4/4 lượt cập nhật giữa chừng, không nhắc 3/4 và 1/4 đứng yên suốt 28 thao tác. Mẫu nhỏ, chỉ cho thấy hướng |
| Chưa xác minh | Khi Opus gọi nhiều công cụ cùng lúc, checklist vẫn không được cập nhật giữa lượt (2/2 có nhắc, 2/2 không nhắc); chỉ bộ đếm thao tác nhúc nhích. Antigravity và ZCode không có hook, chỉ có bộ đếm |
| Quay lui | Tắt "thẻ kế hoạch" (`ui.planCards: false`) là tắt cả hook; hoặc cài lại 1.6.4 (không đổi định dạng dữ liệu) |
| Kết luận | Đạt |

## 1.6.6 — G3: kiểm chứng kết quả bằng lệnh test/build thật

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24. Runner giả trong test; giao diện xem trên trang thật với `ACM_HOME` tách riêng |
| Phát hiện | Nhóm agent đã có bằng chứng test (`team-evidence.mjs`), chat một agent thì chưa: thẻ thay đổi không nói gì về việc đã kiểm hay chưa |
| Thay đổi | Xem dưới |
| Kiểm chứng | `npm test`: 680 test, 674 đạt, 0 lỗi, 6 skip; điện thoại 18/18; xem bằng mắt trên trang (máy tính và khổ 375 px): đặt lệnh, chạy, tự chạy sau lượt, sửa tay một file |
| Chưa xác minh | Chưa chạy với CLI thật; thẻ trên điện thoại chỉ kiểm bằng test, chưa xem bằng mắt |
| Quay lui | Bỏ lệnh kiểm tra của dự án là tắt phần chủ động. Bản 1.6.5 đọc được dữ liệu 1.6.6: trường mới `checks` trong checkpoint và `check` trong `projects.json` bị bỏ qua |
| Kết luận | Đạt các tiêu chí của G3 |

Hai nguồn bằng chứng, không bao giờ là lời agent nói:

1. **Test/build agent tự chạy** trong lượt, theo dõi bằng `checkWatcher`.
2. **Lệnh kiểm tra của dự án** do bạn đặt (thẻ thay đổi hoặc bảng cài đặt chat). ACVX chạy khi bạn bấm "Kiểm chứng", hoặc tự chạy sau mỗi lượt nếu bạn bật. ACVX chỉ gợi ý lệnh đọc từ `package.json`, `go.mod`…, không tự đặt và không tự chạy lệnh nào bạn chưa lưu.

Mỗi lần chạy lưu cùng chat: lệnh (che chuỗi giống khoá), mã thoát, phạm vi (`wide`), thời điểm, thời gian chạy, số test, và mã snapshot của nội dung đã kiểm. Phần in ra chỉ giữ trong bộ nhớ.

| Tiêu chí G3 | Cách đáp ứng | Test (`test/verify.test.mjs`) |
|---|---|---|
| Phân biệt đạt / một phần / chưa kiểm chứng / thất bại | `judgeRun`, `verdict` | "passed, partly passed, unverified and failed…", "the project's own check is the last word…" |
| Sửa file sau test làm kết quả cũ hết hiệu lực | So snapshot lúc kiểm với thư mục hiện tại: khi mở chat, khi quay lại cửa sổ, và khi có lượt mới; file do lệnh shell đổi cũng tính | "the tests an agent ran are kept…", "the project's check runs on the newest change…" |
| Quá giờ hoặc test bị bỏ qua không tính là đạt | Quá giờ, bị dừng, không khởi động được, 0 test → chưa kiểm chứng; có test bị bỏ qua → một phần | "a run tells how it ended…", `test-counts.test.mjs` |

Giới hạn đã biết: file bị `.gitignore` bỏ qua (và `dist/`, `node_modules/`, `*.log`…) không nằm trong snapshot nên đổi chúng không làm kết quả hết hiệu lực. Lệnh kiểm tra ghi đè lên file được theo dõi thì kết quả là "chưa kiểm chứng: tệp thay đổi trong lúc kiểm tra". Với công cụ test mà ACVX không đọc được số lượng, kết quả dựa vào mã thoát.

## 1.6.7 — G4: đo và giảm token ACVX thêm vào

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24. Runner giả; chưa chạy tài khoản thật cho mốc này |
| Phát hiện | Mỗi tin đều mang đủ các ghi chú của ACVX, kể cả khi phiên của agent đã có sẵn, dự án không có giao diện, hoặc tin chỉ là một câu hỏi. Không có chỗ nào cho biết phần ACVX thêm tốn bao nhiêu |
| Thay đổi | `src/notes.mjs` chọn ghi chú theo tin: ghi chú xem trước chỉ khi dự án có giao diện hoặc tin nói tới hình ảnh; ghi chú checklist không đi kèm câu hỏi một dòng, dịch, tóm tắt; agent đã được dặn thì chỉ nhắc một dòng, dặn lại đủ sau 6 tin, khi đổi cài đặt, khi phiên mới và ngay sau khi phiên bị nén. Mỗi câu trả lời lưu `added` (ghi chú, nhắc checklist, bàn giao, bài học); Báo cáo có bảng "Token ACVX thêm vào mỗi lượt" theo loại lượt |
| Giữ nguyên | Quyền duyệt, quy tắc dự án, ghi chú trình duyệt, chế độ "Bình thường" (gửi đủ như cũ). Câu nhắc checklist ở các tin sau giữ đúng lời của 1.6.6, vì bản ngắn hơn từng làm agent bỏ checklist (0/15 so với 7/16 lượt) |
| Kiểm chứng | `npm test`: 688 test, 682 đạt, 0 lỗi, 6 skip |
| Chưa xác minh | **Chưa so sánh thật** cùng model, task, snapshot và ngân sách, nên chưa biết tỷ lệ hoàn thành có giữ nguyên hay không. Cần chủ dự án duyệt ngân sách |
| Quay lui | Chọn "Bình thường" ở Ngữ cảnh & chi phí là gửi đủ ghi chú như trước; hoặc cài lại 1.6.6 (trường `told`, `added` bị bỏ qua) |
| Kết luận | Đạt mục tiêu giảm 25 % **theo ước tính**; tiêu chí so sánh thật còn mở |

Token ghi chú cộng dồn cho cả chat. Đây là **ước tính từ độ dài văn bản**, không phải số CLI báo (cách ước tính khớp với một lần đo thật: 2.100 ký tự ≈ 1.090 token):

| Số tin trong chat | 1.6.6 | 1.6.7, dự án không có giao diện | 1.6.7, dự án có giao diện |
|---|---|---|---|
| 1 | 567 | 443 (−22 %) | 567 (0 %) |
| 3 | 1.067 | 665 (−38 %) | 805 (−25 %) |
| 7 | 2.067 | 1.214 (−41 %) | 1.412 (−32 %) |
| 20 | 5.317 | 2.867 (−46 %) | 3.221 (−39 %) |

Phần ghi chú chỉ là một phần nhỏ của token một lượt, nên mức giảm này không đồng nghĩa tổng token hay chi phí giảm 25 %.

## 1.7.0 — bốn loại bộ nhớ, tách riêng

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24. Agent giả; giao diện xem trên trang thật với `ACM_HOME` tách riêng, khổ rộng và 375 px |
| Phát hiện | Kho học đã tách theo dự án và "mọi dự án", chat đã có danh sách ràng buộc, nhóm agent đã có kinh nghiệm theo dự án. Thiếu: tự viết điều cần nhớ, xem theo từng loại, và dùng được khi chế độ học đang tắt |
| Thay đổi | Ghi điều cần nhớ cho "mọi dự án" hoặc "chỉ dự án này" (tối đa 20 điều mỗi nơi, 300 ký tự mỗi điều, từ chối chuỗi giống khoá bí mật). Gửi cho mọi tài khoản và mọi vai trong nhóm agent, một lần mỗi phiên, gửi lại khi thay đổi và báo khi không còn điều nào. Trang Tự học xếp theo bốn loại: về bạn, của dự án, của chat, kinh nghiệm nhóm agent. Mục nào cũng có nguồn, tạm tắt, sửa (đổi cả phạm vi) và xoá; quy tắc có sẵn thì "Viết lại" thành lời của bạn. Câu trả lời ghi lại bộ nhớ nào đã gửi |
| Không đổi | Không đổi schema SQLite. Không cấp thêm quyền; tin nhắn hiện tại và quy tắc trong dự án được ưu tiên hơn |
| Kiểm chứng | `npm test`: 697 test, 691 đạt, 0 lỗi, 6 skip. `test/own-memory.test.mjs`: hai repo không nhận nhầm quy tắc của nhau, sửa, đổi phạm vi, xoá, bị dừng giữa chừng, nhóm agent. Chạy mã 1.6.6 thật trên kho do 1.7.0 ghi: đọc được, thao tác được, quay lại 1.7.0 vẫn đủ dữ liệu |
| Chưa xác minh | Chưa thử với CLI thật agent có làm theo bộ nhớ hay không. Dự án được nhận theo đường dẫn: đổi chỗ thư mục thì quy tắc không theo, đặt repo khác vào đúng đường dẫn cũ thì repo đó nhận quy tắc cũ; thư mục con là dự án khác |
| Quay lui | Cài lại 1.6.7 hoặc cũ hơn: điều bạn tự ghi vẫn còn trong kho nhưng không được gửi cho agent |
| Kết luận | Đạt tiêu chí của 1.7.0 |

## 1.7.1 — bài học có giúp ích không

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24. Dữ liệu tổng hợp trong test |
| Phát hiện | Nhóm agent đã có thử đối chứng cho kinh nghiệm của nhóm (`team-experience.mjs`). Bài học dùng trong chat một agent thì chưa đo gì, chỉ đếm số lượt có gợi ý |
| Thay đổi | Ô "Đo bài học có ích không" ở trang Tự học, **mặc định tắt**. Khi bật, mỗi chat bỏ ngẫu nhiên khoảng một nửa bài học được suy ra, cố định cho cả chat vì phiên của agent nhớ điều đã được dặn. Mỗi bài học có bảng hai phía: số chat, phải nhắc lại, có chỉnh lại, có hoàn tác, kiểm tra hỏng, token mới mỗi lượt. Kết luận chỉ xét ở 40, 80 và 120 chat, dùng lại phép thử của nhóm agent; trước đó ghi rõ "Chưa đủ dữ liệu" |
| Giữ nguyên | Lời dặn thẳng và điều bạn tự ghi không bao giờ bị bỏ ra. Không tự bật, không tự tắt bài học nào |
| Kiểm chứng | `npm test`: 702 test, 696 đạt, 0 lỗi, 6 skip. `test/lesson-compare.test.mjs` |
| Chưa xác minh | **Chưa có số liệu thật**, nên chưa thể nói bài học có giúp ích hay không; chế độ học vẫn là tuỳ chọn. "Phải nhắc lại" dựa vào bộ nhận diện lời dặn ngắn nên bỏ sót cách nói khác. Chat một lượt không cho biết nhiều |
| Quay lui | Bỏ chọn ô đo. Bản 1.6.x đọc được kho (hai bảng mới bị bỏ qua) |
| Kết luận | Đạt phần công cụ đo; kết luận về hiệu quả phải chờ dữ liệu |

## 1.7.2 — gợi ý agent có lý do

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24. Dữ liệu tổng hợp; giao diện xem trên trang thật với `ACM_HOME` tách riêng |
| Phát hiện | ACVX chọn tài khoản theo thứ tự ưu tiên và quota. Kết quả kiểm tra của từng lượt đã được lưu từ 1.6.6 nhưng chưa dùng để so các agent |
| Thay đổi | Mở menu agent sẽ thấy hàng "Gợi ý: dùng X thay Y" khi có lý do rõ, xếp theo: (1) Y không dùng được trình duyệt của chat hoặc không hỏi trước được; (2) trong dự án này, thay đổi của X qua được kiểm tra nhiều hơn; (3) Y đã dùng từ 80% quota và X còn dư hơn ít nhất 30 điểm; (4) lượt sửa file của X rẻ hơn ít nhất 40% theo số CLI báo. Khác nền tảng thì ghi rõ agent mới chỉ nhận bản tóm tắt |
| Giới hạn đặt ra | Cần ít nhất 8 kết quả mỗi bên và chênh lệch vượt mức ngẫu nhiên. Thay đổi chưa được kiểm tra không tính là thành công. Không bao giờ tự chuyển. Không gợi ý khi bạn đã tự chọn agent. Chỉ nêu tài khoản đang bật, còn quota, nằm trong danh sách của dự án và đúng quy định đổi nền tảng |
| Kiểm chứng | `npm test`: 711 test, 705 đạt, 0 lỗi, 6 skip; điện thoại 18/18. `test/suggest.test.mjs` |
| Chưa xác minh | Việc giao cho mỗi agent có thể khó dễ khác nhau, nên tỉ lệ là quan sát, không phải thí nghiệm. Codex không báo chi phí nên không so được chi phí với Codex. Chưa có trên trang điện thoại |
| Quay lui | Không lưu dữ liệu mới, cài lại bản cũ là xong |
| Kết luận | Đạt tiêu chí của 1.7.2 |

## 1.8.0 — nhóm agent: không ghi đè âm thầm, giữ phần việc dở

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24, git thật, agent giả |
| Phát hiện | (1) Khi mỗi task có bản sao riêng, thay đổi trùng chỗ đã không bị ghi đè (bản vá không khớp thì giữ bản sao). (2) Khi các task chạy chung thư mục (mặc định, dự án không dùng git, hoặc vòng sửa), hai worker có thể ghi đè nhau mà không ai biết: planner được dặn chia file khác nhau nhưng không có gì kiểm tra. (3) Task lỗi hoặc bị dừng thì bản sao bị xoá, mất phần việc dở |
| Thay đổi | Hai task mà kế hoạch ghi cùng tệp thì chạy nối tiếp. ACVX theo dõi các bước sửa file: nếu hai task vẫn cùng sửa một tệp trong lúc chạy song song thì báo ngay, nhắc agent review mở tệp đó kiểm tra phần của mọi task, và ghi vào bản tổng kết. Task lỗi hoặc bị dừng: phần đã đổi được giữ thành bản vá, không giữ cả bản sao nên không tốn đĩa. Trang Nhóm agent có nút "Đưa vào dự án": tệp nào khớp thì đưa trọn, tệp dự án đã đổi ở cùng chỗ thì nêu tên và để nguyên; hoàn tác được trong chat gốc |
| Kiểm chứng | `npm test`: 723 test, 717 đạt, 0 lỗi, 6 skip. `test/team-files.test.mjs` (12 bài): cùng tệp chạy nối tiếp, cùng sửa thì báo, trùng chỗ không ghi đè, bấm Dừng vẫn giữ phần dở, tệp nhị phân và CRLF giữ nguyên byte, đưa vào rồi hoàn tác qua trang |
| Chưa xác minh | Trong thư mục dùng chung, tệp bị đổi bởi lệnh (script, trình định dạng) không nêu tên nên không phát hiện được; dùng bản sao riêng cho từng task thì có. Chưa chạy với CLI thật |
| Quay lui | Bản 1.7.x vẫn liệt kê được bản vá còn giữ nhưng ghi "thư mục không còn" và nút xoá của bản cũ sẽ bỏ luôn bản vá: hãy đưa vào dự án hoặc chép `worktrees/*.patch` trước khi quay lui |
| Kết luận | Đạt phần Team của 1.8.x |

> **1.8.1, 1.9.0 và 1.9.1 không phát hành riêng.** Ngày 2026-12-22 chủ dự án chọn gộp mọi phần đã xong vào một bản 2.0.0, vì mỗi bản phải chờ máy Mac của GitHub nhiều giờ. Người dùng đi thẳng từ 1.8.0 lên 2.0.0. Các mục dưới đây giữ số của mốc trong kế hoạch.

## 1.8.1 — bảng việc nhiều dự án, hàng chờ duyệt, cảnh báo hai chat cùng sửa

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24, agent giả, trang chạy trên dữ liệu giả |
| Phát hiện | (1) Muốn biết chat nào đang chờ duyệt phải mở từng chat; lượt do lịch hẹn chạy xin quyền mà không ai thấy. (2) Hai chat chạy cùng thư mục chỉ bị khoá hoàn tác, không ai được báo là chúng vừa sửa cùng một tệp; hai chat ở thư mục cha và con thì không có dấu hiệu nào |
| Thay đổi | Nút "Bảng việc" ở thanh bên kèm số việc đang chờ. Bảng gồm: chờ bạn (xin quyền, câu hỏi của agent, lượt bị ngắt, tin chưa rõ đã nhận, kiểm tra thất bại), đang chạy, vừa xong kèm kết quả kiểm chứng; lọc theo dự án. Duyệt ngay trên bảng bằng đúng thẻ của chat. Hai chat cùng sửa một tệp: cả hai được báo ngay, bảng nêu tên tệp, thẻ thay đổi giữ lại ghi chú |
| Kiểm chứng | `test/board.test.mjs` (7 bài). Trên trang: trả lời thẻ thứ nhất thì nút "Cho phép" của thẻ thứ hai không dời chỗ, tiêu điểm sang thẻ kế tiếp chứ không vào nút; 375 px không tràn ngang. Toàn bộ `npm test` và test trang điện thoại không lỗi |
| Lỗi tìm ra khi kiểm | Ghi chú "cùng sửa" bị mất nếu chat kia xong trước; lần đụng thứ hai của cùng hai chat không được báo. Đã sửa, có bài test riêng |
| Chưa xác minh | Tệp bị đổi bởi lệnh không nêu tên nên không báo được. Trang điện thoại chưa có bảng này (vẫn duyệt theo từng chat). Chưa thử với CLI thật |
| Quay lui | Không đổi dữ liệu cũ. Trường `shared` mới trên mốc thay đổi được bản cũ bỏ qua |
| Kết luận | Đạt mốc 1.8.x |

## 1.9.0 — quy trình dùng lại, mỗi bước một quyền

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24, agent giả, trang chạy trên dữ liệu giả |
| Phát hiện | Việc lặp lại (tìm nguyên nhân, sửa, kiểm tra, xem lại) phải nhắn từng tin và tự đổi quyền của chat giữa các bước; quên đổi lại thì bước "chỉ đọc" chạy với toàn quyền |
| Thay đổi | Quy trình gồm tối đa 12 bước, mỗi bước là một lượt của agent hoặc lệnh kiểm tra của dự án. Mỗi bước agent bắt buộc ghi rõ quyền; bước chạy đúng quyền đó, kể cả khi đổi sang tài khoản khác hoặc chạy bằng nhóm agent, và không sửa cài đặt quyền của chat. Có hai mẫu sẵn (sửa lỗi có kiểm chứng, thêm tính năng), không mẫu nào dùng toàn quyền; bạn tự soạn trong Cài đặt → Nâng cao → Quy trình. Chạy bằng `/flow` hoặc nút ở cột Chat này. Thẻ trên ô nhắn cho biết đang ở bước nào, quyền gì, và cho chạy tiếp, bỏ qua, kết thúc |
| Khi nào dừng chờ | Trước bước bạn đánh dấu chờ; bước lỗi; bạn bấm Dừng; agent hỏi (câu trả lời chạy với quyền của chính bước đó); lệnh kiểm tra chưa đạt hoặc chưa đặt; không ghi lại được thay đổi nên không biết cần kiểm tra gì; ACVX đóng giữa chừng. Bước sau không bao giờ tự chạy tiếp trên những trường hợp này |
| ACVX đóng giữa chừng | Bước đang chạy không tự chạy lại từ đầu. "Chạy tiếp bước này" dùng cơ chế tiếp tục lượt bị ngắt có sẵn, giữ đúng quyền của bước và nêu các thao tác chưa rõ kết quả |
| Sửa hoặc xoá quy trình lúc đang chạy | Lượt đang chạy dùng bản đã chụp lúc bắt đầu, nên quyền của nó không đổi |
| Kiểm chứng | `test/workflow.test.mjs` (12 bài). Toàn bộ `npm test`: 742 test, 736 đạt, 0 lỗi, 6 skip; điện thoại 18/18. Trên trang: chat đặt "Toàn quyền", các bước chạy lần lượt `plan`, `acceptEdits`, `plan`; trả lời câu hỏi, đặt lệnh kiểm tra, kiểm tra thất bại, bỏ qua bước; 375 px không tràn ngang; tiếng Việt và tiếng Anh |
| Lỗi tìm ra khi kiểm | Bạn bấm Dừng một tin của mình xen giữa hai bước thì bước sau vẫn tự chạy. Đã sửa, có bài test riêng |
| Chưa xác minh | "Lên kế hoạch" chặn mạnh hay yếu tuỳ từng CLI, như trong chat thường. Trang điện thoại chưa có thẻ quy trình (vẫn trả lời được câu hỏi). Lịch hẹn chưa gọi được quy trình. Chưa chạy với CLI thật |
| Quay lui | Bản 1.8.x bỏ qua quy trình và không chạy tiếp bước nào. Nếu một bước đang bị ngắt, hãy kết thúc nó trước khi quay lui: bản cũ tiếp tục lượt đó bằng quyền của chat, không phải quyền của bước |
| Kết luận | Đạt phần quy trình của 1.9.x; phần tách module làm ở 1.9.1 |

## 1.9.1 — tách hai tệp lớn nhất

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24 |
| Phát hiện | `src/web/server.mjs` 2.317 dòng và `src/web/public/app.js` 4.371 dòng gom nhiều phần không liên quan |
| Thay đổi | `server.mjs` còn 1.319 dòng: phần nhận yêu cầu của trang tách theo chủ đề thành `api-accounts`, `api-browsers`, `api-teams`, `api-projects`, `api-chat`, và `logins`. Lượt chạy, hàng chờ, phục hồi vẫn ở `server.mjs` vì chúng dùng chung trạng thái và là chỗ dễ mất dữ liệu nhất. `app.js` còn khoảng 2.660 dòng: tách `marks`, `permissions`, `steps`, `project-list`, `accounts`, `settings`. Không thêm framework, không thêm thư viện |
| Hành vi | Không đổi. Mã được chuyển nguyên văn bằng công cụ, rồi so từng dòng trước và sau: ở máy chủ chỉ khác hai dòng (xuất một hàm, gọi lại hàm đếm lịch); ở trang chỉ khác tiền tố `app.` khi gọi sang tệp khác |
| Kiểm chứng | Mọi tên dùng trong 13 tệp đều được khai báo (kiểm bằng cây cú pháp), toàn bộ `npm test` 742 test: 736 đạt, 0 lỗi, 6 skip. Hai test đọc thẳng `app.js` được trỏ sang tệp mới, nội dung kiểm không đổi. Trên trang: mở hết 14 trang Cài đặt, 4 menu của ô nhắn, 3 danh sách bên, nhóm dự án, hộp thêm tài khoản, bảng việc; không có lỗi nào |
| Chưa làm | `team.mjs` (1.060 dòng) và `runners.mjs` (1.295 dòng) giữ nguyên: phần chạy CLI thật chưa kiểm được bằng test nên chưa nên chuyển |
| Quay lui | Không đổi dữ liệu |
| Kết luận | Đạt mốc 1.9.x |

## 2.0.0 — không làm mất dữ liệu, ma trận đã thử

Ma trận hệ điều hành và phiên bản CLI, kèm những gì chưa thử: [acvx-support-matrix.vi.md](acvx-support-matrix.vi.md).

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24; Windows Server 2025, macOS 26.7, Ubuntu 24.04 của GitHub cho kiểm CLI và bộ cài |
| Phát hiện 1 | Ổ đĩa đầy hoặc tệp bị khoá đúng lúc lượt kết thúc: câu hỏi và câu trả lời của lượt đó mất. Tái hiện được bằng test trước khi sửa |
| Phát hiện 2 | Mất điện để lại một tệp chat rỗng hoặc toàn số 0: danh sách chat và phần phục hồi lúc khởi động hỏng theo. `acm.json` hỏng thì ACVX không mở được; `state.json` hỏng thì không mở được chat nào |
| Phát hiện 3 | Windows cấp lại số tiến trình sau khoảng 5 giây (đo 331 trên 2.166 lần trong 25 giây). Phần dọn dẹp của ba tệp test dùng số cũ nên đã tắt nhầm tệp test khác; đây là nguyên nhân của các lần test Windows chết không rõ lý do. Mã thật có một chỗ cùng rủi ro (dừng Codex khi máy rất chậm), đã chặn |
| Thay đổi | Lượt không ghi được giữ trong bộ nhớ, hiện ra và ghi lại mỗi 3 giây và khi thoát; lượt không thể ghi lại thì không bắt đầu, chữ quay về ô soạn; có nội dung chưa ghi thì không cài bản cập nhật. Dữ liệu được ghi chắc xuống đĩa trước khi thay tệp cũ. Cấu hình, chat, dự án, thư viện giữ một bản sao tốt gần nhất (`.bak`). Tệp cấu hình hỏng được giữ lại thành `.damaged`; hỏng cả bản sao thì ACVX báo lỗi chứ không tạo cấu hình trắng. Chỉ mục lịch sử hỏng thì dựng lại |
| Kiểm chứng | Toàn bộ `npm test` 755 test: 749 đạt, 0 lỗi, 6 skip; trang điện thoại 18/18. Trong một lần chạy trước đó, bài 150 lượt có lỗi xen vào quá ngưỡng 85 giây vì máy này đọc ghi đĩa chậm (chạy riêng: 28 đến 30 giây ở 2.0, 25 đến 30 giây ở 1.9.1; GitHub 3 đến 14 giây), nên ngưỡng chống treo của riêng test này được nới thành 240 giây. Nâng cấp rồi quay về với 19 bản từ 1.4.14 đến 1.9.1: đạt cả 19. 170 lần tắt đột ngột trong 3 máy chủ thử, 2.964 tin đã nhận: không mất tin nào, không giao việc nào hai lần. Chạy 30 phút, 3 chat song song: 3.535 lượt, 459 lần dừng, 553 tin chờ, 320 lần trang bị đóng giữa lượt; mỗi câu trả lời có đúng một lần; bộ nhớ dùng tăng 1,1 MB, tổng bộ nhớ của tiến trình giữ quanh 250 MB. Làm hỏng lần lượt từng tệp dữ liệu, 22 ca: đều mở, gửi và tạo chat được. Tham số và giao thức của Claude Code, Codex, Gemini (bản đã thử và bản mới nhất) trên ba hệ: đạt. Tài khoản thật trên Windows 11, được chủ dự án cho phép, 33 lượt mỗi CLI: Claude Code 2.1.336 đạt 24/24; Codex 0.177.1 đạt 23/24, ca `outside` chưa rõ vì Codex tự dừng, không thử ghi |
| Chưa xác minh | Tính năng mới từ 1.7 (bộ nhớ, gợi ý agent, nhóm agent, quy trình) với tài khoản thật; Gemini thật, ZCode, CLI thật trên macOS và Linux; ngủ rồi thức; trình đọc màn hình; cài tay trên máy Mac thật. Mất điện thật chưa thử, chỉ dựng lại tệp hỏng mà nó để lại. Chưa đo lại soak 8 giờ, lần này chạy 30 phút |
| Quay lui | Bản cũ đọc được toàn bộ dữ liệu và bỏ qua các tệp `.bak`. Nếu một quy trình đang dừng giữa bước, kết thúc nó trước khi quay về bản trước 1.9 |
| Kết luận | Đạt mốc 2.0 trong phạm vi ma trận. Không còn lỗi mất dữ liệu nào đã biết mà chưa sửa; giới hạn còn lại: tệp nội dung của một chat không có bản sao, hỏng cả tệp thì mất phần hiển thị của riêng chat đó |

## 2.0.0, phần gộp thêm — việc cần làm được tích dần, nút xoá ở dòng chat, máy ảo Android

Chủ dự án chọn gộp phần này vào 2.0.0 thay vì làm bản 2.1.0. Những gì đã thử với máy ảo Android ghi ở [acvx-support-matrix.vi.md](acvx-support-matrix.vi.md).

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11, Node 24, Claude Code 2.1.336 với một API giả trên chính máy này (không tài khoản, không quota) |
| Phát hiện 1 | Thẻ "Việc cần làm" của Claude đứng yên ở trạng thái đầu dù nhiều bước đã xong. Từ 2.1.268, Claude Code không còn đưa công cụ danh sách việc của nó cho các model mới, nên ACVX dặn agent viết lại khối `acm-plan` và nhắc lại mỗi 5 thao tác. Đo trên phiên thật: 12 lượt có 39 lần nhắc thì chỉ 1 lần danh sách đổi giữa lượt. Cùng model Opus 5.5, khối chữ đổi giữa lượt ở 8 trên 57 lượt (14%), còn danh sách làm bằng công cụ đổi ở 1.753 trên 2.445 lượt (72%) |
| Phát hiện 2 | Dòng chat có tên dài: nút xoá, và nút "Khôi phục" trong Thùng rác, bị đẩy ra ngoài rồi bị cắt mất. Chat đang chạy thì nút xoá bị bỏ hẳn mà không nói lý do |
| Phát hiện 3 | Review độc lập trước khi phát hành: khi danh sách trên máy ảo Android đổi dòng đúng lúc agent bấm, cú bấm có thể rơi vào nút của dòng khác. ACVX coi mọi giờ, tuổi và phần trăm là tự chạy, nên "Họp 10:00" thành "Họp 14:00" vẫn bị xem là cùng một dòng; tên cách nút hai dòng chữ thì không được so. Cũng ở lần đó: agent gửi dữ liệu lạ cho công cụ tích việc thì Claude không nhận được câu trả lời và phải chờ |
| Thay đổi 1 | Claude được cấp công cụ `update_plan` (`src/plan-tool.mjs`), chính ACVX trả lời qua kênh stdin/stdout đang mở, không thêm tiến trình. Công cụ luôn có sẵn, không hỏi duyệt ở chế độ quyền nào, không hiện thành một thao tác; subagent gọi thì bị từ chối. Lời nhắc mỗi 5 thao tác nay nhắc gọi công cụ. Antigravity và ZCode vẫn viết khối `acm-plan`. ACVX vẫn không tự tích thay agent |
| Thay đổi 2 | Tên chat tự rút gọn bằng dấu "…", nút luôn ở trong dòng. Chat đang chạy có nút xoá mờ; rê chuột hoặc bấm thì ACVX nói phải dừng chat trước |
| Thay đổi 3 | Số thứ tự agent dùng chỉ còn đúng khi cả màn hình vẫn y như danh sách nó đã nhận, so nguyên văn. Chỉ giờ, tuổi, dung lượng, tốc độ và phần trăm được khác, và chỉ khi nhìn lại thấy chúng đang chạy tiếp. Ngoài ra ACVX không bấm, agent nhận danh sách mới. Cùng cách so đó dùng khi bạn duyệt chậm. Công cụ tích việc luôn trả lời, dữ liệu lạ thì báo lỗi |
| Kiểm chứng | Toàn bộ `npm test` 800 test: 791 đạt, 0 lỗi, 9 skip; trang điện thoại 18/18; `tools/ui-check.mjs` 19/19. Ở lần chạy ngay trước đó, một bài về nút Dừng của Codex (`codex-steer`) không đạt khi ba phần chạy cùng lúc; chạy riêng ba lần đều đạt. Claude Code thật với API giả, ở cả bốn chế độ quyền và khi dùng lại tiến trình: danh sách đi 0/3, 1/3, 2/3, 3/3. Subagent chạy nền và không chạy nền đều bị từ chối, danh sách chính giữ nguyên. Nút xoá: `tools/ui-check.mjs` có thêm một mục, và mục này báo lỗi khi trả CSS về như cũ. Sau Thay đổi 3, toàn bộ được chạy lại với cùng con số và không bài nào phải chạy riêng. Dữ liệu do 19 bản cũ ghi, từ 1.4.14 đến 1.9.1, mở được bằng mã mới rồi mở lại được bằng bản cũ (`tools/upgrade-check.mjs`). Tắt đột ngột 58 lần trong một phút: không mất, không lặp tin nào (`tools/kill-soak.mjs`). 96 lượt trong một phút: không chậm dần, không phình bộ nhớ (`tools/server-soak.mjs`). Bộ tệp sẽ nằm trong bản cài chạy được, có đủ công cụ Android và công cụ tích việc |
| Kiểm chứng trên mã đã gộp | Tài khoản thật trên Windows, 33 lượt mỗi CLI: Claude Code 2.1.336 đạt 24/24, Codex 0.177.1 đạt 23/24 và một ca chưa rõ (`outside`: Codex tự từ chối, không thử ghi). Dữ liệu của 19 bản cũ, mở rồi quay về: đạt cả 19. 55 lần tắt đột ngột, 651 tin đã nhận: không mất tin nào, không giao việc nào hai lần. Tệp hỏng 22/22. Mỗi lượt lâu hơn khoảng 0,1 giây vì phải tìm tệp quá lớn trước mỗi lần chụp; dự án 10.000 tệp cũng chỉ thêm chừng đó cho mỗi lần chụp |
| Phát hiện 4 | Bài test "a team cannot use it" gọi Codex cài trên máy, bằng tài khoản thật, mỗi lần chạy một lượt (khoảng 23.700 token) và để lại một phiên trong lịch sử Codex. Nay bài này dùng agent giả; trong mọi máy giả của bộ test, tên `claude`, `codex`, `gemini`, `agy` trỏ tới một lệnh từ chối chạy |
| Chưa xác minh | Chưa có tình huống nào với model thật nhắm vào công cụ này, nên chưa biết model dùng nó đều đến đâu; 72% là số của một công cụ cùng kiểu trong ứng dụng Claude |
| Quay lui | Không đổi dữ liệu: danh sách việc lưu như trước, bản cũ đọc được |

### Đang đọc ở trên thì không bị kéo xuống cuối

Bài kiểm tra cửa sổ trên Windows của 1.8.1 hỏng một lần ("Đọc ở trên trong khi agent viết"). Dựng lại được hai tình huống có thật, có từ bản đầu (2026-12-13), nên các bản trước 2.0.0 đều có:

- Lượt vừa xong, trang đang đọc lại chat thì vòng hỏi 3 giây thấy số tin khác nhau và vẽ lại cả chat, kéo người đọc xuống cuối. Nay vòng hỏi chờ đọc lại xong.
- Có tin mới từ ứng dụng Claude/Codex trong lúc đang đọc ở trên: cũng bị kéo xuống cuối. Nay tin mới nằm bên dưới, đoạn đang đọc đứng yên.

Tìm thêm được khi thử với bộ xử lý chậm đi 4 lần: bấm Tab từ ngoài vào nút "Hiện thêm tin cũ hơn" bị kéo xuống cuối khoảng một nửa số lần, và mở tin cũ sau vài lượt vừa chạy có thể lệch vài tin. Cả hai đã sửa. Mỗi tình huống có bài trong `tools/ui-check.mjs`; phần phím Tab có thêm bài trong `test/stream-paint.test.mjs`. Đã chạy cả bộ 21 bài giao diện hai lần ở tốc độ thường và ba lần ở máy chậm 4 lần (Edge, Windows): đều đạt.

Bài cài đặt trên Mac hỏng vì `tools/desktop-check.mjs` bấm vào toạ độ cố định của nút tạo nhóm, mà nút đó đã xuống thấp 43 px từ khi có mục "Bảng việc" (1.8.1). Đó là lỗi của bài kiểm tra, không phải của ACVX.

### Phần gộp thêm từ nhánh sau 2.0.0

- **Cập nhật CLI từ ACVX** (`src/cli-update.mjs`): Claude Code, Codex và Gemini CLI chỉ tự cập nhật khi mở trong terminal, còn ACVX chạy chúng ngầm nên bản cài cứ cũ dần; Opus 5.6 cần Claude Code 2.1.354 trở lên. Cài đặt nay hiện phiên bản từng CLI kèm nút cập nhật. Chỉ đụng bản cài bằng npm, chỉ khi không có lượt nào chạy; tin gửi trong lúc đó chờ rồi chạy. Bản mới không chạy được hoặc ACVX bị tắt giữa chừng thì bản cũ được đặt lại. Tự cập nhật mặc định tắt.
- **Model cần bản mới hơn** không còn chọn được rồi báo lỗi: ACVX nói cần bản nào và dẫn tới nút cập nhật.
- **Lượt đặt lại của Claude:** Claude chỉ cho ứng dụng của họ đọc, nên thẻ tài khoản dẫn tới claude.ai.
- **Dự án không còn gì** (mất thư mục và mọi phiên) rời khỏi danh sách; tìm kiếm vẫn thấy, thư mục có lại thì dự án có lại. Dự án bạn tự đặt tên, tự thêm hoặc xếp nhóm thì giữ nguyên.
- **Gõ chữ khi thẻ xin phép vừa hiện:** thẻ lấy focus lúc ô soạn còn trống, và chữ gõ ngay sau đó bị mất. Nay chữ đi vào ô soạn; Enter, Space và Tab vẫn thuộc về thẻ.

Một lượt soát độc lập trước khi phát hành tìm ra 8 điểm trong phần cập nhật CLI, đều đã sửa và có bài trong `test/cli-update.test.mjs`: npm bị treo trên Windows không bị dừng nên các lượt sau phải chờ mãi; tệp `package.json` bị cắt dở làm ACVX không mở được; cấu hình tạm không đọc được có thể làm ACVX tắt; ACVX đang thoát vẫn bắt đầu cập nhật; tải không được thì cài đè bản cũ; hai ACVX trên cùng dữ liệu phá việc của nhau; cửa sổ đăng nhập mở giữa lúc đang thay chương trình; và quyền ghi trên Windows chỉ được hỏi chứ không được thử.

Bộ thử trên Linux của GitHub tìm thêm một điểm: Linux và macOS chạy một tệp rỗng như một script thành công, nên CLI bị cắt còn 0 byte vẫn bị coi là dùng được và không được sửa. Nay ACVX xét số phiên bản mà CLI trả lời.

Kiểm chứng trên mã đã gộp: `npm test` 819 test, 810 đạt, 0 lỗi, 9 skip; trang điện thoại 18/18; `tools/ui-check.mjs` 22/22; nâng cấp và quay về từ 19 bản cũ, 45 lần tắt đột ngột và các ca tệp hỏng đều đạt.

Quay lui: dữ liệu không đổi. Tệp `cli-update.json` trong `~/.acm` chỉ có trong lúc cập nhật; bản cũ bỏ qua nó.

### Dọn dung lượng, đổi thư mục dự án, mang lịch sử sang máy khác

Chủ dự án yêu cầu ba phần này ngày 2026-12-22, vào thẳng bản 2.0.0.

| Mục | Nội dung |
|---|---|
| Vì sao đầy ổ | Đo trên máy thật (chỉ đọc): `~/.acm` 52 GB, trong đó kho hoàn tác 49,7 GB. Gần như toàn bộ là bản chép của tệp lớn trong dự án (video, ảnh đĩa, model) mà các bản cũ chép nguyên; tệp còn trong dự án thì bản chép còn mãi. Chat chỉ 23 MB |
| Dọn mỗi ngày | `src/checkpoint-tidy.mjs`, `src/storage.mjs`. Mỗi ngày một lần khi không có lượt nào chạy. Kho được đưa về giới hạn của một lần chụp hôm nay (tệp 50 MB) và 1 GB mỗi dự án; tệp vượt mức còn lại một ghi chú, đúng như tệp quá lớn được ghi từ trước. Mốc quá 30 ngày (7 hoặc 90) bỏ khi giải phóng từ 50 MB. Tên mốc cũ vẫn dẫn tới mốc mới. Có lượt mới thì việc dọn nhường ngay |
| Đo trên bản sao kho thật | 12.209 còn 335 MB, 13.064 còn 1.063 MB, 2.249 còn 633 MB, 429 còn 115 MB. Mọi mốc còn mở được, `git fsck` sạch. Chưa chạy trên kho thật |
| Đổi thư mục | `src/relocate.mjs`, `src/path-map.mjs`. Phần có thể bị từ chối (đổi tên thư mục lịch sử của Claude Code) làm trước, hỏng thì trả lại như cũ. Phiên Codex, Gemini và chỉ mục không bị viết lại: `projects.json` nhớ lần chuyển (`moved`), những gì ghi trước lúc đó thuộc về thư mục mới. Thư mục cũ dùng lại cho dự án khác thì tính riêng |
| Mang sang máy khác | `src/project-pack.mjs`: gói `.acvx/lich-su.acm.tar.gz` trong thư mục dự án, có `.gitignore`. Khi thêm thư mục ở máy kia, ACVX hỏi nhận. Mọi đường dẫn, kể cả các thư mục dự án từng ở, đổi sang thư mục mới. Gói có thể đi kèm mã của người lạ nên chỉ thêm chat và phiên cho đúng dự án đó, không nhận quyền, lịch chạy, tài khoản hay lệnh kiểm tra |
| Thử với CLI thật | Claude Code 2.1.336 và Codex 0.177.1, không đăng nhập, API giả: mở tiếp được phiên cũ từ thư mục mới |
| Thử trên bản sao dữ liệu thật | Bốn dự án (5, 17, 17 và 65 chat; gói 47 đến 337 MB): đổi thư mục hai lần liền rồi mang sang một máy giả. Số chat, số tin, phiên Claude và Codex khớp; chat của dự án khác không đổi; nhận lần hai không thêm gì. Đổi thư mục mất khoảng 1 giây trở xuống |
| Lỗi tìm ra khi thử trên bản sao | (1) Máy kia còn một thư mục ở đường dẫn cũ thì phiên ghi trước khi đổi bị bỏ lại: dự án lớn nhất chỉ nhận 421 trên 1.344 tệp. (2) Windows từ chối đổi tên thư mục khi phần mềm diệt virus đang đọc: nay thử lại trong vài giây. Cả hai đã sửa và có test |
| Lỗi tìm ra khi thử trên Linux | Chuyển từ Windows sang macOS hoặc Linux, chat và phiên trong thư mục con bị ghi vào `/Users/x/Code\shop`, một thư mục không có thật. Lỗi có từ bản 1.8.0 trở về trước, ở cả phần xuất và nhập toàn bộ. Đã sửa và có test; dữ liệu đã nhập bằng bản cũ không tự được sửa |
| Soát độc lập | Hai lượt, 8 rồi 3 điểm, đều đã sửa và có test. Nặng nhất: `D:\a\b` và `D:\a-b` có cùng tên thư mục lịch sử ở Claude Code, nên một gói lạ có thể ghi vào bộ nhớ của dự án kế bên; phiên Codex giả cách viết để nằm vào dự án khác; việc dọn có thể xoá thứ một ACVX thứ hai vừa ghi |
| Kiểm chứng | `npm test` 851 bài. Windows: 842 đạt, 0 lỗi, 9 bỏ qua. Linux (Docker, Node 24): 840 đạt, 0 lỗi, 11 bỏ qua. Giao diện xem trên trình duyệt với dữ liệu giả: cửa sổ 1024×768 và cỡ nhỏ nhất 780×540, tiếng Việt và tiếng Anh |
| Giới hạn | Mốc hoàn tác không đi sang máy khác. Hai dự án trùng tên thư mục lịch sử ở Claude Code thì phiên gốc Claude của dự án nhận sau bị bỏ qua, chat vẫn nhận đủ. `~/.claude` và `~/.codex` không thuộc ACVX nên không được dọn. Phần nhận lịch sử trên macOS và Linux mới qua test, chưa thử với dữ liệu thật |
| Quay lui | Bản cũ mở được dữ liệu. Nó không biết lần đổi thư mục, nên phiên Codex và Gemini cũ có thể hiện lại ở đường dẫn cũ. Tệp đã dọn khỏi kho hoàn tác không lấy lại được |

# Đợt 2.x (kế hoạch 2.0 → 2.3)

Kế hoạch gốc: `ACVX-Implementation-Plan-2.x.vi.md` (thư mục gốc checkout). Bắt đầu 2026-12-22. SHA review `6ee369c`, HEAD lúc bắt đầu `5be3460` (chỉ khác tài liệu, `tools/test-run.mjs`, `tools/stop-bench.mjs`, `desktop/release.py`; không khác gì trong `src/`). Cây làm việc sạch, trừ hai tệp kế hoạch và prompt chưa commit của chủ dự án. Windows 11 Pro 10.0.26300, Node v24.19.0, npm 11.17.0. Repo không có `AGENTS.md`. Không dùng tài khoản AI, CLI thật hay dữ liệu `~/.acm` thật trong đợt này. Chưa commit, chưa push.

## A07 (đầu đợt) — Cách ly kiểm thử — Đạt trên Windows, chờ CI cho macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện | Lần review trước, `npm test` có kết nối tới Anthropic. Nguồn: `test/web.test.mjs` gọi `POST /api/reset` → `recheckQuota` (`src/web/server.mjs`) → `refreshQuotas` → `fetchClaudeQuota` (`src/quota.mjs`) → `api.anthropic.com:443`. Credential là token bịa của sandbox (`tok-a`), không phải của người dùng; không có chi phí. Đây là lần gọi ngoài duy nhất trong 863 test |
| Nguyên nhân | `createAcmServer` không có chỗ để test đưa `fetch` giả vào, nên phần hỏi lại quota dùng `fetch` thật |
| Thay đổi | `tools/test-guard.cjs` (nạp vào mọi tiến trình Node của bộ test qua `NODE_OPTIONS`, kể cả tiến trình con, cháu và worker): từ chối kết nối, tra tên và datagram ra ngoài máy, từ chối cổng của chương trình thật đang chạy trên máy (ACVX 4317, Ollama 11434, adb 5037) và CLI agent thật. `tools/test-env.mjs`: HOME, APPDATA, git, npm, thư mục tạm riêng; bỏ mọi biến có thể chứa credential; proxy bẫy cho chương trình không phải Node. `tools/test-run.mjs` dùng cả hai và báo hỏng nếu có lần gọi ngoài, dù mọi test đều đạt. `test/helpers.mjs` áp dụng cùng thứ đó khi chạy `node --test` trực tiếp. `createAcmServer` nhận `fetchImpl`. CI `test.yml` và `remote` chạy qua `test-run.mjs` |
| Kiểm chứng | `test/isolation.test.mjs` (4 bài). Địa chỉ dùng để thử thuộc RFC 5737 và `.invalid`, bị chặn trước khi gửi. Bộ quan sát độc lập (bảng kết nối TCP của Windows, 118 mẫu trong lúc chạy cả bộ): không có kết nối nào ra ngoài loopback |
| Giới hạn | Chương trình không phải Node chỉ bị chặn qua biến proxy và cấu hình git/npm, không phải ở mức hệ điều hành. Trên macOS, CI cần thư mục Keychains của máy CI nên được nối vào HOME tạm; chưa chạy trên Mac |
| Quay lui | Bỏ thay đổi trong `test.yml` là CI chạy như cũ |

## A01 — Ngăn tự chạy lại thao tác chưa rõ — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Môi trường | SHA gốc `6ee369c`, HEAD `5be3460`, diff chưa commit. Windows 11, Node v24.19.0. Mọi CLI là giả |
| Phát hiện 1 (P0) | `readOnlyCommand` (`src/step-ledger.mjs`) coi 36 trên 48 lệnh có thể ghi là lệnh chỉ đọc, gồm lệnh của reviewer `sed -ne '1p' -e 'w copy.txt' input.txt`. Khi ACVX tắt giữa lệnh đó, lượt được tự chạy tiếp |
| Phát hiện 2 (P0, ngoài nhận định của reviewer) | Nhấn Stop trước khi CLI được mở thì Stop bị mất: Claude, Codex, Codex có duyệt, Gemini, agy và ZCode vẫn được gọi và làm đến hết việc, trong khi giao diện báo đã dừng. Lỗi có trong bản 2.0.0 |
| Phát hiện 3 | Bước kết thúc bằng lỗi sau khi đã ghi một phần được coi là đã xong, nên lượt có thể tự chạy tiếp hoặc chuyển tài khoản |
| Phát hiện 4 | Agent vẫn được gọi khi ACVX không ghi được ý định của lượt xuống đĩa |
| Phát hiện 5 | Biểu thức nhận dạng script `sed` chạy theo cấp số nhân: 26 chữ số mất khoảng 1 giây, dài hơn thì treo ACVX |
| Thay đổi | `src/step-ledger.mjs`: danh sách hẹp các lệnh chỉ đọc; lệnh có tuỳ chọn ghi (`find`, `sed`, `awk`, `sort`, `tree`, `rg`, `file`, `date`, `jq`, `git`) được xét từng từ, có biến, ký tự đại diện hay tuỳ chọn viết tắt thì không nhận. Bước ghi hỏng vẫn là bước chưa rõ cho tới khi agent làm bước tiếp theo, trừ test và build. `src/runners.mjs`: `onStop`, `stoppedFirst`. `src/orchestrator.mjs`: lượt dừng trước lần gọi đầu giữ tin nhắn, lượt sau agent vẫn được nghe. `src/web/server.mjs`, `src/web/recover.mjs`, `src/web/api-chat.mjs`: không ghi được trạng thái thì không gọi agent, báo lỗi 507 và giữ tin nhắn |
| Tác động người dùng | Sau khi ACVX tắt đột ngột sẽ có thêm lần hỏi "chạy tiếp?" với lệnh ACVX không chắc là chỉ đọc. Lượt bị Stop trước khi gọi không còn tốn lượt gọi nào |
| Giới hạn | ACVX chỉ biết những bước CLI báo ra. Biến kiểu `%VAR%` của cmd không được xét riêng; lệnh có nó vẫn phải thuộc danh sách hẹp. Không hứa "đúng một lần" với dịch vụ bên ngoài |
| Quay lui | Dữ liệu không đổi dạng. Bản 2.0.0 đọc được tệp `.run` mới và bỏ qua phần thêm. Quay về là lỗi 1 và 2 trở lại |
| Còn lại | Chạy trên macOS, Linux và Node 22.16. Đề nghị hotfix cho phát hiện 1 và 2 vì ảnh hưởng bản đã phát hành |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A01-01 | `test/step-ledger.test.mjs` | 36/48 lệnh ghi được nhận là đọc | 0/48; lệnh đọc thường vẫn được nhận | 1 | 70 lệnh chạy thật trong Git Bash: 19 lệnh ghi tệp, không lệnh nào bị coi là chỉ đọc | Đạt (Windows) |
| A01-02 | `test/safe-resume.test.mjs` (A01-02, R02–R04) | Tự chạy lại, bộ đếm 2 | Bộ đếm 1, hỏi người dùng, giữ bản sao của nhóm | 1 mỗi ca | Kill giữa bước, hết quota, mất đăng nhập | Đạt |
| A01-03 | `test/safe-resume.test.mjs`, `test/stop-first.test.mjs` | Lỗi sau khi ghi vẫn tự chạy; không ghi được ý định vẫn gọi | Dừng và hỏi; không gọi, giữ tin nhắn | 1 mỗi ca | Lệnh đọc đơn giản vẫn tự tiếp tục | Đạt |
| A01-04 | `test/stop-first.test.mjs`, `test/safe-resume.test.mjs` (R05/R08) | Stop trước khi mở CLI bị bỏ qua ở 6 đường gọi | Không CLI nào được mở | 20 | Tối đa một lần gọi mỗi vòng, quyền không đổi | Đạt |

R01–R12: R01 đến R08, R10, R11 và R12 ở `test/safe-resume.test.mjs`; R09 ở `test/team-spending.test.mjs`. Cả bộ sau A01: 874 bài, 868 đạt, 0 lỗi, 6 bỏ qua.

## A02 — Kho hoàn tác và khoá liên tiến trình — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện 1 (P0) | `storageSettings` coi "không ghi gì" là đồng ý: ACVX 2.0.0 tự dọn mỗi ngày. `tidyStore` xoá nguyên kho của dự án không dùng quá 30 ngày, không hỏi và không xét ngưỡng dung lượng |
| Phát hiện 2 | Chỉ có hàng đợi trong một tiến trình. Hai ACVX trên cùng dữ liệu có thể vừa chụp vừa dọn một kho |
| Phát hiện 3 | ACVX hoặc máy tắt giữa lúc chụp để lại `index.lock` hoặc `refs/acm/latest.lock`: mọi lần chụp sau đều hỏng, không tự hết |
| Phát hiện 4 | Tệp đang bị chương trình khác khoá lúc chụp thì mốc giữ nội dung cũ hơn; hoàn tác lượt sẽ đặt lại bản cũ đó đè lên phần bạn vừa sửa |
| Phát hiện 5 | Hoàn tác bị cắt giữa chừng, làm lại thì các tệp đã trả về bị báo là xung đột |
| Phát hiện 6 | Bị cắt đúng giữa lúc đổi ref và đổi index thì lần chụp sau báo một tệp lớn không ai sửa là đã đổi |
| Thay đổi | `src/store-lock.mjs` (mới): khoá do hệ điều hành giữ cho tiến trình (SQLite trên một tệp rỗng ở `checkpoints/locks/`, ngoài kho), tự nhả khi tiến trình chết. Không bao giờ giành khoá theo thời gian. Người giữ trước chết thì chờ git của nó dừng hẳn rồi mới dùng kho; không biết chắc thì không dọn. `src/checkpoint.mjs`: chụp, hoàn tác, dọn, đổi thư mục đều qua khoá này; dọn dấu khoá git bỏ lại; tệp không đọc được chỉ ghi chú. `src/checkpoint-tidy.mjs`: `previewStore`, giữ nguyên 3 thay đổi mới nhất, so mốc viết lại với mốc cũ trước khi đổi ref, kiểm đủ dữ liệu và chỗ trống trước khi xoá bản cũ. `src/storage.mjs`, `src/web/api-storage.mjs`, `src/web/public/storage.js`: xem trước rồi mới đồng ý; xoá nguyên kho phải đánh dấu từng kho và xác nhận riêng |
| Cấu hình cũ | 2.0.0 chỉ ghi `storage.auto` khi người dùng bấm. Có `true` thì vẫn tự dọn (nhưng không xoá nguyên kho). Không có thì là chưa hỏi: ACVX ghi `auto: false` một lần, để 2.0.0 mở cùng dữ liệu cũng không tự dọn |
| Tác động người dùng | Máy đang nhờ 2.0.0 tự dọn sẽ thôi tự dọn cho tới khi bật lại. Thay đổi mới nhất có tệp lớn thì kho có thể vượt 1 GB; phần vượt được báo |
| Giới hạn | ACVX 2.0.0 chạy song song không biết khoá này. Tệp trên 4 GB trên Windows git không đọc lại được nên không giữ được. Mất điện khi chưa ghi xuống đĩa chỉ được mô phỏng bằng khoá sót lại |
| Quay lui | 2.0.0 mở, hoàn tác và chụp tiếp được trên kho đã dọn (đã thử). 1.8.0 trở về trước không biết tên mốc mới nên không hoàn tác được mốc đã dọn, giống giới hạn của 2.0.0. Trước khi về 2.0.0, kiểm `storage.auto` là `false`; nếu `true`, 2.0.0 sẽ lại xoá nguyên kho lâu không dùng |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A02-01 | `test/storage.test.mjs`, `test/checkpoint-tidy.test.mjs` | Tự xoá kho 5 MB bỏ 60 ngày | Không đổi một byte khi cài mới, cấu hình mơ hồ, xem trước, huỷ | 7 dạng cấu hình | So mã băm từng tệp của kho | Đạt |
| A02-02 | `ACVX_ROUNDS=100 node tools/test-run.mjs test/store-lock.test.mjs` | Không có khoá | Không mất mốc nào, không hai bên cùng lúc | 100 mỗi cặp, thêm 300 lần giành khoá | Chụp/dọn 46 giây, dọn/dọn 27 giây | Đạt |
| A02-03 | Như trên | Khoá sót làm hỏng mọi lần chụp | `git fsck` sạch, hoàn tác khớp mã băm, không khoá nào sót | 51 điểm kill, 16 điểm đầy đĩa, 40 lần chụp bị kill, 30 lần hoàn tác bị kill | Kill trước, trong, sau từng lệnh git của việc dọn | Đạt. Đầy đĩa là lỗi giả ở từng bước, chưa thử trên ổ đầy thật |
| A02-04 | `test/checkpoint-tidy.test.mjs` và kịch bản mở bằng mã `v2.0.0`, `v1.8.0` | 3 thay đổi mới nhất có thể mất tệp lớn | Hoàn tác đủ 3 thay đổi; 2.0.0 đọc được | 1 | 1.8.0 báo thiếu mốc | Đạt với 2.0.0 |

## A03 — Nhập lịch sử và gói dự án — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện 1 (P0) | 2.0.0 giải nén thẳng vào thư mục dữ liệu. Chat trong gói có `updatedAt` mới hơn thì chat trên máy bị thay, kể cả khi nội dung chỉ có ở máy này. Gói đứt giữa chừng để lại chat trống trong ứng dụng (đã dựng lại bằng mã `v2.0.0`) |
| Phát hiện 2 (P0) | Bản sao lưu mang theo quyền `full`, danh sách lệnh được phép và lượt đang dở. Phần quyền đã dựng lại được; phần "tự chạy tiếp sau khi nhập" chỉ đọc thấy trong mã, kịch bản thử không tái hiện |
| Phát hiện 3 | Thư mục đính kèm bị bỏ qua không báo. `.links.json` giữ đường dẫn máy cũ và có thể bị cài sẵn để trỏ ra ngoài dự án |
| Phát hiện 4 | Lỗi checksum gzip sau mục cuối bị bỏ qua. `MEMORY.md` bị thay bằng bản dài hơn |
| Phát hiện 5 | Chat có ngày ở tương lai (đồng hồ máy cũ chạy nhanh) luôn nằm đầu danh sách |
| Thay đổi | `src/take-in.mjs` (mới): đọc cả gói vào thư mục tạm, kiểm đủ, lập kế hoạch, ghi nhật ký rồi mới đổi dữ liệu; bị cắt thì làm tiếp khi mở lại. Chat cùng nội dung thì nối tiếp, khác nội dung thì giữ cả hai. `src/tar.mjs`: kiểm checksum và phần dư. `src/transfer.mjs`, `src/project-pack.mjs`, `src/attachments.mjs`, `src/store-lock.mjs` (`aloneIn`), `src/fsx.mjs` (`renameOver`), `src/web/api-projects.mjs`, `src/web/server.mjs`, `bin/acm.mjs`, giao diện nhập |
| Tác động người dùng | Nhập bản sao lưu của chính mình xong phải chọn lại quyền và bật lại lịch. Lúc nhập cần chỗ trống tạm bằng kích thước gói sau giải nén |
| Giới hạn | CLI agent chạy ngoài ACVX vẫn có thể ghi lịch sử của nó trong lúc nhập. README còn đoạn cũ về cách nhập (khoảng dòng 551 đến 563), chưa sửa vì kế hoạch không cho sửa README |
| Quay lui | 2.0.0 đọc được dữ liệu sau khi nhập, kể cả khi nhập dừng ở 12 điểm khác nhau; không chat nào mất. Về 2.0.0 là các phát hiện trên trở lại |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A03-01 | `test/take-in.test.mjs`, `test/transfer.test.mjs` | Chat mới hơn đè chat trên máy | 100 chat, nhập hai lần: không thêm bản trùng, không mất dòng nào | 1 | Lần đầu 1,2 giây, lần hai 0,58 giây | Đạt |
| A03-02 | `ACVX_ROUNDS=100 node tools/test-run.mjs test/take-in-cut.test.mjs` | Chat trống khi bị cắt | Cắt ở mọi bước rồi mở lại cho kết quả giống lần nhập trọn vẹn | Mọi bước của hai loại gói | Kill và đầy đĩa ở từng bước; mọi gói hỏng bị từ chối. Mặc định chạy một phần ba số bước | Đạt. Đầy đĩa là lỗi giả |
| A03-03 | `test/take-in.test.mjs` | Gói đặt được đường dẫn ngoài dự án | Tên cài sẵn, liên kết, junction bị từ chối; gói dự án không mang quyền, lịch hay lượt dở | 1 mỗi ca | CLI giả không được gọi sau khi nhập | Đạt |

## A04 — Android và quyền của quy trình — Đạt trên Windows với máy ảo giả, chưa chạy trên thiết bị thật

| Mục | Nội dung |
|---|---|
| Phát hiện 1 (P0) | Bạn duyệt thao tác Android trong vòng 4 giây sau lần đọc màn hình thì ACVX không đọc lại: màn hình đã đổi vẫn bị chạm |
| Phát hiện 2 | Gõ chữ không kiểm con trỏ nằm ở ô nào. Stop không được xét giữa các phần của một thao tác |
| Phát hiện 3 (P0) | Bước của quy trình đã kết thúc vẫn chạy tiếp được. Quyền lấy từ dữ liệu lượt mang theo, không đối chiếu quy trình trên đĩa |
| Phát hiện 4 (P0, ngoài nhận định của reviewer) | Trong một bước chỉ được lập kế hoạch: đổi agent hoặc bấm gửi ngay, và bấm Thử lại, đều chạy với quyền rộng hơn của chat. Lệnh bạn cho phép sẵn trong chat cũng được áp dụng vào bước đó |
| Phát hiện 5 | Hết quota rồi ACVX tắt thì mất dấu bước; ACVX tắt ngay sau khi bước hỏi bạn thì câu trả lời không còn thuộc bước đó |
| Thay đổi | `src/mobile/desk.mjs`: đọc lại màn hình sau mỗi lần duyệt tay, chạm rồi mới gõ khi đúng ô đang có con trỏ, xét Stop trước từng phần. `src/workflow.mjs` (`isSound`), `src/web/flows.mjs` (`runOf`, `check`, `leftAsking`), `src/web/server.mjs`, `src/web/api-chat.mjs`, `src/web/recover.mjs`, `src/orchestrator.mjs`, `src/team.mjs`, `src/config.mjs` (`narrower`): quyền luôn lấy từ quy trình trên đĩa; không khớp thì không chạy và nói lý do |
| Giới hạn | Giữa lần nhìn cuối và cú chạm còn một lệnh adb, chưa đo trên máy thật. Màn hình không bao giờ đứng yên (video) chỉ so ứng dụng và kích thước, và ACVX không gõ chữ ở đó. Quyền toàn bộ và "luôn cho phép" không đọc lại màn hình. Tin nhắn từ bản cũ không có dấu bước nên Thử lại giữ cách cũ |
| Quay lui | 2.0.0 mở quy trình dở do bản mới để lại: không tự chạy bước nào, bấm tiếp thì chạy đúng quyền của bước (`plan`, `ask`), không theo quyền `full` của chat |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A04-01 | `test/workflow.test.mjs` (4 bài) | Quyền của chat lọt vào bước | Quyền của bước ở đổi agent, gửi ngay, Thử lại, trả lời sau khi mở lại, hết quota | 1 mỗi ca | Cả 6 bài A04-01 và A04-02 hỏng khi trả lại mã cũ | Đạt |
| A04-02 | `test/workflow.test.mjs` (2 bài) | Bước của quy trình đã kết thúc vẫn chạy | Từ chối với 4 lý do riêng, không gọi agent | 1 mỗi ca | Như trên | Đạt |
| A04-03 | `test/mobile.test.mjs` | Chạm vào màn hình khác nếu duyệt trong 4 giây | Không chạm; báo agent đọc lại | 7 độ trễ (0 đến 5000 ms) với 6 kiểu thay đổi | Hỏng khi trả lại `desk.mjs` cũ | Đạt với máy giả |
| A04-04 | `test/mobile.test.mjs`, `test/mobile-chat.test.mjs`, `test/workflow.test.mjs` | Gõ vào ô khác, Stop không dừng phần còn lại | Không gõ, không chạm sau Stop; bấm Cho phép ba lần chỉ chạm một lần | 1 mỗi ca | Mã trả về 200, 404, 404 | Đạt với máy giả |

Cả bộ sau A04: 912 bài, 906 đạt, 0 lỗi, 6 bỏ qua, 0 lần gọi ra ngoài.

## A05 — Đổi thư mục dự án — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện 1 (P0) | Kho hoàn tác đang bị chương trình khác giữ thì 2.0.0 vẫn báo `undo: true`, trong khi kho ở lại chỗ cũ. Tái hiện được trên mã của tag v2.0.0 |
| Phát hiện 2 (P0, ngoài nhận định của reviewer) | Hai thư mục có tên gần giống ("my app" và "my-app") dùng chung một thư mục lịch sử của Claude Code: chuyển dự án này kéo theo cả phiên của dự án kia. Đóng gói dự án cũng mang theo phiên của dự án kia |
| Phát hiện 3 | ACVX tắt giữa lúc chuyển thì dữ liệu nằm nửa cũ nửa mới, lần mở sau không ai làm tiếp. Lỗi của kho bài học trả về dạng `{error}` không được kiểm |
| Phát hiện 4 | Chat nằm trong thùng rác và tệp đính kèm theo liên kết không theo dự án sang chỗ mới |
| Thay đổi | `src/relocate.mjs` viết lại quanh nhật ký `moving.json`: phần đổi tên thư mục hoặc xong hết hoặc trả lại hết, các phần còn lại ghi lại được nhiều lần cho tới khi đủ. `recoverMove` chạy lúc mở ACVX. Khóa kho hoàn tác ở cả hai đầu. `src/path-map.mjs`, `src/transfer.mjs` (`claudeShare`), `src/project-pack.mjs`, `src/learning/store.mjs`, `src/team-experience.mjs`, `src/chats.mjs`, `src/attachments.mjs`, `src/take-in.mjs`, `src/web/server.mjs`, `src/web/public/project-list.js` |
| Tác động | Báo cáo nói rõ từng phần đã theo, còn ở lại hay sẽ làm tiếp. Chat của dự án đang chuyển dở trả 409 và ACVX tự làm tiếp, không chạy lượt mới trong thư mục nửa vời |
| Giới hạn | Thư mục đích đã có kho hoàn tác riêng thì mỗi thư mục giữ kho của mình. Phần không thiết yếu (bài học, bộ nhớ Team) bị bỏ sau 5 lần không được và có báo. ACVX 2.0.0 chạy cùng lúc trên cùng dữ liệu không biết khóa này |
| Quay lui | 2.0.0 đọc đủ 6/6 chat và hoàn tác được sau khi bản mới chuyển xong. Chuyển dở (3 cũ, 3 mới) thì 2.0.0 mở được cả hai phần, bấm chuyển lại thì đủ; trở lại bản mới thì nhật ký tự đóng |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A05-01 | `test/relocate-cut.test.mjs` (tắt ở từng bước, đầy đĩa ở từng bước, 100 chat, HTTP) | Nửa cũ nửa mới, không ai làm tiếp | Hoặc chưa chuyển, hoặc làm tiếp tới đủ | Mặc định một phần tư số bước; `ACVX_ROUNDS=100` chạy mọi bước, 2 bài đạt | `test/fixtures/move-worker.mjs` bị tắt cứng | Đạt trên Windows |
| A05-02 | Như trên (A sang B sang C, có dự án mới ở A và ở B) | Phiên và bài học của dự án khác bị kéo theo | Mỗi dự án có chat, phiên, mốc hoàn tác, bài học riêng | 1 | Thêm `test/project-pack.test.mjs`, `test/relocate.test.mjs` | Đạt trên Windows |
| A05-03 | Như trên (kho bị chương trình khác hoặc ACVX khác giữ, hai lệnh cùng lúc) | Báo hoàn tác đã theo, thật ra không | Từ chối, chưa có gì thay đổi; hoặc nói rõ kho nào ở lại | 1 mỗi ca | Hoàn tác thật sau khi chuyển, so từng byte | Đạt trên Windows |

Cả bộ sau A05: 922 bài, 916 đạt, 0 lỗi, 6 bỏ qua, 0 lần gọi ra ngoài. Chuyển dự án 100 chat: 372 ms (2.0.0: 507 ms, đo một lần).

## A06 — Cập nhật CLI — Đạt trên Windows với npm giả, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện 1 (P0) | Không có khóa theo thư mục npm: hai ACVX dùng hai thư mục dữ liệu khác nhau cùng chạy npm trong một thư mục cài. Tái hiện được trên mã cũ |
| Phát hiện 2 | So phiên bản bằng chuỗi con: chương trình tự báo `2.1.1010` được nhận là `2.1.101` |
| Phát hiện 3 | Lượt bắt đầu đúng lúc cập nhật sắp chạy không được xét lại. Ghi chú `cli-update.json` của ACVX khác có thể bị ghi đè hoặc xóa |
| Phát hiện 4 (ngoài nhận định của reviewer) | Trên Windows npm chết theo ACVX, nhưng script cài đặt mà npm đã gọi qua `cmd` vẫn chạy tiếp và không truy được bằng số tiến trình. Lần mở sau cài đè lên nó |
| Thay đổi | `src/cli-install.mjs` (`npmLock`: khóa của hệ điều hành theo đường dẫn thật của prefix, đặt ở `~/.acm/npm`, dùng cả khi cài lần đầu). `src/cli-update.mjs`: ghi chú có mã của người viết, xét lại lượt sau khi có khóa, phiên bản phải khớp nguyên vẹn, npm treo bị dừng và nếu không dừng được thì không cài đè, chờ thư mục đứng yên trước khi sửa. `src/store-lock.mjs` (`isHeld`), `src/proc-tree.mjs` (`startOf`), `src/web/server.mjs` |
| Tác động | Tin nhắn chờ khi ACVX khác đang cập nhật, như khi chính nó cập nhật. Tự cập nhật vẫn tắt mặc định |
| Giới hạn | Khóa theo người dùng: hai tài khoản hệ điều hành dùng chung một prefix không thấy nhau. Lượt đang chạy ở ACVX khác chỉ được nhận ra qua tệp `.exe` đang mở trên Windows. ACVX 2.0.0 chạy cùng lúc không lấy khóa, bản mới chỉ nhường theo ghi chú của nó |
| Quay lui | Ghi chú giữ nguyên tên tệp và các trường mà 2.0.0 đọc. Cập nhật tay bằng npm luôn dùng được |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A06-01 | `test/cli-update-lock.test.mjs`, hai tiến trình, hai thư mục dữ liệu, một prefix | Hai npm cùng lúc | Mỗi phiên bản cài đúng một lần, không chồng nhau, không sót ghi chú | 50 (`ACVX_ROUNDS=50`), mặc định 12 | 3/3 bài hỏng với mã cũ | Đạt trên Windows |
| A06-02 | Như trên: tắt cứng ACVX giữa chừng, npm treo, npm không dừng được, mất mạng giả | Cài đè khi script cũ còn chạy | Chờ, rồi dừng, rồi trả bản cũ; không dừng được thì để nguyên và báo | 1 mỗi ca | 3/4 bài hỏng với mã cũ | Đạt trên Windows |
| A06-03 | Như trên: sai phiên bản, bản mới hỏng, bản cũ cũng hỏng, CLI không từ npm | Nhận nhầm phiên bản | Trả bản cũ, nói rõ khi không trả được; CLI không từ npm không bị đụng | 1 mỗi ca | Bài phiên bản hỏng với mã cũ | Đạt trên Windows |

Không có gói thật nào được tải: npm trong bài thử là tệp giả, bài có npm thật dùng kho gói giả trên máy này.

Cả bộ sau A06: 933 bài, 927 đạt, 0 lỗi, 6 bỏ qua, 0 lần gọi ra ngoài.

## B01 — Bản sao transcript tăng dần — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện | Nội dung chat chỉ có một bản. Dòng bị cắt được bỏ qua khi đọc, nhưng tệp mất, rỗng hoặc toàn byte 0 thì mất hẳn |
| Thay đổi | `src/chat-copies.mjs` (mới): chép phần mới sau mỗi lượt vào các đoạn bất biến nén gzip, có phạm vi byte và SHA-256, sổ `manifest.json` thay nguyên tử. Chat bị viết lại hoặc ngắn đi thì mở thế hệ mới, giữ bản cũ. `src/web/server.mjs`, `src/web/api-storage.mjs`, `src/storage.mjs`, `src/web/public/storage.js` (khối "Bản sao nội dung chat"), `tools/chat-copies-bench.mjs` |
| Tác động | `.jsonl` giữ nguyên định dạng và chỉ được đọc. Khôi phục luôn tạo chat mới, chat cũ giữ nguyên. Bật mặc định, tắt được; tắt rồi vẫn kiểm tra và khôi phục được |
| Hạn mức | Mặc định 1 GB (chọn 250 MB, 1 GB, 5 GB), chừa lại 1 GB trống trên ổ đĩa. Hết chỗ thì bản trước vẫn tốt, trang cài đặt nói rõ số tin chưa có bản sao |
| Giới hạn | Cùng ổ đĩa: không cứu được khi hỏng hoặc mất cả ổ. Tin mới được chép sau khi lượt kết thúc, nên tin của lượt đang chạy chưa có bản sao. Chat khôi phục không mang theo tệp đính kèm của chat cũ, như khi rẽ nhánh. Chat bị xóa hẳn bằng tay khi đang dùng 2.0.0 sẽ hiện là "Tệp của chat này không còn", không tự sống lại; bạn tự xóa bản sao |
| Quay lui | 2.0.0 đọc 50/50 tin, ghi thêm được, gói xuất của nó không có bản sao. Thư mục `chat-copies` xóa lúc nào cũng được |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| B01-01 | `test/chat-copies.test.mjs`: 100 chat, 100.000 tin, tệp rỗng, byte 0, dòng cuối cắt | Không có bản sao | SHA-256 trùng từng chat; đếm đúng 20 tin chưa chép | 1 | So hash của cả tệp | Đạt trên Windows |
| B01-02 | Như trên: tắt cứng ở từng bước, đoạn bị hỏng, đầy đĩa, hết hạn mức | Không có | Luôn là bản trước hoặc bản mới, nguyên vẹn; đoạn hỏng không được tính, chép lại từ chat nếu chat còn | Mọi bước với `ACVX_ROUNDS=100` | `test/fixtures/copies-worker.mjs` | Đạt trên Windows |
| B01-03 | Như trên và `2.0.0` mở dữ liệu có bản sao | Không có | Chat đã xóa không tự sống lại; gói xuất và gói dự án không mang bản sao; nhánh có bản sao riêng | 1 mỗi ca | Danh sách tệp của `planExport`, `planProject` | Đạt trên Windows |
| B01-04 | `node tools/chat-copies-bench.mjs` (100 chat × 1000 tin, 66,3 MB) | p95 ghi thêm 1,38 ms | p95 1,32 ms, tức không chậm đi | 3 mỗi cấu hình, đảo thứ tự | Bảng dưới | Đạt trên Windows |

| Đo | Không bản sao | Có bản sao |
|---|---:|---:|
| p50 / p95 / p99 khi ghi thêm (trung vị 3 lần) | 1,06 / 1,38 / 1,72 ms | 1,02 / 1,32 / 1,53 ms |
| RSS cuối bài | 122 MB | 158 MB |
| Lần chép đầu của 66,3 MB | không có | 1,9 giây, còn 17,2 MB |
| Ghi thêm cho 400 lượt (chat tăng 526 KB) | không có | 11,6 MB, khoảng 29 KB mỗi lượt |
| Đọc lại và kiểm cả 100 chat | không có | 0,5 giây |

## B02 — Bằng chứng kiểm tra và chất lượng của nhóm — Đạt trên Windows, chưa chạy trên macOS và Linux

| Mục | Nội dung |
|---|---|
| Phát hiện 1 | Lệnh kiểm tra thoát mã 0 mà không đọc được số test nào vẫn được coi là đạt đầy đủ, ở giao diện, máy chủ, nhóm agent và phần tự học |
| Phát hiện 2 | Quy trình đi tiếp sau kết quả chỉ đạt một phần, không hỏi và không để lại dấu vết |
| Phát hiện 3 | Kết quả đạt vẫn còn giá trị khi tệp ngoài Git (ví dụ `.env.local`) đổi, hoặc khi tệp dự án đổi trong lúc quy trình đang chờ |
| Phát hiện 4 | Bản sao của nhóm không gộp được thì không nói tệp nào, của task nào. 2.0.0 không ghi đè âm thầm: phần thiếu là lời báo |
| Thay đổi | `src/web/public/verdict.js` (`judgeRun`), `src/test-counts.mjs` (đọc thêm nhiều trình chạy test), `src/check-inputs.mjs` (mới: dấu HMAC của tệp ngoài Git, không giữ nội dung), `src/web/checks.mjs`, `src/workflow.mjs` (`accept`, `checkOutcome`, `letThrough`, `backToCheck`), `src/web/flows.mjs` (`lookAgain`), `src/team-evidence.mjs`, `src/team.mjs`, `src/worktree.mjs`, `src/team-copies.mjs`, `src/team-files.mjs`, `src/projects.mjs` và giao diện |
| Tác động người dùng | Quy trình cũ gặp kết quả một phần nay dừng để hỏi, có nút "Kiểm tra lại", "Xem thay đổi", "Vẫn đi tiếp", "Kết thúc". Chọn "Vẫn đi tiếp" thì bước đó ghi rõ là bạn cho qua. Bảng việc ghi luôn lý do chờ |
| Sửa khi xem giao diện | Hộp "Lệnh kiểm tra của dự án" tràn ngang khi đường dẫn dài; phần bản sao chat in chữ "null"; trang nhập dữ liệu còn mô tả quy tắc cũ của A03 |
| Giới hạn | Trình chạy không in số test khi thành công (ví dụ Gradle) chỉ đạt một phần. `go test` không có `-v` thì không thấy test bị bỏ qua. Biến môi trường và phiên bản công cụ không được theo dõi. Tệp bị Git bỏ qua mà agent tạo trong bản sao vẫn không vào dự án. Trong thư mục dùng chung, thay đổi do lệnh gây ra chưa gắn được với task. Bộ test có bài bỏ qua (như của ACVX) làm quy trình dừng, trừ khi chọn "Cả khi chỉ đạt một phần" |
| Quay lui | 2.0.0 đọc được quy trình có trường mới và lượt đang chờ, không tự chạy bước nào. Lưu lại lệnh kiểm tra ở 2.0.0 thì danh sách tệp ngoài Git bị bỏ. Về 2.0.0 là các phát hiện trên trở lại |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| B02-01 | `test/check-evidence.test.mjs`, `test/test-counts.test.mjs`, `test/verify.test.mjs` | Mã thoát 0 là đạt | Đạt đầy đủ, đạt một phần và không đạt tách riêng, cùng một quy tắc ở mọi nơi | 1 mỗi ca | Dùng `verdict.js` cũ thì 3 trong 6 bài B02-01 và B02-02 lỗi | Đạt |
| B02-02 | `test/check-evidence.test.mjs`, `test/workflow.test.mjs` | Đi tiếp với kết quả cũ hoặc một phần | Dừng, hoặc quay lại bước kiểm tra khi tệp đã đổi; lần cho qua được ghi lại | 1 mỗi ca | 5 bài; đã bấm thử trên giao diện với dữ liệu giả | Đạt |
| B02-03 | `test/check-evidence.test.mjs`, `test/team-files.test.mjs`, `test/team-copies.test.mjs` | Xung đột không nêu tệp | Nêu tệp và task, giữ bản sao và bản vá | 1 mỗi ca | 3 bài; dùng `worktree.mjs` cũ thì lỗi ở phần thiếu lý do | Đạt |

Cả bộ test sau B01: 945 bài, 939 đạt, 0 lỗi, 6 bỏ qua. Cả bộ sau B02: 954 bài, 948 đạt, 0 lỗi, 6 bỏ qua. Tất cả trên Windows, CLI giả, thư mục riêng.

## C01 — Đo chi phí và thu gọn giao diện — Phần offline đạt trên Windows, đánh giá với AI thật đang chờ duyệt ngân sách

| Mục | Nội dung |
|---|---|
| Phát hiện 1 | `tools/acvx-eval.mjs` dùng ngay CLI và quota thật khi có `--max-runs`. Kết quả chưa tách phần ACVX thêm, lịch sử, làm lại và review, và gọi là "khác biệt rõ" cả khi mẫu nhỏ |
| Phát hiện 2 | Chọn quy trình và nhóm agent luôn bày trong khung "Chat này", kể cả với người chỉ dùng một agent |
| Phát hiện 3 (ngoài kế hoạch, có trong 2.0.0) | Bật hoặc tắt truy cập từ điện thoại, và cả lúc ACVX tự bật lại sau khi khởi động, đều kết thúc hai số tiến trình đã ghi từ trước mà không kiểm lại. Sau khi khởi động lại máy, số đó có thể là chương trình khác của người dùng. Đã dựng lại: mã 2.0.0 kết thúc cả hai chương trình không liên quan |
| Thay đổi | `tools/acvx-eval.mjs`: mặc định chạy với CLI giả trong môi trường cách ly của bộ test; chạy thật cần `--real`, `--max-runs` và `--max-tokens`. `tools/eval-stand-in.mjs` (mới): CLI giả cho kết quả lặp lại được. `src/web/public/app.js`: mục "Nâng cao" trong khung chat. `remote/tunnel.mjs`, `src/proc-tree.mjs` (`startsOf`): chỉ kết thúc tiến trình bắt đầu đúng lúc bản ghi được viết |
| Tác động người dùng | Quy trình và nhóm agent nằm trong mục "Nâng cao" của khung chat. Mục tự mở khi chat đang dùng một trong hai. Bạn mở hoặc đóng thì ACVX nhớ cho mọi chat, nên mở một lần là về bố cục cũ. `/flow`, `/team`, `/solo` và trang cài đặt giữ nguyên |
| Giữ nguyên | Một agent là mặc định. Nhóm, tự học, truy cập từ điện thoại, cập nhật CLI và tự dọn mốc hoàn tác đều tắt khi cài mới. Android chỉ hiện khi máy có máy ảo và phải chọn cho từng chat. Không sửa cách chọn agent |
| Giới hạn | Dữ liệu giả chỉ đo được độ dài văn bản ACVX gửi, không nói gì về chất lượng. Khi chạy thật, phần ACVX thêm vẫn là ước tính, và với nhóm agent thì không tách được. Chia sẻ skill/MCP giữa các tài khoản vẫn bật sẵn như 2.0.0 |
| Quay lui | Không đổi định dạng dữ liệu. Tệp kết quả cũ vẫn đọc được bằng `--report` |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| C01-01 | `test/eval-run.test.mjs`, `test/eval-tasks.test.mjs`; `node tools/acvx-eval.mjs` | Mặc định gọi CLI thật | Hai lần chạy cho cùng kết quả (trừ thời gian); CLI trên PATH không bị gọi; tệp giả và thật không trộn được | 2 | 10 bài đạt | Đạt |
| C01-02 | `test/fresh-defaults.test.mjs`, `remote/remote.test.mjs`, `test/i18n.test.mjs` | Xem phát hiện 2 và 3 | Cài mới, cấu hình cũ và bật rồi tắt nhóm, tự học, điện thoại đều đúng | 1 mỗi ca | 5 bài mới và 1 bài trong `remote`; đã thử bàn phím, 5 ngôn ngữ và bề ngang 400 px trên dữ liệu giả | Đạt. Android và cập nhật CLI dựa vào bài test của A04 và A06 |
| C01-03 | `node tools/acvx-eval.mjs --real --modes acvx,balanced …` | — | Chưa chạy. Đợt AI03: 24 phiên, 64 lượt gửi | 0 | Số offline: chế độ Cân bằng (mặc định) gửi kèm ít hơn chế độ Thường 43% trên 39 nhiệm vụ, 49% trên 12 nhiệm vụ của AI03. Đây là so hai chế độ của cùng bản mã, không phải so với bản cũ | Chờ duyệt ngân sách |
| C01-04 | `node tools/acvx-eval.mjs --real --modes acvx,team …` | — | Chưa chạy. Đợt AI04: 18 phiên, nhiều nhất 153 lượt gọi agent | 0 | Số offline: nhóm agent gửi kèm gấp khoảng 5 lần một agent trên 9 nhiệm vụ. Chưa biết có đáng hay không, nên giữ mặc định | Chờ duyệt ngân sách |

## A07 (cuối đợt) — Tự review, chạy lại và nghiệm thu — Đạt một phần: Windows đạt, macOS, Linux và bộ cài đang chờ

| Mục | Nội dung |
|---|---|
| Môi trường | HEAD `5be3460`, thay đổi chưa commit. `origin/main` và tag `v2.0.0` là `ce81c85`, hơn một commit (sửa lỗi không khởi động được); phần sửa đó trong `src/web/server.mjs` đã có ở đây. Windows 11, Node v24.19.0. Mọi agent là giả |
| Tự review | Hai agent Claude riêng, chỉ đọc, nêu 8 điểm, xác minh từng điểm: 7 lỗi thật đã sửa, 1 điểm giữ nguyên ("gửi ngay" giữa một bước thì quy trình chờ bạn, không tự sang bước sau) |
| Sửa trong A02 | `src/store-lock.mjs`: bấm Stop trong lúc chờ git của ACVX đã chết không còn làm mất ghi chú "đang hoàn tác dở"; khoá git không có ghi chú (ACVX 2.0.0 chạy song song) thì chờ, không kết thúc git đó. `src/checkpoint.mjs` (`halfDone`, `onlyBegun`): hoàn tác bị cắt đúng lúc git vừa tạo tệp mà chưa ghi để lại tệp rỗng, lần sau báo xung đột và để nguyên. Gặp 1 lần trong 90 lần cắt, nay lần sau ghi tiếp được |
| Sửa trong A01, B02 | `src/team-evidence.mjs` (`checkKind`, `justCheck`, `onlyChecks`): `npm test & node deploy.js`, `make test deploy`, `npm run build:deploy` không còn được coi là "chỉ chạy test" |
| Sửa trong A03 | `src/take-in.mjs` (`kindOf`): tên như `.LINKS.JSON` không vượt được bước lọc liên kết của gói dự án |
| Sửa trong A04 | `src/config.mjs` (`narrower`, `widestMode`), `src/web/api-chat.mjs`: "Thử lại" một bước `edits` không chạy với quyền `full` của tài khoản |
| Sửa trong A06 | `src/cli-update.mjs` (`npmGone`, `leftOver`), `src/cli-install.mjs`: không đọc được danh sách tiến trình thì không kết thúc npm của ghi chú cũ; thêm tài khoản cũng chờ npm mà lần cập nhật bị cắt để lại |
| Sửa trong công cụ và test | `tools/acvx-eval.mjs`: lý do hỏng không còn mang tên thư mục tạm, hai lần chạy cho cùng kết quả. `test/isolation.test.mjs`: một phép thử phụ thuộc thứ tự chạy, nay xét môi trường vừa tạo. `tools/server-soak.mjs`: thêm CPU, p95, dung lượng đĩa; agent giả đọc nhầm số lượt khi được kể lại lịch sử |
| Quay lui | Chỉ thêm một tệp `acvx-undo` trong kho hoàn tác khi đang hoàn tác; 2.0.0 bỏ qua nó |

| ID | Lệnh hoặc fixture | Trước | Sau | Số vòng | Bằng chứng | Trạng thái |
|---|---|---|---|---:|---|---|
| A07-01, A07-02 | `test/isolation.test.mjs`, `tools/test-run.mjs` | Xem đầu đợt | 0 lần gọi ra ngoài trong cả bộ | 1 | 4 bài | Đạt trên Windows |
| A07-03 | `node tools/test-run.mjs "test/*.test.mjs"`; `tools/server-soak.mjs`, `tools/kill-soak.mjs`, `tools/stream-soak.mjs` | — | 966 bài: 960 đạt, 0 lỗi, 6 bỏ qua (chỉ có nghĩa trên macOS và Linux). `remote` 19/19. `test/start.test.mjs` của `origin/main` đạt với mã này. `tools/ui-check.mjs` 22/22 | 1; tắt 458 lần; 1.390 lượt | Không mất hoặc lặp tin. 9 phút dồn lượt: heap +0,4 MB, RSS 226 → 251 MB, CPU khoảng 70% một nhân, p95 khoảng 1,6 giây. Bài 8 giờ (bật 02:08 ngày 23/12, mã `95ae26b`): 7.123 lượt, 924 lần Stop, thoát mã 0, heap 17,4–17,8 MB không tăng, RSS 230–256 MB không tăng dần, CPU 6–9% một nhân, p95 1,2–1,5 giây trong sáu giờ đầu và khoảng 2,9 giây ở hai giờ cuối khi máy chạy thêm các bộ thử khác, 0 tiến trình còn lại | Đạt trên Windows với mã `95ae26b`; chưa chạy lại 8 giờ trên mã sau đợt xử lý review |
| A07-04 | `node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2` | — | Dữ liệu ba bản cũ mở được ở đây, rồi mở lại được ở bản cũ | 1 mỗi bản | 9/9 bước | Đạt ở mức dữ liệu trên Windows. Chưa có bộ cài của mã này; macOS và Linux chưa chạy |
| A07-05 | — | — | — | 0 | Chưa có ứng viên phát hành | Chờ |

Các bài nhiều vòng với `ACVX_ROUNDS=100`: 52/52. Lần chạy cả bộ trước lần cuối có 2 bài đỏ (`isolation`, `eval-run`), nguyên nhân và cách sửa ở dòng "Sửa trong công cụ và test".

Tái hiện thêm trên mã 2.0.0: hoàn tác bị cắt để lại tệp rỗng và lần sau không sửa; khoá git sót lại làm mọi lần chụp sau hỏng; tệp bị khoá lúc chụp thì hoàn tác đặt lại nội dung cũ hơn. Mã này không còn cả ba.

Bảy lỗi trên đều có bài test đỏ khi chạy với mã trước khi sửa (`store-lock`, `step-ledger`, `team-evidence`, `take-in`, `workflow`, `cli-update-lock`). Bài thứ tám là "a file the undo had only begun to write" trong `store-lock`.

## 2.1.0 — việc chưa yêu cầu thì không làm; phát hành theo yêu cầu của chủ dự án

2.1.0 gộp: kế hoạch 2.x (A01 đến A07, B01, B02, C01 ở trên, commit `95ae26b`), phần trả lời review độc lập F01 đến F18 (`e1f9195`, xem [acvx-2x-independent-review-response.vi.md](acvx-2x-independent-review-response.vi.md)), nút "Điều khiển desktop" trong Cài đặt (`a2109e2`), Claude chờ sẵn mở lại khi danh sách MCP đổi (`30fd3aa`), và phần sửa sau lần chạy CI đầu tiên (`9411e47`).

| Mục | Nội dung |
|---|---|
| Môi trường | Windows 11 Pro 10.0.26300, Node v24.19.0 (máy thật). Máy của GitHub: Windows Server 2025, macOS, Ubuntu 24.04 với Node 24 và 22.16. Mọi agent là giả; không tài khoản AI nào được dùng |
| Mặc định đổi | Tự dọn kho hoàn tác mỗi ngày: tắt cho tới khi bật (2.0 tự dọn trừ khi tắt; ai đã tự chọn ở 2.0 thì giữ lựa chọn). Bản sao nội dung chat: tắt cho tới khi bật |
| CI lần đầu (`e1f9195`, run 51257452129) | Ubuntu: 4/4 phần đạt, cùng "Stop leaves nothing running", keyring và trang điện thoại. macOS phần 2/2 đỏ ở F10-03; Windows phần 1/2 đỏ ở A01-02/A01-03, phần 2/2 đỏ ở A06-01 rồi chạm 15 phút; macOS phần 1/2 bị GitHub huỷ vì không có máy Mac |
| Nguyên nhân và sửa (`9411e47`) | macOS: `ps` được gọi ở locale C nên viết chữ ngoài ASCII thành mã thoát, npm sót lại trong thư mục có dấu không bao giờ được nhận ra (ACVX khi đó không cài đè, nên an toàn nhưng kẹt); nay hỏi tên và dòng lệnh bằng UTF-8 (`src/proc-tree.mjs`), có bài thử chạy trên mọi hệ. Windows: bài A01-02/A01-03 được cho mở sáu máy chủ lần lượt thay vì cùng lúc, vì tưởng một cái vượt 20 giây do máy 4 nhân; **chẩn đoán này sai**, xem dòng "Sau khi phát hành" bên dưới. Bài A06-01 đọc tệp "done" của tiến trình phụ ngay khi tệp vừa có tên, trước khi có nội dung; nay tệp chỉ mang tên khi đã đủ, và tiến trình phụ được kết thúc cùng bài thử. Hai lỗi Windows nằm ở bài thử, không ở mã |
| CI trên bản phát hành (`7ce85e8`) | Tests run 51265327618, lần 2: 14/14 job đạt trên Windows, macOS và Ubuntu. Ba bài đỏ ở lần đầu nay đạt, kể cả F10-03 trên macOS (chỗ sửa `ps` trước đó chưa chạy trên máy Mac nào). Lần 1 thiếu một job macOS vì GitHub không cấp máy trong 15 phút. Bộ cài run 51268650167, lần 4: 13/13; trên cả ba hệ: cài, nâng cấp từ 2.0.0 và từ 1.4.30, quay về bản cũ, gỡ, và mở cửa sổ của ứng dụng |
| Sau khi phát hành: A01-02/A01-03 lại đỏ | Tests run 51285412142 trên `56f8240` (mã giống hệt tag): Windows phần 1/2 đỏ ở trường hợp "command that failed, a test, then a look"; tiến trình con không tới điểm bị kết thúc trong 20 giây. Cùng bài này đã đạt trên `7ce85e8`, tức nó chập chờn trên Windows của GitHub. Nguyên nhân thật nằm ở bài thử: nó lấy cả thư mục tạm của mình làm thư mục dự án của chat, mà thư mục đó chứa dữ liệu ACVX của mọi trường hợp trước; mỗi lượt giữ một bản chụp dự án, nên trường hợp sau chép cả các trường hợp trước. Đo trên máy thật qua tám trường hợp: 0,9 → 3,5 giây, 118 → 2.322 tệp. Sau khi cho chat một thư mục dự án riêng (`test/safe-resume.test.mjs`): 0,65 đến 0,76 giây mỗi trường hợp, thêm 46 tệp mỗi trường hợp, cả tệp thử 22/22. Giới hạn 20 giây của tiến trình con giữ nguyên. Không thấy ACVX treo; điều đo được là bắt đầu một lượt chậm theo số tệp của thư mục dự án |
| Sau khi phát hành: A05-03 hỏng một lần trên Ubuntu, **chưa rõ nguyên nhân** | Tests run 51300004652 trên `3542735`, lượt 1: Ubuntu Node 24 phần 2/2 đỏ ở `test/relocate-cut.test.mjs`, bài A05-03. Hai tiến trình cùng đổi thư mục một dự án, cả hai đều báo thất bại, trong khi phải có đúng một bên làm được. Chạy lại job đó với cùng mã thì đạt; 25 lần chạy trên Windows thật, lần nào cũng đúng một bên làm được. Kết quả trên GitHub không có lời báo lỗi của từng bên, nên chưa biết đây là lỗi của bài thử hay của ACVX, và chưa biết lần đó dự án ở lại nguyên hay dở dang. Bài thử nay in ra lời báo lỗi của cả hai bên và những gì còn lại (số lần đổi đã ghi, có lần đổi dở không, mốc hoàn tác đang ở thư mục nào) khi nó hỏng; điều kiện đạt không đổi |
| Kiểm chứng trên Windows | Cả bộ trên đúng mã của bản này, chạy lần lượt ba phần: 1.017 bài, 1.011 đạt, 0 lỗi, 6 bỏ qua (chỉ có nghĩa trên macOS và Linux); `remote/` 19/19; mã thoát 0 ở cả bốn lần; không lần nào tìm cách ra ngoài máy |
| Nâng cấp và quay về | `node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2`: 9/9 bước. `node tools/rollback-check.mjs v2.0.0`: A (kho hoàn tác đã dọn), B (quy trình dừng giữa bước), C (bản sao chat), App/app đều đạt |
| Chưa xác minh | Tài khoản thật với 2.1.0 (kết quả trong ma trận là của 2.0.0). CLI thật trên macOS và Linux. Chạy 8 giờ trên mã sau review. Bài A03-02 (nhập lịch sử bị cắt ở bước 26) không đạt một lần rồi đạt 960 lần cắt liên tiếp, chưa rõ nguyên nhân. F12, F15, F16, F18 mới xong một phần, xem tài liệu trả lời review. Hai workflow dò CLI trên Windows của GitHub còn đỏ, chưa đọc được log |
| Quay lui | 2.0.0 đọc được toàn bộ dữ liệu của 2.1.0. Trước khi về 2.0.0, kiểm `storage.auto` là `false`: nếu `true`, 2.0.0 lại tự dọn và xoá nguyên kho lâu không dùng. Hai dự án chỉ khác chữ hoa (trên ổ phân biệt hoa thường) có kho hoàn tác riêng ở 2.1; 2.0.0 dùng chung một kho và báo mốc của dự án kia là đã dọn. Thư mục `chat-copies` xoá lúc nào cũng được |
| Kết luận | Phát hành theo yêu cầu của chủ dự án ngày 2026-12-23, khi phần "Chưa xác minh" ở trên còn mở. Công bố làm Latest lúc 2026-12-23T07:56:24Z: chủ dự án chọn Latest khi được đề nghị ra bản thử trước. Bộ cài chỉ được dựng từ commit mà workflow Tests đạt trên cả ba hệ |

## 2.1.1 — sau review độc lập lần 2; phát hành theo yêu cầu của chủ dự án

Review lần 2 tái hiện ba lỗi trên 2.1.0 (hoàn tác ghi đè khi thử lại, nhập lịch sử mất tin khi thử lại, bản sao chat sai mà báo đúng) và nêu N01 đến N07. Phần sửa nằm ở chín commit `8ae0b21`, `9518ffa`, `3ada390`, `1c0973b`, `19b95d8`, `d67f854`, `f7c61b8`, `f74e94f`, `8146288`. Tất cả đã ở trên `main` của GitHub (`4f9fbe5`), cùng với `61df018` (Thử lại và Sửa ngay trong chat) của một phiên làm việc khác. Chi tiết, bằng chứng và phần chưa kiểm: [acvx-2.1.1-review-round2-response.vi.md](acvx-2.1.1-review-round2-response.vi.md).

| Mục | Nội dung |
|---|---|
| Phiên bản | 2.1.1, mã của `d76a629`; commit phiên bản chỉ đổi số, tài liệu, "Có gì mới" và một bước của bài kiểm bộ cài. Thêm một bản sửa sau đó: dòng dưới |
| Lỗi tìm ra khi kiểm bộ cài ([51535224844](https://github.com/a365ngay/ACVX/actions/runs/51535224844)) | Đang đọc ở phía trên một câu trả lời vừa chạy trong cửa sổ này mà chat nhận tin từ ứng dụng khác: màn hình nhảy xuống cuối. Do `61df018`, không có ở 2.1.0. Đỏ giống nhau trên Windows và Ubuntu; đã sửa ở `renderBelow` (`src/web/public/app.js`), `tools/ui-check.mjs` đỏ trước và xanh sau khi sửa trên Windows 11 |
| CI lượt 1 (`ac66b54`), [51370485463](https://github.com/a365ngay/ACVX/actions/runs/51370485463) | Đỏ. Ubuntu đạt cả; Windows Server hỏng một bài (A05-01); macOS chưa chạy vì GitHub hết máy Mac |
| CI lượt 2 (`6abd327`), [51474145120](https://github.com/a365ngay/ACVX/actions/runs/51474145120) | Đỏ. Ubuntu đạt cả; A05-01 nay đạt trên Windows Server, nhưng một bài khác đỏ ở đó vì giới hạn thời gian của chính bài thử (đã sửa ở `111260a`); macOS đạt nửa 2/2, nửa còn lại và "Stop" chưa chạy vì GitHub hết máy Mac |
| CI lượt 3 (`0e6b964`), [51493833690](https://github.com/a365ngay/ACVX/actions/runs/51493833690) | Xanh 14/14 ở lần chạy thứ hai, lượt đầu tiên của đợt này đạt trên cả ba hệ. Lần đầu nửa 1/2 trên macOS bị huỷ vì GitHub hết máy Mac; không bài nào hỏng |
| CI lượt 4 (`4f9fbe5`), [51509733840](https://github.com/a365ngay/ACVX/actions/runs/51509733840) | Xanh 14/14 ngay lần chạy đầu, trên cả ba hệ, gồm bài mới của `8146288` |
| Workflow `CLI probe` (`ac66b54`), [51370485561](https://github.com/a365ngay/ACVX/actions/runs/51370485561) | Đạt cả sáu job trên Windows, Ubuntu và macOS, gồm cả việc ACVX tự cập nhật ba CLI thật |
| A05-01, có từ 2.1.0 | Đổi thư mục dự án khi đồng hồ đã bị chỉnh lùi: kinh nghiệm và ghi nhớ ở lại thư mục cũ mà ACVX báo đã chuyển. Đã sửa ở `f74e94f`. Bài mới đạt trên Ubuntu và Windows Server ở CI lượt 2, trên cả ba hệ ở lượt 3 |
| Đổi thư mục bị cắt giữa chừng rồi quay về 2.0.0, có từ 2.1.0 | 2.0.0 tự chuyển dự án tới cùng chỗ, rồi mở lại bản này: phiên Claude và kho hoàn tác bị trả về tên thư mục cũ mà không báo. Không xoá gì. Đã sửa ở `8146288` |
| Cả bộ trên Windows 11, Node 24.19.0, mã của `8146288` | 1.121 bài: 1.112 đạt, 9 bỏ qua. Lần chạy đầu có năm bài hỏng vì máy quá tải; chạy lại trên cùng mã thì đạt. Trong chín bài bỏ qua, sáu bài chỉ có nghĩa trên macOS và Linux; ba bài cần chương trình biên dịch sẵn, đã chạy riêng và đạt trên mã của `f74e94f` |
| Bài nhập lịch sử lúc đỏ lúc xanh (F11-05, A03-02), có từ 2.1.0 | Windows giữ một số tệp vừa đặt vào chỗ bằng hard link thêm khoảng 20 giây tới hơn một phút, nên lần nhập bị cắt rồi làm tiếp ngay có lúc dừng với `EPERM`. Đã sửa: trên Windows không đặt tệp bằng hard link nữa |
| Quay về 2.0.0 | `tools/rollback-check.mjs` nay nêu riêng từng phần, và thử thêm: tự dọn bật hoặc chưa ghi, nhập lịch sử, đổi thư mục và cập nhật CLI bị cắt giữa chừng, hai bản cùng làm việc. Dữ liệu còn nguyên, trừ một điều: đang bật tự dọn thì 2.0.0 xoá cả kho hoàn tác của dự án lâu không dùng. Chức năng suy giảm (hai dự án chỉ khác chữ hoa); quyền không giữ được (trần "plan" không có hiệu lực ở 2.0.0) |
| Đổi hành vi (chủ dự án chưa duyệt riêng) | "Điều khiển desktop" chỉ áp cho Claude; Codex chỉ được xem trừ khi nêu rõ ở dòng lệnh. Máy đã bật từ 2.1.0 không bị đổi |
| Điều khiển desktop trên macOS và Linux X11 (`4a29d43`) | Chủ dự án chọn đưa vào 2.1.1 ngày 2026-12-24. Đạt trên máy của GitHub: macOS 26.7.3 ([51503409646](https://github.com/a365ngay/ACVX/actions/runs/51503409646)), Ubuntu 22.04 và 24.04 ([51504428958](https://github.com/a365ngay/ACVX/actions/runs/51504428958)). Chưa thử trên máy Mac và Linux thật, chưa ký và công chứng app Mac kèm nó |
| Nâng cấp và quay về (mã của `d76a629`, Windows 11) | `tools/upgrade-check.mjs v2.1.0 v2.0.0 v1.8.0`: 9/9 bước. `tools/rollback-check.mjs v2.0.0`: đạt, với các giới hạn ở dòng "Quay về 2.0.0" |
| Kết luận | Phát hành theo yêu cầu của chủ dự án ngày 2026-12-24, dù review độc lập lần 3 kết luận NO-GO |

### Lỗi đã biết khi phát hành 2.1.1

Review độc lập lần 3 kết luận NO-GO trên `d76a629`. Chủ dự án được nêu các lỗi dưới đây và chọn phát hành ngay ngày 2026-12-24. Phần sửa đi vào bản sau. **Đã sửa ở 2.1.2**, xem mục dưới.

| Lỗi | Kiểm chứng |
|---|---|
| Thử lại / Sửa đúng lúc một tiến trình khác ghi vào cùng chat: dòng vừa ghi mất hẳn, không có trong lịch sử lẫn phần đã cắt (`src/chats.mjs`, `cutChatTranscript`). Mới ở 2.1.1 | Tái hiện được bằng cách ép thứ tự; chưa đo khả năng tự xảy ra |
| Phím vẫn được gửi khi không hỏi được cửa sổ nào ở trước, và trong một chuỗi phím chỉ tổ hợp đầu được kiểm: phím có thể vào cửa sổ trong danh sách chặn (`src/desktop-mcp.mjs`). Phần không hỏi được cửa sổ có từ 2.1.0 | Tái hiện được với host giả |
| Quy tắc "Luôn cho phép" điều khiển desktop đã gỡ có thể trở lại, khi một tiến trình đã nạp chat trước đó lưu lại nó | Reviewer tái hiện trên đĩa |
| Mất tệp cài đặt `acm.json` lúc agent đang chạy: bước điều khiển kế tiếp vẫn được làm | Reviewer tái hiện |
| macOS, Linux: không đọc được clipboard cũ thì vẫn dán, nội dung cũ mất | Reviewer đọc mã, chưa chạy |
| Dự án có tệp trên 50 MB mà thư mục của nó về sau vào `.gitignore`: các lượt không có mốc hoàn tác. Có từ 2.0.0 | Tìm ra ở một phiên khác; không mất tệp nào |

## 2.1.2 — sửa các lỗi của review độc lập lần 3

Bản sửa lỗi, không có tính năng mới. Gồm `2e6e89c` (năm lỗi R3-01 đến R3-05), `d66eaae` (mốc hoàn tác khi có tệp lớn), `5a5df8b` (clipboard trên Windows) và `1e2707c` (chỉ một bài thử).

| Lỗi đã biết ở 2.1.1 | Từ 2.1.2 |
|---|---|
| Thử lại / Sửa làm mất dòng vừa được tiến trình khác ghi vào cùng chat | Cắt và ghi thêm chờ nhau qua một khoá; ngay trước khi thay tệp, lịch sử được xem lại, có gì mới thì không cắt và báo 409. Đo với hai tiến trình thật, một ghi một cắt liên tục trong 20 giây: 2.1.1 mất 243 trên 1.171 tin, mã mới mất 0 trên 736 |
| Phím vẫn được gửi khi không hỏi được cửa sổ ở trước; chỉ tổ hợp đầu được kiểm | Hỏi trước từng tổ hợp và mỗi 50 ký tự, host hỏi thêm một lần ngay trước khi gửi; không xác định được thì không gõ |
| Quy tắc "Luôn cho phép" đã gỡ có thể trở lại | Mỗi lần bật có một mã riêng, quy tắc chỉ đúng với mã đó |
| Mất `acm.json` lúc agent đang chạy: bước điều khiển kế tiếp vẫn được làm | Bị từ chối |
| Không đọc được clipboard cũ thì vẫn dán, nội dung cũ mất | Không dán, giữ nguyên thứ bạn đã chép |
| Windows, thấy sau khi phát hành 2.1.1: đặt chữ của agent vào clipboard hỏng giữa chừng thì nội dung cũ mất mà agent không được báo | Nội dung cũ được trả lại, hoặc agent được báo là đã mất. Thử bằng cách ép lỗi trên một clipboard riêng, không phải dán thật |
| Tệp trên 50 MB trong thư mục về sau vào `.gitignore`: không có mốc hoàn tác | Có mốc hoàn tác; tệp lớn đó vẫn không được sao chép, như trước |

| Mục | Nội dung |
|---|---|
| Thay đổi bạn sẽ thấy | "Luôn cho phép" điều khiển desktop đã chọn ở 2.1.1 trở về trước được hỏi lại một lần sau khi cập nhật |
| Điều khiển desktop trên màn hình của GitHub (`2e6e89c`) | Đạt: macOS ([51547480520](https://github.com/a365ngay/ACVX/actions/runs/51547480520)), Linux X11 ba cấu hình ([51547480488](https://github.com/a365ngay/ACVX/actions/runs/51547480488)): gõ, dán, trả lại chữ đã chép, từ chối dán vào cửa sổ khác |
| CI cả bộ (`2e6e89c`), [51549510564](https://github.com/a365ngay/ACVX/actions/runs/51549510564) | Đỏ sau ba lần chạy, chỉ vì nửa 1/2 trên macOS: hai lần GitHub hết máy Mac, một lần có máy thì hỏng 1 trong 589 bài (`lesson-compare`). Rất có thể do bài thử chia chat ngẫu nhiên, vì chia lệch 9/31 cho đúng lỗi đó; log không ghi cách chia nên chưa chắc chắn. Bài thử đã sửa ở `1e2707c`. Các phần khác đạt |
| CI cả bộ (`1e2707c`), [51564326172](https://github.com/a365ngay/ACVX/actions/runs/51564326172) | Đỏ ở lần chạy đầu, chỉ vì nửa 1/2 trên macOS không có máy. Các phần khác đạt |
| CI cả bộ (`2745dbe`), [51570724147](https://github.com/a365ngay/ACVX/actions/runs/51570724147) | Đỏ: trên Windows Server, bài R3-01 (hai tiến trình cùng cắt, hai tiến trình cùng ghi) thấy tin đã cắt được cất hai lần trong `.rewound`; phần lỗi đọc được không có tin nào bị thiếu. Cách ra lỗi tìm được: chờ khoá quá 1 giây thì vẫn cắt mà không có khoá, nên hai bên cùng cắt; các lượt đó bị đếm hai lần trong thống kê. Đã sửa ngay trong 2.1.2: bên khác còn giữ khoá thì không cắt gì và báo 409. Bài mới với thứ tự cố định đỏ trước, xanh sau khi sửa |
| Review | Bản sửa được hai phiên làm việc khác của cùng dự án đọc lại. Chưa có review độc lập từ bên ngoài |

### Giới hạn và phần chưa thử của 2.1.2

- Windows: chưa lần nào gõ hoặc dán thật trên màn hình bằng phần điều khiển mới. Mới thử biên dịch, khởi động và một lần gõ phím bị từ chối đúng.
- macOS: chưa thử clipboard mà hệ điều hành không cho đọc, clipboard có ảnh hoặc tệp, và máy Mac thật của người dùng.
- Linux: chưa thử trên màn hình thật việc từ chối khi chương trình giữ clipboard trả lời chậm, im lặng hoặc giữ trên 32 MB; chưa thử GNOME, KDE, Cinnamon. Chương trình đưa nội dung chậm hơn 2,5 giây bị từ chối.
- Cửa sổ khác lên trước đúng khoảnh khắc sau lần hỏi cuối, hoặc trong vòng 50 ký tự, thì không chặn được.
- Đừng chạy hai phiên bản ACVX cùng lúc trên cùng dữ liệu. Khoá lịch sử chỉ có tác dụng giữa các chương trình ACVX từ 2.1.2. Chương trình ghi thẳng vào tệp mà không qua khoá (gồm cả 2.1.1 đang chạy bên cạnh) vẫn có thể mất tin, trong khoảnh khắc giữa lần xem cuối và lúc thay tệp: đo được khoảng 18 trên 1.250 tin, ở 2.1.1 là 351.
- Không tài khoản AI thật nào được dùng cho bản này.

## 2.1.3 — sửa các lỗi của review độc lập lần 4

Review lần 4 kết luận NO-GO cho 2.1.2 (`99d29e2`) và `493e103`. Bản này gồm `1e2a9d2` (R4-01 đến R4-04) và `493e103` (ACVX không kẹt trong Node khi thoát trên macOS và Linux). Không có tính năng mới. Trả lời đầy đủ: [acvx-2.1.2-review-round4-response.vi.md](acvx-2.1.2-review-round4-response.vi.md).

| Lỗi ở 2.1.2 | Từ 2.1.3 |
|---|---|
| R4-01: chờ khoá quá 1 giây thì vẫn ghi; tin mất khi bên kia đang thay tệp lịch sử | Không có khoá thì không ghi và không cắt; tin được giữ lại, ghi sau. Những gì vào tệp cũ trong lúc thay được chép sang tệp mới |
| R4-02: server desktop cũ hoạt động lại sau khi cấp quyền mới | Server chỉ có hiệu lực trong lần cấp mà nó được khởi động |
| R4-03 (chỉ ở `493e103`, chưa phát hành): một việc lỗi lúc thoát làm mất lịch sử đang chờ ghi | Mỗi việc lúc thoát chạy riêng |
| R4-04: MCP thoát khi phản hồi chưa được đọc hết | Chờ đọc hết, tối đa 30 giây |
| macOS, Linux: đôi khi ACVX không tắt hẳn khi thoát | Thoát không chờ luồng của Node |
| Linux: thẻ xin quyền đôi khi hiện ở chỗ khuất và không nhận focus. Không có gì được tự duyệt | Gửi tin xong thì khung chat luôn chạy theo cuối |

| Mục | Nội dung |
|---|---|
| Windows 11, Node 24.19.0, mã của `1e2a9d2` | Bộ thử 1.174 bài: 1.162 đạt, 12 bỏ qua, 0 lỗi; remote 19/19. Sau lượt đó có thêm một thay đổi nhỏ ở phần xoá chat, chỉ chạy lại 62 tệp thử liên quan |
| Giao diện (`tools/ui-check.mjs`, Edge) | 22/22 |
| CI cả bộ (`1e2a9d2`), [51762631817](https://github.com/a365ngay/ACVX/actions/runs/51762631817) | Windows, Ubuntu (Node 24 và 22.16) và nửa 2/2 trên macOS đạt. Nửa 1/2 và bài Stop trên macOS bị huỷ, không có kết quả |
| Điều khiển desktop trên Linux X11 của GitHub (`1e2a9d2`), [51762631766](https://github.com/a365ngay/ACVX/actions/runs/51762631766) | Đạt cả ba cấu hình |

Thấy khi CI chạy bản này (Windows, [51764727532](https://github.com/a365ngay/ACVX/actions/runs/51764727532)) và đã sửa luôn: đổi thư mục dự án bị ngắt, rồi ACVX 2.0 đổi cùng thư mục đó và cũng bị ngắt. Nếu đồng hồ của hai chương trình lệch nhau, dự án bị đưa về chỗ cũ dù danh sách dự án đã ghi chỗ mới. Nay ACVX xét theo thứ tự ghi, không theo giờ. Bài học và ghi nhớ được chia theo mốc của cái mới nhất đang có khi việc đổi bắt đầu; lượt CI sau ([51766672913](https://github.com/a365ngay/ACVX/actions/runs/51766672913)) cho thấy cách chia trước đó còn sai khi đồng hồ kia chạy nhanh hơn. Lỗi này có từ trước 2.1.3; ép lệch giờ thì tái hiện đúng lỗi của CI.

Lỗi thẻ xin quyền trên Linux gặp lại khi kiểm bộ cài ([51771889310](https://github.com/a365ngay/ACVX/actions/runs/51771889310), bài cửa sổ Ubuntu) và lần này đã tìm ra nguyên nhân. ACVX coi mọi lần khung chat dịch lên trong vòng 1 giây sau phím Tab là do người đọc cuộn. Bấm Tab, Enter ở một thẻ rồi gửi tin ngay thì lần WebKit tự dịch 18 px cũng bị tính như vậy, nên khung chat thôi chạy theo cuối. Chạy lặp trên cửa sổ WebKitGTK thật ([51773099356](https://github.com/a365ngay/ACVX/actions/runs/51773099356)): mã cũ hỏng 69 trong 289 lượt, mã mới 0 trong 488 lượt.

Thoát ACVX, chạy lặp trên máy của GitHub ([51764736042](https://github.com/a365ngay/ACVX/actions/runs/51764736042), mã của `1e2a9d2`): macOS 1.872 cặp lượt, Ubuntu 4.553 cặp, không lần nào kẹt hay mất tin.

Điều khiển desktop trên `3be29f8`: macOS của GitHub đạt ([51771918165](https://github.com/a365ngay/ACVX/actions/runs/51771918165)), Linux X11 đạt cả ba cấu hình ([51771920617](https://github.com/a365ngay/ACVX/actions/runs/51771920617)).

**Đã phát hành 2026-12-25** từ `b7c148a` (tag `v2.1.3`), là bản mới nhất. Kết quả trên đúng commit đó:

| Kiểm | Kết quả |
|---|---|
| CI cả bộ, [51774521380](https://github.com/a365ngay/ACVX/actions/runs/51774521380) | Windows, macOS, Ubuntu (Node 24 và 22.16) đều đạt |
| Bộ cài, [51778739194](https://github.com/a365ngay/ACVX/actions/runs/51778739194) | Đạt cả chín bài kiểm |
| Điều khiển desktop, [macOS](https://github.com/a365ngay/ACVX/actions/runs/51778742414), [Linux X11](https://github.com/a365ngay/ACVX/actions/runs/51778744940) | Đạt |
| Gói đã ký | Apple chấp nhận công chứng; tệp trên GitHub khớp mã băm với tệp đã ký |

Vài lượt macOS phải xin chạy lại vì GitHub không có máy; không lượt nào trong số đó có bài hỏng.

### Giới hạn và phần chưa thử của 2.1.3

- Nên mở một ACVX trên mỗi thư mục dữ liệu. Bản từ 2.1.2 trở về trước chạy bên cạnh vẫn có thể làm mất tin.
- Tắt cưỡng bức khi tin còn chờ trong bộ nhớ thì mất tin đó.
- Tệp khoá không mở được: không Thử lại, Sửa được; tin vẫn được ghi, không có khoá.
- Review đề nghị tách điều khiển desktop trên macOS và Linux sang bản beta. Bản này giữ tính năng, tắt mặc định, và ghi là thử nghiệm.
- Quay về 2.0.0 vẫn không an toàn; xem README trước khi làm.
- Không tài khoản AI thật nào được dùng cho bản này.

## 2.1.4 — sửa các lỗi của review độc lập lần 5

Review lần 5 kết luận NO-GO cho 2.1.3 (`b7c148a`), với chín lỗi R5-01 đến R5-09. Cả chín tái hiện được trên tag sạch và đã sửa. Không có tính năng mới. Trả lời đầy đủ: [acvx-2.1.3-review-round5-response.vi.md](acvx-2.1.3-review-round5-response.vi.md).

| Lỗi ở 2.1.3 | Từ 2.1.4 |
|---|---|
| R5-01, 02, 08: ACVX bị ngắt thì tin đang chờ có thể mất, lặp hoặc sai thứ tự | Vào lịch sử đúng một lần, đúng thứ tự, kể cả khi bị ngắt giữa lúc ghi |
| R5-03: gói chuyển máy thiếu tin đang chờ | Gói có đủ tin, hoặc không được tạo |
| R5-04: chat khôi phục từ thùng rác có thể về sai thư mục | Về đúng thư mục; không chắc thì hỏi |
| R5-07: lượt đã xong vẫn bị hỏi lại khi có nhiều tin nhập sau nó | Tìm dấu của lượt trong toàn bộ lịch sử |
| R5-05, 06: MCP thoát khi còn việc đang trả lời; một việc lỗi lúc thoát chặn việc khác | Trả lời hết rồi mới thoát; mỗi việc chạy riêng |
| R5-09: gỡ quyền desktop thì thao tác đang chờ vẫn được gửi | Quyền được kiểm ngay trước mỗi lần gửi |

CI chạy lặp trên Windows tìm thêm hai lỗi trong ACVX, đã sửa:

- Khoá lịch sử bận quá 0,25 giây thì chat tạm thời không hiện tin đang chờ. Tin vẫn còn trên đĩa.
- Giờ máy bị chỉnh lùi đúng lúc ACVX đang chờ thì thời gian chờ dài thêm bằng đúng khoảng lùi. Phần chờ khoá lịch sử còn chặn cả chương trình. Nay khoá, dán chữ, dừng agent và thoát ứng dụng dùng đồng hồ chỉ chạy tới.

Lỗi thứ hai lộ ra vì một bài thử (`A01-01`) chạy thật lệnh `date --set=10:00`. Trên máy Windows của GitHub, bài thử có quyền quản trị nên giờ máy bị lùi thật ([51828067642](https://github.com/a365ngay/ACVX/actions/runs/51828067642)). Bài đó nay chỉ đánh giá lệnh này, không chạy. Năm bài thử khác được sửa: bốn bài hỏng khi máy chậm, một bài chờ nhầm một tiến trình đã thoát vì Windows cấp lại số của nó; không bài nào của reviewer bị đổi.

| Mục | Nội dung |
|---|---|
| Chín bài của reviewer, giữ nguyên văn | Đỏ 9/9 trên tag `v2.1.3`; đạt 9/9 với bản này trên Windows, macOS và Ubuntu |
| Windows 11, Node 24.19.0, trước khi đẩy (`30355c6`) | 1.213 bài: 1.201 đạt, 1 lỗi, 11 bỏ qua. Bài lỗi là A02-02 khi máy tải 100%; chạy riêng thì đạt |
| CI cả bộ, trước khi gộp, [51824938505](https://github.com/a365ngay/ACVX/actions/runs/51824938505) | Windows, macOS, Ubuntu (Node 24 và 22.16) đều đạt |
| Lặp nửa bộ thử từng bị treo trên Windows, [51833567187](https://github.com/a365ngay/ACVX/actions/runs/51833567187) | 5/5 lượt đạt; bài cập nhật CLI 180/180 |
| F01 chạy lặp trên máy của GitHub | Windows 200/200 ([51822928139](https://github.com/a365ngay/ACVX/actions/runs/51822928139)), macOS và Ubuntu 100/100 ([51820747251](https://github.com/a365ngay/ACVX/actions/runs/51820747251)) |
| Giao diện (`tools/ui-check.mjs`, Edge) | 22/22 |

**Đã phát hành 2026-12-26** từ `beeecb8` (tag `v2.1.4`), là bản mới nhất. Điều khiển desktop được thử trên `545b8d3`, chỉ khác commit phát hành ở một tệp thử; các kiểm khác chạy trên đúng commit phát hành:

| Kiểm | Kết quả |
|---|---|
| CI cả bộ, [51840983845](https://github.com/a365ngay/ACVX/actions/runs/51840983845) | Windows, macOS, Ubuntu (Node 24 và 22.16) đều đạt |
| Bộ cài, [51842873636](https://github.com/a365ngay/ACVX/actions/runs/51842873636) | Đạt cả chín bài kiểm, gồm nâng cấp từ 2.1.3 và 1.4.30 |
| Điều khiển desktop, [macOS](https://github.com/a365ngay/ACVX/actions/runs/51836298478), [Linux X11](https://github.com/a365ngay/ACVX/actions/runs/51836298515) | Đạt |
| Gói đã ký | Apple chấp nhận công chứng; tệp trên GitHub khớp mã băm với tệp đã ký |

Lượt CI cả bộ trước đó trên `545b8d3` ([51836298573](https://github.com/a365ngay/ACVX/actions/runs/51836298573)) hỏng ở một máy macOS: bài thử cập nhật CLI gỡ chương trình giả trước khi lệnh giả kịp dùng xong. Đã sửa bài thử trong `beeecb8`. Vài lượt macOS phải chạy lại vì GitHub không có máy.

### Giới hạn và phần chưa thử của 2.1.4

- **Bản sửa này chưa được review độc lập lại.** Chủ dự án quyết định phát hành trước.
- Tệp chờ do 2.1.3 để lại đôi khi không cho biết tin đã ghi hay chưa. ACVX dựa vào giờ sửa tệp và giữ bản gốc trong `chat-left/doubt`; chưa có thông báo trong ứng dụng.
- Nên mở một ACVX trên mỗi thư mục dữ liệu. Tắt cưỡng bức khi tin còn chờ trong bộ nhớ thì mất tin đó.
- Chưa thử: Node 22.16 trên Windows và macOS, ổ exFAT thật, mất điện, tài khoản AI thật, điều khiển desktop trên máy Mac và Linux của người dùng.
- Điều khiển desktop trên macOS và Linux vẫn là thử nghiệm, tắt mặc định.
- Vài chỗ chờ khác (Android, tiện ích trình duyệt, cập nhật CLI, lập chỉ mục lịch sử) vẫn theo giờ máy.
- Quay về 2.0.0 không an toàn.

## 2.1.5 — code mode (thử nghiệm)

Có trong bản này theo yêu cầu của chủ dự án. Không thuộc mốc nào của kế hoạch 2.x. Mặc định tắt; công tắc ở Cài đặt → Ngữ cảnh & chi phí.

Khi bật, agent có thêm một công cụ: viết một đoạn JavaScript để tìm và đọc nhiều tệp trong một lần gọi, rồi chỉ nhận phần đoạn mã trả về. Dùng được với Claude (cả GLM, DeepSeek), Codex và Gemini. Antigravity và ZCode không nhận công cụ riêng cho từng chat.

| Lớp chặn | Cách làm |
|---|---|
| Đoạn mã chạy ở đâu | Tiến trình Node riêng với `--permission`, môi trường rỗng, bên trong một `vm` chỉ trao đổi chuỗi (`src/code/sandbox.mjs`) |
| Hết giờ, bị dừng, hoặc ACVX bị tắt cưỡng bức | Một tiến trình canh ở giữa tắt nó (`src/code/guard.mjs`) |
| Đọc gì | Chỉ tệp trong thư mục dự án, không đi theo liên kết, bỏ qua tệp có thể chứa bí mật (`src/code/files.mjs`) |
| Khi bạn đã giới hạn việc đọc | Lượt đó không có code mode (`src/code/mode.mjs`) |

Một agent review độc lập đã tấn công phần này năm vòng trước khi phát hành. Vòng đầu tìm ra tám vấn đề, trong đó hai nghiêm trọng: chạy nhầm `git.exe` nằm trong dự án, và mở đường dẫn mạng trước khi kiểm tra. Vòng bốn (`2ac9610`) không còn gì từ mức vừa trở lên. Sau vòng đó bộ canh giờ được chuyển từ luồng phụ sang tiến trình riêng, theo nhận xét của chính vòng này; vòng năm kiểm riêng thay đổi ấy (`4569332`, chỉ trên Windows) và không tìm thấy gì.

| Kiểm, trên Windows 11, Node 24.19.0 | Kết quả |
|---|---|
| Bài thử của code mode | 12/12 |
| Claude Code 2.1.358, Codex 0.180.0 (app-server), Gemini CLI 0.74.1 thật, nối vào API giả trên cùng máy | Bật: gọi được công cụ mà không hỏi, `.env` bị từ chối. Tắt: không có công cụ |
| 12 đoạn mã cùng lúc; 80 lần liên tiếp | Không lỗi |
| Tắt cưỡng bức chương trình gọi khi đoạn mã đang lặp vô tận | Không còn tiến trình nào |
| Giao diện (`tools/ui-check.mjs`, Edge) | 22/22, trước các sửa đổi theo review (không đụng giao diện) |

**Đã phát hành 2026-12-26** từ `4569332` (tag `v2.1.5`), là bản mới nhất:

| Kiểm | Kết quả |
|---|---|
| CI cả bộ, [51896096703](https://github.com/a365ngay/ACVX/actions/runs/51896096703) | Windows, macOS, Ubuntu (Node 24 và 22.16) đều đạt |
| Bộ cài, [51897437950](https://github.com/a365ngay/ACVX/actions/runs/51897437950) | Đạt cả chín bài kiểm, gồm nâng cấp từ 2.1.4 và 1.4.30 |
| Gói đã ký | Apple chấp nhận công chứng; tệp trên GitHub khớp mã băm với tệp đã ký |

### Giới hạn và phần chưa thử của 2.1.5

- Chưa đo code mode tiết kiệm được bao nhiêu token. Chưa thử với tài khoản AI thật, và với CLI thật trên macOS, Linux.
- `--permission` của Node 22 và 24 không chặn mạng. Đoạn mã không có mạng vì trong `vm` không có hàm nào để mở kết nối.
- Tệp bí mật được nhận ra theo tên. Tệp có tên bình thường mà chứa bí mật thì vẫn đọc được, như với công cụ đọc của chính agent.
- Quy tắc giới hạn việc đọc đặt ở chỗ ACVX không biết thì không được nhận ra. Khi có hook cho mọi công cụ hoặc tệp chính sách của Gemini, ACVX tắt code mode cho chắc.
- Gemini CLI trên Windows đôi khi sập lúc thoát, sau khi đã trả lời xong; ACVX báo lượt đó lỗi. Bản 2.1.4 cũng vậy (1/12 lượt thử). Chưa sửa.
- Các giới hạn của 2.1.4 vẫn còn nguyên.
