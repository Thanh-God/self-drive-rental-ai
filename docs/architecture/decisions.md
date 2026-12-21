# Quyết định kiến trúc và nghiệp vụ

Các quy tắc dưới đây định hướng triển khai và vận hành. Phần còn mở cần được quyết định trước khi thực hiện tính năng phụ thuộc.

## Mở rộng cọc giữ chỗ sandbox

Quyết định mới thay giới hạn MVP chưa thanh toán online: cho phép VNPAY Sandbox, cọc 30% tiền thuê không gồm phí tuyến; Staff duyệt hồ sơ trước, backend xác nhận khi nhận đủ cọc trong hạn. Đơn cũ giữ quy trình cũ. Không thu tiền thật hoặc cọc thiệt hại; phần tiền thuê còn lại chỉ được ghi nhận thủ công (mô phỏng) theo mục bên dưới. Chính sách hủy/no-show/hoàn và cấu hình tại [cọc giữ chỗ](../modules/booking-deposit.md). Tích hợp thực cần merchant sandbox và nghiệm thu riêng; mặc định tắt.

## Ghi nhận phần tiền thuê còn lại

Chủ dự án duyệt ngày 12/11/2026: Staff chi nhánh nhận ghi nhận thủ công **một lần** phần tiền thuê còn lại (tổng − cọc; đơn không cọc là toàn bộ tổng), tiền mặt hoặc chuyển khoản (chuyển khoản bắt buộc tham chiếu), **bắt buộc trước bàn giao**. Ghi sai: Admin đảo toàn bộ một lần có lý do, Staff ghi lại. Chỉ đơn tạo khi cờ `RENTAL_BALANCE_ENABLED` bật (mặc định tắt); đơn cũ giữ quy trình. Mô phỏng, không thu tiền thật, hóa đơn không chứng minh thanh toán. Không thêm bảng (V14 thêm cột). Chi tiết [ghi nhận phần còn lại](../modules/rental-balance.md).

## Trợ lý hỏi đáp KDrive

Chủ dự án duyệt ngày 11/11/2026:

- Trợ lý chỉ trả lời về dịch vụ KDrive, từ [kho kiến thức đã duyệt](../modules/ai-knowledge.md) và dữ liệu hệ thống; câu ngoài lề nhận câu từ chối đã duyệt, câu thuộc lĩnh vực mà kho chưa có nhận câu “chưa có thông tin” kèm hotline mẫu. Không bịa chính sách, giá, phí hay lịch xe.
- Kho nhóm A–H được duyệt toàn bộ. Cọc giữ chỗ, hoàn tiền và chính sách trả xe được mô tả là chính sách thử nghiệm; nhóm H là chính sách mô tả mà hệ thống chưa tự kiểm tra hoặc tính tiền.
- Hội thoại chỉ nhớ trong phiên ở trình duyệt; đăng xuất, đổi tài khoản hoặc tải lại trang là xóa. Không lưu hội thoại vào database, localStorage hay sessionStorage.
- Tìm xe là khả năng phụ trong trò chuyện: trợ lý hỏi bổ sung từng thông tin, đưa tối đa 3 xe từ quy tắc gợi ý hiện có kèm liên kết Xem xe. Biểu mẫu tiêu chí được bỏ khỏi chatbox; trang Tìm xe vẫn là cách tìm đầy đủ.
- Từ G1 (03/12/2026), chat và đọc nhu cầu thuê xe mặc định dùng Gemini `gemini-3.5-flash-lite` qua backend (gói miễn phí; KDrive tự dừng ở 450 lượt/ngày và 12 lượt/phút, dùng chung); xem [chat Gemini](../modules/gemini-chat.md). Qwen3 cục bộ qua Ollama đã gỡ khỏi dự án ngày 05/12/2026 theo quyết định chủ dự án (RM-QWEN); `AI_CHAT_PROVIDER`/`AI_CRITERIA_PROVIDER` chỉ nhận `gemini` hoặc `none`, không có fallback. Dữ liệu đánh giá Qwen đã đóng băng được giữ làm nguồn gốc. Model chỉ soạn nháp; backend quyết định nội dung trả về (trích dẫn, câu từ chối, số tiền, tiêu chí và thẻ xe). Hành trình dùng cấu hình riêng, xem [AI cục bộ và định tuyến](../modules/local-ai-routing.md).
- Mỗi USER có 10 câu hỏi AI mỗi ngày theo lịch Việt Nam (chủ dự án nâng từ 6 lên 10 ngày 04/12/2026), chỉ tính câu model đã trả lời. Hotline 10008888 là số tượng trưng cho bản demo, cấu hình được và luôn ghi rõ là số mẫu.

Chi tiết: [chatbox](../modules/ai-assistant.md), [API hỏi đáp](../modules/ai-chat.md).

## Kiến trúc

