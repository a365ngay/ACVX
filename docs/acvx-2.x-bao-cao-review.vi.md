# ACVX 2.x: báo cáo triển khai để review độc lập

Ngày 23/12/2026. Người thực hiện: Claude Code (Opus 5.6). Kế hoạch gốc: `ACVX-Implementation-Plan-2.x.vi.md` và `ACVX-Claude-Prompt-2.x.md`. Nhật ký chi tiết từng mục: `docs/acvx-upgrade-status.vi.md`, từ phần "A07 (đầu đợt)".

## 1. Kết luận

- **Mã của cả 10 mục đã xong và đạt trên Windows** với agent giả, trong môi trường cách ly. Chưa dùng tài khoản AI thật, chưa chạy lượt nào bằng CLI thật. Mã đã lên `main` theo yêu cầu của chủ dự án; chưa tạo tag, chưa đổi số phiên bản, chưa dựng bộ cài, chưa phát hành.
- **Chưa đề nghị phát hành bản ổn định.** Còn thiếu: chạy trên macOS và Linux, bộ cài của đúng mã này, 90 phiên với AI thật (chưa duyệt ngân sách). Bài tải 8 giờ đã xong sau khi báo cáo này được viết (mục 6); review độc lập sau đó trả về NO-GO với 18 phát hiện, xem `docs/acvx-2x-independent-review-response.vi.md`.
- **Đề nghị một bản vá sớm cho 2.0.0.** Đợt này xác minh nhiều lỗi mức P0 có trong bản đã phát hành (mục 4). Các lỗi đáng vá trước: Stop bị bỏ qua khi bấm trước lúc CLI mở, lệnh ghi bị coi là chỉ đọc, tự xoá nguyên kho hoàn tác lâu không dùng, nhập lịch sử thay mất chat trên máy.

## 2. Mã đang ở đâu

| | |
|---|---|
| Commit cần review | `95ae26b` trên `main`, ngay sau `d822044`. Xem toàn bộ thay đổi: <https://github.com/a365ngay/ACVX/compare/d822044...95ae26b> |
| Báo cáo này | Ở commit sau `95ae26b`, chỉ thêm tài liệu |
| Tag `v2.0.0` | `ce81c85`, bản đã phát hành. Tag này đã được chuyển từ `6ee369c` (SHA của lần review trước) sang bản có phần sửa lỗi không khởi động được, do phiên Claude khác làm |
| Gộp với `origin/main` | `src/web/server.mjs` xung đột ở 2 dòng, giữ dòng của mã mới vì đã gồm phần của `origin/main`. Mã sau khi gộp giống hệt mã đã kiểm thử, trừ `tools/ui-check.mjs` lấy bản của `origin/main` |
| Quy mô | 79 tệp sửa, +3.489/−1.124 dòng, cộng 24 tệp mới (phụ lục B) |
| Máy thử | Windows 11 Pro 10.0.26300, Node v24.19.0, npm 11.17.0 |

Trong báo cáo này, "mã 2.0.0" là mã của `5be3460` (chỗ bắt đầu đợt này) hoặc của tag `v2.0.0`. Hai mã đó chỉ khác nhau ở phần sửa khởi động.

## 3. Mười mục của kế hoạch

| Mục | Trạng thái | Kết quả chính | Tệp và hàm chính |
|---|---|---|---|
| A07 đầu đợt: cách ly | Đạt trên Windows | Bộ test chạy với HOME, git, npm riêng; mọi tiến trình Node con bị chặn ra ngoài. Nguồn gọi Anthropic ở lần review trước là `test/web.test.mjs` → `POST /api/reset` → `fetchClaudeQuota`, dùng token bịa, không tốn phí | `tools/test-guard.cjs`, `tools/test-env.mjs`, `tools/test-run.mjs`, `test/helpers.mjs` |
| A01: không tự lặp thao tác chưa rõ | Đạt trên Windows | 36 trong 48 lệnh có ghi từng bị coi là chỉ đọc, nay là 0. Stop trước khi CLI mở có hiệu lực ở cả 6 đường gọi | `step-ledger.mjs` (`readOnlyCommand`, `stepTracker`), `runners.mjs` (`onStop`, `stoppedFirst`), `orchestrator.mjs`, `web/recover.mjs` |
| A02: kho hoàn tác | Đạt trên Windows | Không tự dọn khi chưa hỏi. Khoá do hệ điều hành giữ, chung cho mọi tiến trình. Bị tắt ở bất kỳ bước nào vẫn dùng tiếp được | `store-lock.mjs` (`inStore`, `afterDead`), `checkpoint.mjs` (`undo`, `halfDone`), `checkpoint-tidy.mjs`, `storage.mjs` |
| A03: nhập lịch sử, gói dự án | Đạt trên Windows | Đọc và kiểm cả gói trước khi đổi dữ liệu; bị cắt thì làm tiếp; không mang quyền theo gói | `take-in.mjs` (`importPack`, `kindOf`, `recoverImports`), `tar.mjs` |
| A04: Android và quyền quy trình | Đạt với máy ảo giả | Đọc lại màn hình sau khi bạn duyệt; quyền của bước lấy từ quy trình trên đĩa | `mobile/desk.mjs` (`act`), `web/flows.mjs` (`runOf`), `workflow.mjs` (`isSound`), `config.mjs` (`narrower`, `widestMode`) |
| A05: đổi thư mục dự án | Đạt trên Windows | Chuyển trọn hoặc chưa chuyển; tắt giữa chừng thì lần mở sau làm tiếp; báo rõ phần nào ở lại | `relocate.mjs` (`relocateProject`, `recoverMove`), `path-map.mjs` |
| A06: cập nhật CLI | Đạt với npm giả | Một npm trong một thư mục cài; phiên bản phải khớp nguyên vẹn; không kết thúc tiến trình không chắc là của mình | `cli-update.mjs` (`npmGone`, `quiet`, `leftOver`), `cli-install.mjs` (`npmLock`, `installCli`) |
| B01: bản sao nội dung chat | Đạt trên Windows | Khôi phục được khi tệp chat mất, rỗng hoặc hỏng; ghi thêm không chậm đi | `chat-copies.mjs` (`copyChat`, `restoreCopy`) |
| B02: bằng chứng kiểm tra | Đạt trên Windows | "Đạt đầy đủ", "đạt một phần" và "không đạt" tách riêng, cùng một quy tắc ở giao diện, máy chủ, quy trình và nhóm | `web/public/verdict.js` (`judgeRun`), `check-inputs.mjs`, `web/checks.mjs` (`holds`), `web/flows.mjs` (`lookAgain`), `worktree.mjs` |
| C01: đo chi phí, gọn giao diện | Phần offline đạt, phần AI thật chờ duyệt | Công cụ so sánh mặc định không gọi AI. Quy trình và nhóm agent nằm trong mục "Nâng cao" của khung chat | `tools/acvx-eval.mjs`, `tools/eval-stand-in.mjs`, `web/public/app.js` (`renderChatSettings`) |
| A07 cuối đợt: nghiệm thu | Đạt một phần | Cả bộ test, tải và nâng cấp/quay về đạt trên Windows. Còn chờ macOS, Linux và bộ cài; bài tải 8 giờ đã xong trên mã `95ae26b` | mục 6 và 7 |

