# Quản lý xe

API `GET /api/v1/vehicles` trả xe theo `createdAt` giảm dần, sau đó ID giảm dần để ổn định khi trùng thời điểm. Ngày tạo do đồng hồ backend cấp khi Admin tạo xe; cập nhật không đổi ngày tạo. Xe có sẵn trước migration V3 có `createdAt=null`, xếp sau xe mới; không suy ngày tạo từ UUID hoặc lần chỉnh sửa.

Admin có thể xóa xe chưa có đơn thuê qua `DELETE /api/v1/admin/vehicles/{id}?version={version}`. Phiên bản bắt buộc, số nguyên không âm; máy chủ khóa xe và đối chiếu phiên bản. Thành công trả204; xe thiếu404, phiên bản cũ409, sai quyền401/403. Xóa liên kết ảnh/tiện nghi của xe trong cùng transaction, giữ catalog tiện nghi và không xóa file ảnh bên ngoài.

Khóa ngoại giữ mọi đơn thuê, kể cả đơn hủy hoặc hoàn tất. Xe đã có đơn hoặc dữ liệu tham chiếu bị từ chối409; các liên kết ảnh/tiện nghi được rollback. Để dừng nhận đơn mới, Admin chuyển xe sang `INACTIVE` (Ngừng khai thác). Thao tác này không xóa lịch sử đơn/chứng từ. Frontend yêu cầu xác nhận tên và biển số trước xóa, chỉ báo thành công sau phản hồi máy chủ; Staff không có nút hoặc quyền xóa.

Nhóm trạng thái/Chỉnh sửa/Xóa xe nằm ở hàng dưới của card. Tên chi nhánh được lấy từ catalog chi nhánh, thiếu tên thì hiển thị mã hiện có.

## Thông số theo giấy đăng ký và đính chính

Khi tạo xe, Admin phải tick “Đã đối chiếu thông số với giấy đăng ký xe”. Năm thông số `plate`, `brandId`, `categoryId`, `seats`, `transmission` bị khóa trong biểu mẫu sửa và `PUT /api/v1/admin/vehicles/{id}`. PUT kiểm tra version trước; nếu một thông số khác giá trị đã lưu thì trả 400, không lưu bất kỳ thay đổi nào. Biển số được so sau khi bỏ khoảng trắng hai đầu và viết hoa. Tên, giá/ngày, trạng thái và mô tả vẫn sửa qua PUT.

Tab **Đính chính** dành cho Admin gọi `POST /api/v1/admin/vehicles/{id}/spec-correction` với đủ `plate`, `brandId`, `categoryId`, `seats` (số nguyên 2–9), `transmission` (`AUTO`/`MANUAL`), `reason` (không rỗng, tối đa 500 ký tự) và `expectedVersion` (số nguyên không âm). Hãng/loại phải tồn tại. Phản hồi thành công 200 là view xe với thông số và version mới; frontend cập nhật biểu mẫu và tải lại danh sách/lịch sử.

- 400: thiếu/sai thông số hoặc lý do, không có thay đổi thực tế. PUT đổi thông số trả “Biển số, hãng, loại, số chỗ và hộp số đã khóa. Dùng Đính chính thông số và ghi lý do.”
- 401/403: chưa đăng nhập/sai quyền; Staff và User không được đính chính hoặc đọc lịch sử.
- 404: không có xe.
- 409: version cũ, trùng biển số (cả tạo xe và đính chính), hoặc xe còn đơn `CONFIRMED`, `IN_PROGRESS`, `RETURNED`, hay `PENDING` có `expires_at` lớn hơn giờ backend. Lỗi đơn đang mở: “Xe còn đơn chưa kết thúc nên chưa thể đính chính thông số.” `CANCELLED`, `REJECTED`, `COMPLETED`, `EXPIRED` và PENDING hết hạn (kể cả đúng thời điểm hết hạn) không chặn.

