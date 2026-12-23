# ACVX 2.x: phản hồi báo cáo review độc lập của `95ae26b`

Ngày 23/12/2026. Người viết: Claude, theo yêu cầu của chủ dự án. Tài liệu này trả lời 18 phát hiện F01–F18 của bản review độc lập (kết luận NO-GO). Chi tiết từng nhóm nằm trong `docs/acvx-2x-remediation-status.vi.md`; phạm vi bản vá cho 2.0.x nằm trong `docs/acvx-2.0.x-hotfix-plan.vi.md`.

## 1. Kết luận

- **Reviewer đúng ở cả 18 phát hiện.** Không có phát hiện nào bị bác. Một ý nhỏ không tái hiện được như mô tả (F13-07 về quyền), nhưng chính lúc kiểm ý đó lộ ra một lỗi khác và đã sửa.
- **13 phát hiện đã sửa và có bài hồi quy đỏ trước, xanh sau** trên Windows. 4 phát hiện mới xong một phần (F12, F15, F16, F18), 1 phát hiện không có trong mã cũ để "đỏ trước" theo nghĩa thông thường (F14 là đổi mặc định).
- **Chưa đủ điều kiện ra bản ứng viên (RC), càng chưa đủ cho bản ổn định.** Lý do: chưa có lần chạy nào trên macOS và Linux sau khi sửa; CI chưa được chạy lại vì tôi không được tự kích hoạt; hai luồng dò CLI trên Windows của CI còn đỏ mà chưa rõ nguyên nhân; chưa có bộ cài của mã này; bài tải 8 giờ chưa chạy lại trên mã đã sửa.
- **Bộ thử trên Windows:** chạy từng phần một thì 1.015 bài và 19 bài của trang điện thoại đều đạt, trừ một lần bài A03-02 không đạt rồi đạt khi chạy lại, chưa rõ nguyên nhân. Trên đúng phần được commit, xuất riêng ra thư mục khác: 1.014 bài và 19 bài đều đạt. Chạy ba phần cùng lúc trên máy này thì hai bài chạm giới hạn 180 giây; số đo cho thấy đó là do máy, không do phần sửa (mục 6).
- **Phần xử lý này là một commit trên `main` ở máy của chủ dự án, ngay sau `df7c4db`.** Chưa push, chưa đổi phiên bản, chưa tạo tag. Trong thư mục làm việc còn thay đổi của một việc khác, do người khác làm cùng lúc; chúng không nằm trong commit (mục 2).
- **Chi phí AI thật: 0.** Không tài khoản AI, không CLI thật, không khoá nào được dùng. Mọi lượt chạy dùng agent giả trong thư mục dữ liệu tạm.

## 2. Mã và môi trường

| | |
|---|---|
| Mã được review | `95ae26b` (mã) và `df7c4db` (báo cáo) |
| HEAD trước commit này | `df7c4db`, trùng `origin/main`. Phần xử lý review là commit kế tiếp trên `main`, chưa push |
| Cơ sở so sánh cho quay về | `v2.0.0` = `ce81c85` |
| Hệ điều hành đã chạy | Windows 11 Pro 10.0.26300 |
| Node, npm | v24.19.0 (yêu cầu tối thiểu 22.16), npm 11.17.0 |
| Chưa chạy | macOS, Linux, Node 22 |

`git diff --stat` của commit này so với `df7c4db`: 59 tệp đã có thay đổi (2.004 dòng thêm, 545 dòng bớt) và 8 tệp mới. `git diff --check`: không có lỗi khoảng trắng (mã thoát 0).

**Trong cùng thư mục làm việc có thay đổi của việc khác, không nằm trong commit này.** Trong lúc tôi làm, một người hoặc một phiên làm việc khác sửa cùng thư mục, cho hai việc không thuộc đợt này:

- Từ khoảng 10:41 ngày 23/12, nút "Điều khiển desktop" và "Chỉ xem desktop" trong Cài đặt: `src/web/public/settings.js`, `test/web.test.mjs`, `README.md`, `README.vi.md`, hai dòng trong `src/web/server.mjs` (`desktopPreset`) và bốn dòng dịch trong hai tệp `catalog.js`.
- Từ 11:47, Claude đang chờ sẵn phải mở lại khi danh sách máy chủ MCP đổi: `src/runners.mjs`, `test/lazy-mcp.test.mjs`, `test/turn-timing.test.mjs` và phần `folderMcp`, `mcpStamp` trong `src/lazy-config.mjs`.

