# ACVX 2.1.2 — Trả lời review độc lập lần 3, và đề nghị review lần 4

Ngày: 2026-12-24. Người làm: Claude, theo từng yêu cầu của chủ dự án.
Tài liệu này để reviewer lần 4 kiểm. Không mục nào tự nhận `VERIFIED_FIXED`: chỉ ghi việc đã làm, bằng chứng đã có và chỗ còn hở.

---

## 0. Đề nghị với reviewer

Bạn đã review lần 3 ở `d76a629` và kết luận **NO-GO**. Đây là phần trả lời. Hãy review độc lập **lần 4**, theo đúng cách bạn đã làm: clone đầy đủ, tự chạy, tự viết bài thử, không sửa mã sản phẩm, không tin kết luận trong tài liệu này.

**Hai mốc cần xem, kết luận riêng cho từng mốc:**

| Mốc | Commit | Trạng thái |
|---|---|---|
| **A. Bản 2.1.2** | tag `v2.1.2` = `99d29e2e4926e5134d8b8686e3e7fa8e45afbfb9`, tree `5efb70f9eaaf5af5fa54cb292b0ce4169f9f5a3c` | **Đã phát hành**, đang là Latest |
| **B. Một bản sửa sau 2.1.2** | `493e103b6c5e78537839892bf8876fcd8708cefb`, tree `506b2bd5fd72da651d66cf7cc86a38414abb8c1b` | Đã ở `main`, **chưa phát hành** |

Repository: <https://github.com/a365ngay/ACVX>. So sánh: [v2.1.1…v2.1.2](https://github.com/a365ngay/ACVX/compare/v2.1.1...v2.1.2) (36 tệp, +933 / −132), [v2.1.2…493e103](https://github.com/a365ngay/ACVX/compare/v2.1.2...493e103b6c5e78537839892bf8876fcd8708cefb) (8 tệp, +77 / −9).

**Việc cần làm, theo thứ tự ưu tiên:**

1. Đối chiếu SHA và tree ở bảng trên. Không khớp thì dừng và báo.
2. Chạy lại **8 bài của bạn trong `ACVX-R3.patch`** trên mốc A. Bốn bài của `ACVX-2.1.0-review.patch` đã nằm sẵn trong bộ thử (tên bắt đầu bằng `reviewer`), nên patch đó không áp chồng lên được nữa; hãy so chúng với bản của bạn rồi chạy. Chúng tôi không nhận được tệp `ACVX-R3.patch`: các bài trong `test/review3.test.mjs` được viết lại theo mô tả trong báo cáo của bạn, nên kết quả từ chính patch của bạn mới là bằng chứng độc lập. Bài nào không áp được hoặc phải đổi vì mã đã khác, hãy ghi rõ đã đổi gì.
3. Tấn công các chỗ yếu tự khai ở mục 4, nhất là R3-01 và R3-03.
4. Review mốc B (mục 5): đây là mã mới, chưa ai ngoài dự án xem.
5. Chạy cả bộ: `node tools/test-run.mjs "test/*.test.mjs"`, `cd remote && npm ci --ignore-scripts && npm test`, và `node tools/rollback-check.mjs v2.0.0 --strict` (cần đủ tag trong clone).
6. Kiểm ghi chú phát hành và README của 2.1.2 có chỗ nào hứa quá mức không.

**Kết quả mong nhận:** bảng R3-01…R3-05 (`VERIFIED_FIXED` / `PARTIAL` / `NOT_FIXED`, kèm bằng chứng tự chạy); cập nhật trạng thái F01–F18 và N01–N07 nếu có đổi; lỗi mới đánh số `R4-xx`, có mức độ, tệp và dòng, bước tái hiện, bài thử đỏ; patch chỉ gồm bài thử; và ba quyết định riêng:

- 2.1.2 có nên tiếp tục là Latest không, hay cần rút hoặc ra bản vá gấp.
- Mốc B có đủ điều kiện vào bản sau không.
- Điều khiển desktop trên macOS và Linux X11 có nên giữ trong bản ổn định không. Lần 3 bạn đề nghị tách ra 2.2.0-beta.1; chủ dự án đã chọn giữ.

Xin tách rõ **điều bạn tự chạy được** với **điều chỉ đọc mã hoặc xem CI**.

---

## 1. Chuyện gì đã xảy ra sau review lần 3

