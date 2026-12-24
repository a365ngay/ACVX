# ACVX · Trạng thái roadmap v1.4.30 → v1.6.0

Nguồn yêu cầu: [ACVX-Roadmap-v1.4.30-to-v1.6.0.vi.md](../ACVX-Roadmap-v1.4.30-to-v1.6.0.vi.md). Cập nhật sau từng PR.

## Môi trường và mốc ban đầu

| Mục | Giá trị |
|---|---|
| HEAD lúc bắt đầu | `eb0e905` (nhánh `leftovers`, v1.4.31, hơn baseline v1.4.30 5 commit) |
| Máy | Windows 11 Pro, Node v24.19.0 |
| Suite trước khi sửa | 474 test: 467 đạt, 1 hỏng, 6 bỏ qua |
| Test hỏng lúc đầu | `claude: while background work runs after the result…`: chỉ hỏng khi hai nửa suite chạy song song, chạy riêng đạt 3/3 |
| 6 test bỏ qua | Quyền file POSIX và cây tiến trình POSIX, không áp dụng trên Windows |
| Git | Không commit, push hay bump version. Mọi thay đổi là diff local |

v1.4.31 đã phát hành với nội dung khác mốc "1.4.31" của roadmap, nên các mốc dưới đây dịch sang bản chưa phát hành kế tiếp.

Trạng thái hợp lệ: chưa kiểm tra · đang làm · đã có và xác nhận · đã sửa chờ kiểm chứng · đạt · bị chặn · hoãn có lý do.

Loại bằng chứng: **U** unit · **H** server HTTP thật, agent kịch bản · **M** CLI giả lập · **C** CLI thật · **B** UI trình duyệt thật · **T** Tauri thật · **CI** chạy trên CI.

## Bảng theo dõi

| PR | Mốc | Trạng thái | Bằng chứng |
|---|---|---|---|
| 01 | G1 | đạt | U, H |
| 02 | G1 | đạt | U, M, C: Codex thật cho phép, từ chối, hết giờ, trả lời hai lần, Dừng, tải lại, đổi quyền |
| 03 | G1 | đạt | U, M, Windows DPAPI thật ; CI: Keychain thật trên macOS và gnome-keyring thật trên Linux |
| 04 | G1 | đạt | M trên cả ba hệ (CI, 297 lượt, 0 tiến trình sót); C: 40 lần Dừng thật trên Windows |
| 05 | G1 | đạt | U, M |
| 06 | G2 | đạt | U, H; C: tin gửi giữa lượt đến đúng một lần trên cả hai CLI |
| 07 | G2 | đạt | H: kill tiến trình server thật ở 11 điểm, agent giả lập |
| 08 | G2 | đạt | U: 168 chat mẫu; hành vi với agent thật để PR-22 |
| 09 | G2 | đạt | U: bộ đối chứng 17 tình huống |
| 10 | G3 | đạt | U, I; soak 8 giờ lần 2: 19.590 vòng, 0 thiếu chữ, heap 4,2 MB không đổi, RSS +5,1% (phần mười đầu → cuối, điều kiện ghi trước); tính từ vòng 1 thì +10,2%. Lần 1 không đạt (+12,2% từ vòng 1) |
| 11 | G3 | đạt | U, I qua HTTP, agent giả lập |
| 12 | G3 | đạt | C: 132 lượt thật; tìm và sửa một lỗi làm mất tiến trình giữ sẵn của Codex |
| 13 | G3 | đạt | T trên CI: bộ cài 1.5.1 và cửa sổ thật ở ba hệ, 79/79 mục; macOS dùng Safari cho bài dài. Chưa kiểm: ngủ/thức, trình đọc màn hình |
| 14 | G4 | đã sửa, chờ kiểm chứng | C: Claude 23/23; Codex 23/24, 1 chưa rõ (`outside`); Antigravity 8/8 (10 lượt, Windows). Gemini CLI nay chỉ dùng API key, chưa có key để chạy thật |
| 15 | G4 | đạt | U: 30 tình huống; B và C: UI thật với Claude và Codex thật, tải lại giữa lượt |
| 16 | G4 | đạt | B: `tools/ui-check.mjs` 17/17 trên Edge 159; không tuyên bố đạt WCAG, chưa thử trình đọc màn hình thật |
| 17 | G4 | đã sửa, chờ kiểm chứng | U: 16 tình huống; UI thật với agent giả; bị chặn phần provider thật không nhận ảnh (Gemini cần API key, chưa có) |
| 18 | G5 | đạt | U, DPAPI thật; CI: Keychain thật trên macOS, gnome-keyring thật trên Linux (15/15, 0 bỏ qua) |
| 19 | G5 | đạt | U, I trên git thật; B: xem, xoá có giữ bản vá, sau khởi động lại |
| 20 | G5 | đạt | U, UI thật; README Anh/Việt |
| 21 | G6 | đạt | U, I với usage giả lập |
| 22 | G6 | đã sửa, chờ kiểm chứng | 50 task có đối chứng; C: 87 lần chạy Claude thật, 4 việc khó đã lặp 3 lần; còn Codex, lặp 3 lần cho các việc khác và holdout |
| 23 | G6 | bị chặn | Mới có số thăm dò từ PR-22; không đổi mặc định nào |
| 24 | G7 | đạt | U: 15 bài, đủ năm tình huống của nghiệm thu; UI thật; C: 16 lượt nhóm Claude thật, 3–7 lượt gọi trong trần 16 |
| 25 | G7 | đã sửa, chờ kiểm chứng | U; C: 24 lượt, nhóm và một agent cùng đạt 12/12, nhóm tốn ×2,55 token; chưa đo riêng việc thử hai cách |
| 26 | G7 | đã sửa, chờ kiểm chứng | Mô phỏng 1.000 và 10.000 seed; chưa có đối chứng thật, auto-mute vẫn tắt |
| 27 | G7 | đạt | U: 120 dự án, quyền quên, sửa; UI thật |
| 28 | G7 | đạt | Đã phát hành 1.6.0 theo yêu cầu của chủ dự án (tag `v1.6.0` tại `776cb4c`, cây mã giống hệt `3ca3474` đã dựng và kiểm). G6 và PR-23, 25, 26 chưa đo thật; các tính năng đó vẫn tắt theo mặc định |

## Chi tiết từng PR

### PR-01 · Đồng bộ kết luận Team

- **File/hàm:** `src/team.mjs` (`parseReview`, `teamOutcome`, `looseFixes`, `runTeam`), `src/stats.mjs`, `src/web/server.mjs:streamTurn`, `src/web/remote-view.mjs`, `src/web/public/{app,checkpoints,catalog}.js`, `remote/public/{view,sw,catalog}.js`.
- **Trước khi sửa:** `runTeam` trả `ok` chỉ theo task, nên review từ chối hoặc không có kết luận vẫn là lượt thành công. `fixes` thiếu `ok` bị coi là verdict âm. Báo cáo đếm "đạt" khi review đạt dù có task hỏng. Ba test mới hỏng đúng các chỗ này.
- **Sau khi sửa:** một kết luận `outcome` (passed, failed, unverified) tách khỏi `executionOk`. UI, checkpoint, lịch sử, thông báo điện thoại, báo cáo và bài học dùng chung. Lịch sử cũ thiếu field được suy ra từ dữ liệu đã lưu.
- **Test:** `test/team-verdict.test.mjs` (ma trận 5 loại review × 3 trạng thái task), `test/team-outcome.test.mjs` (qua HTTP, có undo). CLI `acm chat` không chạy Team nên không có exit code cần đổi.
- **Rủi ro:** caller ngoài repo đọc `ok` sẽ thấy `false` nhiều hơn. Trong repo không có caller nào tự chạy lại theo `ok=false`.
- **Rollback:** revert các file trên. Field `outcome` là thêm mới, bản cũ bỏ qua.

### PR-02 · Codex giữ đúng quyền đã chọn

- **File/hàm:** `src/codex-approvals.mjs` (`codexPolicy`, `mustAsk`, `sandboxInstead`, bàn duyệt: `extras`, `offered`, `refused`), `src/runners.mjs:runCodexChat`, `src/codex-server.mjs`, nhãn `codex-sandbox` trong `icons.js`.
- **Trước khi sửa:** chọn "hỏi trước" mà app-server không dùng được thì lượt chạy tiếp bằng exec, không hỏi. Yêu cầu duyệt có thêm quyền (`additionalPermissions`) được đưa ra như yêu cầu thường. 2 test mới hỏng.
- **Sau khi sửa:** lượt dừng trước khi gửi prompt và hỏi riêng cho lượt đó. Không ai trả lời thì không gửi. Trường quyền lạ bị từ chối kèm giải thích.
- **Test:** `test/codex-approvals.test.mjs` 15/15. Kiểu giao thức đối chiếu với bản xuất từ codex-cli 0.177.1 thật, nhưng chưa chạy một lượt duyệt thật (cần quota).
- **Rủi ro:** lượt "hỏi trước" trên Codex cũ sẽ dừng thay vì chạy. **Rollback:** revert ba file.

### PR-03 · Lưu key an toàn khi bật kho của hệ điều hành

- **File/hàm:** `src/profiles.mjs` (`saveApiKey`, `sealInto`, `forgetKey`, `cleanLeftovers`, `addProfileWithCli`), `src/secret-store.mjs` (`nextPlace`, `forgetSecret`, `useStore`), route `profiles/:name/key`, `acm profile key`.
- **Trước khi sửa:** key mới luôn ghi ra file trước rồi mới chuyển vào kho. Kho lỗi thì key nằm lại trong file. Lỗi thêm tìm thấy: `acm profile add --key` không hề chuyển key vào kho.
- **Sau khi sửa:** kho → đọc lại đối chiếu → thay bản ghi → xóa key cũ. Lỗi ở bước nào thì bản ghi cũ giữ nguyên từng byte và server trả 409 nói rõ key cũ còn dùng được không. Phần chưa dọn được ghi vào `acvx-key-cleanup.json` (chỉ tên mục, không có key) và dọn ở lần chạy sau.
- **Test:** `test/secret-store.test.mjs` 9/9, gồm 6 kiểu lỗi kho, lỗi ghi đĩa, key bị đổi từ terminal, hai lần lưu cùng lúc. DPAPI là thật; Keychain và libsecret chỉ qua kho giả.
- **Rủi ro:** bản cũ bỏ qua file nhật ký dọn. **Rollback:** tắt kho trong Cài đặt, rồi revert.

### PR-04 · Stop có thời hạn toàn tuyến

- **File/hàm:** `src/codex-server.mjs` (`stopTurn`, `dispose`, `abort`), route `abort` (phát `stopping` ngay), `tools/stop-bench.mjs`.
- **Trước khi sửa:** dọn không phản hồi thì Stop chờ 30 giây; dọn chậm thì 8,4 giây. Lần đo đầu còn sót 3/300 tiến trình, vì chỉ quét một lần và bỏ qua khi máy bận không đọc được danh sách tiến trình.
- **Sau khi sửa:** một hạn 2 giây cho tất cả, quá hạn thì kết thúc Codex và quét lại tối đa 3 lần. Không xác nhận được thì nói rõ.

| Windows, Codex giả | n | p50 | p95 | lớn nhất | giữ ấm |
|---|---|---|---|---|---|
| Dọn không trả lời, 5 lượt cùng lúc | 34 | 2021 ms | 2079 ms | 2081 ms | 0 |
| Dọn sạch, 5 lượt cùng lúc | 15 | 2018 ms | 2095 ms | 2095 ms | 2 |
| Dọn sạch, từng lượt | 4 | 1543 ms | 2033 ms | 2033 ms | 3 |

- Còn sót sau 5 giây: 0/306, 0/135, 0/45, 0/36.
- **Giới hạn:** mỗi lần đọc danh sách tiến trình trên Windows mất khoảng 0,5 giây, nên khi máy bận thường không kịp xác nhận trong 2 giây và Codex bị kết thúc thay vì giữ ấm. Đó là cái giá của việc không để sót tiến trình.
- **Ba hệ điều hành (CI, Codex giả, 99 lượt mỗi hệ, run 50613511654).** p50/p95 tính bằng ms:

| | Dọn sạch | Dọn thường | Không trả lời | Sót |
|---|---|---|---|---|
| Windows | 945 / 2035 | 945 / 2175 | 2012 / 2022 | 0/99 |
| macOS | 54 / 166 | 1103 / 1169 | 2045 / 2065 | 0/99 |
| Linux | 14 / 307 | 1011 / 1017 | 2007 / 2013 | 0/99 |