Module `operation` điều phối trong một transaction: khóa xe trước, gọi API có kiểu của `BookingService` để đọc/khóa lịch đơn, sau đó `VehicleService` áp dụng. Không có phụ thuộc vehicle → booking. Luồng đặt xe cũng khóa xe trước booking.

V21 thêm `vehicles.spec_history` (TEXT nullable), không thêm bảng. Mỗi lần đính chính nối thêm bản ghi `{at, actorId, actorName, reason, before:{plate,brandId,categoryId,seats,transmission}, after:{...}}`; không thay bản ghi cũ. `GET /api/v1/admin/vehicles/{id}/spec-corrections` trả mảng mới nhất trước. Lịch sử chỉ dành cho Admin, không nằm trong view xe công khai; giao diện hiển thị giờ `Asia/Ho_Chi_Minh`, người sửa, lý do và từng trường đổi với tên hãng/loại từ catalog (mã gốc nếu catalog không còn tên).

`catalog_import.py` chỉ tạo xe hoặc bỏ qua xe đã khớp; không tự sửa thông số. `configure_catalog.py` chỉ sửa tên/mô tả xe, từ chối thay thông số đăng ký trong bước preflight; hãy dùng luồng đính chính có lý do.

## Điều chuyển xe giữa chi nhánh

Người dùng chốt 21/12/2026: chỉ Admin ghi nhận điều chuyển, dùng khi xe đã thực sự tới chi nhánh mới (không có trạng thái "đang vận chuyển"). Tab **Điều chuyển** trong biểu mẫu sửa xe gọi `POST /api/v1/admin/vehicles/{id}/transfer` với `toBranchId` (chi nhánh đang hoạt động, khác chi nhánh hiện tại), `reason` (1–500 ký tự) và `expectedVersion`. Thành công 200 trả view xe có `currentBranchId` mới và version tăng; `homeBranchId` và trạng thái xe (kể cả `MAINTENANCE`/`INACTIVE`) giữ nguyên.

- 400: thiếu/sai dữ liệu, lý do rỗng/quá dài, chi nhánh đích trùng chi nhánh hiện tại ("Xe đang ở chi nhánh này.").
- 401/403: chưa đăng nhập; Staff và User không được điều chuyển hoặc đọc lịch sử.
- 404: không có xe hoặc chi nhánh đích.
- 409: version cũ; chi nhánh đích không hoạt động; xe còn đơn giữ lịch — `IN_PROGRESS` (kể cả quá hạn), `CONFIRMED`, `PENDING` còn hiệu lực, hoặc đơn theo ngày đã trả sớm nhưng chưa qua ngày trả đã đặt ("Xe còn đơn đang giữ lịch … nên chưa thể điều chuyển.").

Module `operation` điều phối trong một transaction theo thứ tự khóa của luồng đặt xe: xe → chi nhánh đích → lịch đơn của xe. V23 thêm `vehicles.transfer_history` (TEXT nullable); mỗi lần nối `{at, actorId, actorName, reason, fromBranchId, toBranchId}`. `GET /api/v1/admin/vehicles/{id}/transfers` trả mới nhất trước, chỉ cho Admin, không nằm trong view xe công khai.

## Hạn đăng kiểm và bảo hiểm

Người dùng chốt 21/12/2026 (NV7): xe chưa nhập đủ **hạn đăng kiểm** và **hạn bảo hiểm bắt buộc** thì không cho thuê. V24 thêm `vehicles.inspection_expires_on` và `vehicles.insurance_expires_on` (DATE nullable, ngày lịch Việt Nam). Hạn tính đến hết ngày ghi trên giấy: đơn trả đúng ngày hết hạn vẫn hợp lệ, trả sau ngày đó bị từ chối.

