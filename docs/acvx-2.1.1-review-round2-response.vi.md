# ACVX 2.1.1 — Trả lời review độc lập lần 2

Ngày: 2026-12-23, cập nhật 2026-12-24. Người làm: Claude (theo prompt "ACVX 2.1.1 — Independent Review Round 2 Remediation").
Tài liệu này để reviewer lần 3 kiểm. Không mục nào ở đây tự nhận `VERIFIED_FIXED`: cột trạng thái chỉ ghi việc đã làm và bằng chứng đã có.

Chủ dự án đã cho push R1 tới R9 (`ac66b54`) lên `main` ngày 2026-12-23, rồi `61df018`, R10 và R11 (`6abd327`), rồi R12 và R13 (`0e6b964`), rồi R14 tới R16 (`4f9fbe5`) ngày 2026-12-24. Cả bốn lần đều chạy CI (mục 7). Cùng ngày, chủ dự án chọn chờ review lần 3 rồi mới quyết về phát hành. Chưa làm và không tự làm: đổi số phiên bản, tag, phát hành, đổi Latest. `package.json` vẫn là `2.1.0`. R17 và phần điều khiển desktop chưa push khi viết dòng này.

**Phạm vi đổi ngày 2026-12-24:** chủ dự án chọn đưa điều khiển desktop trên macOS và Linux vào 2.1.1. Vì vậy review lần 3 phải xem cả phần đó (cuối mục 1), không dừng ở `beaf185`.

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
| R7 | README, tài liệu, báo cáo này | `d67f854` | `a95718f24e9714985e849b0e887606feb20bced5` |
| R8 | Bài nhập lịch sử lúc đỏ lúc xanh (F11-05, A03-02): nguyên nhân và sửa | `a95718f` | `f7c61b85bf80564aea4ee7b7f5a534d2252c0c5e` |
| R9 | Báo cáo này, cập nhật theo R8 | `f7c61b8` | `ac66b54bf1d5d6769e395de8e0c85d1963963721` |
| R10 | CI tìm ra: đổi thư mục dự án có lúc để lại kinh nghiệm và ghi nhớ | `61df018` | `f74e94fbf2714175280e141bebc52c3c8a4ee35e` |
| R11 | Báo cáo này, cập nhật theo CI và R10 | `f74e94f` | `6abd327a352baf3f061b448e26880335e53d0dd8` |
| R12 | Bài thử kho khoá: giới hạn 1,5 giây chỉ còn cho bước cố tình treo | `6abd327` | `111260ab39ae97ece7b3281c993a1bde82da48a1` |
| R13 | Báo cáo này, cập nhật theo CI lượt 2 và R12 | `111260a` | `0e6b964ecfa216d9fdea2453117d537d79e3e0ad` |
| R14 | Đổi thư mục bị cắt giữa chừng, rồi 2.0.0 tự chuyển dự án tới cùng chỗ: lỗi tìm ra khi thử quay lui | `0e6b964` | `8146288e6eea38ca056371de73f48a33088c7c43` |
| R15 | Công cụ quay lui thử cả các trường hợp trước đây chỉ ghi "chưa thử" | `8146288` | `7b89e536cd1444a1299a93fe5ce4749d99da8e7c` |
| R16 | Báo cáo này, README và hai tài liệu trạng thái, cập nhật theo CI lượt 3, R14 và R15 | `7b89e53` | `4f9fbe51b8f11b0185371bb5d7adf78c0528faea` |
| R17 | Báo cáo này và tài liệu trạng thái, cập nhật theo CI lượt 4 | `17d88f9` | commit chứa lần sửa này |

Giữa R9 và R10 có `61df018` của một phiên làm việc khác: Thử lại và Sửa ngay trong chat. Đó là tính năng, không thuộc đợt sửa này, và không đụng tệp nào của R10. Chủ dự án chọn push nó cùng bản sửa, nên bản phát hành kế tiếp sẽ có nó và **review lần 3 cần xem cả commit này**. Tôi chưa review nó toàn bộ, chỉ xem chỗ nó gặp đợt sửa này:

- Bản sao chat (R2): đã đo trên Windows. Sau mọi thứ tự lùi chat, viết tiếp, sao, hết chỗ, và lùi giữa lúc đang sao, bản sao luôn đúng bằng chat (bốn lượt ngẫu nhiên, 60 chat, 1.500 bước). Phép đo này chưa thành bài thử trong dự án.
- Đổi thư mục dự án (R10): server từ chối lượt khi dự án đang được chuyển, trước khi lùi chat (đọc mã, `streamTurn` trong `src/web/server.mjs`).
- Tìm thấy một giới hạn nhỏ trên Windows: mục 9.7. Phiên làm việc đó đã sửa nó ở `beaf185`, push ngày 2026-12-24, sau R16. Bản phát hành kế tiếp sẽ có commit này, nên **review lần 3 cần xem cả nó**.

**Điều khiển desktop trên macOS và Linux X11** (`4a29d43`, gộp từ nhánh `mac-desktop`: `50edc85` tới `51d5a56`; thêm `99eef68`), do một phiên làm việc khác làm. Đây là tính năng, **chưa ai review độc lập**. So với `beaf185`: 47 tệp, +4.106 / −54 dòng. Windows vẫn dùng `host.cs` như cũ; phần chung là `src/desktop-mcp.mjs`. Nó đụng các tệp cũng mang R3 (`desktop-mcp.mjs`, `mcp.mjs`, `server.mjs`, `settings.js`). Phần hỏi lại quyền trước mỗi bước (`grantNow`) và việc điều khiển chỉ áp cho Claude giữ nguyên, nhưng nay có hiệu lực trên cả ba hệ. Các chỗ nên xem kỹ:

- Danh sách chặn (`denyList`) và cách nhận ra ứng dụng dưới con trỏ hoặc đang nhận phím: `native/desktop-mac/src/windows.rs`, `src/desktop/x11-host.mjs`. Hộp hỏi mật khẩu do GNOME Shell hay Cinnamon tự vẽ không nhận ra được.
- Clipboard: nội dung cũ được giữ trong bộ nhớ rồi trả lại (`paste.rs`, `x11-clip.mjs`). Trên Linux, tiến trình phụ có thể ở lại sau khi agent xong, chỉ để giữ nội dung đó tới khi người dùng chép thứ khác.
- Phân biệt tay người và tay agent, và việc dừng giữa chừng: `reclaim.rs`, `x11-input.mjs`.
- Từ chối Wayland ở hai nơi: `desktopMissing` và chính tiến trình phụ.
- App macOS có thêm một tệp chạy, `acm-desktop`, cần ký và công chứng cùng app (`desktop/sign-local.ps1`, `desktop/release.py`).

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
| N02 | Nhập lịch sử làm mất tin khi thử lại | Đúng, tái hiện | `settle` (`src/take-in.mjs`) xem lại phiên bản đích trước mỗi lần thử, tối đa 5 vòng, hết thì cất bản của gói sang bên thay vì ghi đè. Chat mới được tạo bằng `linkSync` độc quyền; ổ không có hard link thì giữ chỗ bằng `open('wx')` (từ R8, Windows cũng giữ chỗ như vậy). `version` thêm `ctimeNs` | 4 bài `N02:` + bài reviewer, `test/take-in-cut.test.mjs` |
| N03 | Bản sao sai nhưng báo đúng | Đúng, tái hiện | Trạng thái "đã đối chiếu" chỉ được ghi sau khi bản sao ghi xong (`beginCompare` / `endCompare`, `src/chats.mjs:282–293`). Manifest có `rule: 2`; manifest không có dấu này (do 2.1.0 ghi) bị coi là chưa đối chiếu và được so lại toàn bộ một lần. `check` trả thêm `differed`, `differs` | 6 bài `N03:` + 2 bài reviewer, `test/chat-copies.test.mjs` |
| N04 | Bật quyền desktop không cần xác nhận ở tầng dịch vụ | Đúng | `addPreset` (`src/mcp.mjs:61`) từ chối (409) nếu không có đúng từ xác nhận của thứ được thêm: `desktop-view`, `desktop`, `desktop+codex`. `addServer` từ chối `desktop-mcp.mjs` đi đường khác. Dòng lệnh hỏi, hoặc cần `--yes`. Server desktop đọc lại cài đặt trước mỗi thao tác (`grantNow`, `src/desktop-mcp.mjs:122`): gỡ trong Cài đặt thì agent đang chạy bị từ chối ở bước kế tiếp | 4 bài `N04:`, `test/desktop-grant.test.mjs` |
| N05 | "Luôn cho phép" quá rộng, sống lâu hơn quyền | Đúng | Khoá luật tách `mcp:desktop:view` và `mcp:desktop:control` (`src/web/server.mjs:224`). Gỡ hoặc đổi preset thì xoá các luật này (`dropAllowRules`, `src/chats.mjs:75`) | bài `N05:`, `test/desktop-grant.test.mjs` |
| N06 | Bài cách ly đỏ sau proxy | Đúng, tái hiện: `0 !== 'ENETUNREACH'`, "1x proxy provider.invalid:443" | `tools/test-env.mjs:21` lọc cả `NODE_USE_ENV_PROXY`. Bài A07-02 chạy hai lần: môi trường thường và môi trường có proxy | `test/isolation.test.mjs` 7/7 ở cả hai |
| N07 | Công cụ quay lui chấp nhận kết quả suy giảm | Đúng | `tools/rollback-check.mjs` tách bốn kết luận: `DATA_INTACT`, `FUNCTIONAL_COMPATIBILITY`, `PERMISSION_COMPATIBILITY`, `NOT_VERIFIED`. Bước C đòi `differs === 0` | Kết quả ở mục 8 |

Thêm trong R4 và R5, ngoài danh sách N:

- **R4, lỗi thật do bài mới tìm ra:** cùng một danh sách MCP nhưng viết theo thứ tự khoá khác làm Claude chờ sẵn bị mở lại vô ích. `mcpStamp` và chữ ký tiến trình nay không phụ thuộc thứ tự (`inOrder`, `src/lazy-config.mjs:57`; `src/runners.mjs:397`). Bài `review 2: MCP servers added, removed and changed between two messages of a kept claude…` kiểm: tiến trình mới cho tin kế tiếp, cùng phiên, không thêm quyền nào.
- **R5, lỗi thật do bài mới tìm ra:** khi không ghi được `storage.auto: false`, cấu hình trong bộ nhớ đã bị đổi trước nên lần sau không ghi lại nữa. Nay chỉ tính là đã ghi khi ghi thành công (`src/storage.mjs`). Bài `review 2: "do not tidy by itself" could not be written down…`.
- **R5, F12:** ghi chú cài đặt kiểu mới (`v: 2`) được viết trước khi gọi npm, số tiến trình được viết ngay sau. ACVX bị tắt giữa hai lúc đó thì bản chạy sau thấy ghi chú chưa có số: nó chờ, không cài đè và không kết thúc tiến trình nào (`unwritten`, `src/cli-update.mjs:232`).

- **R8, lỗi có từ 2.1.0, tìm ra nhờ bài thử lúc đỏ lúc xanh:** trên Windows, một lần nhập lịch sử bị cắt rồi làm tiếp ngay có lúc dừng với `EPERM`. Nguyên nhân, số đo và cách sửa ở mục 7.
- **R10, lỗi có từ 2.1.0, do CI tìm ra:** đổi thư mục dự án khi đồng hồ máy đã bị chỉnh lùi thì kinh nghiệm của nhóm và ghi nhớ của dự án ở lại thư mục cũ, còn ACVX vẫn báo đã chuyển. Chi tiết ở mục 7.
- **R14, lỗi có từ 2.1.0, tìm ra khi thử quay lui:** một lần đổi thư mục dự án bị cắt đúng lúc các thư mục đang đổi tên; người dùng quay về 2.0.0 và tự chuyển dự án tới cùng chỗ ở đó; rồi mở lại mã này. ACVX coi lần chuyển là chưa xảy ra và trả phiên Claude cùng kho hoàn tác về tên của thư mục cũ, không báo gì, trong khi dự án đã ở thư mục mới. Không xoá gì, nhưng ở thư mục mới hoàn tác bị từ chối và không tìm thấy phiên Claude. Nay ACVX xem dự án đang ở đâu, theo các lần chuyển ghi sau nhật ký, và theo chat nếu đồng hồ đã bị chỉnh lùi. Đang ở chỗ mới thì nó làm nốt; đã chuyển đi rồi chuyển về, hoặc chưa ai chuyển, thì vẫn trả lại như trước (`movedMeanwhile`, `bringAfter`, `src/relocate.mjs`).

## 5. Tệp đã đổi