Đường dẫn không ghi thư mục là trong `src/`.

## 4. Lỗi có trong bản đã phát hành, đề nghị vá sớm

Mỗi lỗi dưới đây đã được tái hiện trên mã 2.0.0.

| # | Lỗi | Hậu quả | Mục |
|---|---|---|---|
| 1 | Bấm Stop trước khi CLI mở thì Stop bị mất, ở cả 6 đường gọi | Agent làm hết việc trong khi giao diện báo đã dừng | A01 |
| 2 | Lệnh có ghi bị coi là chỉ đọc, ví dụ `sed -ne '1p' -e 'w copy.txt' input.txt` | Lượt bị cắt ngang giữa lệnh đó được tự chạy tiếp, lệnh có thể chạy hai lần | A01 |
| 3 | Tự dọn bật khi người dùng chưa chọn, xoá nguyên kho của dự án không dùng quá 30 ngày | Mất mọi mốc hoàn tác của dự án | A02 |
| 4 | Nhập gói có chat ngày mới hơn thì thay chat trên máy; gói đứt giữa chừng để lại chat trống | Mất nội dung chat | A03 |
| 5 | Bản sao lưu mang theo quyền `full` và danh sách lệnh được phép | Quyền rộng xuất hiện mà không được hỏi | A03 |
| 6 | Trong bước chỉ được lập kế hoạch, đổi agent, "gửi ngay" hoặc "Thử lại" chạy với quyền của chat | Bước lập kế hoạch sửa được tệp | A04 |
| 7 | Duyệt thao tác Android trong 4 giây sau lần đọc màn hình thì không đọc lại | Chạm vào màn hình khác | A04 |
| 8 | Kho hoàn tác đang bị chương trình khác giữ lúc đổi thư mục dự án: ACVX báo hoàn tác đã theo sang, thật ra kho ở lại chỗ cũ | Không hoàn tác được ở chỗ mới mà không biết | A05 |
| 9 | "my app" và "my-app" dùng chung thư mục lịch sử Claude: chuyển hoặc đóng gói dự án này kéo theo phiên của dự án kia | Lộ và lẫn dữ liệu giữa hai dự án | A05 |
| 10 | Hai ACVX cập nhật CLI cùng lúc trong một thư mục npm | Hai npm cùng ghi một thư mục, CLI có thể bị cài dở | A06 |
| 11 | Bật, tắt hoặc tự bật lại truy cập từ điện thoại thì kết thúc hai số tiến trình đã ghi, không kiểm lại là của ai | Sau khi khởi động lại máy có thể tắt nhầm chương trình khác | C01 |
| 12 | Hoàn tác bị cắt đúng lúc git vừa tạo tệp mà chưa ghi: lần sau báo xung đột và để nguyên | Một tệp của dự án còn lại rỗng. Gặp 1 lần trong 90 lần cắt ngang | A02 |
| 13 | ACVX hoặc máy tắt giữa lúc chụp mốc thì khoá của git còn lại, mọi lần chụp sau đều hỏng và không tự hết | Từ đó dự án không có mốc hoàn tác mới | A02 |
| 14 | Tệp đang bị chương trình khác khoá lúc chụp: mốc giữ nội dung cũ hơn | Hoàn tác lượt đặt lại bản cũ hơn, mất phần bạn sửa trước lượt | A02 |

Reviewer đã nêu đúng hướng các mục 2, 3, 4, 7, 8 và 10. Các mục còn lại là phát hiện thêm trong lúc kiểm.

**Nhận định của reviewer mà kết quả kiểm khác đi:**