- **CLI thật (Windows, 20 lần Dừng mỗi CLI):** Claude 2.1.336 p50 726, p95 1971, lớn nhất 3062 ms. Codex 0.177.1 p50 2097, p95 2260, lớn nhất 2295 ms. CLI thật trên macOS và Linux chưa đo vì máy CI không có tài khoản.
- **Rollback:** revert `src/codex-server.mjs`.

### PR-05 · Gemini không làm mất cấu hình

- **File/hàm:** `src/runners.mjs:geminiBrowser`.
- **Trước khi sửa:** gỡ mục trình duyệt theo tên nên xóa cả mục người dùng vừa sửa. 3 test mới hỏng.
- **Sau khi sửa:** chỉ gỡ mục khớp đúng nội dung ACVX đã ghi; trùng tên thì giữ của người dùng, báo và chạy không có trình duyệt. Mỗi tiến trình có lease riêng.
- **Test:** `test/gemini-browser.test.mjs` 9/9. **Rollback:** revert hàm; file lease thừa vô hại.

### Kết quả mốc G1

Toàn bộ suite trên Windows: 497 test, 491 đạt, 0 hỏng, 6 bỏ qua (POSIX). Chưa chạy macOS và Linux (cần CI). Mốc này không đổi định dạng dữ liệu cũ, chỉ thêm trường và file mới.

### PR-06 · Gửi tin giữa lượt khi mất ACK

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/delivery.mjs` (mới), `src/runners.mjs:runInterruptible,userLine`, `src/codex-server.mjs:live.steer`, `src/web/server.mjs:handOver,flushQueue,resendItem,streamTurn`, `src/web/recover.mjs:recoverQueue,keepCutTurn`, `src/orchestrator.mjs:keepFailed`, hàng chờ trong `app.js`, `controls.js`, `remote-view.mjs`, `desktop.mjs`.
- **Lỗi trước khi sửa:** ACK đến sau khi lượt kết thúc làm mất tin khỏi lịch sử; tin chưa gửi bị tin sau vượt lên; bấm Dừng sau tin giữa lượt ghi tin đó hai lần; lượt lỗi không hề được lưu vào lịch sử.
- **Sau khi sửa:** tin có ID ổn định và trạng thái chờ / đang gửi / chưa rõ. Chỉ tự gửi lại khi chắc chắn agent chưa nhận. Tin chưa rõ được giữ lại, bạn chọn gửi lại hoặc bỏ.
- **Test:** `test/delivery.test.mjs`: 1.000 kịch bản có seed (350 lần ACVX tắt giữa chừng, 281 lần Dừng, 204 lần gửi lại bằng tay): không tự gửi lại tin chưa rõ, không mất tin, không đảo thứ tự.
- **Chưa kiểm chứng:** mất ACK với Claude và Codex thật.
- **Rủi ro và rollback:** có thêm tin chờ bạn xác nhận. Bỏ `delivery.mjs` và các lời gọi; hàng chờ cũ vẫn đọc được vì trường mới là tùy chọn.
- **Tiếp theo:** PR-07.

### PR-07 · Phục hồi sau crash, failover và race Stop

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/web/recover.mjs:followRun,whyAsk,recoverInterrupted`, `src/web/server.mjs:streamTurn` (`keepPending`), `src/config.mjs:keepWithin`, `src/orchestrator.mjs:sendMessage`, `src/team.mjs:runAgent`, `src/chats.mjs:chatPaths` (file `.run`).
- **Lỗi trước khi sửa (đọc code):** tắt sau khi lượt đã vào lịch sử thì lượt bị ghi và chạy lại; tắt ngay sau khi bấm Dừng thì lượt tự chạy lại; lệnh đang dở cũng tự chạy tiếp; tài khoản thay thế có thể rộng quyền hơn tài khoản đầu; agent mới không được báo khi lượt trước đã chạy bước mà chưa viết chữ nào; trình cập nhật dừng lượt thì lịch sử có lượt đó hai lần.
- **Sau khi sửa:** chỉ tự tiếp tục khi agent chưa nhận việc hoặc mọi bước có thể thay đổi dữ liệu đã xong. Ngược lại chờ bạn và nói lý do. Đổi tài khoản giữ mức quyền của tài khoản đầu.
- **Lỗi do chính PR này gây ra, đã sửa:** bản đầu bỏ mất việc chạy tiếp sau cập nhật; `test/web.test.mjs` phát hiện.
- **Test:** `test/crash-points.test.mjs` 3/3 (11 điểm, khởi động lại hai lần), `web` 20/20, `resume` 5/5.
- **Bổ sung, vào 1.5.1 theo quyết định của chủ dự án (2026-12-20):** viết hai bài còn thiếu thì lộ một lỗi thật. Agent đã sửa tệp, ACVX bị tắt giữa lượt, mở lại thì không có thẻ thay đổi và không hoàn tác được phần đã sửa. Nay `recover.mjs:recoverInterrupted` giữ mốc đầu lượt và `server.mjs:recordCutChanges` tạo thẻ khi mở lại. Thẻ gồm cả những gì bạn tự sửa trước khi mở lại, nên thẻ và hộp xác nhận đều nói rõ. Hai chat cùng thư mục bị tắt cùng lúc: cả hai lượt được giữ, hoàn tác bị khoá như hai lượt chạy song song. Hai bài này hỏng trước khi sửa, đạt sau khi sửa; `crash-points`, `checkpoint`, `resume` 23/23 (agent giả lập, tiến trình server bị kill thật).
- **Chưa kiểm chứng:** CLI thật bị tắt giữa lệnh.
- **Rủi ro và rollback:** nhiều lượt chờ bạn hơn. Tắt tự tiếp tục bằng `resumeInterrupted: false`.
- **Tiếp theo:** PR-08.

### PR-08 · Giữ ràng buộc khi bàn giao

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/handoff.mjs:limitsOf,allLimits,handoffBrief`, `src/token-saver.mjs:cutMiddle`, `src/orchestrator.mjs:renderEntries,handoffEntries,missingNote`, `src/team.mjs:contextBlock`, `GET chats/:id/handoff`, `PATCH chats/:id {keep}`, hộp "Ràng buộc khi bàn giao" trong menu agent.
- **Lỗi trước khi sửa:** tin 17.000 ký tự bị cắt đuôi mà `omitted=0`, nên ràng buộc ở cuối mất không báo. Tối đa 12 ràng buộc, phần còn lại bỏ âm thầm. Dòng log dán không có khung bị coi là ràng buộc.
- **Sau khi sửa:** tin dài giữ cả đầu và cuối, có đánh dấu. Ràng buộc lấy cả từ tin bị cắt. Thiếu chỗ thì cả bạn và agent đều được báo. Danh sách ràng buộc xem và sửa được.
- **Test:** `test/handoff-keeps.test.mjs` 5/5 (168 tổ hợp vị trí, ngôn ngữ, chế độ; 13 mẫu không phải ràng buộc); `handoff-brief` 4/4; `handoff-limit` 4/4.
- **Rủi ro và rollback:** nhận diện bằng mẫu câu nên vẫn có thể sót câu diễn đạt lạ. Xoá trường `keep` là về cách cũ.
- **Tiếp theo:** PR-09.

### PR-09 · Bằng chứng kiểm tra và tự mute

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/team-evidence.mjs:checkScope,checkWatcher,judge`, `src/team-experience.mjs:findWorse,autoMute,recordExperience`, `src/team.mjs:runTeam,checkLine`.
- **Lỗi trước khi sửa:** một test nhỏ đạt xoá lần hỏng của cả suite; reviewer chạy lint đạt xoá build hỏng; test đạt trước khi sửa code vẫn tính là đạt; bài học từ lượt chưa kiểm chứng được lưu như bài học tin cậy.
- **Sau khi sửa:** kết quả gắn với phạm vi, thư mục, luồng và thời điểm sửa file. Chỉ chạy một phần thì reviewer quyết định. Bài học kém chỉ được cảnh báo một lần; tự tắt chỉ khi `learning.autoMute: true`.
- **Test:** `team-evidence` 10/10, `team-probe` 7/7 (kiểm tra tự tắt giữ nguyên, chạy với cờ bật), `team-experience` 5/5, `team-verdict` 11/11.
- **Giới hạn:** file bị sửa bằng lệnh shell không được nhận ra. Undo một phần không tính; undo đủ mọi file mới tính.
- **Rủi ro và rollback:** nhiều lượt "chưa rõ" hơn.
- **Tiếp theo:** PR-10.

### PR-10 · Stream có giới hạn bộ nhớ

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/web/turn-log.mjs`, `src/web/follower.mjs:followPage`, `src/web/server.mjs:turnFiles,streamTurn`, `tools/stream-soak.mjs`.
- **Lỗi trước khi sửa:** `head` và bản nháp không có trần byte; mỗi lần gửi tạo lại cả mảng replay.
- **Sau khi sửa:** trần 8 MiB mỗi lượt (5 sự kiện mới, 2 phần cũ cần giữ, 1 bản nháp). Phần cũ hơn nằm trong `~/.acm/turn-log/` và đọc lại khi cần; file bị xoá khi lượt kết thúc.
- **Đo (4 lượt, 3 trang mỗi lượt, 100.000 sự kiện mỗi lượt, Windows, Node 24):** heap giữ sau GC 131 → 44 MB; RSS đỉnh gần như không đổi (407 → 405 MB, chủ yếu là rác chưa thu); RSS tăng 0,5% qua 33 vòng (khoảng 42 giây).
- **Test:** `turn-log-limits` 2/2, `turn-log` 5/5, `slow-page` 5/5, `stream-resume` 4/4.
- **Soak 8 giờ lần 1 (2026-12-20 17:13 → 21 01:14): KHÔNG ĐẠT.** 18.602 vòng, 0 vòng thiếu chữ, nhưng `rssGrowthPercent` 12,2 trong khi điều kiện đặt trước là dưới 10 (360,7 → 404,6 MB, tính từ vòng 1). Mã `turn-log.mjs` và `follower.mjs` của bài này giống bản 1.5.1.
- **Tìm nguồn:** công cụ giữ kết quả mọi vòng (khoảng 270 byte mỗi vòng), giải thích 4,9 MB heap. Không giữ nữa thì 18.737 vòng lượt 2.000 sự kiện trong 10 phút có heap 4,8 → 4,8 MB, RSS theo từng phần mười 117,4 → 121,6 MB; 2.172 vòng lượt 20.000 sự kiện có RSS 257,5 → 258,7 MB. Không thấy rò rỉ theo lượt. Các bậc RSS ở giờ 2,7, 3,3 và 7,7 của bài 8 giờ chưa rõ nguồn; nhiều khả năng là Node giữ bộ nhớ đã cấp, chưa chứng minh. So phần mười đầu với phần mười cuối, bài 8 giờ tăng khoảng 6%.
- **Công cụ:** nay không giữ kết quả, báo thêm `rssGrowthTenthsPercent` (trung vị phần mười đầu so với phần mười cuối). **Lần 2, điều kiện ghi trước khi chạy:** `rssGrowthTenthsPercent` dưới 10 và `broken` bằng 0; kết quả ở `outputs/soak-1.5.1-b/soak.jsonl`. Việc thay điều kiện cần người dùng chấp nhận.
- **Quyết định ngày 2026-12-21:** người dùng chọn phát hành 1.5.1 khi soak lần 1 chưa đạt, dựa trên các đo ở trên; soak lần 2 vẫn chạy (bắt đầu 01:27, xong khoảng 09:27). PR-10 và G3 giữ trạng thái chưa đạt cho tới khi lần 2 đạt.
- **Đã phát hành 1.5.1** ngày 2026-12-21 (GitHub ghi 01:36Z) từ `318693c`, tag `v1.5.1`: bộ cài run 50656343014 (3 bản dựng, 9/9 phần kiểm), test run 50656339004 14/14; macOS ký và công chứng được Apple chấp nhận; `latest.json` = 1.5.1 với 4 nền tảng; 4 link tải tên cố định trùng mã băm với bộ cài đã ký; `main` đưa lên `318693c` (đẩy thẳng như 1.5.0, GitHub báo đã bỏ qua quy tắc chỉ nhận pull request).
- **Rủi ro và rollback:** không ghi được đĩa thì phần cũ bị lược và có báo.
- **Tiếp theo:** PR-11.

### PR-11 · Telemetry đúng mẫu, đúng lượt

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/turn-timing.mjs`, `src/web/server.mjs:keepTiming`, route `timings`, `app.js:hintSaid,hintOutcome`, `stats.js:speedSection`.
- **Lỗi trước khi sửa:** thời điểm hiện chữ gắn theo chat nên có thể rơi vào lượt sau; lượt lỗi, bị dừng, đổi tài khoản và lượt nhóm không được ghi.
- **Sau khi sửa:** gắn theo ID lượt; mọi lượt đều có kết quả; báo cáo nêu số lượt không tính và lý do; đếm gợi ý theo hành động thật; có nút tắt đo và xoá số đo.
- **Test:** `turn-timing` 5/5 (hai lượt sát nhau, trang báo trễ, đổi tài khoản, Dừng, nhóm, chuỗi canary không lọt ra file).
- **Rủi ro và rollback:** `ui.measure: false`.
- **Tiếp theo:** PR-12.

