# ACVX 2.1.1 — Trả lời review độc lập lần 2

Ngày: 2026-12-23. Người làm: Claude (theo prompt "ACVX 2.1.1 — Independent Review Round 2 Remediation").
Tài liệu này để reviewer lần 3 kiểm. Không mục nào ở đây tự nhận `VERIFIED_FIXED`: cột trạng thái chỉ ghi việc đã làm và bằng chứng đã có.

Chưa làm và không tự làm: đổi số phiên bản, tag, push, chạy CI, phát hành, đổi Latest. `package.json` vẫn là `2.1.0`. Mọi commit dưới đây chỉ nằm trên nhánh `main` ở máy này.

## 1. SHA trước và sau từng nhóm

Mã reviewer đã kiểm: tag `v2.1.0` = `7ce85e8c4b9d0594869d9ea58bb700a9caa4d9fe`. Đã đối chiếu trước khi làm.
Lúc bắt đầu, `main` ở `3542735`; một phiên làm việc khác trên cùng thư mục đã thêm `9d6091e` (chỉ thêm lời chẩn đoán cho bài A05-03 và một dòng tài liệu) trước nhóm đầu tiên. Từ `v2.1.0` tới `9d6091e` không có thay đổi nào trong `src/`.

| Nhóm | Nội dung | Trước | Sau |
|---|---|---|---|
| R0 | Tái hiện trên `v2.1.0` sạch + bản vá reviewer | `7ce85e8` | không commit |
| R1 | N01, N02 (F04, F11): thay tệp có điều kiện | `9d6091e` | `8ae0b21763212a0590715f829f9c63ee16539e28` |
| R2 | N03 (F07): bản sao chat | `8ae0b21` | `9518ffa7bed765792f4f34069f3c05f85b21f58d` |
| R3 | N04, N05: quyền desktop | `9518ffa` | `3ada390912f9d8bb08db42beac8f63da20599d74` |
| R4 | Claude chờ sẵn và MCP; F03 | `3ada390` | `1c0973b035bfddd3b042d95e083dc70488264512` |
| R5 | F12, mặc định tự dọn, N07 (công cụ quay lui) | `1c0973b` | `19b95d87fb610e63951df88338c0954cb1185151` |
| R6 | N06 (F16), chất lượng bài thử | `19b95d8` | `d67f854069fdce73e2271e2d138e34674cf03792` |
| R7 | README, tài liệu, báo cáo này | `d67f854` | commit chứa tệp này |

Tổng từ `9d6091e` tới `d67f854`: 35 tệp, +1.115 / −121 dòng.

## 2. R0 — tái hiện

Giải nén `v2.1.0` sạch, áp `ACVX-2.1.0-review.patch` của reviewer, chạy qua `node tools/test-run.mjs` trên Windows 11, Node 24.19.0. Cả bốn bài của reviewer đỏ, mã thoát 1:

| Bài reviewer | Kết quả trên `v2.1.0` |
|---|---|
| `reviewer undo` (`test/store-lock.test.mjs`) | tệp còn `pre`, phải là `user save` |
| `reviewer import` (`test/take-in-cut.test.mjs`) | tin vừa thêm mất: `false !== true` |
| `reviewer failed write retry`, `reviewer disk` (`test/chat-copies.test.mjs`) | hash bản sao `d74b1dba…` khác hash chat `65bd8988…` |

Kết luận: reviewer đúng ở cả ba mục `NOT_FIXED`. Lỗi không riêng Linux.

Chỗ tôi không đồng ý với reviewer, có bằng chứng:

- Reviewer ghi chưa có bài thử tích hợp cho Claude chờ sẵn khi MCP đổi. Bài đó đã có ở `v2.1.0` (`test/turn-timing.test.mjs`, bài "a real run: why it had a kept process or not", đoạn bật điều khiển desktop giữa hai tin: `warm` là `changed` rồi `hit`). Phần còn thiếu thật là: đổi thứ tự khoá, thêm/bớt/sửa nối tiếp, và điều gì xảy ra với phiên. Đã bổ sung ở R4, và bài mới tìm ra một lỗi thật (mục 4, R4).
- Reviewer hỏi phía điện thoại có thêm được quyền desktop không. Đọc `src/remote-view.mjs`: không có thao tác quản lý MCP nào, và việc duyệt từ điện thoại chỉ duyệt từng bước, không có "luôn cho phép". Đây là kết luận từ đọc mã, chưa có bài thử riêng.