- Kết nối tới Anthropic khi chạy `npm test` không dùng khoá của người dùng và không tốn phí. Nó đến từ một bài test, không phải từ tự động hỏi quota.
- Nhóm agent ở 2.0.0 không ghi đè âm thầm khi gộp. Phần thiếu là không nói tệp nào, của task nào.
- "Tự chạy tiếp sau khi nhập bản sao lưu" chỉ đọc thấy trong mã, kịch bản thử không tái hiện được. Đường này vẫn được chặn.

## 5. Tự review vòng cuối

Hai agent Claude riêng, chỉ đọc và không thấy kết luận của tôi, xem lại thay đổi: một về an toàn dữ liệu, một về quyền thực thi. Đây không phải review của con người. Phần lớn tệp được đọc theo diff, `transfer.mjs` chỉ đọc một phần. Hai agent nêu 8 điểm. Tôi xác minh từng điểm: 7 điểm là lỗi thật và đã sửa, 1 điểm giữ nguyên có lý do. Lần chạy lại trong lúc xác minh lộ thêm lỗi số 12 ở trên, cũng đã sửa.

| Lỗi trong mã của đợt này | Sửa | Bài test |
|---|---|---|
| Bấm Stop trong lúc chờ git của ACVX đã chết thì mất ghi chú "đang hoàn tác dở". Lượt sau có thể kết thúc git đang ghi tệp của bạn | Chỉ xoá ghi chú do chính lần gọi đó viết | `store-lock` "Stop while the one who died…" |
| Khoá git không có ghi chú bị coi là đồ thừa. Nếu ACVX 2.0.0 đang chạy song song thì git của nó bị kết thúc sau 2 giây | Chờ, không kết thúc, không dọn; không đọc được danh sách tiến trình thì chỉ dọn khoá cũ hơn 2 giờ | `store-lock` "an older ACVX…" |
| Trên Windows, gói dự án có tệp `.LINKS.JSON` vượt được bước lọc liên kết ra ngoài dự án | Từ chối mọi tên bắt đầu bằng dấu chấm ở cấp đó, kể cả có ký tự ẩn | `take-in` A03-03 |
| `npm test & node deploy.js`, `make test deploy`, `npm run build:deploy` hỏng giữa chừng vẫn bị coi là chỉ chạy test, nên có thể tự chạy lại | Chỉ coi là "chỉ kiểm tra" khi mọi phần đều là test hoặc build thuần | `step-ledger` A01-03, `team-evidence` |
| "Thử lại" một bước quyền `edits` trong chat không đặt quyền: nếu tài khoản để `full` thì chat mới chạy với `full` | So với quyền rộng nhất trong các tài khoản | `workflow` A04-01 |
| Không đọc được danh sách tiến trình mà đã quá hạn thì npm của ghi chú cũ vẫn bị kết thúc | Không chắc thì không kết thúc, thử lại sau | `cli-update-lock` "installed anew" |
| Thêm tài khoản khi npm của lần cập nhật bị cắt còn chạy (macOS, Linux) thì mở npm thứ hai | Người cài cũng chờ phần còn lại của lần cập nhật đó | như trên |

Các bài test này đều đỏ khi chạy với mã trước khi sửa. Riêng `installCli` chỉ được thử với ACVX cũ đang giữ thư mục, chưa thử với npm thật trên macOS và Linux.

**Điểm giữ nguyên:** khi bạn "gửi ngay" giữa một bước của quy trình, quy trình dừng lại chờ bạn sau lượt đó, không tự sang bước sau. Tự đi tiếp sẽ chạy bước kế khi bạn vừa chen vào, nên cách hiện tại an toàn hơn. Bấm "Tiếp tục" thì agent được dặn xem phần đã làm, không làm lại từ đầu.

## 6. Kiểm thử

| Kiểm tra | Kết quả |
|---|---|
| Cả bộ test trên `95ae26b`, Windows | 967 bài: 961 đạt, 0 lỗi, 6 bỏ qua (trước khi gộp `origin/main`: 966 bài, 960 đạt). Trước đợt này là 863 bài |
| Test của phần truy cập từ điện thoại (`remote/`) | 19/19 |
| Bài khởi động của `origin/main` (`test/start.test.mjs`) chạy với mã này | Đạt, nay nằm trong bộ test |
| Gọi ra ngoài trong lúc test | 0 |
| Bài tốn thời gian, bật bằng `ACVX_ROUNDS` | 52/52 với `ACVX_ROUNDS=100`: khoá và kho hoàn tác 15, nhập bị cắt 4, chuyển thư mục bị cắt 9, bản sao chat 12, cập nhật CLI 12 |
| `git diff --check` | Sạch |
| Dùng trang thật chỉ bằng bàn phím, Edge ẩn, agent giả (`tools/ui-check.mjs`, bản của `origin/main`) | 22/22: gửi, duyệt, từ chối, dừng, cài đặt, đổi tên, độ tương phản sáng và tối, zoom 200%, cuộn khi agent đang viết |
| Giao diện mới, xem tay với dữ liệu giả | Đã xem quy trình, bảng việc, hộp lệnh kiểm tra, bản sao của nhóm, bản sao chat, mục "Nâng cao". Mục "Nâng cao" thêm bàn phím, 5 ngôn ngữ và bề ngang 400 px. Các màn hình khác chưa xem ở bề ngang hẹp |

Sáu bài bỏ qua chỉ có nghĩa trên macOS và Linux: 4 bài về quyền tệp (Windows dùng danh sách truy cập của thư mục người dùng) và 2 bài về cây tiến trình (Windows dùng `taskkill`). Con số này không đổi trong suốt đợt.