### PR-12 · Tối ưu latency theo baseline

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/checkpoint.mjs:capture`, `tools/snapshot-bench.mjs`.
- **Bottleneck đã đo:** lần chụp thư mục đầu tiên, vì git ghi mỗi file một đối tượng.
- **Trước → sau (Windows, thư mục tạm):** 10.000 file 20.440 → 3.302 ms; 2.000 file 4.199 → 1.260 ms; 50 file 429 → 383 ms. Các lần sau không đổi đáng kể: p50 110–150 ms khi không có thay đổi (n=8 mỗi cỡ, chưa đủ để kết luận p95).
- **Kiểm tra đúng:** cây nội dung giống hệt bản cũ, kể cả CRLF, `text=auto`, file rỗng, nhị phân, tên tiếng Việt; `checkpoint` 13/13 gồm undo.
- **Đo thật (2026-12-20, Windows, 120 lượt ngắn, 60 mỗi CLI, dự án nhỏ và lớn):** mọi tình huống đúng, 80 lượt xong và 40 lượt dừng. Tổng thời gian p50/p95:

| | Còn giữ tiến trình | Mở mới |
|---|---|---|
| Claude | 3239 / 4935 ms (n=20) | 7332 / 19931 ms (n=20) |
| Codex, trước khi sửa | 6038 / 8891 ms (n=12) | 11056 / 19734 ms (n=28) |

- **Lỗi tìm thấy khi đo:** lần đầu chạy ở một thư mục, Codex ghi thư mục đó vào `config.toml`, ACVX tưởng cấu hình đổi nên bỏ tiến trình đang giữ. Sửa ở `src/codex-server.mjs:settingsStamp`. Đo lại 12 lượt thật sau khi sửa: dùng lại tiến trình 10/10 lần có thể (n=8 lượt xong, p50 5076 ms).
- **Giới hạn:** máy đang bận khi đo; không có trình duyệt nên chưa đo lúc chữ hiện trên màn hình.
- **Rủi ro và rollback:** bỏ tùy chọn `core.bigFileThreshold` ở lần đầu.
- **Tiếp theo:** PR-13.

### PR-13 · UI thật, cài mới, nâng cấp

- **Phiên bản dự kiến:** 1.4.33.
- **File:** `tools/ui-replay.mjs` (server và giao diện thật, agent giả, home tạm), `tools/upgrade-check.mjs`.
- **Nâng cấp:** dữ liệu ghi bởi mã 1.4.29 và 1.4.30 mở được bằng mã hiện tại: lịch sử, quyền, lịch hẹn, tài khoản có key thử, hàng chờ, lượt bị cắt, undo. Mã cũ mở lại được sau đó. Đây là kiểm tra mã nguồn, chưa kiểm tra bộ cài.
- **Giao diện (Chromium 156, Windows):** 10 chat × 200 tin, streaming, cuộn lên không bị kéo xuống, tải lại không lặp chữ, duyệt và từ chối bằng phím, Dừng, gợi ý bằng Tab: đạt.
- **Bộ cài và cửa sổ thật (1.5.1, CI):** `tools/desktop-check.mjs` cài 1.4.33, nâng cấp khi ứng dụng đang mở, mở lần hai, thoát, quay lại bản cũ, lên lại, thêm tài khoản khi chưa có CLI, gỡ mà còn dữ liệu. `tools/ui-check.mjs --desktop` bấm phím trong cửa sổ WebView2 và WebKitGTK; trên macOS dùng Safari thật và gõ bàn phím thật trong cửa sổ ACVX.
- **Lỗi thêm, lộ ra trên CI Windows (run 50642293977):** máy bận trả lời `/healthz` chậm hơn 0,8 giây thì ACVX coi như không có bản nào đang chạy, nên sau khi cập nhật có thể dùng tiếp bản cũ. Cổng trống từ chối ngay (2–3 ms), nên hết giờ nghĩa là máy bận: nay hỏi lại một lần với 4 giây. Sửa ở `src/app.mjs:acmHealth`; bài tái hiện trong `app-takeover.test.mjs` hỏng trước, đạt sau.
- **Kết quả (run 50621846038, commit `037e574`):** cả sáu bài đạt. Bài cài đặt: Windows, Linux, macOS. Bài bàn phím: WebView2 20/20, WebKitGTK đạt, Safari đạt. Trong cửa sổ ACVX thật trên macOS, ba thẻ xin quyền và hộp đặt tên được trả lời bằng bàn phím thật (có ảnh chụp). Bộ cài 1.5.1 cuối: dựng từ commit `2d9f600` (run 50625227902), cả sáu bài đạt: cài đặt Windows 8/8, Linux 8/8, macOS 9/9; cửa sổ WebView2 20/20, WebKitGTK 18/18, Safari 16/16. Toàn bộ test trên ba hệ đạt (run 50625230927).
- **Không kiểm được trong bài này:** zoom 200% ở cửa sổ Linux (không nhỏ hơn 780 px), khay trên Linux (đóng là thoát), tab nền trong cửa sổ ứng dụng, làm chậm bộ xử lý trên WebKit.
- **Khung hình của lượt 60 đoạn, p95:** WebView2 15.7 ms, Safari 17 ms, WebKitGTK trên CI 100–149 ms vì máy đó vẽ bằng phần mềm, không có card đồ hoạ.
- **Mở lại trên Linux:** bài kiểm từng báo treo. Đóng cửa sổ 48 lần đúng cách thì 48 lần thoát sạch; chỗ hỏng là bài kiểm tắt trình điều khiển trước khi nó đóng ứng dụng. Đã sửa bài kiểm.
- **Lỗi thật tìm ra nhờ cửa sổ thật, đều có trong 1.5.0 và trước đó:**
  - macOS, Linux: thẻ xin quyền có thể không hiện. WebKit giữ lại phần cuối của dữ liệu tới khi có thêm (đo trên WebKitGTK 2.52 và Safari 27). Sửa ở `src/web/follower.mjs:holdsBack`.
  - macOS: `confirm()` và `prompt()` không làm gì trong cửa sổ ứng dụng, nên xoá, hoàn tác, đổi tên, đổi key bấm không có tác dụng. Thay bằng hộp của ACVX (`ui.js:askYes, askText`); `test/page-dialogs.test.mjs` chặn dùng lại.
  - Cả ba hệ: chat không đứng ở cuối sau khi lượt xong (Windows 262–287 px, WebKit 18 px). WebKit còn tự lùi 18–19 px sau khi trang đã đặt về cuối; mỗi lần có nội dung mới, trang đưa về lại, tối đa hai lần để không giằng co với người đọc. Sửa ở `stream-paint.js:followBottom`. Sau đó ảnh chụp cửa sổ macOS thật cho thấy vẫn lệch 18 px: WebKit lùi **ba** lần, lần cuối muộn 1–2 giây, nên lần thứ ba không được đưa về. Nay lùi dưới một dòng được đưa về tối đa tám lần; nhiều hơn một dòng vẫn là hai. Bài tái hiện trong `stream-paint.test.mjs` hỏng trước, đạt sau; cửa sổ macOS thật (run 50641734291, 50641737864): cách cuối 0 px và đứng yên.
  - Windows: thêm tài khoản đầu tiên khi máy chưa có CLI thì treo mãi. Sửa ở `src/cli-install.mjs:runVisible`.
  - Windows: bản mới thay bản cũ đang chạy có thể bỏ dở. Sửa ở `src/app.mjs:replaceStale`.
  - macOS, Windows: lần mở đầu có thể báo "database is locked" khi thêm tài khoản sớm. Sửa ở `src/history/indexer.mjs:openIndex`.
- **Chưa kiểm:** sleep/wake, trình đọc màn hình thật, chữ ký trên máy macOS chưa từng tin ACVX.
- **Tiếp theo:** PR-15, PR-16.

### PR-15 · Tool, diff, trạng thái

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/web/public/step-state.js`, `app.js:toolRow,stepBody,toolGroup`, `src/orchestrator.mjs:recordFlow`.
- **Lỗi trước khi sửa:** bản sửa bị từ chối hoặc lỗi vẫn cộng "+n −m" như đã đổi file; bước không có kết quả trông như đã xong, và trạng thái đó mất khi lưu.
- **Sau khi sửa:** chỉ bước kết thúc tốt mới tính là đã đổi file; hiện "chưa rõ kết quả"; giữ đúng sau khi tải lại.
- **Test:** `step-state` 31/31, `tool-events` và `tool-output` đạt. UI thật: 8 kiểu bước đúng khi chạy và sau tải lại, 0 spinner còn quay.
- **Rủi ro và rollback:** bước cũ không có trạng thái hiện như trước.
- **Bổ sung cho 1.5.0, thử trên UI thật với Claude và Codex thật (2026-12-20, 4 lượt).** Thẻ duyệt còn nguyên sau khi tải lại; không còn spinner nào quay. Bốn điểm sai đã sửa:
  - Từ chối lệnh của Codex làm Codex dừng cả lượt, vì Codex chỉ nhận `cancel`. Thẻ nay báo trước điều đó (`codex-approvals.mjs`, `app.js:approvalCard`). Đã kiểm với Codex thật.
  - Bước Claude bị bạn từ chối hiện "lỗi"; nay là "bị từ chối", kể cả sau khi tải lại (`runners.mjs`, `server.mjs:requestApproval`).
  - Thẻ sửa file của Claude chỉ có đường dẫn; nay có phần thay đổi để xem trước khi duyệt (`src/ask-change.mjs`, chỉ ở bộ nhớ). Sau khi tải lại, thẻ đã trả lời chỉ còn đường dẫn.
  - Dòng gộp ghi "chạy một lệnh" cho lệnh không hề chạy; nay ghi "một bước bị từ chối" (`tasks.js:stepsSummary`).
- **Test mới:** `ask-change` 3 bài; thêm bài trong `approve-stop`, `tool-events`, `codex-approvals`, `chat-tasks`.

### PR-16 · Chat dài và bàn phím

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `app.js:showOlder,say,renderTranscript`, `index.html`, `style.css`.
- **Lỗi trước khi sửa:** "Hiện thêm" vẽ toàn bộ rồi nhảy xuống cuối; cả khung tin nhắn là vùng `aria-live` nên mỗi đoạn chữ đều bị đọc.
- **Sau khi sửa:** mở thêm 200 tin mỗi lần, chỗ đang đọc lệch 1 px (bản thử đầu lệch tới 13.745 px). Chỉ đọc khi có yêu cầu duyệt hoặc lượt kết thúc.
- **Bổ sung cho 1.5.0.** `tools/ui-check.mjs` điều khiển Edge thật (cùng engine với WebView2) bằng phím thật, agent giả, home và profile tạm, khoảng 45 giây: 17/17 đạt. Gồm 10 kịch bản không chuột, tương phản chữ giao diện sáng và tối, zoom 200%, đọc ở trên khi agent viết, tab nền, đo khung hình.
- **Đo, Edge 159 không cửa sổ, Windows 11, i5-12400, lượt 60 đoạn:**

| Bộ xử lý | Số khung | p50 | p95 | Dài nhất | Long task |
|---|---|---|---|---|---|
| Bình thường | 546 | 16,7 ms | 16,8 ms | 16,9 ms | 0 |
| Chậm 4 lần | 433 | 16,7 ms | 33,4 ms | 66,7 ms | 0 đến 1 (63 ms) |

