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
| 02 | G1 | đã sửa chờ kiểm chứng | U, M (thiếu C) |
| 03 | G1 | đạt | U, M, Windows DPAPI thật (thiếu Keychain, libsecret thật) |
| 04 | G1 | đã sửa chờ kiểm chứng | M, đo 102 lượt (thiếu C) |
| 05 | G1 | đạt | U, M |
| 06 | G2 | đạt | U, H (agent giả lập); CLI thật chưa |
| 07 | G2 | đạt | H: kill tiến trình server thật ở 11 điểm, agent giả lập |
| 08 | G2 | đạt | U: 168 chat mẫu; hành vi với agent thật để PR-22 |
| 09 | G2 | đạt | U: bộ đối chứng 17 tình huống |
| 10 | G3 | đã sửa, chờ kiểm chứng | U, I, soak ngắn; chưa soak 8 giờ |
| 11 | G3 | đạt | U, I qua HTTP, agent giả lập |
| 12 | G3 | đã sửa, chờ kiểm chứng | Đo offline; thiếu 100–200 lượt thật |
| 13 | G3 | đã sửa, chờ kiểm chứng | Chromium thật trên Windows với agent giả; thiếu WebView2, macOS, Linux |
| 14 | G4 | chưa kiểm tra | |
| 15 | G4 | đã sửa, chờ kiểm chứng | U: 30 tình huống; UI thật với agent giả, thiếu hai provider thật |
| 16 | G4 | đã sửa, chờ kiểm chứng | UI thật; thiếu trình đọc màn hình thật và tab nền |
| 17 | G4 | chưa kiểm tra | |
| 18 | G5 | chưa kiểm tra | |
| 19 | G5 | chưa kiểm tra | |
| 20 | G5 | chưa kiểm tra | |
| 21 | G6 | chưa kiểm tra | |
| 22 | G6 | chưa kiểm tra | |
| 23 | G6 | chưa kiểm tra | |
| 24 | G7 | chưa kiểm tra | |
| 25 | G7 | chưa kiểm tra | |
| 26 | G7 | chưa kiểm tra | |
| 27 | G7 | chưa kiểm tra | |
| 28 | G7 | chưa kiểm tra | |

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
- **Giới hạn:** mỗi lần đọc danh sách tiến trình trên Windows mất khoảng 0,5 giây, nên khi máy bận thường không kịp xác nhận trong 2 giây và Codex bị kết thúc thay vì giữ ấm. Đó là cái giá của việc không để sót tiến trình. Chưa đo với Codex thật, macOS, Linux.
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
- **Chưa kiểm chứng:** CLI thật bị tắt giữa lệnh; chưa có test riêng cho hai chat cùng cwd bị tắt đồng thời và cho undo sau phục hồi.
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
- **Chưa đạt:** soak 8 giờ. Lệnh: `node --expose-gc tools/stream-soak.mjs --minutes 480`.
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
- **Chưa đạt:** số liệu 100–200 lượt thật; file đo trên máy này mới có 2 dòng.
- **Rủi ro và rollback:** bỏ tùy chọn `core.bigFileThreshold` ở lần đầu.
- **Tiếp theo:** PR-13.

### PR-13 · UI thật, cài mới, nâng cấp

- **Phiên bản dự kiến:** 1.4.33.
- **File:** `tools/ui-replay.mjs` (server và giao diện thật, agent giả, home tạm), `tools/upgrade-check.mjs`.
- **Nâng cấp:** dữ liệu ghi bởi mã 1.4.29 và 1.4.30 mở được bằng mã hiện tại: lịch sử, quyền, lịch hẹn, tài khoản có key thử, hàng chờ, lượt bị cắt, undo. Mã cũ mở lại được sau đó. Đây là kiểm tra mã nguồn, chưa kiểm tra bộ cài.
- **Giao diện (Chromium 156, Windows):** 10 chat × 200 tin, streaming, cuộn lên không bị kéo xuống, tải lại không lặp chữ, duyệt và từ chối bằng phím, Dừng, gợi ý bằng Tab: đạt.
- **Chưa kiểm:** cửa sổ Tauri/WebView2, sleep/wake, bộ cài, chữ ký, macOS, Linux.
- **Tiếp theo:** PR-15, PR-16.

### PR-15 · Tool, diff, trạng thái

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `src/web/public/step-state.js`, `app.js:toolRow,stepBody,toolGroup`, `src/orchestrator.mjs:recordFlow`.
- **Lỗi trước khi sửa:** bản sửa bị từ chối hoặc lỗi vẫn cộng "+n −m" như đã đổi file; bước không có kết quả trông như đã xong, và trạng thái đó mất khi lưu.
- **Sau khi sửa:** chỉ bước kết thúc tốt mới tính là đã đổi file; hiện "chưa rõ kết quả"; giữ đúng sau khi tải lại.
- **Test:** `step-state` 31/31, `tool-events` và `tool-output` đạt. UI thật: 8 kiểu bước đúng khi chạy và sau tải lại, 0 spinner còn quay.
- **Rủi ro và rollback:** bước cũ không có trạng thái hiện như trước.

### PR-16 · Chat dài và bàn phím

- **Phiên bản dự kiến:** 1.4.33.
- **File và hàm:** `app.js:showOlder,say,renderTranscript`, `index.html`, `style.css`.
- **Lỗi trước khi sửa:** "Hiện thêm" vẽ toàn bộ rồi nhảy xuống cuối; cả khung tin nhắn là vùng `aria-live` nên mỗi đoạn chữ đều bị đọc.
- **Sau khi sửa:** mở thêm 200 tin mỗi lần, chỗ đang đọc lệch 1 px (bản thử đầu lệch tới 13.745 px). Chỉ đọc khi có yêu cầu duyệt hoặc lượt kết thúc.
- **Đo:** 0 long task trong lượt 80 đoạn. Frame p50 67 ms, p95 200 ms trong khung xem trước; chưa tách được phần do khung này giới hạn nên không dùng làm số đạt.
- **Kiểm bằng phím:** 3 thẻ song song, Alt+A, Escape, Tab, Enter đạt. Rộng 640 px không tràn ngang.
- **Chưa kiểm:** giao diện sáng, trình đọc màn hình thật, tab nền.

### Kết quả mốc G2 và trạng thái hiện tại

- Toàn bộ test trên Windows: 544 bài, 537 đạt, 1 lỗi, 6 bỏ qua. Bài lỗi là `delivery` (kết nối thử bị ngắt, `ECONNRESET`, khi ba nhóm test chạy song song); chạy riêng 3 lần cùng seed đều đạt 3/3.
- PR-14 và PR-17 đến PR-28: chưa làm.
- Chưa kiểm chứng: CI macOS/Linux, CLI thật với tài khoản thật, cửa sổ Tauri, soak 8 giờ.