Lần chạy cả bộ ngay trước đó có 2 bài đỏ, đều đã tìm được nguyên nhân. `isolation` phụ thuộc thứ tự chạy các tệp test: sửa phép thử. `eval-run` lộ một lỗi thật của công cụ đo (lý do hỏng mang tên thư mục tạm nên hai lần chạy khác nhau): sửa công cụ. Kết quả trong bảng là của lần chạy lại toàn bộ trên mã cuối.

### Tải với agent giả

Chạy trên bản chép của mã cuối, trong môi trường cách ly, 0 lần gọi ra ngoài.

| Bài | Khối lượng | Kết quả |
|---|---|---|
| Tắt ACVX bất kỳ lúc nào rồi mở lại (`tools/kill-soak.mjs --minutes 5`) | 3 máy chủ, 458 lần tắt, 985 tin đã nhận | Mọi tin đã nhận đều còn trong chat và chỉ một lần, không tin nào giao cho agent hai lần, mọi chat mở được |
| Dồn lượt không nghỉ (`tools/server-soak.mjs --minutes 9`) | 4 chat, 1.390 lượt, 180 lần Stop, 216 tin chen vào, 124 lần đóng trang | Câu trả lời nào cũng có trong lịch sử, đúng một lần |
| Lượt rất dài (`tools/stream-soak.mjs --minutes 1`) | 18 vòng, mỗi vòng 4 lượt cùng lúc, 100.000 sự kiện mỗi vòng, 3 trang mỗi lượt | 0 vòng hỏng, bộ nhớ sau dọn 4,3 MB |

Số đo theo phút của bài dồn lượt. Hai phút đầu có việc khác chạy cùng trên máy:

| Phút | Lượt cộng dồn | Bộ nhớ dùng (heap), MB | RSS, MB | CPU, % một nhân | Một lượt, trung vị / p95, ms | Đĩa, MB |
|---:|---:|---:|---:|---:|---|---:|
| 1 | 128 | 17,8 | 226 | 65 | 1.582 / 2.648 | 17 |
| 3 | 457 | 19,5 | 239 | 70 | 1.335 / 1.557 | 56 |
| 5 | 769 | 19,5 | 242 | 71 | 1.331 / 1.632 | 95 |
| 7 | 1.069 | 19,9 | 247 | 70 | 1.310 / 1.680 | 132 |
| 9 | 1.390 | 19,0 | 251 | 49 | 1.549 / 1.628 | 171 |

Heap tăng 0,4 MB sau 1.390 lượt. RSS tăng chậm dần, từ 226 lên 251 MB; bài 8 giờ sẽ cho biết có dừng hẳn không. Thời gian một lượt gồm cả agent giả nên chỉ dùng để so trước và sau, không phải tốc độ thật.

**Bài 8 giờ đã xong** (bật 02:08 ngày 23/12/2026, `node --expose-gc tools/server-soak.mjs --minutes 480 --pause 15000 --every 60`, trên bản sao mã của `95ae26b`, tức trước đợt xử lý review): 7.123 lượt, 924 lần Stop, 1.112 tin xếp hàng, 644 trang đóng giữa chừng, thoát với mã 0, không kết nối nào ra ngoài, 0 tiến trình còn lại.

| Giờ | Lượt | Heap MB | RSS MB | CPU % | Lượt ms (trung bình / p95) | Đĩa MB |
|---|---|---|---|---|---|---|
| 1 | 897 | 17,4 | 237 | 6,1 | 1.064 / 1.530 | 110 |
| 2 | 1.797 | 17,4 | 247 | 6,1 | 1.072 / 1.196 | 221 |
| 3 | 2.690 | 17,7 | 241 | 6,2 | 1.137 / 1.278 | 330 |
| 4 | 3.586 | 17,5 | 243 | 6,5 | 1.106 / 1.260 | 441 |
| 5 | 4.483 | 17,7 | 243 | 6,6 | 1.144 / 1.309 | 551 |
| 6 | 5.376 | 17,8 | 256 | 6,7 | 1.150 / 1.303 | 661 |
| 7 | 6.257 | 17,7 | 237 | 7,7 | 1.218 / 2.957 | 770 |
| 8 | 7.123 | 17,8 | 230 | 9,1 | 1.569 / 2.904 | 876 |

Heap không tăng (-0,3 MB sau khi dọn), RSS dao động 230–256 MB và không tăng dần. Đĩa tăng đều khoảng 110 MB mỗi giờ: đó là chat và mốc hoàn tác của 7.123 lượt, không phải rò rỉ. Hai giờ cuối p95 lên khoảng 2,9 giây: lúc đó cùng máy đang chạy các bộ thử khác, nên con số này không dùng để kết luận về tốc độ. Bài này chưa chạy lại trên mã sau đợt xử lý review.

### Ma trận phục hồi R01–R12