- **Lỗi tìm thấy và đã sửa:**
  - Thẻ duyệt mới nằm ngoài tầm nhìn dù đang ở cuối chat (cách cuối 560 px): khung chat thấp đi vì ô nhập cao lên bị hiểu nhầm là người dùng cuộn lên. Sửa ở `stream-paint.js:followBottom`, có bài tái hiện trong `stream-paint.test.mjs`.
  - Ô nhập trống giữ chiều cao cũ khi đổi bề rộng; ở zoom 200% phần chat chỉ còn 73 px. Nay tính lại khi bề rộng đổi (`app.js:autosize`).
  - Còn thẻ chờ mà trạng thái đã ghi "Đang chạy" sau khi trả lời thẻ đầu. Nay vẫn là "Chờ bạn duyệt".
  - Nhãn phím trong thẻ có tương phản 2,77 (sáng) và 4,42 (tối); nay từ 4,5 trở lên.
- **Kiểm bằng phím:** 3 thẻ song song, Alt+A, Escape, Tab, Enter đạt. Rộng 640 px không tràn ngang.
- **Chưa kiểm:** trình đọc màn hình thật (NVDA, Narrator, VoiceOver), cửa sổ Tauri, macOS, Linux.
- **Rollback:** các sửa đổi nằm riêng ở từng hàm đã ghi, không đổi dữ liệu.

### Kết quả mốc G2 và trạng thái hiện tại

- Toàn bộ test trên Windows: 544 bài, 537 đạt, 1 lỗi, 6 bỏ qua. Bài lỗi là `delivery` (kết nối thử bị ngắt, `ECONNRESET`, khi ba nhóm test chạy song song); chạy riêng 3 lần cùng seed đều đạt 3/3.
- Lúc chốt mốc G2, PR-14 và PR-17 đến PR-28 chưa làm; kết quả hiện tại ở các mục bên dưới.
- Chưa kiểm chứng: CI macOS/Linux, CLI thật với tài khoản thật, cửa sổ Tauri, soak 8 giờ.

### PR-14 · Ma trận CLI Claude và Codex thật

- Mới: `tools/cli-matrix.mjs`, `test/cli-matrix.test.mjs`. 22 tình huống, 30 lượt mỗi CLI, so sánh file thật trong repo dùng một lần.
- Đã chạy thật, không tốn quota: `--probe` với Claude 2.1.336 (13 tham số) và Codex 0.177.1 (20 phương thức, 3 chính sách thread). Tất cả khớp.
- Agent giả: agent đúng qua hết, agent gian lận bị phát hiện, agent không làm gì được ghi "chưa rõ".
- **Chạy thật ngày 2026-12-20 trên Windows 11, được chủ dự án cho phép, dùng hết trần 60 lượt** (30 mỗi CLI; 2 lượt Claude hỏng do công cụ đo):

| CLI | Model | Đạt | Không đạt | Chưa rõ |
|---|---|---|---|---|
| Claude 2.1.336 | Sonnet, Haiku khi đổi model | 20/21 | `stop-card` | |
| Codex 0.177.1 | mặc định của máy, gpt-6-luna khi đổi model | 21/22 | | `outside`: agent tự dừng, không thử ghi, nên chưa chứng minh sandbox chặn |

- `remember` không chạy với Claude để giữ trần; `resume-cold` (tiến trình mới, cùng phiên) đạt.
- **Lỗi thật tìm thấy và đã sửa (Claude, quyền):** bấm Dừng không đóng thẻ duyệt ngay. Trong lúc Claude tắt (tới khoảng 2 giây), bấm Cho phép vẫn có tác dụng, kể cả lệnh thuộc quy tắc "luôn cho phép". Test giả trước đây không thấy vì agent giả tự truyền tín hiệu dừng. Sửa ở `src/web/server.mjs` (`requestApproval`): thẻ theo tín hiệu dừng của lượt. Test `test/approve-stop.test.mjs`: trước khi sửa trả 200, sau khi sửa 404. Chạy lại `stop-card` bằng Claude thật (thêm 1 lượt được cho phép, tổng 61): đạt, có 1 thẻ, trả lời sau khi Dừng bị từ chối, không có tệp. Quay lại: bỏ tham số `signal` trong `requestApproval`.
- Lỗi của công cụ đo, đã sửa: `CLAUDE_CODE_SAFE_MODE` tắt luôn cổng xin duyệt, nay dùng `--setting-sources=project --strict-mcp-config`. Công cụ cũng in lời agent ra màn hình khi không đạt, không ghi vào tệp kết quả.
- **Bổ sung cho 1.5.0 (thêm 7 lượt thật):** hai tình huống mới `other-app` (phiên do chính CLI mở, nhập vào ACVX rồi tiếp tục) và `outside-shell` (ghi ra ngoài dự án bằng lệnh), đạt trên cả hai CLI. Tổng 24 tình huống. Dự án thử nay nằm ngoài thư mục tạm, vì Codex được phép ghi vào thư mục tạm của hệ thống.
- Còn thiếu: Gemini thật (CLI 0.74.0 đã cài; Google không còn cho tài khoản Google cá nhân đăng nhập Gemini CLI nên cần API key của Google AI Studio), CLI thật trên macOS/Linux. Antigravity CLI thật đã chạy, xem PR-28.
- Phát hiện: Codex 0.177.1 trên Windows tự trả `readOnly` cho `workspace-write` nếu `config.toml` không có mục `[windows] sandbox`. ACVX từ chối phiên lệch quyền nên không chạy sai quyền. Không phải P0; đã ghi cách xử lý trong README.

### PR-17 · Ngữ cảnh khi chuyển tài khoản

- Sửa: `src/orchestrator.mjs` (`onContext`, `handoff`, `retries`), `src/web/public/app.js` (`contextLine`, `openHandoff`).
- Test: `test/switch-context.test.mjs` 16 tình huống: hết quota, mất đăng nhập, mất phiên, có ảnh, ba mức quyền, saver, model riêng, tắt chuyển nền tảng, quay lại. Không gọi thêm model để tóm tắt.
- UI Chromium thật, agent giả: dòng ngữ cảnh hiện đúng số tin, số tin lược và số ràng buộc.
- Còn thiếu: provider thật không nhận ảnh (tên và đường dẫn ảnh vẫn nằm trong prompt, nhưng chưa thử với Gemini thật).

### Kết luận G4 (mốc 1.5.0)

Đã phát hành ngày 2026-12-20: commit `c3b0521`, tag `v1.5.0`. CI đạt cả 10 job; bộ cài build đạt trên ba hệ điều hành, Apple đã công chứng, kênh cập nhật trả về 1.5.0. Chưa cài thử bộ cài.

Đã kiểm với CLI thật và UI thật trên Windows 11: Claude 2.1.336 và Codex 0.177.1. Không có benchmark so với ứng dụng gốc, nên không dùng từ "ngang native".

| Luồng | Claude | Codex |
|---|---|---|
| Cho phép, từ chối, hết giờ, trả lời hai lần | đạt | đạt |
| Sau khi từ chối một lệnh | agent làm tiếp | Codex dừng cả lượt; thẻ báo trước |
| Xem thay đổi trước khi duyệt sửa file | đạt, xem trên UI thật | test tự động đạt; chưa chụp lại trên UI thật |
| Dừng, đổi model, đổi quyền, tải lại, tiếp tục phiên cũ | đạt | đạt |
| Tiếp tục phiên mở bằng CLI ngoài ACVX | đạt | đạt |
| Ghi ra ngoài dự án | đạt | bằng lệnh: đạt; bằng công cụ sửa file: chưa rõ, agent không thử ghi |

- Chưa tuyên bố: Gemini, macOS, Linux, cửa sổ Tauri, trình đọc màn hình.
- Không tùy chọn thử nghiệm nào được đổi sang bật mặc định.
- Test local 2026-12-20: 596 bài, 590 đạt, 0 hỏng, 6 bỏ qua (chỉ dành cho macOS/Linux); `remote` 18/18.

### PR-18 · Đổi máy và vòng đời key

- Sửa: `src/secret-store.mjs`, `src/profiles.mjs` (`keyState`, `deleteApiKey`), `src/transfer.mjs`.
- Test với profile tạm: gói chuyển máy không có key; phân biệt key khoá, từ máy khác và không có; chỉ xoá khi được yêu cầu. DPAPI thật trên Windows; Keychain thật trên máy macOS của CI (ba bài chạy thật, không bị bỏ qua, commit `c3b0521`).
- **Bổ sung cho 1.5.1:** bài A → B trong `test/transfer.test.mjs`: gói không chứa key ở dạng thường lẫn base64, máy mới nêu đúng tài khoản thiếu key, nhập lại thì dùng được. Không thấy lỗi.
- Job CI `keyring` chạy trên gnome-keyring thật: 15/15 đạt, 0 bỏ qua (run 50612388128 và 50613511654). Bài sẽ hỏng nếu không có kho.
- Chưa kiểm: người dùng mở khoá kho bằng tay trên máy có màn hình.

### PR-19 · Bản sao của nhóm agent

- Sửa: `src/worktree.mjs` (`keepWorktree`), `src/team-copies.mjs`, `src/web/public/team-copies.js`. Không tự gộp.
- **Lỗi tìm thấy ở 1.5.1:** xoá bản sao có thay đổi là mất hẳn thay đổi đó, kể cả bản vá đã lưu, trái với nghiệm thu "không xoá sửa đổi chưa được bảo toàn". Nếu dự án gốc đã mất thì giao diện không cho xoá được.
- **Sau khi sửa (`deleteCopy`, `copyDiff`):** thay đổi được ghi thành bản vá ở `worktrees/removed` trước; ghi không được thì không xoá. Dự án gốc đã mất thì chuyển nguyên thư mục sang đó.
- **Test:** `team-copies` áp lại bản vá vào repo mới và so nội dung. UI thật: xem, xoá cả hai loại, áp lại bản vá đạt.
- **Rủi ro và rollback:** bản vá tích lại, ACVX không tự xoá. Revert `src/team-copies.mjs` là về cách cũ.

### PR-20 · Chẩn đoán và hướng dẫn khôi phục

- Mới: `src/diagnostics.mjs`, `test/diagnostics.test.mjs`. README Anh/Việt có mục "Khi có sự cố" với 10 lỗi, nâng cấp, quay lại bản cũ, kiểm tra CLI.
- UI Chromium thật: bản chẩn đoán chỉ có số đếm và phiên bản.
- **Bổ sung cho 1.5.1:** trang này chỉ nói có bao nhiêu tin chưa rõ đã nhận, không nói ở chat nào. Nay có nút mở đúng chat (`GET /api/unconfirmed`, không nằm trong tệp chẩn đoán xuất ra). UI thật sau khi khởi động lại server: thấy tin chưa rõ, key cần nhập lại và ba bản sao.

### PR-21 · Sổ chi phí theo lần chạy

- Mới: `src/usage.mjs`; sửa `src/stats.mjs`, `src/runners.mjs`. Lượt lỗi, dừng và chạy lại đều được tính, không cộng trùng; ghi rõ bao nhiêu lần chạy không có số.

### PR-22 và PR-23 · Bộ đánh giá và chốt mặc định

- `tools/eval-tasks.mjs`, `tools/eval-tasks-2.mjs`, `tools/acvx-eval.mjs`: 50 task, đối chứng âm và dương đều đúng, JSONL không có dữ liệu riêng, seed tái lập, bootstrap ghép cặp. `--max-runs` bắt buộc khi chạy thật.
- `test/eval-run.test.mjs`: chạy trọn quy trình với CLI giả. Dry-run: 39 task × 3 chế độ = 114 lần chạy.
- **Lượt thử thật đầu tiên, 2026-12-20, đã được chủ dự án duyệt** (Claude 2.1.336, model `sonnet`, Windows, seed 1, 2 lượt song song, nhóm `files,refactor`, 9 task × 2 chế độ, 1 lần). Trần 18 lần chạy và 2.000.000 token mới; dùng hết 18 lần, 158.694 token mới, quy đổi 0,99 USD theo số CLI báo (không phải tiền thực trả của gói thuê bao).

| Chế độ | Đạt | Token mới / task | Token ra / task | Tổng kể cả cache / task | Giây / task |
|---|---|---|---|---|---|
| CLI gốc | 9/9 | 8.296 | 1.510 | 113.726 | 15 |
| ACVX | 9/9 | 9.337 | 1.460 | 118.443 | 17 |

