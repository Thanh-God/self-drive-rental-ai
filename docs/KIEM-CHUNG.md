# Kiểm chứng — KDrive

Bản chỉ đường để tự bật ứng dụng, đi tới từng chức năng và biết đúng hay sai. Kết quả từng lần chạy nằm ở `.runtime/verify/`, không ghi vào đây.

## Chạy ứng dụng

Chạy tại thư mục gốc dự án.

| Việc | Lệnh | Dấu hiệu thành công |
|---|---|---|
| Kiểm tất cả luồng | `python scripts/verify/run.py` | dòng cuối `ĐẠT`, mã 0 (khoảng 1 phút) |
| Kiểm một luồng | `python scripts/verify/run.py --flow core` | như trên |
| Bật để tự xem | `python scripts/verify/run.py --serve` (chạy nền) | `SẴN SÀNG: http://127.0.0.1:5300` |
| Tắt bản tự xem | `python scripts/verify/run.py --stop` | `Đã tắt.` |
| Test backend | `./mvnw -o verify` tại `backend/`, JDK 21 | `BUILD SUCCESS` (khoảng 12 phút, chạy nền) |
| Test cần MySQL thật | `python scripts/verify/mysql_tests.py` (cần Docker; tự tạo và xóa MySQL tạm) | dòng cuối `ĐẠT` |
| Test giao diện | `npm test`, `npm run lint` tại `frontend/` | `fail 0`, lint không báo gì |

- **Dữ liệu thử:** cơ sở dữ liệu H2 mới tinh cho mỗi lần chạy, có 4 tài khoản mẫu và 3 xe. Khi `--serve`, tài khoản nằm ở `.runtime/verify/<giờ chạy>/accounts.txt`.
- **Không được đụng:** MySQL website (cổng 33385), file `.env*`, dịch vụ ở cổng 8080/5173. Bộ kiểm tự đặt mọi biến môi trường nên không đọc các mục này.
- **Cần sẵn:** JDK 21 (`KDRIVE_JAVA_HOME`), Playwright (`KDRIVE_PLAYWRIGHT`), thư viện Maven và npm đã tải.
- Không chạy cùng lúc với `mvnw verify` vì dùng chung `backend/target`.

## Bản đồ chức năng

Trang và tiêu đề đều được luồng `pages` mở thử; cột cuối cho biết phần thao tác do luồng nào kiểm.
`api/` = `frontend/src/pages/api/`, `bk/` = `backend/src/main/java/com/carrental/modules/`.

| Chức năng | Tên hay gọi | Cách đi tới | Vai trò | Code chính | Dấu hiệu chạy đúng | Kiểm |
|---|---|---|---|---|---|---|
| Tìm xe, báo giá, đặt | "đặt xe", "chỗ chọn ngày" | `/vehicles` → xe → Kiểm tra giá & lịch | Khách | `api/ApiScreens.jsx`, `bk/booking/service/BookingService.java` | đúng số ngày × giá; đơn "Chờ xác nhận"; xe hết rảnh | core |
| GPLX và ảnh | "bằng lái" | `/user/profile?tab=license` | Khách | `components/user/LicensePhotos.jsx`, `bk/user/service/LicenseService.java` | có nút "Xem hai mặt GPLX" | core |
| Duyệt đơn | "hàng đợi" | `/staff/queue` → đơn; ảnh GPLX ở tab Giao–nhận & GPLX | Nhân viên nhận | `bk/operation/service/` | đơn "Đã xác nhận", có hợp đồng | core |
| Hợp đồng, đồng ý | "ký hợp đồng" | chi tiết đơn → Hợp đồng | Khách | `components/booking/Contract*.jsx`, `bk/contract/service/ContractService.java` | hiện giờ đã đồng ý; chưa đồng ý thì không giao xe được | core |
| Tiền thuê còn lại | "ghi nhận thu tiền" | chi tiết đơn → tab Thanh toán | Nhân viên nhận | `components/booking/RentalBalance.jsx`, `bk/booking/service/RentalBalanceService.java` | "Đã ghi nhận" | core |
| Giao và nhận xe | "bàn giao", "trả xe" | `/staff/handover`, `/staff/return` | Nhân viên nhận / trả | `components/booking/ReturnReceipt.jsx` | "Đang thuê", rồi "Đã hoàn tất"; xe rảnh lại | core |
| Gia hạn thuê | "thêm ngày" | chi tiết đơn đang thuê → Gia hạn thuê | Khách, nhân viên trả | `components/booking/BookingExtension.jsx`, `bk/booking/service/ExtensionService.java` | ngày trả chỉ đổi sau khi ghi nhận tiền | core |
| Hóa đơn | "bill" | chi tiết đơn → Hóa đơn | Khách | `bk/invoice/service/InvoiceService.java` | tổng gồm cả ngày gia hạn | core |
| Khu quản trị | "bảng bên trái", "dashboard" | `/admin` và menu trái | Quản trị | `api/Api*.jsx` | đúng tiêu đề, không lỗi tải; vai trò khác bị chặn | chỉ mở trang |
| Lộ trình, trợ lý chat | "gợi ý lộ trình", "chatbot" | chi tiết đơn → Lộ trình; nút góc phải | Khách | `bk/ai/` | trang mở được | chỉ mở trang lộ trình |

## Luồng kiểm thử

| Luồng | File | Kiểm tra điều gì |
|---|---|---|
| core | `scripts/verify/flow-core.cjs` | Bấm trên màn hình thật từ khai GPLX đến hóa đơn; đọc lại trạng thái, tiền, lịch xe; người lạ và chi nhánh khác không xem được đơn |
| pages | `scripts/verify/flow-pages.cjs` | 26 trang của 4 vai trò mở đúng tiêu đề, không lỗi script hay lỗi máy chủ; vai trò sai bị chặn |

Thêm chức năng thì thêm bước vào luồng core hoặc một dòng vào `PAGES`, rồi cập nhật bản đồ. Muốn chắc luồng bắt được lỗi: sửa hỏng bản dựng trong `.runtime/verify/app` hoặc `dist` rồi chạy `--skip-build`.

## Rào chắn đang có

| Rào chắn | Chặn lỗi gì | Lớp |
|---|---|---|
| `EndpointAuthorizationMatrixTest` | API mới quên khai báo quyền | Máy chặn |
| Flyway + Hibernate `validate` | bảng lệch với code | Máy chặn |
| `scripts/verify/test_run.py`, `test_mysql_tests.py` | bộ kiểm lỡ dùng dữ liệu hoặc khóa thật; test cần MySQL bị bỏ quên | Máy chặn |
| `.github/workflows/tests.yml` | mỗi lần push: test backend, test trên MySQL, test giao diện, luồng `core` và `pages` | Máy chặn |
| Hook commit/push local | nội dung commit sai quy định | Máy chặn |

## Chưa kiểm được

- `mvnw verify` dùng H2 nên không chứng minh khóa, giao dịch đồng thời và migration trên MySQL; phần này do `mysql_tests.py` kiểm. Các test nghiệp vụ còn lại chỉ chạy trên H2.
- Chưa có trong luồng: cọc QR, ảnh hiện trạng xe (đang tắt yêu cầu), trả muộn, hủy và hoàn tiền, đổi xe, sự cố, gửi email thật, trợ lý chat với nhà cung cấp thật, tính đường OSRM.