Tôi không viết và không sửa phần nào trong đó. Khi commit, tôi tách chúng ra theo bản ghi lệnh của phiên này và theo giờ sửa của từng tệp: bảy tệp nằm nguyên ngoài commit; ở bốn tệp cả hai bên cùng sửa (`src/web/server.mjs`, hai tệp `catalog.js`, `src/lazy-config.mjs`), commit chỉ nhận phần của đợt này, còn tệp trong thư mục làm việc giữ nguyên. Các lần chạy bộ thử ở đầu mục 6 chạy trên thư mục làm việc, tức đã lẫn việc thứ nhất. Vì vậy trước khi commit tôi chạy lại cả bộ trên đúng những tệp sẽ commit, xuất riêng ra một thư mục khác; kết quả ở mục 6, đoạn "Trên đúng phần được commit".

Tệp mới của đợt này, có trong commit: `test/path-case.test.mjs`, `test/permission-ceiling.test.mjs`, `test/fixtures/fake-npm-cli.mjs`, `test/fixtures/install-worker.mjs`, `tools/rollback-check.mjs`, `docs/acvx-2x-remediation-status.vi.md`, `docs/acvx-2.0.x-hotfix-plan.vi.md`, và tài liệu này. Hai tệp kế hoạch ở thư mục gốc (`ACVX-Implementation-Plan-2.x.vi.md`, `ACVX-Claude-Prompt-2.x.md`) là của chủ dự án, không bị đụng tới.

## 3. Bảng tổng hợp F01–F18

"Đỏ trước" là kết quả của bài thử mới trên bản sao mã `df7c4db`. Trạng thái dùng đúng bộ từ của reviewer.

| ID | Reviewer | Trạng thái | Bài hồi quy | Đỏ trước | Xanh sau |
|---|---|---|---|---|---|
| F01 lệnh ghi bị coi là chỉ đọc | Đúng | VERIFIED_FIXED | `step-ledger` F01, A01-01 | Có | `step-ledger`, `team-evidence`, `tool-events` 39/39 |
| F02 lệnh tên "test" mà có ghi | Đúng | VERIFIED_FIXED | `step-ledger` F02, `safe-resume` F02/F03 | Có | `safe-resume` 22/22 |
| F03 bước lỗi bị xoá khỏi danh sách chưa rõ | Đúng | VERIFIED_FIXED | `step-ledger` F03 (3 bài), `safe-resume` F02/F03 chat và nhóm | Có | Như trên |
| F04 hoàn tác ghi đè nội dung của bạn | Đúng | VERIFIED_FIXED | `store-lock` F04-01..07 (4 bài) | Có | `store-lock` 22/22 |
| F05 hoàn tác khi khoá lỗi | Đúng | VERIFIED_FIXED | `store-lock` F05-01, 02, 04, 05 | Có | Như trên |
| F06 `App` và `app` chung kho | Đúng | VERIFIED_FIXED trên Windows có bật phân biệt chữ hoa; Linux/macOS chờ CI | `path-case` (7 bài) | Có | 7/7 |
| F07 bản sao bỏ sót thay đổi | Đúng | VERIFIED_FIXED | `chat-copies` F07-01, 02, 03, 06, 07 | 4 trong 5 bài đỏ; F07-07 (hai ACVX chép cùng lúc) xanh từ trước, giữ làm hồi quy | `chat-copies` 17/17 |
| F08 trình chạy thử xoá thư mục tạm | Đúng | VERIFIED_FIXED | `isolation` F08 (3 bài) | Có | 7/7 |
| F09 kết thúc nhầm git | Đúng | VERIFIED_FIXED | `store-lock` F09-01, 02, 03 | Có | 22/22 |
| F10 nhận diện tiến trình bằng số và thời gian | Đúng | VERIFIED_FIXED trên Windows; đoạn cho macOS/Linux NOT_VERIFIED | `remote.test` F10-01, 02, 04; `cli-update-lock` F10-03 | Có (3 bài) | `remote` đủ bộ, `cli-update-lock` đủ bộ |
| F11 nhập chat ghi đè lúc đang ghi | Đúng | VERIFIED_FIXED | `take-in-cut` F11-01..07 | Có (cả ba tình huống) | 4/4 |
| F12 cài CLI khi ACVX bị tắt | Đúng | PARTIAL: đường chính đã sửa và có bài thử; còn hai giới hạn ở mục 8 | `cli-update-lock` F12-01, 02 (50 vòng), 03 | Có | Đạt |
| F13 quyền khi làm lại bước chỉ xem | Đúng ở điểm chính | VERIFIED_FIXED | `permission-ceiling` (5 bài) | 3 trong 5 bài đỏ; 2 bài xanh từ trước, giữ làm hồi quy | 5/5; `workflow` và các bộ liên quan 113/113 |
| F14 bản sao bật mặc định | Đúng | VERIFIED_FIXED (đổi mặc định sang tắt) | `fresh-defaults`, `chat-copies` "turned off" | Không áp dụng: đây là đổi mặc định | 6/6 |
| F15 tên tệp kiểm chứng khác nhau giữa các hệ | Đúng | PARTIAL: quy tắc của cả hai hệ đã kiểm trên Windows; tệp thật kiểu POSIX chờ CI | `check-evidence` F15-01, 02 | Có | 10/10 |
| F16 bài thử không hợp với cách ly mới | Đúng | PARTIAL: 4 bài đỏ trên CI đã có nguyên nhân và bản sửa; chưa có lần chạy CI mới; 2 luồng dò CLI NOT_VERIFIED | `checkpoint-tidy` F16-01, `cli-update-lock` F16-01, `isolation` A07-01 | Có với 2 bài (thư mục nhà chung, tên tệp). Bài dọn kho: điều kiện của CI được dựng lại trên Windows và bài cũ đỏ ở điều kiện đó. Bài cách ly chỉ đỏ trên Linux/macOS | Đạt trên Windows |
| F17 kết quả đổi thư mục mâu thuẫn | Đúng | VERIFIED_FIXED | `relocate-cut` F17-01, 02 | Có | Đạt |
| F18 tiêu chí giao diện chưa chứng minh | Đúng | PARTIAL: đã kiểm trên trang thật, sửa một lỗi tiêu điểm; chưa có bài thử trình duyệt tự động | `fresh-defaults` F18-04 | Lỗi thấy trên trang thật trước khi sửa | 6/6 |