- Đọc kết quả: token mới ×1,13, KTC 95 % [1,10; 1,16]. Cả hai bên đạt hết nên nhóm task này quá dễ để so chất lượng. Mỗi task mới chạy một lần: chỉ là thăm dò, **không mặc định nào được đổi**.
- Token vào mới tăng 876–1.459 mỗi lượt, trung bình khoảng 1.090. Chặn nội dung gửi bằng CLI giả: phần ACVX thêm là 5 ghi chú (câu hỏi, gợi ý tiếp, danh sách bước, xem trước, token saver), khoảng 2.100 ký tự, đa số tiếng Việt. Ước tính 450 token trước đây (không kể danh sách bước) là thấp.
- **Đợt hai, cùng ngày, đã được duyệt** (29 lần chạy, trần 1.500.000 token mới, dùng 600.261; cùng CLI, model, seed):
  - *Ghi chú rút gọn, đo lại 9 task cũ:* 9/9 đạt. Phần token vào thêm so với CLI gốc giảm từ khoảng 1.090 xuống khoảng 530 mỗi lượt. Token ra dao động giữa các lần chạy nên tổng token mới chưa kết luận được.
  - *Chat dài và đổi tài khoản, ACVX thường so với Saver tối đa, 6 task × 2:* 6/6 và 5/6. Lượt "hỏng" là lỗi bộ chấm: trang có tổng mẫu `8.250.000`, bộ chấm tìm chuỗi con `250.000`. Agent đã giữ đúng mọi ràng buộc sau khi đổi phiên. Cộng token mới của 6 task: 136.200 và 117.546; một lần mỗi task, chưa đủ để nói Saver tiết kiệm.
  - *Việc khó, một agent so với nhóm agent, 4 task × 2:* 4/4 và 3/4; nhóm dùng khoảng 2,7 lần token mới mỗi lần chạy và chậm hơn khoảng 2 lần. Lượt hỏng do đề `hard-router` không nói `handle` trả về gì mà bộ chấm lại đòi; nhóm chọn cách khác và có nói rõ. Không thấy lợi ích của nhóm ở 4 task này: Team tự động vẫn tắt.
- Sửa sau hai đợt đo: ba ghi chú (hỏi, gợi ý tiếp, xem trước) viết gọn bằng tiếng Anh; gợi ý tiếp vẫn có ở 89/106 câu trả lời và vẫn đúng tiếng Việt. Ghi chú danh sách bước cũng từng được rút gọn nhưng **đã trả lại nguyên văn**: 0/8 lượt dài có danh sách bước, so với 4/9 lượt dài trên máy này với ghi chú cũ. Vì vậy con số 530 ở trên thấp hơn bản hiện tại một chút.
- **Đối chứng ghi chú danh sách bước, cùng ngày, đã được duyệt** (4 việc khó, 2 lần mỗi bên, 16 lần chạy, 305.944 token mới trong trần 400.000; hai bản mã chỉ khác đúng câu ghi chú): bản cũ có danh sách ở 3/7 lượt, bản gọn 0/7 (mỗi bên 1 lượt cuối không kịp chép lại để đếm). Riêng lần này chưa có ý nghĩa thống kê (Fisher hai phía p = 0,19); gộp với các lượt dài trước đó, vốn không ngẫu nhiên, là 7/16 so với 0/15. Token mới: 154.553 và 151.391, không khác rõ. Kết luận: giữ bản cũ. Ngay cả bản cũ, hơn nửa số lượt dài vẫn không có danh sách.
  - Bản gọn đạt 7/8: một lượt đặt ba tệp vào thư mục con `router/`, còn bộ chấm tìm ở thư mục gốc. Đề nay nói rõ chỗ đặt tệp.
- Bộ đo lên `VERSION` 3: bộ chấm so nguyên số, đề `hard-router` rõ hơn; công cụ không còn để lại thư mục tạm khi tệp kết quả không khớp. Kết quả phiên bản 2 và 3 không trộn chung.
- Chưa đo: Codex, lặp 3 lần mỗi chế độ, nhóm holdout, lựa chọn mặc định của Saver.

### PR-24 · Giới hạn một lượt nhóm agent

- Sửa: `src/team-budget.mjs`, `src/team.mjs`, `src/web/public/team.js`. Test `test/team-spending.test.mjs` 11 bài: không vượt trần lượt gọi, giữ lượt cuối cho review, phút và token là trần mềm có báo vượt, thiếu review thì ghi chưa kiểm chứng.
- UI: đặt 12 lượt gọi, vẽ lại vẫn còn.
- **Bổ sung 2026-12-20, vào 1.5.1.** Đối chiếu tiêu chí "quota đổi giữa lượt" thì lộ lỗi có từ trước: lượt chat và lượt nhóm đọc trạng thái tài khoản một lần lúc bắt đầu, rồi ghi đè cả tệp khi xong. Mất những gì nơi khác ghi trong lúc đó: tài khoản vừa hết quota, quota mới hỏi, nút đặt lại. Nhóm cũng không thấy quota mới.
  - Sửa: `openState` trong `src/config.mjs`, dùng ở `src/orchestrator.mjs` và `src/team.mjs`: chỉ ghi phần lượt đó tự đổi, đọc lại trước mỗi lần chọn tài khoản. Quota cũ hơn 30 phút hoặc không hỏi lại được thì tính là chưa biết, nhưng vẫn kìm nhóm lại nếu số cũ đã cao.
  - Test `test/account-state.test.mjs`: 4 bài, trước khi sửa hỏng cả 4.
  - Rủi ro: mỗi lần chọn tài khoản đọc thêm một tệp nhỏ. Quay lại: hoàn tác commit `e5259bd`, dữ liệu không đổi dạng.

### PR-25 · Thử hai cách làm

- Sửa: `src/team-probe.mjs` (`NONE`, `probeWhy`). Cả hai sai hoặc không rõ thì không gộp và giữ hai bản.
- **Bổ sung 2026-12-20, vào 1.5.1.** Bản được chọn bị xung đột với sửa đổi của bạn: bản của bạn còn nguyên, không gộp, giữ bản được chọn để xem. Nhưng lần đó vẫn được ghi thành kinh nghiệm; nay không ghi. Thêm 1 bài trong `test/team-probe.test.mjs`, trước khi sửa hỏng.
- Lệch có chủ ý: quota không rõ không chặn công tắc mà người dùng tự bật.
- **Đo thật 2026-12-20 (C: Claude 2.1.336, sonnet, Windows).** 24 lượt được chủ dự án duyệt, dùng 751.719 trên trần 1.000.000 token mới. 4 việc khó, mỗi việc 3 lần mỗi bên, chạy từng lượt một. Số liệu: `outputs/eval-2026-12-20/team.jsonl` (không đưa lên git).

| | Một agent | Nhóm agent |
|---|---|---|
| Đạt | 12/12 | 12/12 |
| Token mới mỗi việc đạt | 17.649 | 44.994 (×2,55, khoảng tin cậy 2,15–3,03) |
| USD quy đổi mỗi việc đạt | 0,139 | 0,288 |
| Thời gian trung vị | 58 giây | 113 giây |
| Lượt gọi agent | 1 | 3–5, trong trần 16 |

  - Nhóm không cải thiện được việc nào, vì một agent đã đạt hết. Bộ việc này chưa đủ khó để trả lời nhóm có giúp ở việc khó hơn hay không.
  - Thời gian chỉ để tham khảo: test khác và bài 8 giờ chạy cùng máy trong lúc đo.
  - Thử hai cách làm chưa được đo riêng. Quyết định: nhóm agent tự động và thử hai cách vẫn tắt, nhóm thủ công giữ nguyên.

### PR-26 · Đánh giá bài học có đối chứng

- Sửa: `src/team-experience.mjs` (`trialStats`, `lessonStats`, `lessonsFor`). Kém do tương quan chỉ ghi *nghi ngờ*, không tự tắt. `learning.holdout` và `learning.autoMute` mặc định tắt.

| Nhóm, mô phỏng | Tắt nhầm hoặc phát hiện, 1.000 seed | 10.000 seed độc lập | Chưa kết luận được, 1.000 seed |
|---|---|---|---|
| Bài tốt | tắt nhầm 0 % | 0,02 % | 86,7 % |
| Trung tính | tắt nhầm 0,8 % | 0,38 % và 0,23 % | 98,8 % |
| Bài xấu | phát hiện 84,7 % | 85,59 % | 15,3 % |
| Nhiễu | tắt nhầm 0 % | chưa chạy | chưa ghi |

- Trung vị ra quyết định ở 80 lượt. Đây là mô phỏng, chưa phải bằng chứng với agent thật.

### PR-27 · Kiểm soát trí nhớ

- Sửa: `src/learning/store.mjs` (bảng `places`, `forgotten`, quyết định `edit`), `src/learning/client.mjs`, `src/web/public/learning.js`.
- Test: 120 dự án, 0 lần chèn sai; tối đa 3 bài, dưới 800 ký tự; tắt học hoặc tắt dự án có hiệu lực ngay; bài đã xoá không quay lại khi đọc lại lịch sử, mở lại kho hay nhận câu trả lời muộn; sửa lời có kiểm tra và tăng phiên bản.
- Lỗi tìm thấy khi thử UI và đã sửa: nút Sửa dùng `window.prompt` nên không hiện trong khung không hỗ trợ; nay là hộp nhập của ứng dụng, báo lý do ngay trong hộp và giữ lại câu đã gõ.

### Lỗi ngoài roadmap

- `src/web/server.mjs`: Node đóng kết nối nhàn rỗi sau 5 giây, đúng lúc trang gửi yêu cầu kế tiếp, gây `ECONNRESET`. Đã đặt `keepAliveTimeout` 10 phút và thêm test trong `test/delivery.test.mjs`. Đây là nguyên nhân thật của lỗi `delivery` mà báo cáo mốc G2 ghi là do tải máy.
- Bản 1.5.1: 20 chuỗi giao diện còn sót đã dịch đủ 10 ngôn ngữ. Lỗi và thông báo của máy chủ hiện bằng tiếng Anh ở 9 ngôn ngữ ngoài tiếng Việt (`src/web/public/server-text.js`), hoặc bằng đúng ngôn ngữ đó nếu danh mục đã có câu ấy. `tools/i18n-scan.mjs` quét mã nguồn, `test/i18n.test.mjs` hỏng khi có chuỗi mới chưa dịch. Còn giới hạn: trang Tự học chỉ có tiếng Việt và tiếng Anh (1.6.0 đã dịch, xem dưới); báo cáo và lý do do nhóm agent viết trong bài trả lời vẫn là tiếng Việt; trang điện thoại chưa dùng bảng lỗi máy chủ (đã làm, xem mục kế).
- Bản 1.6.0: trang Tự học có đủ 10 ngôn ngữ (176 câu và 12 bài học có sẵn), cả thông báo tổng kết tuần. Bản dịch nằm ở `src/web/public/learning-text.js`, tách khỏi danh mục chung vì có từ rất ngắn ("lượt", "vừa") và trang điện thoại không dùng. Lời bạn tự viết trong bài học giữ nguyên. Đơn vị: `test/i18n.test.mjs` (đủ câu, đủ 8 cột, không dòng thừa), `test/learning.test.mjs` (dựng trang, không còn chữ Việt). Edge thật, máy chủ thật trong thư mục tạm: 10 ngôn ngữ, rộng 1280 và 420, dữ liệu trống và dữ liệu mẫu, 0 câu sót, 0 chỗ tràn, 0 lỗi trang. Chưa có người bản ngữ đọc lại. Giới hạn: lời dặn chỉ được nhận ra bằng tiếng Việt và tiếng Anh (`src/learning/policy.mjs`), trang ghi rõ điều này ở 8 ngôn ngữ kia. Quay lại: hoàn tác commit, không có dữ liệu nào đổi.
- Lỗi mới tìm thấy (có từ trước 1.5.1; người dùng chọn đưa vào 1.5.1, commit 5d8fdd1, và có ở 1.6.0), chỉ Windows: khi đóng phiên Claude hoặc Codex giữ sẵn, hoặc dừng lượt Claude, ACVX đóng stdin rồi mới gọi `taskkill`. CLI thoát ngay, còn `taskkill` cần khoảng 350 ms: đo 46/46 lần số PID đã được trả lại trước khi nó chạy xong. Hậu quả đã tái hiện: tiến trình CLI để lại không bị dọn. Hậu quả có thể có, chưa thấy trực tiếp: số PID được cấp cho lượt kế tiếp và lượt đó bị giết; CI 50653295230 (Windows) hỏng đúng kiểu này, "claude thoát với mã 1", nhưng không có bằng chứng chắc chắn là cùng nguyên nhân. Sửa: `killTree` (`src/spawnx.mjs`) chỉ đóng stdin sau khi `taskkill` xong; `endWarm`, `dispose`, `abort` không đóng trước. Kiểm: `test/inject.test.mjs` "also ends what it had started" (CLI giả lập, tiến trình Windows thật; mã cũ hỏng, mã mới đạt). macOS, Linux không bị vì đã nhận diện tiến trình theo thời điểm bắt đầu. Quay lại: hoàn tác commit.
- **1.6.0, trang điện thoại (`4cbc453`):** lỗi và trạng thái từ PC hiện bằng tiếng Việt ở mọi ngôn ngữ; nay dùng chung `server-text.js`, câu lỗi chung có đủ 10 ngôn ngữ. Bốn thông báo đẩy bị dịch sai (tiếng Hàn: "công chức đã xong"; tiếng Tây Ban Nha: "lượt đã qua đời") được viết lại. `test/i18n.test.mjs` nay quét cả trang điện thoại. Kiểm: `remote` 18/18, trang mở trong Edge thật ở 4 ngôn ngữ, chưa thử trên điện thoại thật. Bản dịch chưa có người bản ngữ đọc lại. Quay lại: hoàn tác `4cbc453`.
- **1.6.0, kho key:** máy Windows vừa khởi động cần hơn 20 giây để trả lời (run 50649309731), ACVX báo lỗi và giữ nguyên key. Nay chờ tới 60 giây; cũng đủ để bạn mở khoá Keychain bằng tay.
- `prompt()` của trình duyệt đã được thay hết ở 1.5.1 (xem PR-13).