- Kiểm tra ở báo giá, tạo đơn, duyệt đóng cọc, xác nhận cọc (QR/VNPAY), Staff xác nhận đơn và bàn giao xe (409, thông báo nêu hạn nào và ngày nào). Tìm xe và danh mục giá cho ChatAI ẩn xe không đủ hạn. Nhận trả xe và hoàn tất đơn đang thuê **không** bị chặn.
- Admin nhập hai ngày ở tab **Giấy tờ** của biểu mẫu sửa xe (`PUT /api/v1/admin/vehicles/{id}/documents` với `inspectionExpiresOn`, `insuranceExpiresOn`, `expectedVersion`). Thiếu ngày hoặc năm ngoài 2000–2100 → 400; version cũ → 409; Staff/User → 403. Kết quả trả kèm danh sách đơn `PENDING` còn hiệu lực/`CONFIRMED` có ngày trả sau hạn mới để Staff liên hệ khách; hệ thống không tự hủy đơn.
- `GET /api/v1/admin/vehicles/documents` (chỉ Admin) cho tổng quan: `MISSING`, `EXPIRED` (hạn sớm hơn đã qua), `EXPIRING` (còn ≤ 30 ngày) hoặc `OK`. Đầu trang quản lý xe liệt kê các xe không ở trạng thái `OK`.
- GET xe công khai không trả các ngày này. Seed mẫu gán hạn 31/12/2030 cho xe mẫu; xe đã có trong CSDL trước V24 có hạn NULL và **phải được Admin nhập** trước khi cho thuê lại. Cờ `app.vehicle-documents-required` (mặc định `true`) chỉ để bộ test chung tắt quy tắc; các bộ test NV7 tự bật.

## Bảo trì khi xe còn đơn

Người dùng chốt 21/12/2026 (NV5): bảo trì **chủ động** phải xác nhận đúng danh sách đơn bị ảnh hưởng; **sự cố khẩn cấp** khóa xe ngay rồi hiện danh sách. Hệ thống không tự hủy đơn.

- Đơn bị ảnh hưởng: `PENDING` còn hạn giữ chỗ và `CONFIRMED` chưa bàn giao (kể cả đã qua giờ nhận). Không gồm đơn đang thuê, đã trả, đã hủy hoặc giữ chỗ hết hạn. `GET /api/v1/vehicles/{id}/maintenance-impact` (Admin, hoặc Staff được phân công ở chi nhánh xe đang đứng) trả `revision` và danh sách theo ngày nhận muộn nhất trước; chỉ có mã đơn, trạng thái, thời gian và chi nhánh, không có dữ liệu khách.
- Bảo trì chủ động: Staff đổi tình trạng vận hành (`PATCH /vehicles/{id}/operation` với `impactRevision`) hoặc Admin sửa trạng thái xe (`PUT /admin/vehicles/{id}?impactRevision=`). Khi danh sách khác rỗng mà `impactRevision` thiếu hoặc không khớp danh sách tại lúc ghi (đơn mới, đơn đổi trạng thái sau khi xem) → 409 "Danh sách đơn bị ảnh hưởng đã thay đổi…", xe giữ nguyên. Không có đơn thì không cần xác nhận; chuyển từ bảo trì về hoạt động không cần danh sách. Giao diện hiện hộp xác nhận liệt kê từng đơn trước khi gửi.
- Sự cố có chọn "Đưa xe vào bảo trì" và nhận trả có đánh dấu bảo trì khóa xe ngay, không cần xác nhận; giao diện sự cố hiện danh sách ngay sau khi lưu, thẻ xe đang bảo trì có nút **Đơn bị ảnh hưởng**.
- Xe bảo trì không xác nhận hoặc bàn giao được. Staff chi nhánh nhận liên hệ khách rồi hủy với nguyên nhân doanh nghiệp (`BUSINESS`, có xác nhận đã liên hệ), xử lý từ đơn muộn nhất để không làm đứt tuyến của đơn sau. Đổi sang xe khác khi khách đồng ý là phần NV5c.
- Module `vehicle` khai báo `MaintenanceGuard`; `operation` cài đặt bằng lịch đơn của `booking`, gọi khi xe đã khóa (thứ tự khóa xe → lịch đơn).

