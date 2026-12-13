# acm — Sáu chủ đề giao diện

## Đề xuất mỹ thuật

Giữ bố cục ba cột từ ảnh tham chiếu: điều hướng Dự án / Chat / Lịch sử ở trái, hội thoại và ô soạn tin ở giữa, tài khoản cùng quota 5 giờ / tuần ở phải. Chat là điểm nhìn chính; màu nhấn chỉ dẫn thao tác, lựa chọn và tiến độ. Nền phẳng, phân lớp nhẹ, không gradient trang trí.

Ngôn ngữ sản phẩm: phiên làm việc, dự án, Claude Code, Codex, ngữ cảnh, hạn mức và lịch sử. Cặp quota 5 giờ / tuần là dấu hiệu riêng của acm. Thế giới màu gồm than chì, mực navy, mực tím, giấy ngà, sương xanh và hổ phách. Tránh đen/trắng tuyệt đối cho nền đọc dài, neon phủ diện rộng và thẻ màu trang trí cạnh tranh với chat.

Định hướng chữ: sans-serif hỗ trợ đầy đủ tiếng Việt, nội dung 14–15 px, nhãn 13–14 px, tiêu đề 22–26 px; phân cấp bằng độ đậm và khoảng cách. Lưới 8 px, padding 12–16 px, bo góc 8–12 px. Hai ảnh là concept tạo sinh để duyệt thị giác, chưa phải giao diện đã triển khai.

- **Than chì** (`graphite`, dark): Trung tính, gọn và tập trung. Xanh ngọc làm điểm neo cho thao tác chính; đề xuất mặc định cho chế độ tối.
- **Đêm xanh** (`midnight`, dark): Navy dịu với xanh dương sáng, hợp không gian làm việc thiên kỹ thuật; ít sắc đen tuyệt đối.
- **Mực tím** (`ink`, dark): Nền mực pha tím, sắc tím sáng vừa đủ nổi trên chat dài; kín đáo nhưng có cá tính.
- **Giấy** (`paper`, light): Giấy ngà và xanh ngọc đậm, ấm và dễ đọc ban ngày; đề xuất mặc định cho chế độ sáng.
- **Sương** (`mist`, light): Nền xám xanh lạnh, trắng sạch và xanh dương đậm; tạo cảm giác sáng, rõ và chính xác.
- **Hổ phách** (`amber`, dark): Nâu than ấm và cam đất dịu, gợi bàn làm việc buổi tối; chữ kem tránh chói.

## Bảng mã màu

### Nền và đường phân cách

| Chủ đề | `desk` | `panel` | `raised` | `line` | `line-strong` |
|---|---|---|---|---|---|
| Than chì | `#141719` | `#1B1F22` | `#242A2E` | `#343C42` | `#7A8992` |
| Đêm xanh | `#101827` | `#172236` | `#202E45` | `#33435C` | `#8293AE` |
| Mực tím | `#191622` | `#211D2D` | `#2D273B` | `#433A53` | `#9788A5` |
| Giấy | `#F3F0E9` | `#FAF8F3` | `#FFFFFF` | `#DCD7CD` | `#7C756B` |
| Sương | `#EEF2F6` | `#F7F9FC` | `#FFFFFF` | `#D6DEE8` | `#6D798A` |
| Hổ phách | `#201914` | `#292019` | `#35291F` | `#4D3D30` | `#A18A74` |

### Chữ và thao tác

| Chủ đề | `ink` | `ink-soft` | `mute` | `accent` | `accent-hover` | `accent-ink` |
|---|---|---|---|---|---|---|
| Than chì | `#F1F5F5` | `#C2CED1` | `#9AAAB1` | `#65D6C4` | `#8BE3D5` | `#102724` |
| Đêm xanh | `#EEF3FC` | `#C4CEE0` | `#9CAEC7` | `#8AB9FF` | `#AACDFF` | `#12233D` |
| Mực tím | `#F5F0FA` | `#D3C8E0` | `#B1A2C1` | `#C5A3F5` | `#D7BEFA` | `#29183F` |
| Giấy | `#272B29` | `#4E5752` | `#666E68` | `#086F63` | `#05594F` | `#FFFFFF` |
| Sương | `#202C3D` | `#47586B` | `#606F82` | `#285EA8` | `#214D8A` | `#FFFFFF` |
| Hổ phách | `#FAF2E8` | `#DFCCB8` | `#C0A78F` | `#ECAF7D` | `#F4C39C` | `#332014` |

### Trạng thái