| Commit | Tệp |
|---|---|
| `8ae0b21` | `src/checkpoint.mjs` (+31), `src/fsx.mjs` (+9), `src/take-in.mjs` (+68), `test/store-lock.test.mjs` (+87), `test/take-in-cut.test.mjs` (+109) |
| `9518ffa` | `src/chat-copies.mjs` (89), `src/chats.mjs` (27), `src/web/public/storage.js`, `src/web/public/catalog.js`, `remote/public/catalog.js`, `test/chat-copies.test.mjs` (162) |
| `3ada390` | `src/mcp.mjs` (60), `src/desktop-mcp.mjs` (30), `src/chats.mjs` (19), `src/web/server.mjs` (11), `bin/acm.mjs` (19), `src/library.mjs`, `src/web/public/settings.js`, hai `catalog.js`, hai `server-text.js`, `test/desktop-grant.test.mjs` (mới, 223), `test/desktop.test.mjs`, `test/web.test.mjs` |
| `1c0973b` | `src/lazy-config.mjs`, `src/runners.mjs`, `src/step-ledger.mjs`, `test/step-ledger.test.mjs`, `test/turn-timing.test.mjs` (+51) |
| `19b95d8` | `src/cli-update.mjs` (+19), `src/storage.mjs`, `tools/rollback-check.mjs` (+34), `test/cli-update-lock.test.mjs` (+30), `test/fresh-defaults.test.mjs` (+25) |
| `d67f854` | `tools/test-env.mjs`, `test/isolation.test.mjs`, `test/cli-update-lock.test.mjs`, `test/safe-resume.test.mjs` |
| `a95718f` | `README.md`, `README.vi.md`, `docs/acvx-upgrade-status.vi.md`, tệp này, `test/take-in-cut.test.mjs` (chỉ thêm lời chẩn đoán) |
| `f7c61b8` | `src/take-in.mjs`, `test/take-in-cut.test.mjs`, `test/fixtures/import-worker.mjs` |
| `f74e94f` | `src/relocate.mjs`, `src/learning/store.mjs`, `src/team-experience.mjs`, `test/relocate-cut.test.mjs`, `test/fixtures/move-worker.mjs` |
| `111260a` | `test/secret-store.test.mjs` (chỉ bài thử) |
| `8146288` | `src/relocate.mjs` (+37), `test/relocate-cut.test.mjs` (+79) |
| `7b89e53` | `tools/rollback-cases.mjs` (mới), `tools/rollback-check.mjs` (chỉ công cụ) |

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
| R8 | Bài "the system keeps a file open that was just put there…" đỏ trên `v2.1.0` và trên `a95718f`, đúng lỗi `EPERM` đã gặp. Bài "ended right where a place was taken and not filled yet…" đỏ trên `a95718f` | `take-in-cut` 35/35; `take-in` + `relocate-cut` + `chat-copies` 55/55 |
| R10 | Bài "the clock was set back after the lessons were written…" đỏ trên `ac66b54`, khác đúng bốn mục như lỗi trên CI | Bài mới xanh; `relocate` + `learning` + `learning-pilot` + `team-experience` 60/60 |
| R12 | Bài "a new key goes straight into the store…", 12 bản cùng lúc trên một nhân CPU: 11 đỏ, 7 với đúng câu báo của CI | Cùng điều kiện: 12/12 đạt. `secret-store` + `diagnostics` 14/14 |
| R14 | Bài "review 2, R5: cut off, then ACVX 2.0 moves the project to the same place by itself…" trên `0e6b964`: đỏ cả 13 trường hợp (tám điểm cắt lúc đang đổi tên thư mục; thêm 2.0.0 cũng bị cắt, đồng hồ bị chỉnh lùi, thư mục mới đã có kho riêng). Phần "chuyển đi rồi chuyển về" đỏ khi thử một điều kiện lỏng hơn | Mọi trường hợp đạt. Với bản 2.0.0 thật: mục 8 |

Cả bộ trên mã cuối: xem mục 7.

## 7. Bài thử đã đổi, đã bỏ qua; kết quả cả bộ; CI

**Không bài nào bị xoá, bị thêm `skip` hay bị giảm kiểm tra.** Một tệp được nới thời gian, `test/secret-store.test.mjs` (R12): lý do ở bảng dưới, số đo ở phần CI lượt 2. Bốn bài của reviewer được áp nguyên văn, không sửa kỳ vọng. Khác duy nhất: một dòng import trong `test/store-lock.test.mjs` có thêm tên `utimesSync as utimesReview`, dùng cho bài mới bên cạnh.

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
| `test/take-in-cut.test.mjs` (`noLinks`, dùng trong bài `N02` về ổ không có hard link) | Chương trình khác chen vào cả ở lúc ACVX giữ chỗ, không chỉ ở lúc xin link | R8: Windows không xin link nữa. Điều được kiểm giữ nguyên |
| `test/secret-store.test.mjs` (kho giả) | Giới hạn 1,5 giây nay chỉ áp cho bước cố tình treo; các bước khác có thời gian như sản phẩm cho kho thật (60 giây). Bộ hẹn giờ của bài được dọn cả khi bài hỏng | R12: mỗi bước là một chương trình phải khởi động; máy bận cần hơn 1,5 giây chỉ để khởi động. Kho treo thì phải bỏ cuộc: vẫn kiểm như trước, với đúng 1,5 giây |

Bài bị bỏ qua: 6 bài chỉ có nghĩa trên macOS và Linux, như ở 2.1.0. Bốn bài mới chỉ chạy trên Windows: hai bài `N04` (qua server và qua dòng lệnh), bài `N01` về tệp chỉ đọc, và bài R8 về tệp bị hệ thống giữ. Trên macOS và Linux chúng được bỏ qua, có ghi lý do.

**Cả bộ trên mã R8** (`f7c61b8`, Windows 11, Node 24.19.0, ba phần chạy cùng lúc, `--test-concurrency=2 --test-timeout=180000`):

| Phần | Bài | Đạt | Lỗi | Bỏ qua | Mã thoát |
|---|---:|---:|---:|---:|---:|
| 1/3 | 394 | 394 | 0 | 0 | 0 |
| 2/3 | 295 | 293 | 0 | 2 | 0 |
| 3/3 | 408 | 404 | 0 | 4 | 0 |
| 1/3, chạy thêm lần 1 | 394 | 394 | 0 | 0 | 0 |
| 1/3, chạy thêm lần 2 | 394 | 394 | 0 | 0 | 0 |

Tổng 1.097 bài (2.1.0: 1.017). Không lần nào tìm cách ra ngoài máy. Ba phần đầu chạy trọn trên đúng mã đã commit. Hai lần chạy thêm (hai bản cùng lúc, `--test-concurrency=3`) bắt đầu trên đúng mã đó; khoảng 80 giây cuối, một phiên làm việc khác bắt đầu sửa `src/chats.mjs` và `src/orchestrator.mjs` trên cùng thư mục. `src/take-in.mjs` không đổi.

**Bài nhập lịch sử lúc đỏ lúc xanh: đã rõ nguyên nhân, đã sửa ở R8.** Ở `a95718f`, phần 1/3 đỏ 3 trong 5 lần chạy trọn: hai lần ở F11-05, một lần ở A03-02. Lần đầu bài chưa in ra lỗi; hai lần sau là cùng một lỗi:

```
Nhập chưa xong: EPERM: operation not permitted, rename '…\_import\…\aaaa0004.new' -> '…\chats\aaaa0004.jsonl'. Dữ liệu cũ còn nguyên. ACVX sẽ làm tiếp phần còn lại khi mở lại…
```

*Nguyên nhân.* ACVX đặt lịch sử của một chat mới vào chỗ bằng hard link, rồi xoá tên tạm. Trên Windows, với một phần nhỏ các tệp được đặt kiểu đó, chính hệ thống (tiến trình 4, System) còn mở tệp thêm khoảng 20 giây tới hơn một phút, và trong lúc đó Windows không cho rename đè lên nó. Lần nhập nào bị cắt khi lịch sử đã vào chỗ mà dữ liệu chat chưa ghi, rồi làm tiếp ngay, sẽ đặt lại đúng tệp ấy và bị từ chối. Không mất dữ liệu; làm tiếp muộn hơn thì xong.

