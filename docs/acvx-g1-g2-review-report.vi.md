# Báo cáo G1 + G2 — Tiếp tục công việc có kiểm soát (ACVX 1.6.3 → mốc 1.6.4–1.6.5)

> Báo cáo này dành cho review độc lập trước khi làm G3. Mọi kết luận kèm lệnh, test hoặc vị trí mã. Chưa commit, chưa push, không đổi version, README hay phần Buy Me a Coffee.

## 1. Bối cảnh và môi trường

- Checkout ban đầu ở nhánh `leftovers` (1.5.1), đi sau `v1.6.3` 66 commit. Làm việc trên nhánh mới `acvx-g1-g2-resume` tạo từ `next-1.6.0` @ `5556ba0` (= `v1.6.3` `827bebe` + 1 commit trạng thái). Nhánh `leftovers` và 4 file chưa theo dõi của người dùng giữ nguyên.
- Windows 11 Pro 10.0.26300, Node v24.19.0, npm 11.17.0. Không cần cài dependency.
- Chỉ dùng CLI giả, repo Git tạm, `ACM_HOME` tạm (`test/helpers.mjs` `makeSandbox`). Không đọc khoá, lịch sử hay `~/.acm` thật. ACVX thật đang chạy trên máy không bị đụng tới.
- Knowledge graph `.ua/` đang ở commit `2287a27` (cũ 154 commit). Không chạy lại phân tích (tốn nhiều token); đọc trực tiếp mã thay thế.

## 2. Đường đi của một lượt (tên hàm thật)

```
POST /api/chats/:id/send  ─┐
POST /api/chats/:id/resume ├─► server.mjs streamTurn()
startup resumeInterrupted ─┘     │ running.has / running.set (đồng bộ, khoá 1 lượt/chat)
                                 │ chat.pendingTurn = {text, at, auto, turn, …} → saveChat
                                 │ followRun(c, chatId, turnId)  → <chat>.run {turn, phase, open[]}
                                 │ cpSnapshot (pre)  → keepPending(p.pre)
                                 │ run.started()     → phase 'run'
                                 ├─► orchestrator.mjs sendMessage → sendMessageOnce   (chat đơn)
                                 │     vòng tài khoản: pickProfile → runTurn (runners.mjs)
                                 │       sự kiện: tool (bắt đầu) / tool-end (kết quả) / text
                                 │       quota|auth → markLimited → [MỚI] stepTracker quyết định
                                 └─► team.mjs runTeam → runAgent (mỗi vai, vòng tài khoản riêng)
                                 finally: xoá pendingTurn, run.over(), settleSending, flushQueue
Khởi động: server.mjs → recover.mjs recoverInterrupted → recoverOne → whyAsk → resumeDecision
           → chat.interrupted {text, ask?, steps?} → tự chạy nếu !ask && auto<1 && <24h && bật
```

Phân biệt bằng chứng: **sự kiện bắt đầu** = `tool`; **kết quả công cụ** = `tool-end` với status `ok`/`error`/`refused`; `stopped`/`unknown` **không phải kết quả** (runner tự đóng bước còn mở khi CLI kết thúc — `tool-events.mjs` `finish()`); **kết quả agent** = `res.ok/res.text`, không chứng minh lệnh thành công; **đã ghi đĩa** = `pendingTurn` trong meta chat + file `.run`.

## 3. Phản biện kế hoạch dựa trên mã thực tế

