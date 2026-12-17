# Giai đoạn 1 — Phạm vi và yêu cầu hệ thống

> Cập nhật 29/09/2026: đã hợp nhất phạm vi đa chi nhánh, GPLX và sự cố duyệt ngày 28/09. Đây là yêu cầu, không phải danh sách chức năng hoàn thành. Chính sách chuẩn tại [sổ quyết định](../architecture/decisions.md), schema thực tại [thiết kế database](../database/database-design.md), sai lệch source tại [audit kiến trúc](../architecture/system-architecture.md).

**Đề tài:** Xây dựng hệ thống cho thuê xe tự lái tích hợp trí tuệ nhân tạo hỗ trợ lựa chọn phương tiện và lập kế hoạch hành trình cá nhân hóa  
**Phiên bản:** Baseline 29/09/2026 sau hợp nhất
**Phạm vi:** Khóa luận cá nhân, thời gian dự kiến khoảng 3 tháng

## 1. Mục tiêu

Xây dựng ứng dụng web mô phỏng doanh nghiệp cho thuê xe tự lái. Hệ thống hỗ trợ khách hàng tìm và đặt xe, nhân viên vận hành đơn thuê và quản trị viên quản lý dữ liệu. Hai chức năng AI trọng tâm là gợi ý phương tiện và lập kế hoạch hành trình cá nhân hóa.

## 2. Công nghệ và nguyên tắc kiến trúc

- Frontend: React.js.
- Backend: Java Spring Boot, REST API.
- Database: MySQL, truy cập bằng Spring Data JPA/Hibernate.
- Xác thực và phân quyền: Spring Security + JWT.
- AI: provider hoặc mô hình tự train chưa chốt; Gemini là phương án ban đầu. Chỉ tích hợp qua backend, sau khi core được hoàn thiện.
- Bản đồ: một Map API được gọi qua adapter phía backend.
- Ưu tiên modular monolith, có ranh giới module rõ ràng và phù hợp triển khai một cá nhân.

Backend là nguồn có thẩm quyền cho tài khoản, quyền, tình trạng xe, lịch thuê, giá, đơn hàng và dữ liệu địa điểm. Gemini không được truy cập database trực tiếp, không tự quyết định giá/availability và không tạo ID nghiệp vụ. Map API cung cấp dữ liệu vị trí/tuyến; backend xác thực và quản lý dữ liệu được lưu.

## 3. Actor và trách nhiệm

| Actor | Mô tả | Trách nhiệm chính |
|---|---|---|
| Guest | Người chưa đăng nhập | Duyệt, tìm kiếm, lọc xe; xem thông tin công khai; đăng ký và đăng nhập. Có thể thử chức năng AI theo chính sách sản phẩm. |
| User | Khách hàng đã đăng nhập | Quản lý hồ sơ; tạo/hủy đơn thuê của mình; xem lịch sử, hợp đồng và hóa đơn; sử dụng AI; gửi đánh giá đủ điều kiện. |
| Staff | Nhân viên vận hành | Xem và xử lý đơn; xác nhận/từ chối; bàn giao/nhận xe; cập nhật tình trạng vận hành và hoàn tất đơn. |
| Admin | Quản trị viên | Quản lý User/Staff, quyền, xe, hãng/loại xe, địa điểm; kiểm duyệt đánh giá; xem thống kê và trạng thái tích hợp. |

Guest là actor không xác thực, không phải role tài khoản. Role tài khoản dự kiến gồm `USER`, `STAFF`, `ADMIN`. Gemini và dịch vụ bản đồ là hệ thống bên ngoài, không tính là actor nghiệp vụ.

## 4. Phạm vi chức năng

### 4.1 Bắt buộc cho MVP