Bản trước của báo cáo này viết rằng bài thử vừa ghi thêm vào tệp đó. Câu ấy sai: chat đó chưa có trong danh sách nên bài không ghi vào nó.

| Đo trên Windows 11, máy đang bận | Link rồi xoá tên tạm (2.1.0, `a95718f`) | Cách khác |
|---|---|---|
| Tệp riêng lẻ, bảy tiến trình cạnh nhau, 45 giây | 31 kẹt trong 9.589 | rename: 0 trong 11.785. Giữ chỗ rồi rename (R8): 0 trong 10.438 |
| Script bên dưới, bốn tiến trình cạnh nhau | 23 kẹt trong 8.357 | R8: 0 trong 10.869 |
| Nhập thật 40 chat, bỏ tệp dữ liệu của chúng như thể bị cắt trước khi ghi, rồi nhập tiếp ngay; `a95718f` và R8 cạnh nhau | 8 lần bị từ chối trong 72 | R8: 0 trong 76 |
| Tiến trình nào mở tệp (`NtQueryInformationFile`, `FileProcessIdsUsingFileInformation`) | Tệp kẹt: chỉ tiến trình 4 | Tệp thường, và tệp kẹt sau khi được thả: không có |

*Chưa biết:* thành phần nào của hệ thống giữ tệp. Phần mềm diệt virus đang bật trên máy này là một khả năng, chưa chứng minh. Máy khác có thể gặp nhiều hơn, ít hơn hoặc không gặp.

*Có từ 2.1.0.* `writeLines` của `v2.1.0` dùng đúng cách link đó, và bài mới đỏ trên `v2.1.0` tại `file 12 >`. Lần A03-02 hỏng không rõ nguyên nhân hồi 2.1.0 cũng dừng đúng tại `file 12 >` (điểm cắt 26). Lỗi lần đó không được ghi lại nên không chứng minh được là một, nhưng khớp cả chỗ cắt lẫn trạng thái để lại. Nhóm R1 của đợt này đã làm rộng thêm: nó dùng link cho cả tệp đính kèm và phiên của agent.

*Cách sửa* (`makeFile`, `src/take-in.mjs`). Trên Windows không dùng link nữa: giữ chỗ bằng một tệp rỗng tạo độc quyền (`wx`), rồi rename đè lên chính tệp đó khi nó vẫn rỗng. Vẫn chỉ một bên tạo được, và tệp của chương trình khác vẫn không bị ghi đè. macOS và Linux giữ nguyên cách link. Không đổi số lần thử lại hay thời gian chờ. ACVX bị tắt đúng giữa hai việc thì một tệp rỗng ở lại; làm tiếp nhận ra và lấp nó, đã thử với chat, chat tách đôi, tệp đính kèm, phiên Claude, Codex và Gemini. Quay về 2.1.0 đúng lúc có tệp rỗng như vậy: 2.1.0 vẫn làm tiếp không lỗi và không mất gì của gói, nhưng không nhận ra tệp rỗng, nên chat thành một chat khác có đuôi "(2)", còn tệp đính kèm và phiên Gemini thì bản đủ nằm ở `_conflicts`.

Script tái hiện, chạy vài bản cùng lúc với `link` và `place`:

```js
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'link-')), wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const write = (f) => { const fd = fs.openSync(f, 'w'); fs.writeSync(fd, 'x'.repeat(280)); fs.fsyncSync(fd); fs.closeSync(fd); };
const put = {
  link: (a, b) => { fs.linkSync(a, b); fs.unlinkSync(a); }, // 2.1.0
  place: (a, b) => { fs.closeSync(fs.openSync(b, 'wx')); fs.renameSync(a, b); }, // R8
};
const way = process.argv[2]; let made = 0, held = 0;
for (const end = Date.now() + 45_000; Date.now() < end;) {
  const a = path.join(root, `${made}.new`), b = path.join(root, `${made}.jsonl`); made += 1;
  write(a); put[way](a, b); fs.readFileSync(b); write(a);
  for (let i = 0; ; i += 1) try { fs.renameSync(a, b); break; } catch (e) { if (i === 5) { held += 1; break; } wait(40 * (i + 1)); }
}
console.log(`${way}: ${made} files, ${held} that nothing could be put in the place of for 600 ms`);
fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
```

**Cả bộ trên mã R10** (Windows 11, Node 24.19.0, bốn phần chạy cùng lúc, `--test-concurrency=2 --test-timeout=180000`), trên hai cây mã:

| Cây mã | Bài | Đạt | Lỗi | Bỏ qua | Mã thoát bốn phần |
|---|---:|---:|---:|---:|---|
| R10 trên `61df018` (`main` ở máy này) | 1.120 | 1.111 | 0 | 9 | 0, 0, 0, 0 |
| R10 trên `ac66b54` (không có Thử lại/Sửa) | 1.098 | 1.089 | 0 | 9 | 0, 0, 0, 0 |

Chín bài bị bỏ qua trên mỗi cây: sáu bài chỉ có nghĩa trên macOS và Linux; ba bài cần chương trình biên dịch sẵn mà bản sao sạch không có (`native-history` hai bài, `lazy-mcp` một bài). Ba bài đó đã chạy trong thư mục dự án trên mã R10 và đạt.

**Cả bộ trên mã R14** (`8146288`, bản sao sạch của commit, Windows 11, Node 24.19.0, bốn phần chạy cùng lúc, `--test-concurrency=2 --test-timeout=180000`):

| Phần | Bài | Đạt | Lỗi | Bỏ qua | Mã thoát |
|---|---:|---:|---:|---:|---:|
| 1/4, chạy lần hai | 282 | 282 | 0 | 0 | 0 |
| 2/4 | 294 | 290 | 0 | 4 | 0 |
| 3/4, chạy lần hai | 186 | 182 | 0 | 4 | 0 |
| 4/4 | 359 | 356 | 2 quá giờ | 1 | 1 |
| Cả tệp `checkpoint-tidy` (nơi có hai bài quá giờ), chạy riêng | 11 | 11 | 0 | 0 | 0 |

Ở lần chạy đầu, máy đang build một dự án khác và năm bài hỏng. Cả năm là bài có giới hạn thời gian: ba bài quá 180 giây (hai ở `checkpoint-tidy`, một ở `storage`), một bài đòi npm giả kết thúc trong 20 giây (`cli-update`), một bài chỉ chờ 500 ms cho một mốc được ghi (`verify`). Không bài nào thuộc phần đổi thư mục. Chạy lại trên cùng commit, không đổi bài nào: cả năm đạt. Tổng 1.121 bài: 1.112 đạt, 9 bỏ qua như ở R10.

