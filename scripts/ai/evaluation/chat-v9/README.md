# Bộ held-out chat v9

- `heldout-input.csv`: 245 tin nhắn, 223 đoạn chat (17 đoạn nhiều lượt), gộp từ ba bộ do ba người viết độc lập theo
  prompt v9 (mã ca `V9-G-…`, `V9-K-…`, `V9-R-…`). Cột giống `chat-v8/heldout-input.template.csv`; mã kiến thức theo
  `chat-v8/KNOWLEDGE-INDEX.md` (2026-12-07-v9).
- Xử lý trước khi khóa (08/12/2026):
  - căn lại 60 dòng bị lệch cột trong file gốc theo nội dung từng ô (mã K-, số người, tên chi nhánh, ngày dd/mm/yyyy,
    phần còn lại vào `ghi_chu`); sửa 2 dòng 12 cột đặt nhầm ô (`V9-K-30` lượt 1, `V9-R-40`);
  - đổi tiền tố một bộ sang `V9-R-` để không trùng mã ca;
  - bỏ 2 dòng trùng nguyên văn với một lượt trong đoạn nhiều lượt ("Hà Nội", "4 người"); câu cùng nghĩa nhưng khác
    cách diễn đạt được giữ.
- Bỏ thêm 10 dòng (8 ca) không dùng được khi nhập vào hệ thống: câu dừng tìm khi chưa có cuộc tìm xe nào
  (`V9-G-56`, `V9-G-57`, `V9-R-78`), mảnh trả lời không có ngữ cảnh (`V9-G-88`, `V9-R-38`, cả ca `V9-K-34`) và câu mô tả
  kịch bản thay vì lời khách (`V9-R-83`, `V9-R-84`).
- Ngân sách/hộp số (nếu có) nằm trong `ghi_chu` dạng `ngan_sach=…`, `hop_so=…`.
- SHA-256 của `heldout-input.csv` khi khóa: xem commit thêm file này.