| ID | Bài test | Kết quả |
|---|---|---|
| R01 ngắt sau khi đọc | `safe-resume` R01, `crash-points` | Tự tiếp tục một lần, không nhân đôi tin |
| R02 ghi bộ đếm rồi chết | `safe-resume` R02, A01-02 | Bộ đếm 1, hỏi bạn, nêu tên bước |
| R03 đã có kết quả rồi hết quota | `safe-resume` R03 (chat và nhóm) | Bàn giao kết quả, không gọi lại |
| R04 nhóm mất đăng nhập giữa bước | `safe-resume` R04 | Không giao lại, giữ bản sao |
| R05 bấm tay và tự động cùng lúc | `safe-resume` R05/R08, 20 vòng | Một bên nhận |
| R06 Stop, chờ duyệt, tắt tự động, quá 24 giờ | `safe-resume` R06, `stop-first`, `crash-points`, `safe-resume` "one rule" | Không tự chạy |
| R07 bản ghi cũ, thiếu, hỏng | `safe-resume` R07, `damaged-files` | Chờ bạn, các chat khác vẫn phục hồi |
| R08 xác nhận hai lần | `safe-resume` R05/R08, `mobile-chat` | Một lần thử, vẫn kiểm quyền |
| R09 hết ngân sách lúc đổi tài khoản | `team-spending` R09 | Không vượt trần, giữ chi phí, báo thiếu review |
| R10 không ghi được đĩa | `safe-resume` R10, `stop-first` A01-03 | Không gọi agent, giữ tin nhắn |
| R11 khoá và đường dẫn riêng tư | `safe-resume` stepNote, `diagnostics` | Không lộ trong bàn giao và chẩn đoán |
| R12 hai việc cùng lời nhắc | `safe-resume` R12 | Hai lượt riêng |

Không mô phỏng được: CLI thật mất kết nối giữa chừng, và yêu cầu duyệt của Codex khi đổi tài khoản.

## 7. Dữ liệu, nâng cấp và quay về

| Thử | Kết quả |
|---|---|
| Dữ liệu của v1.7.2, v1.8.0, v2.0.0 → mã này → bản cũ (`node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2`) | Đạt cả 9 bước: chat, quyền, lịch, tin chờ, hoàn tác lượt cũ, và tin thêm vẫn thấy khi quay về |
| 2.0.0 mở kho hoàn tác đã dọn | Hoàn tác và chụp tiếp được, khớp từng byte |
| 2.0.0 mở dữ liệu nhập dở ở 12 điểm | Không mất chat nào |
| 2.0.0 mở dự án chuyển dở (3 cũ, 3 mới) | Mở được cả hai phần, bấm chuyển lại thì đủ |
| 2.0.0 mở quy trình dở và trường mới | Không tự chạy bước nào |

**Thêm vào thư mục dữ liệu:** `checkpoints/locks/`, `chat-copies/`, thư mục nhập tạm, `moving.json` khi đang chuyển, `acvx-undo` trong kho hoàn tác khi đang hoàn tác. `~/.acm/npm/` giữ khoá và ghi chú cập nhật CLI. Định dạng chat `.json` và `.jsonl` không đổi. 2.0.0 bỏ qua các tệp mới.

**Cần làm trước khi quay về 2.0.0:**

1. Trả lời các thẻ đang chờ, kết thúc quy trình đang dở, thoát ACVX, rồi chép `~/.acm` sang chỗ khác.
2. `storage.auto` phải là `false`. Nếu là `true`, 2.0.0 sẽ lại xoá nguyên kho lâu không dùng.
3. Không để 2.0.0 và bản mới chạy cùng lúc trên cùng dữ liệu. 2.0.0 không biết các khoá mới.
4. Chờ xong việc nhập, chuyển thư mục và cập nhật CLI.
5. Bản 1.8.0 trở về trước không hoàn tác được mốc đã dọn.

**Quay lui theo từng phần:** không có thay đổi dữ liệu một chiều. Toàn đợt nằm trong một commit: `git revert 95ae26b` trả mã về như 2.0.0. Các mục dùng chung nhiều tệp nên muốn bỏ riêng một mục thì phải sửa tay. Tự dọn, bản sao chat và cập nhật CLI đều có công tắc.

## 8. ID còn mở

| ID | Còn thiếu |
|---|---|
| A07-03 | Bài tải 8 giờ đã xong trên mã `95ae26b` (số theo giờ ở mục 6), chưa chạy lại trên mã sau đợt xử lý review. Phần còn lại của mục này đã đạt trên Windows |
| A07-04 | Cài, gỡ, cài lại, nâng cấp bằng bộ cài trên Windows, macOS, Linux. Chưa có bộ cài của mã này. Kết quả trong `docs/acvx-support-matrix.vi.md` là của 2.0.0, không dùng cho mã này |
| A07-05 | Chưa có ứng viên phát hành để đối chiếu mã băm |
| A01–B02 trên macOS và Linux | Cần CI. `.github/workflows/test.yml` đã sửa để chạy trong môi trường cách ly và tự chạy khi push lên `main`. Khi viết báo cáo chưa có kết quả |
| Node 22.16 (bản thấp nhất được hỗ trợ) | Máy này chỉ có Node 24. CI Linux có chạy 22.16 |
| A02-03, A03-02 với ổ đĩa đầy thật | Mới mô phỏng lỗi ghi ở từng bước |
| A04-03, A04-04 trên máy Android thật | Mới chạy với máy ảo giả |
| C01-03, C01-04 | Chờ duyệt ngân sách AI03 và AI04 |

## 9. Giới hạn còn lại

- ACVX chỉ biết những bước mà CLI báo ra. Không hứa "đúng một lần" với dịch vụ bên ngoài.
- Bộ chặn ra ngoài khi test chỉ chắc với tiến trình Node. Chương trình khác bị chặn qua proxy và cấu hình git, npm.
- Bản sao chat nằm cùng ổ đĩa, không cứu được khi hỏng cả ổ.
- Trình chạy test không in số test (ví dụ Gradle) chỉ được "đạt một phần".
- Quy trình cũ gặp kết quả một phần nay dừng để hỏi. Đây là thay đổi người dùng sẽ thấy.
- Chia sẻ skill và MCP giữa các tài khoản vẫn bật sẵn như 2.0.0. Kế hoạch không yêu cầu đổi.
- Phần ACVX thêm vào tin nhắn được đo bằng CLI giả: chế độ Cân bằng (mặc định) gửi ít hơn chế độ Thường 43% trên 39 nhiệm vụ. Đây là so hai chế độ của cùng bản mã, chưa phải bằng chứng cho mục tiêu của G4, và không nói gì về chất lượng câu trả lời.

