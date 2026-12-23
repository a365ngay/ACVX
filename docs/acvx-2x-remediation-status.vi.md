# ACVX 2.x: xử lý báo cáo review độc lập của `95ae26b`

Tài liệu ghi theo từng nhóm, khi nhóm đó xong. Phần xử lý nằm trong một commit trên `main` ở máy của chủ dự án, ngay sau `df7c4db`: chưa push, chưa đổi phiên bản.
"Đỏ trước" nghĩa là bài thử mới đã chạy trên bản sao của mã cũ (`df7c4db`) và không đạt.

## R1. F08, dọn thư mục tạm khi chạy thử

- **Kết luận:** reviewer đúng. Trình chạy thử cũ tìm thư mục theo tiền tố tên và tuổi, nên trong một thư mục tạm giả nó đã xoá `acm-save-photos` 30 ngày tuổi không phải của nó.
- **Sửa:** mỗi lần chạy có một thư mục riêng `<temp>/acvx-t/r-XXXX`, trong đó có giấy ghi của chính lần chạy. Chỉ thư mục có giấy đúng tên, nằm trực tiếp trong `acvx-t`, không phải liên kết, quá một ngày và mọi tiến trình đã hết mới bị dọn. (`tools/test-env.mjs`, `tools/test-run.mjs`, `test/helpers.mjs`)
- **Bài thử:** `test/isolation.test.mjs`, 7/7 đạt, đỏ trước.
- **Hệ quả:** thư mục `acvx-t-*`, `acm-*` cũ còn trong %TEMP% không được tự dọn nữa.

## R2a. F01–F03, chạy lại lệnh sau khi bị ngắt

- **Kết luận:** reviewer đúng cả ba.
- **Sửa:** một lệnh hỏng chỉ hết nghi ngờ khi chính lệnh đó chạy lại thành công, khi tệp nó sửa được đọc hoặc sửa lại thành công, hoặc khi nó là lệnh kiểm tra mà dự án đã đặt cho tự chạy. Không còn suy từ tên lệnh (`npm test`…) rằng lệnh đó vô hại. `>$null` chỉ được coi là bỏ đầu ra trong PowerShell. (`src/step-ledger.mjs`, `src/team-evidence.mjs`, `src/tool-events.mjs`, `src/tool-output.mjs`, `src/projects.mjs`)
- **Bài thử:** `step-ledger`, `team-evidence`, `tool-events` 39/39; `safe-resume` 22/22, gồm một dự án mà `npm test` thật ghi thêm đơn hàng rồi báo lỗi. Đỏ trước.
- **Người dùng sẽ thấy:** ACVX dừng lại hỏi nhiều hơn khi tài khoản hết hạn mức ngay sau một lệnh lỗi.

## R2b. F04–F06 và phần kho hoàn tác của F09

### F04, hoàn tác ghi đè nội dung người dùng

- **Kết luận:** reviewer đúng. Tệp rỗng, tệp bị cắt ngắn hoặc bị xoá không chứng minh được là git đang ghi dở.
- **Sửa:** bỏ hẳn cách đoán theo tiền tố và nhật ký `acvx-undo`. Git ghi nội dung cần đưa về vào một chỗ riêng trong kho; ACVX chép từng tệp cạnh chỗ của nó, xem lại lần cuối rồi thay bằng một lần đổi tên. Tệp vì thế không bao giờ ở trạng thái ghi dở, và lần hoàn tác bị ngắt có thể bấm lại để làm tiếp. Không ghi qua liên kết ra ngoài dự án.
- **Thêm:** tệp đang bị chương trình khác giữ được báo riêng và lượt đó vẫn hoàn tác lại được. Trước đây cả lần hoàn tác báo lỗi.
- **Giới hạn:** giữa lần xem cuối và lần đổi tên còn vài micro giây; nội dung lưu trước khi bắt đầu hoàn tác vẫn có trong mốc an toàn. Quyền thực thi và liên kết mềm chỉ kiểm được trên Linux/macOS, chờ CI.

### F05, hoàn tác khi không có khoá