| Chủ đề | `ok` | `warn` | `bad` |
|---|---|---|---|
| Than chì | `#7AD7AB` | `#E8BE70` | `#F19A98` |
| Đêm xanh | `#7CD9B1` | `#EDC77B` | `#F5A3AF` |
| Mực tím | `#8DD7BA` | `#E8C17D` | `#F1A0B7` |
| Giấy | `#216943` | `#865900` | `#B13E3E` |
| Sương | `#236B4B` | `#865D13` | `#B63F50` |
| Hổ phách | `#A5CF9A` | `#EDCA7C` | `#F0A099` |

## Quy tắc sử dụng

- `desk`: nền làm việc trung tâm; `panel`: hai panel bên; `raised`: thẻ tin nhắn, ô soạn tin và bề mặt nổi.
- `line`: đường chia trang trí và rãnh quota. Không dùng token này làm dấu hiệu duy nhất để nhận biết điều khiển.
- `line-strong`: viền input, checkbox chưa chọn và dấu hiệu điều khiển thiết yếu; đạt tối thiểu 3:1 trên ba nền và rãnh `line`.
- `ink`, `ink-soft`, `mute`: chữ chính, phụ và metadata; giữ màu đặc, không giảm opacity thêm.
- `accent` / `accent-hover`: nút chính, liên kết và lựa chọn. Luôn dùng `accent-ink` trên nút có nền accent; không mặc định dùng chữ trắng ở theme tối.
- `ok`, `warn`, `bad`: chữ hoặc biểu tượng trạng thái trên ba nền, không phải nền badge cho chữ trắng. Đi kèm nhãn hoặc icon; không chỉ truyền đạt bằng màu.
- Quota có nhãn “Hạn mức còn lại”, “5 giờ” / “Tuần” và tỷ lệ phần trăm; màu thanh không thay thế con số.
- Dấu chọn chủ đề và màu nhấn dùng check/ring. Giảm chuyển động có công tắc và chữ “Bật”. Gallery gồm đủ sáu theme ngay cả khi chế độ hiện tại là Tối.
- Hàng màu nhấn trong ảnh là minh họa lựa chọn. Nếu triển khai đổi màu nhấn độc lập, cần kiểm tra lại `accent`, `accent-hover`, `accent-ink` theo nền đang dùng; báo cáo hiện tại chỉ chứng minh các tổ hợp mặc định trong JSON.

## Kiểm tra tương phản

Đã tính 204 cặp màu (34/theme) bằng độ chói tương đối sRGB. So sánh tỷ lệ đầy đủ với ngưỡng, không làm tròn trước khi quyết định đạt/rớt. Các số hiển thị dưới đây được cắt xuống hai chữ số thập phân.

- 26 cặp chữ/theme: `ink`, `ink-soft`, `mute`, `accent`, `accent-hover`, `ok`, `warn`, `bad` trên cả ba nền; `accent-ink` trên accent và hover. Ngưỡng 4,5:1.
- 8 cặp phi văn bản/theme: `line-strong` trên ba nền và `line`; accent/ok/warn/bad trên rãnh `line`. Ngưỡng 3:1.

| Chủ đề | Chữ: thấp nhất | Phi văn bản: thấp nhất | Kết quả |
|---|---|---|---|
| Than chì | 6.05:1 | 3.11:1 | 34/34 |
| Đêm xanh | 6.04:1 | 3.20:1 | 34/34 |
| Mực tím | 6.01:1 | 3.24:1 | 34/34 |
| Giấy | 4.61:1 | 3.17:1 | 34/34 |
| Sương | 4.56:1 | 3.25:1 | 34/34 |
| Hổ phách | 6.15:1 | 3.16:1 | 34/34 |

Nguồn: [W3C — Contrast (Minimum), SC 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) và [W3C — Non-text Contrast, SC 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

Đây là kiểm tra tương phản của token theo cách dùng đã nêu, không phải chứng nhận WCAG cho toàn bộ app hay từng pixel PNG. Ảnh tạo sinh có thể lệch nhẹ mã màu; `palettes.json` là nguồn màu chính xác để triển khai.

## Tệp bàn giao

- `acm-themes-dark-light.png`: cùng nội dung và cấu trúc acm, Than chì bên trái / Giấy bên phải.
- `acm-theme-picker.png`: Cài đặt > Giao diện; ba chế độ, lưới 6 mini-preview ba cột, màu nhấn, cỡ chữ, mật độ và Giảm chuyển động.
- `palettes.json`: cấp gốc có `themes`; mỗi phần tử có `id`, `name`, `scheme`, `colors` và đủ 14 token.
- `contrast-audit.json`: tỷ lệ và ngưỡng của từng cặp màu.
- `prompts.md`: toàn bộ hai prompt đã dùng với công cụ built-in `image_gen`.

Chỉ ghi tệp trong `outputs/theme/`; không sửa `src/`, không khởi động hay can thiệp dịch vụ.

