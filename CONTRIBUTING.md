# Đóng góp cho ACVX

Cảm ơn bạn muốn đóng góp! Nhánh `main` được bảo vệ: không ai push thẳng vào `main`
(trừ chủ repo và tài khoản được chủ repo cấp quyền). Mọi thay đổi đi qua Pull Request.

## Quy trình

1. **Fork** repo này về tài khoản của bạn (nút *Fork* trên GitHub).
2. Clone bản fork và tạo nhánh mới từ `main`:
   ```bash
   git clone https://github.com/<tài-khoản-của-bạn>/ACVX.git
   cd ACVX
   git checkout -b fix/mo-ta-ngan
   ```
3. Sửa code, chạy test (Node.js ≥ 22.16, không cần cài thư viện):
   ```bash
   npm test
   ```
   Chạy vài file: `node tools/test-run.mjs test/board.test.mjs`. Lệnh này cho test một thư mục tạm riêng và xoá nó khi xong; `node --test` gọi thẳng để lại hàng trăm thư mục `acm-*` trong thư mục tạm của máy (lần chạy `npm test` sau xoá những thư mục cũ hơn một ngày).
4. Commit, push lên fork của bạn rồi mở **Pull Request** vào `a365ngay/ACVX:main`.
   GitHub Actions tự chạy toàn bộ test trên Windows, Linux và macOS (mục **All tests**).
5. Chủ repo xem xét. PR chỉ được merge khi:
   - có ít nhất 1 lượt duyệt của chủ repo (CODEOWNERS),
   - mục **All tests** đạt,
   - mọi trao đổi trong PR đã được giải quyết,
   - nhánh đã cập nhật theo `main` mới nhất.

## Lưu ý

- Mỗi PR nên làm một việc, mô tả rõ thay đổi và cách đã kiểm tra.
- Không commit khoá API, token, file `.env`, dữ liệu trong `~/.acm` hay ảnh chụp có thông tin cá nhân.
- Lệnh CLI vẫn là `acm` (bí danh `acvx`), thư mục dữ liệu `~/.acm`: đừng đổi các tên nội bộ này trong PR nếu chưa trao đổi trước.