- **Kết luận:** reviewer đúng.
- **Sửa:** hoàn tác, dọn, chuyển kho đều dừng khi không lấy được khoá, và nói rõ lý do: không có quyền, ổ không hỗ trợ khoá, ổ đầy, hay lỗi đọc ghi. Chỉ chụp mốc được đi tiếp, vì nó chỉ thêm; khi đó nó không dọn gì.
- **Tự tìm thêm (reviewer chưa nêu):** khi tệp khoá chỉ đọc, SQLite trả lời "đã khoá" cho mọi bên, nên hai ACVX cùng tin là mình giữ khoá. Nay ACVX kiểm quyền ghi trước.

### F06, hai thư mục chỉ khác chữ hoa/thường

- **Kết luận:** reviewer đúng.
- **Sửa:** ACVX hỏi ổ đĩa xem hai tên có phải một thư mục không. Tên kho cũ giữ nguyên cho thư mục nó được tạo; thư mục kia có kho riêng. Kho cũ dùng chung được giữ nguyên, thư mục kia chỉ xem được thay đổi cũ và được báo xung đột. Hoàn tác khoá theo thư mục thật, nên đi qua liên kết cũng chỉ có một bên ghi.
- **Đã rà:** `lazy-config`, `path-map`, `relocate`, `history/indexer`, `library` đã sửa; `normCwd`, `learning/client`, `team-files` vốn đã phân biệt trên Linux.
- **Giới hạn:** trên Windows, thư mục được bật phân biệt chữ hoa (hiếm) đã có kho hoàn tác riêng, nhưng danh sách dự án và ghi nhớ vẫn gộp hai tên làm một.

### F09, phần `store-lock.mjs`

- **Sửa:** so đúng tham số `--git-dir` và đúng thư mục, không so chuỗi con. ACVX không còn đóng tiến trình git nào; nó chờ tối đa 30 giây rồi báo bận. Không đọc được danh sách tiến trình thì không xoá khoá của git, trừ khi máy đã khởi động lại từ lúc đó.

**Bài thử:** `test/store-lock.test.mjs` (22 bài) và `test/path-case.test.mjs` (7 bài, chạy thật trên một thư mục Windows bật phân biệt chữ hoa). Trên mã cũ 13 bài không đạt.

## R3. F07 và F14, bản sao nội dung chat

- **Kết luận:** reviewer đúng cả hai. Bản sao chỉ nhìn kích thước và giờ sửa của tệp chat; một chương trình khác ghi đè trong tệp mà giữ nguyên kích thước thì bản sao vẫn được coi là khớp, và "Khôi phục" trả về nội dung cũ.
- **Sửa F07:** tách hai câu hỏi. Bản sao còn nguyên vẹn không: so mã băm từng đoạn. Bản sao có đúng là chat hiện nay không: chỉ được coi là đúng khi tệp chính là tệp đã so (cùng tệp, kích thước, các mốc giờ) hoặc từ đó chỉ có ACVX ghi thêm, điều mà `chats.mjs` tự theo dõi. Mọi trường hợp khác đều so lại từng đoạn với chat, và ít nhất mỗi ngày một lần với chat đang dùng. Chat bị xoá hẳn trong lúc đang chép không quay lại ở đâu cả. Hai ACVX chép cùng lúc không làm mất danh sách hay đoạn nào.
- **Sửa F14:** bản sao chat tắt cho tới khi bạn bật (`chatCopies.on === true`). Đã có bản sao từ trước thì vẫn xem, kiểm tra và khôi phục được khi đang tắt. Trang Cài đặt nói rõ đang tắt, bao nhiêu chat chưa có bản sao, và rằng bản sao nằm cùng ổ đĩa nên không thay được sao lưu ở nơi khác.
- **Bài thử:** `test/chat-copies.test.mjs`, 17 bài, trong đó 5 bài mang mã F07 (F07-01, 02, 03, 06, 07); `test/fresh-defaults.test.mjs` kiểm mặc định tắt. Trên mã cũ 4 trong 5 bài F07 không đạt; F07-07 (hai ACVX chép cùng lúc) đạt từ trước và được giữ làm bài hồi quy.
- **Đo lại sau khi sửa** (`node tools/chat-copies-bench.mjs`, 100 chat × 1.000 tin, 66,3 MB, ba lượt đảo thứ tự): ghi thêm một tin p50 1,13 ms khi tắt và 1,09 ms khi bật, p95 1,79 và 1,71 ms. Lần chép đầu 2,0–3,7 giây, bản sao chiếm 17,3 MB, khôi phục 100.6xx tin trong 0,56–0,65 giây. RSS 122 MB khi tắt, 135–170 MB khi bật.