**README có đoạn không còn đúng**, chưa sửa vì kế hoạch không cho phép: phần tự dọn kho hoàn tác (`README.vi.md` dòng 67 và 358 đến 362, `README.md` dòng 355) và cách nhập lịch sử khi có hai bản (`README.vi.md` dòng 557, `README.md` dòng 542 và 560).

## 10. Kiểm tra với AI thật cần duyệt

Mỗi đợt cần bạn duyệt riêng mô hình, số phiên và trần token. ACVX không tự chạy lại ngoài trần. Dữ liệu là tổng hợp.

| Đợt | Phiên | Lượt gọi agent, nhiều nhất | Nội dung |
|---|---:|---:|---|
| AI01 | 12 | 14 | 6 ca mỗi CLI (Claude, Codex): đọc, sửa có duyệt, từ chối, chạy lệnh có duyệt, Stop, mở lại phiên |
| AI02 | 36 | 52 | 18 ca còn lại mỗi CLI. Bộ 24 ca cũ còn nguyên trong công cụ (`node tools/cli-matrix.mjs --list`) |
| AI03 | 24 | 64 | 12 nhiệm vụ × chế độ Thường và Cân bằng |
| AI04 | 18 | 153 | 9 nhiệm vụ khó × một agent và nhóm agent |
| Tự học | 0 | 0 | Chỉ lấy số từ người dùng đồng ý |

AI01, chạy một lần với `claude` và một lần với `codex`. Công cụ này giới hạn theo số lượt, không theo token:

```powershell
node tools/cli-matrix.mjs --provider claude --only read,edit-allow,edit-deny,command-allow,stop-work,resume-cold --max-turns 7 --out ai01-claude.jsonl
```

AI03 và AI04, đã chạy thử với `--dry-run`. `TRAN` là trần token bạn duyệt:

```powershell
node tools/acvx-eval.mjs --real --modes acvx,balanced --tasks bug-average,bug-two-files,api-validate,api-csv,ui-escape,docs-readme,multi-cart,refactor-dup,mf-discount,rf-split,chat-facts,fo-facts --max-runs 24 --max-tokens TRAN --out ai03.jsonl
```

```powershell
node tools/acvx-eval.mjs --real --modes acvx,team --tasks hard-ledger,hard-router,hard-query,hard-markdown,mf-merge,mf-roles,mf-cursor,rf-shared,rf-table --max-runs 18 --max-tokens TRAN --out ai04.jsonl
```

AI03 là 12 nhiệm vụ, mỗi cấu hình một lần, nên theo quy tắc của công cụ kết quả sẽ mang nhãn "mẫu nhỏ, chưa kết luận" (cần ít nhất 3 lần lặp).

## 11. Việc tiếp theo

1. Review độc lập commit `95ae26b`.
2. Xem kết quả `test.yml` trên GitHub cho cả ba hệ và Node 22.16. Workflow này tự chạy khi push lên `main`.
3. Tách bản vá 2.0.x cho các lỗi ở mục 4.
4. Duyệt AI01, rồi dựng ứng viên phát hành bằng `desktop.yml` và làm A07-04, A07-05 trên đúng bộ cài đó.
5. Cho 5 đến 10 người dùng thử 3 đến 7 ngày trước bản ổn định.

## 12. Chỗ nên soi kỹ khi review

1. `src/store-lock.mjs`, `afterDead`: có trường hợp nào git còn ghi tệp của người dùng mà bị kết thúc không?
2. `src/checkpoint.mjs`, `onlyBegun`: người dùng tự làm rỗng một tệp sau khi hoàn tác bị cắt, rồi bấm hoàn tác lại, thì tệp được trả về như trước lượt. Bản chụp an toàn vẫn được tạo trước. Có chấp nhận được không?
3. `src/take-in.mjs`: kế hoạch nhập và nhật ký làm tiếp, nhất là khi người dùng nhắn tin giữa lúc bị cắt và lúc làm tiếp.
4. `src/step-ledger.mjs`, `readOnlyCommand` và `src/team-evidence.mjs`, `justCheck`: tìm lệnh có tác động mà vẫn lọt.
5. `src/web/flows.mjs`, `runOf`, `settle`, `lookAgain`: có đường nào chạy bước với quyền rộng hơn hoặc với kết quả kiểm tra đã cũ?
6. `src/relocate.mjs`: các bước trước và sau điểm không quay lại.
7. `remote/tunnel.mjs`, `stopProcesses`: khoảng 5 phút dùng để nhận ra tiến trình của mình có quá rộng không?

## Phụ lục A. Trạng thái từng ID

Tất cả trên Windows, Node 24, agent giả. Trước và sau của từng ID ghi trong nhật ký.

