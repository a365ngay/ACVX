# ACVX 2.1.2 — Trả lời review độc lập lần 4

Nền: `3ccbf0c` (gồm `493e103`). Bản sửa: `1e2a9d2` trên `main`, phát hành trong 2.1.3.

## Kết quả

| ID | Đánh giá | Cách sửa |
|---|---|---|
| R4-01 | Đúng, tái hiện được cả hai bài | Khoá bắt buộc cho cả bên ghi và bên cắt |
| R4-02 | Đúng, tái hiện được | Server desktop chỉ có hiệu lực trong lần cấp quyền mà nó được khởi động |
| R4-03 | Đúng, tái hiện bằng cách giả lập nhánh `execve` trên Windows | Mỗi việc lúc thoát chạy riêng, một việc lỗi không chặn việc khác |
| R4-04 | Không lộ trên Windows (bài gốc đã đạt trước khi sửa) | MCP chờ đầu ra được đọc hết rồi mới thoát, tối đa 30 giây |

### R4-01

- Không lấy được khoá sau 1 giây thì không ghi. Phần một lượt để lại được giữ trong bộ nhớ, vẫn hiện trong chat và được thử lại mỗi 3 giây.
- Thoát khi vẫn chưa ghi được: tin được để trong `chat-left/<id>.add-…`, ACVX đọc hoặc ghi chat đó lần sau sẽ đưa vào.
- Mỗi lúc một lần cắt, theo một khoá riêng. Không khoá được thì từ chối, báo 409 và không đổi gì.
- Trước khi thay tệp, tệp cũ được giữ thêm một tên (`chat-left/<id>.cut-<kích thước>`), rồi khoá lịch sử được nhả trong lúc rename. Khi lấy lại khoá, những gì đã ghi vào tệp cũ được chép sang tệp mới. Nếu ACVX chết ở giữa, lần đọc hoặc ghi sau làm nốt.
- Tin từ trình duyệt, tin gửi giữa lượt, tin đồng bộ từ phiên gốc và lượt bị ngắt giờ cũng được giữ lại khi chưa ghi được.

Bài thử đầu tiên của R4-01 đòi tin phải ghi được trong lúc bên cắt dừng trước rename. Vì vậy khoá được nhả ở đoạn đó, thay vì giữ suốt và từ chối bên ghi. Không assertion nào bị sửa.

### R4-02

- Mã lần cấp của server phải trùng với mã trong cài đặt trước mỗi thao tác. Cấp lại hoặc đổi sang chỉ xem đều làm server cũ hết hiệu lực.
- Server không được báo mã (bản cũ, hoặc chạy tay) gắn với mã nó thấy đầu tiên. Nếu quyền mới là chỉ xem, server loại này còn xem được, không điều khiển được.

## Kiểm chứng

- Windows 11, Node 24.19.0: 1.174 bài, 1.162 đạt, 0 lỗi, 12 bỏ qua; remote 19/19. Sau lượt đó chỉ thêm việc dọn `chat-left` khi xoá chat, kèm một bài thử, và chỉ chạy lại các tệp liên quan.
- Các bài R4-01 và bài hai bên cắt, hai bên ghi chạy lặp 12 lượt, bốn lượt một lúc: đều đạt.

## Chưa kiểm chứng

- macOS và Linux: xem kết quả CI ở mục 2.1.3 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).
- Bản gốc `ACVX-R3.patch` không có trên máy này. Đã chạy `test/review3.test.mjs` và bốn bài reviewer trong kho mã.
- Agent thật giữ phiên desktop qua hai lần cấp quyền. Chỉ thử với host giả.
- Timeout F07-07: nhiều khả năng là lỗi thoát của Node đã sửa ở `493e103`, chưa chứng minh được trên đúng lần timeout đó. Lỗi focus thẻ duyệt trên Linux đã tìm ra nguyên nhân và đã sửa, xem mục 2.1.3 của [acvx-upgrade-status.vi.md](acvx-upgrade-status.vi.md).

## Giới hạn còn lại

- Tắt cưỡng bức khi tin còn chờ trong bộ nhớ thì mất tin đó.
- Nơi tệp khoá không mở được, tin vẫn được ghi không có khoá, nếu không thì lịch sử không bao giờ được lưu. ACVX gặp lỗi này không cắt, và bên cắt có khoá sẽ chép phần ghi thêm sang.
- Bản tới 2.1.2 không theo quy tắc mới, nên chạy bên cạnh vẫn có thể làm mất tin.
- Chờ khoá vẫn chặn luồng chính tối đa 1 giây mỗi lần.
- Quay lại 2.0.0 vẫn không an toàn, như review đã nêu.

## Cảnh báo đề nghị thêm vào ghi chú phát hành 2.1.2

> **Cảnh báo về lịch sử chat:** Phiên bản 2.1.2 vẫn có thể mất tin nhắn nếu nhiều tiến trình ACVX đồng thời sử dụng cùng dữ liệu và một bên thực hiện Thử lại hoặc Sửa. Trong thời gian chờ bản vá, chỉ mở một tiến trình ACVX trên mỗi thư mục dữ liệu và sao lưu `~/.acm` trước khi thao tác với lịch sử quan trọng.
