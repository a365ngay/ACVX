# acm — Image generation prompts

Mode: built-in `image_gen`, not CLI. Reference: `assets/acm-workspace-concept.png` (layout only).

## acm-themes-dark-light.png

```text
Use case: ui-mockup.
Create ONE premium art-directed landscape PNG product design comparison, target 3072 by 1728 pixels, crisp high-resolution Vietnamese typography with perfect diacritics. The attached acm screenshot is a layout reference only. This is a new polished visual for acm, a desktop unified chat application for Claude Code and Codex. Linear/Raycast level restraint: flat matte surfaces, precise thin dividers, compact spacing, beautifully legible sans-serif akin Inter with full Vietnamese glyphs, no flashy gradients, no grain, no glassmorphism, no illustrations, no perspective.
COMPOSITION: two equally sized COMPLETE acm desktop windows side by side, left half theme "Than chì", right half theme "Giấy", a narrow neutral gap; precisely aligned identical content and identical three-column layout in EACH window. The left 50% is entirely dark, right 50% entirely warm light. Both window edges fully visible, substantial readable typography rather than microscopic detail. Header above each window says exactly "Than chì" / "Giấy", small captions "Tối · Xanh ngọc" / "Sáng · Xanh ngọc". No giant marketing headline.
Each window has a left project sidebar 23%, dominant central chat 51%, right account/quota inspector 26%, all full height. Keep source reference's recognizable structure: small acm wordmark top left, new chat button, search, project tabs and tree, chat title, agent selector chips, spacious readable messages, bottom composer, right tabs and account information.
Exact Vietnamese strings, keep them short and clean:
Sidebar: "acm", "+ Chat mới", "Tìm phiên…", tabs "Dự án", "Chat", "Lịch sử"; expanded "Studio Demo", active "Nâng cấp giao diện", second "Kiểm tra bố cục", collapsed "Sandbox"; footer "Báo cáo", "Cài đặt".
Central header "Nâng cấp giao diện"; small "~ /studio-demo" path optional. Agent chips "Codex", "Claude Code".
User message: "Cải thiện bố cục acm trên desktop và mobile."
Agent name "Codex", time "10:25". Agent answer "Đã tiếp nhận. Kế hoạch triển khai:" and exactly three checklist lines: checked "Rà soát bố cục hiện tại", checked "Đề xuất bố cục ba cột", unchecked "Kiểm tra và tinh chỉnh". Add small check icons with labels so status is not color alone. Leave generous vertical quiet space. Composer bottom: "Nhắn cho agent…", small toolbar "Tự sửa file", "Codex", paperclip icon, send arrow button.
Right inspector tabs "Tài khoản", "Tệp"; heading "Tài khoản"; row "Claude Code" with smaller "Đang hoạt động" plus dot; row "Codex" with "Sẵn sàng"; divider; heading "Hạn mức còn lại"; quota label "5 giờ" and "68%" above a horizontal bar filled 68%; second label "Tuần" and "42%" above bar filled 42%; secondary "Đặt lại sau 2 giờ" under first bar. Heading "Ngữ cảnh", label "6,2K / 16K", small progress bar 39%.
Every word of UI in Vietnamese exactly as specified except product names. Use large enough type to be read. Consistent 8px grid, 10px corner radii, flat low-contrast ornamental dividers but high-contrast text and controls. Subtle selection row outlined or checkmarked.
LEFT THEME exact flat colors: desk #141719, panel #1B1F22, raised #242A2E, decorative line #343C42, control boundary #7A8992, ink #F1F5F5, secondary #C2CED1, muted readable #9AAAB1, accent #65D6C4, hover #8BE3D5, text on accent #102724. Primary new-chat and send buttons are teal with dark text/icons. Quota fills teal; inset empty tracks #343C42. The user message bubble uses raised #242A2E with tiny teal edge, not a giant saturated fill.
RIGHT THEME exact flat colors: desk #F3F0E9, panel #FAF8F3, raised #FFFFFF, decorative line #DCD7CD, control boundary #7C756B, ink #272B29, secondary #4E5752, muted readable #666E68, accent #086F63, hover #05594F, text on accent #FFFFFF. Primary buttons dark teal with white text. Quota tracks #DCD7CD. White message cards, restrained warm neutral selection.
No unrelated controls, logos, device mockups, people, gradients, rainbow colors, faux code, illegible placeholder text or watermarks. Output one sharp landscape PNG.
```

