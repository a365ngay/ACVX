# ACVX — Many agents. One workspace.

<img src="outputs/brand-acvx/acvx-mark.svg" width="72" alt="ACVX">

[English](README.md) · **Tiếng Việt**

**[ACVX · Bản mới nhất](https://github.com/a365ngay/ACVX/releases/latest)** · [Cài đặt](#cài-đặt) · [Desktop](desktop/README.md) · [Đóng gói](.github/workflows/desktop.yml) · [☕ Mời mình ly cà phê](#mời-mình-ly-cà-phê)

[![Tải Windows x64 (.exe)](docs/downloads/exe.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) [![Tải macOS Apple Silicon (.zip)](docs/downloads/zip.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) [![Tải Debian / Ubuntu x64 (.deb)](docs/downloads/deb.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) [![Tải Linux x64 (.AppImage)](docs/downloads/AppImage.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage)

Bản macOS do IOC ký và được Apple xác thực · [SHA-256](https://github.com/a365ngay/ACVX/releases/latest/download/SHA256SUMS-desktop.txt)

### Mọi agent lập trình AI, mọi tài khoản, một cửa sổ. Agent biết tự học cách bạn làm việc, và hết quota không còn làm bạn dừng việc.

**ACVX** là trung tâm điều khiển miễn phí, mã nguồn mở cho các agent lập trình AI. Chat với Claude Code, Codex, Gemini,
Antigravity, ZCode, GLM và DeepSeek trong một cửa sổ, bằng chính các tài khoản bạn đang trả tiền. Khi một tài khoản hết
lượt, ACVX chuyển sang tài khoản hoặc nền tảng khác và gửi lại tin nhắn kèm đủ ngữ cảnh, bạn chỉ việc làm tiếp. Mọi cuộc
trò chuyện từ mọi agent và IDE đều nằm trong một lịch sử tìm được, và ACVX học từ những lần bạn sửa agent để agent không
lặp lại lỗi cũ.

## Vì sao chọn ACVX

- **Hết quota không còn là chuyện của bạn.** Thêm bao nhiêu tài khoản tùy thích. Khi một tài khoản hết lượt hoặc bị đăng
  xuất, ACVX chuyển tài khoản, rồi chuyển nền tảng và làm tiếp với đủ ngữ cảnh. Không chép dán, không làm lại.
- **Agent biết tự học từ bạn.** ACVX đọc lại những lần bạn sửa hoặc nhắc agent trong các cuộc chat trước, rút thành bài
  học theo từng dự án để bạn duyệt, rồi tự nhắc bài học phù hợp ở các lượt sau. Agent nhớ cách bạn làm việc và không lặp
  lại lỗi bạn đã sửa. Bật khi bạn muốn, chạy bằng chính tài khoản của bạn.
- **Mọi agent trong một cửa sổ.** Chọn agent, model, effort theo từng tin nhắn. Xem quota 5 giờ và hằng tuần của mọi tài
  khoản trong nháy mắt.
- **Không bao giờ lạc mất cuộc trò chuyện.** Lịch sử Claude, Codex, Gemini, ZCode, Antigravity, VS Code và Cursor ở một
  chỗ, gom theo dự án, tìm không cần dấu và làm tiếp bằng tài khoản bất kỳ.
- **Cả đội dev trong một tin nhắn.** Lập kế hoạch → làm song song → review & test → sửa, Claude và Codex cùng làm một việc
  ở các vai khác nhau.
- **Dùng đúng thứ bạn đã trả tiền.** ACVX chạy CLI chính hãng với tài khoản của bạn. Không thêm gói thuê bao, ACVX miễn
  phí.
- **Hoàn tác mọi thứ AI đã làm.** Diff theo lượt, hoàn tác một tệp hoặc cả lượt bằng một cú bấm, không đụng lịch sử Git.
- **Chi phí rõ ràng.** Giới hạn ngữ cảnh khi chuyển agent, cảnh báo ở 80% ngân sách, báo cáo chi phí theo ngày, tài
  khoản và dự án.
- **Chạy trên máy bạn, mã nguồn mở.** Giấy phép MIT, dữ liệu nằm trên máy bạn, server chỉ nghe `127.0.0.1`.

## ACVX so với các công cụ khác

Claude Code, Codex, Cursor hay Copilot đều là agent tốt. ACVX là lớp **phía trên** chúng, làm những việc mà từng công cụ
riêng lẻ không làm.

| Tình huống | ❌ Không có ACVX | ✅ Có ACVX |
| --- | --- | --- |
| **Đang làm dở thì hết quota** | Đứng việc. Đổi tài khoản, dán lại ngữ cảnh | Tự chuyển tài khoản, rồi nền tảng và **gửi lại kèm đủ ngữ cảnh** |
| **Nhiều agent, nhiều tài khoản** | Mỗi agent một terminal hoặc app, tự nhớ quota | **Một cửa sổ**, đổi theo từng tin nhắn, thẻ quota trực tiếp cho mọi tài khoản |
| **Tìm lại cuộc chat tuần trước** | Rải rác ở tới 7 app và IDE | **Một lịch sử**, theo dự án, tìm được, làm tiếp bằng tài khoản bất kỳ |
| **Việc lớn** | Tự điều phối, chép kết quả qua lại giữa các công cụ | **Đội agent** lập kế hoạch, làm song song, review và sửa, trộn nhiều nền tảng |
| **Tiền AI** | Thêm công cụ, thường thêm gói thuê bao | **Dùng tài khoản sẵn có**, bản thân ACVX miễn phí |
| **Agent lặp lại lỗi bạn đã sửa** | Giải thích lại ở mỗi chat mới, trên từng tài khoản | **Tự học** biến lời sửa của bạn thành bài học theo dự án và tự nhắc agent ở các lượt sau |
| **Skill và MCP server** | Cài lại cho từng công cụ, từng tài khoản | **Cài một lần**, dùng chung mọi nơi |
| **Không ngồi ở máy** | Việc phải chờ bạn | **Lịch chạy**, điều khiển từ điện thoại, lượt vẫn chạy khi đã đóng cửa sổ |

<sub>Gói trả phí hoặc API credit của từng nền tảng vẫn áp dụng. Bản thân ACVX miễn phí, giấy phép MIT.</sub>

<sub>Trước đây là *acm* (AI Control Multi-agent). Lệnh `acm` (bí danh `acvx`), thư mục `~/.acm` và biến `ACM_*` giữ
nguyên để không mất dữ liệu. Chạy từ mã nguồn cần Node.js ≥ 22.16.</sub>

```
                 acm chat  (bạn chỉ chat ở đây)
                     │
        ┌────────────┴─────────────┐  bộ điều phối: chọn tài khoản, bắt lỗi hết quota/đăng nhập,
        │       orchestrator       │  chuyển tài khoản → chuyển nền tảng, gửi lại tin nhắn
        └──┬──────────┬──────────┬─┘
   claude -p   claude -p    codex exec   ...   (mỗi tài khoản = 1 thư mục home riêng,
   claude-main claude-2     codex-main          chỉ chứa thông tin đăng nhập)
        │          │            │
        └──────────┴────────────┴──►  ~/.acm/shared   ← MỘT đường dẫn chung cho mọi agent
                                       claude/projects  (lịch sử Claude, mọi tài khoản)
                                       claude/skills, agents, commands, plugins, hooks, rules
                                       codex/sessions, archived_sessions, memories, skills, ...
                                       chats/           (lịch sử chung của acm, xuyên nền tảng)
                                       index.sqlite     (chỉ mục toàn bộ lịch sử để tìm kiếm)
```

**Mã nguồn 1.4.25 · Focus** · [Bộ cài đã phát hành](https://github.com/a365ngay/ACVX/releases/latest)

ACVX Desktop kiểm tra bản mới khi mở và mỗi 6 giờ. Bạn cũng có thể chọn **Check for updates…** trong menu khay hệ thống. Khi bạn đồng ý, ứng dụng tải bản cập nhật, xác minh chữ ký và ngắt chat đang chạy để cài đặt. Nếu đang đăng nhập, hãy hoàn tất đăng nhập trước. Bản cập nhật cần bộ cài và `latest.json` trên GitHub Releases. Đẩy mã lên `main` chưa phát hành bản cập nhật.

## Điểm mới trong 1.4.25

- Đội agent có thể thử hai cách cho task khó nhất, theo bước probe của Harness². Bật **Thử hai cách làm** trong tuỳ chọn nâng cao của đội: agent lập kế hoạch đánh dấu tối đa một task khó, hai agent làm độc lập trong hai git worktree (một bên theo quy trình, một bên theo kiến thức chuyên môn) và agent review giữ bản tốt hơn.
- Task bị trả lại lần thứ hai được yêu cầu rõ phải đổi cách làm thay vì lặp lại cách cũ.
- Mỗi bài học giờ được đo hiệu quả: tỉ lệ đạt review ngay lần đầu khi dùng so với khi không dùng. Bài học kém rõ rệt sau ba lần dùng tự bị tắt. Có thể tắt hoặc bật lại từng bài học trong Cài đặt → Tự học.
- Agent lập kế hoạch ghi loại cho từng task (sửa lỗi, UI, backend, tài liệu, media). Agent làm việc nhận bước kiểm tra hợp với loại task, và đội chỉ có task sửa lỗi hay backend không còn nhận ghi chú xem trước UI.

## Điểm mới trong 1.4.24

- Đội agent tự rút kinh nghiệm từ vòng sửa của chính mình, theo ý tưởng Harness² của Google Research. Khi review lại sau vòng sửa, agent review so sánh trước và sau, đánh dấu từng thay đổi là giúp ích, gây hại, không tác dụng hay chưa tách được nguyên nhân, và giữ tối đa một bài học có bằng chứng. Không chạy thêm agent nào.
- Bài học lưu riêng từng dự án và mặc định chỉ ghi nhận. Chọn **Kinh nghiệm thực thi** là *Ghi nhận và áp dụng* trong tuỳ chọn nâng cao của đội để agent lập kế hoạch thấy tối đa ba bài học khớp yêu cầu, dưới dạng dữ liệu tham khảo chứ không phải chỉ thị.
- Cài đặt → Tự học liệt kê kinh nghiệm đội agent của từng dự án kèm bằng chứng. Có thể xoá từng mục hoặc cả dự án.

## Điểm mới trong 1.4.23

- Tài khoản hết credit ("Add credits to continue") giờ tự chuyển chat sang tài khoản kế tiếp như khi hết quota.
- Lượt Codex không còn bị kẹt ở trạng thái đang chạy sau khi Codex đã xong.
- Mở lại ACVX sau khi cập nhật hoặc vá sẽ thay backend còn chạy code cũ. Chat đang chạy được lưu và tự tiếp tục. Menu khay có thêm **Restart ACVX**.

## Điểm mới trong 1.4.22

- ACVX tự cài CLI còn thiếu khi bạn thêm tài khoản nếu máy có công cụ cài đặt phù hợp. Nếu cài lỗi, bạn có thể thử lại mà không tạo tài khoản trùng.

## Điểm mới trong 1.4.21

- **Tên miền riêng cho truy cập điện thoại (tuỳ chọn).** Trong **Cài đặt → Nâng cao → Điện thoại → Tên miền riêng**, nhập tên miền trên Cloudflare và tunnel token để có địa chỉ cố định, điện thoại không cần ghép lại sau khi khởi động lại. Không cấu hình thì ACVX vẫn dùng địa chỉ trycloudflare.com tạm thời.
- Sau khi bật, ACVX thử mở địa chỉ public và cảnh báo nếu máy này chưa truy cập được. Tunnel token bị từ chối được báo ngay.

## Điểm mới trong 1.4.20

- **Cài đặt → Nâng cao → Điện thoại → Bật truy cập điện thoại** chạy Relay ngay trên PC qua Cloudflare quick tunnel, không cần máy chủ riêng. ACVX tự tải `cloudflared` khi cần và tự bật lại sau khi khởi động lại máy nếu bạn để bật. Địa chỉ đổi mỗi lần bật, khi đó cần ghép lại điện thoại.

## Điểm mới trong 1.4.19

- Tự học có thể dùng tài khoản Codex hoặc Claude khác khi tài khoản gốc hết hạn mức hoặc cần đăng nhập lại. Mặc định tắt.

## Điểm mới trong 1.4.18

- Tự học chạy nền một đợt mỗi ngày lúc 08:00 giờ máy hoặc khi mở ứng dụng sau giờ này. Chọn **Chạy ngay** để xử lý hàng đợi trong lúc chat.
- Tiến độ tự cập nhật và nêu lý do chờ. Đề xuất AI phải nêu hành động cụ thể có căn cứ từ lời người dùng.

## Điểm mới trong 1.4.17

- Tự học cá nhân mặc định tắt. Bạn chọn tài khoản và lịch sử được phép phân tích, duyệt đề xuất và xem tổng kết tuần.
- Khi bật AI, ACVX gửi các câu góp ý đã lọc đến Codex hoặc Claude bằng tài khoản gốc, tối đa 100 lần gọi mỗi ngày. Việc này sử dụng hạn mức tài khoản.

## Điểm mới trong 1.4.16

- Chat với ZCode bằng tài khoản Z.ai đã đăng nhập trong ứng dụng ZCode.
- Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.

## Điểm mới trong 1.4.15

- **Gemini chỉ dùng API key**: Google đã ngừng cho tài khoản Google cá nhân đăng nhập Gemini CLI, nên tài khoản Gemini giờ nhập key từ [Google AI Studio](https://aistudio.google.com/apikey) và không còn nút đăng nhập Google. Chat trên tài khoản Gemini chưa có key sẽ chuyển ngay sang tài khoản khác. Tài khoản Google cá nhân hãy dùng **Antigravity**.
- **Sửa lỗi cài Antigravity**: thêm tài khoản Antigravity không còn báo “mã 2316632107” khi máy đã cài Antigravity CLI nhưng thiếu lối tắt của winget.
- **Nút cập nhật ở trang chủ**: khi có bản mới, nút **Cập nhật lên x.y.z** hiện ngay đầu thanh bên, không cần mở Cài đặt.

## Điểm mới trong 1.4.14

- **Tài khoản Antigravity**: Google không còn cho tài khoản Google cá nhân đăng nhập Gemini CLI, nên ACVX thêm **Antigravity CLI**, công cụ thay thế của Google, thành một loại agent riêng: tài khoản Google cá nhân dùng Antigravity, còn Gemini chỉ dùng API key. Chat, nối tiếp phiên, chọn model và hạn mức tuần hoạt động như các nền tảng khác. Mỗi người dùng máy tính có một tài khoản Antigravity, vì đăng nhập được lưu trong kho khoá của hệ điều hành.
- **Tự cài CLI**: thêm tài khoản cho nền tảng chưa cài sẽ tự cài CLI ngay trong cửa sổ đăng nhập (npm cho Gemini CLI, winget cho Antigravity) rồi mở trang đăng nhập. Lệnh vừa cài khi ACVX đang chạy được nhận ngay, không cần mở lại.
- **Cập nhật ứng dụng trong Cài đặt**: xem phiên bản đang dùng, có dấu báo khi có bản mới và cập nhật bằng một nút.

## Điểm mới trong 1.4.13

- **Giao diện chat dịu mắt hơn**, gần với Claude Code và Codex: ô nhắn nổi dạng thẻ bo tròn, log lệnh nằm trong khung riêng, mỗi mục của cột **Chat này** là một thẻ và thẻ tài khoản trong Cài đặt bo tròn hơn. Mọi nút giữ nguyên chỗ cũ, màu chủ đề không đổi.

## Điểm mới trong 1.4.12

- **Gom lịch sử từ nhiều IDE**: chat trong **Antigravity** (ứng dụng và IDE), **VS Code** (Copilot Chat) và **Cursor** vào chung lịch sử ACVX, có bộ lọc riêng, tìm không cần dấu và cập nhật khi bạn chat ở đó. ACVX chỉ đọc, không ghi vào dữ liệu của các ứng dụng này.
- Chat Antigravity được lưu mã hoá, nên ACVX đọc qua chính Antigravity khi ứng dụng hoặc IDE đang mở. Khi Antigravity đóng, các chat đó chờ và được nạp ở lần mở tiếp theo.

## Điểm mới trong 1.4.11

- **Lịch sử ZCode**: các chat trong ứng dụng ZCode của Z.ai được gom vào lịch sử chung, có bộ lọc riêng và tìm được không cần dấu. ACVX chỉ đọc dữ liệu ZCode, cập nhật ngay khi bạn chat trong ZCode, và chat mở từ một phiên ZCode tiếp tục nhận tin mới.
- Thẻ **Đã đổi N tệp** trong chat đóng sẵn. Thẻ bạn mở vẫn giữ mở khi chat cập nhật.

## Điểm mới trong 1.4.10

- Thiết bị đã ghép đôi và lịch hẹn chưa đến giờ không còn chặn cập nhật. ACVX vẫn chờ lượt chat và phiên đăng nhập kết thúc.
- Khi bạn chuyển chat hoặc đổi tab bên trái, ACVX chuyển chat mới còn trống vào thùng rác. Chat có bản nháp hoặc tệp đính kèm được giữ lại.

## Điểm mới trong 1.4.9

- **Xem thay đổi** dưới ô chat mở bảng so sánh theo lượt, từng dòng hoặc song song. Có thể xem trước khi agent đang chạy, mở tệp trong VS Code trên Windows và hoàn tác một tệp hoặc cả lượt sau khi hoàn tất. ACVX giữ tệp đã sửa tiếp và khóa hoàn tác khi phát hiện nhiều chat chạy đồng thời trong cùng thư mục.
- **Cài đặt → Ngữ cảnh & chi phí** có ba chế độ. Bình thường giữ cấu hình cũ. Cân bằng (mặc định) và Gọn nhất giới hạn phần lịch sử chuyển phiên lần lượt ở 12.000 và 6.000 ký tự. Có thể đổi riêng cho từng chat, đặt cảnh báo khi dùng 80% ngân sách và chọn model nhẹ theo tài khoản cho yêu cầu ngắn như `Dịch: …`. Mỗi CLI quản lý cache và ngữ cảnh riêng.
- **Thanh dưới ô chat** hiển thị chế độ, mức dùng ngữ cảnh, token, chi phí nếu có và thống kê thay đổi của lượt gần nhất. Chọn số token để xem chi tiết.
- **Điện thoại** dùng hai cột khi đủ rộng, tự chọn chat đang chạy khi mở và cho chọn thêm tối đa 10 chat khác, tổng cộng tối đa 20 chat mỗi thiết bị.

## Tính năng của ACVX 1.4.25

### 🤖 Nhiều agent, nhiều tài khoản

- Chat với **Claude Code, Codex, Antigravity, Gemini, ZCode, GLM, DeepSeek** và API tùy chỉnh tương thích Anthropic trong một cửa sổ; đổi agent, model và effort ngay trong chat.
- **Nhiều tài khoản** cho mỗi nền tảng, đăng nhập qua web. Mỗi tài khoản có thẻ quota 5 giờ/tuần kèm giờ reset và tự tạm dừng khi hết lượt.
- **Tự chuyển khi hết quota hoặc hết phiên đăng nhập**: ưu tiên tài khoản khác cùng nền tảng, rồi sang nền tảng khác, gửi lại tin nhắn kèm ngữ cảnh.
- Chọn *Theo ưu tiên*, *Dùng ít nhất* hoặc *Reset sớm nhất*, gán tài khoản theo dự án; ACVX tự cài CLI còn thiếu khi bạn thêm tài khoản.
- Phiên được giữ ấm giữa các lượt (Claude, GLM, DeepSeek; Codex qua `codex app-server`) nên trả lời nhanh hơn.

### 💬 Chat và kiểm soát thay đổi

- Gửi thêm tin nhắn, tệp trong lúc agent đang làm. **Dừng** vẫn giữ tin nhắn của bạn và phần agent đã làm.
- Đính kèm tối đa 10 mục, không giới hạn dung lượng (📎, dán, kéo thả; kéo cả thư mục được, tối đa 5000 tệp/thư mục). `@` chèn tệp trong dự án, `/` chọn skill.
- **Xem thay đổi**: diff từng tệp dạng gộp hoặc song song, mở bằng VS Code, **Hoàn tác** một tệp hoặc cả lượt từ checkpoint riêng. Không đụng tới `.git` của dự án, và tắt hoàn tác khi có chat khác cùng sửa thư mục đó.
- Danh sách việc cần làm, bước của subagent, tác vụ nền và thẻ **Cho phép/Từ chối** khi agent cần quyền.
- Lượt chạy trong server: đóng cửa sổ không dừng lượt, lượt bị ngắt do crash hay khởi động lại sẽ chạy tiếp khi mở lại ACVX. Thông báo Windows khi lượt xong, lỗi hoặc cần bạn duyệt.

### 📂 Dự án và lịch sử chung

- **Chat mới** bắt đầu trong dự án gần đây hoặc thư mục bất kỳ. Tab **Dự án** gom chat ACVX và phiên gốc của mọi tài khoản theo thư mục; đổi tên, kéo để sắp xếp.
- **Một lịch sử chung** cho mọi tài khoản và nền tảng (Claude, Codex, Gemini, ZCode, Antigravity, VS Code và Cursor), cập nhật theo thời gian thực, tìm toàn văn không cần dấu. Mở phiên cũ và làm tiếp bằng tài khoản bất kỳ.
- Xuất/nhập sang máy khác: đổi đường dẫn dự án, gộp thay vì ghi đè.

### 👥 Đội agent

- Một tin nhắn chạy theo đội: **lập kế hoạch → làm song song → review & kiểm thử → sửa**, mỗi vai một agent hoặc tài khoản.
- Mẫu có sẵn: Mặc định, *Jira: BA → Dev → Test*, *Sửa lỗi*, *UI*, *Website*, *Slide*, *Video*; lưu mẫu của riêng bạn.
- *Luôn một agent*, *Quyết định theo tin nhắn* hoặc *Luôn dùng đội*; ép chế độ bằng `/team` hoặc `/solo`. Việc bắt đầu ngay khi kế hoạch nêu tên, có thể chạy trong git worktree riêng.
- Đội giữ **kinh nghiệm thực thi** theo dự án: thay đổi nào giúp ích sau mỗi vòng sửa, xem và xoá được trong Cài đặt → Tự học.
- Có thể **thử hai cách làm** cho task khó nhất trong hai worktree riêng và giữ bản tốt hơn.

### ⚡ Tự động hóa và chi phí

- **Lịch chạy**: tự gửi tin nhắn hằng ngày, theo thứ trong tuần hoặc mỗi N phút.
- **Thư viện Skill & MCP**: tìm skill và MCP server đã cài và dùng chung cho mọi tài khoản.
- **Ngữ cảnh & chi phí**: Bình thường, Cân bằng hoặc Gọn nhất, đổi riêng từng chat, cảnh báo ở 80% ngân sách và model nhẹ (tùy chọn) cho yêu cầu ngắn. Thanh trạng thái hiện ngữ cảnh, token và chi phí.

**Đo thật, 20/12/2026.** Cùng 20 task nhỏ (sửa lỗi, backend, UI, tài liệu), Claude Haiku 5.5. Ba chế độ đầu chạy 3 lần, Team 1 lần. Token mới là token vào không lấy từ cache cộng token ra; lượt trượt vẫn tính tiền.

| Chế độ | Đạt | Token mới / task đạt | USD quy đổi / task đạt | Giây / task |
|---|---|---|---|---|
| Claude Code gốc | 57/60 | 13.246 | $0.0056 | 23 |
| ACVX | 58/60 | 13.478 | $0.0059 | 25 |
| ACVX, Gọn nhất | 60/60 | 12.521 | $0.0055 | 25 |
| ACVX + nhóm agent | 20/20 | 42.927 | $0.0158 | 69 |

Gọn nhất không tiết kiệm rõ so với Bình thường (−4%, khoảng tin cậy 95% từ −12% đến +7%). Với task nhỏ, nhóm agent tốn khoảng ba lần. Tự đo lại: `node tools/acvx-eval.mjs --out result.json --model claude-haiku-5-5` (dùng quota của bạn).

- **Tự học cá nhân** (mặc định tắt): học từ phản hồi của bạn, gợi ý việc cụ thể có căn cứ, chạy hằng ngày hoặc khi bấm chạy ngay; có thể bật dùng tài khoản khác khi tài khoản gốc hết lượt.
- **Báo cáo**: số lượt, thời gian agent và chi phí quy đổi theo API theo ngày, tài khoản và dự án.

### 🛠️ Trình duyệt, máy tính và điện thoại

- **Điều khiển trình duyệt** (profile riêng, remote debugging hoặc extension) với viền cam, con trỏ của agent và nhóm tab "acm".
- **Điều khiển máy tính Windows** qua MCP (chụp màn hình, click, gõ tiếng Việt) với lớp phủ hiển thị, tự dừng khi bạn cầm lại chuột.
- Dùng điện thoại với [ACVX Remote](remote/README.md) để theo dõi và điều khiển chat đang chạy (thử nghiệm).

### 🎨 Ứng dụng, quyền riêng tư và bảo mật

- Ứng dụng desktop **Tauri 2** cho Windows, macOS và Linux, kèm sẵn Node.js và biểu tượng ở khay hệ thống.
- 10 ngôn ngữ, 7 giao diện sáng/tối, màu nhấn, cỡ chữ, mật độ và giảm chuyển động.
- Tự cập nhật có ký số, hiện tiến trình ngay trong cửa sổ; chat đủ điều kiện chạy tiếp sau khi khởi động lại.
- Dữ liệu nằm trong `~/.acm`; dữ liệu gốc của Claude/Codex được nối bằng junction, không bị di chuyển hay sao chép.
- Server chỉ nghe `127.0.0.1` và mọi lệnh API cần token riêng của mỗi lần chạy, nên trang web khác không điều khiển được agent của bạn.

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
Lượt cũ hơn, hoặc lượt tự chạy tiếp mà lại bị ngắt lần nữa, thì không tự chạy; đầu chat hiện nút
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
**⚙ Cài đặt › Giao diện**: chế độ Theo hệ thống/Tối/Sáng, 7 chủ đề (Than chì, Đêm xanh, Mực tím, Hổ phách, Giấy, Sương, Cổ điển; bảng màu trong `outputs/theme/palettes.json`), màu nhấn, cỡ chữ, mật độ, giảm chuyển động. Lưu theo máy, áp dụng trước khi trang vẽ (không nháy), các cửa sổ acm tự đồng bộ.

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
  bị sửa tiếp sau lượt đó được giữ nguyên và báo lại. Tắt: `acm config set checkpoints.enabled false`.
- **Gợi ý trong ô nhập**: `@` chèn đường dẫn tệp của dự án, `/` ở đầu tin chọn skill.
- **Việc cần làm**: danh sách việc của agent (kế hoạch của Codex, write_todos của Gemini; Claude, Antigravity, ZCode viết
  khối `acm-plan` mà ACVX dặn sẵn) hiện thành checklist có tiêu đề; tắt bằng `ui.planCards: false`; bước của
  subagent hiện thụt vào (↳) và không lẫn vào câu trả lời.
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

Mỗi tài khoản mới có thư mục riêng `~/.acm/profiles/<tên>` (chỉ giữ `.credentials.json` / `auth.json`).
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

Trước khi gửi, acm cũng bỏ qua tài khoản mà quota đã dùng ≥ `switchAtPercent` (mặc định 98%).

```powershell
acm quota                                    # % đã dùng 5 giờ / tuần và giờ reset của từng tài khoản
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

## Chuyển sang máy khác

Trong app: **Cài đặt → Chuyển máy**. Hoặc dòng lệnh:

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
- Nhập là gộp chứ không ghi đè. Nếu có hai bản: chat dùng bản mới hơn, lịch sử gốc dùng bản dài hơn. Bản còn lại được cất ở
  `~/.acm/shared/_conflicts/import-<thời điểm>/`. Nhập lại cùng một file thì không thay đổi gì.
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
acm mcp preset desktop            # agent nhìn và điều khiển desktop Windows (chuột, bàn phím, cửa sổ)
acm mcp preset desktop-view       # hoặc chỉ cho xem: chụp màn hình + danh sách cửa sổ
acm mcp add jira --command uvx --args "mcp-atlassian --env-file C:\x\jira.env"
acm mcp list | sync | remove <tên>
```

**Điều khiển desktop** (`acm mcp preset desktop`, chỉ Windows, không cài gì thêm): server `src/desktop-mcp.mjs`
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
  ngay và chữ dán không vào lịch sử Win+V.
- Claude ở chế độ `acceptEdits` (mặc định) hỏi bạn từng thao tác qua thẻ **Cho phép/Từ chối** trong app;
  `acm ask` ở terminal không có chỗ hỏi nên thao tác bị từ chối. Codex (`codex exec`) có thể gọi tool MCP
  mà không hỏi; muốn chặn thì dùng `desktop-view` hoặc đặt `targets` của server chỉ còn `claude`.
- Không bao giờ gõ hay bấm vào cửa sổ của trình quản lý mật khẩu và hộp thoại đăng nhập Windows
  (KeePass, 1Password, Bitwarden…). Đổi danh sách: thêm `ACM_DESKTOP_DENY=a,b` vào `env` của server `desktop`.
- Không điều khiển được cửa sổ chạy quyền Administrator, màn hình khoá hay UAC (Windows chặn).
- Gỡ: `acm mcp remove desktop`.

acm chỉ thêm/gỡ server do nó quản lý (`.acm-mcp.json` trong từng home, khối `# >>> acm managed mcp` trong
`config.toml`), không đụng tới server bạn tự khai báo.

## Khi có sự cố

**Báo cáo → Chẩn đoán → Xem bản chẩn đoán** cho biết phiên bản, thời gian chờ mỗi lượt, nút Dừng, số lần chuyển tài khoản,
tin chưa rõ agent đã nhận, key cần nhập lại và bản sao nhóm agent để lại. Bản này chỉ có số đếm: không có tin nhắn, key,
đường dẫn hay tên tài khoản. Bạn xem trước rồi mới lưu, và nó không tự gửi đi đâu.

| Bạn thấy | Cách xử lý |
|---|---|
| Tin nhắn ghi "chưa rõ agent đã nhận" | Mở chat, xem câu trả lời cuối của agent rồi chọn gửi lại hoặc bỏ. ACVX không tự gửi hai lần |
| "Kho bí mật của máy chưa mở được key này" | Mở khoá kho (Keychain, hoặc keyring đăng nhập trên Linux) rồi gửi lại |
| "Key đã lưu không đọc được trên máy này" | Nhập lại API key: key được khoá theo máy và người dùng, không bao giờ nằm trong file chuyển máy |
| Nhóm agent báo **chưa kiểm chứng** | Chưa ai xác nhận kết quả: review không có kết luận, hoặc đã hết giới hạn. Thay đổi vẫn được giữ; hãy xem diff hoặc yêu cầu review lại |
| "Cả hai bản đều chưa đạt", hoặc còn hai bản sao | Cài đặt → Nâng cao → Nhóm agent: xem thay đổi từng bản, lấy phần cần dùng rồi xoá. Khi xoá, thay đổi được giữ thành bản vá trong `~/.acm/shared/worktrees/removed`; chạy `git apply <tệp>` trong dự án để lấy lại |
| Không gộp được một bản sao | Commit hoặc hoàn tác thay đổi của bạn ở cùng tệp, rồi tự gộp bản sao đó |
| Codex chỉ đọc được, trên Windows | Codex cần mục `[windows]` có `sandbox = "unelevated"` trong `config.toml`; thiếu mục này nó tự lùi về chỉ đọc |
| Codex không hỏi dù bạn chọn "hỏi trước" | Phiên bản đó không hỏi được ở chế độ này. ACVX dừng trước khi gửi và đưa lựa chọn; không bao giờ chạy tiếp với quyền rộng hơn |
| Mọi tài khoản đều hết quota | Thông báo ghi tài khoản nào có lại sớm nhất. Dự án đã gắn tài khoản riêng thì không dùng tài khoản khác |
| App bị đóng giữa lượt | Mở lại chat: phần đã làm vẫn còn. Chọn làm tiếp hoặc hoàn tác lượt đó |

Tắt riêng từng phần mà không mất dữ liệu: gợi ý tin tiếp theo, thẻ câu hỏi (Cài đặt), `keepWarm` (0: không giữ tiến trình
giữa các lượt), `providers.codex.appServer false`, "thử hai cách làm" của nhóm agent, Tự học. `acm config set ui.measure false`
dừng đo thời gian (số đo chỉ lưu trên máy 30 ngày, không kèm nội dung).

**Nâng cấp và quay lại bản cũ.** Đóng ACVX, chép `~/.acm` ra chỗ an toàn rồi cài bản mới. Muốn quay lại thì cài đè bản cũ:
chat, dự án và tài khoản vẫn đọc được, trường mà bản cũ không biết thì nó bỏ qua. Key đã chuyển vào kho bí mật phải nhập
lại nếu bản cũ chưa có kho này.

**Kiểm tra CLI.** `node tools/cli-matrix.mjs --probe` (chạy từ mã nguồn) kiểm tra Claude và Codex trên máy còn giao tiếp
đúng như ACVX cần không. Lệnh này không gọi model và không dùng đăng nhập.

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
src/web/public/        giao diện web (HTML/CSS/JS thuần, không build)
src/app.mjs            app Windows: cửa sổ Edge riêng, tự tắt, icon + shortcut
src/chats.mjs          lưu chat + lịch sử chung (~/.acm/shared/chats)
src/history/           đọc transcript Claude/Codex/Gemini, chỉ mục SQLite FTS5 (+ worker cập nhật nền)
src/projects.mjs       nhóm chat + phiên mọi tài khoản theo thư mục dự án
src/models.mjs         danh sách model Claude/Codex và mức effort theo model
src/mcp.mjs            registry MCP chung, đồng bộ vào từng tài khoản
src/chrome.mjs         Chrome có cổng debug cho MCP
src/desktop-mcp.mjs    MCP điều khiển desktop Windows (+ src/desktop/host.cs, host.ps1: Win32 qua PowerShell)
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