### Đổi xe khi khách đồng ý (NV5c)

Người dùng chốt 21/12/2026 "Đổi xe, khách đồng ý"; phần tiền chốt cùng reviewer theo ủy quyền: **giá giữ nguyên**.

- Chỉ đơn `CONFIRMED` chưa bàn giao, xe của đơn đang `MAINTENANCE`, trước hết thời hạn nhận (cuối ngày nhận giờ Việt Nam; đơn cũ theo giờ nhận). Đơn `PENDING` không đổi xe: hủy và đặt lại.
- Sau một lần đổi đã được đồng ý, nếu xe thay thế lại phải bảo trì trước bàn giao thì Staff có thể đề xuất tiếp; backend quyết định theo điều kiện hiện tại.
- Staff chi nhánh nhận xem xe thay thế (`GET /bookings/{id}/vehicle-swap/candidates`) và gửi đề xuất (`POST /bookings/{id}/vehicle-swap` với `version`, `replacementVehicleId`, lý do ≤500 ký tự). Admin chỉ theo dõi, không đề xuất hay đồng ý thay khách.
- Xe thay thế: khác xe cũ, `ACTIVE`, cùng hộp số, số chỗ không ít hơn, giấy tờ (NV7) và GPLX của khách còn hợp lệ đến hết chuyến, lịch xe thay thế nhận được chuyến này; lịch xe cũ sau khi bỏ chuyến vẫn hợp lệ (nếu không, xử lý đơn sau trước).
- Giá thuê theo ngày, số ngày, phí một chiều, tổng tiền, tiền cọc và phần tiền đã ghi nhận **không đổi**; xe rẻ hơn vẫn giữ tổng đã thỏa thuận (hiện giá niêm yết để khách thấy), xe đắt hơn khách không trả thêm. Phí trả muộn sau này vẫn theo giá ngày của đơn.
- Đề xuất không giữ chỗ xe thay thế; hạn trả lời là 24 giờ, không quá thời hạn nhận. Đề xuất mới thay đề xuất đang mở (lưu lịch sử `SUPERSEDED`).
- Khách chủ đơn đồng ý (`POST .../vehicle-swap/{proposalId}/accept`) hoặc từ chối (`.../decline`) kèm `version` của đơn. Khi đồng ý, hệ thống khóa tài khoản → hai xe theo id → đơn → lịch hai xe, kiểm lại mọi điều kiện, chuyển đơn sang xe mới, xóa bộ ảnh hiện trạng cũ (lưu vào lịch sử) và phát hành lại hợp đồng trong cùng giao dịch. Lỗi bất kỳ hoàn tác toàn bộ.
- Hợp đồng phát hành lại chỉ thay thông tin xe (tên, biển số, số chỗ, hộp số) và thời điểm phát hành; các nội dung khác (bên thuê, địa chỉ, tiền, cọc, chính sách trả xe, số hợp đồng) chép nguyên từ bản trước. `revision` tăng, bản trước lưu nguyên trong `revision_history`, khách phải bấm Đồng ý lại trước bàn giao (hợp đồng cũ chưa có điều khoản đồng ý được bổ sung điều khoản này). Với hợp đồng `revision` > 1, `POST /bookings/{id}/contract/accept` bắt buộc gửi `{revision}` đúng bản đang xem.
- Từ chối hoặc hết hạn: đơn giữ xe cũ; Staff liên hệ khách và hủy theo nguyên nhân doanh nghiệp. Hệ thống từ chối ghi no-show khi xe của đơn đang bảo trì hoặc đề xuất đổi xe gần nhất chưa được khách đồng ý (tránh mất cọc do lỗi từ phía cửa hàng).
