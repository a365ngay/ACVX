# ACVX Remote

Bản thử nghiệm cho tối đa 20 chat do bạn chọn trên PC. Điện thoại xem tối đa 60 tin gần nhất (khoảng 32.000 ký tự), theo dõi phản hồi và trạng thái lượt. PC có thể cấp thêm quyền gửi văn bản và ảnh, gửi giữa lượt và dừng đúng lượt đang xem. Không có quyền quản lý tài khoản, API tệp hay API trình duyệt trên Relay.

## Cách nhanh: Relay tích hợp

Trong **Cài đặt → Điện thoại**, chọn **Bật truy cập điện thoại**. Khi cần, ACVX tự cài thư viện của `remote/`, tải `cloudflared` từ GitHub của Cloudflare, tạo khoá Relay và chạy Relay trên PC sau một Cloudflare quick tunnel (`*.trycloudflare.com`). Chỉ cổng Relay được mở ra ngoài, giao diện ACVX thì không. Relay và tunnel chạy nền, vẫn sống khi ACVX khởi động lại. Nếu đã bật, ACVX tự bật lại sau khi khởi động lại máy. Dữ liệu nằm trong `%LOCALAPPDATA%\ACVX\relay` (Windows) hoặc `~/.acm/relay`.

Địa chỉ quick tunnel đổi mỗi lần bật lại, khi đó cần tạo mã QR mới và ghép lại điện thoại. Quick tunnel của Cloudflare không có cam kết hoạt động liên tục, đôi khi Cloudflare cấp địa chỉ nhưng chưa phân giải được tên miền. Sau khi bật, ACVX thử mở địa chỉ public và hiện cảnh báo nếu máy này chưa truy cập được.

### Tên miền riêng (tuỳ chọn)

Nếu có tên miền quản lý trên Cloudflare, có thể dùng địa chỉ cố định thay cho quick tunnel. Khi đó điện thoại không cần ghép lại sau mỗi lần khởi động lại. Không cấu hình thì ACVX vẫn dùng quick tunnel như trên.

1. Trong Cloudflare Zero Trust, vào **Networks → Tunnels**, tạo tunnel loại **Cloudflared** và sao chép tunnel token (chuỗi sau `--token`). Không cần cài connector theo hướng dẫn của Cloudflare, ACVX tự chạy.
2. Trong tunnel đó, thêm **Public Hostname**, ví dụ `acvx.ten-mien-cua-ban.com`, loại dịch vụ **HTTP**, URL `127.0.0.1:8787`.
3. Trong ACVX, mở **Cài đặt → Điện thoại → Tên miền riêng (tuỳ chọn)**, nhập `https://acvx.ten-mien-cua-ban.com` và token, chọn **Lưu tên miền**. Nếu đang bật, Relay tự khởi động lại với địa chỉ mới.

Token chỉ lưu trên máy này trong `tunnel-token.txt` cạnh `relay.json`, được truyền cho cloudflared qua biến môi trường và không được gửi tới giao diện. Cổng 8787 phải còn trống. Chọn **Bỏ tên miền riêng** để quay về quick tunnel.

Để dùng cho nhiều người hoặc không dùng Cloudflare, dựng Relay riêng như dưới đây.

## Cài đặt Relay riêng

Cần Node.js 22.13 trở lên. Trong thư mục gốc repo trên **PC**, chạy `npm ci --prefix remote` rồi mở lại ACVX sau khi các lượt đang chạy kết thúc. ACVX chỉ kết nối ra ngoài khi có yêu cầu ghép nối hoặc có thiết bị được cấp quyền.

Trên **máy chủ Relay** chỉ cần thư mục `remote/` với `package.json`, `package-lock.json`, `relay.mjs` và `public/`. Không chép thư mục dữ liệu ACVX của PC lên máy chủ. Dùng tên miền riêng, HTTPS và reverse proxy hỗ trợ WebSocket. Không chuyển tiếp cổng 4317.

Trong thư mục `remote/` trên máy chủ, cài thư viện rồi tạo khoá ngẫu nhiên một lần.