## R4. F09, F10 và F12, tiến trình của ai

- **Kết luận:** reviewer đúng cả ba. Số tiến trình cộng với "bắt đầu trong vài phút quanh lúc ghi" không chứng minh được tiến trình là của ACVX: Windows dùng lại số tiến trình sau vài giây.
- **Sửa chung:** `src/proc-tree.mjs` có `identify()`, trả về với mỗi số tiến trình: thời điểm bắt đầu, tệp chương trình, tham số. Không đọc được thì trả về "không biết", và "không biết" không bao giờ dẫn tới kết thúc tiến trình.
- **Truy cập từ điện thoại (F10-01, 02, 04):** khi tắt, ACVX chỉ kết thúc hai tiến trình nếu chứng minh được: một là chương trình `cloudflared` trong thư mục của chính ACVX, một là `node` đang chạy `relay.mjs` của ACVX, và thời điểm bắt đầu khớp với lúc ghi. Bản ghi của ACVX tới 2.0 không có thời điểm bắt đầu: không kết thúc gì. Khi không chứng minh được, ACVX báo "Không thể xác nhận tiến trình truy cập từ xa thuộc ACVX. Tiến trình được giữ nguyên để tránh đóng nhầm chương trình." kèm số tiến trình, và vẫn hiện là đang bật.
- **Cập nhật CLI (F10-03):** npm trong ghi chú chỉ bị kết thúc khi dòng lệnh của nó là `install` vào đúng thư mục trong ghi chú.
- **Cài CLI khi ACVX bị tắt (F12):** cài và cập nhật dùng chung một khoá cho mỗi thư mục npm. ACVX bị tắt giữa lúc cài thì npm vẫn chạy tiếp; ACVX mở sau thấy nó, chờ nó xong, không cài chồng lên. Cài và cập nhật trong cùng thư mục không bao giờ chạy cùng lúc.
- **Tự tìm thêm:** `stop()` của truy cập từ điện thoại có thể kết thúc một tiến trình vừa nhận lại số cũ.
- **Bài thử:** `remote/remote.test.mjs` (C01-02, F10-01, 02, 04), `test/cli-update-lock.test.mjs` (F10-03, F12-01, F12-02 với 50 vòng, F12-03). Mọi tiến trình bị kết thúc trong bài thử đều do chính bài thử mở. Đỏ trước: 2 bài của CLI và 1 bài của điện thoại không đạt trên mã cũ.
- **Giới hạn:** giữa lúc mở npm và lúc ghi số của nó còn một khoảnh khắc không có ghi chú. Cột "đang chạy" và việc tự bật lại truy cập từ điện thoại vẫn dựa vào số tiến trình; hai chỗ này không kết thúc gì. Cài bị cắt ngang có thể để lại chương trình cài dở: lần sau ACVX cài lại. Đoạn `identify` cho macOS và Linux chưa chạy trên máy thật.

## R5. F11 và F13

### F11, nhập chat lúc chương trình khác đang ghi

- **Kết luận:** reviewer đúng. Lúc đặt tệp lịch sử của chat vào chỗ, mã cũ đã kiểm xong từ trước; chương trình khác ghi vào giữa hai bước thì phần đó bị thay mất.
- **Sửa:** chat mới được đặt vào bằng liên kết cứng, thao tác này tự thất bại nếu tệp đã có. Chat đã có được kiểm lại ngay trong bước đặt. Khi thấy có thay đổi, ACVX quyết định lại từ đầu cho chat đó, tối đa 5 lần, rồi báo "Chat … đang được một chương trình khác ghi".
- **Bài thử:** `test/take-in-cut.test.mjs` F11-01, 02, 03, 07 và F11-05, 06, 07. Đỏ trước: cả ba tình huống (chat mới, chat tách đôi, chat nối thêm) đều mất tin của chương trình kia.
- **Giới hạn:** với chat đã có, giữa lần kiểm cuối và lần đổi tên còn hai lời gọi hệ thống.

### F13, quyền khi làm lại bước chỉ được xem