**CI, lượt 1:** [51370485463](https://github.com/a365ngay/ACVX/actions/runs/51370485463), commit `ac66b54` (R1 tới R9), kết quả **đỏ**.

| Phần | Kết quả |
|---|---|
| Ubuntu 24.04: Node 24 và Node 22.16, hai nửa mỗi bản | Đạt cả 4 |
| Truy cập từ điện thoại, kho khoá Linux, "Stop" trên Ubuntu và Windows | Đạt cả 4 |
| Windows Server, nửa 2/2 | Đạt |
| Windows Server, nửa 1/2 | **Đỏ**: một bài, A05-01 |
| macOS: hai nửa và "Stop" | **Chưa chạy**: GitHub không cấp được máy Mac và huỷ sau 15 phút |
| Phần tổng "All tests" | Đỏ theo các phần trên |

Vậy lượt này **không có kết quả nào trên macOS**. Bài reviewer, bài `N01` tới `N07` và hai bài R8 nằm trong các phần đã đạt hoặc trong nửa Windows chỉ hỏng A05-01.

**A05-01 đỏ trên Windows Server: lỗi thật của sản phẩm, có từ 2.1.0 (2.0.0 không bị), đã sửa ở R10.** Bài dừng ở "ended at 27: chat >": chat và phiên đã sang thư mục mới, còn kinh nghiệm của nhóm và ghi nhớ của dự án ở lại thư mục cũ, mà nhật ký chuyển đã đóng như thể xong.

*Vì sao.* Trong các phần ACVX ghi lại khi chuyển, chỉ hai phần này chọn thứ đi theo bằng câu "ghi trước lúc chuyển", với lúc chuyển lấy từ đồng hồ. (Danh sách phiên cũng dựa vào thời điểm: xem mục 9.6.) Đồng hồ bị chỉnh lùi sau khi ghi thì mọi thứ dự án đang có bị coi là "ghi sau khi chuyển", tức của một dự án khác dùng lại thư mục cũ.

*Bằng chứng.* Chạy tiến trình chuyển với đồng hồ chậm 10 giây trên `ac66b54`: khác đúng bốn mục như CI, và báo cáo vẫn ghi `lessons: moved`, `memory: moved`. **Phần suy luận:** đồng hồ của máy CI đã bị chỉnh lùi lúc đó. Log chi tiết của GitHub cần đăng nhập nên chưa xem; thời gian công khai chỉ tính theo giây và không cho thấy gì.

*Cách sửa.* Khi dự án sang chỗ mới, nhật ký chuyển ghi thêm một mốc (`until`) muộn hơn mọi kinh nghiệm và ghi nhớ dự án đang có. Thứ ghi sau mốc đó vẫn ở lại thư mục cũ như trước. Lần chuyển dở do 2.1.0 để lại không có mốc này và được làm tiếp theo cách cũ; 2.1.0 cũng làm tiếp được lần chuyển dở của bản sửa (đã thử cả hai chiều, cắt ở tám chỗ mỗi chiều). Đã thử 64 lần chuyển, đồng hồ chậm từ 0,2 giây tới 1 năm, bị cắt ở từng bước sau khi chuyển: tất cả đủ.

**CI, lượt 2:** [51474145120](https://github.com/a365ngay/ACVX/actions/runs/51474145120), commit `6abd327` (thêm `61df018`, R10 và R11), kết quả **đỏ**.

| Phần | Kết quả |
|---|---|
| Ubuntu 24.04: Node 24 và Node 22.16, hai nửa mỗi bản | Đạt cả 4 |
| Truy cập từ điện thoại, kho khoá Linux, "Stop" trên Ubuntu và Windows | Đạt cả 4 |
| Windows Server, nửa 2/2 | Đạt |
| Windows Server, nửa 1/2 | **Đỏ**: một bài về kho khoá (`test/secret-store.test.mjs`). A05-01, bài đỏ ở lượt 1, nay đạt |
| macOS, nửa 2/2 | **Đạt**: kết quả đầu tiên của bộ thử trên macOS trong đợt này |
| macOS, nửa 1/2 và "Stop" | **Chưa chạy**: GitHub không cấp được máy Mac và huỷ sau 15 phút |
| Phần tổng "All tests" | Đỏ theo các phần trên |

Bài mới của R10 (đồng hồ bị chỉnh lùi) đạt trên Ubuntu với cả hai bản Node và trên Windows Server.

Nửa đã đạt trên macOS có `store-lock` và `take-in-cut` (R1, R8), `chat-copies` (R2), `desktop-grant`, `desktop`, `web` (R3), `lazy-mcp`, `safe-resume` (R4), `cli-update-lock`, `fresh-defaults` (R5), `relocate`, `learning` (R10) và `rewind-runners` (`61df018`). Bốn bài của reviewer nằm trong số đó. **Chưa chạy trên macOS ở lượt này** là nửa còn lại, trong đó có `relocate-cut` (bài của R10), `take-in`, `checkpoint`, `turn-timing`, `step-ledger`, `storage`, `isolation`, `team-experience`, `rewind`, `workflow`, `secret-store`, và "Stop".

**Bài về kho khoá đỏ trên Windows Server: giới hạn của chính bài thử, không phải lỗi của sản phẩm.** Kho giả trong tệp này là một chương trình được khởi động lại ở mỗi bước, và mỗi bước chỉ có 1,5 giây để khởi động rồi trả lời. Con số đó dành cho các bước cố tình treo; sản phẩm cho kho thật 60 giây.

*Bằng chứng.* Chạy bài này 12 bản cùng lúc trên một nhân CPU: 11 bản đỏ, 7 với đúng câu báo của CI ("không đọc lại được"), 4 với "quá lâu". Sau khi sửa (R12), cùng điều kiện: 12/12 đạt. Ngoài ra, khi lần lưu thứ hai hỏng thì tệp cũ không bao giờ kết thúc (đã thử, dừng ở 20 giây), tệp mới kết thúc sau 1 giây. Trước R12, tệp này và `src/secret-store.mjs` không đổi từ 2026-12-20; trong 15 lượt đỏ trước đó có nêu tên bài hỏng, không lượt nào nêu bài này. **Phần suy luận:** máy CI chậm tới mức đó vào lúc ấy. Log cần đăng nhập nên chưa xem.

R12 chỉ đổi một tệp bài thử, nên cả bộ không chạy lại; tệp đó và `diagnostics` đã chạy lại: 14/14.

**CI, lượt 3:** [51493833690](https://github.com/a365ngay/ACVX/actions/runs/51493833690), commit `0e6b964` (thêm R12 và R13), kết quả **xanh, 14/14 phần, ở lần chạy thứ hai**.

| Phần | Kết quả |
|---|---|
| Ubuntu 24.04: Node 24 và Node 22.16, hai nửa mỗi bản | Đạt cả 4 |
| Truy cập từ điện thoại, kho khoá Linux | Đạt cả 2 |
| "Stop" trên Ubuntu, Windows và macOS | Đạt cả 3. Trên macOS là lần đầu trong đợt này |
| Windows Server, hai nửa | **Đạt cả 2**: hai bài đỏ ở lượt 1 và lượt 2 nay đều đạt |
| macOS, nửa 2/2 | Đạt |
| macOS, nửa 1/2 | **Đạt ở lần chạy thứ hai.** Lần đầu GitHub không cấp được máy Mac và huỷ sau 15 phút; không có bài nào hỏng. Chủ dự án cho chạy lại đúng phần đó |
| Phần tổng "All tests" | Đạt |

Đây là lượt đầu tiên của đợt này xanh trên cả ba hệ. Nửa 1/2 trên macOS cũng chạy lần đầu, trong đó có `relocate-cut` (bài của R10), `take-in`, `checkpoint`, `turn-timing`, `step-ledger`, `storage`, `isolation`, `team-experience`, `rewind`, `workflow` và `secret-store`. Lượt này không có R14.

**CI, lượt 4:** [51509733840](https://github.com/a365ngay/ACVX/actions/runs/51509733840), commit `4f9fbe5` (thêm R14, R15 và R16), kết quả **xanh, 14/14 phần, ngay lần chạy đầu**: cả bộ thử trên Ubuntu 24.04 (Node 24 và Node 22.16), Windows Server và macOS; "Stop" trên cả ba hệ; truy cập từ điện thoại; kho khoá Linux. Bài của R14 không có `skip`, nên nó đã đạt trên cả ba hệ. CI không chạy công cụ quay lui của R15.

**Workflow `CLI probe`** (CLI thật, không đăng nhập, không gọi model): [51370485561](https://github.com/a365ngay/ACVX/actions/runs/51370485561), commit `ac66b54`, đạt cả sáu job trên Windows, Ubuntu và macOS. Nó kiểm việc nhận ra phiên bản, các tham số ACVX dùng và giao thức của Codex, rồi để ACVX tự cập nhật ba CLI (mã của R5). Bản trước của báo cáo này viết hai job Windows của nó "đang đỏ": điều đó đã cũ. Chúng đỏ ở lượt của `df7c4db`; từ `e1f9195` thì không còn. Ba lượt đỏ khác tôi xem được (`d3762bf`, `fef9405`, `e1f9195`) chỉ vì GitHub không cấp được máy Mac.

## 8. Dữ liệu cũ của 2.1.0 và quay lui

- `node tools/upgrade-check.mjs`: mã thoát 0.
- Bản sao chat do 2.1.0 ghi: manifest không có `rule: 2` nên bị coi là chưa đối chiếu; lượt chép kế tiếp so toàn bộ và sửa. Bài `N03: a copy written by 2.1.0 that says it has seen the chat is compared whole once, and put right`.
- Máy đã bật điều khiển desktop ở 2.1.0: cài đặt cũ **không bị đổi** (Codex vẫn có quyền điều khiển nếu trước đó có). Luật "luôn cho phép" cũ được nhớ theo cả server (`mcp:desktop`) không khớp khoá mới (`mcp:desktop:view`, `mcp:desktop:control`) nên người dùng được hỏi lại.
- `node tools/rollback-check.mjs v2.0.0`: mã thoát 0, và nay nói rõ:
  - `DATA_INTACT`: có, trong phạm vi đã thử, **trừ một điều**: khi `storage.auto` là `true` hoặc chưa được ghi, 2.0.0 xoá cả kho hoàn tác của dự án không dùng quá số ngày đã đặt (mặc định 30). Đó là cách 2.0.0 tự dọn. Mã này giữ kho đó, và ghi `storage.auto: false` nếu chưa có gì. README nay dặn tắt tự dọn trước khi quay lại 2.0.0.
  - `FUNCTIONAL_COMPATIBILITY`: **DEGRADED**. Với hai dự án chỉ khác chữ hoa, ở 2.0.0 hoàn tác trong `app` bị từ chối; quay lại mã này thì hoàn tác trong `App` bị từ chối. Hai điều nữa, từ R15, ở bảng dưới: hai bản cùng làm việc, và cập nhật CLI đang chạy.
  - `PERMISSION_COMPATIBILITY`: **NO**. Chat bị giữ ở mức chỉ xem ("plan") chạy dưới 2.0.0 với đủ quyền của tài khoản. Giới hạn vẫn nằm trong chat và có hiệu lực lại ở mã này.
  - `NOT_VERIFIED`: nhập lịch sử, đổi thư mục hay cập nhật CLI mà chính 2.0.0 đang làm dở (nó không có nhật ký cho hai việc đầu); lần chuyển bị cắt ở đây rồi chuyển tới một thư mục thứ ba ở 2.0.0 (mục 9.8); hai bản cùng làm việc trên thứ khác ngoài kho hoàn tác, một chat và lượt dọn hằng ngày; agent, tài khoản và npm thật.

Review lần 2 đặt "Downgrade và mixed-version" là điều kiện của 2.1.1 và liệt kê mười tình huống; bản trước của báo cáo này còn ghi phần lớn là chưa thử. R15 thử chúng với mã nguồn thật của `v2.0.0`, trên máy giả, agent giả và npm giả (`tools/rollback-cases.mjs`). Trần quyền của chat, và chat được viết tiếp ở bản cũ rồi nâng cấp lại, đã có sẵn ở các bước A, B, C của công cụ.

| Trường hợp | Kết quả |
|---|---|
| Tự dọn, một kho không ai dùng 40 ngày | `storage.auto` là `true` hoặc chưa ghi: 2.0.0 xoá cả kho; sau đó hoàn tác bị từ chối có lý do và tệp của bạn không bị đụng. Là `false`, kể cả khi đã đổi số ngày lưu thành 7: 2.0.0 giữ kho. Mã này giữ kho ở cả bốn |
| Nhập lịch sử bị cắt ở đây, dùng ở 2.0.0, rồi làm tiếp ở đây | 14 điểm cắt. Lần nào 2.0.0 cũng mở được và gửi tin được ở cả hai chat; làm tiếp xong, không mất tin nào của gói, của máy hay của 2.0.0, và không còn gì dở |
| Đổi thư mục bị cắt ở đây, dùng ở 2.0.0, rồi làm tiếp ở đây | 36 lần cắt; ở 17 lần trong số đó 2.0.0 còn tự chuyển dự án tới cùng chỗ. Chat, phiên Claude và kinh nghiệm luôn ở nơi dự án đang ở, dự án bên cạnh không đổi. **Trước R14 thì hỏng** khi bị cắt lúc đang đổi tên thư mục (mục 4). Ở 5 lần, hoàn tác một lượt cũ bị từ chối vì thư mục mới đã có kho riêng (mục 9.9) |
| Cập nhật CLI: ACVX tắt khi npm đang thay chương trình | Chương trình bị thay dở: 2.0.0 đọc được ghi chú và tự sửa lại. Script cài đặt còn chạy: 2.0.0 chạy thêm một npm bên cạnh vì nó không biết khoá; chương trình sau đó vẫn chạy được |
| Hai bản cùng làm việc 25 giây trên một dự án và một chat | Không mất tin nào, không mốc nào mất hay sai, không lần hoàn tác nào sai. Một số lượt không có mốc hoàn tác vì hai bản không có khoá chung: 6 trong 37 lượt khi máy rảnh; 0 trong 19 và 0 trong 18 khi máy bận |

Bản sao chat sai do 2.1.0 để lại: 2.0.0 không đọc nó, vì 2.0.0 không có mã nào cho bản sao chat (`git grep chat-copies v2.0.0`: không có). Đây là kết luận từ đọc mã.

## 9. Giới hạn còn lại

1. **N01, N02: khoảng hở cuối không khoá được.** Giữa lần xem cuối và lệnh rename của hệ điều hành vẫn còn một khoảng rất ngắn. Node không có rename có điều kiện trên cả ba hệ. Khoảng thử lại (tới 600 ms) mà reviewer khai thác đã được đóng; khoảng còn lại cỡ một lời gọi hệ thống. README đã viết đúng như vậy, không còn nói tuyệt đối.
2. **F12 vẫn là PARTIAL.** ACVX bị tắt giữa lúc gọi npm và lúc ghi số tiến trình: bản sau không biết npm đó có còn chạy không. Nó chọn chờ và không cài đè, tức an toàn nhưng có thể phải chờ.
3. **Quyết định sản phẩm cần chủ dự án duyệt (N04):** "Điều khiển desktop" nay chỉ áp cho Claude, nơi từng bước được hỏi. Codex chỉ được xem. Muốn Codex điều khiển phải gõ `acm mcp preset desktop --targets claude,codex` và xác nhận. Đây là đổi hành vi so với 2.1.0. Máy đã bật từ 2.1.0 không bị đổi theo, nên ở đó Codex vẫn điều khiển được cho tới khi người dùng bật lại.
4. F01, F06, F10, F15, F18: không đổi trong đợt này.
5. Quay lui về 2.0.0 mất trần quyền "plan" (mục 8). Không sửa được từ phía 2.1.x; chỉ ghi rõ.
6. **Phiên riêng của Claude Code và Codex được ghi lúc đồng hồ chạy nhanh** vẫn nằm ở thư mục cũ trong danh sách sau khi đổi thư mục (đã thử với đồng hồ nhanh 1 giờ). Không mất gì, nhưng báo cáo chuyển vẫn ghi là đã chuyển. Có từ trước đợt này; chưa sửa.
7. **Thử lại hoặc Sửa đúng lúc bản sao đang đọc chat đó, trên Windows** (`61df018`; chỉ khi đã bật bản sao chat): bị từ chối sau khoảng 0,7 giây, với câu "không ghi được vào thư mục dữ liệu của ACVX (EPERM). Kiểm tra dung lượng ổ đĩa…". Đã đo: không mất tin nào, không để lại tệp tạm, làm lại thì được. Câu báo nói sai lý do. **Đã sửa ở `beaf185`** (`beaf185b0032e9daa7e2dadc1bdba36f3203d172`, đứng sau R16), do phiên đã làm `61df018` sửa theo yêu cầu của chủ dự án. Phần còn lại của mục này do phiên đó ghi; người viết báo cáo này chưa kiểm lại.
   - *Nguyên nhân.* Windows không cho thay một tệp đang mở. Lần thử lại cũ chờ kiểu chặn cả chương trình (600 ms), nên bản sao, vốn chạy trong cùng tiến trình, không chạy tiếp được để nhả tệp.
   - *Nay.* Tệp lịch sử chỉ được thay bằng một lần thử. Server chờ mà không chặn chương trình (50, 150, 400, 900, 1.800 ms) rồi xét lại yêu cầu từ đầu, nên chat đang chạy lượt khác, dự án đang chuyển, quy trình chưa xong hay tin đã đổi vẫn bị từ chối như thường.
   - *Còn lại.* Nếu sau khoảng 3,3 giây tệp vẫn đang mở ở nơi khác thì yêu cầu vẫn bị từ chối, nay với mã 409 và câu "tệp lịch sử của chat này đang được mở ở nơi khác nên chưa thay được (EPERM). Chờ vài giây rồi bấm lại". Không tin nào rời khỏi chat, không để lại tệp tạm, bấm lại thì được.
   - *Bằng chứng.* Bốn bài thử mới (`test/web.test.mjs`, `test/rewind.test.mjs`) đỏ khi chưa có bản sửa; ba trong số đó chỉ chạy trên Windows. Cả bộ thử trên Windows 11: 1.125 bài, 1.116 đạt, 0 hỏng, 9 bỏ qua. Với bản sao chat bật thật trong một server thử, bấm Thử lại ngay khi lượt vừa xong, 16 lần: trước khi sửa 6 lần bị từ chối, sau khi sửa 0 lần. Chưa review độc lập; CI: mục 10.
8. **Đổi thư mục bị cắt giữa chừng, rồi ở 2.0.0 chuyển dự án tới một thư mục thứ ba** (không phải nơi đã chọn ở mã này): khi quay lại, phiên Claude và kho hoàn tác về tên của thư mục đầu tiên, còn dự án ở thư mục thứ ba. Không xoá gì. R14 không xử lý trường hợp này; đây là kết luận từ đọc mã, chưa có bài thử.
9. **Câu báo sai lý do khi thư mục mới đã có kho hoàn tác riêng.** Nếu đã làm việc ở thư mục mới trước khi báo ACVX chuyển, hoàn tác một lượt cũ ở đó bị từ chối với câu "Mốc này đã được dọn để giảm dung lượng", trong khi mốc còn nguyên trong kho của thư mục cũ. Lúc chuyển, ACVX có báo rằng mốc cũ không theo được. Có từ trước đợt này; chưa sửa.

## 10. Chưa kiểm chứng

- macOS: cả bộ thử và "Stop" đạt trên máy của GitHub, ở commit `4f9fbe5` (mục 7). Chưa có gì trên máy Mac thật.
- Công cụ quay lui của R15 mới chạy trên Windows 11, và không nằm trong CI.
- `61df018` (Thử lại và Sửa ngay trong chat): chưa được review độc lập. Commit đó tự ghi là chưa thử với CLI thật của Gemini, Antigravity, ZCode và các dịch vụ chạy qua Claude Code.
- `beaf185` (sửa mục 9.7): chưa được review độc lập, và người viết báo cáo này chưa kiểm lại. CI ở đúng commit này, lượt [51511396228](https://github.com/a365ngay/ACVX/actions/runs/51511396228), lần chạy đầu: **11/14 phần đạt, không bài thử nào hỏng**. Đạt: Windows cả hai nửa (bốn bài thử mới đều chạy ở đó), Ubuntu cả bốn phần, macOS nửa 1/2. Nửa 2/2 và phần "Stop" trên macOS bị GitHub huỷ sau 15 phút vì không có máy Mac ("The job was not acquired by Runner of type hosted even after multiple attempts"), nên cổng "All tests" đỏ; chưa chạy lại. Nửa 2/2 có `test/web.test.mjs`, nên trên macOS bài thử duy nhất của bản sửa chạy được ở đó vẫn chưa chạy. Kết quả đọc ở mức từng phần, chưa đọc log từng bài.
- Đồng hồ của máy CI bị chỉnh lùi: suy luận, chưa xem được log (mục 7).
- Điều khiển desktop trên macOS và Linux: mới chạy trên máy của GitHub, ở nhánh riêng trước khi gộp: macOS 26.7.3 ([51503409646](https://github.com/a365ngay/ACVX/actions/runs/51503409646)), Ubuntu 22.04 và 24.04 ([51504428958](https://github.com/a365ngay/ACVX/actions/runs/51504428958)). Chưa thử: máy Mac thật, nhất là lúc macOS hỏi quyền lần đầu; ký và công chứng app có `acm-desktop`; bản `.deb` và bước kiểm mới của bộ cài; máy Linux thật (GNOME, KDE, Cinnamon); bộ gõ tiếng Việt đang bật; màn hình HiDPI; model thật.
- Mã đã gộp (`4a29d43`), cả bộ trên Windows 11, ba phần chạy cùng lúc khi máy đang bận: 1.139 bài, 1.122 đạt, 6 bỏ qua, **11 không đạt** (6 hỏng, 5 quá giờ). Chín tệp có các bài đó chạy lại trên cùng mã, mỗi lúc ba tệp: 121/121 đạt, các bài ấy nhanh hơn khoảng 3 tới 20 lần. Kết luận là do máy quá tải; chưa có một lượt cả bộ nào đạt trọn trên mã đã gộp, và chưa có lượt `Tests` nào trên CI.
- Chạy tải 8 giờ.
- Agent thật và tài khoản thật (cố ý không dùng).
- Điều khiển desktop Windows thật: các bài N04/N05 dùng MCP giả và agent giả, đúng yêu cầu. Lớp phủ và thao tác chuột thật không được chạy.
- Vận hành trình duyệt cho giao diện (F18), kể cả hộp xác nhận mới trong Cài đặt và thông báo mới của bản sao.
- Thành phần nào của Windows giữ tệp vừa đặt bằng hard link (mục 7).
- A05-03 (hai tiến trình cùng đổi thư mục, hỏng một lần trên Ubuntu): chưa rõ nguyên nhân. Bài đã mang lời chẩn đoán trong assertion; không tái hiện được lần nào trong đợt này.
- Phía điện thoại không thêm được quyền desktop: kết luận từ đọc mã, chưa có bài thử.
- Sơ đồ mã Understand-Anything không được dựng lại cho đợt này (cần dựng lại toàn bộ, chưa hỏi chủ dự án).

## 11. Ghi chú phát hành (bản nháp, chưa công bố)

Bản này có thêm hai tính năng (`61df018`, `4a29d43`). Chủ dự án đang gọi nó là 2.1.1; `package.json` vẫn là `2.1.0`.

> **ACVX 2.1.1** sửa ba lỗi mà review độc lập lần 2 tái hiện được trên 2.1.0.
> - Hoàn tác và nhập lịch sử xem lại tệp trước mỗi lần thử thay nó: nội dung bạn hoặc agent vừa lưu trong lúc ACVX thử lại không còn bị ghi đè.
> - Bản sao chat chỉ được coi là đã đối chiếu khi đã ghi xong. Bản sao do 2.1.0 ghi được so lại một lần.
> - Bật điều khiển desktop phải xác nhận ở mọi đường; quyền xem và quyền điều khiển được nhớ riêng; gỡ là hết hiệu lực ngay. Điều khiển chỉ áp cho Claude, Codex chỉ được xem trừ khi bạn nêu rõ.
> - Trên Windows, nhập lịch sử bị cắt rồi làm tiếp ngay không còn dừng vì hệ thống đang giữ tệp vừa tạo.
> - Đổi thư mục dự án: kinh nghiệm của nhóm và ghi nhớ luôn đi theo, cả khi đồng hồ máy vừa bị chỉnh lùi.
> - Quay lại 2.0.0 giữa lúc đổi thư mục dự án rồi chuyển nó ở đó: khi về bản này, phiên Claude và mốc hoàn tác ở đúng nơi dự án đang ở.
> - Claude chờ sẵn không còn bị mở lại khi danh sách MCP chỉ đổi thứ tự.
> - Thử lại và Sửa chạy ngay trong chat đang mở, như ứng dụng Claude. Rẽ nhánh vẫn tạo chat mới.
> - Điều khiển desktop nay có trên macOS 14 trở lên và trên Linux dùng phiên X11. Trên macOS, máy hỏi bạn quyền ghi màn hình và Accessibility. Phiên Wayland chưa dùng được. Mới thử trên máy của GitHub, chưa thử trên máy Mac và Linux của người dùng.
> - Còn lại: xem "Giới hạn còn lại" trong tài liệu trả lời review.

## 12. Đề xuất

> **Sau khi viết mục này:** review lần 3 kết luận NO-GO, và ngày 2026-12-24 chủ dự án chọn phát hành 2.1.1 ngay. Lỗi đã biết: mục 2.1.1 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md). Phần dưới giữ nguyên như lúc viết.

**NO-GO cho phát hành 2.1.1 ở thời điểm này.** Lý do: chưa có review độc lập lần 3, và chủ dự án đã chọn chờ nó; chưa có lượt CI xanh ở đúng commit cuối (lượt xanh gần nhất là ở `4f9fbe5`, gồm cả R14, trên cả ba hệ); phần điều khiển desktop mới gộp (`4a29d43`) chưa chạy trên CI cùng cả bộ, và app macOS có `acm-desktop` chưa được ký và công chứng thử; quyết định sản phẩm ở mục 9.3 chưa được chủ dự án duyệt.

Lần đề xuất trước còn một lý do nữa là bài thử lúc đỏ lúc xanh trên Windows. Nay đã rõ nguyên nhân và đã sửa (mục 7).

Điều kiện để xét GO: (1) CI xanh trên cả ba hệ ở đúng commit cuối; (2) review độc lập lần 3 chạy lại bốn bài của mình và các bài `N01`–`N05`, và xem các thay đổi chưa ai review: `61df018`, `beaf185`, R8, R10, R14 và phần điều khiển desktop ở `4a29d43`; (3) chủ dự án quyết về Codex và điều khiển desktop, và về số phiên bản; (4) app macOS kèm `acm-desktop` ký và công chứng được, và bộ cài qua đủ các bài ở `desktop.yml`.

Giữ 2.1.0 là Latest trong lúc chờ, như reviewer đề nghị. Tôi dừng ở đây và chờ review lần 3.