```sh
npm ci --ignore-scripts
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Lưu khoá trong trình quản lý bí mật của máy chủ. Đặt các biến môi trường sau cho tiến trình `npm start` và cấu hình trình quản lý dịch vụ khởi động lại khi máy chủ khởi động.

| Biến | Giá trị |
| --- | --- |
| ACVX_ORIGIN | URL HTTPS công khai, ví dụ `https://remote.example.com`, không thêm đường dẫn hoặc dấu / cuối |
| ACVX_RELAY_TOKEN | Khoá vừa tạo, chỉ nhập trên PC |
| PORT | Mặc định 8787, chỉ lắng nghe tại 127.0.0.1 |

Ví dụ Caddyfile trên cùng máy chủ, thay tên miền bằng tên miền của bạn.

```caddyfile
remote.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Giữ nguyên header Authorization và Origin khi chuyển tiếp. Không ghi log header, nội dung WebSocket hoặc đường dẫn phòng. Relay giới hạn 128 kết nối và 16 gói mỗi giây trên mỗi kết nối. Trước khi phục vụ nhiều người, cần kiểm tra giới hạn kết nối, chống lạm dụng và cấu hình TLS tại proxy.

## Ghép nối

1. Trên PC, mở chat cần chia sẻ rồi vào **Cài đặt → Điện thoại**. Nhập địa chỉ HTTPS và khoá Relay. Mặc định điện thoại chỉ xem.
2. Chọn thêm các chat muốn chia sẻ. Các quyền áp dụng cho toàn bộ danh sách. Nếu cần gửi tin và dừng lượt, bật quyền điều khiển. Thiết bị có thể yêu cầu agent thực hiện các lệnh với quyền của chat, bao gồm thao tác ngoài thư mục dự án nếu agent được cấp quyền đó.
3. Chọn **Tạo mã QR**. Dùng camera điện thoại quét mã. Nếu muốn dùng dạng PWA, mở tên miền trước, thêm vào màn hình chính rồi mở PWA và dán liên kết ghép nối từ PC trong chính PWA đó.
4. Đối chiếu cả 6 chữ số trên hai màn hình trước khi duyệt trên PC. Nếu mã khác nhau, huỷ và tạo lại. Lời mời hết hạn sau hai phút và chỉ duyệt được một lần.
5. Giữ PC đang thức, có mạng và ACVX đang chạy. ACVX tiếp tục chạy nền khi còn thiết bị. Nếu mất điện thoại, chọn **Thu hồi** trên PC. Nút **Ngắt** trên điện thoại chỉ xoá khoá của trình duyệt đó.

Mỗi trình duyệt lưu một kết nối đang dùng. Mỗi PC lưu tối đa 8 thiết bị. Trên điện thoại, chọn chat trong danh sách đã cấp. Để thay đổi danh sách hoặc quyền, thu hồi liên kết cũ và ghép lại. Tin không được tự gửi lại khi rớt mạng để tránh chạy lệnh hai lần. Kiểm tra lịch sử trước khi gửi lại.

## Mô hình tin cậy

- PC tạo khoá P-256 tạm thời. Phần sau dấu # của liên kết chứa khoá công khai. Hai bên dùng ECDH và HKDF-SHA-256 để tạo khoá AES-GCM, mã phòng và mã đối chiếu. Mỗi yêu cầu điều khiển cần một mã thử thách dùng một lần do PC phát, hiệu lực 30 giây.
- Relay chuyển gói tin trong bộ nhớ. Máy chủ thấy địa chỉ kết nối, mã phòng, thời điểm và kích thước gói. **Chỉ dùng Relay do bạn tin cậy vận hành.** Máy chủ cũng phân phối JavaScript của PWA nên người kiểm soát máy chủ có thể thay mã nguồn chạy trên điện thoại. Thiết kế này chưa được kiểm toán bảo mật độc lập.
- Điện thoại lưu CryptoKey không cho xuất trong IndexedDB. PC lưu khoá thiết bị và khoá Relay trong `~/.acm/remote-devices.json`, nằm ngoài thư mục chat. Tệp này chưa được mã hoá ở cấp ứng dụng. Bảo vệ tài khoản hệ điều hành và ổ đĩa. Khi thay khoá Relay, thu hồi các thiết bị cũ, khởi động lại Relay với khoá mới và ghép lại.
- PWA chỉ lưu tài nguyên tĩnh vào bộ nhớ đệm. Nội dung chat mà agent trả về vẫn có thể chứa dữ liệu nhạy cảm. Thu hồi quyền ngăn truy cập tiếp theo, không xoá được dữ liệu đã sao chép.

## Kiểm tra cục bộ

Từ thư mục gốc chạy `npm test --prefix remote`. Để thử trên cùng máy, chạy `npm start --prefix remote` không đặt các biến môi trường và nhập `http://127.0.0.1:8787` trên PC, bỏ trống khoá, mở liên kết ghép nối trên chính máy đó. Địa chỉ loopback không dùng được từ điện thoại. Không công khai chế độ thử nghiệm này.