1. Đăng ký, đăng nhập, đăng xuất; quản lý hồ sơ cơ bản và phân quyền theo role.
2. Xem, tìm kiếm, lọc và xem chi tiết xe; hiển thị hình ảnh, giá, số chỗ, loại xe và tiện nghi.
3. Kiểm tra lịch khả dụng, tạo đơn thuê, xem đơn và hủy theo chính sách.
4. Staff xác nhận/từ chối đơn, ghi nhận bàn giao/nhận xe và hoàn tất đơn.
5. Tra cứu hợp đồng và hóa đơn gắn với đơn; cọc giữ chỗ chỉ thử nghiệm VNPAY Sandbox theo [chính sách cọc](../modules/booking-deposit.md).
6. User gửi rating/nội dung sau khi đơn hoàn thành; Admin kiểm duyệt trạng thái hiển thị.
7. Recommendation: hard-filter xe bằng backend, chấm điểm/xếp hạng, AI hỗ trợ phân tích free text hoặc giải thích; công nghệ cuối cùng còn mở.
8. Itinerary: lấy candidate location từ catalog địa điểm, ước tính tuyến bằng Map API (OSRM), backend xét thứ tự và kiểm tra lịch khả thi, AI chỉ viết lời giải thích cho lịch đã kiểm, khách chủ động lưu (hiện hành từ G3/G4, 03/12/2026; phương án gốc để AI lập lịch).
9. Admin quản lý tài khoản, dữ liệu xe, hãng/loại xe và địa điểm.
10. Nhận/trả khác chi nhánh được phép, Staff theo chi nhánh, phí tuyến snapshot và kiểm tra chuỗi vị trí xe.
11. GPLX tương thích xe/hệ bằng/hạn chế/hạn dùng; Staff đối chiếu trước bàn giao, không lưu ảnh.
12. Hồ sơ sự cố/vi phạm độc lập booking, căn cứ trách nhiệm và chi phí tách rõ; Staff đánh giá, Admin duyệt yêu cầu, khách phản hồi. Không tự khấu trừ cọc.

### 4.2 Nên có nếu còn thời gian

- Dashboard số liệu vận hành cơ bản.
- Thông báo trong ứng dụng khi trạng thái đơn đổi.
- Ghi chú/biên bản tình trạng xe lúc giao nhận.
- User chỉnh sửa hoặc xóa hành trình đã lưu.
- Tìm kiếm địa điểm theo loại hình.

### 4.3 Ngoài phạm vi bắt buộc

- Thanh toán thật và cọc bảo đảm thiệt hại; cọc giữ chỗ VNPAY Sandbox là phần mở rộng riêng. Phần tiền thuê còn lại chỉ được **ghi nhận thủ công một lần (mô phỏng)** trước bàn giao theo [ghi nhận phần còn lại](../modules/rental-balance.md), không thu tiền thật.
- Thuê xe có tài xế.
- Bảo hiểm tự động, GPS/IoT, quản lý bảo dưỡng nâng cao.
- Huấn luyện LLM lớn từ đầu hoặc recommendation học từ dữ liệu lớn. Mô hình nhỏ tự train sẽ được đánh giá sau backend, chưa mặc định thuộc phần đã triển khai.
- Microservices, phân quyền permission tùy biến phức tạp.
- Email/SMS thương mại và báo cáo tài chính nâng cao.

## 5. Yêu cầu chức năng

| ID | Yêu cầu |
|---|---|
| FR-01 | Guest có thể đăng ký tài khoản bằng thông tin hợp lệ; email không được trùng. |
| FR-02 | Hệ thống xác thực thông tin đăng nhập và áp dụng quyền theo `USER`, `STAFF`, `ADMIN`. |
| FR-03 | User cập nhật hồ sơ và đổi mật khẩu; mật khẩu không được lưu dạng rõ. |
| FR-04 | Guest/User xem danh sách, tìm kiếm, lọc và xem chi tiết xe. |
| FR-05 | Hệ thống kiểm tra khả dụng xe theo khoảng thời gian trước và trong lúc tạo đơn. |
| FR-06 | User tạo đơn thuê; server tính số ngày, tiền thuê, tiền cọc (nếu có) và lưu snapshot giá. |
| FR-07 | User chỉ xem và thao tác trên đơn của mình; được hủy khi đáp ứng chính sách. |
| FR-08 | Staff xem đơn cần xử lý, xác nhận/từ chối và ghi nhận lý do khi từ chối. |
| FR-09 | Staff ghi nhận giao xe, nhận xe trả và cập nhật trạng thái đơn/tình trạng vận hành. |
| FR-10 | User và Staff tra cứu hồ sơ hợp đồng/hóa đơn theo quyền; Admin có thể tra cứu toàn hệ thống. |
| FR-11 | User gửi tối đa một đánh giá cho đơn đã hoàn tất; Admin có thể ẩn/hiện đánh giá. |
| FR-12 | Backend lọc các xe không hoạt động, không đủ điều kiện hoặc bị trùng lịch trước khi recommendation. |
| FR-13 | Backend chấm điểm và xếp hạng xe theo tiêu chí đầu vào; trả score breakdown. |
| FR-14 | Gemini hỗ trợ phân tích yêu cầu tự nhiên và/hoặc giải thích các xe backend đã xếp hạng. |
| FR-15 | Backend lấy địa điểm ứng viên từ catalog địa điểm và thông tin tuyến cần thiết từ Map API (OSRM) cho itinerary. |
| FR-16 | Backend lập lịch trình một ngày từ constraint và candidate locations; Gemini chỉ viết lời giải thích cho lịch đã kiểm (G3/G4, 03/12/2026; phương án gốc: Gemini tạo lịch trình). |
| FR-17 | Backend kiểm tra itinerary, lưu và cho User xem lại kế hoạch. |
| FR-18 | Admin quản lý User/Staff, xe, hãng/loại xe, địa điểm và đánh giá. |
| FR-19 | Lỗi/timeout/quota từ Gemini hoặc Map API được xử lý có thông báo; không làm sai dữ liệu nghiệp vụ. |
| FR-20 | Chọn chi nhánh nhận/trả trong tuyến được mở; backend kiểm tra thời gian và chuỗi chi nhánh, snapshot phí tuyến; Staff thao tác đúng chi nhánh. |
| FR-21 | Khai báo GPLX tương thích, còn hạn đến hết chuyến; Staff đối chiếu trước bàn giao và lưu kết quả. |
| FR-22 | Ghi nhận sự cố/vi phạm kể cả báo muộn; thẩm định chứng cứ/căn cứ, chi trả bên khác, yêu cầu bồi thường và phản hồi, tách khỏi trạng thái booking. |