## 3. Bảng F01–F18

Cột "Review 2" là kết luận của reviewer. Cột "Sau đợt này" là việc đã làm, không phải lời tự công nhận.

| Mã | Review 2 | Sau đợt này | Bằng chứng / còn lại |
|---|---|---|---|
| F01 | PARTIAL | Không đổi | Vẫn là danh sách tên lệnh và regex. Không có trường hợp đỏ mới nào được nêu nên không sửa mò. Còn mở |
| F02 | VERIFIED_FIXED | Không đổi | — |
| F03 | PARTIAL | Đã sửa, chờ kiểm | `src/step-ledger.mjs`: đọc lại tệp không còn khép một lần sửa lỗi; chỉ một lần sửa chính tệp đó thành công sau đó mới khép. Bài `F03: an edit that failed is settled by an edit of that file…` |
| F04 | NOT_FIXED | Đã sửa, chờ kiểm | R1. Bài reviewer xanh, không đổi kỳ vọng. Còn một khoảng hở không khoá được, xem mục 9 |
| F05 | VERIFIED_FIXED | Không đổi | — |
| F06 | PARTIAL | Không đổi | Chuẩn hoá chữ thường trên Windows còn nguyên. Còn mở |
| F07 | NOT_FIXED | Đã sửa, chờ kiểm | R2. Hai bài reviewer xanh, không đổi kỳ vọng |
| F08 | VERIFIED_FIXED | Không đổi | — |
| F09 | VERIFIED_FIXED | Không đổi | — |
| F10 | PARTIAL | Không đổi | Các trường hợp PID còn lại chưa xử lý. Còn mở |
| F11 | NOT_FIXED | Đã sửa, chờ kiểm | R1. Bài reviewer xanh, không đổi kỳ vọng |
| F12 | PARTIAL | Thu hẹp, chờ kiểm | R5: khoảng hở trước khi ghi số tiến trình npm. Vẫn PARTIAL theo đánh giá của tôi: xem mục 9 |
| F13 | VERIFIED_FIXED | Không đổi | — |
| F14 | VERIFIED_FIXED | Không đổi | — |
| F15 | PARTIAL | Không đổi | Chưa có máy macOS; trên Windows chưa viết bài filesystem riêng. Còn mở |
| F16 | PARTIAL | Đã sửa nguyên nhân tái hiện được, chờ kiểm | R6: `NODE_USE_ENV_PROXY`. Tái hiện đỏ đúng như reviewer, rồi xanh |
| F17 | VERIFIED_FIXED | Không đổi | — |
| F18 | PARTIAL | Không đổi | Chưa có bài vận hành trình duyệt. Còn mở |

## 4. Bảng N01–N07