| ID | Bài test hoặc lệnh | Số vòng | Trạng thái |
|---|---|---|---|
| A01-01 | `test/step-ledger.test.mjs` | 1 | Đạt |
| A01-02 | `test/safe-resume.test.mjs` (A01-02, R02–R04) | 1 mỗi ca | Đạt |
| A01-03 | `test/safe-resume.test.mjs`, `test/stop-first.test.mjs` | 1 mỗi ca | Đạt |
| A01-04 | `test/stop-first.test.mjs`, `test/safe-resume.test.mjs` (R05/R08) | 20 | Đạt |
| A02-01 | `test/storage.test.mjs`, `test/checkpoint-tidy.test.mjs` | 7 dạng cấu hình | Đạt |
| A02-02 | `ACVX_ROUNDS=100 node tools/test-run.mjs test/store-lock.test.mjs` | 100 mỗi cặp, thêm 300 lần giành khoá | Đạt |
| A02-03 | Như trên | 51 điểm kill, 16 điểm đầy đĩa, 40 lần chụp bị kill, 30 lần hoàn tác bị kill | Đạt. Đầy đĩa là lỗi giả ở từng bước, chưa thử trên ổ đầy thật |
| A02-04 | `test/checkpoint-tidy.test.mjs` và kịch bản mở bằng mã `v2.0.0`, `v1.8.0` | 1 | Đạt với 2.0.0 |
| A03-01 | `test/take-in.test.mjs`, `test/transfer.test.mjs` | 1 | Đạt |
| A03-02 | `ACVX_ROUNDS=100 node tools/test-run.mjs test/take-in-cut.test.mjs` | Mọi bước của hai loại gói | Đạt. Đầy đĩa là lỗi giả |
| A03-03 | `test/take-in.test.mjs` | 1 mỗi ca | Đạt |
| A04-01 | `test/workflow.test.mjs` (4 bài) | 1 mỗi ca | Đạt |
| A04-02 | `test/workflow.test.mjs` (2 bài) | 1 mỗi ca | Đạt |
| A04-03 | `test/mobile.test.mjs` | 7 độ trễ (0 đến 5000 ms) với 6 kiểu thay đổi | Đạt với máy giả |
| A04-04 | `test/mobile.test.mjs`, `test/mobile-chat.test.mjs`, `test/workflow.test.mjs` | 1 mỗi ca | Đạt với máy giả |
| A05-01 | `test/relocate-cut.test.mjs` (tắt ở từng bước, đầy đĩa ở từng bước, 100 chat, HTTP) | Mặc định một phần tư số bước; `ACVX_ROUNDS=100` chạy mọi bước, 2 bài đạt | Đạt |
| A05-02 | Như trên (A sang B sang C, có dự án mới ở A và ở B) | 1 | Đạt |
| A05-03 | Như trên (kho bị chương trình khác hoặc ACVX khác giữ, hai lệnh cùng lúc) | 1 mỗi ca | Đạt |
| A06-01 | `test/cli-update-lock.test.mjs`, hai tiến trình, hai thư mục dữ liệu, một prefix | 50 (`ACVX_ROUNDS=50`), mặc định 12 | Đạt |
| A06-02 | Như trên: tắt cứng ACVX giữa chừng, npm treo, npm không dừng được, mất mạng giả | 1 mỗi ca | Đạt |
| A06-03 | Như trên: sai phiên bản, bản mới hỏng, bản cũ cũng hỏng, CLI không từ npm | 1 mỗi ca | Đạt |
| B01-01 | `test/chat-copies.test.mjs`: 100 chat, 100.000 tin, tệp rỗng, byte 0, dòng cuối cắt | 1 | Đạt |
| B01-02 | Như trên: tắt cứng ở từng bước, đoạn bị hỏng, đầy đĩa, hết hạn mức | Mọi bước với `ACVX_ROUNDS=100` | Đạt |
| B01-03 | Như trên và `2.0.0` mở dữ liệu có bản sao | 1 mỗi ca | Đạt |
| B01-04 | `node tools/chat-copies-bench.mjs` (100 chat × 1000 tin, 66,3 MB) | 3 mỗi cấu hình, đảo thứ tự | Đạt |
| B02-01 | `test/check-evidence.test.mjs`, `test/test-counts.test.mjs`, `test/verify.test.mjs` | 1 mỗi ca | Đạt |
| B02-02 | `test/check-evidence.test.mjs`, `test/workflow.test.mjs` | 1 mỗi ca | Đạt |
| B02-03 | `test/check-evidence.test.mjs`, `test/team-files.test.mjs`, `test/team-copies.test.mjs` | 1 mỗi ca | Đạt |
| C01-01 | `test/eval-run.test.mjs`, `test/eval-tasks.test.mjs`; `node tools/acvx-eval.mjs` | 2 | Đạt |
| C01-02 | `test/fresh-defaults.test.mjs`, `remote/remote.test.mjs`, `test/i18n.test.mjs` | 1 mỗi ca | Đạt. Android và cập nhật CLI dựa vào bài test của A04 và A06 |
| C01-03 | `node tools/acvx-eval.mjs --real --modes acvx,balanced …` | 0 | Chờ duyệt ngân sách |
| C01-04 | `node tools/acvx-eval.mjs --real --modes acvx,team …` | 0 | Chờ duyệt ngân sách |
| A07-01, A07-02 | `test/isolation.test.mjs`, `tools/test-run.mjs` | 1 | Đạt |
| A07-03 | `node tools/test-run.mjs "test/*.test.mjs"`; `tools/server-soak.mjs`, `tools/kill-soak.mjs`, `tools/stream-soak.mjs` | 1; tắt 458 lần; 1.390 lượt; 8 giờ với 7.123 lượt | Đạt trên Windows với mã `95ae26b`; chưa chạy lại 8 giờ trên mã sau đợt xử lý review |
| A07-04 | `node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2` | 1 mỗi bản | Đạt ở mức dữ liệu. Chưa có bộ cài của mã này; macOS và Linux chưa chạy |
| A07-05 | — | 0 | Chờ |

