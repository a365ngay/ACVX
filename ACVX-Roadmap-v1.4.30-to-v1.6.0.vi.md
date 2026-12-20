# ACVX · Kế hoạch triển khai từ v1.4.30 đến v1.6.0

**Tài liệu giao việc cho Claude Code · 20/12/2026 · Bản 1.0**

Repo [a365ngay/ACVX](https://github.com/a365ngay/ACVX) · Mốc đối chiếu [v1.4.30](https://github.com/a365ngay/ACVX/tree/v1.4.30) · SHA `c07bccf879f95127d93e3960f39bd3f43d3567c1`.

## 1. Đích đến và cách dùng

Mục tiêu là người dùng có thể làm việc cả ngày trong ACVX với Claude Code và Codex. Họ biết agent đang làm gì, phê duyệt đúng phạm vi, dừng được, chuyển tài khoản mà không mất yêu cầu và tin được kết luận cuối. Team và Learning chỉ được mở rộng khi chứng minh giá trị trên chất lượng, thời gian hoặc chi phí.

**Các số phiên bản dưới đây là mốc dự kiến.** D1–D5 và E1–E5 của kế hoạch cũ đã có implementation trong 1.4.30. Các mốc 1.5.0 và 1.6.0 dưới đây dùng để hoàn thiện và nghiệm thu. Không triển khai lại chỉ vì trùng mã hoặc tên phiên bản. Nếu nhánh hiện tại đã đi xa hơn, đối chiếu theo hành vi, giữ số phiên bản hiện hành, ánh xạ phần còn thiếu sang mốc kế tiếp chưa phát hành.

| Mốc dự kiến | Kết quả người dùng nhận được | PR | Điều kiện chuyển mốc |
|---|---|---|---|
| 1.4.31 | Kết quả đúng, quyền và dữ liệu không bị thay đổi âm thầm, Stop phản hồi nhanh | 01–05 | G1 |
| 1.4.32 | Tin giữa lượt, chuyển agent và phục hồi không làm lại việc ngoài ý muốn | 06–09 | G2 |
| 1.4.33 | Chat dài ổn định, có số liệu đủ tin cậy để tìm bottleneck | 10–13 | G3 |
| 1.5.0 | Chat Claude và Codex được kiểm chứng trên ứng dụng thật | 14–17 | G4 |
| 1.5.1 | Đổi máy, vận hành hằng ngày và xử lý sự cố thuận tiện | 18–20 | G5 |
| 1.5.2 | Có baseline độc lập cho chất lượng, chi phí và lựa chọn mặc định | 21–23 | G6 |
| 1.6.0 | Team và Learning có kiểm soát ngân sách, bằng chứng và khả năng hoàn tác | 24–28 | G7 |

Ước lượng S ≤1 ngày, M 2–3 ngày, L 4–5 ngày công. Tách L nếu có hai thay đổi có thể ship riêng. Dự trù khoảng 10–16 tuần cho một kỹ sư toàn thời gian có Claude hỗ trợ, tùy kết quả baseline, thời gian soak, máy kiểm thử và quota. Đây là ước lượng lập kế hoạch. Cập nhật sau G1, G3 và G6. Ưu tiên sửa lỗi chặn phát hành trước khi bắt đầu tính năng mới.

## 2. Hợp đồng làm việc của Claude

1. Đọc AGENTS.md theo phạm vi, README, package.json, workflow CI, kế hoạch cũ nếu có và source thực tế. Chạy `git status --short --branch`, `git rev-parse HEAD`, `git describe --tags --always`, `node --version`. Nếu có tag, dùng `git diff --stat v1.4.30...HEAD`. Không checkout đè thay đổi đang có.
2. Lập bảng PR-01…28 trong `docs/acvx-roadmap-status.vi.md` với mốc, trạng thái, bằng chứng file/hàm, test, kết quả, blocker, cách tắt và bước tiếp theo. Đối chiếu HEAD. Mục đã xong phải có bằng chứng, không sửa lại vô ích. Tài liệu này là đầu vào, không phải bằng chứng code đã đúng.
3. Với mỗi lỗi, thêm regression test tái hiện trước, chạy để thấy lỗi đúng nguyên nhân, sửa tối thiểu, chạy lại và kiểm tra nhánh lân cận. Với cải tiến hiệu năng, lấy baseline trước. Với tính năng mới, viết acceptance test trước. Không làm yếu assertion, không đổi fixture để che lỗi, không biến skip thành pass.
4. Mỗi PR là một đơn vị thay đổi độc lập có thể revert. Cập nhật status sau từng PR. Nếu chưa được phép commit/push thì giữ diff local và ghi danh sách file theo PR, không tạo PR ngoài GitHub. Không tự tag, bump version, ký, phát hành hay gửi dữ liệu đi.
5. Làm lần lượt, không dừng sau khi chỉ lập kế hoạch. Nếu thiếu máy, tài khoản hoặc quyền chạy test thật, ghi chính xác phần bị chặn và tiếp tục các PR độc lập. Không đóng gate thiếu bằng chứng. Nếu người dùng giao một mốc cụ thể thì dừng ở phạm vi đó.
6. Giữ Node ESM, vanilla JS, Tauri 2, không thêm dependency npm nặng. Mốc 1.4.30 dùng Node ≥22.16. Không tự tăng version tối thiểu. Giữ CLI `acm`, `acvx`, biến `ACM_*`, thư mục `~/.acm`, bind `127.0.0.1`, sign-in chính thức. Không di chuyển hoặc sao chép dữ liệu `~/.claude`, `~/.codex`. Giữ cơ chế junction hiện có.
7. Test bằng HOME, ACM_HOME, profile và repo tạm tách biệt. Không chạm dữ liệu đăng nhập thật trong test tự động. Không dùng tài khoản thật, tiêu quota, bật tunnel hay gửi mã nguồn ra ngoài khi chưa được cấp quyền cho hoạt động đó. Dùng fixture offline cho phần còn lại.
8. Thiết kế tương thích dữ liệu cũ. Field mới phải đọc được khi thiếu. Migration chạy lại an toàn, có đường lùi, không ghi key vào log hoặc bản sao lưu. Không coi nội dung file, history, MCP, web hoặc lesson là quyền thực thi. Luôn giữ lựa chọn của người dùng khi failover.
9. Chỉ thêm cờ cho hành vi rủi ro cần tắt độc lập. Dùng config hiện có nếu phù hợp. Cách tắt không được mở rộng quyền, tự gửi lại tin, xóa dữ liệu hoặc quay về hành vi báo sai.

### Bản đồ code và mức chắc chắn

Đường dẫn thiếu tiền tố trong bảng PR được hiểu dưới `src/`. Tên hàm và dòng dưới đây thuộc v1.4.30, phải kiểm lại trên HEAD. Test mặc định dưới `test/*.test.mjs`. Không áp dụng patch v1.4.26 vào code mới.

| Phạm vi cũ | Đã có ở mốc gốc | Cần làm tiếp |
|---|---|---|
| A1, A2, A2b | parseReview, retry, giữ hai worktree, chặn dependency | PR-01, 19, 24 |
| A3–A7 | File private, cutText, framePainter, CI matrix, timingStats | PR-03, 08, 11–17 |
| B1–B5 | createTurnLog, followTurn, followPage, stopTree, relay warm | PR-04, 06–07, 10, 13–15 |
| C1–C6 | Tool lifecycle, output, approval thử nghiệm, steer, nhãn quyền, focus | PR-02, 04–06, 13–17 |
| D1–D5 | Handoff, chế độ context, hints, Advanced, OS store opt-in | PR-03, 08, 11, 18, 20–23 |
| E1–E5 | Thống kê theo kind/provider, evidence, budget, UI chung, 20 task | PR-09, 19, 21–28 |

**Bằng chứng cần tái lập.** Review độc lập tại tag đã quan sát Team trả ok=true khi review=null, Stop mất 30,16 giây khi clean không phản hồi, key mới còn trong file khi OS store lỗi, Gemini xóa entry vừa đổi, handoff mất phần cuối, lesson tốt bị chấm worse và test nhỏ che lỗi suite. Phản ví dụ approval dùng RPC giả. Gửi trùng sau mất ACK mới là rủi ro suy ra từ code. Chưa có bằng chứng CLI thật vượt sandbox hay heap bị leak. Không đưa các giả thuyết này vào release notes dưới dạng sự cố đã xác nhận.

## 3. Mốc 1.4.31 · Kết quả, quyền và dữ liệu

### PR-01 · P0 · M · Đồng bộ kết luận Team

- Nguồn: `team.mjs:parseReview,runTeam` (490–496, 844–855, 908–938), `web/server.mjs:streamTurn`, `test/team-verdict.test.mjs`. Worker chạy xong vẫn có thể làm cả lượt báo thành công khi reviewer từ chối hoặc không có verdict. Thiếu ok nhưng có fixes hiện được dùng như verdict âm.
- Làm: tách executionOk, verification và trạng thái kết thúc. Với Team cần review, chỉ passed khi tất cả task bắt buộc hoàn tất và review hợp lệ đạt. Thiếu ok, sai kiểu hoặc JSON hỏng thì hỏi lại đúng một lần. Có thể giữ fixes làm gợi ý nhưng không dùng làm nhãn học. Không tự retry tác vụ đã chạy khi verification thất bại.
- Nghiệm thu: test ma trận worker thành công, lỗi, blocked × review true, false, null, sai kiểu, thiếu ok kèm fixes, Stop. UI, CLI exit, remote, schedule, checkpoint, history và outcome cùng kết luận. Lượt unverified vẫn xem diff và undo được, không ghi outcome. Test lịch sử cũ thiếu field.
- Rủi ro và tắt: caller cũ có thể hiểu ok=false là được retry. Rà mọi caller. Khi chưa phân loại được, hiển thị unverified và vô hiệu retry tự động.

### PR-02 · P0 · M · Codex giữ đúng quyền đã chọn

- Nguồn: `config.mjs:resolveRunSettings,permissionGuarantees`, `codex-server.mjs:openThread,appServerTurn`, `codex-approvals.mjs:describeRequest,approvalDesk`, `runners.mjs:runCodexChat`, `web/server.mjs:requestApproval`, `web/public/app.js:approvalCard`.
- Làm: xác định khả năng thực tế trước khi submit. Nếu người dùng yêu cầu Ask mà browser, extraArgs, cấu hình hoặc phiên bản CLI buộc chuyển sang exec không hỏi được, dừng trước submit. Cung cấp thử lại, đồng ý một lần với mức quyền hiển thị rõ, hoặc hủy. Không thay mặc định. Không retry khi chưa rõ đã submit chưa.
- Với RPC, kiểm tra thread/turn/request/item và danh sách quyết định theo phiên bản. Chỉ gửi lựa chọn hợp lệ. Trình bày cwd, file, diff bị cắt, quyền mạng hoặc quyền bổ sung khi có. Không cấp quyền rộng hơn khi không hiểu schema. Kiểm tra chính sách và phạm vi sandbox trả về. Desktop và phone phải áp dụng cùng quyết định phía server.
- Nghiệm thu: bổ sung `codex-approvals` cho danh sách không cho accept, schema không hỗ trợ, request hết hạn, duplicate, turn cũ, reload, race Stop/Allow, browser fallback, resume khác policy. 0 submit trước đồng ý, 0 trả lời sai phạm vi. Kiểm tra thật ở PR-14 trước khi cân nhắc đổi mặc định.
- Rủi ro và tắt: phiên bản CLI khác nhau. Giữ `providers.codex.askApproval=false` mặc định. Khi tắt, hiển thị đúng khả năng, không tự hạ mức đã chọn cho turn đang chờ.

### PR-03 · P0 · M · Lưu key an toàn khi bật OS store

- Nguồn: `profiles.mjs:setApiKey,placeKeys,placeAll`, `secret-store.mjs:sealSecret,openSecret,forgetSecret`, `web/server.mjs` các route tạo profile, đổi key, bật/tắt store, CLI và `test/secret-store.test.mjs`.
- Làm: khi OS store bật, đưa key mới trực tiếp vào kho, đọc lại xác nhận, kiểm tra bản ghi chưa bị thay đổi, ghi metadata atomic, sau cùng mới bỏ key cũ. Không ghi plaintext trung gian. Lỗi phải giữ key cũ, báo lỗi rõ. Chỉ fallback file khi người dùng chọn. Giao dịch song song theo profile cần tuần tự hóa. Nếu cleanup thất bại, ghi trạng thái dọn dẹp không chứa key.
- Nghiệm thu: fault injection ở từng bước bao gồm kho khóa, thiếu dịch vụ, timeout, ghi metadata lỗi, đổi key đồng thời, restart. Theo dõi cả file tạm bằng key giả. 0 key mới ở dạng đọc được khi chọn kho. Kiểm tra tạo mới, đổi, migrate, rollback và CLI. Key cũ vẫn dùng được nếu commit chưa thành công.
- Rủi ro và tắt: kho không hỗ trợ hoặc bị khóa. Cho tạm dừng ghi key, giữ đường đọc dữ liệu cũ. Không tự tháo mã hóa hàng loạt.

### PR-04 · P0 · M · Stop có thời hạn toàn tuyến

- Nguồn: `codex-server.mjs:stopTurn,launch,appServerTurn`, `proc-tree.mjs`, `spawnx.mjs:killTree`, test `codex-steer`, `stop-tree`. RPC clean hiện nằm ngoài thời hạn 2 giây.
- Làm: một deadline monotonic chung cho interrupt, completed, lấy process list, clean và quyết định giữ warm. Hủy timer và pending RPC đúng vòng đời. Hết hạn thì loại khỏi warm pool và dừng cây process của turn. Phân biệt UI đã nhận yêu cầu dừng và xác nhận process thực sự đã kết thúc. Không giết process ngoài phạm vi theo dõi.
- Nghiệm thu: giả lập ACK interrupt và completed nhưng không ACK clean. Thêm clean chậm, CLI cũ, process cháu, Stop hai lần, Stop khi đang approve và khi thoát app. 100 lượt, bắt đầu fallback trong 2 giây cộng sai số scheduler ≤250 ms, p95 Stop ≤2,5 giây với fixture chuẩn, 0 process thuộc fixture sót sau 5 giây. Ghi riêng độ trễ Windows.
- Rủi ro và tắt: giảm warm hit. Tắt giữ warm sau Stop, đóng process có kiểm soát.

### PR-05 · P0 · S/M · Gemini không làm mất cấu hình

- Nguồn: `runners.mjs:geminiBrowser,runGeminiTurn`, `gemini-browser.mjs`, `gemini-policy.toml`, test `gemini-browser`, `gemini-policy`. Cleanup hiện xóa entry theo tên.
- Làm: chỉ coi entry là của ACVX khi nhận diện được chính xác cấu hình do ACVX tạo. Không thay MCP cùng tên của người dùng. Khi release, so lại chính entry với bản đã ghi, bảo toàn thay đổi đồng thời và toàn bộ phần khác. Phân biệt entry ACVX cũ sau crash và entry bên ngoài. Nếu không chắc quyền sở hữu, giữ nguyên và báo xung đột.
- Nghiệm thu: entry trùng tên trước lượt, đổi entry giữa lượt, sửa field khác, hai chat cùng profile, hai tiến trình, crash/restart, chưa có settings, plan mode, không có browser. 0 thay đổi ngoài entry ACVX. Sửa fixture cũ đang coi mọi entry cùng tên là rác, giữ test riêng cho entry ACVX thực sự tồn đọng.
- Rủi ro và tắt: browser không gắn được. Tắt riêng browser Gemini, nói rõ cho người dùng, giữ nguyên permission mode.

**G1.** PR-01–05 xanh, không có sai lệch verdict, tự giảm quyền, key bị ghi trái lựa chọn hoặc mất cấu hình trong fixture. Chạy toàn suite và kiểm tra đường nâng cấp từ 1.4.30. C3 và D5 vẫn opt-in. Lỗi dữ liệu hoặc quyền chưa xử lý là blocker.

## 4. Mốc 1.4.32 · Không gửi trùng, không mất công việc

### PR-06 · P1 · L · Gửi tin giữa lượt khi mất ACK

- Nguồn: `runners.mjs:1105–1153`, `codex-server.mjs:appServerTurn`, `web/server.mjs:flushQueue,streamTurn`, `chats.mjs`. Queue còn tin khi chưa biết steer đã được nhận hay chưa.
- Làm: lưu messageId ổn định và delivery state queued → sending → accepted, rejected hoặc unknown. Khi có ACK hoặc event xác nhận cùng ID thì xử lý đúng một lần. Chỉ retry khi chắc chắn chưa tiếp nhận. Khi restart hoặc mất kết nối, đối chiếu native history nếu có ID đáng tin cậy. Nếu chưa rõ, hiện tin và cho người dùng chọn gửi lại hoặc bỏ qua. Giữ thứ tự tin và tệp đính kèm. Không suy ra idempotency từ nội dung text giống nhau.
- Nghiệm thu: 1.000 kịch bản có seed, ngắt ngay trước/sau submit, ACK, event, lưu queue, Stop và restart. Kết hợp mock runner với HTTP, persistent queue và transcript thực. 0 tự gửi lại tin unknown, 0 mất tin không có trạng thái, 0 đảo thứ tự. Không hứa exactly-once khi provider không hỗ trợ đối chiếu.
- Rủi ro và tắt: tăng tin chờ xác nhận. Tắt steer, chỉ xếp hàng các tin mới, giữ nguyên tin unknown.

### PR-07 · P1 · M · Phục hồi sau crash, failover và race Stop

- Nguồn: `web/server.mjs:recoverInterrupted,streamTurn,flushQueue`, `orchestrator.mjs`, `chats.mjs`, `sessions.mjs`, `checkpoint.mjs`. Phụ thuộc PR-01, 06.
- Làm: phân biệt chưa submit, đã chạy, đang chờ người dùng, kết quả chưa biết, đã Stop. Lưu quan hệ chat/turn/attempt/provider/session nhất quán. Không phục hồi consent cũ sang turn mới. Chỉ tự tiếp tục thao tác có thể chứng minh an toàn. Khi đổi provider, giữ đúng scope quyền và workspace, báo rõ lý do.
- Nghiệm thu: kill server tại ít nhất 8 điểm vòng đời, hết quota trước/sau thao tác, restart hai lần, Stop đồng thời với queue, mở chat khác cùng cwd. 0 lẫn session, 0 tự chạy lại turn đã Stop hoặc side effect chưa xác định. Checkpoint trước và sau vẫn cho xem diff, undo không đè sửa đổi bên ngoài.
- Rủi ro và tắt: tăng lượt phải xác nhận. Tắt tự resume bằng cấu hình hiện có, giữ lựa chọn khôi phục thủ công.

### PR-08 · P1 · M · Giữ ràng buộc khi bàn giao

- Nguồn: `orchestrator.mjs:renderEntries,handoffEntries`, `handoff.mjs:limitsOf,handoffBrief`, `token-saver.mjs:cutText`. Một message 17.000 ký tự có ràng buộc ở cuối có thể bị cắt với omitted=0.
- Làm: đánh dấu message bị cắt một phần, lấy constraint trước khi cắt, ưu tiên yêu cầu gốc, quyết định mới nhất, điều cấm còn hiệu lực và việc chưa xong. Dành ngân sách cho đầu/cuối message. Phân biệt dữ liệu trích dẫn, log và chỉ dẫn người dùng. Khi ràng buộc vượt ngân sách, báo phần bị thiếu và cho xem/sửa brief. Không gọi thêm model mặc định.
- Nghiệm thu: ≥50 fixture tiếng Việt/Anh, Unicode, đầu/giữa/cuối, nhiều lượt, thay quyết định, file đính kèm và nội dung trích dẫn. 100% constraint kỳ vọng trong fixture đủ ngân sách, 0 vượt max, 0 nâng log thành lệnh, cảnh báo khi thiếu chỗ. Đánh giá hành vi thật ở PR-22.
- Rủi ro và tắt: giảm lịch sử gần nhất. Cho xem brief trước khi tiếp tục nếu độ đầy đủ không chắc chắn.

### PR-09 · P1 · M · Sửa bằng chứng và tạm khóa auto-mute thiếu cơ sở

- Nguồn: `team-evidence.mjs:checkKind,checkWatcher,judge`, `team-experience.mjs:lessonStats,recordOutcome,recordUndone`, `team.mjs`.
- Làm: lưu loại kiểm tra, phạm vi, lane, working directory, revision hoặc mốc thay đổi và kết quả. Test nhỏ đạt không xóa suite lớn thất bại. Kết quả trên revision cũ được đánh dấu stale. Exit không rõ không tự thành pass. Tách test/build, review, undo, user acceptance. Undo một file không mặc định là từ chối cả task. Không dùng cùng một boolean cho thực thi và đánh giá hiệu quả lesson.
- Nghiệm thu: suite fail → subset pass, subset fail → full pass cùng revision, code đổi sau test, reviewer chỉ chạy lint, worker khác worktree, undo một phần, thiếu exit. 0 false pass trên bộ đối chứng. Lesson thiếu đối chứng chỉ ghi nhận hoặc cảnh báo, tạm tắt tự mute vì hiệu quả cho tới G7.
- Rủi ro và tắt: nhiều outcome unknown. Giữ evidence thô tối thiểu và chế độ shadow, tôn trọng mute thủ công.

**G2.** Cả luồng HTTP, runner, queue và lưu trữ qua kiểm thử fault injection. Không có gửi lại không xác nhận, ghép nhầm phiên hay mất constraint âm thầm trong bộ test. Không để green test nhỏ che failure lớn.

## 5. Mốc 1.4.33 · Đo được độ ổn định

### PR-10 · P1 · L · Stream có giới hạn bộ nhớ

- Nguồn: `web/turn-log.mjs:createTurnLog`, `web/follower.mjs:followPage`, `web/public/stream-read.js:followTurn`, `web/server.mjs:attachTurn`. head và draft có thể tăng dù events ≤20.000.
- Làm: đo bytes của head, recent, draft, output và từng subscriber. Đặt ngân sách theo byte và số event, cấu hình theo baseline. Mốc thử 8 MiB phần replay trong RAM/turn và 512 KiB hàng đợi/subscriber. Phân biệt ngân sách replay với transcript cuối. Ưu tiên pending approval, queue, todo, state và câu trả lời. Khi vượt trần, dùng snapshot hoặc đọc lại dữ liệu cục bộ, đánh dấu phần lược. Tránh tạo mảng replay lớn trên từng chunk.
- Nghiệm thu: 100.000 event hỗn hợp, riêng 50.000 text event, client không đọc, mất mạng >20.000 event không hãm runner, 3 client và 4 chat đồng thời. Xác minh seq tăng, text cuối giống đối chứng, pending approval vẫn trả lời được, không lẫn turn. Báo peak RSS, retained heap sau GC và số byte từng pool. Soak 8 giờ trên máy đại diện, so đoạn workload giống nhau sau warm-up, mục tiêu RSS tăng <10% và không tăng liên tục.
- Rủi ro và tắt: tải thêm từ đĩa. Fallback replay rút gọn kèm tải transcript, giữ trần tài nguyên.

### PR-11 · P1 · M · Telemetry đúng mẫu, đúng lượt

- Nguồn: `turn-timing.mjs:createTiming,timingStats`, `web/server.mjs:keepTiming`, `web/public/app.js:send`, `stats.mjs:hintUsed`. A7 bỏ nhiều lượt có calls khác 1, failed hoặc Stop.
- Làm: phân tách turn và attempt. Gắn first paint đúng turnId, không gán theo chatId đơn lẻ. Ghi các mốc send, prepare, spawn/resume, provider ready, first visible text, first paint, stop requested/settled, done. Dùng clock monotonic từng process, không lấy hiệu tuyệt đối giữa clock browser/server chưa đồng bộ. Phân biệt first event, first text và first paint. Không cộng các p95 riêng để suy ra p95 tổng.
- Ghi counter suggestion shown, accepted qua click/Tab, edited, sent, dismissed, no follow-up. Ghi Team unverified/all reviewed, failover attempt, delivery unknown. Loại prompt, command, path, token, key, nội dung gợi ý và định danh tài khoản khỏi telemetry. Chỉ lưu local tối đa 30 ngày, có giới hạn dung lượng và xóa được.
- Nghiệm thu: mỗi metric có mẫu số, n, số bỏ qua và lý do. Fixture có hai turn sát nhau, paint đến trễ, failover, abort, Team. 100% gán đúng lượt. Chạy kiểm tra không lọt chuỗi canary giả. Dữ liệu cũ phân biệt rõ inferred và observed.
- Rủi ro và tắt: overhead và quyền riêng tư. Cho tắt thu thập, lỗi ghi metric không làm lỗi turn.

### PR-12 · P1 · M · Tối ưu latency theo baseline

- Nguồn: `checkpoint.mjs:snapshot,capture`, `web/server.mjs:streamTurn`, `orchestrator.mjs`, `runners.mjs`, `codex-server.mjs`. Số 340 ms được báo cáo chỉ là một lần thử.
- Làm: sau PR-11, thu 100–200 lượt sử dụng được phép, tách first/warm, repo nhỏ/lớn, có/không browser, provider và OS. Tìm chặng chiếm thời gian. Chỉ tối ưu bottleneck đã đo, ví dụ loại thao tác lặp hoặc chạy song song việc đọc độc lập. Không bắt đầu thao tác ghi trước khi snapshot cần thiết hoàn tất. Không bỏ kiểm tra quyền để đạt KPI.
- Nghiệm thu: báo trước/sau cùng workload, p50/p95, n, warm miss reason, CPU/RSS và test undo. Mục tiêu tạm ở mục 10. Không tuyên bố đạt p95 cho nhóm quá ít mẫu.
- Rủi ro và tắt: snapshot sai khi có thay đổi ngoài. Tắt tối ưu riêng, giữ luồng snapshot đảm bảo đúng.

### PR-13 · P1 · M · Kiểm tra UI thật, cài mới và nâng cấp

- Nguồn: `web/public/stream-paint.js`, `approval-focus.js`, `app.js`, `src-tauri/`, workflow test và release. Các test DOM giả chưa kiểm tra WebView thật.
- Làm: tạo bộ replay offline chạy qua server và UI thật, dùng công cụ có sẵn hoặc harness dev tách khỏi runtime. Xác nhận cài sạch, nâng cấp từ 1.4.29 và 1.4.30 trên profile thử, mở history cũ, account settings, schedule, undo và đường lùi. Không ghi đè máy đang dùng. Kiểm tra metadata, chữ ký và notarization khi có gói phát hành.
- Nghiệm thu: Windows WebView2, macOS và Linux ghi rõ OS/runtime/build. 10 chat dài, đổi tab, reload, sleep/wake, cuộn lên, streaming, approval bằng phím, restart và thoát. Không mất dữ liệu thử, không focus tự động vào Allow, không chết process ngoài phạm vi. Ghi pass/fail/blocked theo từng nền tảng.
- Rủi ro và tắt: khác biệt runtime. Giữ bản cài ổn định trước đó và schema đọc ngược được, không phát hành nền tảng chưa xác nhận nếu có thay đổi rủi ro trên đó.

**G3.** Có log đo reproducible, kết quả thử UI và upgrade tách riêng theo OS. RSS, first paint và warm rate có mẫu số. Thiếu dữ liệu thật thì công bố thiếu, không thay bằng số mô phỏng.

## 6. Mốc 1.5.0 · Trải nghiệm chat hằng ngày

### PR-14 · P1 · M · Kiểm chứng adapter Claude và Codex thật

- Nguồn: `runners.mjs:runClaudeTurn,runCodexChat`, `codex-server.mjs`, `codex-approvals.mjs`, `config.mjs`. Fixture hiện mô phỏng protocol.
- Làm: ghi ma trận CLI version, OS, transport, Ask/Edits/Plan/Full, browser, resume, warm và khả năng tool. Pin phiên bản kiểm thử, lưu fixture đã bỏ dữ liệu riêng. Kiểm tra khả năng giao thức trước submit, hiển thị lý do khi tính năng không sẵn sàng.
- Nghiệm thu: mỗi CLI ít nhất 20 tình huống trên repo dùng một lần khi có tài khoản thử. Có allow, deny, timeout, request trùng, Stop, đổi model, đổi policy, reload, resume từ app khác và file ngoài phạm vi bằng tác vụ vô hại. So sánh file thực tế và UI. Không tự nâng quyền hay gửi hai lần. Gemini kiểm tra riêng bridge từ PR-05 với CLI thật, policy plan và hai chat cùng profile.
- Rủi ro và tắt: CLI đổi giao thức. Tắt capability chưa xác minh theo version. Không bật C3 mặc định chỉ vì suite giả lập xanh.

### PR-15 · P1 · M · Tool, diff và trạng thái rõ ràng

- Nguồn: `tool-events.mjs`, `tool-output.mjs`, `web/public/app.js:runningSteps,stepBody,approvalCard`, `checkpoint.mjs`.
- Làm: dùng chung ID theo turn/agent/tool, phân biệt proposed, approved, applied, refused, failed, stopped, unknown. Cho xem output và diff có trần, giải thích truncation, mở file liên quan. Chỉ hiện reasoning summary do provider công bố. Hỗ trợ ảnh hợp lệ, todo, subagent và lịch sử cũ. Không báo file đã đổi khi mới đề nghị sửa.
- Nghiệm thu: 30 fixture, có ảnh, long diff, nhiều tool trùng tên và tool chưa nhận completion. 0 spinner còn chạy sau turn, 0 nhầm tool giữa agent. Kiểm tra bằng UI thật với hai provider và reload giữa lượt.
- Rủi ro và tắt: transcript cũ thiếu metadata. Fallback hiển thị ngắn, đánh dấu chưa rõ kết quả.

### PR-16 · P1 · M · Chat dài, bàn phím và khả năng tiếp cận

- Nguồn: `web/public/app.js:renderMessages,send`, `stream-paint.js`, `approval-focus.js`, `style.css`. Dựa vào kết quả PR-13.
- Làm: sửa điểm nghẽn UI đã đo. Duy trì vị trí cuộn, mở dần lịch sử cũ, nút về cuối, không cướp focus. Alt+A chuyển giữa thẻ chờ, Escape rời thẻ, Tab đến quyết định, Enter chỉ tác động nút có focus. Giảm thông báo lặp cho screen reader. Tách module đúng phần đang sửa.
- Nghiệm thu: hoàn thành 10 kịch bản không chuột, giao diện sáng/tối, zoom 200%, 3 thẻ song song, active tab và background tab. Replay dài không mất text hoặc tự nhảy cuối khi đọc. Đo frame p95 và long task trên cấu hình ghi rõ. Không tuyên bố đạt WCAG toàn app từ bài test này.
- Rủi ro và tắt: mở dần có thể ảnh hưởng tìm kiếm. Fallback render phân trang và tìm trên transcript đầy đủ.

### PR-17 · P1 · M · Hiển thị ngữ cảnh và thay đổi tài khoản

- Nguồn: `orchestrator.mjs`, `token-saver.mjs`, `handoff.mjs`, `web/public/app.js:settingsSaver`, `web/server.mjs`.
- Làm: cho biết provider/model, trạng thái native resume hoặc handoff, phân biệt token đo được với ước tính. Hiện nguyên nhân chuyển, phần lịch sử bỏ qua, constraint giữ lại và trạng thái quyền. Cho chỉnh brief khi thiếu dữ liệu quan trọng. Tôn trọng lựa chọn model và tắt chuyển nền tảng. Không tự chuyển sang endpoint tùy chỉnh ngoài phạm vi người dùng đã chọn.
- Nghiệm thu: 15 tình huống quota/login/session mất, chuyển qua lại, provider không hỗ trợ ảnh hoặc quyền, chat có override. Không làm mất chỉ dẫn, ảnh hoặc quyền một cách âm thầm. Không thêm LLM call chỉ để tạo brief mặc định.
- Rủi ro và tắt: thông tin làm rối UI. Thu gọn chi tiết, vẫn giữ cảnh báo bắt buộc.

**G4.** Đủ bằng chứng native và UI để công bố những luồng đã kiểm chứng, ghi khác biệt còn lại theo provider. Không dùng từ “ngang native” nếu chưa có benchmark tương ứng. Giữ tùy chọn thử nghiệm mặc định tắt khi thiếu bằng chứng.

## 7. Mốc 1.5.1 · Dữ liệu và vận hành

### PR-18 · P1 · M · Đổi máy và vòng đời key

- Nguồn: `transfer.mjs:planExport,exportPack,importPack`, `profiles.mjs:hasApiKey,readApiKey`, `secret-store.mjs`. Metadata tồn tại chưa chứng minh key đọc được.
- Làm: phân biệt absent, available, locked và needsReentry. Không xuất key. Sau import hiển thị tài khoản cần nhập lại hoặc đăng nhập chính thức. Phân biệt gỡ tài khoản khỏi danh sách và xóa bí mật có xác nhận, không đụng login gốc. Không xóa secret người dùng khác hoặc secret còn tham chiếu.
- Nghiệm thu: profile thử A → B, pack không có key hoặc credential, nhập lại rồi chạy được. Test DPAPI, Keychain, Linux có keyring, không có keyring, kho khóa và key cũ. Tắt store có xác nhận, không mất key khi migration lỗi.
- Rủi ro và tắt: mất credential. Tắt thao tác xóa khỏi kho và migration tự động nếu chưa xác minh ownership.

### PR-19 · P2 · S/M · Quản lý worktree Probe tồn đọng

- Nguồn: `team.mjs:runTeam`, `worktree.mjs`, `web/server.mjs`, UI dự án. Hai worktree được giữ khi không chọn được nhưng khó tìm lại.
- Làm: hiển thị trong dự án hoặc Diagnostics, lưu metadata local theo repo/chat/task, thời điểm, lý do giữ, trạng thái dirty và đường dẫn. Cho mở, xem diff và dọn từng mục do ACVX tạo sau xác nhận.
- Nghiệm thu: sau restart vẫn liệt kê đúng hai bản, nhận diện thư mục đã mất hoặc đang sử dụng. Không xóa worktree ngoài ACVX, đang chạy, chưa rõ ownership hoặc có sửa đổi chưa được bảo toàn. Không tự merge.
- Rủi ro và tắt: xóa nhầm dữ liệu. Có thể tắt riêng nút dọn, giữ danh sách read-only.

### PR-20 · P2 · S/M · Diagnostics và hướng dẫn khôi phục

- Nguồn: `stats.mjs`, `turn-timing.mjs`, trang Báo cáo, README, README.vi.md. Cập nhật cả tương thích Node và khác biệt desktop/CLI.
- Làm: gom n, p50/p95, warm miss, failover, Stop, unknown delivery, unverified, key cần nhập lại và worktree chưa xử lý. Xuất bản chẩn đoán cục bộ đã lọc, người dùng xem trước. Ghi cách xử lý lỗi và tắt capability theo từng provider. Không thêm dashboard độc lập nếu trang hiện tại đủ chỗ.
- Nghiệm thu: 10 fixture lỗi có hướng xử lý, 0 prompt/key/path cá nhân trong export mặc định. Kiểm tra README tiếng Anh/Việt, hướng dẫn upgrade, rollback, hỗ trợ CLI và giới hạn còn lại.
- Rủi ro và tắt: lộ dữ liệu. Tắt export, giữ xem nội bộ.

**G5.** Khôi phục sau đổi máy được trên profile thử. Không đưa credential vào pack. Người dùng tìm được việc chưa xác nhận, trạng thái key và worktree tồn đọng sau restart.

## 8. Mốc 1.5.2 · Đo chất lượng và chi phí

### PR-21 · P1 · M · Sổ chi phí theo attempt

- Nguồn: `team.mjs:runAgent,track`, `runners.mjs:turnTokens,claudeTurnCost`, `tools/acvx-eval.mjs:plain,viaAcvx,summarize`. Nhánh track chỉ cộng một số lượt thành công, usage thiếu có thể bị quy về 0.
- Làm: ghi tách từng attempt, worker, reviewer, Probe, retry, failover, aborted. Dùng ID chống cộng hai lần. Phân biệt usage theo call, theo turn và lũy kế session. Tách uncached input, cache write/read, output, cost reported, cost estimated và unknown. Không mặc định USD bằng chi phí thực trả trên gói thuê bao.
- Nghiệm thu: fixture có usage lỗi, failover và retry phải khớp tổng nguồn, 0 cộng trùng. Nếu không đủ usage, báo tỷ lệ thiếu và không công bố so sánh chi phí như số chính xác. Không tăng số lần gọi model để đo.
- Rủi ro và tắt: schema provider đổi. Đánh dấu unknown và giữ hành vi chat.

### PR-22 · P1 · L · Bộ đánh giá từ 20 lên 50 task

- Nguồn: `tools/eval-tasks.mjs`, `tools/acvx-eval.mjs`, `test/eval-tasks.test.mjs`. Giữ 20 task cũ làm regression, thêm 8 bugfix nhiều file, 5 refactor có ràng buộc, 5 chat 10–20 lượt, 5 failover, 7 task khó có thể chia việc.
- Làm: hidden check độc lập trong workspace tạm. Kiểm tra cả yêu cầu cấm, diff ngoài phạm vi và test regression. Không đưa đáp án vào prompt. Dành tối thiểu 10 task mới làm holdout, chỉ dùng sau khi chốt cấu hình. Mỗi mode có deadline tương đương. Randomized block theo task/seed, ghi thứ tự, version CLI, model, effort, policy, trạng thái cache và transport.
- Chạy Native, Normal, Balanced, Maximum trên task tương thích. Team so với solo trên nhóm khó. Learning ON/OFF cùng baseline trên task có lesson liên quan. Claude và Codex tách riêng. Failover so hai chiến lược bàn giao dưới cùng kịch bản, không ép native làm tính năng không có. Đo latency tuần tự, cold/warm riêng. Ưu tiên pilot nhỏ trước. Ước tính số lượt và chi phí tối đa, chỉ dùng quota thật trong ngân sách người dùng đã duyệt.
- Nghiệm thu: 50 task đều có negative/positive control, mỗi mode xuất được JSONL không có dữ liệu riêng, seed tái lập và báo cáo bootstrap ghép cặp theo task. Tối thiểu 3 lần/mode cho nhóm dùng để quyết định mặc định nếu ngân sách cho phép. Thiếu lượt thì ghi exploratory, không suy diễn. Chạy ít nhất 10 phiên chuyển agent thật khi được phép.
- Rủi ro và tắt: tốn quota hoặc benchmark bị học thuộc. Có dry-run, chạy theo tập con và dừng cứng theo ngân sách, không tự chạy benchmark trả phí trong CI.

### PR-23 · P1 · M · Chốt mặc định bằng kết quả

- Nguồn: `stats.mjs:hintUsed`, `web/public/app.js`, `token-saver.mjs`, `config.mjs`. 241/490 là độ tương đồng có điều kiện. Không coi đó là số lần bấm dùng.
- Làm: tính suggestion sent-after-accept / shown, accepted / shown, sửa sau accept và không phản hồi. Không gộp người tự gõ tương tự vào accepted. Đo token overhead từng ghi chú ACVX bằng ablation có đối chứng. Kiểm tra riêng Normal, Balanced và Maximum, không cộng chi phí cache sai.
- Nghiệm thu: báo cáo ghi sample, khoảng tin cậy, nhóm task hưởng lợi, tác hại và lựa chọn giữ/tắt. Không đổi mặc định từ một người dùng hay khi chưa đủ chứng cứ. Nếu gợi ý ít được dùng, thử tắt trên nhóm tự nguyện và đo tác động. Giữ công tắc riêng. Không tuyên bố tiết kiệm khi CI còn bao gồm 0.
- Rủi ro và tắt: thay thói quen người dùng. Giữ override theo chat/profile, cho quay lại cấu hình cũ.

**G6.** Có baseline có thể tái lập, phân biệt chi phí đã biết và thiếu, có kết quả chế độ mặc định. Nếu không có quota, hoàn tất harness và báo cáo dry-run, giữ G6 ở trạng thái chờ kiểm chứng thật. Không dùng dry-run để mở mặc định mới.

## 9. Mốc 1.6.0 · Team và Learning đáng tin cậy

### PR-24 · P1 · M · Ngân sách Team theo toàn bộ lượt

- Nguồn: `team-budget.mjs:teamBudget`, `team.mjs:budget,taskScheduler,runAgent`. Đã có trần parallel/probe, quota chưa biết được tính như 0% đã dùng. Chưa đủ để giới hạn tổng chi phí.
- Làm: giữ giới hạn người dùng là trần. Thêm giới hạn tùy chọn cho số lần gọi, thời gian, vòng sửa và token ước tính. Tính cả planner, reviewer, retry, A/B và các worker vừa được điều phối. Dành ngân sách review trước khi mở nhánh mới. Quota unknown/stale hiển thị riêng, không coi là còn dồi dào để tự Probe. Đặt ngân sách trước khi chạy song song, đối soát ở cuối.
- Nghiệm thu: planner đề xuất vượt trần, hai worker cùng xin slot cuối, quota đổi giữa lượt, hết tiền trước review, một tài khoản không có quota. 0 khởi chạy mới vượt trần call/parallel đã biết. Token provider chỉ báo sau lượt phải ghi là soft cap và báo overshoot thật. Hết ngân sách thì lưu tiến độ và trả unverified nếu thiếu review.
- Rủi ro và tắt: task chưa hoàn thành. Tắt tự điều phối nâng cao, giữ giới hạn cấu hình và chế độ solo.

### PR-25 · P1 · M · Hạn chế Probe và kiểm tra sau merge

- Nguồn: `team.mjs:runTeam`, `team-probe.mjs:selectorPrompt,parseSelection`, `worktree.mjs`. Team trên bộ task nhỏ được báo cáo dùng khoảng 3,18 lần token/task đạt so với Normal. Chưa có bằng chứng tương ứng trên task khó.
- Làm: solo mặc định cho việc nhỏ. Giữ lựa chọn Team thủ công. Probe cần đủ ngân sách, worktree phù hợp và lý do cụ thể. Hỗ trợ lựa chọn không nhận bản nào nếu cả hai hỏng. Kiểm tra diff, test trên revision sau merge và trạng thái bị chặn của task phụ thuộc. Reviewer không tự phê duyệt quyền. Không tự chạy lệnh ngoài policy của người dùng.
- Nghiệm thu: 0 merge khi bản chọn chưa hợp lệ, conflict hoặc cả hai sai. Không học từ lựa chọn thiếu bằng chứng. A/B cùng đạt thì ưu tiên thay đổi đơn giản theo tiêu chí task. Đo số task cải thiện, token tăng thêm, số vòng sửa và undo. Chỉ cho tự chọn Team nếu G7 đủ số liệu.
- Rủi ro và tắt: chậm, tăng token. Tắt riêng Probe, giữ Team thủ công và solo.

### PR-26 · P1 · L · Đánh giá lesson có đối chứng

- Nguồn: `team-experience.mjs:alike,compare,lessonStats,muteWorse`, `team-evidence.mjs`, `learning/`. Tái hiện trong cùng kind và provider với dữ liệu sau.

| Độ khó | Có lesson | Không lesson |
|---|---:|---:|
| Khó | 18/36 | 1/4 |
| Dễ | 4/4 | 32/36 |
| Gộp | 22/40 | 33/40 |

- Làm: ghi đặc trưng có trước khi chạy như task kind, provider/model, độ lớn workspace, phạm vi công việc dự kiến, số dependency. Không dùng số vòng sửa hoặc kết quả sau khi chạy để suy ra độ khó đầu vào. Tránh phân nhóm quá nhỏ. Thiếu overlap, nhiều lesson cùng lúc hoặc thay model thì đánh dấu confounded/insufficient. Với lesson tùy chọn, dùng holdout ngẫu nhiên có seed khi được bật. Không giữ lại chỉ dẫn bắt buộc, quy tắc an toàn hoặc ràng buộc người dùng khỏi nhóm đối chứng.
- Đánh giá theo outcome đã sửa ở PR-09, ưu tiên test cùng scope, user correction và undo có lý do. Reviewer AI là tín hiệu phụ. Phân biệt observed association với hiệu quả nhân quả. Quyết định theo đợt định trước, kiểm soát việc nhìn dữ liệu lặp lại. Các mốc insufficient, suspected_worse, confirmed_worse phải hiển thị được.
- Nghiệm thu: phản ví dụ trên không được tự mute. Chạy ≥1.000 seed cho từng nhóm tốt, trung tính, xấu và confounded. Công bố false mute, phát hiện lesson xấu, thời gian ra quyết định và tỷ lệ thiếu bằng chứng. Mục tiêu đề xuất false mute ≤1%, phát hiện ≥80% trong kịch bản đủ mẫu có hiệu ứng xấu định trước. Không tối ưu bằng cách tắt toàn bộ quyết định. Chưa có đối chứng thực đáng tin thì auto-mute vẫn tắt.
- Rủi ro và tắt: mẫu cá nhân ít. Dùng shadow và mute thủ công, không xóa lesson.

### PR-27 · P1 · M · Kiểm soát trí nhớ và quyền quên

- Nguồn: `learning/client.mjs`, `learning/store.mjs`, `team-experience.mjs`, `web/public/learning.js`. Giữ hai kho lưu và UI chung.
- Làm: mỗi lesson có scope, nguồn, evidence, lần áp dụng, phản ví dụ, phiên bản và lý do tạm tắt. Hiển thị được lesson nào đã ảnh hưởng đến một turn. Cho xem, sửa, mute, xóa, loại chat/project khỏi học. Chống học lại từ cùng nguồn đã bị loại khi reindex. Dữ liệu không đáng tin không được nâng thành system rule hay quyền dùng tool. Ưu tiên chỉ dẫn hiện tại của người dùng. Không lưu bí mật trong evidence.
- Nghiệm thu: 0 chèn sai project trong ≥100 fixture, tắt learning không chèn lesson, xóa không tái xuất hiện sau restart/reindex từ nguồn đã loại. Tách rõ xóa lesson và xóa transcript. Mute có hiệu lực ngay với lượt mới. Giới hạn số lesson và token chèn, đo overhead.
- Rủi ro và tắt: mất cá nhân hóa. Tắt injection, giữ quản lý dữ liệu và export an toàn do người dùng yêu cầu.

### PR-28 · P1 · M · Nghiệm thu phát hành 1.6.0

- Nguồn: báo cáo G1–G6, CI, release workflow, README, hướng dẫn upgrade và công cụ eval.
- Làm: chạy lại regression trên HEAD sau cùng, so với v1.4.30 và native cùng phiên bản CLI phù hợp. Test nâng cấp từ 1.4.30 và bản ổn định gần nhất với dữ liệu thử, tắt từng tính năng rủi ro, kiểm tra uninstall/reinstall không mất dữ liệu. Chốt ma trận hệ điều hành, provider, transport, tính năng mặc định, giới hạn và cách khôi phục. Lập release candidate local. Chỉ phát hành khi được phép riêng.
- Nghiệm thu: báo cáo theo mẫu mục 11, có SHA thực tế, CI từng OS, skip, benchmark, checklist dữ liệu, smoke test, issue còn mở và cách rollback. Không tuyên bố có chữ ký/notarization nếu chưa đối chiếu artifact tương ứng. Không đổi mặc định khi bằng chứng chưa đủ.
- Rủi ro và tắt: regression giữa các mốc. Revert PR độc lập hoặc tắt capability, bảo toàn dữ liệu. Không ép hạ schema nếu bản cũ không đọc được.

**G7.** Không còn lỗi P0 mở. Gate chức năng cốt lõi G1–G5 có bằng chứng theo nền tảng hỗ trợ. Chỉ mở Team tự động trong nhóm task có lợi ích rõ và ngân sách được người dùng chấp nhận. Có thể phát hành với Team thủ công, Probe opt-in và Learning shadow nếu các thử nghiệm nâng cao chưa đạt. Ghi rõ phần chưa đạt, không đánh dấu nghiên cứu đã hoàn thành.

## 10. Chỉ số và điều kiện nghiệm thu

### Điều kiện bắt buộc

| Chỉ số | Ngưỡng kiểm thử |
|---|---|
| Báo đạt khi chưa kiểm chứng | 0 |
| Tự giảm quyền, trả lời sai thread hoặc dùng approval cũ | 0 |
| Ghi key ngoài lựa chọn, mất key cũ khi commit lỗi, ghi đè MCP ngoài sở hữu | 0 |
| Tự gửi lại khi chưa rõ đã nhận, resume sai chat, tự chạy lại sau Stop | 0 |
| Mất pending approval, mất text cuối hoặc trùng message khi reconnect | 0 trên fixture đã quy định |
| Test suite bắt buộc | Không fail. Skip phải có lý do và có bằng chứng thay thế nếu liên quan tính năng hứa hỗ trợ |
| Rollback | Đã thử trên profile tạm, không mất dữ liệu |

### Mục tiêu hiệu năng đề xuất

| Chỉ số | Mục tiêu | Cách đo |
|---|---:|---|
| Chuẩn bị tới trước CLI | p95 <100 ms | Ghi từ khi server nhận turn, gồm snapshot, tách cold/warm và kích thước repo |
| Delta đầu tới UI | p95 <50 ms | Đo clock đã đồng bộ hoặc ghi riêng chặng, giữ số mẫu hợp lệ |
| Warm hit | ≥85% | hit / phiên đủ điều kiện, công bố cả tỷ lệ đủ điều kiện và nguyên nhân loại |
| TTFT warm so native | Chậm hơn ≤200 ms | So cùng định nghĩa first visible text, ghép cặp provider/model/task/OS, báo p50/p95 |
| Context gọn | Giảm ≥15% token/task đạt ở nhóm context dài | Kèm chất lượng và khoảng tin cậy, không dùng làm cam kết chung |
| Team trên task khó | Mục tiêu tăng ≥10 điểm % tỷ lệ đạt | So cùng task, n, chi phí tăng, latency và CI, thiếu mẫu giữ opt-in |

Các KPI hiệu năng là giả thuyết sản phẩm. Không chặn hotfix dữ liệu chỉ vì chưa đạt KPI. Không làm mất checkpoint hoặc nới quyền để giảm latency.

### Công thức bắt buộc cho báo cáo

- Tỷ lệ đạt = số lượt qua kiểm tra độc lập / số lượt được giao. Báo riêng lỗi hạ tầng, timeout, quota và lượt không xác minh được, ghi quy tắc loại mẫu trước khi chạy.
- Token mới/task đạt = tổng uncached input + cache write + output của mọi attempt có usage, đã chuẩn hóa theo provider, chia số task đạt. Không cộng cache write hai lần nếu API đã gộp. Báo coverage và cached read riêng.
- Chi phí/task đạt = tổng cost mọi attempt / số task đạt. Khi mẫu số bằng 0 trả N/A. Thiếu usage thì báo tổng đã ghi nhận, không coi missing là 0.
- Tỷ lệ unverified = lượt Team không kết luận / lượt Team cần review. Hiển thị riêng cancelled.
- Tỷ lệ gợi ý được gửi = số suggestion được chấp nhận rồi gửi / số suggestion thực sự hiển thị. Tin tương tự tự gõ là metric khác.
- So sánh nhóm bằng bootstrap ghép cặp theo task, không coi các lần lặp cùng đề là đề độc lập. Báo cả khác biệt tuyệt đối và tương đối. Không suy ra tương đương từ việc không phát hiện khác biệt.

## 11. Quy trình kiểm tra và bàn giao

Lệnh kiểm tra cơ bản tại root, điều chỉnh theo workflow hiện hành. Xác nhận test dùng profile tạm trước khi chạy. Chạy test mục tiêu trước toàn suite. Không cài dependency mới vào app chính.

~~~bash
git status --short --branch
git rev-parse HEAD
node --version
node --test test/team-verdict.test.mjs
node --test test/codex-approvals.test.mjs test/codex-steer.test.mjs
node --test test/gemini-browser.test.mjs test/secret-store.test.mjs
node --test test/stream-resume.test.mjs test/slow-page.test.mjs
node --test test/handoff-brief.test.mjs test/team-evidence.test.mjs
node --test "test/*.test.mjs"
git diff --check
git diff --stat
~~~

Remote có package riêng. Dùng đúng lệnh trong workflow tại thư mục remote khi có thay đổi liên quan và môi trường cho phép. Khi không có CI cho SHA mới, ghi CI chưa chạy. Không dùng trạng thái xanh của tag cũ làm bằng chứng cho diff mới.

### Bảng theo dõi bắt buộc

| PR | Trạng thái | File/hàm | Tái hiện trước | Sau sửa | Thật/giả lập | Rủi ro còn lại | Cách tắt |
|---|---|---|---|---|---|---|---|
| 01 | Chưa kiểm tra | | | | | | |

Trạng thái hợp lệ: chưa kiểm tra, đang làm, đã có và xác nhận, đã sửa chờ kiểm chứng, đạt, bị chặn, hoãn có lý do. Không đánh dấu đạt nếu tiêu chí yêu cầu môi trường thật mà chỉ có mock.

### Mẫu báo cáo sau mỗi mốc

1. HEAD, phiên bản CLI/Node/OS, phạm vi và các PR thay đổi.
2. Kết quả từng PR, đường dẫn file/hàm, test hỏng trước và đạt sau. Nếu không tái hiện được thì nêu quan sát và lý do.
3. Tổng test pass/fail/skip theo OS, tên test bị bỏ qua, điều kiện môi trường. Phân biệt local, CI, runner giả, native thật và Tauri thật.
4. Bảng metric trước/sau có n, cách tính, nhiễu và giới hạn. Không dùng số dự kiến làm kết quả.
5. Regression, dữ liệu bị tác động, flag, rollback và bằng chứng đã thử.
6. Kết luận gate đạt, chưa đạt hoặc bị chặn. Việc độc lập tiếp theo và phần cần quyết định của chủ dự án.

### Không đưa vào roadmap này

- Viết lại giao diện, đổi framework, thêm dịch vụ cloud hoặc model riêng.
- Tách file chỉ để giảm số dòng, thêm dashboard riêng cho từng tính năng hoặc thay đổi tên CLI.
- Tự bật Probe, tự nâng quyền, tự cài plugin, tự sửa code sản phẩm bằng lesson hoặc tự phát hành.
- Đưa dữ liệu dự án, history, prompt hay credentials ra khỏi máy để đo.

**Điểm bắt đầu:** kiểm tra HEAD, lập trạng thái 28 PR, tái hiện PR-01 và sửa ngay trên nhánh làm việc an toàn. Nếu PR-01 đã được xử lý, xác nhận bằng test rồi chuyển sang mục chưa hoàn tất tiếp theo.