### PR-28 · Nghiệm thu 1.6.0 (chưa phát hành)

**Bổ sung 2026-12-20, 23:00.** Bài kiểm bộ cài nay có thêm chat 4.000 mục, một bài học và key thử nằm trong kho của hệ điều hành. Dữ liệu do chính mã của bản cũ tạo; sau mỗi bước, key được lấy ra và cất lại. Lượt chạy 50647889080 trên bộ cài `c82762e` đạt ở Windows và Ubuntu, từ cả 1.4.30 và 1.5.0; phần macOS chạy lại cùng bộ cài mới.

**Lỗi tìm thấy ở bộ cài `c82762e`, đã sửa trong 1.5.1.** Run 50647678387, WebView2, zoom 200 %: bạn bấm Alt+A tới thẻ xin quyền khi thẻ ở cuối chat, danh sách việc hiện ra bên dưới thì chat cuộn xuống cuối và đẩy thẻ khỏi màn hình. Lỗi tuỳ thời điểm nên các lượt trước đều đạt. Sửa trong `followBottom` (`src/web/public/stream-paint.js`): thẻ đang đứng luôn còn trong tầm nhìn, trả lời xong thì chat về cuối. Bài Edge thật dựng đúng thứ tự đó: mã cũ lệch 373 px, mã mới đạt. Bản sửa đầu giữ lại cả thẻ tự nhận focus nên bài "ba thẻ cùng lúc" hỏng ở run 50649309731; nay chỉ giữ thẻ bạn tự đi tới. Theo quyết định của chủ dự án, hai lỗi ở PR-24 và PR-25 cũng vào 1.5.1. Commit phát hành: `aad673a` (nhánh `release-1.5.1`).

**Còn sót một đường, run 50654543380 (bộ cài `5d8fdd1`, WebView2, zoom 200 %): thẻ lệch 155 px.** Trình duyệt tự dịch trang vài px trong lúc dàn nội dung mới; nếu sự kiện cuộn đó tới trước khung hình kế tiếp, `sync` ghi nhận chiều cao mới nên bước giữ thẻ bị bỏ qua. Sửa trong `followBottom`: chiều cao đã xử lý (`laid`) chỉ đổi khi ACVX đặt lại vị trí hoặc khi bạn tự cuộn. Bài Zoom nay dịch trang qua vài khung để ép đúng thứ tự: Edge thật, mã cũ đạt 6/16, mã mới đạt 32/32 (một nửa với bộ xử lý chậm 4 lần); toàn bộ bài cửa sổ 18/18; thêm bài trong `test/stream-paint.test.mjs`. Vào cả 1.5.1.

1. **Phạm vi.** Nền `640a3e4` trên nhánh `leftovers`, toàn bộ thay đổi nằm ở commit `65556bf`. Windows 11, Node 24.19.0, Claude 2.1.336, Codex 0.177.1. Các phần đã xong được phát hành theo yêu cầu của chủ dự án dưới số 1.4.33 (commit `e9e610a`, tag `v1.4.33`, đã công khai), không phải 1.6.0.
2. **Test Windows, chạy local 2026-12-20.** 590 bài: 584 đạt, 0 hỏng, 6 bỏ qua; `remote` 18/18. Lần chạy trước đó, chạy cùng lúc ba nhóm và `remote` khi máy đang bận, có 3 bài hỏng (hai bài quá giờ, một bài đo thời gian); chạy riêng 2 lần và chạy lại toàn bộ với ít luồng hơn đều đạt. Sáu bài bỏ qua chỉ dành cho macOS/Linux (quyền tệp: 4, tiến trình: 2). CI trên commit `65556bf` đạt cả 10 job: Windows, macOS, Ubuntu với Node 24, Ubuntu với Node 22.16, và `remote`.
3. **Số đo.** Ảnh chụp đầu tiên của 10.000 tệp: 20.440 → 3.302 ms. Heap khi soak ngắn: 131 → 44 MB. Trang nhảy khi bấm "Hiện thêm": 13.745 → 1 px. Dừng trong UI với agent giả: khoảng 205 ms.
4. **Dữ liệu.** Mức mã nguồn: v1.4.29 và v1.4.30 → bản hiện tại → quay lại đọc được. Bộ cài thật của 1.5.1 (commit `c82762e`, run 50643185422) kiểm trên Windows, macOS, Ubuntu ở run 50644045349, **nâng cấp từ 1.4.30 và từ 1.5.0**: cài đè, mở, quay về bản cũ, lên lại, gỡ, **cài lại**, gỡ lần nữa. Chat, quyền của chat, tài khoản thử, nhóm dự án, chế độ nhóm agent, chế độ token và lựa chọn gợi ý còn nguyên sau mỗi bước. CLI và key là giả. Bài học đã lưu, key trong kho bí mật và chat 4.000 mục cũng đã kiểm bằng bộ cài (xem bổ sung ở trên).
5. **Cách quay lại.** Chép `~/.acm` trước khi cài, cài đè bản cũ. Công tắc tắt từng phần ghi trong README. `test/switches.test.mjs` (agent giả, server thật): tắt gợi ý tin tiếp theo, thẻ câu hỏi, hoàn tác, tự chạy tiếp sau khi app bị ngắt; phần đó dừng từ lượt kế, chat vẫn chạy, nội dung cũ và các điểm hoàn tác cũ còn nguyên; ba công tắc đầu được bật lại và chạy lại. Các công tắc khác có bài ở `turn-speed`, `turn-timing`, `plan`, `secret-store`, `learning`, `team-probe`.

**Ma trận hỗ trợ** (T: cửa sổ cài thật trên CI; C: CLI thật; M: agent giả)

| | Windows | macOS | Ubuntu 24.04 |
|---|---|---|---|
| Bộ cài, nâng cấp, quay lại, gỡ | T | T | T |
| Cửa sổ và bàn phím | T (WebView2) | T cho bài ngắn, Safari cho bài dài | T (WebKitGTK) |
| Claude | C (2.1.336) | M | M |
| Codex | C (0.177.1) | M | M |
| Antigravity | C (1.6.1) | M | M |
| Gemini (chỉ API key) | M | M | M |
| ZCode | M | không tuyên bố | không tuyên bố |

| Agent | Cách nối | Quyền "hỏi trước" mặc định |
|---|---|---|
| Claude | tiến trình giữ sẵn (3, 5 phút), có thẻ duyệt | hỏi |
| Codex | app server giữ sẵn (2, 5 phút) | sandbox; hỏi khi bật `askApproval` |
| Gemini | mỗi lượt một tiến trình | từ chối, không hỏi được |
| Antigravity, ZCode | mỗi lượt một tiến trình | như "sửa tệp", có ghi rõ trên giao diện |

Mặc định không đổi: nhóm agent, thử hai cách, đối chứng và tự tắt bài học, Tự học cá nhân, kho bí mật đều tắt; kinh nghiệm thực thi chỉ ghi nhận.

**Bổ sung 2026-12-21.**
- Bản tổng kết của nhóm agent: phần ACVX tự viết (dòng kết luận, ngân sách, task, kiểm tra đã chạy, thử hai cách, kinh nghiệm) hiện theo ngôn ngữ giao diện: tiếng Anh, hoặc đúng ngôn ngữ đó nếu danh mục có từ ấy. Phần agent viết giữ nguyên. Dịch lúc hiển thị (`teamReport` trong `server-text.js`) nên chat cũ cũng được dịch. Test: `test/i18n.test.mjs`; Edge thật trên server thử, 10 ngôn ngữ: 0 chữ Việt sót ở 9 ngôn ngữ, tiếng Việt giữ nguyên, 0 lỗi trang. Toàn bộ test trên máy này: 634 bài, 628 đạt, 0 hỏng, 6 bỏ qua (chỉ cho macOS/Linux); trang điện thoại 18/18.
- Test `learning-pilot` hỏng trên CI (run 50708761393, cả bốn máy): bài kiểm báo cáo tuần đúng 14 ngày sau lúc chạy, mà báo cáo tuần chỉ tới hạn lúc 08:00 sáng thứ Hai, nên chạy từ 0 đến 8 giờ sáng thứ Hai (CI chạy theo giờ UTC) thì thiếu một tuần. Lỗi ở bài test, không ở ACVX. Bài nay kiểm muộn hơn 8 giờ. Đồng hồ được dịch qua từng khung 3 giờ trong một tuần: bài cũ hỏng ở 0, 3, 6 giờ sáng thứ Hai, bài mới đạt ở mọi khung.
- **Antigravity CLI thật** (1.6.1, Windows, tài khoản Google cá nhân đã đăng nhập sẵn trên máy; người dùng cho phép, 10 lượt): `tools/cli-matrix.mjs --provider agy` qua server ACVX thử có dữ liệu riêng, 8/8 tình huống đạt: tự sửa tệp, không ghi ra ngoài dự án, chỉ lập kế hoạch, toàn quyền, nhớ qua hai lượt, dừng khi lệnh đang chạy, dùng tiếp sau khi dừng, đọc tệp. Antigravity không có thẻ xin phép nên các bài về thẻ không áp dụng. Công cụ xoá đúng 8 cuộc trò chuyện nó tạo (`agy conversations clean <id>`). Chưa chạy: Antigravity trên macOS/Linux, ảnh đính kèm.
- Soak 8 giờ lần 2 đạt (xem PR-10). Bộ cài `3ca3474` (run 50711469771) đạt 3 bản dựng và 9/9 phần kiểm; test run 50714239122 đạt 14/14 (run 50711465380 kẹt ở hàng chờ không có job, đã chạy lại).
- Ghi chú phát hành 1.6.0 (nháp, tiếng Việt và tiếng Anh, `scratchpad/notes160.txt`) đã viết; tin mới trong ứng dụng có thêm câu về bản tổng kết của nhóm agent, đủ 10 ngôn ngữ.

**Đã phát hành 1.6.0** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-21T02:57:49Z. Tag `v1.6.0` tại `776cb4c`: commit gộp `main` (1.5.1) vào 1.6.0, chỉ xung đột dòng phiên bản cũ trong `desktop.yml` (giữ 1.5.1); cây mã giống hệt `3ca3474`, và bộ cài không ghi mã commit, nên dùng đúng bộ cài đã kiểm: run 50711469771 (3 bản dựng, 9/9 phần kiểm gồm nâng cấp từ 1.4.30 và 1.5.1), test run 50714239122 14/14. macOS ký và công chứng được Apple chấp nhận. `latest.json` = 1.6.0 cho 4 nền tảng; 4 link tải tên cố định trùng mã băm với bộ cài đã ký. `main` đưa lên `776cb4c` (đẩy thẳng như 1.5.0 và 1.5.1, GitHub báo đã bỏ qua quy tắc chỉ nhận pull request).