## acm-theme-picker.png

```text
Use case: ui-mockup.
Generate ONE landscape PNG, target 2400x1600, showing a complete, impeccably crafted acm desktop Settings > Appearance window in Vietnamese. Premium Linear / Raycast product design, flat matte charcoal, restrained teal accent, exquisite precise typography with correct Vietnamese accents. No illustration, gradients, grain, wallpaper, perspective, bright glow or watermark. A real usable settings panel, not a marketing poster. Use ample width so every control is clearly readable.
COMPOSITION: a centered wide settings window nearly fills the image, fully visible edges with 32px outer margin. Left settings navigation column 210px equivalent; main content to the right fills remaining width. Rounded corners 12px, subtle shadow, consistent 8px spacing, fine decorative separators. Top bar small "acm" wordmark, breadcrumb exactly "Cài đặt > Giao diện", close X far right. Left sidebar section title "Cài đặt", navigation "Chung", "Tài khoản", selected "Giao diện", "Phím tắt". Teal understated selection edge. Main column:
1. Heading "Giao diện", subheading "Không gian làm việc theo cách của bạn."
2. Row "Chế độ" left; three-way segmented control right reading exactly "Theo hệ thống" / "Tối" / "Sáng"; "Tối" selected with clear check and lighter surface. This controls appearance scheme; the preview gallery below still displays ALL six options.
3. Section title "Chủ đề". Exactly SIX preview cards in a THREE-COLUMN by TWO-ROW grid, all equal dimensions. Row 1 order "Than chì", "Đêm xanh", "Mực tím". Row 2 order "Giấy", "Sương", "Hổ phách". All names large readable underneath the mini-preview inside each card. Each preview MUST depict a recognizable THREE-COLUMN acm workspace: narrow left project tree, dominant middle with chat bubbles and bottom composer, narrow right account panel with TWO horizontal quota bars. Miniatures can use fine lines for content but card titles and all main UI words must be real clean readable Vietnamese.
Only "Than chì" selected: teal 2px outline and small filled check circle next to the title. Other cards neutral thin outlines. Card miniatures each use these DISTINCT precise colors:
Than chì: desk #141719 panel #1B1F22 raised #242A2E ink #F1F5F5 accent #65D6C4.
Đêm xanh: desk #101827 panel #172236 raised #202E45 ink #EEF3FC accent #8AB9FF.
Mực tím: desk #191622 panel #211D2D raised #2D273B ink #F5F0FA accent #C5A3F5.
Giấy: desk #F3F0E9 panel #FAF8F3 raised white ink #272B29 accent #086F63.
Sương: desk #EEF2F6 panel #F7F9FC raised white ink #202C3D accent #285EA8.
Hổ phách: desk #201914 panel #292019 raised #35291F ink #FAF2E8 accent #ECAF7D.
4. Beneath gallery, compact settings rows with clear labels aligned left, controls right:
"Màu nhấn": a single row of SIX round color swatches teal #65D6C4, blue #8AB9FF, violet #C5A3F5, rose #F1A0B7, amber #ECAF7D, green #7AD7AB. Teal selected with a visible dark check and a separate focus/selection outline. Do not rely on color alone to show selected swatch.
"Cỡ chữ": one horizontal slider with visible thumb around middle and value "14 px", small A / large A at endpoints.
"Mật độ": two-way segmented control "Gọn" / "Thoáng", "Gọn" selected. One control only.
"Giảm chuyển động": a single switch on the right in ON state teal with dark round thumb, accompanying state text "Bật". Secondary text below label "Hạn chế hiệu ứng chuyển cảnh."
Footer small quiet checkmark and text "Đã lưu tự động".
MAIN WINDOW COLOR TOKENS: desk #141719 panel #1B1F22 raised #242A2E decorative divider #343C42, functional border #7A8992, primary text #F1F5F5, secondary #C2CED1, muted #9AAAB1, accent #65D6C4, dark text on accent #102724. All normal labels high contrast. Ornament borders subtle; slider rails and input/switch boundaries sufficiently visible. Typography professional sans-serif with full Vietnamese support, captions no smaller than equivalent 13px, body 15px, heading 26px semibold. Main UI exact specified Vietnamese text, no gibberish. All rows and controls fit without cropping or scrolling. Refined dense productivity desktop aesthetic. Output one sharp landscape PNG.
```