## 4. Từng phát hiện: bằng chứng, tái hiện, cách sửa

### F01–F03, `src/step-ledger.mjs`

- **Chỗ trong mã:** `readOnlyCommand` (dòng 111), `isReadStep` (140), `stepTracker` (175), `resumeDecision` (227); `src/web/recover.mjs` `whyAsk` (63).
- **Tái hiện:** `test/step-ledger.test.mjs` cho lần lượt lệnh ghi ra `$null` ngoài PowerShell (F01), `npm test` có ghi tệp (F02), một lệnh lỗi rồi một lần đọc (F03). Mã cũ coi bước là xong hoặc chỉ đọc, nên lượt bị cắt được tài khoản khác tự chạy lại. `test/safe-resume.test.mjs` chạy thật một dự án mà `npm test` ghi thêm đơn hàng rồi báo lỗi.
- **Sửa:** tên lệnh không nói gì về việc nó làm. Một lệnh lỗi chỉ hết nghi ngờ khi chính nó chạy lại thành công, khi tệp nó sửa được đọc hoặc sửa lại thành công, hoặc khi nó là lệnh kiểm tra mà dự án đã đặt cho tự chạy.

### F04–F06, F09, `src/checkpoint.mjs` và `src/store-lock.mjs`

- **Chỗ trong mã:** `repoFor` (100), `ensureRepo` (125), `undo` (402) trong `checkpoint.mjs`; `namesStore` (98), `inStore` (158) trong `store-lock.mjs`.
- **Tái hiện:** F04: tệp bị bạn làm rỗng, cắt ngắn hoặc xoá sau một lần hoàn tác dở bị mã cũ coi là "git ghi dở" và ghi đè. F05: thư mục dữ liệu không khoá được thì hoàn tác vẫn chạy. F06: trên thư mục bật phân biệt chữ hoa, `App` và `app` ra cùng một kho. F09: một git có tên kho gần giống bị coi là git của kho này.
- **Sửa:** bỏ hẳn cách đoán; hoàn tác chép từng tệp cạnh chỗ của nó, xem lại lần cuối rồi đổi tên. Không lấy được khoá thì hoàn tác, dọn và chuyển kho dừng lại và nói lý do. Hai thư mục khác chữ hoa có kho riêng khi ổ đĩa nói chúng là hai. ACVX không còn kết thúc tiến trình git nào.

### F07 và F14, `src/chat-copies.mjs`

- **Chỗ trong mã:** phần mô tả ở đầu tệp (dòng 13–16) và `copyChat`; mặc định ở `copySettings` (dòng 45: chỉ bật khi `chatCopies.on === true`).
- **Tái hiện:** ghi đè một dòng ở đầu, giữa hoặc cuối tệp chat mà giữ nguyên kích thước; mã cũ không thấy, và khôi phục trả về nội dung cũ.
- **Sửa:** xem R3 trong tài liệu trạng thái.