| Mã | Reviewer nêu | Tôi kết luận | Đã làm | Bài thử |
|---|---|---|---|---|
| N01 | Hoàn tác ghi đè khi thử lại rename | Đúng, tái hiện | `renameOver(from, to, { still })` (`src/fsx.mjs:79`) hỏi lại trước **mỗi** lần thử; `replaceFile` (`src/checkpoint.mjs:463`) so dấu vết tệp (kích thước, mtime, ctime, inode) và đường dẫn còn trống. Tệp chỉ đọc trên Windows: gỡ thuộc tính, xem lại, và đặt lại chỉ đọc nếu bỏ dở | 4 bài `N01:` + bài reviewer, `test/store-lock.test.mjs` |
| N02 | Nhập lịch sử làm mất tin khi thử lại | Đúng, tái hiện | `settle` (`src/take-in.mjs`) xem lại phiên bản đích trước mỗi lần thử, tối đa 5 vòng, hết thì cất bản của gói sang bên thay vì ghi đè. Chat mới được tạo bằng `linkSync` độc quyền; ổ không có hard link thì giữ chỗ bằng `open('wx')`. `version` thêm `ctimeNs` | 4 bài `N02:` + bài reviewer, `test/take-in-cut.test.mjs` |
| N03 | Bản sao sai nhưng báo đúng | Đúng, tái hiện | Trạng thái "đã đối chiếu" chỉ được ghi sau khi bản sao ghi xong (`beginCompare` / `endCompare`, `src/chats.mjs:282–293`). Manifest có `rule: 2`; manifest không có dấu này (do 2.1.0 ghi) bị coi là chưa đối chiếu và được so lại toàn bộ một lần. `check` trả thêm `differed`, `differs` | 6 bài `N03:` + 2 bài reviewer, `test/chat-copies.test.mjs` |
| N04 | Bật quyền desktop không cần xác nhận ở tầng dịch vụ | Đúng | `addPreset` (`src/mcp.mjs:61`) từ chối (409) nếu không có đúng từ xác nhận của thứ được thêm: `desktop-view`, `desktop`, `desktop+codex`. `addServer` từ chối `desktop-mcp.mjs` đi đường khác. Dòng lệnh hỏi, hoặc cần `--yes`. Server desktop đọc lại cài đặt trước mỗi thao tác (`grantNow`, `src/desktop-mcp.mjs:122`): gỡ trong Cài đặt thì agent đang chạy bị từ chối ở bước kế tiếp | 4 bài `N04:`, `test/desktop-grant.test.mjs` |
| N05 | "Luôn cho phép" quá rộng, sống lâu hơn quyền | Đúng | Khoá luật tách `mcp:desktop:view` và `mcp:desktop:control` (`src/web/server.mjs:224`). Gỡ hoặc đổi preset thì xoá các luật này (`dropAllowRules`, `src/chats.mjs:75`) | bài `N05:`, `test/desktop-grant.test.mjs` |
| N06 | Bài cách ly đỏ sau proxy | Đúng, tái hiện: `0 !== 'ENETUNREACH'`, "1x proxy provider.invalid:443" | `tools/test-env.mjs:21` lọc cả `NODE_USE_ENV_PROXY`. Bài A07-02 chạy hai lần: môi trường thường và môi trường có proxy | `test/isolation.test.mjs` 7/7 ở cả hai |
| N07 | Công cụ quay lui chấp nhận kết quả suy giảm | Đúng | `tools/rollback-check.mjs` tách bốn kết luận: `DATA_INTACT`, `FUNCTIONAL_COMPATIBILITY`, `PERMISSION_COMPATIBILITY`, `NOT_VERIFIED`. Bước C đòi `differs === 0` | Kết quả ở mục 8 |

Thêm trong R4 và R5, ngoài danh sách N:

- **R4, lỗi thật do bài mới tìm ra:** cùng một danh sách MCP nhưng viết theo thứ tự khoá khác làm Claude chờ sẵn bị mở lại vô ích. `mcpStamp` và chữ ký tiến trình nay không phụ thuộc thứ tự (`inOrder`, `src/lazy-config.mjs:57`; `src/runners.mjs:397`). Bài `review 2: MCP servers added, removed and changed between two messages of a kept claude…` kiểm: tiến trình mới cho tin kế tiếp, cùng phiên, không thêm quyền nào.
- **R5, lỗi thật do bài mới tìm ra:** khi không ghi được `storage.auto: false`, cấu hình trong bộ nhớ đã bị đổi trước nên lần sau không ghi lại nữa. Nay chỉ tính là đã ghi khi ghi thành công (`src/storage.mjs`). Bài `review 2: "do not tidy by itself" could not be written down…`.
- **R5, F12:** ghi chú cài đặt kiểu mới (`v: 2`) được viết trước khi gọi npm, số tiến trình được viết ngay sau. ACVX bị tắt giữa hai lúc đó thì bản chạy sau thấy ghi chú chưa có số: nó chờ, không cài đè và không kết thúc tiến trình nào (`unwritten`, `src/cli-update.mjs:232`).

## 5. Tệp đã đổi