1. Kế hoạch giả định cần "ledger ý định trước khi phát lệnh". Thực tế ACVX **không phát lệnh**: CLI tự thực thi, ACVX chỉ thấy sự kiện. Ledger đúng nghĩa chỉ khả thi ở đường duyệt công cụ (`requestApproval`). Đợt này dùng ledger quan sát (bước bắt đầu/kết thúc) + quy tắc thận trọng; phần chặn ở approval để lại (T1).
2. Kế hoạch đặt R05 là rủi ro chính; mã 1.6.3 đã an toàn (kiểm và đặt `running` đồng bộ, xoá `interrupted` khi lượt bắt đầu). Rủi ro lớn hơn nằm ở **failover giữa tài khoản** (F1, F2) và **một bản ghi hỏng chặn phục hồi toàn bộ** (F3) — kế hoạch không nêu.
3. "Không coi Git diff rỗng là bằng chứng" — đồng ý; checkpoint hiện có chỉ dùng để hiển thị/hoàn tác, không dùng để quyết định tự chạy. Giữ nguyên.
4. Đề xuất "ID xuyên suốt retry": đã có `turn` id (pendingTurn), id queue (UUID), id bước (`toolTracker` `run-n`), `attemptOf` cho từng lần thử. Không thêm ID mới; R12 xác nhận không gộp theo nội dung prompt.
5. Đổi hành vi cần review: dữ liệu `pendingTurn` thiếu `turn` (ACVX rất cũ) trước đây tự chạy lại, nay phải hỏi (theo dòng "Dữ liệu cũ thiếu dấu vết" của kế hoạch). Failover khi bước chưa có kết quả trước đây tự chuyển tài khoản, nay dừng và hỏi — có thể làm người dùng thấy "dừng nhiều hơn" khi CLI bị cắt giữa bước.

## 4. Thay đổi

| File | Thay đổi |
|---|---|
| `src/step-ledger.mjs` (mới, ~90 dòng) | `READS`/`isReadStep`; `stepTracker()` theo dõi bước có thể tác động: chỉ `ok`/`error`/`refused` là kết quả; `stepNames`, `stepDetail` (1 dòng, ≤160 ký tự, che chuỗi giống khoá); **`resumeDecision()` — một quy tắc dùng chung** cho restart, "Tiếp tục", failover; `stepNote()` văn bản bàn giao. |
| `src/web/recover.mjs` | `followRun` dùng `stepTracker`, chỉ ghi khi trạng thái đổi, **ghi lỗi → xoá `.run`** (F4), nhận `{ write }` để test; `whyAsk` → `resumeDecision`, đọc `.run` hỏng = `unknown` (F3), thiếu `turn` = `unknown` (F5); `recoverInterrupted` cô lập lỗi từng chat (`recoverOne`); lưu `interrupted.steps` (chỉ tên). |
| `src/orchestrator.mjs` | Mỗi lần thử có `stepTracker`. Quota/auth: bước mở → **dừng**, `error.kind = 'uncertain'`, đặt `chat.interrupted {ask:'step', steps, why, auto:1}` để có nút "Tiếp tục" (F2); không bước mở → bàn giao danh sách bước đã xong + đoạn cuối lời agent trước cho tài khoản sau (F1). Stop khi đang chuyển tài khoản → không gọi CLI, lịch sử giữ lần thử trước với `cut: 'stopped'` (F6). `buildPrompt` nhận `interrupted` dạng chuỗi. |
| `src/team.mjs` | `runAgent`: như trên, trả `{uncertain:true}`; `work()`: giữ worktree `keepWorktree(path,'uncertain')` thay vì xoá; probe lane tương tự; **vòng sửa không giao lại task `uncertain`**. |
| `src/web/server.mjs` | `resumeInterrupted`: lời nhắc nêu nguyên nhân (tắt / hết quota / mất đăng nhập) và liệt kê bước chưa rõ. |
| `src/team-copies.mjs`, `public/team-copies.js` | Lý do giữ bản sao `uncertain` + nhãn UI. |
| `public/app.js` | Gợi ý "Có bước chưa rõ…" kèm tên bước. |
| `public/catalog.js`, `public/server-text.js` (+ bản `remote/`) | 1 nhãn × 10 ngôn ngữ; 6 thông báo server có bản tiếng Anh. |

Tương thích dữ liệu: chỉ thêm trường tùy chọn (`interrupted.steps`, `interrupted.why`, `why: "uncertain"`). Không đổi schema, không migration.

## 5. Kiểm chứng

