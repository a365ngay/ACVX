# ACVX — Many agents. One workspace.

<img src="outputs/brand-acvx/acvx-mark.svg" width="72" alt="ACVX">

[English](README.md) · **Tiếng Việt**

**[ACVX · Bản mới nhất](https://github.com/a365ngay/ACVX/releases/latest)** · [Cài đặt](#cài-đặt) · [Desktop](desktop/README.md) · [Đóng gói](.github/workflows/desktop.yml) · [☕ Mời mình ly cà phê](#mời-mình-ly-cà-phê)

[![Tải Windows x64 (.exe)](docs/downloads/exe.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) [![Tải macOS Apple Silicon (.zip)](docs/downloads/zip.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) [![Tải Debian / Ubuntu x64 (.deb)](docs/downloads/deb.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) [![Tải Linux x64 (.AppImage)](docs/downloads/AppImage.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage)

Bản macOS do IOC ký và được Apple xác thực · [SHA-256](https://github.com/a365ngay/ACVX/releases/latest/download/SHA256SUMS-desktop.txt)

### Một workspace cho mọi AI coding agent.

**ACVX** là ứng dụng desktop miễn phí, mã nguồn mở giúp developer quản lý nhiều AI coding agent, tài khoản và dự án trong cùng một giao diện. Sử dụng CLI và tài khoản của chính bạn, tiếp tục công việc qua các phiên, phối hợp nhiều agent và kiểm soát những thay đổi AI thực hiện trên mã nguồn.

**Phiên bản hiện tại: [v2.6.0](https://github.com/a365ngay/ACVX/releases/tag/v2.6.0)** · MIT · Local-first · Windows / macOS / Linux

## Vì sao chọn ACVX?

- **Một workspace, nhiều agent:** không phải chuyển liên tục giữa terminal, ứng dụng và tài khoản.
- **Điều phối tài khoản:** tự chuyển sang tài khoản đủ điều kiện khi gặp giới hạn quota hoặc lỗi đăng nhập, với ngữ cảnh bàn giao và quyền truy cập được kiểm soát.
- **Tự chạy tiếp khi có quota (mặc định tắt):** bật ở **Cài đặt → Điều phối**. Khi mọi tài khoản đều hết quota, lượt đang làm chờ và tự chạy tiếp lúc có tài khoản dùng lại được; tin bạn gửi thêm đi sau lượt đó. ACVX giữ máy không tự ngủ trong lúc chạy và chờ. Không tự chạy tiếp khi phải chờ hơn 24 giờ, khi có bước chưa rõ kết quả, với lượt nhóm hoặc bước của quy trình.
- **Lịch sử theo dự án:** tìm lại cuộc trò chuyện từ nhiều CLI và IDE, tiếp tục bằng agent phù hợp.
- **Kiểm soát mã nguồn:** xem diff, duyệt công cụ, hoàn tác theo checkpoint và cô lập công việc nhóm bằng Git worktree.
- **AI học từ phản hồi:** lưu bài học theo dự án, cho phép người dùng xem, sửa, tắt hoặc quên bài học.
- **Không thêm phí ACVX:** dùng subscription hoặc API key hiện có; phí và giới hạn của nhà cung cấp vẫn áp dụng.

## Tính năng

### 🤖 Agent và điều phối tài khoản

| Agent | Kết nối |
| --- | --- |
| Claude Code | Đăng nhập Claude CLI |
| Codex | Đăng nhập Codex CLI |
| Antigravity | Tài khoản Google cá nhân; một tài khoản trên mỗi người dùng hệ điều hành |
| Gemini | API key |
| ZCode | Đăng nhập ZCode (Windows) |
| GLM, DeepSeek | API key qua Claude Code |
| Custom | API tương thích Anthropic qua Claude Code |

- Chọn agent, model và effort theo chat; quản lý nhiều tài khoản khi nền tảng hỗ trợ, xem quota còn lại và thời điểm reset khi có dữ liệu.
- **Lịch sử quota trên máy (mặc định tắt, tài khoản Codex):** bật ở **Cài đặt → Tài khoản & model**. Thẻ tài khoản cho biết giữa hai lần hỏi, quota giảm bao nhiêu điểm % và ACVX ghi nhận mấy lượt trong lúc đó, ví dụ "14:00–15:00 · quota giảm 12 điểm % · ACVX ghi nhận 10 lượt". Có thể gồm hoạt động ngoài ACVX. ACVX không suy ra một lượt tốn bao nhiêu, vì nhà cung cấp không công bố cách đổi. Giữ tối đa 30 ngày, không có email, không gửi đi đâu.
- Điều phối theo ưu tiên, mức sử dụng hoặc thời điểm reset; giới hạn tài khoản theo dự án.
- Bảng chọn agent gợi ý tài khoản phù hợp hơn khi có lý do rõ ràng, và nêu lý do đó. ACVX không bao giờ tự đổi theo gợi ý.
- Failover ưu tiên cùng nền tảng rồi mới chuyển nền tảng nếu được bật. Ngữ cảnh bàn giao có giới hạn, hiển thị phần bị lược và cho phép chỉnh ràng buộc cần giữ. Không tự gửi lại tin khi chưa rõ agent đã nhận.
- Giữ tiến trình Claude và Codex giữa các lượt khi phù hợp; hỗ trợ cài CLI còn thiếu nếu có trình cài tương thích.
- Cập nhật Claude Code, Codex và Gemini CLI ngay trong Cài đặt (bản cài bằng npm), chỉ khi không có lượt nào chạy. Bản mới không chạy được thì ACVX trả lại bản cũ. Tự cập nhật là tùy chọn, mặc định tắt.

### 💬 Chat và kiểm soát thay đổi

- Streaming, danh sách việc, subagent, tác vụ nền, trạng thái công cụ và thẻ cho phép/từ chối; hành vi quyền phụ thuộc CLI.
- Gửi thêm tin và tệp khi agent đang làm; sửa tin còn trong hàng chờ, dừng lượt và giữ phần đã thực hiện.
- **Thử lại, Sửa:** chạy ngay trong chat đang mở, như ứng dụng Claude. Hội thoại quay về ngay trước tin đó rồi gửi lại tin (nguyên văn hoặc đã sửa) cùng tệp đính kèm; các tin sau nó rời khỏi chat. Phiên của agent lùi theo: Claude (và các dịch vụ chạy qua Claude Code) mở lại phiên tại đúng điểm đó, Codex chạy tiếp trong một nhánh của luồng từ trước lượt ấy. Gemini CLI, Antigravity, ZCode, hoặc Codex không dùng app-server, mở phiên mới kèm phần hội thoại còn lại. Tệp mà các lượt bị bỏ đã đổi: ACVX hỏi giữ nguyên hay hoàn tác.
- **Rẽ nhánh:** tạo chat mới gồm lịch sử đến tin đó và câu trả lời của nó, giữ nguyên chat gốc. Agent mở phiên mới với ngữ cảnh trước đó.
- Đính kèm tối đa 10 mục, kéo thả thư mục (tối đa 5.000 tệp mỗi thư mục), dùng `@` chọn tệp và `/` chọn skill.
- Xem diff từng tệp dạng gộp hoặc song song, mở trong VS Code, hoàn tác tệp hoặc lượt bằng checkpoint riêng khi an toàn. Xóa chat vào thùng rác và khôi phục; không xóa khi lượt đang chạy.
- **Đã kiểm chứng hay chưa:** thẻ thay đổi cho biết kết quả đã được kiểm tra chưa, dựa trên lệnh test hoặc build đã chạy thật chứ không dựa vào lời agent: đã kiểm chứng, đạt một phần, chưa kiểm chứng hoặc kiểm tra thất bại. Đặt được lệnh kiểm tra cho từng dự án.
- **Đối chiếu lời agent:** dưới câu trả lời, ACVX so những câu như "tất cả test đều đạt" hay "đã sửa `a.js`" với các bước, mã thoát, số test và tệp mà chính ACVX ghi nhận. Thẻ cũng nêu tệp đã đổi mà câu trả lời không nhắc, test thất bại mà không nói, và việc trong danh sách của bạn có thể bị sót. Dùng luật cố định, không hỏi AI, không tốn token; đọc được tiếng Việt và tiếng Anh, có thể bỏ sót. Có thể bật để ACVX tự hỏi lại agent một lần (mặc định tắt, tốn thêm một lượt). Kết quả vào nhật ký nối chuỗi băm theo từng chat: `acm claims` cho biết nhật ký có bị sửa sau đó không (không phải chữ ký số).
- Đóng cửa sổ không nhất thiết dừng lượt; phục hồi sau gián đoạn khi đủ điều kiện, yêu cầu xác nhận nếu không chắc chắn. Thông báo Windows khi hoàn tất, lỗi hoặc cần duyệt.
- **Nghiệm thu:** danh sách những gì việc này phải đạt, lấy từ tin nhắn của bạn và do bạn sửa. Mỗi dòng được chứng minh bằng lệnh kiểm tra của dự án, bằng lệnh riêng, hoặc do bạn tự xem. Kết quả chỉ đúng với các tệp lúc kiểm tra: tệp đổi thì dòng đó báo rõ và cần kiểm tra lại. Có thể nhờ một agent không tham gia đọc mã nguồn theo danh sách; lời của nó chỉ là ghi chú, không bao giờ tự đánh dấu đạt.
- **Chuyển việc sang agent khác:** ACVX dừng agent đang chạy, chờ nó kết thúc hẳn, rồi đưa cho agent mới bản bàn giao bạn sửa được. Bước có thể đã chạy được nêu tên và bạn xác nhận trước khi đi tiếp.
- Khi lượt bị ngắt (ACVX tắt, hết quota, mất đăng nhập), bước chưa rõ đã chạy hay chưa không bao giờ tự chạy lại: ACVX nêu tên bước đó và chờ bạn. Tài khoản tiếp theo được báo những bước đã xong.

### 📂 Dự án và lịch sử

- **Bảng việc:** những gì đang chờ bạn ở mọi dự án, đang chạy và vừa xong. Cho phép hoặc từ chối ngay tại đó. Hai chat cùng sửa một tệp trong lúc chạy đều được báo.
- **Bản tin hằng ngày (mặc định tắt):** mỗi ngày một lần, ngay trên Bảng việc: việc chờ bạn, việc lỗi và số lượt đã xong của các dự án bạn chọn. Chỉ được làm khi ACVX đang mở, không dùng AI và không gửi gì đi.
- **Gói duyệt (mặc định tắt):** ACVX chạy lệnh kiểm tra của dự án trên một bản sao sạch của đúng các tệp mà một lượt đã đổi. Bạn xem thay đổi, lệnh, kết quả và kết quả đó còn đúng không, rồi duyệt hoặc trả lại. Kết quả đã cũ thì không duyệt được. Quyết định chỉ được ghi lại: không commit, không push.
- Gom chat ACVX và lịch sử từ Claude, Codex, Gemini, Antigravity, ZCode, VS Code (Copilot Chat) và Cursor theo thư mục dự án.
- Tìm kiếm toàn văn không cần dấu, cập nhật chỉ mục, mở lại phiên hoặc chuyển ngữ cảnh sang agent khác. Khả năng tiếp tục phiên gốc phụ thuộc provider.
- **Đổi thư mục của dự án** sau khi đã chuyển hoặc đổi tên thư mục: chat, tên, tài khoản, mốc hoàn tác, bài học và lịch sử Claude, Codex, Gemini đi theo.
- **Mang một dự án sang máy khác:** để lịch sử vào thư mục dự án, chép cả thư mục, thêm nó ở máy kia là nhận lại được, đường dẫn tự đổi. Cũng xuất/nhập được toàn bộ dữ liệu; không xuất thông tin đăng nhập hoặc API key.
- **Dọn dung lượng khi bạn đồng ý:** xem trước những gì sẽ rời kho hoàn tác rồi mới dọn, hoặc bật tự dọn mỗi ngày. Ba thay đổi mới nhất của mỗi dự án luôn được giữ; chat và tệp của dự án không bị đụng tới.

### 👥 Đội agent

```text
Yêu cầu → Planner → Workers song song → Reviewer / Test → Fix → Kết luận
```

- Phân vai theo agent/tài khoản; preset Mặc định, Jira BA → Dev → Test, Bug fix, UI, Website, Slides, Video và preset tùy chỉnh.
- Cô lập task bằng Git worktree khi được cấu hình; xem bản sao, giữ bản vá trước khi xóa và xử lý xung đột.
- Task nêu cùng một tệp thì chạy lần lượt. Nếu hai agent vẫn sửa cùng tệp một lúc, ACVX báo ngay và nhờ reviewer xem lại. Task hỏng hoặc bị dừng vẫn giữ phần đã làm. Khi các task dùng chung một thư mục, tệp do lệnh sửa không được phát hiện.
- **Cổng tích hợp (mặc định tắt):** ACVX tự chạy lệnh kiểm tra của dự án trên kết quả đã gộp trước mỗi vòng review; chưa qua thì nhóm không được tính là đạt. Hoặc cho nhóm làm trong một bản sao: bạn xem toàn bộ thay đổi và kết quả kiểm tra rồi áp dụng hoặc bỏ. Tệp không còn khớp được nêu tên và để nguyên.
- **Làm tiếp từ chỗ bị ngắt:** kế hoạch và từng task đã xong được lưu trên đĩa. Sau khi mở lại, nhóm không lập kế hoạch lại và không làm lại phần đã xong; task đang dở thì hỏi bạn.
- **Trên Bảng việc:** mỗi nhóm đang làm gì trong dự án, ai giữ task và tệp nào, task nào bị chặn và vì sao, kết quả nào chờ bạn duyệt.
- Giới hạn số lượt gọi; thời gian và token là giới hạn mềm. Kết luận phân biệt đạt, không đạt và chưa kiểm chứng; không coi thiếu review là thành công.
- Tùy chọn thử hai cách cho task khó, review dựa trên bằng chứng; nếu không có bản đủ tốt thì giữ các bản để người dùng quyết định.
- Team và thử hai cách mặc định tắt; phù hợp task phức tạp, không nhất thiết tiết kiệm token cho task nhỏ.

### 🧠 Tự học có kiểm soát

- Tự học cá nhân từ phản hồi trong lịch sử được chọn, chạy hằng ngày hoặc theo yêu cầu; có thể dùng quota tài khoản Claude/Codex.
- Kinh nghiệm thực thi Team ghi nhận thay đổi giúp ích, gây hại, không tác dụng hoặc chưa thể kết luận sau vòng sửa.
- **Ghi nhớ do bạn viết:** điều agent cần nhớ, cho mọi dự án hoặc một dự án. Mọi tài khoản và vai trò trong nhóm đều nhận, kể cả khi tắt tự học. Tạm dừng, sửa, chuyển hoặc xóa được từng mục; câu trả lời cho biết mục nào đã được gửi.
- Bài học theo dự án, có thể xem bằng chứng, sửa, xóa, tắt hoặc quên; chỉ áp dụng bài liên quan khi được bật.
- Đối chứng bài học, tự tắt bài học và đo xem bài học có giúp ích không (so chat có và không có bài học) là tùy chọn thử nghiệm, mặc định tắt. Không fine-tune model nền và không đảm bảo loại bỏ mọi lỗi lặp lại.

### ⚡ Tự động hóa, ngữ cảnh và chi phí

- **Quy trình:** các bước làm đi làm lại, mỗi bước có quyền riêng dù chat đang đặt quyền nào. Quy trình dừng chờ bạn khi có bước chưa đạt hoặc khi agent hỏi. Gõ `/flow`.
- Lịch gửi tin theo ngày, thứ hoặc khoảng thời gian; thư viện skill và MCP dùng chung cho các tài khoản tương thích.
- **MCP server đang chờ tốn rất ít bộ nhớ:** ứng dụng máy tính giữ chỗ cho mỗi server bằng một chương trình nhỏ và chỉ mở server ở lần dùng đầu. Trên Windows, 35 server đang chờ dùng 21 MB bộ nhớ riêng thay vì 785 MB.
- **Hàng việc có giám sát (thử nghiệm, mặc định tắt):** bật cho từng dự án ở **Bảng việc**. Lên trước tối đa 3 việc cho một tài khoản Codex và ghi rõ tệp mỗi việc được sửa. Bạn bấm bắt đầu từng việc; việc chạy trên bản sao riêng của commit hiện tại, không có mạng, không ghi Git, không đọc bí mật của bạn. Bạn xem thay đổi và kết quả kiểm tra trước khi bất cứ thứ gì được ghi vào dự án. ACVX thử các giới hạn này trước mỗi việc; nơi Codex không giữ được thì chỉ lưu kế hoạch, không chạy (Windows không có sandbox elevated của Codex là trường hợp này; macOS giữ được đủ khi thử). Chưa dùng để chạy qua đêm khi không có người.
- Ba chế độ ngữ cảnh: Bình thường, Cân bằng, Gọn nhất; cảnh báo 80% ngân sách, tùy chọn model nhẹ cho yêu cầu ngắn.
- **Đang chờ gì:** khi một lượt chờ quá 2 giây, chat nói rõ đang ở bước nào và đã bao lâu (đợi lượt chụp, ghi trạng thái lần đầu, nối trình duyệt, khởi động agent). Báo cáo có mục **Bạn thường chờ ở đâu?** xếp các bước theo tổng thời gian chờ trong 7 ngày gần nhất; chỉ lưu tên bước và thời gian, trên máy này.
- Báo cáo lượt chạy, thời gian, token và chi phí quy đổi API khi có dữ liệu, kể cả lượt lỗi/dừng/chạy lại; không coi số liệu thiếu là chi phí bằng không. Có ước tính số token do chính ACVX thêm vào.

### 🛠️ Trình duyệt, desktop và điện thoại

- Điều khiển trình duyệt qua profile riêng, remote debugging hoặc extension.
- Điều khiển Android: chat dùng ngay máy ảo có sẵn trên máy bạn, với app và tài khoản đã đăng nhập trong đó; bạn xem và chạm ngay trong ACVX.
- Điều khiển desktop Windows, macOS và Linux (X11) qua MCP (macOS và Linux là thử nghiệm, mặc định tắt) với lớp phủ và tạm dừng khi người dùng thao tác.
- [ACVX Remote](remote/README.md) (thử nghiệm): ghép nối điện thoại, theo dõi chat, gửi tin/ảnh, dừng và duyệt công cụ theo quyền được cấp; Cloudflare tunnel hoặc relay riêng, thông báo đẩy tùy chọn.
- **Bot Telegram (mặc định tắt):** nối bot của chính bạn ở **Cài đặt → Nâng cao → Telegram** rồi ghép tài khoản. Bot báo khi agent chờ bạn duyệt, hỏi bạn, gặp lỗi hoặc xong việc. Giao việc bằng tin nhắn có công tắc riêng: `/chats` chọn chat, `/new` tạo chat mới, `/stop` dừng lượt, bot báo khi lượt xong. Mặc định bot chỉ nói chat số mấy và trạng thái; tên chat, câu trả lời, câu hỏi và tên tệp chỉ được gửi khi bạn bật “Gửi cả nội dung” ở đó. Khi đã bật, nếu agent cần bạn chọn, câu hỏi tới kèm nút bấm; dùng Trả lời (Reply) trên tin đó để trả lời theo ý bạn. Trả lời tin nào về một chat thì vào đúng chat đó. Gửi được ảnh và tệp tới 20 MB, xem trả lời cuối (`/last`), tạo chat ở dự án khác (`/projects`), xem tên tệp đã đổi (`/changes`) và gửi tin tiếp theo mà agent gợi ý bằng một lần bấm. Việc giao qua bot không có quyền rộng hơn chat đó, quyền giao việc được xét lại lúc thực hiện, và duyệt từng bước vẫn làm trên máy tính hoặc trang điện thoại. Trên Linux cần kho mật khẩu của desktop và `secret-tool` (gói `libsecret-tools` trên Ubuntu và Debian, `libsecret` trên Fedora và Arch). ACVX phải đang mở; tin quá 10 phút không được thực hiện. Ai dùng được tài khoản Telegram của bạn thì giao việc được, và tin đi qua máy chủ Telegram, không mã hoá đầu cuối.

### 🔐 Local-first, bảo mật và trải nghiệm

- Tauri 2, Node.js đi kèm bộ cài, 10 ngôn ngữ, 7 theme, tùy chỉnh giao diện và cập nhật có xác minh chữ ký.
- Backend local trên `127.0.0.1`, token riêng mỗi lần chạy; dữ liệu trong `~/.acm`. Nội dung cần xử lý vẫn được gửi đến provider đã chọn.
- **An toàn dữ liệu:** ổ đĩa đầy hoặc thư mục dữ liệu bị khóa giữa lượt thì câu trả lời vẫn được giữ và ghi lại sau. Mất điện làm hỏng một tệp thì tài khoản, cấu hình, dự án và danh sách chat được lấy lại từ bản sao gần nhất, các chat khác vẫn mở được. Nội dung tin nhắn của một chat có bản sao thứ hai khi bạn bật **Chép nội dung chat sau mỗi lượt** trong Cài đặt → Dữ liệu & chuyển máy: chat có tệp bị hỏng hoặc mất được lấy lại từ đó thành một chat mới. Bản sao nằm trên cùng ổ đĩa nên không thay được bản sao lưu ở nơi khác, và tắt cho tới khi bạn bật. Một bản sao chỉ được coi là đã đối chiếu khi đã ghi xong; **Kiểm tra bản sao** so từng phần với chat và báo khi bản sao khác nội dung. Bản sao do 2.1.0 ghi chưa được đối chiếu lại thì được chép lại ở lượt chép kế tiếp.
- **Mở lại an toàn:** khi máy chủ ACVX tự dừng, cửa sổ nói rõ và có nút **Mở lại an toàn**. ACVX không bao giờ tự mở lại. Lịch hẹn, hàng chờ, Telegram và lượt chờ quota bị khóa đến khi bạn thoát chế độ này; danh sách việc bị ngắt cho biết tệp nào đã đổi và yêu cầu có thể đã chạy hay chưa. Khi máy chủ vẫn chạy nhưng gần một phút không trả lời, cửa sổ báo cho bạn: chờ thêm, hoặc bấm **Dừng và mở lại an toàn**. Mỗi thư mục dữ liệu chỉ có một máy chủ, kể cả khi dùng `acm ui`.
- Kho bí mật hệ điều hành tùy chọn (DPAPI, Keychain, Linux keyring), mặc định tắt; không xuất API key khi chuyển máy.
- Báo cáo chẩn đoán tại máy không chứa nội dung chat, key, đường dẫn hoặc tên tài khoản. Nếu máy chủ ACVX tự dừng, công tắc **Ghi lại cách máy chủ ACVX kết thúc** ở đó (mặc định tắt) giữ thời điểm, mã thoát và loại lỗi trên máy này trong 7 ngày; nó không tự mở lại ACVX.
- Lượt có thể sửa tệp chỉ chạy khi ACVX đã lưu được trạng thái để hoàn tác. Lần đầu ở dự án lớn có thể mất vài phút; chat ghi rõ đang chờ gì, và nút Dừng kết thúc việc chờ. Nếu không lưu được, yêu cầu được giữ lại chờ bạn. Cả ổ đĩa hoặc thư mục người dùng không được ghi trạng thái, nên lượt ở đó không hoàn tác được; ACVX có báo.
- Đã thử với tài khoản thật: Claude, Codex và Antigravity trên Windows. Trên macOS và Linux mới kiểm tham số và giao thức của CLI, còn lượt chạy dùng agent giả. Chưa thử: Gemini bằng API key, trình đọc màn hình, ngủ rồi thức. Xem [Releases](https://github.com/a365ngay/ACVX/releases) để biết lịch sử phiên bản.

## Ảnh giao diện

<p align="center"><img src="docs/screenshots/vi/main-graphite.png" width="900" alt="ACVX: chat theo dự án, Claude và Codex chung một lịch sử"></p>

<table>
<tr>
<td width="33%"><img src="docs/screenshots/vi/new-chat.png" alt="Hộp chọn dự án khi tạo chat mới"></td>
<td width="33%"><img src="docs/screenshots/vi/settings-accounts.png" alt="Quota từng tài khoản"></td>
<td width="33%"><img src="docs/screenshots/vi/settings-routing.png" alt="Điều phối và nhóm agent"></td>
</tr>
<tr>
<td align="center"><b>Chat mới</b>: chọn dự án gần đây hoặc thư mục bất kỳ</td>
<td align="center">Quota từng tài khoản, tự tạm nghỉ khi hết</td>
<td align="center">Điều phối tài khoản và mẫu nhóm agent</td>
</tr>
<tr>
<td width="33%"><img src="docs/screenshots/vi/main-paper.png" alt="Chủ đề sáng Giấy"></td>
<td width="33%"><img src="docs/screenshots/vi/settings-appearance.png" alt="Cài đặt giao diện"></td>
<td width="33%"></td>
</tr>
<tr>
<td align="center">Chủ đề sáng <b>Giấy</b></td>
<td align="center">Giao diện: 7 chủ đề, màu nhấn, cỡ chữ</td>
<td></td>
</tr>
</table>

<sub>Ảnh chụp bản 1.4.8 trên một máy demo với dữ liệu giả (dự án, chat và tài khoản đều là mẫu).</sub>

## Cài đặt

### Ứng dụng desktop (khuyên dùng)

Xem [hướng dẫn build](desktop/README.md) và [quy trình đóng gói](.github/workflows/desktop.yml).

| Hệ điều hành | Tệp | Ghi chú |
| --- | --- | --- |
| Windows 10/11 x64 | [.exe](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) | Cài cho người dùng hiện tại, không cần quyền admin |
| macOS | [.zip](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) | Apple Silicon (ARM64) |
| Linux | [.deb](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) · [.AppImage](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage) | x64 (AMD64) |

Ứng dụng viết bằng **Tauri 2**: cửa sổ riêng dùng WebView của hệ điều hành, có icon khay hệ thống và mang sẵn Node.js, nên máy đích không cần cài Node. Nếu ACVX đã chạy trên cổng 4317, app dùng lại dịch vụ đó và không ngắt lượt chat đang chạy. Trên macOS, giải nén rồi kéo ACVX vào Applications. Bộ cài Windows chưa ký số nên Windows SmartScreen có thể hỏi lại ở lần đầu. Chi tiết build: [desktop/README.md](desktop/README.md).

Giao diện có **10 ngôn ngữ**: Tiếng Việt, English, 简体中文, 日本語, 한국어, Français, Deutsch, Español, Português, ไทย. Mặc định theo ngôn ngữ hệ thống. Đổi ở biểu tượng quả địa cầu trên thanh bên hoặc **Cài đặt → Giao diện**. Nội dung chat, tên dự án và tên tài khoản giữ nguyên.

### Từ mã nguồn (dòng lệnh)

```powershell
git clone https://github.com/a365ngay/ACVX.git
cd ACVX
npm link            # để gõ được lệnh `acm` ở mọi nơi (hoặc dùng: node bin/acm.mjs ...)
acm init            # nhận tài khoản Claude/Codex đang đăng nhập sẵn, dựng ~/.acm/shared
acm index           # nạp toàn bộ lịch sử Claude + Codex + Gemini vào chỉ mục (lần đầu vài phút)
```

`acm init` **không di chuyển hay copy** dữ liệu: `~/.acm/shared/...` là junction trỏ về `~/.claude`, `~/.codex`.

## Điều khiển từ điện thoại

[ACVX Remote (thử nghiệm)](remote/README.md) dùng Relay riêng và PWA. Trên PC, mở chat rồi vào **Cài đặt → Nâng cao → Điện thoại** để tạo QR và duyệt thiết bị. Mặc định chỉ xem. Chọn tối đa 20 chat. Có thể cấp riêng quyền điều khiển (gửi tin, ảnh, dừng lượt) và quyền duyệt công cụ từng lần. Điện thoại có thể bật thông báo đẩy. Chọn **Bật truy cập điện thoại** để ACVX tự chạy Relay qua Cloudflare quick tunnel, hoặc cài `npm ci --prefix remote` và dựng máy chủ HTTPS riêng nếu cần địa chỉ cố định.

## Kết nối thêm agent

Mở **Cài đặt → Tài khoản**, chọn loại agent và đặt tên riêng cho từng tài khoản.

| Agent | Cách kết nối |
| --- | --- |
| Antigravity | Bản thay thế Gemini CLI của Google, là cách dùng **tài khoản Google cá nhân**. Lần đăng nhập đầu, ACVX tự cài Antigravity CLI (`winget install Google.AntigravityCLI`) rồi mở trang đăng nhập Google. Mỗi người dùng máy tính có một tài khoản Antigravity (đăng nhập lưu trong kho khoá của hệ điều hành). Hạn mức tuần hiện như các tài khoản khác. |
| Gemini | **Chỉ dùng API key.** Lấy key ở [Google AI Studio](https://aistudio.google.com/apikey) rồi dán khi thêm tài khoản; ACVX tự cài `@google/gemini-cli` nếu máy chưa có. Google đã ngừng cho tài khoản Google cá nhân đăng nhập Gemini CLI: tài khoản Google cá nhân hãy thêm loại **Antigravity**. |
| GLM | Cài Claude Code và nhập API key của Z.ai. |
| DeepSeek | Cài Claude Code và nhập API key của DeepSeek. |
| Tuỳ chỉnh | Cài Claude Code, nhập URL gốc của API tương thích Anthropic, tên model và API key. |

API key nằm trong file chỉ bạn đọc được. Muốn cất trong kho bí mật của hệ điều hành (Windows DPAPI, macOS Keychain, keyring của Linux), bật **Cài đặt → Tài khoản & model → Nơi cất API key**. Tắt đi thì key trở lại file.

GLM, DeepSeek và dịch vụ tuỳ chỉnh dùng Claude Code để chạy công cụ. Khi chuyển agent, nội dung chat có thể được gửi đến dịch vụ mới. Chỉ bật các tài khoản được phép xử lý dữ liệu dự án.

ACVX lưu key trong tệp `acvx-key.json` của từng tài khoản. Bảo vệ thư mục này và nhập lại key sau khi chuyển máy. Nên nhập key trên giao diện để tránh lưu trong lịch sử lệnh. CLI hỗ trợ `acm profile add <tên> --provider gemini|glm|deepseek|custom` và `acm profile key <tên> <key>`. Với dịch vụ tuỳ chỉnh, thêm `--base-url` và `--model`.

## Cửa sổ Windows khi chạy từ CLI

```powershell
node bin/acm.mjs install-app     # tạo shortcut "ACVX" ở Start Menu + Desktop (một lần)
```

Bấm **acm** ở Start Menu/Desktop: server chạy ngầm trên `127.0.0.1:4317` (không hiện cửa sổ console) và giao diện
mở trong một cửa sổ Edge riêng (không tab, không thanh địa chỉ, có icon riêng trên taskbar). Đóng cửa sổ khoảng
1–2 phút mà không có lượt chat hay đăng nhập nào đang chạy thì server tự tắt. Bấm lại shortcut khi server còn chạy
thì chỉ mở thêm cửa sổ. Lần đầu chưa có `acm init` thì app tự init.

Khi app chạy, khay hệ thống Windows (góc phải taskbar, có thể nằm trong mũi tên ^) có **icon acm**: rê chuột để
xem acm đang chạy mấy lượt chat/đăng nhập, bấm trái để mở cửa sổ, chuột phải có **Mở acm** và **Tắt acm**. Tắt khi
đang có lượt chạy thì acm hỏi lại, đồng ý thì các lượt đó dừng. Server tắt (tự tắt khi rảnh hoặc bấm Tắt acm) thì
icon cũng mất. Windows 11 cho icon của app mới vào nhóm icon ẩn (nút ^): lần đầu acm hiện một thông báo chỉ chỗ,
kéo icon từ nhóm ẩn ra taskbar để luôn thấy. Chạy `acm ui` (chỉ server) không có icon. Icon là một tiến trình PowerShell ẩn đi kèm, không cần cài gì.

Lượt chat chạy ở server, không phụ thuộc cửa sổ: đóng hoặc tải lại cửa sổ không dừng lượt; mở lại chat thì giao diện
tự gắn vào lượt đang chạy (hiện lại những gì đã stream, đồng hồ chạy tiếp). Chỉ nút Dừng mới dừng lượt. Danh sách
(tab Dự án và Chat) có chấm nhấp nháy: cam = đang chạy trong acm, xanh = phiên gốc đang chạy ngoài acm (app
Claude/Codex, terminal; có ghi trong 2 phút gần nhất).

Nếu acm tắt giữa lượt (treo, khởi động lại máy, bị kill), yêu cầu của lượt đó vẫn được lưu trong chat. Lần mở acm
sau, lượt bị ngắt trong 24 giờ gần nhất **tự chạy tiếp** một lần: agent được nhắc kiểm tra phần đã làm rồi làm nốt.
Lượt có bước chưa rõ đã chạy hay chưa, lượt cũ hơn, hoặc lượt tự chạy tiếp mà lại bị ngắt lần nữa, thì không tự chạy; đầu chat hiện nút
**Tiếp tục lượt bị ngắt**. Tắt hẳn việc tự chạy tiếp: `acm config set resumeInterrupted false`.

Chat chọn một profile Chrome/Edge hằng ngày (đường Remote debugging, mỗi lần nối phải bấm "Cho phép") mà profile đó
đã cài extension acm thì acm tự chuyển sang điều khiển qua extension, không hỏi nữa. Lần đầu acm mở một tab đánh dấu
trong profile đó để biết extension nào thuộc profile nào (tab tự đóng), rồi nhớ luôn. Qua extension, các tab agent
đang điều khiển (tab của chat và tab nó tự mở) nằm trong **nhóm tab "acm" màu cam**; hết lượt thì nhóm được gỡ, tab
vẫn giữ. Tab nằm trong nhóm của bạn thì không bị chuyển. Extension tự tải lại khi acm có bản mới (từ bản 1.1.0;
lần đầu lên 1.1.0 thì bấm tải lại extension ở `chrome://extensions` một lần).

Khi agent điều khiển trình duyệt của chat (mọi đường: profile acm, Remote debugging, extension), trang nó đang làm có
**viền cam**, thanh **"ACVX đang điều khiển trình duyệt · đang mở/di chuột/bấm/gõ/cuộn… / đang nghĩ bước tiếp theo"**
ở trên, **con trỏ của agent** (mũi tên có vòng và nhãn **ACVX**) **trượt theo đường cong** tới chỗ sắp bấm rồi mới bấm,
chỗ bấm hiện gợn sóng, ô đang gõ có khung cam. Lớp phủ vẽ ngay trong trang: không nhận chuột (click vẫn trúng trang),
không lọt vào ảnh chụp/snapshot của agent, không bị Content-Security-Policy của trang chặn, tự vẽ lại khi trang chuyển,
và được gỡ khỏi trang khi lượt kết thúc. Tắt hẳn: đặt biến môi trường `ACM_BROWSER_OVERLAY=off` trước khi mở acm.

Không cần Electron hay cài thư viện. Có thể chạy tay: `node bin/acm.mjs app` (app) hoặc `node bin/acm.mjs ui` (chỉ server).
Giao diện gồm: danh sách chat + tìm trong toàn bộ lịch sử (bên trái), khung chat có dòng báo chuyển tài khoản
(giữa), thẻ tài khoản với thanh quota 5 giờ/tuần, giờ reset, nút Reset/Đăng nhập/Tắt và model/effort riêng cho chat (bên phải),
⚙ Cài đặt: model/effort theo nền tảng và tài khoản, thứ tự ưu tiên, cách chuyển, MCP, Chrome.
**⚙ Cài đặt › Giao diện**: chế độ Theo hệ thống/Tối/Sáng, 7 chủ đề (Than chì, Đêm xanh, Mực tím, Hổ phách, Giấy, Sương, Cổ điển), màu nhấn, cỡ chữ, mật độ, giảm chuyển động. Lưu theo máy, áp dụng trước khi trang vẽ (không nháy), các cửa sổ acm tự đồng bộ.

### Code mode (thử nghiệm)

- Bật hoặc tắt trong **Cài đặt → Ngữ cảnh & chi phí**; mặc định tắt. Khi bật, agent có thêm một công cụ: viết một đoạn
  JavaScript để tìm và đọc nhiều tệp trong một lần gọi, và chỉ nhận lại phần kết quả đoạn mã trả về.
- **Chỉ đọc.** Mã chạy trong một tiến trình riêng, không có quyền mở tệp, chạy chương trình hay lấy biến môi trường, và không
  có hàm nào để dùng mạng. Mỗi lần đọc đi qua ACVX: chỉ tệp trong thư mục dự án, bỏ qua tệp có thể chứa bí mật (`.env`, khoá,
  thông tin đăng nhập). Mỗi đoạn mã chạy tối đa 60 giây.
- Vì công cụ này không hỏi trước, ACVX không đưa nó vào lượt nào mà cài đặt của agent có quy tắc giới hạn việc đọc tệp, hoặc
  chat mở ở thư mục người dùng hay gốc ổ đĩa.
- Dùng được với Claude (cả GLM, DeepSeek), Codex và Gemini. Antigravity và ZCode không nhận công cụ riêng cho từng chat.
  Mức tiết kiệm token chưa được đo.

### Máy ảo Android

- Mỗi chat gắn được một **máy ảo Android có sẵn trên máy bạn** (AVD, tạo trong Android Studio), cùng app và tài khoản đã
  đăng nhập trong đó. Chọn bằng nút hình điện thoại cạnh trình duyệt của chat; máy không có máy ảo thì không có nút này. ACVX không cài, không tạo và không xoá máy ảo nào.
- Khi agent chạy, máy ảo tự mở và không hiện cửa sổ riêng. Màn hình của nó nằm ở tab **Android** của khung bên phải: bạn
  xem agent làm, hoặc tự chạm, vuốt, gõ (gõ được chữ có dấu).
- Claude, Codex và Gemini có cùng bộ công cụ: đọc màn hình, chạm, gõ, cuộn, kéo, bấm phím, mở app, chờ một dòng chữ. Ở chế độ
  **Hỏi trước** và **Tự sửa file**, ACVX hỏi bạn trước từng bước (hoặc hỏi một lần cho cả chat); **Lên kế hoạch** chỉ xem;
  **Toàn quyền** không hỏi. Thẻ hỏi ghi rõ sẽ bấm gì, ở app nào; nếu màn hình đổi trong lúc bạn quyết định thì ACVX không
  làm gì. Mỗi lúc một chat dùng một máy ảo. Agent trong nhóm chưa dùng được.
- **Dữ liệu được giữ nguyên.** ACVX luôn khởi động Android từ đầu (15 đến 30 giây) và đóng bằng cách tắt nguồn Android, như bấm
  nút nguồn trên điện thoại. ACVX không nạp trạng thái đã lưu (*quick boot*), vì bản cũ sẽ đưa app và tài khoản về thời điểm đó.
- Máy ảo đang mở sẵn thì ACVX dùng luôn, và chỉ bạn mới đóng nó. Máy ảo do ACVX mở sẽ đóng khi bạn thoát ACVX, hoặc sau 30
  phút không dùng.
- Nếu ACVX không thấy Android SDK: `acm config set android.sdk "C:\đường\dẫn\Sdk"`. Chưa hỗ trợ điện thoại thật và iPhone.

### Nhóm trò chuyện theo thư mục dự án

Tab **Dự án** (mặc định) gom mọi cuộc trò chuyện theo **thư mục local** đã làm việc:

- chat của acm có thư mục làm việc đó, và
- phiên gốc của **mọi tài khoản** Claude và Codex chạy ở thư mục đó (lịch sử các tài khoản đã dùng chung qua hub,
  nên chỉ mục thấy hết). Đếm `C` = phiên Claude, `X` = phiên Codex, `acm` = chat acm.

Đường dẫn được chuẩn hoá trước khi gộp (`D:\Work\App`, `d:/work/app/` là một thư mục). Phiên gốc nào đã được nạp
vào hoặc được chat acm tiếp tục (cùng id phiên) chỉ hiện một lần, dưới chat đó ("gồm 1 phiên claude"). Bấm một
phiên gốc để mở thành chat acm (đã có thì mở chat sẵn có) rồi chat tiếp bằng bất kỳ tài khoản nào; "+ Chat mới ở
thư mục này" tạo chat mới cho dự án. Thư mục tạm (Temp, scratchpad) ẩn mặc định.

Bấm ✎ cạnh tên nhóm để đặt tên (để trống = về tên thư mục). Kéo thả nhóm (hoặc Alt+↑/↓) để xếp thủ công; nhóm
chưa xếp đứng sau, theo hoạt động mới nhất. Trong mỗi nhóm, chat và phiên luôn xếp theo thời gian thật (tự làm mới).

### Nhóm agent (multi-agent cho một chat)

**Khi nào chạy nhóm** (⚙ Cài đặt → Nâng cao → Nhóm agent, áp cho mọi chat chưa tự chọn):

- **Luôn 1 agent** (mặc định): chat như thường.
- **Tự quyết theo từng tin**: agent lập kế hoạch xem tin trước. Câu hỏi, giải thích hay việc nhỏ thì trả
  `{"simple":true}` và một agent làm như chat thường; việc lớn thì cả nhóm làm. Tốn thêm một lượt gọi ngắn mỗi tin.
- **Luôn chạy nhóm**: mọi tin đều chạy thành nhóm.

Mỗi chat chọn riêng được trong khung **Chat này** (mặc định "Theo cài đặt chung"). Một tin bắt đầu bằng `/team`
luôn chạy nhóm, `/solo` luôn chỉ một agent (gõ `/` để chọn). Cũng ở đó chọn **mẫu nhóm** cho chat chưa tự chọn.
Bằng dòng lệnh: `acm config set team.mode auto`, `acm config set team.preset web`.

Mỗi tin nhắn chạy thành nhóm theo các bước:

1. **Lập kế hoạch** (mặc định Claude, chỉ đọc) đọc dự án, chia yêu cầu thành tối đa N task; task song song sửa
   file khác nhau, task phụ thuộc ghi `after`.
2. **Làm việc** (mặc định Codex) chạy các task, tối đa "Chạy song song" task cùng lúc, rải qua các tài khoản.
3. **Review & test** (mặc định Claude) kiểm tra kết quả thật trong thư mục (đọc file, chạy test), không tự sửa.
4. Có việc cần sửa thì giao lại đúng phiên agent đã làm task đó, rồi review lại (số "Vòng sửa").

Mỗi vai chọn được agent: tự chọn, Claude, Codex hoặc một tài khoản cụ thể; thêm vai làm việc và chỉ dẫn riêng cho
từng vai. Agent hết quota tự chuyển tài khoản (cùng nền tảng trước, rồi nền tảng kia) như chat thường. Bảng tiến độ
hiện từng agent đang làm gì; kết quả cuối (kế hoạch, từng task, đánh giá review) được ghi vào lịch sử chat, nên lượt
chat đơn sau đó vẫn biết nhóm đã làm gì. Nút Dừng dừng cả nhóm.

- **Mẫu nhóm**: chọn sẵn *Jira: BA → Dev → Test*, *Sửa lỗi*, *Giao diện* hoặc mặc định; **Lưu mẫu** cất cấu hình
  nhóm hiện tại để dùng cho chat khác (lưu trong `config.json`, mục `teamPresets`).
- **Mẫu Làm web / Làm slide / Làm video**: Codex nghĩ (ý tưởng, dàn ý, kịch bản) và vẽ ảnh bằng công cụ tạo ảnh
  của Codex (lưu vào `assets/`, nén dưới 500 KB mỗi ảnh); Claude code, dựng slide/cảnh, ghép và chạy lệnh build/render; Claude review.
  Ảnh, section, nhóm slide, cảnh chạy song song; task ghép luôn chạy sau cùng. Các mẫu này bật sẵn "bắt đầu sớm".
- **Lệnh được phép** (từng vai): chương trình mà agent Claude của vai đó chạy không cần hỏi, VD `npm, ffmpeg`;
  tên tool MCP như `mcp__playwright__browser_navigate` cho dùng đúng tool đó (mẫu Làm web cho sẵn vài tool trình duyệt
  để Claude kiểm trang). Ghi cả server (`mcp__playwright`) thì mọi tool của nó chạy không hỏi, kể cả tool chạy mã tuỳ ý
  như `browser_run_code_unsafe`: chỉ làm vậy khi tin tưởng server đó
  (thành `--allowedTools "Bash(npm *)"`). Chỉ nhận tên chương trình/tiền tố lệnh, không ký tự đặc biệt. Lệnh khác
  vẫn hiện thẻ **Cho phép/Từ chối**; agent lập kế hoạch luôn chỉ đọc. Codex chạy lệnh theo sandbox của nó.
- **Bắt đầu task ngay khi kế hoạch vừa có**: agent lập kế hoạch gửi từng task bằng một dòng `@@task {...}` ngay khi
  chốt xong; task đó chạy luôn trong lúc kế hoạch còn đang viết. Khối JSON cuối bổ sung task còn thiếu (task trùng id
  không chạy lại). Agent lập kế hoạch dừng giữa chừng thì nhóm vẫn làm các task đã nhận. Đây là chỉ dẫn cho model,
  nên model không gửi sớm thì nhóm chạy như thường, sau khi lập xong kế hoạch.
- **Mỗi task một worktree riêng** (tuỳ chọn, cần thư mục là repo git có ít nhất một commit): mỗi task song song làm
  trong một bản sao riêng ở `~/.acm/shared/worktrees/`, tạo từ thư mục như hiện tại (gồm thay đổi chưa commit và tệp
  mới; `node_modules`, `.venv`… được nối sang). Xong task, thay đổi được gộp vào thư mục dự án dưới dạng bản vá, chỉ
  khi áp được trọn vẹn; nếu xung đột thì giữ worktree và lưu bản vá `.patch`, nhóm được báo lại. acm không commit,
  không đổi nhánh hay index của dự án. Review chạy trên thư mục dự án sau khi đã gộp.
- **Kinh nghiệm thực thi** (Tắt, *Chỉ ghi nhận* là mặc định, *Ghi nhận và áp dụng*): chỉ lượt review sau vòng sửa mới
  có đối chiếu trước/sau, nên chỉ lượt đó được yêu cầu ghi. Mỗi thay đổi cách làm được đánh dấu giúp ích, gây hại,
  không tác dụng hoặc chưa tách được nguyên nhân, kèm tối đa một bài học dùng lại được, và không có bài học nếu không
  thấy khác biệt rõ. Bài học chứa đường dẫn, URL, khoá bí mật, lệnh hay quyền bị loại. Dữ liệu lưu theo dự án ở
  `~/.acm/shared/experience-v1/` (tối đa 60 mục). Ở chế độ áp dụng, agent lập kế hoạch thấy tối đa ba bài học có tình
  huống khớp yêu cầu, ghi rõ là dữ liệu cần kiểm chứng chứ không phải chỉ thị. Xem bằng chứng, tạm tắt hoặc xoá
  trong Cài đặt → Nâng cao → Tự học, cùng chỗ với bài học ACVX rút ra từ lời dặn của bạn.
- **Hiệu quả bài học**: mỗi lượt ghi lại bài học đã dùng, có đạt ngay lần đầu không và mất bao nhiêu vòng sửa (tối đa
  200 lượt mỗi dự án). Kết quả test và build agent đã chạy quyết định trước, rồi mới tới ý kiến agent review; bạn hoàn
  tác cả lượt thì tính là không đạt. Chỉ so với lượt cùng loại việc, cùng nền tảng, cần ít nhất ba lượt mỗi bên, nếu
  không thì ghi "chưa đủ bằng chứng". Bài học có kết quả kém rõ rệt được ghi là *nghi ngờ* và báo
  cho bạn, không tự tắt, vì có thể do việc khó hơn. Muốn chắc chắn, `acm config set learning.holdout true` bật phép thử có
  đối chứng: mỗi lượt chọn một bài học phù hợp, tung đồng xu để dùng hoặc không dùng, và xem kết quả ở mốc 40, 80, 120 lượt.
  Chỉ bài học trượt phép thử này mới có thể tự tắt, và chỉ khi bật `learning.autoMute true`. Cả hai mặc định tắt.
- **Trước khi tính là xong** (tuỳ chọn nâng cao của nhóm): *chỉ agent review* (mặc định), *chạy lệnh kiểm tra của dự án*, hoặc *làm trong bản sao, kiểm tra,
  chờ bạn duyệt*. Cách cuối cần repo git có ít nhất một commit; không tạo được bản sao thì không chạy gì. Nếu dự án đã đổi từ lúc nhóm
  bắt đầu, ACVX nêu tên tệp và nhắc kiểm tra lại sau khi áp dụng. CLI: `acm config set team.gate check`.
- **Chế độ tiết kiệm** (cuối Bảng việc), cho máy ít RAM: các task của nhóm chạy lần lượt.
- **Giới hạn một lượt nhóm agent** (tuỳ chọn): số lượt gọi agent, số phút và token mới tối đa. Lượt gọi cuối được dành cho
  review. Số lượt gọi không bao giờ vượt; phút và token chỉ biết sau mỗi lượt gọi nên ACVX báo rõ vượt bao nhiêu. Việc bị cắt
  ngang hoặc chưa review được ghi là chưa kiểm chứng.
- **Trần ngân sách**: ACVX quyết định theo quota còn lại, agent lập kế hoạch không nâng được. Mọi tài khoản đã dùng từ
  85%: chạy lần lượt từng task và không thử hai cách. Chỉ còn một tài khoản còn rộng và đã dùng từ 70%: tối đa hai task cùng lúc.
- **Thử hai cách làm** (mặc định tắt): agent lập kế hoạch có thể đánh dấu tối đa một task khó. Task đó chạy song song
  hai lần trong hai git worktree riêng, một bên được yêu cầu làm theo quy trình cẩn thận, một bên dựa vào kiến thức
  chuyên môn, dùng agent làm việc thứ hai nếu đội có. Agent review so sánh hai diff ở chế độ chỉ đọc, chọn một bản
  (hoặc không bản nào nếu cả hai hỏng: khi đó không gộp gì và giữ cả hai bản sao) và có thể nêu ý nên mượn; chỉ bản được chọn được gộp. Không có git hoặc có thay đổi chưa commit xung đột thì task chạy
  một lần như thường.
- **Đổi cách làm**: khi review trả lại cùng một task lần thứ hai, yêu cầu sửa bắt agent nêu vì sao cách cũ thất bại và
  thử cách khác.
- **Loại task**: bugfix, ui, backend, docs, media hoặc other. Sửa lỗi được yêu cầu tái hiện bằng test trước, UI kiểm
  tra màn hình thật ở khổ rộng và hẹp, backend giữ nguyên hợp đồng API, media mở lại kết quả để kiểm tra.

### Đính kèm, diff và hoàn tác từng lượt

- **Đính kèm**: nút 📎, dán ảnh (Ctrl+V) hoặc kéo thả tệp vào ô nhập (tối đa 10 mục, không giới hạn dung lượng; thả cả thư mục được, giữ nguyên cấu trúc, tối đa 5000 tệp; từ điện thoại vẫn 100 MB/tệp). Tệp lưu ở
  `~/.acm/shared/attachments/<chat>/`, không vào thư mục dự án. Claude đọc qua `--add-dir`, Codex nhận ảnh qua `--image`.
  Trong app desktop, tệp/thư mục kéo thả hoặc chọn bằng 📎 (Tệp… / Thư mục…) được dùng thẳng **bản gốc** theo đường dẫn,
  không chép (giống app Claude/Codex); agent được dặn chỉ đọc bản gốc. Trong trình duyệt thường thì tệp được tải lên như trên.
- **Ảnh agent đã xem**: ảnh agent đọc bằng công cụ hiện thành thumbnail nhỏ cạnh nhóm bước, bấm để phóng to.
- **Thay đổi của lượt**: trước và sau mỗi lượt acm chụp thư mục vào kho git riêng `~/.acm/shared/checkpoints/`
  (không đụng `.git` của dự án; bỏ `node_modules`, `dist`, `.venv`…; không chụp ở chế độ Plan, ổ gốc hay thư mục home).
  Dưới câu trả lời có thẻ "Đã đổi N tệp": bấm từng tệp để xem diff, **Hoàn tác** đưa tệp về như trước lượt. Tệp đã
  bị sửa tiếp sau lượt đó được giữ nguyên và báo lại: ACVX xem lại tệp ngay trước mỗi lần thử thay nó. Giữa lần xem cuối và lúc thay vẫn còn một khoảng rất ngắn
  mà hệ điều hành không cho khoá; một lần lưu rơi đúng vào đó có thể bị ghi đè. Tệp trên 50 MB chỉ được ghi nhận là đã đổi, không chép nội dung,
  nên không xem diff hay hoàn tác được; các tệp lớn nhất cũng vậy khi một lượt có hơn 512 MB nội dung mới. Trước một lượt, việc ghi có tối đa 30 phút và bấm Dừng được. Tắt: `acm config set checkpoints.enabled false`.
- **Dung lượng**: kho hoàn tác là phần chiếm chỗ nhiều nhất của ACVX. Không gì rời kho nếu bạn chưa đồng ý: trong
  **Cài đặt → Dữ liệu & chuyển máy** bấm **Xem trước khi dọn** để thấy những gì sẽ bị bỏ rồi mới đồng ý, hoặc bật **Tự dọn mỗi ngày**.
  ACVX 2.0 tự dọn mỗi ngày trừ khi bạn tắt; từ 2.1 thì tắt cho tới khi bạn bật. Một lượt dọn chạy khi không có lượt chat nào đang chạy,
  bỏ khỏi kho bản chép của tệp trên 50 MB, và của các tệp lớn nhất khi kho của một dự án vượt 1 GB. Những tệp đó không còn
  hoàn tác được; mã và tài liệu thì vẫn được. Mốc cũ hơn 30 ngày (chọn được 7 hoặc 90) được bỏ khi việc đó giải phóng từ 50 MB;
  ba thay đổi mới nhất của mỗi dự án luôn được giữ. Kho không dùng quá thời gian đó chỉ bị xoá cả khi bạn đánh dấu từng kho và
  xác nhận, lượt tự dọn không bao giờ làm việc đó. Chat, tệp đính kèm và tệp của dự án không bị đụng tới. Lịch sử của chính
  Claude Code và Codex (`~/.claude`, `~/.codex`) không thuộc ACVX nên không bị dọn.
- **Gợi ý trong ô nhập**: `@` chèn đường dẫn tệp của dự án, `/` ở đầu tin chọn skill.
- **Việc cần làm**: danh sách việc của agent (kế hoạch của Codex, write_todos của Gemini; Claude tích từng bước bằng
  `update_plan`, công cụ do ACVX cấp; Antigravity, ZCode viết khối `acm-plan` mà ACVX dặn sẵn) hiện thành checklist có tiêu
  đề; tắt bằng `ui.planCards: false`; bước của subagent hiện thụt vào (↳) và không lẫn vào câu trả lời.
- **Chế độ quyền**: mỗi chat có chế độ riêng. Chat mới dùng chế độ bạn chọn gần nhất trong dự án đó; chat đang mở và dự
  án khác giữ nguyên.
- **Thông báo Windows** khi xong lượt, lỗi, hoặc agent cần bạn duyệt/quyết định (chỉ khi cửa sổ acm không ở trước mặt).

### Tài khoản theo dự án và chiến lược chọn tài khoản

Nút 🤖 trên mỗi nhóm dự án (hoặc "Đổi…" trong khung **Chat này**) chọn tài khoản cho thư mục đó: các tài khoản
được chọn chạy trước, theo thứ tự; bật **Chỉ dùng các tài khoản này** thì không bao giờ chuyển sang tài khoản khác
(VD dự án IOC chỉ dùng `claude-ioc`). Áp cho mọi chat và nhóm agent trong thư mục.

Chiến lược trong ⚙ Cài đặt: **Theo ưu tiên**, **Ít dùng nhất**, hoặc **Sắp reset trước** (`reset-soon`): tài khoản
còn nhiều quota tuần mà sắp reset được dùng trước, để không bỏ phí.

### Lịch hẹn và thống kê

- **Lịch hẹn** (khung **Chat này** → Lịch hẹn): gửi một tin nhắn tự động hằng ngày, theo thứ trong tuần, hoặc mỗi N
  phút (ít nhất 15), tối đa 5 lịch mỗi chat. VD "T2–T6 lúc 08:30: tóm tắt ticket Jira mới giao cho tôi". Lịch chỉ chạy
  khi acm đang mở; có lịch đang bật thì app không tự tắt khi rảnh. Lịch lỡ lúc acm đóng chạy một lần khi mở lại; chat
  đang bận thì chạy ngay khi lượt đó xong. Lượt theo lịch dùng chế độ quyền của chat.
- **Thống kê** (nút đồng hồ trên thanh trên): số lượt, thời gian agent làm và chi phí quy đổi trong 7/30/90 ngày,
  theo ngày, theo tài khoản và theo dự án. Chi phí là giá API mà Claude báo (gói đăng ký không bị tính thêm); Codex
  và Gemini không báo nên không có trong tổng. Lượt lỗi, bị dừng và chạy lại cũng được tính, và báo cáo ghi rõ bao nhiêu
  lần chạy không có số.

### Kho skill & MCP: dùng lại cái đã cài

`acm library` quét skill (`~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`, skill của plugin Claude) và MCP
(`.claude.json`, `config.toml` của Codex), rồi `acm library apply` làm cho mọi tài khoản cả hai nền tảng dùng được:
skill được liên kết (junction, không chép), MCP được thêm vào registry của acm và ghi vào từng tài khoản. Tự chạy khi
`acm init`, thêm tài khoản và mở app (`acm library auto off` để tắt). `acm library undo` gỡ đúng phần acm đã thêm.

Mục nào acm không tự xử lý được sẽ được cảnh báo, không chép khi đang hỏng: **cần cài lại** (không thấy chương
trình / file cấu hình mà server cần, liên kết skill hỏng), **cần bạn làm** (server web cần đăng nhập OAuth trên từng
nền tảng), **không chép** (server nội bộ của app desktop). Cài/sửa xong thì quét lại.

Lịch sử cập nhật realtime: app theo dõi thư mục transcript của mọi tài khoản và nạp ngay phiên vừa được ghi (vài giây), giao diện tự làm mới khi có thay đổi. Phiên Claude hiện đúng tiêu đề mà app Claude desktop đặt. Ngoài ra chỉ mục còn tự quét đủ lúc mở và mỗi 5 phút (chỉ đọc file mới/đổi, chạy ở luồng riêng nên
không làm đứng giao diện); bấm ↻ để cập nhật ngay.

An toàn: server chỉ nghe `127.0.0.1`, chỉ nhận Host `127.0.0.1/localhost`, mọi API cần token sinh ra mỗi lần chạy
(nhúng trong trang), nên trang web khác không điều khiển được agent.

### Kết nối tài khoản (Claude và Codex, nhiều tài khoản, đăng nhập qua web)

Trong app: cột **Tài khoản → Thêm tài khoản** → chọn **Claude** hoặc **Codex**, đặt tên (vd `claude-2`, `codex-2`)
→ **Thêm & đăng nhập qua web**.

1. Một cửa sổ "acm login <tên>" mở ra và tự bật trình duyệt tới trang đăng nhập
   (Claude: `claude auth login`, Codex: `codex login`), mỗi tài khoản lưu ở thư mục riêng `~/.acm/profiles/<tên>`.
2. **Chọn đúng tài khoản muốn thêm.** Nếu trình duyệt đang đăng nhập sẵn tài khoản khác ở claude.ai / chatgpt.com,
   hãy đăng xuất trên web (hoặc mở link đăng nhập trong cửa sổ ẩn danh) rồi đăng nhập tài khoản mới.
   Nếu trang hiện mã, dán mã vào cửa sổ "acm login".
3. Xong thì cửa sổ báo `✓ <tên> đã đăng nhập: <email>`, nhấn Enter để đóng. Thẻ tài khoản trong app chuyển sang
   **sẵn sàng**, hiện email và quota. Lặp lại cho mỗi tài khoản.

Tài khoản đang dùng sẵn trên máy (`~/.claude`, `~/.codex`) là `claude-main`, `codex-main` (tài khoản gốc).
Mất đăng nhập → bấm **Đăng nhập lại** trên thẻ. Gỡ tài khoản: ⚙ Cài đặt → Tài khoản → Gỡ (không xoá lịch sử chung).
Đổi tên: bấm ✎ cạnh tên tài khoản (trên thẻ hoặc trong ⚙ Cài đặt), hoặc `acm profile rename <tên cũ> <tên mới>`. Chỉ đổi tên; thư mục đăng nhập giữ nguyên, các chat đang dùng tài khoản đó tự theo tên mới.

Bằng dòng lệnh, tương đương:

```powershell
acm profile add claude-2 --provider claude --model opus --effort high --login
acm profile add codex-2  --provider codex  --effort xhigh --login
acm login codex-2 --device-auth   # Codex: đăng nhập bằng mã thiết bị nếu callback localhost bị chặn
acm doctor
```

Mỗi tài khoản mới có thư mục riêng `~/.acm/profiles/<tên>` (chỉ giữ `.credentials.json` / `auth.json`; trên macOS Claude cất đăng nhập trong Keychain).
Các thư mục lịch sử, skills, agents, plugins… là **junction về hub**, nên mọi tài khoản thấy cùng một lịch sử.
Nếu tài khoản đó đã có lịch sử riêng từ trước, acm **gộp vào hub** (trùng tên thì giữ bản đầy đủ hơn,
bản còn lại cất ở `~/.acm/shared/_conflicts/`, không xoá gì).

## Chat

```powershell
acm chat                         # chat mới ở thư mục hiện tại
acm chat --resume 01a254c8       # nạp một phiên Claude/Codex/Gemini cũ rồi chat tiếp
acm ask "tóm tắt repo này"       # một lượt, không vào giao diện chat
```

Trong chat: `/pool`, `/quota`, `/use <tài khoản>`, `/auto`, `/model <tên>`, `/effort <mức>`,
`/search <từ>`, `/resume <id>`, `/chats`, `/open <id>`, `/history`, `/reset`, `/help`.
Trong chat một agent, bạn có thể gửi thêm văn bản khi agent đang làm việc. Claude Code, GLM, DeepSeek và API tuỳ chỉnh nhận tin ngay trong tiến trình đang chạy. Codex và Gemini dừng bước hiện tại rồi mở lại cùng phiên với tin mới. Lệnh đang thực thi có thể bị ngắt. Tin kèm tệp cũng vào ngay (agent nhận đường dẫn tệp). Tin gửi cho nhóm vẫn vào hàng chờ. Ctrl+C dừng lượt trong terminal.

### Tác vụ chạy ngầm

Claude có thể để một lệnh (dev server, build, test dài) hoặc một agent con chạy ngầm rồi trả lời trước. Khi đó
lượt chat **chưa kết thúc**: trong khung chat hiện thẻ **Đang chạy ngầm: N** liệt kê từng tác vụ (Lệnh/Agent và mô
tả), dòng trạng thái ghi "Chờ N tác vụ chạy ngầm". Trong lúc chờ vẫn gửi thêm tin được, agent đọc ngay. Tác vụ cuối
xong thì thẻ chuyển thành "Tác vụ chạy ngầm đã xong", Claude tự báo kết quả rồi lượt mới đóng. Nút Dừng dừng cả các
tác vụ ngầm của lượt. Thẻ chỉ hiện lúc lượt đang chạy, không lưu vào lịch sử. Codex (`codex exec`) không có tác vụ
chạy ngầm nên không có thẻ này.

### Giữ phiên giữa các lượt chat

ACM giữ tối đa 3 tiến trình chờ dùng chung cho Claude, GLM và DeepSeek, cùng 2 tiến trình Codex.
Mỗi tiến trình thuộc một phiên riêng và tự đóng sau 5 phút chờ. Trong `acm.json`, chỉnh
`providers.claude.keepWarm` hoặc `providers.codex.keepWarm` qua `max` và `idleMinutes`.
Đặt `max` bằng 0 để tắt giữ phiên. Cấu hình đã lưu được ưu tiên.

Chat Codex dùng `codex app-server` qua stdio. Đặt `providers.codex.appServer` thành `false`
để dùng `codex exec`. Các lượt có trình duyệt, tham số CLI bổ sung và tác vụ nhóm vẫn dùng
`exec`. Nếu không khởi tạo được phiên, ACM có thể chuyển sang `exec` trước khi gửi tin.
Gemini dùng `--resume` và trả từng phần nội dung. Các agent dùng chung bộ nhớ đệm cấu hình MCP
và số bản ghi đã đồng bộ. ACM kiểm tra thay đổi trước khi dùng lại.

### Điều phối khi hết quota

Mỗi lượt chạy agent ở chế độ headless nên acm
đọc được lỗi. Khi một tài khoản báo **hết quota** (hoặc **mất đăng nhập**):

1. Tài khoản đó bị tạm gác tới giờ reset (đọc từ thông báo lỗi / API quota; không rõ thì 60 phút).
2. Tin nhắn được gửi lại cho **tài khoản khác cùng nền tảng**, **resume đúng phiên gốc** (lịch sử dùng chung).
3. Hết cả nền tảng → chuyển sang **nền tảng kia**, kèm bản tóm tắt các lượt gần nhất + đường dẫn toàn văn.
4. Khi quay lại nền tảng cũ, agent được báo **những lượt nó đã bỏ lỡ** rồi mới nhận tin mới.

Trước khi gửi, acm cũng bỏ qua tài khoản mà quota đã dùng ≥ `switchAtPercent` (mặc định 98%, tức còn ≤ 2%).

```powershell
acm quota                                    # % còn lại của 5 giờ / tuần và giờ reset của từng tài khoản
acm reset claude-2                           # bỏ trạng thái "hết quota" / "cần đăng nhập"
acm pool --order claude-main,claude-2,codex-main --strategy least-used --cross on --switch-at 95
```

Quota lấy từ chính API mà CLI dùng: Claude `api/oauth/usage`, Codex `chatgpt.com/backend-api/wham/usage`,
bằng token đăng nhập có sẵn trong thư mục của tài khoản.

### Model và mức effort

Thứ tự ưu tiên: **chat (`/model`, `/effort`)** > **tài khoản** > **nền tảng** > mặc định của CLI.

```powershell
acm config set providers.claude.model sonnet      # mặc định cho mọi tài khoản Claude
acm config set providers.codex.effort high
acm profile set claude-2 model=opus effort=max    # riêng tài khoản này
acm profile set claude-2 model=default            # bỏ đặt riêng
```

Effort: `low | medium | high | xhigh | max` (Claude); Codex theo từng model (`low … max | ultra`, đọc từ
`~/.codex/models_cache.json`). Mức model không hỗ trợ được tự hạ về mức gần nhất (vd `ultra` → `max` với Claude
hoặc với model Codex không có ultra). Trong app, ô Model là danh sách chọn: Codex lấy từ danh mục model mà Codex
tự lưu, Claude gồm alias `opus/sonnet/haiku` và các model mới; chọn "Nhập tên model khác…" để gõ id bất kỳ.

### Quyền khi chạy headless

- Claude: `providers.claude.permissionMode` mặc định `acceptEdits` (được sửa file; lệnh shell cần quyền sẽ bị từ chối).
  Tin tưởng hoàn toàn thì: `acm config set providers.claude.permissionMode bypassPermissions`.
- Codex: `providers.codex.sandbox` mặc định `workspace-write`.

## Lịch sử

```powershell
acm index                         # lần sau chỉ đọc file đã đổi
acm search "dang nhap admin"      # tìm không dấu vẫn ra "đăng nhập"
acm sessions --cwd .              # phiên gần đây của thư mục này, cả Claude và Codex
acm show <id> --last 30
```

## Đổi thư mục của dự án

Đã chuyển hoặc đổi tên thư mục ở ngoài thì trong danh sách dự án, bấm bút chì (hoặc **Đổi thư mục** khi ACVX không còn thấy thư
mục cũ) rồi chọn chỗ mới. Chat, tên, thứ tự, tài khoản, lệnh kiểm tra, mốc hoàn tác, bài học và lịch sử Claude, Codex, Gemini đi theo.
ACVX không động vào tệp trong thư mục dự án. Các dự án khác đã chuyển cùng chỗ được đề nghị đổi luôn. Nội dung tin nhắn cũ giữ
nguyên: đường dẫn cũ trong đó vẫn mở đúng tệp ở chỗ mới, và mỗi agent được báo một lần. Không đổi được khi có lượt đang chạy trong thư mục.

## Chuyển sang máy khác

**Một dự án:** bấm bút chì ở dự án → **Để lịch sử vào thư mục** → chép cả thư mục dự án sang máy kia (ổ đĩa, mạng, cloud) →
thêm thư mục đó vào ACVX. ACVX hỏi nhận lịch sử và tự đổi đường dẫn cũ thành đường dẫn ở máy này.

- Gói là `.acvx/lich-su.acm.tar.gz` trong thư mục dự án, gồm chat, tệp đính kèm và phiên gốc Claude, Codex, Gemini của dự án đó. Đây là
  nội dung trò chuyện của bạn: ACVX để `.gitignore` trong `.acvx` để gói không vào git. Đừng gửi cho người không nên đọc.
- Làm tiếp ở máy kia rồi mang về cũng theo cách này: chat nào mới hơn thì được dùng, bản còn lại được cất riêng.
- Chỉ nhận gói khi biết nó từ đâu tới. Gói chỉ thêm chat và phiên cho đúng dự án đó; quyền, lịch chạy, tài khoản và lệnh kiểm tra không
  được nhận theo. Mốc hoàn tác không đi cùng.

**Tất cả:** trong app, **Cài đặt → Dữ liệu & chuyển máy**. Hoặc dòng lệnh:

```powershell
acm export D:\acm-export.acm.tar.gz            # chat, nhóm dự án (tên/thứ tự/tài khoản), đính kèm, chat đã xoá
acm export D:\acm-export.acm.tar.gz --native   # kèm lịch sử gốc Claude/Codex/Gemini (có thể vài GB)
acm import D:\acm-export.acm.tar.gz --inspect  # xem trong file có gì, các thư mục gốc của dự án
acm import D:\acm-export.acm.tar.gz --map "D:\Code=E:\Work;C:\Users\cu=C:\Users\moi"
```

- **Không mang theo đăng nhập**, MCP (có thể chứa khoá API), checkpoint và chỉ mục tìm kiếm (máy mới tự dựng lại).
- Tài khoản: tài khoản chính của máy cũ dùng tài khoản chính của máy mới. Các tài khoản khác được tạo lại
  với cùng tên nhưng phải đăng nhập lại.
- Đổi đường dẫn (`--map`, hoặc bảng trong app): sửa đường dẫn trong chat, nhóm dự án và lịch sử gốc. Lịch sử
  Claude được chuyển sang thư mục mà Claude dùng cho đường dẫn mới. Thư mục nhà của máy cũ tự đổi thành thư mục nhà của máy mới.
- Nhập là thêm vào chứ không ghi đè. Cả file được đọc và kiểm xong rồi mới đổi dữ liệu; lần nhập bị cắt giữa chừng được làm tiếp
  khi mở lại. Chat có ở cả hai bên được xét theo nội dung đã nói, không theo ngày: bản này nối tiếp bản kia thì phần còn thiếu
  được thêm vào; mỗi bản đi một hướng thì giữ cả hai, thành hai chat. Tệp khác nhau theo cách khác không bị ghi đè: bản được nhập
  cất ở `~/.acm/shared/_conflicts/import-<thời điểm>/`. Nhập lại cùng một file thì không thay đổi gì.
- Chat được nhập không mang theo quyền: chế độ quyền, quy tắc luôn cho phép và quyền dùng trình duyệt hay Android được đặt ở
  máy này, lịch hẹn của nó thì ở trạng thái tắt.
- File là `.tar.gz` thường. `tar` của Windows mở được, nhưng bỏ qua những tệp có tên tiếng Việt có dấu (acm vẫn nhập đủ).

## MCP, skills và Chrome

- Skills, agents, plugins, commands… dùng chung qua hub (xem sơ đồ trên).
- MCP sẵn có của tài khoản Claude gốc được chép sang các tài khoản Claude khác; tài khoản Codex khác dùng bản
  `config.toml` của tài khoản gốc. MCP thêm qua acm thì áp cho **mọi** tài khoản của **cả hai** nền tảng:

```powershell
acm chrome                        # mở Chrome có cổng debug 9222, hồ sơ riêng ~/.acm/chrome-profile
acm mcp preset chrome             # chrome-devtools-mcp gắn vào Chrome đó (Claude + Codex)
acm mcp preset playwright         # hoặc Playwright MCP gắn vào cùng Chrome
acm mcp preset codex-agent        # Claude gọi được Codex như một tool
acm mcp preset claude-agent       # Codex gọi được Claude như một tool
acm mcp preset desktop            # agent nhìn và điều khiển desktop Windows, macOS hoặc Linux X11 (chuột, bàn phím, cửa sổ)
acm mcp preset desktop-view       # hoặc chỉ cho xem: chụp màn hình + danh sách cửa sổ
acm mcp add jira --command uvx --args "mcp-atlassian --env-file C:\x\jira.env"
acm mcp list | sync | remove <tên>
```

**Điều khiển desktop** (Windows, [macOS](#điều-khiển-desktop-trên-máy-mac) và [Linux X11](#điều-khiển-desktop-trên-linux); không cài gì thêm; **tắt cho tới khi bạn bật**, mỗi máy bật một lần: trong app vào
Cài đặt → Nâng cao → Skill & MCP rồi bấm **+ Điều khiển desktop** hoặc **+ Chỉ xem desktop**, hoặc chạy
`acm mcp preset desktop`. Bật ở đâu cũng phải xác nhận: app hỏi lại, dòng lệnh hỏi hoặc cần `--yes`. Chưa bật thì agent không có công cụ này và sẽ báo như vậy): server `src/desktop-mcp.mjs`
cho agent các tool `screenshot`, `list_windows`, `focus_window`, `click`, `move`, `drag`, `scroll`, `type`
(gõ được tiếng Việt), `key` (vd `ctrl+s`, `win+r`), `wait` và `done` (xong việc, trả máy cho bạn). Toạ độ là pixel trên ảnh chụp gần nhất, nên agent
chụp trước rồi mới bấm. Lưu ý an toàn:

- Agent thao tác trên **chính màn hình bạn đang dùng**, như Claude/Codex computer use: màn hình có **viền cam**,
  thanh **"ACVX đang điều khiển máy tính · đang bấm/gõ… / đang nghĩ bước tiếp theo"** ở trên cùng, con trỏ của agent
  có vòng và nhãn **ACVX**, chỗ bấm hiện gợn sóng. Chuột **trượt theo đường cong**, nhanh dần rồi chậm dần như tay
  người, nhấn/nhả có độ trễ tự nhiên; cuộn từng nấc. Lớp phủ không nhận chuột, không lấy focus, không lọt vào ảnh
  chụp của agent, chỉ vẽ lại phần thay đổi. Nó **không tự tắt theo thời gian**: chỉ tắt khi agent gọi `done` hoặc
  lượt/phiên của agent kết thúc. Tắt hẳn: `ACM_DESKTOP_OVERLAY=off` trong `env` của server `desktop`.
- **Xem qua remote** (Chrome Remote Desktop, UltraViewer, TeamViewer, AnyDesk…): acm tự nhận ra phiên remote và để
  lớp phủ hiện trong luồng remote, chỉ ẩn khoảng 0,1 giây lúc agent chụp màn hình. Ép một kiểu:
  `ACM_DESKTOP_OVERLAY=exclude` (luôn giấu khỏi mọi ảnh chụp) hoặc `remote` (luôn hiện).
- **Bạn giành lại chuột/bàn phím hoặc cửa sổ khác nhảy lên trước** giữa chừng: thao tác kế tiếp của agent chờ
  bạn ngừng tay 1,5 giây (viền chuyển vàng, "acm tạm dừng"); kể cả khi bạn kéo chuột đúng lúc agent đang di chuột,
  bước đó dừng lại và được làm lại sau khi lấy lại quyền. Sau đó acm đưa lại cửa sổ đang làm lên trước, trả chuột về
  chỗ cũ và báo cho agent để nó báo bạn. Cửa sổ bị đổi vị trí/đóng thì agent phải chụp lại trước khi bấm tiếp;
  bạn dùng máy quá 30 giây thì agent dừng và hỏi bạn.
- Chữ có dấu được **dán qua clipboard** (bộ gõ như UniKey làm sai dấu khi giả lập phím); clipboard cũ được trả lại
  ngay và chữ dán không vào lịch sử Win+V. Nếu không sao lưu được thứ bạn đã chép thì ACVX không dán, giữ nguyên nó và báo cho agent.
  Chữ, chữ có định dạng, HTML, tệp và ảnh được trả lại; định dạng riêng của một ứng dụng (như ô Excel) thì không, và agent được báo là mất gì.
  Phần điều khiển bị buộc tắt đúng lúc đang dán thì nội dung cũ mất.
- Claude ở chế độ `acceptEdits` (mặc định) hỏi bạn từng thao tác qua thẻ **Cho phép/Từ chối** trong app;
  `acm ask` ở terminal không có chỗ hỏi nên thao tác bị từ chối. Chọn **Luôn cho phép** ở thẻ đó thì quyền xem và quyền điều khiển
  được nhớ riêng: cho phép chụp màn hình không cho phép bấm hay gõ. Quyền đã nhớ chỉ đúng cho lần bật đó:
  gỡ hoặc đổi kiểu bật thì bạn được hỏi lại.
- Codex (`codex exec`) gọi tool MCP mà không hỏi từng bước, nên **Điều khiển desktop** chỉ áp cho Claude; Codex chỉ được
  xem (`desktop-view`). Muốn Codex điều khiển thì phải nêu rõ ở dòng lệnh: `acm mcp preset desktop --targets claude,codex`.
  Máy đã bật từ 2.1.0 giữ nguyên cài đặt cũ, tức Codex vẫn điều khiển được: bật lại để theo cách mới.
- Gỡ trong lúc agent đang chạy: server đọc lại cài đặt trước mỗi thao tác, nên thao tác kế tiếp bị từ chối và lớp phủ tắt.
- Không bao giờ gõ hay bấm vào cửa sổ của trình quản lý mật khẩu và hộp thoại đăng nhập Windows
  (KeePass, 1Password, Bitwarden…). Đổi danh sách: thêm `ACM_DESKTOP_DENY=a,b` vào `env` của server `desktop`.
  ACVX hỏi cửa sổ nào đang nhận bàn phím trước từng tổ hợp phím, trước mỗi 50 ký tự khi gõ từng phím một đoạn dài, và thêm một lần ngay trước
  khi gửi phím; không xác định được thì không gõ. Đang gõ đoạn dài mà cửa sổ khác lên trước thì dừng. Cửa sổ nhảy lên đúng khoảnh khắc sau
  lần hỏi cuối, hoặc trong 50 ký tự đó, thì không chặn được. Danh sách này chặn bấm và gõ,
  **không chặn nhìn**: nội dung cửa sổ đó vẫn có trong ảnh chụp màn hình.
- Không điều khiển được cửa sổ chạy quyền Administrator, màn hình khoá hay UAC (Windows chặn).
- Gỡ: `acm mcp remove desktop`. Agent còn đang chạy không dùng tiếp được, kể cả khi bạn bật lại: quyền mới có hiệu lực từ tin nhắn kế tiếp.

#### Điều khiển desktop trên máy Mac

**Thử nghiệm:** mới thử trên máy của GitHub, chưa thử trên máy của người dùng.

Mọi điều ở trên cũng đúng với macOS 14 trở lên, trừ những điểm sau:

- **macOS hỏi bạn hai quyền** ở lần đầu agent dùng, ACVX không tự cấp được: *Screen & System Audio Recording* để xem,
  *Accessibility* để dùng chuột và bàn phím. Bật cho ACVX trong System Settings → Privacy & Security (hoặc cho terminal, nếu bạn
  chạy `acm` từ đó). Chưa bật thì agent được báo là đang thiếu quyền nào.
- Phím tắt dùng `cmd` (`cmd+s`). Chữ cái được tra theo bố cục bàn phím đang dùng, nên `cmd+a` vẫn đúng trên bàn phím Pháp.
- **Mọi** đoạn chữ đều được dán, không riêng chữ có dấu: bộ gõ tiếng Việt sửa cả chữ thường. Clipboard được trả lại; nếu macOS
  không cho ACVX đọc clipboard thì ACVX không dán và để nguyên nội dung đó.
- macOS tự bỏ lớp phủ ra khỏi ảnh chụp của agent, nên người xem từ xa vẫn thấy lớp phủ.
- Tránh thêm Passwords, Keychain Access và các hộp thoại mật khẩu, cấp quyền của macOS.
- Phần điều khiển nằm ở `native/desktop-mac`. App ACVX có sẵn; chạy từ mã nguồn thì dựng một lần (`native/README.md`).

#### Điều khiển desktop trên Linux

**Thử nghiệm:** mới thử trên máy của GitHub, chưa thử trên máy của người dùng.

Mọi điều ở trên cũng đúng với phiên **X11**, trừ những điểm sau:

- **Không chạy trên Wayland.** Ở đó các ứng dụng không được nhìn hay chạm vào cửa sổ của nhau, nên ACVX không cho bật và phần Cài đặt
  nói rõ lý do. Chọn phiên Xorg/X11 ở màn hình đăng nhập rồi mở lại ACVX.
- **Mọi** đoạn chữ đều được dán, không riêng chữ có dấu: bộ gõ tiếng Việt sửa cả chữ thường. ACVX dán bằng `Shift+Insert`, terminal
  cũng nhận. Clipboard và phần đang bôi đen (dán bằng chuột giữa) được trả lại; thứ bạn đã chép vẫn dán được sau khi agent xong việc.
  Nếu không sao lưu được một trong hai (trên 32 MB, hoặc chương trình giữ nó không trả lời) thì ACVX không dán và để nguyên.
  Ảnh được chép ở nhiều định dạng thì giữ lại ít nhất một.
- Viền và thanh báo tắt đi trong chốc lát mỗi khi agent chụp màn hình, vì X11 không bỏ riêng một cửa sổ ra khỏi ảnh được.
  `ACM_DESKTOP_OVERLAY` ở đây chỉ nhận `off`.
- Tay bạn và tay agent được phân biệt theo thiết bị gửi tới, kể cả khi bạn làm việc qua VNC.
- Tránh thêm Seahorse, KWallet, hộp hỏi mật khẩu của polkit, pinentry, ssh và màn hình khoá. Hộp hỏi mật khẩu do chính môi trường desktop
  vẽ (GNOME Shell, Cinnamon) thì không phân biệt được với desktop. Cửa sổ không cho biết của chương trình nào thì ACVX không gõ vào.
- Phần điều khiển là `src/desktop/x11-host.mjs`, tự nói chuyện với máy chủ X: không phải dựng hay cài gì.

acm chỉ thêm/gỡ server do nó quản lý (`.acm-mcp.json` trong từng home, khối `# >>> acm managed mcp` trong
`config.toml`), không đụng tới server bạn tự khai báo.

## Khi có sự cố

**Báo cáo → Chẩn đoán → Xem bản chẩn đoán** cho biết phiên bản, thời gian chờ mỗi lượt, nút Dừng, số lần chuyển tài khoản,
tin chưa rõ agent đã nhận, key cần nhập lại và bản sao nhóm agent để lại. Bản này chỉ có số đếm: không có tin nhắn, key,
đường dẫn hay tên tài khoản. Bạn xem trước rồi mới lưu, và nó không tự gửi đi đâu.

| Bạn thấy | Cách xử lý |
|---|---|
| Tin nhắn ghi "chưa rõ agent đã nhận" | Mở chat, xem câu trả lời cuối của agent rồi chọn gửi lại hoặc bỏ. ACVX không tự gửi hai lần |
| "Máy chủ đã dừng" | Bấm **Mở lại an toàn**, xem **Việc bị ngắt**, tiếp tục việc bạn muốn rồi thoát chế độ mở an toàn. Không có gì tự gửi lại |
| "git chạy quá lâu" | Dự án có rất nhiều tệp mới, hoặc ổ đĩa chậm. Thêm thư mục không cần hoàn tác vào `.gitignore` rồi bấm **Tiếp tục lượt bị ngắt** |
| "Máy chủ ACVX không trả lời" | Máy đang bận thì chờ: máy chủ trả lời lại là thông báo tự mất. Nếu không, chép phần đang gõ rồi bấm **Dừng và mở lại an toàn**; lượt đang chạy sẽ bị ngắt |
| "Kho bí mật của máy chưa mở được key này" | Mở khoá kho (Keychain, hoặc keyring đăng nhập trên Linux) rồi gửi lại |
| "Key đã lưu không đọc được trên máy này" | Nhập lại API key: key được khoá theo máy và người dùng, không bao giờ nằm trong file chuyển máy |
| Kết quả của nhóm chờ bạn duyệt | Dự án chưa thay đổi. Mở **Xem và áp dụng…** trong chat hoặc trên Bảng việc |
| Nhóm agent báo **chưa kiểm chứng** | Chưa ai xác nhận kết quả: review không có kết luận, hoặc đã hết giới hạn. Thay đổi vẫn được giữ; hãy xem diff hoặc yêu cầu review lại |
| "Cả hai bản đều chưa đạt", hoặc còn hai bản sao | Cài đặt → Nâng cao → Nhóm agent: xem thay đổi từng bản, lấy phần cần dùng rồi xoá. Khi xoá, thay đổi được giữ thành bản vá trong `~/.acm/shared/worktrees/removed`; chạy `git apply <tệp>` trong dự án để lấy lại |
| Không gộp được một bản sao | Commit hoặc hoàn tác thay đổi của bạn ở cùng tệp, rồi tự gộp bản sao đó |
| Codex chỉ đọc được, trên Windows | Codex cần mục `[windows]` có `sandbox = "unelevated"` trong `config.toml`; thiếu mục này nó tự lùi về chỉ đọc |
| Codex không hỏi dù bạn chọn "hỏi trước" | Phiên bản đó không hỏi được ở chế độ này. ACVX dừng trước khi gửi và đưa lựa chọn; không bao giờ chạy tiếp với quyền rộng hơn |
| Mọi tài khoản đều hết quota | Thông báo ghi tài khoản nào có lại sớm nhất. Dự án đã gắn tài khoản riêng thì không dùng tài khoản khác |
| App bị đóng giữa lượt | Mở lại chat: phần đã làm vẫn còn. Chọn làm tiếp hoặc hoàn tác lượt đó |
| "Chưa gửi được: không ghi được vào thư mục dữ liệu của ACVX" | Giải phóng ổ đĩa, hoặc đóng chương trình đang khóa `~/.acm`. Giữ ACVX mở: phần chưa ghi đang ở trong bộ nhớ và được ghi ngay khi ghi được |
| Có tệp `acm.json.damaged` trong `~/.acm` | Cấu hình bị hỏng và đã được lấy lại từ bản sao gần nhất. Kiểm tra lại tài khoản rồi xóa tệp đó |

Tắt riêng từng phần mà không mất dữ liệu: gợi ý tin tiếp theo, thẻ câu hỏi (Cài đặt), `keepWarm` (0: không giữ tiến trình
giữa các lượt), `providers.codex.appServer false`, "thử hai cách làm" của nhóm agent, Tự học. `acm config set ui.measure false`
dừng đo thời gian (số đo chỉ lưu trên máy 30 ngày, không kèm nội dung).

**Mỗi thư mục dữ liệu một ACVX.** Tốt nhất chỉ mở một ACVX trên một thư mục dữ liệu. Hai ACVX từ bản này chờ nhau khi ghi lịch sử chat: tin chưa ghi được thì được giữ lại và ghi sau, còn Thử lại hoặc Sửa bị từ chối khi không khoá được lịch sử. Tới 2.1.2, mở hai ACVX mà một bên bấm Thử lại hoặc Sửa thì có thể mất tin; bản cũ như vậy chạy cạnh bản này vẫn có thể làm mất. Ở 2.1.3, tin đang chờ bên cạnh lịch sử có thể mất, lặp hoặc sai thứ tự sau khi ACVX bị ngắt. Phần còn lại từ lúc đó mà bản này không chắc thì được giữ trong `~/.acm/chat-left/doubt`. Nếu ACVX bị tắt cưỡng bức khi còn tin đang chờ ghi thì tin đó mất.

**Nâng cấp và quay lại bản cũ.** Đóng ACVX, chép `~/.acm` ra chỗ an toàn rồi cài bản mới. **Quay lại 2.0.0 không an toàn.**
Những dữ liệu đã thử thì 2.0.0 vẫn đọc được, nhưng đọc được chưa phải là an toàn: hãy trả lại bản chép `~/.acm` thay vì mở dữ liệu mới bằng bản cũ. Nếu vẫn cài đè bản cũ thì trường mà nó không biết sẽ bị bỏ qua. Bản cũ cũng bỏ qua giới hạn mà nó không biết: chat mà bản này chỉ cho xem ("plan") chạy ở 2.0.0 với đủ quyền của tài khoản. Hai dự án chỉ khác chữ hoa (trên ổ phân biệt hoa thường) thì ở 2.0.0 một bên không hoàn tác được. Trước khi quay lại 2.0.0, hãy tắt **Tự dọn mỗi ngày** và xem `~/.acm/acm.json` có ghi `"storage": { "auto": false }` chưa: 2.0.0 tự dọn cả khi chỗ đó chưa ghi gì, và xoá luôn cả kho hoàn tác của dự án không dùng trong số ngày đã đặt (mặc định 30). Một lần nhập, đổi thư mục hay cập nhật CLI đang dở thì để bản này làm xong đã. `node tools/rollback-check.mjs v2.0.0` (chạy từ mã nguồn) nêu riêng từng phần: dữ liệu, chức năng, quyền và phần chưa thử; thêm `--strict` thì nó báo lỗi khi cả ba phần chưa đạt trọn vẹn. Nếu một quy trình đang dừng giữa bước, hãy kết thúc nó trước:
bản trước 1.9 không biết quy trình. Key đã chuyển vào kho bí mật phải nhập
lại nếu bản cũ chưa có kho này.

**Kiểm tra CLI.** `node tools/cli-matrix.mjs --probe` (chạy từ mã nguồn) kiểm tra Claude, Codex, Gemini và Antigravity trên
máy còn giao tiếp đúng như ACVX cần không. Lệnh này không gọi model và không dùng đăng nhập.

**Khi bạn từ chối một yêu cầu.** Claude bỏ qua việc đó và làm tiếp. Codex thường dừng cả lượt, vì nó chỉ cho chọn như
vậy; thẻ duyệt báo trước điều này. Gửi tin mới để làm tiếp.

**Kiểm tra giao diện.** `node tools/ui-check.mjs` (chạy từ mã nguồn) dùng thử trang chat chỉ bằng bàn phím trong Edge hoặc
Chrome với agent giả, đo độ mượt và độ tương phản. Không cần tài khoản, mất khoảng 45 giây.

## Lưu ý

- **Codex CLI trên PATH phải đủ mới** để đọc `config.toml` do Codex Desktop ghi. Nếu `codex` cài toàn cục quá cũ
  và lỗi đọc config: cập nhật (`npm i -g @openai/codex@latest`) hoặc trỏ `providers.codex.bin` vào `codex.exe` đi kèm
  Codex Desktop (`acm config set providers.codex.bin <đường dẫn>`; đường dẫn này đổi theo mỗi lần Desktop cập nhật).
- Codex đánh dấu phiên theo tài khoản (`account_scoped`) và giữ danh mục phiên trong SQLite riêng của từng home.
  Nếu tài khoản Codex khác không resume được phiên, acm tự mở phiên mới kèm ngữ cảnh (không mất hội thoại).
- Windows: thư mục dùng junction (không cần admin), file dùng hard link. Nếu CLI ghi đè làm tách hard link,
  `acm doctor` sẽ báo và `acm profile link <tên>` nối lại.
- `acm run <tài khoản>` mở giao diện gốc của claude/codex bằng tài khoản đó, nhưng **không** tự chuyển khi hết quota;
  tự chuyển chỉ có trong `acm chat` / `acm ask`.
- Chỉ dùng các tài khoản bạn thực sự sở hữu; việc xoay vòng tài khoản để né giới hạn có thể trái điều khoản của nhà cung cấp.

## Cấu trúc mã

```
bin/acm.mjs            CLI
src/profiles.mjs       hub + tài khoản: junction / hard link / gộp lịch sử cũ
src/orchestrator.mjs   chọn tài khoản, chuyển khi hết quota, bù ngữ cảnh xuyên nền tảng
src/runners.mjs        chạy 1 lượt Claude (stream-json) / Codex (exec --json), phân loại lỗi
src/quota.mjs          nhận diện lỗi hết quota, đọc giờ reset, gọi API quota
src/chat.mjs           giao diện chat trong terminal
src/web/server.mjs     server web local (API + luồng chat NDJSON, token, đăng nhập tài khoản)
src/web/api-*.mjs      API theo chủ đề: tài khoản, trình duyệt, Android, chat, dự án, nhóm agent
src/code-mcp.mjs       code mode: công cụ của agent (src/code/: chạy mã cách ly, luật đọc tệp, bật/tắt)
src/web/flows.mjs      quy trình trong chat (src/workflow.mjs: các trạng thái)
src/web/public/        giao diện web (HTML/CSS/JS thuần, không build)
src/app.mjs            app Windows: cửa sổ Edge riêng, tự tắt, icon + shortcut
src/mobile/            máy ảo Android: tìm, mở, xem, chạm (src/mobile-mcp.mjs: công cụ của agent)
src/chats.mjs          lưu chat + lịch sử chung (~/.acm/shared/chats)
src/history/           đọc transcript Claude/Codex/Gemini, chỉ mục SQLite FTS5 (+ worker cập nhật nền)
src/projects.mjs       nhóm chat + phiên mọi tài khoản theo thư mục dự án
src/models.mjs         danh sách model Claude/Codex và mức effort theo model
src/mcp.mjs            registry MCP chung, đồng bộ vào từng tài khoản
src/chrome.mjs         Chrome có cổng debug cho MCP
src/desktop-mcp.mjs    MCP điều khiển desktop (+ src/desktop/host.cs, host.ps1: Win32 qua PowerShell; native/desktop-mac: macOS; src/desktop/x11-host.mjs: Linux X11)
test/                  npm test (dùng thư mục giả, không đụng dữ liệu thật)
```

## Mời mình ly cà phê

ACVX miễn phí và mã nguồn mở. Nếu ACVX giúp bạn tiết kiệm thời gian, có thể mời mình ly cà phê ☕ — cảm ơn bạn!

<img src="docs/support/tpbank-vietqr.png" width="220" alt="VietQR tài khoản TPBank 0233 5658 901, HOANG VAN HONG">

**TPBank** · **0233 5658 901** · HOANG VAN HONG<br>
<sub>Quét bằng ứng dụng ngân hàng bất kỳ (VietQR / NAPAS 247).</sub>

Ở nước ngoài? Ủng hộ qua PayPal: **[paypal.me/hoanghong26](https://paypal.me/hoanghong26)**

## Đóng góp

Nhánh `main` được bảo vệ: mọi thay đổi đi qua Pull Request và cần chủ repo duyệt. Fork, tạo nhánh, chạy `npm test`,
mở PR — xem [CONTRIBUTING.md](CONTRIBUTING.md).

## Giấy phép

[MIT](LICENSE)