### F08, `tools/test-run.mjs` và `tools/test-env.mjs`

- **Tái hiện:** trong một thư mục tạm giả, trình chạy cũ xoá `acm-save-photos` 30 ngày tuổi không phải của nó.
- **Sửa:** mỗi lần chạy có thư mục riêng `acvx-t/r-XXXX` kèm giấy ghi của chính nó; chỉ thư mục có giấy đúng, nằm trực tiếp trong `acvx-t`, không phải liên kết, quá một ngày và của lần chạy đã kết thúc mới bị xoá.

### F10 và F12, `src/proc-tree.mjs`, `remote/tunnel.mjs`, `src/cli-update.mjs`, `src/cli-install.mjs`

- **Chỗ trong mã:** `identify` (`proc-tree.mjs` 108), `stop` (`tunnel.mjs` 304), `npmOf` (`cli-update.mjs` 199), `leftOver` (248), `installing` (261), `npmLock` (`cli-install.mjs` 110).
- **Tái hiện:** bài thử mở hai tiến trình không phải của ACVX, ghi số của chúng vào bản ghi truy cập từ điện thoại, rồi bấm tắt: mã cũ kết thúc cả hai. Với CLI: một npm khác có số trong ghi chú bị kết thúc; ACVX bị tắt giữa lúc cài thì ACVX sau cài chồng lên.
- **Sửa:** xem R4.

### F11, `src/take-in.mjs`

- **Chỗ trong mã:** `settleChat` (728), `writeLines`, và `linkSync` cho chat mới.
- **Tái hiện:** một móc trong bài thử ghi thêm tin vào chat đúng lúc việc nhập sắp đặt tệp vào. Mã cũ: tin đó mất trong cả ba tình huống.
- **Sửa:** xem R5.

### F13, `src/config.mjs` và các nơi gọi

- **Chỗ trong mã:** `narrower` (202), `heldBack` (227), `resolveRunSettings` (275) trong `config.mjs`; nhánh của tin thuộc bước trong `src/web/api-chat.mjs`; `src/orchestrator.mjs`, `src/team.mjs`; `chatView.permission` và `approval.looksOnly` trong `src/web/server.mjs`; `lookAgain` trong `src/web/flows.mjs` (75).
- **Tái hiện:** chat không tự đặt quyền, quy trình có bước "chỉ xem", bấm "Thử lại" ở tin của bước đó để ra nhánh, rồi đặt mọi tài khoản sang "toàn quyền". Lượt trong nhánh chạy với `bypassPermissions` thay vì `plan`.
- **Sửa:** xem R5.

### F15, F16, F17, F18

Xem R6 và R7. Chỗ trong mã: `inputName` (`src/check-inputs.mjs` 78), `homeAt` (`tools/test-env.mjs` 83), `updateBlockedBy` (`src/web/server.mjs` 1310), `state` (`src/relocate.mjs` 262), `src/web/public/project-list.js` 121, `src/web/public/storage.js` 59.

## 5. Phát hiện thêm trong lúc kiểm, reviewer chưa nêu

1. Tệp khoá chỉ đọc làm hai ACVX cùng tin là mình giữ khoá (R2b).
2. `stop()` của truy cập từ điện thoại có thể kết thúc tiến trình vừa nhận lại số cũ (R4).
3. Khoảng hở giữa lần kiểm và lần đặt tệp khi nhập chat mới (R5).
4. Lượt quy trình mới bị treo khi một lần xem lại cũ trả lời "tệp đã đổi" (R5).
5. Luật "luôn cho phép" cho một chat có trần "chỉ xem" ghi tệp (R5).
6. Tiêu điểm bàn phím rơi về đầu trang sau mỗi lần đổi ở mục Dung lượng và Bản sao chat (R7).
7. Bản sửa đầu của tôi cho `isolation` làm cả lượt chạy thử kết thúc với mã 1 dù không bài nào sai; chỉ lộ ra khi chạy cả bộ (R6).

## 6. Kiểm thử

**Cả bộ, từng phần một, trên thư mục làm việc.** Lệnh: `node tools/test-run.mjs --test-concurrency=3 --test-timeout=180000 --test-shard=i/3 --test-reporter=spec "test/*.test.mjs"` với i = 1, 2, 3 lần lượt, rồi `remote/remote.test.mjs`. Chạy sau khi sửa xong; trong lúc đó tôi chỉ chạy thêm vài kịch bản ngắn (kiểm tra quay về, nâng cấp).