- **Kết luận:** reviewer đúng ở điểm chính. Nhánh tạo từ bước "chỉ xem" trong một chat không tự đặt quyền chỉ nhớ "theo tài khoản". Khi tài khoản sau đó được đặt quyền rộng hơn, "Thử lại" chạy với quyền rộng đó. Tái hiện: mong `plan`, mã cũ chạy `bypassPermissions`.
- **Sửa:** nhánh giữ thêm một mức trần (`overrides.ceiling`), là mức hẹp hơn giữa trần đang có và quyền của bước. Trần áp cho mọi tài khoản và nền tảng, cả tài khoản thêm sau, qua khởi động lại và qua nhánh của nhánh. Trần chỉ hết khi chính bạn chọn quyền cho chat. Luật "luôn cho phép" không giúp chat có trần "chỉ xem" ghi được tệp. Khi bị giữ lại, ACVX nói một lần. Khi nền tảng khác nhận lượt mà nó hỏi ít hơn (Codex không có chế độ hỏi từng thao tác), ACVX nói rõ.
- **F13-07:** về quyền thì không tái hiện được: lượt quy trình mới bắt đầu ở bước đầu với nhãn riêng. Nhưng lúc kiểm thấy lỗi khác: câu trả lời "tệp đã đổi" của một lần xem lại cũ làm lượt mới bị treo, không bao giờ chạy. Đã sửa trong `web/flows.mjs`.
- **Bài thử:** `test/permission-ceiling.test.mjs`, 5 bài. Trên mã cũ F13-01/03, F13-04 và phần "tệp đã đổi" của F13-07 không đạt; F13-02 và F13-05 đạt cả trên mã cũ, giữ làm bài hồi quy.
- **Dữ liệu:** trường mới `overrides.ceiling` trong tệp chat. ACVX 2.0.0 bỏ qua và giữ nguyên trường này, nhưng không áp trần.

## R6. F15, F16 và F17

### F15, tên tệp kiểm chứng