| Commit | Tệp |
|---|---|
| `8ae0b21` | `src/checkpoint.mjs` (+31), `src/fsx.mjs` (+9), `src/take-in.mjs` (+68), `test/store-lock.test.mjs` (+87), `test/take-in-cut.test.mjs` (+109) |
| `9518ffa` | `src/chat-copies.mjs` (89), `src/chats.mjs` (27), `src/web/public/storage.js`, `src/web/public/catalog.js`, `remote/public/catalog.js`, `test/chat-copies.test.mjs` (162) |
| `3ada390` | `src/mcp.mjs` (60), `src/desktop-mcp.mjs` (30), `src/chats.mjs` (19), `src/web/server.mjs` (11), `bin/acm.mjs` (19), `src/library.mjs`, `src/web/public/settings.js`, hai `catalog.js`, hai `server-text.js`, `test/desktop-grant.test.mjs` (mới, 223), `test/desktop.test.mjs`, `test/web.test.mjs` |
| `1c0973b` | `src/lazy-config.mjs`, `src/runners.mjs`, `src/step-ledger.mjs`, `test/step-ledger.test.mjs`, `test/turn-timing.test.mjs` (+51) |
| `19b95d8` | `src/cli-update.mjs` (+19), `src/storage.mjs`, `tools/rollback-check.mjs` (+34), `test/cli-update-lock.test.mjs` (+30), `test/fresh-defaults.test.mjs` (+25) |
| `d67f854` | `tools/test-env.mjs`, `test/isolation.test.mjs`, `test/cli-update-lock.test.mjs`, `test/safe-resume.test.mjs` |
| R7 | `README.md`, `README.vi.md`, `docs/acvx-upgrade-status.vi.md`, tệp này, `test/take-in-cut.test.mjs` (chỉ thêm lời chẩn đoán) |

Xem từng dòng: `git show <sha>`.

## 6. Bài thử đỏ trước, xanh sau

"Mã cũ" là `v2.1.0` sạch; bài mới được chép sang đó rồi chạy.

| Nhóm | Trên mã cũ | Trên mã mới |
|---|---|---|
| R1 | 43 trong 47 bài N01/N02 và reviewer (tính cả các bài cũ cùng tệp khớp bộ lọc) đỏ; 2 bài reviewer nằm trong số đỏ | `store-lock` + `take-in-cut` + `take-in` + `checkpoint`: 107/107 |
| R2 | 2 bài reviewer đỏ. Sáu bài `N03:` không nạp được trên mã cũ vì dùng hàm mới (`compareCopy`), nên bằng chứng đỏ của nhóm này là hai bài của reviewer | `chat-copies` + `chats` + `web`: 60/60 |
| R3 | Bài mới dùng API mới nên không chạy được trên mã cũ; trên mã cũ, `POST` preset desktop không cần xác nhận (đọc mã, `src/web/server.mjs` của `v2.1.0`) | `desktop-grant` 5/5; `web` + `desktop` + `mobile-chat` 46/46; `remote/` 19/19 |
| R4 | Trường hợp đổi thứ tự khoá đỏ trước khi sửa `sig` (mở lại tiến trình khi không cần) | `turn-timing` + `step-ledger` + `lazy-mcp` + `safe-resume`: 45/45 |
| R5 | Bài khoảng hở npm đỏ; bài `storage.auto` đỏ | Các bài CLI 37/37; `fresh-defaults` + `storage` + `checkpoint-tidy` 24/24 |
| R6 | A07-02 đỏ khi có `NODE_USE_ENV_PROXY=1` | `isolation` 7/7 ở cả hai môi trường; `cli-update-lock` 18/18; `safe-resume` 23/23 |

Cả bộ trên mã cuối: xem mục 7.

## 7. Bài thử đã đổi, đã bỏ qua; kết quả cả bộ; CI

**Không bài nào bị xoá, bị thêm `skip`, bị giảm kiểm tra hay bị nới thời gian.** Bốn bài của reviewer được áp nguyên văn, không sửa kỳ vọng.

Bài cũ có đổi kỳ vọng, và lý do:

| Tệp | Đổi gì | Vì sao |
|---|---|---|
| `test/chat-copies.test.mjs` (3 chỗ) | Kết quả `check` thêm `differed: 0, differs: 0` | `check` trả thêm hai trường; kiểm tra chặt hơn, không lỏng hơn |
| `test/web.test.mjs` | Thêm preset desktop phải gửi từ xác nhận; thiếu thì 409 | N04: hành vi mới là điều reviewer yêu cầu |
| `test/desktop.test.mjs` | `desktop` áp cho `claude`; `desktop-view` cho `claude`, `codex` | N04: xem **quyết định sản phẩm** ở mục 9 |
| `test/step-ledger.test.mjs` (F03) | Đọc lại tệp không còn khép lần sửa lỗi | Đúng điểm reviewer nêu ở F03; kỳ vọng cũ chính là lỗi |
| `test/cli-update-lock.test.mjs` (2 chỗ) | `sleep(300)` thành chờ đúng ghi chú có số (`numbered()`) | Chờ sự kiện thay vì đếm thời gian; kiểm tra sau đó giữ nguyên |
| `test/isolation.test.mjs` | A07-02 chạy hai lần (thường, và có proxy) | N06 |
| `test/turn-timing.test.mjs` | Agent giả ghi `started.jsonl`, biết "slow answer" | Để bài mới đếm số lần khởi động |
| `test/take-in-cut.test.mjs` (F11-05) | Hai lần "làm tiếp" nay phải trả kết quả, và lỗi của chúng được in ra | Trước đó lần đầu không được kiểm, lần hai hỏng mà không nói vì sao. Chặt hơn |

Bài bị bỏ qua: 6 bài chỉ có nghĩa trên macOS và Linux, như ở 2.1.0. Ba bài mới chỉ chạy trên Windows: hai bài `N04` (qua server và qua dòng lệnh) và bài `N01` về tệp chỉ đọc. Trên macOS và Linux chúng được bỏ qua, có ghi lý do.

**Cả bộ trên mã cuối** (`d67f854` + README, Windows 11, Node 24.19.0, ba phần chạy lần lượt, `--test-concurrency=3 --test-timeout=180000`):

| Phần | Bài | Đạt | Lỗi | Bỏ qua | Mã thoát |
|---|---:|---:|---:|---:|---:|
| 1/3, lần 1 | 392 | 391 | **1** | 0 | 1 |
| 1/3, lần 2 | 392 | 391 | **1** | 0 | 1 |
| 1/3, lần 3 | 392 | 392 | 0 | 0 | 0 |
| 2/3 | 295 | 293 | 0 | 2 | 0 |
| 3/3 | 408 | 404 | 0 | 4 | 0 |

Tổng 1.095 bài (2.1.0: 1.017). Không lần nào tìm cách ra ngoài máy.

**Bộ thử chưa xanh ổn định.** Phần 1/3 đỏ ở 2 trong 3 lần chạy, cùng một bài: `F11-05, 06, 07: you write in your chats after an import was cut off and before it goes on…` (`test/take-in-cut.test.mjs`). Lần 1 bài chỉ báo `Cannot read properties of null`; tôi thêm lời chẩn đoán (kiểm tra thêm, không bớt) và lần 2 cho thấy nguyên văn:

```
ended at 41: chat aaaa0004 data <: going on ended with an error:
Nhập chưa xong: EPERM: operation not permitted, rename '…\_import\…\aaaa0004.new' -> '…\chats\aaaa0004.jsonl'. Dữ liệu cũ còn nguyên. ACVX sẽ làm tiếp phần còn lại khi mở lại…
```

Tức lần "làm tiếp" bị Windows từ chối rename đè lên tệp chat mà bài thử vừa ghi thêm vài mili giây trước, sau đủ sáu lần thử (khoảng 600 ms). Về dữ liệu thì đúng như lời báo: không mất gì, lần sau làm tiếp được. Nhưng bài thử đòi làm tiếp xong ngay, và nó đỏ.

Đã làm để tìm nguyên nhân, và kết quả:

- Chạy riêng bài này 6 lần với `ACVX_ROUNDS=100` (đủ mọi bước cắt): 6/6 đạt.
- Chạy `take-in-cut` + `take-in` bốn bản cùng lúc, ba vòng: 12/12 đạt. Chạy cạnh `store-lock`, `turn-timing` với `--test-concurrency=3`: 2/2 đạt.
- Đọc mã bài thử và `appendChatTranscript`: không thấy chỗ nào để tệp mở.
- Lần 3 của phần 1/3 chạy với một đoạn đo tạm trong `writeLines` (đã gỡ, không commit) để ghi tệp bị giữ bao lâu: lần đó không gặp `EPERM` nào, nên không có số đo.