## Dùng trên điện thoại

- **Tệp và ảnh** — Khi có quyền điều khiển, bấm + để chọn tối đa 10 tệp mỗi tin, mỗi tệp tối đa 100 MB, loại nào cũng được như trên PC. Tệp được tải lên ngay theo từng phần qua kênh mã hoá. Gửi được khi mọi tệp đã tải xong. Ảnh JPEG, PNG, WebP được thu nhỏ sang JPEG tối đa 1 MiB, cạnh dài tối đa 1920 px. Trong lịch sử, điện thoại thấy ảnh và tên các tệp khác, không mở được nội dung tệp. Khả năng đọc tệp phụ thuộc vào agent.
- **Chat mới** — Khi có quyền điều khiển, nút **Chat mới** tạo chat trong cùng dự án với chat đang xem. Chat mới được thêm vào danh sách của điện thoại với cùng quyền, tối đa 20 chat.
- **Duyệt công cụ** — Cấp quyền riêng trên PC khi ghép nối. Điện thoại có thể từ chối hoặc cho phép một lần. Nếu yêu cầu quá dài để hiển thị đầy đủ, hãy duyệt trên PC.
- **Các bước của agent** — Mỗi câu trả lời có dòng gộp các bước công cụ và phần suy nghĩ (bấm để mở) cùng danh sách việc cần làm. Điện thoại chỉ nhận tên công cụ và mô tả ngắn, không nhận nội dung tệp.
- **Agent, model và effort** — Khi có quyền điều khiển, bấm nút dưới hàng chờ để đổi agent (hoặc Tự động), model và effort của chat, giống bộ chọn trên PC. Chế độ quyền chỉ đổi được trên PC.
- **Hàng chờ** — Tin gửi giữa lượt hiện trong hàng chờ. Có thể bỏ từng tin, bỏ hết, gửi ngay khi đang rảnh hoặc dừng lượt hiện tại rồi gửi. Tin đã chuyển cho agent thì không rút lại được.
- **Thay đổi của lượt và hoàn tác** — Dưới câu trả lời có thẻ **Đã đổi N tệp** như trên PC (30 tệp đầu, 20 lượt gần nhất). Mọi điện thoại thấy danh sách tệp. Điện thoại có quyền điều khiển bấm tệp để xem diff (tối đa khoảng 120 KB) và **Hoàn tác lượt này** khi chat không chạy. Giống PC, tệp đã bị sửa tiếp sau lượt đó được giữ nguyên và ACVX chụp lại thư mục trước khi hoàn tác.
- **Thông báo** — Mở PWA từ màn hình chính, bật thông báo và cho phép khi được hỏi. PC cần kết nối được với dịch vụ Web Push của trình duyệt. Thông báo chỉ cho biết có yêu cầu duyệt, lượt đã xong hoặc gặp lỗi. Khoá riêng VAPID cũng nằm trong tệp thiết bị trên PC.