| Phần | Số bài | Đạt | Không đạt | Quá giờ | Bỏ qua | Thời gian | Mã thoát |
|---|---|---|---|---|---|---|---|
| 1/3 | 278 | 276 | 0 | 0 | 2 | 87 giây | 0 |
| 2/3 | 377 | 373 | 0 | 0 | 4 | 226 giây | 0 |
| 3/3, lần đầu | 360 | 359 | 1 | 0 | 0 | 267 giây | 1 |
| 3/3, chạy lại | 360 | 360 | 0 | 0 | 0 | 329 giây | 0 |
| `remote/` | 19 | 19 | 0 | 0 | 0 | 49 giây | 0 |

Tổng cộng 1.015 bài trong `test/` và 19 bài trong `remote/`. Sáu bài bỏ qua đều tự ghi lý do: chúng kiểm quyền tệp kiểu Unix và bảng tiến trình của Linux/macOS, còn Windows dùng `taskkill` và danh sách quyền của thư mục người dùng.

**Trên đúng phần được commit.** Các tệp sẽ commit được xuất ra một thư mục riêng (`git checkout-index`), rồi chạy cùng lệnh, từng phần một:

| Phần | Số bài | Đạt | Không đạt | Quá giờ | Bỏ qua | Thời gian | Mã thoát |
|---|---|---|---|---|---|---|---|
| 1/3 | 278 | 274 | 0 | 0 | 4 | 88 giây | 0 |
| 2/3 | 376 | 372 | 0 | 0 | 4 | 160 giây | 0 |
| 3/3 | 360 | 359 | 0 | 0 | 1 | 236 giây | 0 |
| `remote/` | 19 | 19 | 0 | 0 | 0 | 45 giây | 0 |

Không lần nào tìm cách ra ngoài. Bài A03-02 đạt ở lần này. Ít hơn thư mục làm việc một bài, vì bài của việc khác trong `test/web.test.mjs` không nằm trong commit. Ba bài bỏ qua thêm là bài cần chương trình phụ dựng sẵn trong `native/`, thứ không nằm trong Git. `remote/` cần các gói đã cài của nó (`remote/node_modules`, cũng không nằm trong Git): lần chạy đầu thiếu chúng nên 13 bài nhận mã 400; chép các gói đó vào thì đủ 19/19.

**Một bài không ổn định, chưa rõ nguyên nhân.** Ở lần đầu của phần 3, bài A03-02 "the history of one project: ended at any step…" không đạt tại điểm cắt thứ 26 (`file 12 >`, ngay sau khi tệp đính kèm của chat tách đôi được đặt vào chỗ). Sau khi cho ACVX làm tiếp, dữ liệu vẫn y như lúc bị cắt: lần làm tiếp đã kết thúc bằng một lỗi, và bài thử lúc đó không ghi lại lỗi ấy. Trong trạng thái đó không có gì bị mất hay bị ghi sai. Những gì đã làm:

- Bài này đạt ở hai lần chạy ba phần cùng lúc trước đó, ở lần chạy lại phần 3, và ở 20 lần chạy riêng với mọi điểm cắt (`ACVX_ROUNDS=100`, bốn lượt cùng lúc, tức 960 lần cắt rồi làm tiếp). Tôi không tái hiện được.
- Giả thuyết "hệ điều hành chưa kịp nhả khoá nhập dữ liệu của tiến trình vừa bị ngắt" đã được đo và không đứng: 60 lần, kể cả lúc bộ xử lý bận, khoá luôn được nhả trước khi thấy tiến trình kết thúc.
- Bài thử nay báo luôn lỗi của lần làm tiếp (`going on ended with an error: …`), để lần sau biết nguyên nhân.
- Chưa sửa gì trong mã cho việc này, vì chưa biết nguyên nhân. Không loại trừ được phần F11 của đợt này: bước đặt lịch sử chat (`writeLines`, `settleChat` trong `src/take-in.mjs`) vừa được sửa, còn khoá và nhật ký nhập có từ `95ae26b`.

**Chạy ba phần cùng lúc** (cách các báo cáo trước dùng). Hai lần sau khi sửa, lần nào phần 1 cũng kết thúc với mã 1 vì bài của `checkpoint-tidy` chạm giới hạn 180 giây do chính lệnh chạy của tôi đặt: lần một 1 bài, lần hai 2 bài ("what an older ACVX copied whole…" và "a turn that changed a large file…"). Mọi bài khác đạt; không bài nào cho kết quả sai. Kiểm chứng:

- Hai bài đó mất 4–5 giây khi chạy riêng và trong lần chạy từng phần một.
- Đếm tiến trình con của bài thứ nhất trên mã `df7c4db` và trên mã này: 69 và 70 tiến trình, 3,7 và 3,9 giây. Phần sửa không thêm việc cho bài này.
- Chạy phần 1 của mã `df7c4db` và phần 1 của mã này cạnh nhau: 295 và 258 giây, trong khi một mình thì mã này mất 87 giây. 111 bài có ở cả hai bên mất tổng cộng 354 và 344 giây. Một lệnh git có lúc mất 13–15 giây ở cả hai.
- Trước đợt sửa, trong các lần chạy ba phần cùng lúc, hai bài này đã mất 17–55 giây.

Kết luận của tôi: lúc đó máy này không đủ sức cho ba phần cùng lúc, vì các chương trình khác của chủ máy đang dùng bộ xử lý (ứng dụng ACVX đã cài, trình giả lập Android và vài chương trình nữa); phần sửa không làm bộ thử nặng thêm. Điều chưa chứng minh: vì sao git chậm tới vậy khi nhiều bài chạy song song. CI không đặt giới hạn 180 giây và chạy hai phần trên hai máy riêng, nên kết quả ở đó chưa biết.

**Nhất quán giữa chạy riêng và chạy cả bộ (F16-03):** mọi tệp đã sửa đều được chạy riêng trước, rồi chạy trong cả bộ. Một khác biệt đã gặp và đã sửa: mục 7 ở phần 5. Khác biệt thứ hai là hai bài của `checkpoint-tidy` chạm giới hạn 180 giây khi ba phần chạy cùng lúc, nói ở trên.

**Không có kết nối ra ngoài (F16-02):** trình chạy thử ghi mọi lần tìm cách ra ngoài và kết thúc với mã khác 0 nếu có. Ở lần chạy từng phần một, cả ba phần và `remote/` không ghi lần nào (0 dòng `refused`).

**Các mã nghiệm thu cũ.** A01–A06, B01, B02, C01 (phần offline) và R01–R12 đều là bài thử trong bộ `test/*.test.mjs`; chúng đạt trong lần chạy từng phần một nói trên, riêng A03-02 có một lần không đạt như đã nêu. Ngoại lệ không đổi so với báo cáo trước: A07-03 (8 giờ) chưa chạy lại trên mã đã sửa; A07-04 và A07-05 chờ bộ cài; C01-03, C01-04 chờ ngân sách AI; mọi mục trên macOS và Linux chờ CI.

## 7. Dữ liệu: nâng cấp và quay về `v2.0.0`

Mọi kiểm tra dưới đây chạy trên dữ liệu giả trong thư mục tạm, không đụng `~/.acm`.

**`node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2`** (dữ liệu của bản cũ, mở bằng mã này, rồi mở lại bằng bản cũ): cả 9 bước đạt (ghi, nâng cấp, quay về cho mỗi bản), chạy lại sau khi sửa xong.

**`node tools/rollback-check.mjs v2.0.0`** (công cụ mới của đợt này; dữ liệu do mã này ghi, mở bằng 2.0.0, rồi mở lại bằng mã này). Cả bốn phần đạt, mã thoát 0:

| Hạng mục reviewer yêu cầu | Kết quả |
|---|---|
| Chat và lịch sử | Mọi dòng mã mới đã ghi còn nguyên từng byte dưới 2.0.0; tin thêm ở 2.0.0 thấy lại ở mã mới |
| Tài khoản và quyền | Cấu hình quyền của mọi tài khoản và nền tảng giống hệt trước và sau |
| Lượt dở sau một lệnh lỗi | 2.0.0 không tự chạy lại; chat chờ bạn với lý do "bước chưa rõ". Tệp do lệnh lỗi ghi không bị ghi lần hai |
| Chờ duyệt | Không thử riêng. Theo mã, sau khi ACVX tắt thì một thao tác đang chờ duyệt là một lượt dở và đi theo quy tắc ở dòng trên |
| Quy trình dở | Không chạy lại ở đợt này. Đợt này không thêm trường dữ liệu nào cho quy trình; kết quả của báo cáo trước là 2.0.0 không tự chạy bước nào |
| Nhập dở, đổi thư mục dở | Không chạy lại ở đợt này, định dạng không đổi. Kết quả của báo cáo trước: 2.0.0 mở được dữ liệu nhập dở ở 12 điểm và dự án chuyển dở, không mất chat nào |
| Ghi chú cập nhật CLI | Không thử ở đợt này. Theo mã: trong lúc thay một CLI, mã mới vẫn ghi thêm ghi chú ở chỗ 2.0.0 biết (`cli-update.json`), nên 2.0.0 mở giữa chừng sẽ thấy việc đang dở và xử lý theo quy tắc của nó, tức dựa vào số tiến trình. 2.0.0 không có khoá thư mục npm. Nên chờ cập nhật CLI xong rồi mới quay về |
| Mốc hoàn tác | 2.0.0 hoàn tác lượt do mã mới chạy, tệp về đúng nội dung cũ |
| Bản sao chat | 2.0.0 không đụng tới: mọi tệp trong `chat-copies/` giống hệt trước và sau. Mã mới chép tiếp phần 2.0.0 thêm, kiểm tra bản sao báo nguyên vẹn |
| Tự dọn | Mã mới ghi `storage.auto: false` một lần; 2.0.0 đọc là tắt. Quay về không tự bật lại tự dọn |
| Truy cập từ điện thoại | 2.0.0 đọc được bản ghi kiểu mới, không mở gì |
| Trần quyền của chat | 2.0.0 giữ nguyên trường `overrides.ceiling` nhưng **không áp nó**: ở 2.0.0 chat đó chạy với quyền của tài khoản. Về lại mã mới thì trần có hiệu lực lại |
| `App` và `app` | Xem dưới |

**Hai thư mục chỉ khác chữ hoa, qua 2.0.0 rồi quay lại.** Mã mới cho mỗi thư mục một kho. 2.0.0 dùng một kho cho cả hai (kho của thư mục có trước). Kết quả đo: không mốc nào của bên nào bị mất; 2.0.0 hoàn tác được cho `App`; với `app` nó báo "mốc đã được dọn" (thông báo sai của 2.0.0) và không ghi gì; lượt mới của `app` ở 2.0.0 được chụp vào kho của `App`. Khi quay lại mã mới: `app` vẫn hoàn tác được bằng các mốc của nó; **các mốc cũ của `App` chỉ còn xem được, không hoàn tác được**, vì 2.0.0 đã ghi lại tên chủ kho thành `app`. Đây là hậu quả của chính lỗi F06 trong 2.0.0, không tự quay lui được.

**Những gì không tự quay lui được:**

- Ở 2.0.0 các lỗi của 2.0.0 có lại: lệnh ghi bị coi là chỉ đọc, hai thư mục khác chữ hoa chung kho, tắt truy cập từ điện thoại theo số tiến trình, trần quyền không được áp.
- Lượt dở mà mã mới chưa kịp xem (ACVX bị tắt đột ngột, rồi cài ngay bản cũ): 2.0.0 quyết định theo sổ bước mà mã mới đã ghi, nên vẫn hỏi bạn với lệnh lỗi. Dù vậy nên mở mã mới một lần, trả lời các câu hỏi đang chờ, rồi mới quay về.
- Không chạy hai phiên bản cùng lúc trên một thư mục dữ liệu.
- Quyền tệp kiểu Unix (bit chạy, liên kết mềm) sau khi quay về: chưa kiểm, Windows không có.

## 8. Giới hạn còn lại

| Chỗ | Giới hạn |
|---|---|
| F04 | Giữa lần xem cuối và lần đổi tên còn vài micro giây. Quyền thực thi và liên kết mềm chỉ kiểm được trên Linux/macOS |
| F06 | Trên Windows, thư mục bật phân biệt chữ hoa có kho hoàn tác riêng, nhưng danh sách dự án và ghi nhớ vẫn gộp hai tên làm một |
| F10 | Cột "đang chạy" và tự bật lại truy cập từ điện thoại vẫn dựa vào số tiến trình (không kết thúc gì). Đoạn `identify` cho macOS/Linux chưa chạy trên máy thật |
| F11 | Với chat đã có: hai lời gọi hệ thống giữa lần kiểm cuối và lần đổi tên |
| F12 | Một khoảnh khắc giữa lúc mở npm và lúc ghi số của nó. Cài bị cắt có thể để lại chương trình cài dở |
| F13 | Codex không có chế độ hỏi từng thao tác; ACVX nói rõ khi Codex nhận lượt, không thay đổi được hành vi của Codex |
| F15, F16 | Phần POSIX, nhánh `/bin/sh` của bài cách ly và liên kết keychain của macOS dưới thư mục nhà riêng từng tệp: chờ CI |
| F16 | Hai luồng dò CLI trên Windows của CI: chưa rõ nguyên nhân |
| F18 | Không có bài thử trình duyệt tự động; trang điện thoại chưa đi hết bằng bàn phím |
| A03-02 | Một lần không đạt trong lần chạy từng phần một, không tái hiện được, chưa rõ nguyên nhân (mục 6) |
| Chạy ba phần cùng lúc | Trên máy này hai bài của `checkpoint-tidy` chạm giới hạn 180 giây; chưa rõ vì sao git chậm khi chạy song song |
| Tải | Bài 8 giờ là của mã trước khi sửa |
| `storage/copies/<chat>/check` | Trả về mã 500 thay vì 404 khi chat chưa có bản sao. Trang không gọi trường hợp này. Chưa sửa vì ngoài phạm vi được giao |