## Phụ lục B. Tệp thay đổi

`git diff --stat d822044 95ae26b`: 79 tệp sửa, +3.489/−1.124 dòng; 24 tệp mới, 4.745 dòng.

**Đã sửa** (thêm/bớt):

```text
.github/workflows/test.yml      +3/-2
bin/acm.mjs                     +6/-2
docs/acvx-upgrade-status.vi.md  +244/-0
remote/desktop.mjs              +1/-1
remote/package.json             +1/-1
remote/public/catalog.js        +70/-5
remote/public/server-text.js    +67/-3
remote/remote.test.mjs          +29/-0
remote/tunnel.mjs               +33/-12
src/attachments.mjs             +7/-6
src/chats.mjs                   +17/-4
src/checkpoint-tidy.mjs         +122/-46
src/checkpoint.mjs              +126/-28
src/cli-install.mjs             +21/-3
src/cli-update.mjs              +218/-50
src/config.mjs                  +7/-0
src/fsx.mjs                     +15/-13
src/learning/store.mjs          +7/-2
src/mobile/desk.mjs             +47/-17
src/orchestrator.mjs            +16/-9
src/path-map.mjs                +8/-0
src/proc-tree.mjs               +10/-0
src/project-pack.mjs            +22/-20
src/projects.mjs                +7/-2
src/relocate.mjs                +321/-95
src/runners.mjs                 +17/-6
src/step-ledger.mjs             +103/-44
src/storage.mjs                 +103/-34
src/tar.mjs                     +23/-5
src/team-copies.mjs             +1/-0
src/team-evidence.mjs           +30/-5
src/team-experience.mjs         +13/-5
src/team-files.mjs              +4/-1
src/team.mjs                    +20/-8
src/test-counts.mjs             +97/-20
src/tool-events.mjs             +4/-3
src/transfer.mjs                +39/-436
src/web/api-chat.mjs            +7/-2
src/web/api-projects.mjs        +16/-8
src/web/api-storage.mjs         +35/-3
src/web/checks.mjs              +30/-14
src/web/flows.mjs               +69/-18
src/web/public/app.js           +10/-3
src/web/public/board.js         +3/-1
src/web/public/catalog.js       +70/-5
src/web/public/checks.js        +6/-2
src/web/public/flows.js         +21/-6
src/web/public/project-list.js  +4/-0
src/web/public/server-text.js   +67/-3
src/web/public/storage.js       +99/-8
src/web/public/style.css        +7/-1
src/web/public/team-copies.js   +1/-0
src/web/public/transfer.js      +12/-5
src/web/public/verdict.js       +6/-2
src/web/recover.mjs             +4/-3
src/web/server.mjs              +79/-27
src/workflow.mjs                +66/-11
src/worktree.mjs                +39/-9
test/checkpoint-tidy.test.mjs   +74/-10
test/eval-run.test.mjs          +54/-4
test/eval-tasks.test.mjs        +21/-2
test/helpers.mjs                +23/-18
test/mobile-chat.test.mjs       +18/-1
test/mobile.test.mjs            +115/-0
test/project-pack.test.mjs      +5/-0
test/relocate.test.mjs          +23/-1
test/safe-resume.test.mjs       +64/-0
test/step-ledger.test.mjs       +99/-1
test/storage.test.mjs           +71/-12
test/team-evidence.test.mjs     +11/-4
test/team-spending.test.mjs     +14/-0
test/test-counts.test.mjs       +18/-2
test/transfer.test.mjs          +3/-3
test/verify.test.mjs            +7/-3
test/web.test.mjs               +10/-3
test/workflow.test.mjs          +140/-3
tools/acvx-eval.mjs             +159/-28
tools/server-soak.mjs           +17/-7
tools/test-run.mjs              +13/-3
```

**Mới** (số dòng):

```text
src/chat-copies.mjs              403
src/check-inputs.mjs             102
src/store-lock.mjs               170
src/take-in.mjs                  932
test/chat-copies.test.mjs        293
test/check-evidence.test.mjs     365
test/cli-update-lock.test.mjs    284
test/fixtures/copies-worker.mjs  8
test/fixtures/fake-npm.mjs       28
test/fixtures/import-worker.mjs  13
test/fixtures/move-worker.mjs    13
test/fixtures/store-worker.mjs   70
test/fixtures/update-worker.mjs  38
test/fresh-defaults.test.mjs     116
test/isolation.test.mjs          116
test/relocate-cut.test.mjs       352
test/stop-first.test.mjs         160
test/store-lock.test.mjs         349
test/take-in-cut.test.mjs        253
test/take-in.test.mjs            289
tools/chat-copies-bench.mjs      73
tools/eval-stand-in.mjs          113
tools/test-env.mjs               90
tools/test-guard.cjs             115
```

Hai tệp `ACVX-Implementation-Plan-2.x.vi.md` và `ACVX-Claude-Prompt-2.x.md` là của chủ dự án, không bị sửa và không có trên GitHub.

## Phụ lục C. Chạy lại

```powershell
node tools/test-run.mjs "test/*.test.mjs"
```

```powershell
node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2
```

```powershell
$env:ACVX_ROUNDS = '100'; node tools/test-run.mjs --test-timeout=600000 test/store-lock.test.mjs test/take-in-cut.test.mjs test/relocate-cut.test.mjs test/chat-copies.test.mjs; Remove-Item Env:ACVX_ROUNDS
```

```powershell
node tools/acvx-eval.mjs
```