1. Chủ dự án chọn phát hành **2.1.1 dù kết luận là NO-GO**, với năm lỗi R3 ghi là lỗi đã biết. Tag `v2.1.1` = `c81fd4ee838502e00f3067ceee18b65546fbdde1`.
2. Năm lỗi được sửa ở `2e6e89c`, rồi thêm ba thay đổi khác (mục 2).
3. Commit phiên bản đầu tiên của 2.1.2 (`2745dbe`) **đỏ trên CI Windows**, ở chính bài thử của R3-01. Đó là lỗi thật trong bản sửa đầu tiên. Đã sửa ở `99d29e2` (mục 3, R3-01), rồi mới phát hành từ commit này.
4. 2.1.2 được công bố lúc 15:53 UTC ngày 2026-12-24, theo lệnh của chủ dự án, **khi chưa có review độc lập từ bên ngoài**.

## 2. Các commit từ v2.1.1

| Commit | Nội dung |
|---|---|
| `2e6e89c` | Sửa R3-01…R3-05 |
| `1e2707c` | Chỉ bài thử: `lesson-compare` chia chat lần lượt, không ngẫu nhiên |
| `d66eaae` (gộp ở `f3d7ea3`) | Tệp lớn trong thư mục về sau vào `.gitignore` làm hỏng mốc hoàn tác. Lỗi có từ 2.0.0 |
| `5a5df8b` | Clipboard Windows: đặt chữ của agent vào mà hỏng giữa chừng thì cũng trả lại nội dung cũ |
| `2745dbe` | Số phiên bản, README, tài liệu |
| `99d29e2` | R3-01, lần hai: không cắt lịch sử khi chưa có khoá. **Đây là `v2.1.2`** |
| `493e103` | Sau 2.1.2: cách thoát không kẹt trong Node (mục 5) |

## 3. Trả lời từng lỗi R3

### R3-01 (P0) — Thử lại/Sửa làm mất tin

**Đã làm** (`src/chats.mjs`: `cutChatTranscript`, `cutNow`, `appendLines`; `src/store-lock.mjs`: `aloneSync`; `src/fsx.mjs`: `writeFileAtomic` có `still`):

- Cắt và ghi thêm chờ nhau qua một khoá do hệ điều hành giữ (SQLite, `BEGIN EXCLUSIVE`), tối đa 1 giây. Tiến trình chết thì khoá tự nhả.
- Ngay trước khi thay tệp, lịch sử được xem lại (inode, kích thước, mtime). Có gì mới thì không cắt, trả 409, và dòng vừa ghi vào `.rewound` được lấy lại.
- Ghi thêm **không bao giờ bị từ chối** vì khoá: chờ quá 1 giây thì vẫn ghi, và bên cắt sẽ thấy tệp đã đổi.