| Lệnh | Trước | Sau |
|---|---|---|
| `npm test` | 638 test · 632 đạt · 0 lỗi · 6 skip · 84 s | 654 · 648 · 0 · 6 skip (giống) · 91 s |
| `node --test test/safe-resume.test.mjs` | 15 · 2 đạt · 13 lỗi | 16 · 16 đạt (lặp 3 lần + trong bộ đầy đủ) |
| `git diff --check` | — | sạch |
| Quay lui (script tạm): mã 1.6.3 đọc dữ liệu mới | — | đọc được; không tự chạy lượt có `ask`; `POST /resume` 200 |
| R05 trên mã 1.6.3 (script tạm, 5 lần) | 1 bên nhận / 5 | (giữ nguyên) |

Ghi chú trung thực về lần chạy "trước sửa":
- R12 và R06 (tắt tự chạy) đỏ **dây chuyền** do F3 (file `.run` hỏng của R07 cùng `ACM_HOME`) — chính là minh chứng F3; bản thân hai ca này đã đúng từ trước.
- R05 lần đầu đỏ do môi trường test (thư mục làm việc lớn, dùng chung); đổi sang thư mục nhỏ thì đạt, và xác nhận trên mã gốc. Hiện tượng 409 với thư mục lớn **chưa tái hiện riêng được** — ghi nhận, chưa kết luận.
- Trong lúc chạy bộ đầy đủ, phát hiện hồi quy do chính thay đổi của đợt: chặn Stop ở cả lần gọi đầu làm mất tin nhắn khỏi lịch sử (`web.test.mjs` treo). Đã thu hẹp về đúng ca chuyển tài khoản.

Test cũ phải sửa (do đổi hành vi có chủ đích, giữ ý định ban đầu):
- `crash-points.test.mjs` "another account … hears that steps ran": thêm `tool-end ok` (không có kết quả thì nay dừng).
- `resume.test.mjs` và `switches.test.mjs`: ca tự tiếp tục nay có `turn` + file `.run` (ca thiếu dấu vết nay phải hỏi, xem R07).

## 6. Rủi ro còn lại

- **CLI thật chưa kiểm**: chỉ dùng CLI giả + `toolTracker` thật. Nếu một CLI báo quota **giữa** bước (trước `tool-end ok`), failover sẽ dừng thường xuyên hơn; cần đo trên CLI thật.
- `READS` theo tên: công cụ MCP và shell chỉ đọc bị coi có tác động → hỏi nhiều hơn cần.
- T2 (Team không có nút tiếp tục), T3 (mobile), T6 (`desktop.yml`) — xem `docs/acvx-upgrade-status.vi.md`. T1 và T4 đã xử lý ở lượt 2 (commit sau `f7e899b`).
- macOS/Linux, Node 22.16, UI desktop sau restart: chưa kiểm chứng tại máy này.

## 7. Quay lui

`git switch next-1.6.0` (hoặc `git checkout next-1.6.0 -- src test remote` và xoá `src/step-ledger.mjs`, `test/safe-resume.test.mjs`). Dữ liệu đã ghi bởi bản mới vẫn đọc được ở 1.6.3; lượt đang chờ xác nhận (`ask`) không bị tự bật lại khi quay lui (đã thử).

## 8. Câu hỏi cho reviewer

1. Chấp nhận việc dừng failover khi bước chưa có kết quả (an toàn hơn, nhưng có thể gián đoạn nhiều hơn) hay cần ngưỡng/tùy chọn?
2. Đã chặn duyệt công cụ khi không ghi được ledger (T1): reviewer xác nhận thông báo và phạm vi (bước chỉ đọc vẫn được phép)?
3. Dữ liệu `pendingTurn` thiếu `turn` nay phải hỏi — có chấp nhận cho người nâng cấp từ bản rất cũ?
4. Thứ tự G3: bắt đầu từ bản ghi kết quả kiểm chứng gắn checkpoint (`checkpoint.mjs` `turnChanges`, `team-evidence.mjs` `checkWatcher`).