FR-14/19 dùng Gemini theo phương án gốc, FR-16 chỉ dùng Gemini cho lời giải thích; ranh giới chức năng giữ nguyên khi chốt provider/mô hình khác, chưa xem là tích hợp đã hoàn thành.

## 6. Yêu cầu phi chức năng

| Nhóm | Tiêu chí |
|---|---|
| Bảo mật | Mật khẩu được hash; endpoint Staff/Admin được bảo vệ theo role; User không truy cập được đơn/hành trình của User khác. |
| Toàn vẹn | Backend tính giá và kiểm tra availability; frontend không phải nguồn xác thực các giá trị này. |
| Tin cậy AI | Mọi output AI được validate theo schema và ràng buộc nghiệp vụ trước khi hiển thị/lưu. |
| Tích hợp | Khi Gemini/Map không khả dụng, hệ thống trả lỗi/fallback minh bạch, không tạo dữ liệu giả. |
| Hiệu năng | Với dữ liệu demo, thao tác catalog thông thường mục tiêu phản hồi dưới 3 giây; tác vụ AI có timeout riêng và được đo trong môi trường demo. |
| Dễ bảo trì | Controller không giữ business logic; module nghiệp vụ và adapter ngoài được tách rõ. |
| Usability | Luồng tìm xe, đặt xe, xử lý đơn và AI có trạng thái loading, empty, lỗi và thành công rõ ràng. |
| Responsive | Các luồng chính sử dụng được trên trình duyệt desktop và màn hình di động phổ biến. |
| Triển khai | Có hướng dẫn cấu hình môi trường, migration, seed và chạy bản demo. |

## 7. Business rules sơ bộ

### Tài khoản và phân quyền

- Email được chuẩn hóa và duy nhất.
- Chỉ tài khoản `ACTIVE` được sử dụng chức năng cần đăng nhập.
- Staff xử lý vận hành; không được tự thay đổi role hoặc quản lý tài khoản Admin.
- Admin quản lý tài khoản User/Staff và danh mục hệ thống.
- Các thao tác phải kiểm tra quyền ở backend, bao gồm quyền sở hữu tài nguyên.

### Xe và đơn thuê

- Xe `MAINTENANCE` hoặc `INACTIVE` không thể đặt.
- `startAt < endAt`.
- Hai đơn chiếm lịch của cùng xe không được overlap. Điều kiện overlap: `newStart < existingEnd AND newEnd > existingStart`.
- Trạng thái chiếm lịch: PENDING còn hạn, CONFIRMED và IN_PROGRESS; đơn theo ngày đã RETURNED/COMPLETED vẫn giữ lịch đến hết ngày trả đã đặt. Giữ lịch PENDING tối đa 2 giờ, đơn theo ngày không vượt hết ngày nhận, đơn cũ không vượt giờ nhận; xe đang thuê quá hạn không tự được trả.
- Backend kiểm tra availability lại khi tạo đơn và có biện pháp chống hai yêu cầu đồng thời giữ cùng xe.
- Giá và tổng tiền do backend tính; giá tại thời điểm đặt được lưu thành snapshot.
- Không xóa cứng xe/tài khoản có dữ liệu giao dịch; dùng trạng thái ngừng hoạt động.

### Hủy, giao nhận và đánh giá

