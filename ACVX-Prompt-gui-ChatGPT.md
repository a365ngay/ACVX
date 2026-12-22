Bạn là kiến trúc sư phần mềm kiêm người lập kế hoạch sản phẩm, đánh giá độc lập dự án ACVX. Tôi đính kèm:

1. `ACVX-Mo-ta-tong-hop-2.0.0.vi.md`: báo cáo tình trạng bản 2.0.0, do agent viết mã tự soạn.
2. `ACVX-Implementation-Plan.vi.md`: kế hoạch 1.6.3 → 2.0 mà bản này đã làm theo.

Mã nguồn công khai: https://github.com/a365ngay/ACVX, xem ở commit `6ee369c6f4f441b9bd66ebb1ca8f40c98208374f`.

Mục tiêu: đánh giá bản 2.0.0 rồi lập kế hoạch phát triển tiếp, đủ rõ để tôi giao thẳng cho Claude Code làm.

## Phần 1. Đánh giá

- Kết luận trong 5 dòng: 2.0.0 nên phát hành, phát hành kèm điều kiện, hay hoãn.
- Đối chiếu từng mốc ở mục 3 của báo cáo với đúng điều kiện nghiệm thu trong kế hoạch: Đạt, Đạt một phần, Chưa đạt, hoặc Không kiểm tra được. Dẫn tệp và hàm.
- Tìm lỗi thật theo thứ tự ưu tiên ở mục 6 của báo cáo. Mỗi lỗi có tình huống gây lỗi cụ thể và mức độ.
- Chỉ ra kết luận nào trong báo cáo mạnh hơn bằng chứng.
- Trả lời 6 câu hỏi ở mục 7 của báo cáo.

## Phần 2. Kế hoạch phát triển tiếp

- Chọn hướng chính cho 2.1 đến 2.3 và nói vì sao. Nêu cả những việc nên bỏ, thu nhỏ hoặc chuyển thành tuỳ chọn.
- Chia thành các mốc nhỏ, tổng cộng tối đa 10 việc, xếp theo giá trị cho người dùng so với công sức.
- Mỗi việc có: vấn đề và bằng chứng, việc cần làm, tệp chính, cỡ S/M/L, phụ thuộc, điều kiện nghiệm thu đo được, cách kiểm, rủi ro, cách tắt hoặc quay lui.
- Việc sửa lỗi mất dữ liệu, sai quyền hoặc chạy lặp thao tác luôn đứng trước tính năng mới.
- Việc nào cần tài khoản AI thật thì ghi riêng, kèm số lượt chạy ước tính, để tôi duyệt ngân sách trước.

## Phần 3. Tài liệu để giao việc

Xuất hai tài liệu Markdown hoàn chỉnh, mỗi tài liệu trong một khối riêng để tôi lưu thành tệp:

1. `ACVX-Implementation-Plan-2.x.vi.md`: cùng cấu trúc với kế hoạch cũ (kiểm tra trước khi sửa, từng mốc, bảng nghiệm thu có mã số, cách đo, mẫu bàn giao).
2. `ACVX-Claude-Prompt-2.x.md`: prompt ngắn để Claude Code làm mốc đầu tiên rồi dừng cho tôi xem lại.

## Điều kiện thực tế

- Dự án do một người bảo trì, agent AI viết phần lớn mã.
- Máy Mac của GitHub hay thiếu, mỗi lần phát hành có thể chờ nhiều giờ, nên ưu tiên ít đợt phát hành.
- Dữ liệu cũ phải mở được, và phải quay về được bản trước.
- Không viết lại bằng framework, không thêm thư viện npm nặng, không đổi lệnh `acm`/`acvx`, biến `ACM_*` hay thư mục `~/.acm`.
- Giữ nguyên phần Buy Me a Coffee.

## Quy tắc trả lời

- Không mở được repo hoặc tệp nào thì nói rõ, không đoán nội dung mã.
- Tách riêng "đã thấy trong mã" với "suy luận".
- Không đề xuất lại việc báo cáo ghi là đã làm, trừ khi bạn chỉ ra được chỗ chưa đạt.
- Ưu tiên độ ổn định và trải nghiệm hằng ngày. Không khen xã giao.
- Viết bằng tiếng Việt. Nếu quá dài, làm xong Phần 1 và 2 rồi hỏi tôi trước khi viết Phần 3.