## 9. Thay đổi hành vi so với 2.0.0 mà người dùng sẽ thấy

- ACVX dừng lại hỏi nhiều hơn khi một lượt bị cắt sau một lệnh lỗi.
- Tự dọn mốc hoàn tác và bản sao chat đều tắt cho tới khi bạn bật.
- Hoàn tác từ chối chạy khi không lấy được khoá, và chờ tới 30 giây khi kho đang bận.
- Tắt truy cập từ điện thoại: nếu không chứng minh được tiến trình là của ACVX, tiến trình được giữ nguyên và ACVX nói rõ.
- Nhánh tạo từ bước "chỉ xem" giữ mức đó cho tới khi bạn chọn quyền cho chat.
- Gói nhập không mang quyền theo; chat đi hai hướng khác nhau thành hai chat, chat mới có "(2)".
- Đổi thư mục dự án chưa xong thì trang nói "Chưa đổi xong", kèm phần còn lại.
- Trình chạy thử không còn xoá các thư mục `acvx-t-*`, `acm-*` cũ trong thư mục tạm của máy. Thư mục cũ còn lại phải xoá tay.

## 10. Tải và đo

- **Bản sao chat sau khi sửa F07** (`tools/chat-copies-bench.mjs`): xem R3. Ghi thêm tin không chậm đi khi bật bản sao (p50 1,13 → 1,09 ms).
- **Hai ACVX, một thư mục npm, 50 vòng** (`ACVX_ROUNDS=50`, A06-01 và F12-02): không lần nào có hai npm cùng lúc, không ghi chú nào sót.
- **Tải 8 giờ** trên mã `95ae26b`: 7.123 lượt, thoát mã 0, heap và RSS không tăng dần. Số theo giờ nằm ở mục 6 của `docs/acvx-2.x-bao-cao-review.vi.md`.
- **Tải 3 phút trên mã đã sửa** (`node --expose-gc tools/server-soak.mjs --minutes 3 --every 0.5`): 170 lượt, 24 lần Stop, 28 tin xếp hàng, 13 trang bị đóng giữa chừng. Thoát mã 0, heap 16–17 MB và không tăng, RSS lên 231 MB rồi đứng, xong thì không còn bộ hẹn giờ hay tiến trình con nào. Thời gian một lượt (p95 2,6–7,4 giây) cao hơn bài 8 giờ (1,2–1,5 giây). Để biết do đâu, tôi chạy mã `df7c4db` và mã trong thư mục làm việc cạnh nhau, cùng lúc, 3 phút: 168 và 180 lượt, p95 3,8–7,3 và 3,9–6,4 giây, RSS 233 và 217 MB. Hai bên như nhau, nên phần chênh so với bài 8 giờ là do máy lúc này chậm hơn, không do phần sửa. Bài 3 phút không thay được bài 8 giờ.

## 11. Việc cần chủ dự án quyết định

1. Có push commit này không. Đã commit trên máy theo yêu cầu của chủ dự án; chưa push. Phần của việc khác vẫn nằm ngoài commit, trong thư mục làm việc (mục 2).
2. Chạy CI trên macOS và Linux (cần push, hoặc bấm chạy tay).
3. Cho xem nhật ký hai luồng dò CLI trên Windows, hoặc cho phép chạy `cli-matrix --probe` với CLI thật.
4. Ra 2.0.x theo `docs/acvx-2.0.x-hotfix-plan.vi.md`, hay đi thẳng lên 2.1.
5. Ngân sách AI thật cho C01-03, C01-04 và các kiểm tra AI01–AI04.
6. Hai đoạn README về tự dọn và nhập dữ liệu đã lỗi thời so với mã; theo thoả thuận, README đổi cùng lúc với bản phát hành.