**Lỗi trong bản sửa đầu tiên:** ở `2e6e89c`, bên *cắt* chờ quá 1 giây cũng vẫn cắt khi chưa có khoá. Hai bên cùng cắt thì bên bị từ chối không lấy lại được dòng của mình trong `.rewound`, vì đã có dòng khác nằm sau. Lịch sử vẫn đúng, nhưng các lượt đó bị đếm hai lần trong thống kê. CI Windows thấy điều này ở lượt [51570724147](https://github.com/a365ngay/ACVX/actions/runs/51570724147). Ở `99d29e2`: bên khác còn giữ khoá thì không cắt gì và trả 409. Bài thử với thứ tự cố định đỏ trước, xanh sau. Rằng CI hỏng đúng theo cách này là **suy luận từ kết quả**; log không ghi từng bước.

**Đo:** hai tiến trình thật, một ghi một cắt liên tục trong 20 giây. 2.1.1 mất 243 trên 1.171 tin; mã `2e6e89c` mất 0 trên 736. Phép đo này không nằm trong bộ thử.

**Bài thử:** `test/review3.test.mjs`, các bài `R3-01`: ghi xen giữa lúc cất và lúc thay; hai bên cùng cắt; tiến trình chết giữa chừng; hai tiến trình cắt liên tục khi hai tiến trình khác ghi.

### R3-02 (P1) — Mất cấu hình mà desktop vẫn chạy

**Đã làm** (`src/desktop-mcp.mjs`, `createDesktop`): server có mã lần cấp trong môi trường, hoặc đã từng thấy cấu hình ACVX, thì được coi là do ACVX quản lý. Mất tệp cấu hình thì mọi bước bị từ chối. Server do người dùng tự mở bằng tay vẫn chạy như trước.

### R3-03 (P1) — Quyền đã gỡ sống lại

**Đã làm** (`src/mcp.mjs`: `newGrant`, `desktopRule`, `nameDesktopGrant`; `src/web/server.mjs`), theo hướng `grantId` bạn đề nghị: mỗi lần cấp có một mã ngẫu nhiên, quy tắc "Luôn cho phép" mang mã đó. Quy tắc cũ có bị một tiến trình khác ghi lại thì cũng không khớp. Không có mã thì không nhớ gì, bước nào cũng hỏi.

**Hệ quả người dùng thấy:** sau khi cập nhật, các chat từng chọn "Luôn cho phép" cho desktop được hỏi lại một lần.

**Bài thử:** `test/desktop-grant.test.mjs`, hai bài `R3-03`, đi qua đúng tầng duyệt quyền của server.

### R3-04 (P1) — Gửi phím khi không biết cửa sổ

**Đã làm** (`src/desktop-mcp.mjs`: `guardForeground`, `each`, `known`; kiểm lại trong `host.cs` `Still`, `windows.rs` `still`, `x11-host.mjs`):

- Không xác định được cửa sổ thì không gõ. Được hỏi lại tối đa 400 ms, vì giữa hai cửa sổ có lúc không có cửa sổ nào.
- Hỏi trước **từng** tổ hợp phím, và trước mỗi 50 ký tự khi gõ từng phím. Quyền cũng được hỏi lại ở mỗi lần đó.
- Cửa sổ đã xem được gửi kèm lệnh; host so lại ngay trước khi gửi phím hoặc dán.
- Bấm chuột vào cửa sổ không rõ của ứng dụng nào cũng bị từ chối.

### R3-05 (P1) — Mất clipboard

**Đã làm:** không sao lưu được thì **không dán**, nội dung cũ giữ nguyên. Áp dụng cho cả ba hệ, không chỉ Linux:

- Linux (`x11-clip.mjs`, `#keep`): từ chối khi chủ clipboard không trả lời, quá 2,5 giây, quá 32 MB, hoặc mất một loại nội dung mà không có dạng tương đương. Kiểm cả CLIPBOARD và PRIMARY.
- macOS (`paste.rs`): hệ điều hành không cho đọc thì từ chối, thay cho cách cũ là thay rồi mới báo đã mất.
- Windows (`host.cs`, `PasteText`): từ chối tương tự; đặt chữ vào hỏng giữa chừng thì cũng trả lại.

### Các góp ý khác của review lần 3

| Góp ý | Trạng thái ở 2.1.2 |
|---|---|
| `rollback-check` cần `--strict`; `DATA_INTACT` quá lạc quan | Đã làm. In `DATA_INTACT: AT RISK` khi kho hoàn tác có thể mất; thêm `READABLE_AGAIN` và `SAFE_WAY_BACK`; `--strict` trả mã 1 khi dữ liệu, chức năng hoặc quyền không đạt |
| `test/desktop-grant.test.mjs` còn điều kiện `onlyWin` | Đã bỏ; bỏ qua theo việc máy có host hay không |
| README: clipboard, cửa sổ không nhận diện được, `storage.auto=false`, ảnh chụp vẫn thấy nội dung nhạy cảm | Đã sửa |
| Các mục `PARTIAL`: F01, F06, F10, F12, F15, F18, N07 | **Không đụng tới**, ngoài phần `--strict` của N07. Coi như vẫn `PARTIAL` |
| Release notes ghi rõ các mục `PARTIAL` | **Chưa làm**: ghi chú 2.1.2 không liệt kê chúng |
| Cảnh báo `MaxListenersExceededWarning` ở bộ remote | **Chưa điều tra** |
| Rollback: đổi tiếp sang thư mục thứ ba | **Chưa có bài thử**; công cụ in ra là chưa thử |
| Tách desktop macOS và Linux sang 2.2.0-beta.1 | **Không làm theo**: quyết định của chủ dự án |
| Quay về 2.0.0 | Vẫn **không an toàn** theo `--strict`: giới hạn `plan` không được giữ, kho hoàn tác có thể bị xoá. Chỉ là được nói rõ hơn |

## 4. Chỗ yếu tự khai, mời tấn công

**Lịch sử chat**

- Ổ đĩa không hỗ trợ khoá (`held === null`): vẫn cắt, chỉ dựa vào lần xem lại trước khi thay tệp. Giữa lần xem đó và lúc đổi tên tệp có một khoảng hở.
- Chương trình ghi thẳng, không qua khoá (gồm cả 2.1.1 chạy bên cạnh) vẫn có thể mất tin: đo được khoảng 18 trên 1.250 tin; ở 2.1.1 là 351.
- Bên ghi chờ quá 1 giây thì ghi không khoá. Hãy thử xem có thứ tự nào làm mất tin khi bên cắt đang ở đúng khoảng hở đó.
- `aloneSync` chặn cả tiến trình trong lúc chờ, tối đa 1 giây.
- Khoá chia theo ký tự đầu của mã chat, nên các chat khác nhau có thể chờ nhau.

**Quyền desktop**

- Mã lần cấp nằm trong `acm.json` và trong môi trường của server. Nó để phân biệt các lần cấp, **không phải bí mật** và không chống được chương trình có quyền ghi vào `~/.acm`.
- Server được mở bằng cấu hình cũ chưa có mã, và `acm.json` mất trước khi nó kịp đọc lần đầu: nó bị coi là mở bằng tay.

**Gõ và dán**

- Cửa sổ hiện lên sau lần xem cuối, hoặc trong vòng 50 ký tự, vẫn có thể nhận phím.
- Host bị tắt cưỡng bức giữa lúc dán: nội dung cũ mất.
- Định dạng riêng của một ứng dụng (ô Excel) không trả lại được; agent được báo.

**Giao diện, thấy lúc phát hành và chưa sửa**

- Bài kiểm cửa sổ Ubuntu (`tools/ui-check.mjs`, mục 7b) hỏng một lần: thẻ xin quyền hiện ra nhưng khung chat không ở cuối, nên con trỏ không chuyển sang thẻ. **Chạy lại thì đạt; chưa tìm ra nguyên nhân.** Mã liên quan không đổi so với 2.1.1 (`src/web/public/approval-focus.js`, `followBottom`).

## 5. Mốc B — `493e103`: thoát không kẹt trong Node

**Lỗi:** trên macOS, `process.exit()` của Node 24 đôi khi đứng mãi. Luồng chính chờ một luồng của V8, luồng đó lại chờ luồng chính dọn bộ nhớ ([nodejs/node#67596](https://github.com/nodejs/node/issues/67596)). Phát hiện vì một bài thử (F07-07) hết giờ trên CI macOS của `99d29e2`.

**Đo trên máy Mac của GitHub**, mỗi lượt hai tiến trình, lượt [51608409227](https://github.com/a365ngay/ACVX/actions/runs/51608409227):

| Mã | Số lượt | Treo | Mất tin |
|---|---:|---:|---:|
| 2.1.1 | 1.171 | 4 | 0 |
| 2.1.2 | 1.221 | 0 | 0 |

Cả bốn lần treo cùng một ngăn xếp, sau khi mọi việc đã ghi xong. 0 trên 1.221 **không** có nghĩa là 2.1.2 không bị: nó thoát theo cùng cách, và lần hết giờ trên CI là ở mã 2.1.2. Ghi chú 2.1.2 có nêu giới hạn này. Việc người dùng thoát hoặc cập nhật trên Mac có thể bị kẹt là **suy ra từ mã**, chưa thấy ở ứng dụng thật.

**Sửa** (`src/leave.mjs`): trên macOS và Linux, chạy các việc cuối (`process.emit('exit')`), rồi gọi `process.execve('/bin/sh', …, 'exit <mã>')` để không chờ luồng nào. Dùng ở `src/app.mjs` và các server MCP của ACVX. Windows vẫn dùng `process.exit()`.

**Mời soi kỹ:**

- `process.execve` còn được Node xếp loại thử nghiệm. Theo mã nguồn Node, nếu lời gọi hệ thống thất bại thì tiến trình bị `ABORT`, không ném lỗi để bắt.
- `process.emit('exit')` tự gọi: một listener ném lỗi thì các listener sau nó không chạy. Trong đó có việc ghi nốt lịch sử còn trong bộ nhớ và việc tắt agent.
- Dữ liệu stdout chưa đẩy hết khi stdout là pipe; các file descriptor không có `FD_CLOEXEC`.
- Windows: có người báo lỗi này cả trên Windows trong issue của Node. Chúng tôi chưa thấy lần nào, và chưa có cách sửa ở đó.

**Bằng chứng tới lúc viết:**

- Windows 11, cả bộ 1.162 bài: 1.152 đạt, 10 bỏ qua, 0 hỏng. Windows không đi qua đường mới.
- `test/leave.test.mjs` đạt trên máy thật của GitHub: macOS (Node 24), Ubuntu (Node 24 và 22.16). Trong đó có bài cho 80 tiến trình thoát lúc V8 đang biên dịch. Đây là lượt [`Tests` 51625982900](https://github.com/a365ngay/ACVX/actions/runs/51625982900); **lượt này chưa xong** khi viết dòng này (còn Windows và hai phần macOS), hãy tự xem kết quả cuối.
- Điều khiển desktop trên Linux X11 đạt: [51625982789](https://github.com/a365ngay/ACVX/actions/runs/51625982789). Trên macOS còn chờ máy: [51625982816](https://github.com/a365ngay/ACVX/actions/runs/51625982816).
- **Chưa** chạy lặp hơn một nghìn lượt trên Mac với mã đã sửa, nên chưa có số so sánh với bảng trên.

## 6. Kết quả kiểm của 2.1.2 (`99d29e2`)

| Kiểm | Kết quả |
|---|---|
| Cả bộ, Windows 11, Node 24.19 | 1.158 bài: 1.149 đạt, 9 bỏ qua, 0 hỏng |
| Bộ remote, Windows 11 | 19/19 |
| [`Tests` trên GitHub](https://github.com/a365ngay/ACVX/actions/runs/51575992950) | Xanh cả ba hệ ở **lần chạy thứ tư**. Lần 1: F07-07 hết giờ trên macOS (mục 5) và hai phần macOS khác bị huỷ. Lần 2 và 3: GitHub không cấp được máy Mac |
| [Bộ cài](https://github.com/a365ngay/ACVX/actions/runs/51614101382) | Chín bài kiểm đạt ở **lần chạy thứ hai**. Lần 1: mục 7b trên Ubuntu hỏng (mục 4) và một bài macOS không có máy |
| Ký và công chứng | Bộ cài đã ký; Apple trả lời `Accepted` cho app macOS |
| Tệp phát hành | 15 tệp tải được; 10 tệp tải lên khớp SHA-256 với bản trên máy; nguồn cập nhật báo 2.1.2 |
| Desktop trên màn hình của GitHub, ở `2e6e89c` | [macOS](https://github.com/a365ngay/ACVX/actions/runs/51547480520) và [Linux X11, ba cấu hình](https://github.com/a365ngay/ACVX/actions/runs/51547480488) đạt |

## 7. Chưa kiểm chứng

- Gõ và dán thật trên màn hình Windows bằng host mới. Mới thử biên dịch, khởi động, một lần từ chối đúng, và ép lỗi trên một clipboard riêng.
- Máy Mac và Linux của người dùng; GNOME, KDE, Cinnamon; HiDPI; nhiều màn hình; bộ gõ tiếng Việt đang bật.
- Clipboard macOS bị hệ điều hành từ chối, hoặc có ảnh và tệp, trên máy thật.
- Tài khoản AI và agent thật: cố ý không dùng.
- Chạy tải 8 giờ.
- Bản sửa được hai phiên Claude khác của cùng dự án đọc lại. Đó **không phải** review độc lập.

## 8. Đối chiếu điều kiện GO của review lần 3

| Điều kiện bạn nêu | Tự đánh giá tại 2.1.2 |
|---|---|
| Không còn R3-01 | Đã sửa trong phạm vi các chương trình ACVX từ 2.1.2; khoảng hở ở mục 4 |
| R3-02, R3-03 sửa ở tầng quyền | Đã làm, chờ bạn kiểm |
| R3-04 sửa ở tầng dùng chung | Đã làm, chờ bạn kiểm |
| R3-05 sửa hoặc tách Linux desktop | Đã sửa, không tách |
| Bài thử độc lập trong phạm vi phát hành đạt | **Chưa biết**: chúng tôi không có `ACVX-R3.patch` |
| Bốn bài gốc lần 2 tiếp tục đạt | Đạt 4/4 ở `v2.1.2` trên Windows 11. Cả bốn đã nằm sẵn trong bộ thử, nên patch gốc không áp chồng lên được nữa |
| CI đủ ba hệ trên SHA cuối | Có, sau khi chạy lại (mục 6) |
| README đúng giới hạn rollback và clipboard | Đã sửa, chờ bạn kiểm |
| Release notes ghi các mục `PARTIAL` | **Chưa đạt** |