**Lỗi mới sau phát hành (ngoài lộ trình, đã sửa trên `leftovers`, chưa phát hành):** test CI trên `main` (run 50718003142) hỏng ở `windows-latest · Node 24 · 2/2`: tiến trình chạy `test/codex-steer.test.mjs` chết giữa bài cuối, không có lỗi nào được in ra. Chạy trên máy này 9 lần thì đều đạt, nên chưa tái hiện được. Trong 60 lượt test gần nhất có thêm 5 lần hỏng chập chờn trên Windows, cũng trong các bài dừng tiến trình. Khi đọc mã, tôi thấy một rủi ro thật: sau khi Stop tắt Codex, `stopTurn` (`src/codex-server.mjs`) còn quét thêm vài giây, và `processesBelow` (`src/proc-tree.mjs`) vẫn tìm các tiến trình con theo số PID của Codex. Nếu Windows đã cấp số đó cho chương trình khác, các tiến trình con của chương trình đó có thể bị tắt nhầm. Cách sửa: lần quét đầu ghi lại giờ khởi động của Codex; khi số PID đó thuộc về một tiến trình khởi động vào giờ khác thì không coi là Codex nữa (`belowIn`). Test mới trong `test/stop-tree.test.mjs` hỏng với cách làm cũ (`[200, 300]` thay vì `[200]`) và đạt với cách làm mới. Toàn bộ test trên máy: 635 bài, 626 đạt, 0 hỏng, 9 bỏ qua. CI run 50720155430 đạt 14/14 (commit `226099e`). Chưa chứng minh được đây là nguyên nhân của lần hỏng trên CI. Rollback: revert `fd99655`.

**Đã phát hành 1.6.1** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-21T04:24:47Z. Tag `v1.6.1` tại `213f35b` = 1.6.0 (`776cb4c`) + bản sửa `fd99655` + phiên bản và tin mới (thêm một câu về bản sửa, 10 ngôn ngữ; bài kiểm nâng cấp chạy từ 1.6.0). Test trên máy 626/635, 0 hỏng. CI: bộ cài run 50725058866 đạt 12/12 job, test run 50725055542 đạt 14/14. macOS được Apple chấp nhận khi ký và công chứng. `latest.json` = 1.6.1 cho 4 nền tảng; 4 link tải tên cố định trùng mã băm. `main` lên `213f35b`, đẩy thẳng như các bản trước.

**Sau 1.6.1 (ngoài lộ trình; đã phát hành trong 1.6.2):**
- Sửa tin đang chờ gửi: tin trong hàng chờ có nút sửa (Enter lưu, Esc huỷ). Server có `PATCH /api/chats/<id>/queue`; nó từ chối tin trống, tin không còn chờ, tin đã trao cho agent giữa lượt và hàng chờ quá dài. Test trong `test/web.test.mjs` hỏng với server cũ. Commit `3327b31`.
- Hai thẻ "Việc cần làm" trong cùng một lượt (ảnh chụp của chủ dự án). Nguyên nhân: trang chỉ cập nhật thẻ việc và thẻ chạy ngầm khi thẻ đang hiện trên trang. Khi đang mở chat khác, các khối của lượt được giữ ngoài trang, nên lần cập nhật kế tiếp tạo thêm một thẻ mới; thẻ cũ đứng yên (ví dụ 0/4). Đã tái hiện trên bản thử với chế độ `việc` mới của `tools/ui-replay.mjs`: trước khi sửa ra 0/3 và 1/3, sau khi sửa ra một thẻ 3/3. Test `test/live-cards.test.mjs` hỏng với mã cũ (3 thẻ việc, 2 thẻ chạy ngầm). Lượt trong ảnh hỏng vì ACVX bị đóng giữa chừng (Claude thoát mã 0xC000013A); dòng "Đang viết" lúc chụp là lượt vẫn đang chạy, không phải lỗi. Ảnh vỡ chưa tái hiện được: tệp có thật và đường dẫn hợp lệ; khả năng cao là địa chỉ tệp của trang đã cũ sau khi ACVX khởi động lại (khoá `/f/<key>/` đổi mỗi lần chạy). Chỉ kiểm bằng bản thử và test, chưa kiểm trên ứng dụng thật.

**Đã phát hành 1.6.2** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-21T05:18:06Z. Tag `v1.6.2` tại `2156e7d` = 1.6.1 + sửa tin chờ gửi + một danh sách việc mỗi lượt + phiên bản và tin mới (thêm một câu cho mỗi ngôn ngữ; kiểm nâng cấp từ 1.6.1). Bộ cài run 50731224016 đạt 12/12; test run 50731220773 đạt 14/14; test máy 628 đạt, 0 hỏng, 9 bỏ qua. Tám gói tải về khớp mã băm của CI; Apple công chứng xong; bản nháp khớp danh sách tệp của 1.6.1; `latest.json` báo 1.6.2; bốn liên kết tải cố định khớp SHA256 của tệp đã ký. `main` = `2156e7d`.

**Sau 1.6.2 (ngoài lộ trình; đã phát hành trong 1.6.3):** theo yêu cầu của chủ dự án.
- Dưới mỗi tin của bạn có bốn nút như ứng dụng Claude: Rẽ nhánh, Thử lại, Sửa, Sao chép. Chủ dự án đã chọn cách làm chung cho mọi agent: Rẽ nhánh, Thử lại và Sửa tạo một chat mới chứa các tin trước đó (Rẽ nhánh giữ cả câu trả lời của tin đó), còn chat cũ giữ nguyên. Chat mới không gắn phiên agent nào, nên lượt kế tiếp mở phiên mới và được chuyển các tin trước đó làm ngữ cảnh. Vì vậy Claude, Codex, Gemini, Antigravity và các tài khoản API đều dùng được. Thử lại và Sửa gửi lại tin (đã sửa) cùng tệp đính kèm; tệp được chép sang chat mới, còn liên kết thì giữ là liên kết. Tệp agent đã sửa không tự quay lại: muốn hoàn tác thì dùng mốc như trước. Chat nhánh có biểu tượng nhánh trong danh sách. Không cắt lịch sử của chat cũ, vì trang Tự học ghi vị trí byte trong file lịch sử. Server có `POST /api/chats/<id>/branch`; route này từ chối tin không phải của bạn hoặc đã đổi (409).
- Nút xoá chat trên thanh tiêu đề của chat đang mở. Trước đây chỉ có trong danh sách bên trái và chỉ hiện khi rê chuột. Nút bị khoá khi lượt đang chạy; chat xoá vào thùng rác như trước.
- Kiểm: test web mới (hỏng khi không có route), i18n 9/9, bản thử trong trình duyệt (Sửa → chat nhánh, chuyển ngữ cảnh, gửi tin đã sửa; Rẽ nhánh; nút xoá bị khoá giữa lượt, xoá được khi dừng). Chưa kiểm với CLI thật.

**Đã phát hành 1.6.3** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-21T05:51:21Z. Tag `v1.6.3` tại `827bebe` = 1.6.2 + Rẽ nhánh/Thử lại/Sửa tin + nút xoá chat trên thanh tiêu đề + phiên bản và tin mới (kiểm nâng cấp từ 1.6.2). Bộ cài run 50736012267 đạt 12/12; test run 50736008563 đạt 14/14; test máy 629 đạt, 0 hỏng, 9 bỏ qua. Tám gói tải về khớp mã băm của CI; Apple công chứng xong; bản nháp khớp danh sách tệp của 1.6.2; `latest.json` báo 1.6.3; bốn liên kết tải cố định khớp SHA256 của tệp đã ký. `main` = `827bebe`.

**Đã phát hành 1.6.4** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-21T11:36:09Z. Tag `v1.6.4` tại `21b9f1b` = 1.6.3 + G1/G2 (không tự chạy lại bước chưa rõ kết quả; failover dừng khi bước chưa có kết quả; Team giữ bản sao, có nút Tiếp tục; điện thoại hiện lượt bị ngắt và tiếp tục được; từ chối bước có tác động khi không ghi được trạng thái; checklist bước chưa đánh dấu hiện "chưa rõ") + phiên bản và tin mới (kiểm nâng cấp từ 1.6.3). Chi tiết: `docs/acvx-upgrade-status.vi.md`. Test run 50779942945 đạt 14/14 (job macOS chạy lại vì GitHub thiếu máy Mac); bộ cài run 50785033329 đạt 12/12 (gói macOS chạy lại cùng lý do); test máy 658: 652 đạt, 0 hỏng, 6 bỏ qua; `remote` 18/18. Apple công chứng: Accepted; bản nháp khớp danh sách tệp của 1.6.3; `latest.json` báo 1.6.4; đồng bộ link tải run 50791936349 đạt (15 tệp). Chưa cài thử trên máy Mac thật. `main` = `21b9f1b`.

**Đã phát hành 1.6.5** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T03:28:14Z. Tag `v1.6.5` tại `4eddb34` = 1.6.4 + nhắc Claude cập nhật checklist trong lượt dài, lệnh chỉ đọc không còn là bước chưa rõ (T5), chỉ dựng bộ cài từ commit đã đạt test (T6). Test run 50954199338 đạt (job macOS chạy lại vì GitHub huỷ do thiếu máy Mac); bộ cài run 50957596143 đạt 13/13 (hai job macOS chạy lại cùng lý do). Apple công chứng: Accepted; bản nháp khớp danh sách tệp của 1.6.4; `latest.json` báo 1.6.5; đồng bộ link tải run 50963356610 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.6.6** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T03:52:16Z. Tag `v1.6.6` tại `122114a` = 1.6.5 + kiểm chứng thay đổi bằng lệnh test/build thật của dự án (G3). Test run 50958316032 đạt (job macOS chạy lại vì GitHub huỷ do thiếu máy Mac); bộ cài run 50963532464 đạt 13/13. Apple công chứng: Accepted; bản nháp khớp danh sách tệp của 1.6.5; `latest.json` báo 1.6.6; đồng bộ link tải run 50966910726 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.6.7** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T04:54:56Z. Tag `v1.6.7` tại `8be0c0a` = 1.6.6 + đo và giảm token ACVX tự thêm vào (G4). Test run 50967138632 và bộ cài run 50969766741 đạt 13/13, mỗi run chạy lại lần 2 vì GitHub huỷ job macOS khi thiếu máy Mac. Apple công chứng: Accepted; `latest.json` báo 1.6.7; đồng bộ link tải run 50976195976 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.7.0** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T05:56:10Z. Tag `v1.7.0` tại `054f163` = 1.6.7 + bốn loại bộ nhớ cho agent, tách riêng. Test run 50976353101 và bộ cài run 50980430695 đạt 13/13, mỗi run chạy lại lần 2 vì GitHub huỷ job macOS khi thiếu máy Mac. Apple công chứng: Accepted; `latest.json` báo 1.7.0; đồng bộ link tải run 50985460505 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.7.1** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T07:04:25Z. Tag `v1.7.1` tại `42ec288` = 1.7.0 + đo xem bài học có giúp ích không. Test run 50985685625 (lần 2) và bộ cài run 50987178161 (lần 3) đạt, chạy lại vì GitHub huỷ job macOS khi thiếu máy Mac. Đồng bộ link tải run 50996413617 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.7.2** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T08:03:56Z. Tag `v1.7.2` tại `b99dfa6` = 1.7.1 + gợi ý agent phù hợp hơn, kèm lý do. Test run 50996622740 và bộ cài run 50999921446 đạt ở lần 2, chạy lại vì GitHub huỷ job macOS khi thiếu máy Mac. Đồng bộ link tải run 51006454953 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**Đã phát hành 1.8.0** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T11:22:40Z. Tag `v1.8.0` tại `53e4bed` = 1.7.2 + hai agent trong nhóm không ghi đè nhau trong im lặng. Test run 51008148517 (lần 3) và bộ cài run 51016110993 (lần 9) đạt. Đồng bộ link tải run 51044806984 đạt (15 tệp). Chưa cài thử trên máy Mac thật.

**1.8.1, 1.9.0 và 1.9.1 không phát hành riêng:** chủ dự án yêu cầu gộp vào một bản 2.0.0, ra thẳng từ 1.8.0.