- **Kết luận:** reviewer đúng. Dấu `\` bị đổi thành `/` trên mọi hệ điều hành, trong khi trên Linux và macOS `\` là một ký tự hợp lệ trong tên tệp.
- **Sửa:** `inputName` chỉ đổi dấu khi hệ điều hành dùng `\` làm dấu ngăn thư mục.
- **Bài thử:** `test/check-evidence.test.mjs` F15-01, 02 chạy quy tắc của cả hai hệ trên bất kỳ máy nào. Phần tạo tệp thật theo kiểu POSIX chỉ chạy được trên Linux/macOS: chờ CI.

### F16, bốn bài không đạt trên CI

| Bài | Nguyên nhân | Sửa |
|---|---|---|
| `check-evidence` B02-02 | Chính là F15 | Như trên |
| `checkpoint-tidy` | Ngưỡng gom đối tượng tính theo khối đĩa, bài thử tính theo nội dung; hệ tệp của CI có khối 4 KiB | Chỉ sửa bài thử: ngưỡng lấy theo chỗ thật sự chiếm trên đĩa. Thêm bài F16-01 tái hiện đúng tình huống CI trên Windows |
| `isolation` A07-01 | Bài thử mở CLI bằng tên trần; trên Linux/macOS lớp chặn thứ nhất từ chối, bài thử lại chờ lớp thứ hai | Kiểm riêng từng lớp |
| `phase3` (`updateBlocked`) | Mọi tệp thử dùng chung một thư mục nhà, nên khoá CLI của tệp khác trông như "một ACVX khác đang cập nhật" | Mỗi tệp thử có thư mục nhà riêng (`homeAt` trong `tools/test-env.mjs`). `status()` nói thêm lý do trong `updateBlockedBy` |

- **Lỗi của chính bản sửa, bắt được khi chạy cả bộ:** lần sửa đầu cho `isolation` mở CLI bằng tên ngay trong tiến trình thử. Lớp chặn từ chối đúng, nhưng ghi lần thử đó vào danh sách "tìm cách ra ngoài" của cả lượt chạy, nên trình chạy thử kết thúc với mã 1 dù không bài nào sai. Đã chuyển lần thử vào một tiến trình con có danh sách riêng.
- **Chưa kiểm được:** hai luồng CI dò CLI trên Windows (`cli-matrix --probe`, `cli-update-check`) không đạt ở lần chạy 51223489349. Đọc nhật ký cần đăng nhập GitHub, và không được cài CLI thật để thử, nên nguyên nhân chưa rõ.

### F17, kết quả đổi thư mục

- **Kết luận:** reviewer đúng. Kết quả trả về `undo: true` trong khi `parts.undo` là `left`.
- **Sửa:** `undo` chỉ đúng khi kho hoàn tác đã theo sang hoặc dự án không có kho. Kết quả có thêm `state`: `done`, `pending` (ACVX làm tiếp), `failed` (đã thôi). Khi còn phần bắt buộc, trang nói "Chưa đổi xong thư mục của dự án, còn: …" thay cho "Đã đổi thư mục".
- **Bài thử:** `test/relocate-cut.test.mjs` F17-01, 02. Đỏ trước.

## R7. F18, giao diện

Reviewer đúng ở chỗ báo cáo trước chưa chứng minh. Lần này đã mở trang thật với agent giả (`tools/ui-replay.mjs`, thư mục dữ liệu tạm) và kiểm bằng bàn phím:

| Tiêu chí | Cách kiểm | Kết quả |
|---|---|---|
| F18-01 người mới tạo chat và chạy một agent | Ctrl+Shift+O, gõ tin, Enter | Tiêu điểm vào ô soạn tin, một agent trả lời, không có nút nhóm agent nào chen vào. Bài `fresh-defaults` giữ điều này ở máy chủ |
| F18-02 người cũ vẫn thấy nhóm agent và cài đặt đã lưu | Ctrl+, rồi mục "Nhóm agent" | Ba chế độ và danh sách nhóm còn đủ. Bài "an older setup keeps what was chosen in it" |
| F18-03 trạng thái bản sao đọc được | Mục "Dữ liệu & chuyển máy" | Thấy: đang tắt hay bật, lần chép cuối, số tin chưa có bản sao, số chat chưa có bản sao, lỗi và hết chỗ |
| F18-04 bàn phím, tiêu điểm, chuỗi dịch | Bật và tắt bằng phím cách | **Có lỗi:** sau mỗi lần đổi, cả mục được vẽ lại và tiêu điểm rơi về đầu trang. Đã sửa cho mục Dung lượng và mục Bản sao chat, kể cả nút "Xem trước khi dọn": trong lúc xem trước, mục được vẽ lại mỗi giây và nút đổi thành "Dừng" rồi "Đóng"; kiểm trên trang thật thì tiêu điểm ở nguyên nút đó qua cả ba lần đổi. Chuỗi mới có đủ 10 ngôn ngữ (`test/i18n.test.mjs`) |
| Chat tách đôi khi nhập | Đọc mã `web/public/transfer.js` | Báo "Khác nội dung với chat đang có nên thành chat riêng" kèm tên, chat mới có "(2)" |
| Quy trình dừng | Đọc mã `web/public/flows.js` | Có lý do cho từng kiểu dừng và nút bước tiếp |

- **Giới hạn:** dự án không có khung thử trình duyệt, nên bài hồi quy của F18-04 chỉ giữ hai điều kiện trong mã nguồn; hành vi thật được kiểm bằng tay một lần. Trang trên điện thoại và các mục cài đặt khác chưa được đi hết bằng bàn phím. Hai dòng cuối bảng mới đọc mã, chưa bấm thử.
- **Sửa kèm:** bài thử cũ về tắt truy cập từ điện thoại trong `fresh-defaults` dùng hai tiến trình không phải của ACVX làm vật thế. Sau F10 ACVX đúng là không kết thúc chúng nữa, nên bài thử treo. Bài thử nay dùng hai vật thế đúng kiểu; kỳ vọng không đổi.

## R8. Chạy cả bộ, quay về và tải

### Cả bộ thử

Chạy từng phần một (`--test-shard=i/3`, lần lượt), sau khi sửa xong:

| Phần | Số bài | Đạt | Không đạt | Bỏ qua | Thời gian | Mã thoát |
|---|---|---|---|---|---|---|
| 1/3 | 278 | 276 | 0 | 2 | 87 giây | 0 |
| 2/3 | 377 | 373 | 0 | 4 | 226 giây | 0 |
| 3/3, lần đầu | 360 | 359 | 1 | 0 | 267 giây | 1 |
| 3/3, chạy lại | 360 | 360 | 0 | 0 | 329 giây | 0 |
| `remote/` | 19 | 19 | 0 | 0 | 49 giây | 0 |

Không phần nào ghi lần tìm cách ra khỏi máy.

Các lần chạy trên dùng thư mục làm việc, trong đó có lẫn thay đổi của một việc khác do người khác làm cùng lúc (nút "Điều khiển desktop" trong Cài đặt từ khoảng 10:41 ngày 23/12; Claude chờ sẵn và danh sách MCP từ 11:47). Phần đó không thuộc đợt này và không nằm trong commit. Danh sách tệp và cách tách nằm ở mục 2 của `docs/acvx-2x-independent-review-response.vi.md`. Chạy lại trên đúng phần được commit, xuất riêng ra thư mục khác, từng phần một: 1.014 bài của `test/` và 19 bài của `remote/` đều đạt, mã thoát 0; 9 bài tự bỏ qua (6 bài chỉ dành cho Linux/macOS, 3 bài cần chương trình phụ dựng sẵn trong `native/`, không nằm trong Git).

- **A03-02 không đạt một lần** (nhập lịch sử một dự án, cắt ở bước 26 `file 12 >`): lần làm tiếp kết thúc bằng một lỗi, dữ liệu giữ nguyên như lúc bị cắt, không mất gì. Không tái hiện được trong 20 lần chạy riêng với mọi điểm cắt (960 lần cắt). Giả thuyết về khoá chưa được nhả đã đo và không đúng. Bài thử nay báo luôn lỗi của lần làm tiếp. **Chưa rõ nguyên nhân, chưa sửa gì trong mã.**
- **Chạy ba phần cùng lúc** trên máy này: hai lần, lần nào cũng có bài của `checkpoint-tidy` chạm giới hạn 180 giây của lệnh chạy (1 bài, rồi 2 bài). Chạy riêng mất 4–5 giây. Mã `df7c4db` và mã này chạy cạnh nhau chậm như nhau: 111 bài chung mất 354 và 344 giây, một lệnh git có lúc mất 13–15 giây ở cả hai. Vậy đây là giới hạn của máy lúc đó (các chương trình khác của chủ máy đang chạy), không phải do phần sửa. Chưa rõ vì sao git chậm đến vậy khi chạy song song.
- **Một lỗi do chính tôi gây ra, đã sửa:** xem F16 ở R6 (bài `isolation` làm cả lượt chạy kết thúc với mã 1).

### Nâng cấp và quay về

- `node tools/upgrade-check.mjs v2.0.0 v1.8.0 v1.7.2`: 9 bước đều đạt (ghi bằng bản cũ, mở bằng mã này, mở lại bằng bản cũ).
- `node tools/rollback-check.mjs v2.0.0` (công cụ mới): bốn phần đều đạt, mã thoát 0. Dữ liệu do mã này ghi, mở bằng 2.0.0, rồi mở lại bằng mã này. 2.0.0 không tự chạy lại lượt dở, không bật lại tự dọn, không mở truy cập từ điện thoại, không đổi quyền tài khoản; mọi dòng chat còn nguyên từng byte; hoàn tác dưới 2.0.0 trả tệp về đúng nội dung cũ; thư mục `chat-copies/` không bị đụng tới.
- **Không tự quay lui được:** trần quyền của chat (`overrides.ceiling`) được giữ trong tệp nhưng 2.0.0 không áp nó; và với hai thư mục chỉ khác chữ hoa/thường, 2.0.0 gộp hai kho hoàn tác làm một, nên sau khi quay lại mã này các mốc cũ của một trong hai thư mục chỉ còn xem được. Chi tiết ở mục 7 của `docs/acvx-2x-independent-review-response.vi.md`.

### Tải

- Bài 8 giờ (7.123 lượt) là của mã `95ae26b`, **chưa chạy lại** trên mã đã sửa.
- Bài 3 phút trên mã đã sửa: 170 lượt, mã thoát 0, heap 16–17 MB không tăng. Mã `df7c4db` và mã này chạy cạnh nhau 3 phút: 168 và 180 lượt, p95 một lượt 3,8–7,3 và 3,9–6,4 giây. Không thấy phần sửa làm chậm.
- Bản sao chat sau khi sửa F07: số đo ở R3.