**Chưa rõ nguyên nhân.** Chưa biết ai giữ tệp (phần mềm diệt virus hoặc trình lập chỉ mục là phỏng đoán, không có bằng chứng), và **chưa loại trừ được đây là lỗi do đợt sửa này**: đoạn rename đó ở 2.1.0 cũng thử lại y như vậy, nhưng lần chạy cả bộ của 2.1.0 không đỏ ở đây. Bài A03-02 từng hỏng một lần ở 2.1.0 (bước 26, không rõ nguyên nhân) thuộc cùng họ và có thể là cùng một hiện tượng. Tôi không nới thời gian thử lại trong sản phẩm để làm xanh khi chưa có số đo.

**CI: chưa chạy.** Chạy CI cần push, và push không nằm trong việc được giao. Vì vậy **chưa có kết quả nào trên macOS và Linux cho các thay đổi này**, kể cả các bài đã từng chập chờn ở đó. Không có link CI để đưa.

## 8. Dữ liệu cũ của 2.1.0 và quay lui

- `node tools/upgrade-check.mjs`: mã thoát 0.
- Bản sao chat do 2.1.0 ghi: manifest không có `rule: 2` nên bị coi là chưa đối chiếu; lượt chép kế tiếp so toàn bộ và sửa. Bài `N03: a copy written by 2.1.0 that says it has seen the chat is compared whole once, and put right`.
- Máy đã bật điều khiển desktop ở 2.1.0: cài đặt cũ **không bị đổi** (Codex vẫn có quyền điều khiển nếu trước đó có). Luật "luôn cho phép" cũ được nhớ theo cả server (`mcp:desktop`) không khớp khoá mới (`mcp:desktop:view`, `mcp:desktop:control`) nên người dùng được hỏi lại.
- `node tools/rollback-check.mjs v2.0.0`: mã thoát 0, và nay nói rõ:
  - `DATA_INTACT`: có, trong phạm vi đã thử (kho hoàn tác đã dọn, quy trình dừng giữa bước, bản sao chat).
  - `FUNCTIONAL_COMPATIBILITY`: **DEGRADED**. Với hai dự án chỉ khác chữ hoa, ở 2.0.0 hoàn tác trong `app` bị từ chối; quay lại mã này thì hoàn tác trong `App` bị từ chối.
  - `PERMISSION_COMPATIBILITY`: **NO**. Chat bị giữ ở mức chỉ xem ("plan") chạy dưới 2.0.0 với đủ quyền của tài khoản. Giới hạn vẫn nằm trong chat và có hiệu lực lại ở mã này.
  - `NOT_VERIFIED`: `storage.auto` là `true` hoặc chưa ghi được, rồi chạy 2.0.0; hai phiên bản cùng mở một dữ liệu; nhập lịch sử, đổi thư mục, cập nhật CLI bị cắt ở bản này và làm tiếp ở bản kia; bản sao sai do 2.1.0 để lại được 2.0.0 đọc; agent và tài khoản thật.

## 9. Giới hạn còn lại

1. **N01, N02: khoảng hở cuối không khoá được.** Giữa lần xem cuối và lệnh rename của hệ điều hành vẫn còn một khoảng rất ngắn. Node không có rename có điều kiện trên cả ba hệ. Khoảng thử lại (tới 600 ms) mà reviewer khai thác đã được đóng; khoảng còn lại cỡ một lời gọi hệ thống. README đã viết đúng như vậy, không còn nói tuyệt đối.
2. **F12 vẫn là PARTIAL.** ACVX bị tắt giữa lúc gọi npm và lúc ghi số tiến trình: bản sau không biết npm đó có còn chạy không. Nó chọn chờ và không cài đè, tức an toàn nhưng có thể phải chờ.
3. **Quyết định sản phẩm cần chủ dự án duyệt (N04):** "Điều khiển desktop" nay chỉ áp cho Claude, nơi từng bước được hỏi. Codex chỉ được xem. Muốn Codex điều khiển phải gõ `acm mcp preset desktop --targets claude,codex` và xác nhận. Đây là đổi hành vi so với 2.1.0. Máy đã bật từ 2.1.0 không bị đổi theo, nên ở đó Codex vẫn điều khiển được cho tới khi người dùng bật lại.
4. F01, F06, F10, F15, F18: không đổi trong đợt này.
5. Quay lui về 2.0.0 mất trần quyền "plan" (mục 8). Không sửa được từ phía 2.1.x; chỉ ghi rõ.