| ID | Quyết định | Lý do và tác động |
|---|---|---|
| AD-01 | React/Vite, Spring Boot, MySQL, JPA/Hibernate, Security/JWT; tích hợp AI/Map qua backend | Giữ stack cốt lõi; mô hình ngôn ngữ gọi qua backend: Gemini từ 03/12/2026 (Qwen3 cục bộ qua Ollama đã gỡ ngày 05/12/2026); giá/lịch/quyền vẫn do backend kiểm tra |
| AD-02 | Modular monolith, một backend/một database | Vừa sức ba tháng, transaction đơn giản; giữ ranh giới module rõ ràng |
| AD-03 | Đúng bốn actor; Guest không là role tài khoản | Role USER/STAFF/ADMIN; Gemini (dịch vụ bên ngoài) và OSRM (cục bộ) là dịch vụ được backend gọi, không là role tài khoản |
| AD-04 | Backend kiểm soát giá, availability, ID, score và trạng thái | AI giải thích/lập phương án trên dữ liệu cấp sẵn; cần validate output |
| AD-05 | Backend chia theo nghiệp vụ, bỏ module giữ chỗ staff/admin | Tránh trùng logic theo role; giữ đầy đủ chức năng và pages frontend |
| AD-06 | Hỗ trợ đa chi nhánh nhận/trả và tuyến xe | Cho phép nhận/trả khác chi nhánh (qua `branch_routes`), theo dõi `current_branch_id` của xe; Staff phân quyền theo chi nhánh trực thuộc |
| AD-07 | Flyway chỉ ở backend/src/main/resources/db/migration | Schema có một lịch sử Flyway duy nhất, bắt đầu từ `V1__rental_schema.sql`; cập nhật 26/11/2026: V17 chỉ thêm cột xác thực email vào `users`, không thêm bảng; V9 là migration Java cùng namespace `classpath:db/migration` (`backend/src/main/java/db/migration/`); test chạy tự động qua Flyway |
| AD-08 | VS Code viết/chạy/debug cả backend và frontend | Giảm số công cụ phải học; build Java qua Maven chuẩn |
| AD-09 | Database tối đa 30 bảng; V1 có 25 bảng nghiệp vụ | Cộng lịch sử Flyway là 26 tại V1. Cập nhật 12/11/2026: sau V12 dùng đủ **30/30 bảng** (29 nghiệp vụ + Flyway history), sau V14 có 51 FK (V15, V16 chỉ thêm cột, giữ 30 bảng/51 FK); thay đổi mới phải dùng cột/snapshot trên bảng có sẵn hoặc xin nới giới hạn |
| AD-10 | MVP không thanh toán thật, không microservices | Tập trung luồng thuê xe, quản lý vận hành và hai chức năng AI. Cập nhật 12/11/2026: cọc giữ chỗ chỉ chạy ở chế độ thử nghiệm (QR DEMO/VNPAY Sandbox, mục "Mở rộng cọc giữ chỗ sandbox"); phần tiền thuê còn lại chỉ ghi nhận thủ công mô phỏng |
| AD-11 | Xác minh GPLX theo tương thích xe | Xét hệ bằng cũ (VN_PRE_2025) và mới (VN_2025), số chỗ, hộp số; Staff kiểm tra đối chiếu khi bàn giao |
| AD-12 | Quy trình xử lý sự cố & bồi thường có căn cứ | `IncidentCase` độc lập vòng đời đơn; phân biệt rõ thiệt hại xe, bảo hiểm chi trả, yêu cầu bồi thường; có nhật ký sự kiện `incident_events` |
| AD-13 | Triển khai AI sau backend | Hoàn thành và kiểm thử toàn bộ backend nghiệp vụ cốt lõi trước khi tích hợp module AI |
| AD-14 | Ràng buộc biên thời gian sự cố (L01) | occurred_at phải nằm trong khung thời gian giữ xe thực tế giữa biên bản HANDOVER và RETURN (hoặc thời điểm hiện tại nếu xe đang thuê IN_PROGRESS). Cho phép báo muộn sau khi đã trả xe nhưng không gán sự việc ngoài khoảng giữ xe cho đơn thuê. |
| AD-15 | Phân quyền khóa xe sự cố theo chi nhánh hiện tại (L02) | Staff chỉ được kích hoạt lockVehicle=true (chuyển xe sang MAINTENANCE) nếu Staff được phân công tại chi nhánh hiện tại của xe (
| AD-16 | Giao thức lock và snapshot lịch xe (L03) | Tạo đơn, chuyển trạng thái và khóa đơn cọc lấy khóa Account → Vehicle → Booking; xem [một đơn còn hiệu lực theo tài khoản](../modules/one-active-booking.md). Các thao tác chỉ liên quan xe/đơn giữ thứ tự Vehicle → Booking. Schedule query đảm bảo trạng thái hiện hành, chống race condition khi đặt trùng lịch. |
| AD-17 | ExpectedVersion cho tuyến xe (L06) | Thao tác cập nhật ranch_routes nhận expectedVersion để bảo vệ chống lost update từ form cũ gửi chậm. |
| AD-18 | Đồng bộ Clock nghiệp vụ toàn hệ thống (L10) | Mọi service (RentalWorkflow, IncidentService, ContractService, InvoiceService, ReviewService, LicenseService, BookingService) nhận Clock từ Spring container để đảm bảo tính nhất quán thời gian và kiểm thử dịch chuyển thời gian. |
| AD-19 | Locking Read bảo đảm Current-read dưới MySQL REPEATABLE READ (L03 / F02) | Sử dụng truy vấn khóa PESSIMISTIC_WRITE (lockScheduleByVehicleId) khi kiểm tra lịch và tình trạng xe, buộc InnoDB đọc dữ liệu mới nhất đã commit thay vì đọc snapshot cũ. Khóa tài nguyên xe trước qua scalar ID (findVehicleIdById), tránh nạp entity cũ vào persistence context trước khi có lock. |
| AD-20 | Chuẩn hóa ranh giới module và Entry Point Workflow (F03) | Đặt controller xử lý vòng đời đơn và chứng từ (RentalWorkflowController) tại module operation, giữ nguyên URL REST và quyền; giao tiếp giữa review sang booking và branch sang user hoàn toàn qua typed API/service thay vì raw SQL cross-module. |

## Quyết định còn mở

| ID | Nội dung | Phương án và giới hạn | Chốt trước |
|---|---|---|---|
| OP-01 | Quyền dùng AI | MVP gợi ý xe, parser, catalog/tuyến và hành trình chỉ USER; Guest không được truy cập, STAFF/ADMIN không dùng các API dành cho USER. Mở quyền Guest là quyết định tương lai riêng. Trợ lý hỏi đáp và tìm xe trong trò chuyện dùng [API hỏi đáp](../modules/ai-chat.md). Mỗi USER có 10 câu hỏi AI/ngày theo lịch Việt Nam (từ 04/12/2026; trước đó 6) (chỉ tính câu model đã trả lời); hết lượt trả 429 `AI_DAILY_LIMIT` kèm hotline mẫu 10008888, xem [hạn mức](../modules/ai-assistant.md#hạn-mức-câu-hỏi-ai-mỗi-ngày) | API/UX AI |
| OP-02 | Giấy phép lái xe — chốt một phần | Tương thích xe, hệ cũ/mới, còn hiệu lực đến hết thuê, Ảnh JPEG/PNG hai mặt bắt buộc trước gửi yêu cầu thuê; Staff chi nhánh nhận kiểm tra hồ sơ trước xác nhận và vẫn đối chiếu bản gốc khi giao. Ảnh riêng tư, không gửi AI; giữ đến khi khách thay ảnh, xóa bản cũ sau lưu thành công. Thay ảnh/thông tin đặt lại kết quả kiểm tra. Không tra cứu cơ sở dữ liệu quốc gia | Hoàn thiện GPLX/giao nhận |
| OP-03 | Ngày thuê/giá/cọc — chốt một phần | Đơn mới chọn ngày nhận/trả, tính chênh lệch ngày Việt Nam (17/10 → 21/10 = 4 ngày); được trả hết ngày trả, lịch tiếp theo từ ngày kế tiếp kể cả trả sớm. Đơn cũ giữ giá/quy tắc block 24 giờ đã lưu. VND nguyên đồng, UTC lưu. Cọc (chốt 12/11/2026, chế độ thử nghiệm): 30% tiền thuê, không gồm phí tuyến, tính vào tiền thuê, theo [cọc giữ chỗ](../modules/booking-deposit.md); cọc bảo đảm thiệt hại ngoài phạm vi | Schema snapshot và booking |
| OP-04 | PENDING/state machine — chốt một phần | Giữ lịch tối đa 2 giờ; đơn theo ngày không vượt hết ngày nhận, đơn cũ không vượt giờ nhận. Đơn theo ngày chỉ bàn giao trong ngày nhận. Luồng PENDING → CONFIRMED → IN_PROGRESS → RETURNED → COMPLETED; đã có cảnh báo và kiểm tra bảo vệ lịch/đơn kế tiếp khi xe cùng chi nhánh quá hạn chưa trả; chưa hỗ trợ gia hạn, đổi xe hoặc dời lịch đơn kế tiếp. Đơn có snapshot chính sách được xem trước/ghi nhận trả thực tế (v2 gồm một chiều) và khoản vượt hạn Chưa thu; chặn hoàn tất khi chưa xử lý khoản này. Cờ tạo chính sách mới mặc định tắt, xem [chính sách trả xe](../modules/return-policy.md) | ERD và transaction booking |
| OP-05 | Hợp đồng/hóa đơn — chốt một phần | Đã duyệt hợp đồng khi xác nhận, hóa đơn khi hoàn tất, lưu snapshot; nội dung hợp đồng mới đánh số điều khoản và khách bấm Đồng ý trên web trước bàn giao từ 12/11/2026 (xem [Nội dung hợp đồng](#nội-dung-hợp-đồng)); chính sách sửa/phát hành lại và danh mục phụ phí còn mở | Schema và luồng phát hành |
| OP-06 | Hủy và Admin can thiệp — chốt một phần | User tự hủy trước mốc nhận ít nhất 24 giờ (đơn theo ngày lấy đầu ngày nhận làm mốc), sát giờ Staff xử lý và ghi lý do; Admin can thiệp hủy, không mặc định giao/nhận; điều kiện ngoại lệ chi tiết còn mở | Ma trận quyền chi tiết/state machine |
| OP-07 | Map provider | Chọn OSRM cục bộ với dữ liệu OpenStreetMap cho định tuyến lái xe vùng Đà Nẵng–Hội An. Metadata tham quan do Admin quản lý theo [contract](../modules/location-visit-metadata.md); basemap, geocoding và mở rộng coverage cần quyết định riêng. Giữ attribution/ODbL và provenance graph. Chủ dự án chốt 03/12/2026 (hướng "A + Embed Google"): tuyến, số km/phút, hành lang và điểm gợi ý vẫn tính bằng OSRM; mục gợi ý lộ trình nhúng thêm bản đồ Google (Maps Embed API, miễn phí) bằng khóa trình duyệt `VITE_GOOGLE_MAPS_EMBED_KEY` giới hạn referrer và chỉ Maps Embed API — khóa này công khai theo thiết kế, không phải secret; không gọi Google Routes/Places, không lấy giờ mở cửa từ Google. Google tự tính đường nên bản đồ nhúng có thể khác tuyến OSRM; giao thông trực tiếp chưa thuộc phạm vi. Xem [gợi ý lộ trình](../modules/trip-route.md) | Adapter Map |
| OP-08 | JWT/khóa tài khoản — chốt một phần | Đã duyệt access token ngắn hạn, không refresh, kiểm tra trạng thái và token_version, đăng xuất mọi phiên. Source dùng TTL mặc định 30 phút (cấu hình 1–120), localStorage; đây là cấu hình hiện tại, cần đánh giá bảo mật client trước phát hành | Phát hành auth |
| OP-09 | Fallback itinerary — đã chốt MVP | Không đủ dữ liệu kiểm chứng thì dừng/thử lại; không lưu bản thiếu tuyến, chưa triển khai trình chỉnh sửa thủ công đầy đủ | UI/API itinerary |
| OP-10 | Môi trường và migration | JDK21, Maven Wrapper, Spring Boot, MySQL8.4; H2 dành cho test riêng. Kiểm kê history/checksum/schema của database dùng chung trước nâng cấp; không tự clean/repair | Nâng cấp môi trường |

## Quy tắc nghiệp vụ

- Cho phép nhận/trả tại các chi nhánh doanh nghiệp được mở tuyến, không nhận địa chỉ tùy ý. `branches` là điểm giao nhận; `locations` là điểm tham quan.
- Tách nơi quản lý xe, vị trí xe hiện tại, điểm nhận/trả dự kiến và thực tế. Không coi xe đã về vì qua giờ trả. Source hiện ghi `actual_return_branch_id`, biên bản có chi nhánh và thời điểm; điểm trả thực tế bị giới hạn bằng điểm trả đã đặt, chưa hỗ trợ đổi điểm giữa chuyến.
- Lịch xe kiểm tra thời gian và chuỗi chi nhánh: chuyến sau phải nhận nơi chuyến trước trả; chuyến chèn không được phá vị trí nhận của chuyến kế. Không giả định có điều chuyển ngoài hệ thống. Đơn đang thuê quá hạn tiếp tục chặn xe; xe bảo trì/ngừng khai thác không nhận đơn mới.
- Staff được gán chi nhánh; xác nhận/giao tại chi nhánh nhận, nhận trả/hoàn tất tại chi nhánh trả. Admin không kế thừa giao nhận. Source có gán thêm chi nhánh, chưa có thu hồi phân công.
- Phí tuyến phải cấu hình, công khai và snapshot. Mức phí trong seed chỉ là dữ liệu thử, không phải chính sách kinh doanh được duyệt.
- GPLX xét tương thích, không so thứ bậc tên bằng. Phạm vi code hiện là ô tô con 2–9 chỗ kể cả người lái, hệ VN_PRE_2025/VN_2025, hộp số/hạn chế và hạn dùng; Staff xác minh lại trước giao. Không tuyên bố đã kiểm tra cơ sở dữ liệu GPLX quốc gia.
- Người dùng đã chọn: “Người thuê chịu trách nhiệm đối với vi phạm/thiệt hại thuộc trách nhiệm của mình, theo chứng cứ và căn cứ xử lý”. Không quy mọi lỗi cho khách, không tự trừ cọc. Hợp đồng là mẫu phục vụ đồ án, chưa được thẩm định pháp lý; từ 12/11/2026 lời lưu ý này nằm ở phần ghi chú của hợp đồng, không phải một điều khoản.
- Hồ sơ sự cố/vi phạm độc lập vòng đời đơn, có thể báo sau khi trả. Phân biệt thiệt hại, căn cứ trách nhiệm, bảo hiểm/bên khác chi trả và yêu cầu bồi thường. Việc báo muộn không có nghĩa được gán sự việc ngoài thời gian khách giữ xe cho khách.
- Cập nhật 12/11/2026: khi bật cờ thử nghiệm, backend tính cọc giữ chỗ 30% ([cọc giữ chỗ](../modules/booking-deposit.md)), khoản vượt hạn cùng chi nhánh theo ngày ([chính sách trả xe](../modules/return-policy.md)) và nhận ghi nhận thủ công phần tiền thuê còn lại ([ghi nhận phần còn lại](../modules/rental-balance.md)). Không thu tiền thật. Cập nhật quyết định 01/12/2026: `return-v2` tính mỗi ngày Việt Nam trễ bằng 110% giá/ngày đã lưu (thuê ngày trễ + phạt 10%), áp dụng cả một chiều; phạt Staff tự nhập cần lý do và Admin duyệt. V1 và legacy không bị tính hồi tố; các phụ phí/gia hạn khác chưa chốt. Hóa đơn không chứng minh đã thanh toán. Tiền VND nguyên đồng; thời điểm UTC, hiển thị Asia/Ho_Chi_Minh.
- Biên bản giao/nhận (chốt 12/11/2026): ghi mức nhiên liệu/pin theo thang 8 vạch (0–8) và số km trên đồng hồ; bắt buộc ở mọi lần bàn giao, bắt buộc khi nhận trả nếu biên bản giao có số liệu, số km trả không nhỏ hơn số km giao; đơn đã giao trước khi có số liệu vẫn nhận trả được. Chỉ ghi số liệu để đối chiếu, chưa tính phí nhiên liệu hoặc số km (phụ phí vẫn còn mở).
- Gia hạn và tự điều chuyển chưa triển khai; không chuyển trạng thái tùy tiện để giả lập các luồng này. No-show đã có (cập nhật 12/11/2026): Staff chi nhánh nhận ghi nhận sau hết ngày nhận, đã liên hệ, khách không báo hủy trước khi hết ngày nhận và chưa giao xe, cho mọi đơn Đã xác nhận chưa ghi nhận phần tiền thuê còn lại. Đơn hủy sau khi đã ghi nhận phần tiền thuê còn lại được hoàn toàn bộ khoản đó (Admin ghi kết quả hoàn DEMO), xem [phần tiền thuê còn lại](../modules/rental-balance.md). Khoản cọc đã nhận xử lý theo phiên bản chính sách lưu trên đơn: `demo-qr-manual-30-v2` giữ phần cọc đã áp dụng, hoàn phần ngoài cọc; `demo-qr-manual-30-v1` và `sandbox-deposit-30-v1` do Admin quyết định 0–100%. Xem [cọc giữ chỗ](../modules/booking-deposit.md).
- AI tích hợp qua backend, giữ giá/lịch/quyền và trạng thái thuê xe tại backend nghiệp vụ. Provider mặc định từ 03/12/2026 là Gemini `gemini-3.5-flash-lite` cho chat và đọc nhu cầu; Qwen3 cục bộ qua Ollama đã gỡ ngày 05/12/2026 (RM-QWEN). Chạy mô hình có sẵn không phải tự train; không thêm bảng huấn luyện dự phòng.


## Trade-off và rủi ro

| Rủi ro | Hướng xử lý | Giá phải trả/kiểm chứng |
|---|---|---|
| Đặt trùng khi đồng thời | Transaction và khóa xe, truy vấn overlap hiện hành | Tăng thời gian chờ cùng xe; kiểm thử đồng thời trên MySQL |
| Phụ thuộc vòng giữa module | Service điều phối, DTO, không truy cập chéo repository | Phải rà dependency khi bổ sung luồng phát hành hồ sơ |
| AI bịa facts/lịch không khả thi | Schema + validation nghiệp vụ, output chỉ tham chiếu dữ liệu được cấp | Không bảo đảm mọi lịch hấp dẫn; cần bộ tình huống đánh giá |
| Gemini/OSRM chậm, bận, hết hạn mức hoặc không khả dụng | Timeout và giới hạn input/calls; lỗi rõ ràng, giữ biểu mẫu hoặc cho thử lại, không fallback sang provider khác hoặc demo | Gemini cần Internet và có hạn mức ngày; snapshot đã lưu vẫn đọc độc lập provider |
| Lệch schema | Một nguồn Flyway, Hibernate validate | Không sửa migration đã chạy; thay đổi cần migration mới |
| Quá nhiều công cụ | VS Code là trung tâm; browser, Git, MySQL phục vụ vai trò rõ | Không tận dụng mọi tính năng của IDE khác, đổi lại dễ học và demo |
| Vượt thời gian/số bảng | Hoàn thành MVP trước, ERD có ngân sách bảng | Dashboard, thông báo, audit nâng cao để sau |


## Trạng thái chi nhánh

Chi nhánh INACTIVE chỉ chặn báo giá và đơn mới. Đơn đã tồn tại tiếp tục xác nhận/giao/nhận/hoàn tất theo quyền và state machine. Không giới hạn số chi nhánh ACTIVE tối thiểu; đóng/mở giữ xe/vị trí, tuyến/phí, phân công Staff và đơn, không điều chuyển/hủy/xóa tự động.

## Báo cáo vận hành

Admin xem đơn tạo trong khoảng với trạng thái hiện tại, đơn hoàn tất theo lịch sử, số hóa đơn và tổng giá trị hóa đơn. Ngày theo Asia/Ho_Chi_Minh, tối đa366ngày, mặc định tháng hiện tại. Tổng hóa đơn không chứng minh đã thu tiền; chưa lọc chi nhánh/biểu đồ/tăng trưởng. Contract tại [báo cáo vận hành](../modules/operational-reports.md).

## Dữ liệu và xác thực

Tài khoản có ACTIVE/LOCKED; không mở rộng thu thập CCCD. Token ngắn hạn có token_version và thu hồi khi đăng xuất/đổi mật khẩu. Snapshot hợp đồng/hóa đơn là dữ liệu nội bộ tại thời điểm phát hành, không tự khẳng định giá trị pháp lý của chữ ký điện tử. Migration dùng Flyway và Hibernate validate; backup không cấp quyền clean/repair. Phụ phí thông thường không tự chuyển thành hồ sơ sự cố. Provider AI/định tuyến cục bộ đã chọn; mở rộng phạm vi/quyền và chính sách dữ liệu cần quyết định riêng. Không coi mock là tính năng thật.

Ngày 26/11/2026, `USER` tự đăng ký phải xác thực email bằng OTP trước khi tạo đơn, vào luồng cọc hoặc dùng AI; vẫn được đăng nhập, xem xe, báo giá, hồ sơ, GPLX và review. OTP gồm 6 chữ số, hạn 10 phút, tối đa 5 lần sai, gửi lại tối thiểu sau 60 giây; mã mới thay mã cũ. OTP chỉ lưu HMAC-SHA-256 với secret `EMAIL_OTP_SECRET` riêng tối thiểu 32 byte, không đưa trạng thái vào JWT. Tài khoản cũ, seed và Staff giữ `email_verification_required=false`; `emailVerified` luôn tính từ DB. Lỗi chặn là 403 `{message, code:"EMAIL_NOT_VERIFIED"}`. Lượt hiện hành chỉ hỗ trợ `MAIL_MODE=dev-log` ngoài production; `smtp` là phần việc sau và cấu hình nó phải fail-fast.


## Gợi ý xe theo quy tắc AI1

API xếp hạng xe chỉ USER, không gọi mô hình ngôn ngữ hoặc Map trong bước xếp hạng. Ngày thuê, tuyến, đủ chỗ và tổng ngân sách gồm phí tuyến là điều kiện bắt buộc. Điểm ngân sách 40%, số chỗ 25%, sở thích 35%; hộp số và tiện nghi là ưu tiên mềm. Công thức có phiên bản và quyền truy cập được mô tả tại [hợp đồng gợi ý xe](../modules/ai-recommendation.md). Recommendation không giữ chỗ; quote/create kiểm tra lại. Chatbox đã có bước mô hình ngôn ngữ đọc câu thành bản nháp để USER kiểm tra trước khi chủ động yêu cầu gợi ý; parser và hành trình là các API riêng, không thuộc bước xếp hạng.


## AI cục bộ và dữ liệu tuyến

AI3 MVP dùng graph vùng Đà Nẵng–Hội An; không tuyên bố coverage toàn quốc. Admin quản lý lịch tham quan theo tuần/ngày ngoại lệ, thời lượng ước tính và nguồn kiểm chứng; legacy giữ chưa xác minh. Contract tại [metadata tham quan](../modules/location-visit-metadata.md). USER xem facts/tuyến trong chatbox, không tự lưu itinerary.

Mô hình ngôn ngữ (Gemini từ 03/12/2026) trích xuất tiêu chí có kiểu, không tự quyết định giá, lịch hoặc hành động đơn thuê. OSRM cung cấp ước tính đường đi theo graph, không cung cấp giao thông trực tiếp, giờ mở cửa hoặc độ nổi tiếng địa điểm. Backend chỉ tính tuyến từ ID địa điểm đang hoạt động; không có tuyến thì không gán quãng đường/thời gian giả hoặc lưu hành trình. Các cờ AI mặc định tắt; cấu hình và giới hạn hiện hành tại [AI cục bộ và định tuyến](../modules/local-ai-routing.md). Metadata đã có contract và hành trình có luồng lưu snapshot chủ động bên dưới; chưa có nguồn xu hướng hàng tuần.

AI4 MVP chỉ USER: hành trình một ngày, 2–4 điểm trong vùng graph hiện có. Từ G3 (03/12/2026) backend xét mọi thứ tự 2–4 điểm trong tập ứng viên, không mô hình ngôn ngữ nào chọn thứ tự; backend kiểm lịch mở cửa, thời lượng và từng chặng OSRM. Khách chủ động lưu sau preview; facts thay đổi yêu cầu xem lại bằng409 (địa điểm mất thời lượng tham quan trả400), save không xếp lại thứ tự. Từ G4 Gemini chỉ viết lời giải thích cho lịch trình VALIDATED, được kiểm số liệu và có lời giải thích mẫu khi lỗi/hết lượt; lời giải thích không được lưu. Snapshot được lưu trong ba bảng itinerary đã có và đọc độc lập provider. Từ P2-BRANCH khách có thể chọn chi nhánh xuất phát (tùy chọn quay về) để tính thêm chặng chi nhánh; hành trình đó chỉ xem trước, chưa lưu. Từ ITIN-Q-2 (17/12/2026, chủ dự án chốt) khách có thể bật nghỉ trưa 60 phút bắt đầu trong 11:00–13:30 (mặc định tắt); hành trình có nghỉ trưa cũng chỉ xem trước. Từ ITIN-Q-3A (17/12/2026, chủ dự án duyệt) khách có thể chọn tối đa 2 điểm phải ghé và 20 điểm bỏ qua; backend chỉ chọn thứ tự chứa đủ điểm phải ghé, hành trình đó lưu được (lưu kèm hai danh sách trong tiêu chí). Từ ITIN-Q-3B (17/12/2026, chủ dự án duyệt) khách có thể để hệ thống chọn điểm đầu: thử tối đa 3 điểm (gần chi nhánh nhất; không chi nhánh thì cụm dày nhất), giữ lịch tốt nhất theo quy tắc xếp hạng; không là mặc định. Hành trình không đối chiếu với đơn thuê/hạn trả xe (chủ dự án chốt 17/12/2026; nhu cầu về trạm đúng giờ dùng giờ kết thúc + quay về chi nhánh). Không có giá vé, map picker, xu hướng, tối ưu đa ngày hoặc chỉnh sửa hành trình. Xem [contract hành trình](../modules/ai-itinerary.md).

## Cọc QR DEMO thủ công
Cho phép luồng giả lập QR cục bộ, Staff pickup xác minh khoản nhận và backend tự xác nhận khi đủ30% tiền thuê; Admin hoàn thủ công có tham chiếu. Không thu tiền thật. Quy tắc hạn/đối soát, snapshot và hoàn theo [booking-deposit](../modules/booking-deposit.md). VNPAY cũ giữ tương thích và không nhận bản ghi QR.

Cập nhật 03/12/2026 (chủ dự án): QR là kênh chuyển khoản thật của dự án. Giao diện cọc, ghi nhận cọc, hoàn tiền, tiền thuê còn lại, quyết toán trả xe và điều khoản hoàn trong hợp đồng mới không còn nhãn DEMO, "giả lập" hay "không chuyển tiền thật". Thông tin tài khoản nhận lấy từ cấu hình `DEPOSIT_RECEIVER_NAME/BANK/ACCOUNT` cùng ảnh QR `DEPOSIT_QR_IMAGE` (giá trị không lưu trong Git); thiếu cấu hình thì hướng dẫn chuyển theo mã QR. Tên nội bộ (`DEMO_QR_MANUAL`, `demo-qr-manual-30-v2`, cờ `demo`) giữ nguyên; đơn và hợp đồng cũ giữ snapshot đã lưu. Chatbox và trang Hướng dẫn thuê xe chưa đổi.

## Hủy sát giờ, không đến nhận và doanh nghiệp không giao được xe
Người dùng chốt 12/11/2026: khách hủy sát giờ (dưới 24 giờ) được hoàn 100% cọc; không đến nhận xe và không báo thì không hoàn cọc giữ chỗ đã áp dụng; doanh nghiệp không giao được xe đơn đã xác nhận thì Staff chi nhánh nhận hủy, bắt buộc lý do và xác nhận đã liên hệ khách, hoàn 100% cọc (đổi xe/dời lịch hoãn). Áp dụng cho đơn QR tạo sau cập nhật qua phiên bản chính sách `demo-qr-manual-30-v2`; đơn cũ giữ quy tắc đã lưu (Admin quyết định 0–100%). Chi tiết: [booking-deposit](../modules/booking-deposit.md).

## Nội dung hợp đồng
Người dùng duyệt 12/11/2026 (H1, H3). Hợp đồng phát hành từ ngày này dùng phiên bản điều khoản `contract-2026-11-12` cho mọi đơn (đơn có cọc ghi chính sách cọc trong phần cọc của bản chụp). Bản chụp lưu: số hợp đồng dễ đọc (HĐ-ngày lập-8 ký tự đầu mã đơn), thời điểm lập; bên cho thuê (KDrive, dự án thử nghiệm chưa đăng ký pháp nhân, hotline 10008888 là số minh họa, đại diện là nhân viên chi nhánh nhận); khách (họ tên, điện thoại, email, số và hạng GPLX); xe (tên, biển số, số chỗ, hộp số); chi nhánh nhận/trả kèm địa chỉ; thời gian, giá, tiền cọc, phần tiền thuê còn lại; chính sách trả xe (nếu có) và 12 điều khoản đánh số.

Các điều: (1) đối tượng; (2) giá và thanh toán (cọc 30% trừ vào tổng; khi đơn áp dụng ghi nhận phần còn lại, phần còn lại — hoặc toàn bộ tổng tiền nếu đơn không cọc — trả tại chi nhánh nhận trước bàn giao; hóa đơn không chứng minh thanh toán); (3) hủy và hoàn cọc theo chính sách đã lưu của đơn; (4) giao nhận xe, biên bản (tình trạng, nhiên liệu/pin, km) là một phần hợp đồng; (5) chỉ khách có ảnh GPLX trên hệ thống được lái, không cho người khác lái, cho thuê lại, cầm cố, không lái khi có cồn/ma túy; (6) trả xe; (7) phạt nguội: khách chịu vi phạm trong thời gian giữ xe thực tế, kể cả thông báo sau khi trả, KDrive gửi căn cứ; (8) sự cố, thiệt hại, bảo hiểm mức tối thiểu (bảo hiểm bắt buộc trách nhiệm dân sự; không tự trừ cọc; hao mòn tự nhiên không tính phí); (9) trách nhiệm KDrive, không giao được xe thì báo khách, hủy, hoàn toàn bộ cọc; (10) dữ liệu cá nhân; (11) tranh chấp: khiếu nại qua chi nhánh/hotline, phản hồi trong 7 ngày làm việc, thương lượng theo biên bản, không được thì Tòa án có thẩm quyền; (12) hiệu lực, không sửa bản đã lập. Hợp đồng phát hành trước giữ nguyên bản chụp và hiển thị theo bố cục cũ. Không migration (thông tin nằm trong bản chụp JSON).

Khách đồng ý hợp đồng (người dùng chốt 12/11/2026, L8): hợp đồng lập từ đây dùng phiên bản `contract-2026-11-12-v2`, Điều 12 ghi hợp đồng có hiệu lực khi Bên thuê bấm "Đồng ý" trên hệ thống. Chỉ khách chủ đơn bấm được, khi đơn Đã xác nhận; bấm lại giữ thời điểm đầu (`contracts.accepted_at`, V16). Backend từ chối bàn giao (IN_PROGRESS) khi khách chưa đồng ý; Staff/Admin không đồng ý thay khách. Hợp đồng lập trước (phiên bản `contract-2026-11-12` hoặc cũ hơn) không cần bước này. Cờ `CONTRACT_ACCEPTANCE_ENABLED` mặc định bật; tắt thì hợp đồng mới lập theo phiên bản không cần đồng ý.

### Xử lý khoản vượt hạn và phạt khác
Staff đúng chi nhánh trả ghi thu thủ công từng phần; Admin miễn/giảm hoặc đảo toàn bộ ghi nhận sai trước hoàn tất, có lý do/audit. Nhật ký thuộc booking, tách cọc; không tự khấu trừ/hoàn cọc. Số dư trả muộn và phạt khác đã duyệt bằng 0, không còn khoản chờ Admin duyệt, mới cho Staff hoàn tất, hóa đơn lưu khoản ròng và snapshot giải thích. Ghi nhận DEMO mặc định; chưa rollout chính sách trả muộn cho môi trường sử dụng. Đã có cảnh báo Staff/Admin và kiểm tra bảo vệ đơn kế tiếp cùng chi nhánh; chưa tự hủy, đổi xe, dời lịch hoặc bồi thường cho đơn bị ảnh hưởng. Chi tiết [return-policy](../modules/return-policy.md).

## Ảnh hiện trạng xe
Người dùng chốt 21/12/2026 (theo góp ý hội đồng): Staff chụp 6 ảnh hiện trạng; khách chủ đơn phản hồi đúng lần chụp mới nhất trước khi nhận xe — chưa phản hồi thì không giao, có ghi chú khác biệt vẫn giao và ghi chú lưu vào biên bản. Ảnh hiện trạng ở trang xe chỉ hiện cho người đã đăng nhập. Chi tiết: [Ảnh hiện trạng xe](../modules/condition-photos.md).

## Điều chuyển xe giữa chi nhánh
Người dùng chốt 21/12/2026 (NV6): chỉ Admin ghi nhận xe đã tới chi nhánh khác, có lý do và lịch sử; chỉ khi xe không còn đơn giữ lịch. Không có trạng thái vận chuyển, không tự điều chuyển. Chi tiết: [Quản lý xe](../modules/vehicle-management.md#điều-chuyển-xe-giữa-chi-nhánh).

## Hạn đăng kiểm và bảo hiểm xe
Người dùng chốt 21/12/2026 (NV7): xe thiếu hạn đăng kiểm hoặc bảo hiểm bắt buộc, hoặc có hạn kết thúc trước ngày trả xe, bị chặn báo giá, đặt, xác nhận và bàn giao; trả xe và hoàn tất không bị chặn. Đổi hạn không tự hủy đơn mà liệt kê đơn bị ảnh hưởng. Chi tiết: [Quản lý xe](../modules/vehicle-management.md#hạn-đăng-kiểm-và-bảo-hiểm).

## Bảo trì khi xe còn đơn
Người dùng chốt 21/12/2026 (NV5): bảo trì chủ động phải xác nhận đúng danh sách đơn bị ảnh hưởng (revision kiểm lại khi ghi); sự cố khẩn cấp và nhận trả kèm bảo trì khóa xe ngay rồi hiện danh sách; không tự hủy đơn, Staff chi nhánh nhận hủy theo nguyên nhân doanh nghiệp từ đơn muộn nhất. Chi tiết: [Quản lý xe](../modules/vehicle-management.md#bảo-trì-khi-xe-còn-đơn).

Đổi xe (NV5c, người dùng chốt 21/12/2026 "Đổi xe, khách đồng ý"; tiền chốt cùng reviewer theo ủy quyền): chỉ đơn đã xác nhận chưa giao, Staff chi nhánh nhận đề xuất, khách chủ đơn đồng ý; giá, cọc và tiền đã ghi nhận giữ nguyên; hợp đồng phát hành lại (revision) và khách đồng ý lại trước bàn giao. Chi tiết: [Đổi xe khi khách đồng ý](../modules/vehicle-management.md#đổi-xe-khi-khách-đồng-ý-nv5c).
