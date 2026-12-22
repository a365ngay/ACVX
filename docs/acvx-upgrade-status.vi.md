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