## 10. Chưa kiểm chứng

- CI trên Windows Server, macOS, Ubuntu cho mọi commit trong đợt này.
- macOS và Linux nói chung: mọi kết quả ở đây là Windows 11.
- Chạy tải 8 giờ.
- Agent thật và tài khoản thật (cố ý không dùng).
- Điều khiển desktop Windows thật: các bài N04/N05 dùng MCP giả và agent giả, đúng yêu cầu. Lớp phủ và thao tác chuột thật không được chạy.
- Vận hành trình duyệt cho giao diện (F18), kể cả hộp xác nhận mới trong Cài đặt và thông báo mới của bản sao.
- Hai workflow nhận diện CLI trên Windows đang đỏ: chưa xem.
- Nguyên nhân bài F11-05 đỏ 2 trong 3 lần chạy cả phần (mục 7).
- A03-02 (nhập lịch sử bị cắt ở bước 26, hỏng một lần) và A05-03 (hai tiến trình cùng đổi thư mục, hỏng một lần trên Ubuntu): chưa rõ nguyên nhân. Cả hai bài đã mang lời chẩn đoán trong assertion; không tái hiện được lần nào trong đợt này.
- Phía điện thoại không thêm được quyền desktop: kết luận từ đọc mã, chưa có bài thử.
- Sơ đồ mã Understand-Anything không được dựng lại cho đợt này (cần dựng lại toàn bộ, chưa hỏi chủ dự án).

## 11. Ghi chú phát hành (bản nháp, chưa công bố)

> **ACVX 2.1.1** sửa ba lỗi mà review độc lập lần 2 tái hiện được trên 2.1.0.
> - Hoàn tác và nhập lịch sử xem lại tệp trước mỗi lần thử thay nó: nội dung bạn hoặc agent vừa lưu trong lúc ACVX thử lại không còn bị ghi đè.
> - Bản sao chat chỉ được coi là đã đối chiếu khi đã ghi xong. Bản sao do 2.1.0 ghi được so lại một lần.
> - Bật điều khiển desktop phải xác nhận ở mọi đường; quyền xem và quyền điều khiển được nhớ riêng; gỡ là hết hiệu lực ngay. Điều khiển chỉ áp cho Claude, Codex chỉ được xem trừ khi bạn nêu rõ.
> - Claude chờ sẵn không còn bị mở lại khi danh sách MCP chỉ đổi thứ tự.
> - Còn lại: xem "Giới hạn còn lại" trong tài liệu trả lời review.

## 12. Đề xuất

**NO-GO cho phát hành 2.1.1 ở thời điểm này.** Lý do: bộ thử trên Windows chưa xanh ổn định (mục 7: một bài nhập lịch sử đỏ 2 trong 3 lần chạy cả phần, chưa rõ nguyên nhân); chưa có lần chạy CI nào trên macOS và Linux cho các thay đổi về tệp và khoá, vốn là phần phụ thuộc hệ điều hành nhiều nhất; và quyết định sản phẩm ở mục 9.3 chưa được chủ dự án duyệt.

Điều kiện để xét GO: (0) tìm ra ai giữ tệp chat trong bài F11-05 và sửa đúng chỗ, hoặc chứng minh nó có từ 2.1.0; (1) chủ dự án cho push và CI xanh trên cả ba hệ ở đúng commit cuối; (2) review độc lập lần 3 chạy lại bốn bài của mình và các bài `N01`–`N05`; (3) chủ dự án quyết về Codex và điều khiển desktop.

Giữ 2.1.0 là Latest trong lúc chờ, như reviewer đề nghị. Tôi dừng ở đây và chờ review lần 3.