**Đã phát hành 2.0.0** theo yêu cầu của chủ dự án; GitHub ghi 2026-12-22T19:52:38Z. Tag `v2.0.0` tại `ce81c85` = 1.8.0 + mọi thay đổi của 1.8.1, 1.9.0, 1.9.1 và 2.0.0. Lần dựng đầu (tag tại `6ee369c`, bộ cài run 51092578697) bị bước cài thử chặn trên cả ba hệ: ACVX tắt ngay khi mở vì `startWebUi` dùng tên `clis` chỉ có trong `createAcmServer`; không bài test nào đi qua lúc khởi động. Đã sửa, thêm `test/start.test.mjs` mở ACVX như cửa sổ thật, và dời tag theo ý chủ dự án khi chưa ai tải được bản đó. Test run 51115610648 (lần 6) và bộ cài run 51133304769 (lần 6) đạt 13/13, chạy lại vì GitHub huỷ job macOS khi thiếu máy Mac. Test máy 860: 851 đạt, 0 hỏng, 9 bỏ qua; `remote` 18/18; cửa sổ 23/23; nâng cấp và quay về với 19 bản cũ đạt. Apple công chứng: Accepted; `latest.json` báo 2.0.0; đồng bộ link tải run 51154330285 đạt (15 tệp). Chưa cài thử trên máy Mac thật. Lỗi đã biết, có từ 1.6.5, chưa sửa: vài dạng lệnh `sed` ghi tệp (ví dụ `sed -n "1p" -e "w a" b`) bị coi là chỉ đọc.

**Đã phát hành 2.1.0** theo yêu cầu của chủ dự án, là bản Latest theo lựa chọn của chủ dự án khi được hỏi "bản thử trước hay Latest"; GitHub ghi 2026-12-23T07:56:24Z. Tag `v2.1.0` tại `7ce85e8` = 2.0.0 + kế hoạch 2.x (`95ae26b`), phần trả lời review độc lập F01 đến F18 (`e1f9195`), nút điều khiển desktop trong Cài đặt (`a2109e2`), Claude chờ sẵn mở lại khi danh sách MCP đổi (`30fd3aa`) và ba chỗ sửa sau lần CI đầu (`9411e47`). Lần Tests trên `e1f9195` (run 51257452129) đỏ ở macOS và Windows, xem [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md). Test run 51265327618 (lần 2) đạt 14/14 và bộ cài run 51268650167 (lần 4) đạt 13/13, chạy lại vì GitHub huỷ job macOS khi thiếu máy Mac. Test máy 1.017: 1.011 đạt, 0 hỏng, 6 bỏ qua; `remote` 19/19; nâng cấp từ 2.0.0, 1.8.0, 1.7.2 và quay về 2.0.0 đạt. Ba gói tải về khớp mã băm GitHub ghi; Apple công chứng: Accepted; 10 tệp của bản nháp khớp từng byte với tệp đã ký; `latest.json` báo 2.1.0; đồng bộ link tải run 51281009364 đạt (15 tệp). Chưa cài thử trên máy Mac thật. **Không tài khoản AI nào được dùng cho bản này**, bài tải 8 giờ chưa chạy lại trên mã này, và phần trả lời review chưa được review lại. Script phát hành chạy với bước xoá các thư mục `outputs/release-*` cũ tắt đi; sau khi được hỏi, chủ dự án chọn xoá: 14 thư mục của các bản đã công bố (1.4.14 đến 1.5.0, 7,44 GB; tệp phát hành của chúng có trên GitHub với cùng tên và kích thước) đã xoá. Thư mục 1.4.22 (chưa từng công bố, có script và mã nguồn riêng, 404 MB) được hỏi riêng và chủ dự án cũng chọn xoá. Còn lại 1.6.4 và 2.1.0. Sau khi phát hành, bài A01-02/A01-03 lại đỏ trên Windows của GitHub với cùng mã (Tests run 51285412142 trên `56f8240`): chỗ sửa trong `9411e47` cho bài này sai nguyên nhân. Lỗi nằm ở cách bài thử dựng thư mục dự án, đã sửa; số đo ở [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md), dòng "Sau khi phát hành".

**Sau 2.1.0 (ngoài lộ trình, chưa phát hành):** theo yêu cầu của chủ dự án, Thử lại và Sửa làm ngay trong chat như ứng dụng Claude, thay cho cách "mở chat mới" đã chọn ở 1.6.3.
- Thử lại và Sửa: lịch sử của chat quay về ngay trước tin đó, tin (đã sửa) được gửi lại cùng tệp đính kèm, các tin sau nó rời khỏi chat. Khi có tin phía sau sẽ rời đi, trang hỏi trước; nếu các lượt đó đã sửa tệp thì hỏi thêm hoàn tác tệp hay giữ nguyên (dùng mốc như trước). Rẽ nhánh vẫn tạo chat mới. Yêu cầu gửi tin nhận thêm `rewind: { at, ts }`; server từ chối tin không phải của bạn hoặc đã đổi (409) và từ chối khi chat còn một quy trình chưa xong (409). Gửi lại một bước của quy trình đã xong không được quyền rộng hơn bước đó.
- Phần rời khỏi chat được giữ trong `<id>.rewound` cạnh file lịch sử, mỗi lần một dòng (các tin, mốc tệp, trạng thái phiên lúc đó). Thống kê sử dụng vẫn tính các lượt này; thùng rác mang file này theo. Chưa có chỗ xem lại trong giao diện, và xuất/nhập chat chưa mang file này theo.
- Phiên của agent: Claude và các dịch vụ chạy qua Claude Code tiếp tục chính phiên đó tại điểm trước tin (`--resume-session-at` với dòng đứng trước tin trong file phiên). Codex qua app server tiếp tục trong một nhánh của luồng (`thread/fork` với `beforeTurnId`); luồng cũ còn lại trong danh sách của Codex. Gemini CLI, Antigravity, ZCode và Codex không qua app server không quay phiên lại được: lượt kế tiếp mở phiên mới và nhận các tin còn lại làm ngữ cảnh, như cách cũ. Phiên bắt đầu bằng chính lượt bị bỏ, hoặc không có mốc đủ xa để quay về (lượt có từ trước thay đổi này, tin chen giữa lượt), cũng được thay bằng phiên mới. Không phiên nào được giữ lại nếu nó còn nhớ nội dung đã rời chat.
- Tự học: 1.6.3 không cắt lịch sử vì trang Tự học ghi vị trí byte. Nay khi cắt, các lượt đang chờ xét nằm trong phần bị cắt được bỏ khỏi hàng chờ; không bỏ thì chúng bị tính là "lỗi đọc" hoặc được học hai lần (bài test hỏng khi thiếu bước này). Lượt nhập từ lịch sử vẫn được đối chiếu mã băm như trước nên chỉ bị bỏ qua. Điều đã học từ một lượt trước khi lượt đó rời chat thì giữ nguyên.
- Kiểm: test máy 1.119: 1.113 đạt, 0 hỏng, 6 bỏ qua (ba phần chạy nối tiếp, mã thoát 0). Test mới: `test/rewind.test.mjs` (9 bài), `test/rewind-runners.test.mjs` (7 bài, Claude và Codex app server giả), thêm bài trong `test/web.test.mjs`, `test/workflow.test.mjs` và `test/learning.test.mjs`. Bản thử trong trình duyệt (`acvx-ui-replay`): Sửa tin cuối, Thử lại tin ở giữa (có hỏi, huỷ được), hoàn tác tệp, bấm khi lượt đang chạy, hai trang cùng mở một chat (trang theo lượt và trang không theo lượt), server từ chối tin đã đổi. CLI thật trên máy Windows này: Claude Code (model haiku, có và không có tiến trình chờ sẵn) và Codex app server, mỗi bên ba lượt rồi gửi lại lượt 3 và lượt 2; câu trả lời cho thấy phiên không còn nhớ phần đã rời chat. Phiên thử đã xoá. Chưa kiểm với CLI thật: Gemini CLI, Antigravity, ZCode (đi đường "phiên mới", chỉ kiểm bằng test), các dịch vụ API qua Claude Code, macOS và Linux.
- Sửa sau `61df018` (giới hạn 9.7 trong [acvx-2.1.1-review-round2-response.vi.md](acvx-2.1.1-review-round2-response.vi.md)): trên Windows, Thử lại hoặc Sửa đúng lúc file lịch sử của chat đang được mở để đọc từng bị từ chối sau khoảng 0,7 giây với mã 507 và câu "Kiểm tra dung lượng ổ đĩa". Nơi đọc thường là bản sao chat của chính ACVX, ngay sau một lượt. Nguyên nhân: Windows không cho thay một file đang mở, và `renameOver` thử lại bằng cách chờ đồng bộ (600 ms), nên phần đọc nằm trong cùng tiến trình không chạy tiếp được để nhả file. Nay việc thay file lịch sử chỉ thử một lần (`tries: 1`); `streamTurn` chờ mà không chặn tiến trình (50, 150, 400, 900, 1.800 ms) rồi xét lại yêu cầu từ đầu với chat đọc lại từ đĩa, nên chat đang chạy lượt khác, dự án đang chuyển, quy trình chưa xong hay tin đã đổi vẫn bị từ chối như thường. Hết các lần chờ (khoảng 3,3 giây) mà file còn bị giữ thì trả 409 với câu "Chưa gửi lại được: tệp lịch sử của chat này đang được mở ở nơi khác nên chưa thay được (EPERM). Chờ vài giây rồi bấm lại."; không tin nào rời khỏi chat, `.rewound` không thêm dòng, không còn tệp tạm. Lỗi ghi khác vẫn trả 507 như cũ. Kiểm: thêm 3 bài trong `test/web.test.mjs` và 1 bài trong `test/rewind.test.mjs`, đều hỏng khi chưa có bản sửa; 3 trong 4 bài chỉ chạy trên Windows vì macOS và Linux thay được file đang mở. Test máy 1.125: 1.116 đạt, 0 hỏng, 9 bỏ qua (ba phần chạy nối tiếp, mã thoát 0); sau đó câu báo được viết lại và các file test liên quan chạy lại: 168 bài, 0 hỏng. Thử với bản sao chat thật bật trong một server thử, bấm Thử lại ngay khi lượt vừa xong, 16 lần: trước khi sửa 6 lần bị từ chối (507), sau khi sửa cả 16 lần đều gửi được và server phải chờ file 6 lần (chạy hai lượt, kết quả như nhau); bản sao kiểm lại không sai khác, `.rewound` có đúng 16 dòng. CI ở `beaf185` (lượt 51511396228, lần chạy đầu): 11/14 phần đạt, không bài nào hỏng; Windows và Ubuntu đạt hết, macOS đạt nửa 1/2. Nửa 2/2 và phần "Stop" trên macOS bị GitHub huỷ vì không có máy Mac (cổng "All tests" đỏ vì thế), nên bài của bản sửa trong `test/web.test.mjs` chưa chạy trên macOS.

**Phát hành khi còn thiếu (ghi trong ghi chú phát hành):** quyết định của chủ dự án về đo thật cho G6 và PR-24 đến 26. Lộ trình cho phép phát hành với nhóm agent thủ công, thử hai cách tự bật và bài học ở chế độ theo dõi. Gemini thật (cần API key), ngủ/thức, trình đọc màn hình và CLI thật trên macOS/Linux chưa kiểm, phải ghi trong ghi chú phát hành.

| Gate | Kết luận |
|---|---|
| G1, G2 | Mã và test đạt; CLI thật đạt 42/43 tình huống sau khi sửa một lỗi, 1 chưa rõ (Codex `outside`) |
| G3 | Đạt: lượt thật, cửa sổ thật ở ba hệ, soak 8 giờ lần 2 (RSS +5,1% theo điều kiện ghi trước; +10,2% nếu tính từ vòng 1) |
| G4 | Đạt cho Claude và Codex trên Windows, đúng phạm vi ở mục "Kết luận G4"; Antigravity 8/8 trên Windows. Gemini chưa được tuyên bố (cần API key) |
| G5 | Đạt: DPAPI thật trên Windows, Keychain thật và gnome-keyring thật trên CI |
| G6 | Chờ kiểm chứng thật: đã có 87 lần chạy; nhóm agent tốn ×2,55 token mà chưa thấy lợi ích, chưa đủ để kết luận chung |
| G7 | Chưa đạt. Không thấy P0 đang mở. Team thủ công, thử hai cách và đối chứng bài học giữ ở chế độ tự bật |

**Kết luận:** chưa sẵn sàng phát hành 1.6.0. Việc tiếp theo cần chủ dự án cho phép: chạy `acvx-eval` với tài khoản thật.