- User chỉ hủy đơn của mình và chỉ khi thỏa chính sách hủy.
- User hủy trước giờ nhận tối thiểu 24 giờ khi đơn PENDING/CONFIRMED; sát giờ Staff/Admin xử lý theo quyền và lý do. Cọc giữ chỗ sandbox áp dụng chính sách riêng; không tự khấu trừ thiệt hại.
- Staff ghi nhận giao/nhận xe; đơn chỉ hoàn tất sau khi xe được trả và được xử lý theo quy trình.
- Chỉ User có đơn hoàn tất được đánh giá xe tương ứng; mỗi đơn tối đa một đánh giá; rating từ 1 đến 5.
- Admin có thể ẩn đánh giá vi phạm nhưng không xóa lịch sử kiểm duyệt nếu sau này bật audit.

### AI và hành trình

- Xe không khả dụng trong khoảng yêu cầu không được hiển thị như xe có thể đặt.
- Score, giá và availability được backend quyết định; Gemini chỉ diễn đạt giải thích.
- Itinerary chỉ được tham chiếu candidate location đã được backend cung cấp/xác thực.
- Distance/duration từ Map API là ước tính, có thể thay đổi theo tuyến và điều kiện giao thông.
- Không lưu itinerary nếu kết quả không qua validation nghiệp vụ.

## 8. Giả định và điểm cần xác nhận ở giai đoạn sau

Các mục sau phân biệt phần đã chốt và phần còn mở; không dùng lại giả định một chi nhánh cũ:

1. **Quyền dùng AI của Guest:** đề xuất cho Guest xem kết quả gợi ý/hành trình nhưng chỉ User mới lưu lịch sử.
2. **Giấy phép lái xe:** khai báo và tải đủ hai mặt ảnh trước gửi yêu cầu thuê; Staff chi nhánh nhận kiểm tra hồ sơ ảnh trước xác nhận, đối chiếu bản gốc trước giao. Ảnh không công khai, không gửi AI; không tra cứu quốc gia. Giữ ảnh đến khi khách thay ảnh; thay thông tin/ảnh phải kiểm tra lại.
3. **Cách tính ngày thuê:** đơn mới tính chênh lệch ngày nhận/trả tại Việt Nam, tối thiểu 1 và tối đa 90 ngày. Nhận 17/10, trả 21/10 tính 4 ngày; giữ xe hết ngày 21/10 và lịch tiếp theo từ 22/10, kể cả trả sớm. VND nguyên đồng. Đơn cũ giữ giá và chính sách block 24 giờ đã lưu.
4. **Giữ xe khi chờ xác nhận:** PENDING chiếm lịch đến min(createdAt + 2 giờ, startAt).
5. **Hợp đồng/hóa đơn:** phát hành lúc xác nhận/hoàn tất, giữ snapshot. Sửa/phát hành lại và phụ phí còn mở; hóa đơn không xác nhận thanh toán.
6. **Chi nhánh và điểm tham quan:** `branch` riêng với `location`; cho phép nhận/trả khác chi nhánh trên tuyến mở, kiểm tra lịch lẫn vị trí. Chưa tự điều chuyển/gia hạn/no-show.
7. **Hủy sát giờ:** đề xuất chuyển cho Staff/Admin xử lý thay vì tự tính phí tự động.
8. **Map provider:** chọn nhà cung cấp theo khả năng sử dụng, chi phí, coverage và điều kiện tài khoản trước Phase tích hợp.

## 9. Tiêu chí hoàn thành Giai đoạn 1

Kiến trúc tiếp nối đã được duyệt tại [Giai đoạn 2](../architecture/system-architecture.md). Danh sách quyết định và chính sách còn mở được theo dõi tại [sổ quyết định](../architecture/decisions.md); đặc biệt quyền AI của Guest vẫn chưa chốt. Công cụ phát triển thống nhất là VS Code cho Java và React, không thay đổi stack nghiệp vụ.

- Bốn actor và trách nhiệm không chồng lấn đáng kể.
- MVP và tính năng mở rộng được phân biệt.
- Có mã yêu cầu chức năng và yêu cầu phi chức năng.
- Có business rules đủ để làm cơ sở thiết kế database/workflow.
- Các giả định chưa chốt được liệt kê, không bị coi nhầm là quyết định cuối cùng.
- Không có yêu cầu AI cho phép Gemini thay backend quyết định dữ liệu hoặc nghiệp vụ.

Cọc giữ chỗ được mở rộng bằng chuyển khoản QR, Staff đối soát thủ công (từ 03/12/2026 coi là kênh chuyển khoản thật, giao diện không gắn nhãn DEMO); Staff xác minh, backend áp dụng cọc và phát hành hợp đồng, Admin ghi kết quả hoàn. Xem docs/modules/booking-deposit.md; không bao gồm thu phần còn lại hoặc cọc hư hỏng.
