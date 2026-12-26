# Kiểm chứng — KDrive

Bản chỉ đường để tự bật ứng dụng, đi tới từng chức năng và biết đúng hay sai. Kết quả từng lần chạy nằm ở `.runtime/verify/`, không ghi vào đây.

## Chạy ứng dụng

Chạy tại thư mục gốc dự án.

| Việc | Lệnh | Dấu hiệu thành công |
|---|---|---|
| Kiểm tất cả luồng | `python scripts/verify/run.py` | dòng cuối `ĐẠT`, mã 0 (khoảng 8 phút, chạy nền) |
| Kiểm một luồng | `python scripts/verify/run.py --flow core` | như trên |
| Bật để tự xem | `python scripts/verify/run.py --serve` (chạy nền) | `SẴN SÀNG: http://127.0.0.1:5300` |
| Tự xem bản có cọc và ảnh xe | thêm `--flow late` vào lệnh trên | như trên |
| Tắt bản tự xem | `python scripts/verify/run.py --stop` | `Đã tắt.` |
| Test backend | `./mvnw -o verify` tại `backend/`, JDK 21 | `BUILD SUCCESS` (khoảng 12 phút, chạy nền) |
| Test cần MySQL thật | `python scripts/verify/mysql_tests.py` (cần Docker; tự tạo và xóa MySQL tạm) | dòng cuối `ĐẠT` |
| Test giao diện | `npm test`, `npm run lint` tại `frontend/` | `fail 0`, lint không báo gì |

- **Dữ liệu thử:** cơ sở dữ liệu H2 mới tinh cho mỗi bản, có 4 tài khoản mẫu và 3 xe. Khi `--serve`, tài khoản nằm ở `.runtime/verify/<giờ chạy>/1/accounts.txt`.
- **Bốn bản chạy lần lượt:** bản cơ bản và bản `quality` tắt cọc và ảnh xe; hai bản đủ (`deposit`, `swap`, `refuse`, `late` và `noshow`) bật cả hai. Bản tạm có đồng hồ chỉnh được (`VerifyClock.java`), không nằm trong sản phẩm.
- **Website đang bật:** tắt trước khi chạy, vì bước dựng ghi đè file jar website đang dùng; bộ kiểm tự dừng và báo nếu gặp.
- **Không được đụng:** MySQL website (cổng 33385), file `.env*`, dịch vụ ở cổng 8080/5173. Bộ kiểm tự đặt mọi biến môi trường nên không đọc các mục này.
- **Cần sẵn:** JDK 21 (`KDRIVE_JAVA_HOME`), Playwright (`KDRIVE_PLAYWRIGHT`), thư viện Maven và npm đã tải.
- **Độ phủ:** chạy đủ luồng thì `coverage.py` liệt kê API chưa màn hình nào dùng; thiếu là HỎNG. API không đi qua màn hình phải có dòng miễn kèm lý do trong `EXEMPT`.
- Không chạy cùng lúc với `mvnw verify` vì dùng chung `backend/target`.

## Bản đồ chức năng

Trang và tiêu đề đều được luồng `pages` mở thử; cột cuối cho biết phần thao tác do luồng nào kiểm.
`api/` = `frontend/src/pages/api/`, `bk/` = `backend/src/main/java/com/carrental/modules/`.

| Chức năng | Tên hay gọi | Cách đi tới | Vai trò | Code chính | Dấu hiệu chạy đúng | Kiểm |
|---|---|---|---|---|---|---|
| Đăng ký, xác thực email, quên mật khẩu | "đăng nhập không được" | `/login` → Quên mật khẩu? | Khách | `pages/guest/ForgotPasswordPage.jsx`, `bk/auth/service/PasswordResetService.java` | mật khẩu cũ bị từ chối, phiên cũ hết hiệu lực; email lạ hiện y như email thật | account |
| Tìm xe, báo giá, đặt | "đặt xe", "chỗ chọn ngày" | `/vehicles` → xe → Kiểm tra giá & lịch | Khách | `api/ApiScreens.jsx`, `bk/booking/service/BookingService.java` | đúng số ngày × giá; đơn "Chờ xác nhận"; xe hết rảnh | core |
| Giảm thuê dài ngày, đã gồm/chưa gồm | "thuê lâu có giảm không" | mức giảm: `/admin/catalog` → Loại xe; khách xem ở trang xe và báo giá | Quản trị, khách | `components/booking/LongRental.jsx`, `bk/vehicle/service/LongRentalDiscounts.java`, `bk/booking/service/RentalPrice.java` | cọc, dời ngày, gia hạn, hợp đồng, hóa đơn cùng một mức; đơn cũ không đổi | deposit |
| Giá cuối tuần, ngày lễ | "thứ Bảy giá khác", "giá Tết" | mức cộng: `/admin/catalog` → Loại xe; lịch lễ mỗi năm thêm vào `backend/src/main/resources/rental/holidays.json` | Quản trị, khách | `bk/booking/service/RentalPrice.java`, `bk/booking/service/HolidayCalendar.java`, `utils/dayRates.js` | trang xe, tìm xe, báo giá, hợp đồng cùng số tiền; thiếu lịch năm tới thì trang quản trị cảnh báo | weekend |
| Ghế trẻ em | "ghế em bé", "đệm nâng" | số ghế: `/admin/branches`; khách chọn ở form đặt xe | Quản trị, khách, nhân viên | `components/booking/ChildSeats.jsx`, `bk/booking/service/ChildSeatPolicy.java` | miễn phí, tối đa 2; biên bản ghi số giao và nhận lại | core |
| GPLX và ảnh | "bằng lái" | `/user/profile?tab=license` | Khách | `components/user/LicensePhotos.jsx`, `bk/user/service/LicenseService.java` | có nút "Xem hai mặt GPLX" | core |
| Người lái thứ hai | "thêm người lái" | chi tiết đơn → Người lái thứ hai; nhân viên duyệt ở tab Giao–nhận & GPLX | Khách, nhân viên nhận | `components/booking/SecondDriver.jsx`, `bk/booking/service/SecondDriverService.java` | tối đa 1 người, trước lúc giao; duyệt xong hợp đồng lập lại, khách đồng ý lại | core |
| Duyệt đơn | "hàng đợi" | `/staff/queue` → đơn; ảnh GPLX ở tab Giao–nhận & GPLX | Nhân viên nhận | `bk/operation/service/` | đơn "Đã xác nhận", có hợp đồng | core |
| Hợp đồng, đồng ý | "ký hợp đồng" | chi tiết đơn → Hợp đồng | Khách | `components/booking/Contract*.jsx`, `bk/contract/service/ContractService.java` | có "Những điều cần nhớ", 16 điều, bản sao GPLX, nút In hoặc lưu PDF; chưa đồng ý thì không giao xe được | core |
| Tiền thuê còn lại | "ghi nhận thu tiền" | chi tiết đơn → tab Thanh toán | Nhân viên nhận | `components/booking/RentalBalance.jsx`, `bk/booking/service/RentalBalanceService.java` | "Đã ghi nhận" | core |
| Giao và nhận xe | "bàn giao", "trả xe" | `/staff/handover`, `/staff/return` | Nhân viên nhận / trả | `components/booking/ReturnReceipt.jsx` | phải đánh dấu đã đối chiếu và xem GPLX còn điểm; "Đang thuê", rồi "Đã hoàn tất"; xe rảnh lại | core |
| Gia hạn thuê | "thêm ngày" | chi tiết đơn đang thuê → Gia hạn thuê | Khách, nhân viên trả | `components/booking/BookingExtension.jsx`, `bk/booking/service/ExtensionService.java` | ngày trả chỉ đổi sau khi ghi nhận tiền | core |
| Cọc QR | "tiền cọc", "mã QR" | chi tiết đơn → Cọc giữ chỗ | Khách, nhân viên nhận | `components/user/BookingDeposit.jsx`, `bk/operation/service/DepositWorkflow.java` | đủ 30% thì đơn tự "Đã xác nhận" | deposit |
| Giờ hẹn nhận, trả | "mấy giờ khách đến" | chọn khi đặt; sửa ở chi tiết đơn → Giờ hẹn (trước ngày nhận) | Khách; nhân viên xem ở hàng đợi | `components/booking/AppointmentTimes.jsx`, `bk/booking/service/AppointmentPolicy.java` | danh sách nhân viên xếp theo ngày và giờ hẹn; ngày, tiền giữ nguyên | deposit |
| Dời ngày thuê | "đổi ngày nhận" | chi tiết đơn đã xác nhận → Dời ngày thuê (còn ít nhất 24 giờ) | Khách | `components/booking/BookingReschedule.jsx`, `bk/booking/service/RescheduleService.java` | ngày cũ trống lại; cọc giữ nguyên; hợp đồng có bản mới | deposit |
| Hủy và hoàn tiền | "trả lại cọc" | chi tiết đơn → Hủy đơn thuê; `/admin/payments` | Khách, nhân viên, quản trị | `api/ApiPaymentsPage.jsx`, `bk/payment/service/PaymentService.java` | xe rảnh lại; "Đã hoàn" sau khi quản trị xác nhận | deposit, swap |
| Nhắc bảo dưỡng định kỳ | "xe tới kỳ thay dầu", "quá hạn bảo dưỡng" | `/admin/vehicles` và `/staff/fleet`, khung Bảo dưỡng định kỳ; chu kỳ ở tab Bảo dưỡng của xe | Quản trị, nhân viên chi nhánh giữ xe | `components/vehicle/ServiceReminder.jsx`, `bk/operation/service/ServiceReminderService.java` | quá km hoặc quá tháng thì chữ đỏ, xe vẫn nhận đơn; ghi lần bảo dưỡng thì hết nhắc | oneway |
| Đổi xe khi bảo trì | "xe hỏng, đổi xe khác" | `/staff/fleet` → Bảo trì; chi tiết đơn → Tìm xe thay thế | Nhân viên nhận, khách | `components/booking/VehicleSwap.jsx`, `bk/operation/service/VehicleSwapWorkflow.java` | giá giữ nguyên, hợp đồng phát hành lại | swap |
| Ảnh hiện trạng xe | "chụp ảnh xe" | chi tiết đơn → Ảnh hiện trạng xe | Nhân viên, khách | `components/booking/ConditionPhotos.jsx`, `bk/operation/service/ConditionPhotoService.java` | thiếu ảnh hoặc khách chưa trả lời thì không giao xe được | late |
| Trả muộn | "phạt trễ" | Ghi nhận trả xe; tab Thanh toán | Nhân viên trả | `components/booking/ReturnSettlement.jsx`, `bk/booking/service/ReturnPolicy.java` | 110% giá ngày mỗi ngày trễ; còn nợ thì chưa hoàn tất được | late |
| Phụ phí khi trả xe | "thiếu xăng", "phí vệ sinh" | giá: quản trị → Danh mục xe; khoản thu: tab Thanh toán, chi tiết đơn của khách | Quản trị, nhân viên trả, khách | `components/booking/ReturnSurcharges.jsx`, `bk/booking/service/SurchargePolicy.java` | theo giá lúc đặt; khách không đồng ý thì chờ quản trị; đơn cũ không bị thu | late |
| Báo sự cố cho nhân viên | "khách báo mà chi nhánh không biết" | khung đỏ đầu mọi trang nhân viên và quản trị, tự kiểm tra mỗi phút | Nhân viên chi nhánh nhận và trả, quản trị | `components/booking/IncidentAlerts.jsx`, `bk/operation/service/IncidentService.java` | chi nhánh khác không thấy; bấm "Đã liên hệ khách" thì hết nhắc, hồ sơ vẫn mở | late |
| Sự cố, bồi thường | "móp xe", "xe gặp sự cố" | chi tiết đơn → tab Sự cố; khách đang thuê bấm "Xe gặp sự cố", xem khoản phải trả ở `/user/profile` | Nhân viên, quản trị, khách | `components/booking/TripIncident.jsx`, `CompensationClaim.jsx`, `bk/operation/service/IncidentService.java` | trả xong mới hoàn tất được đơn; ngày nằm xưởng tối đa 10, hạn trả từ 14 ngày | late |
| Khách không đến, hủy sát giờ | "bùng", "no-show" | chi tiết đơn → tab Thanh toán (sau ngày nhận); ô Thao tác được phép | Nhân viên nhận | `components/booking/NoShowForm.jsx`, `bk/booking/service/BookingService.java` | không đến thì giữ cọc, xe rảnh; hủy sát giờ do nhân viên, hoàn đủ | noshow |
| Trả khác chi nhánh | "thuê một chiều" | chọn Chi nhánh trả khác khi báo giá | Khách, nhân viên trả | `bk/booking/service/BookingService.java` | có phí tuyến; xe chuyển sang chi nhánh trả | oneway |
| Phạt giao thông | "phạt nguội" | chi tiết đơn → tab Sự cố → Vi phạm; khách xem ở `/user/profile` | Nhân viên trả, quản trị, khách | `components/booking/ViolationNotice.jsx`, `bk/operation/service/IncidentService.java` | quá hạn công ty mới nộp thay và đòi lại; khách phản đối được | oneway |
| Email về đơn thuê | "mail nhắc nhận xe" | tự gửi; bật bằng `BOOKING_MAIL_ENABLED` (mặc định tắt) | Khách đã xác thực email | `bk/booking/service/BookingMail.java`, `BookingMailPolicy.java` | mỗi loại một lần; đơn đặt lúc tắt thì không gửi | core, deposit, swap, late |
| Hóa đơn | "bill" | chi tiết đơn → Hóa đơn | Khách | `bk/invoice/service/InvoiceService.java` | tổng gồm cả ngày gia hạn | core |
| Xe, ảnh, tiện nghi, giấy tờ, điều chuyển | "thêm xe", "đăng kiểm hết hạn" | `/admin/vehicles`, `/admin/catalog` | Quản trị | `api/ApiManagementScreens.jsx`, `bk/vehicle/service/` | khách thấy xe và giá mới; giấy tờ hết hạn thì ngày đó không thuê được | fleet |
| Chi nhánh, tuyến, tài khoản, điểm du lịch | "thêm chi nhánh", "khóa tài khoản" | `/admin/branches`, `/admin/accounts`, `/admin/locations` | Quản trị | `api/ApiManagementScreens.jsx`, `bk/branch/service/`, `bk/user/service/` | nhân viên chỉ thấy đơn chi nhánh mình; bị khóa thì mất phiên | office |
| Báo cáo tổng quan | "dashboard" | `/admin` | Quản trị | `api/ApiDashboardPage.jsx` | số đơn khớp dữ liệu | office |
| Lọc, yêu thích, so sánh | "lưu xe", "so xe" | `/vehicles` | Khách | `api/ApiVehicleComparePage.jsx`, `api/ApiVehicleFavoritesPage.jsx` | số xe hiện ra khớp bộ lọc | customer |
| Đánh giá sau chuyến | "review" | chi tiết đơn đã hoàn tất; quản trị ẩn ở `/admin/reviews` | Khách, quản trị | `bk/review/service/` | chưa đi xong thì chưa đánh giá được; bị ẩn thì khách khác không thấy | customer |
| Hồ sơ, đổi mật khẩu | "đổi số điện thoại" | `/user/profile` | Khách | `bk/user/service/AccountService.java` | sai mật khẩu hiện tại thì không đổi; đổi xong mọi phiên cũ hết hiệu lực | customer |
| Lộ trình, trợ lý chat | "gợi ý lộ trình", "chatbot" | chi tiết đơn → Lộ trình; nút góc phải; `/ai/itinerary` | Khách | `bk/ai/` | hành trình lưu rồi mở lại được, người khác không mở được; hết lượt thì khóa ô hỏi | assistant (không có mô hình ngoài) |

## Luồng kiểm thử

| Luồng | File | Kiểm tra điều gì |
|---|---|---|
| core | `scripts/verify/flow-core.cjs` | Bấm trên màn hình thật từ khai GPLX đến hóa đơn; đọc lại trạng thái, tiền, lịch xe; người lạ và chi nhánh khác không xem được đơn và bản sao GPLX; bản in hợp đồng không dính menu |
| account | `scripts/verify/flow-account.cjs` | Đăng ký, nhập mã xác thực, quên mật khẩu, mã sai, đăng nhập lại; mã lấy từ nhật ký của bản tạm |
| pages | `scripts/verify/flow-pages.cjs` (danh sách ở `pages.cjs`) | 27 trang của 4 vai trò mở đúng tiêu đề, không lỗi script hay lỗi máy chủ; vai trò sai bị chặn; ảnh xe chuyển động từ thẻ sang trang xe và tắt khi giảm chuyển động; hộp thoại sát mép dưới điện thoại |
| deposit | `scripts/verify/flow-deposit.cjs` | Giảm thuê dài ngày: quản trị đặt mức, trang xe và báo giá, dời sang 7 ngày; cọc QR chuyển làm hai lần, chuyển thiếu thì chưa xác nhận; khách hủy sớm được hoàn đủ và xe rảnh lại |
| swap | `scripts/verify/flow-swap.cjs` | Xe bảo trì, khách đồng ý xe khác, hợp đồng phát hành lại; cửa hàng hủy thì hoàn đủ cọc |
| late | `scripts/verify/flow-late.cjs` | Ảnh xe và phản hồi của khách, trả muộn 2 ngày, phụ phí theo bảng giá có khoản khách không đồng ý, thu đủ, khách báo xe hỏng giữa chuyến, hồ sơ hư hỏng có ngày nằm xưởng đến khi đóng, hóa đơn |
| noshow | `scripts/verify/flow-noshow.cjs` | Dưới 24 giờ khách không tự hủy được, nhân viên hủy hộ thì hoàn đủ; khách không đến thì mất cọc, xe rảnh lại |
| weekend | `scripts/verify/flow-weekend.cjs` | Quản trị đặt mức cộng; thứ Sáu đến thứ Hai tính ba ngày; trang xe, tìm xe, báo giá, hợp đồng khớp nhau; đổi mức không đổi đơn cũ; dời ngày theo mức của đơn |
| oneway | `scripts/verify/flow-oneway.cjs` | Trả tại Hà Nội có phí tuyến, chỉ chi nhánh trả nhận xe; xe quá hạn bảo dưỡng theo km lúc trả, chi nhánh giữ xe ghi đã bảo dưỡng; phạt giao thông, công ty nộp thay, khách phản đối, đánh giá lại |
| fleet | `scripts/verify/flow-fleet.cjs` | Danh mục, thêm xe, ảnh, tiện nghi, giấy tờ, giá, đính chính, điều chuyển sang Hà Nội, xóa xe |
| office | `scripts/verify/flow-office.cjs` | Chi nhánh, tuyến, ghế trẻ em, nhân viên mới, khóa tài khoản, điểm du lịch, báo cáo |
| refuse | `scripts/verify/flow-refuse.cjs` | Trả lại ảnh GPLX, từ chối đơn, bỏ người lái 2, khách từ chối đổi xe, đảo khoản thu nhầm, hoàn tiền thuê và tiền chuyển thừa, rút và từ chối gia hạn |
| customer | `scripts/verify/flow-customer.cjs` | Lọc, tìm theo ngày, yêu thích, so sánh, đánh giá, sửa hồ sơ, đổi mật khẩu |
| assistant | `scripts/verify/flow-assistant.cjs` | Hành trình, tuyến đường (máy chủ tính đường giả), câu chat máy chủ tự trả lời, hết lượt trong ngày |
| quality | `scripts/verify/flow-quality.cjs` | Bấm đúp và hai cửa sổ chỉ ghi một lần; mọi trang ở 375 và 768 px, tên ô nhập và nút, Esc, máy chủ lỗi, mất mạng; thời gian mở trang với 3 xe và 200 xe, 500 đơn |

Bước dùng chung nằm ở `scripts/verify/steps.cjs`. Thêm chức năng thì thêm bước vào luồng gần nhất hoặc một dòng vào `pages.cjs`, rồi cập nhật bản đồ. Muốn chắc luồng bắt được lỗi: sửa hỏng bản dựng trong `.runtime/verify/app` hoặc `dist` rồi chạy `--skip-build`.

## Rào chắn đang có

| Rào chắn | Chặn lỗi gì | Lớp |
|---|---|---|
| `EndpointAuthorizationMatrixTest` | API mới quên khai báo quyền | Máy chặn |
| Flyway + Hibernate `validate` | bảng lệch với code | Máy chặn |
| `scripts/verify/test_run.py`, `test_mysql_tests.py` | bộ kiểm lỡ dùng dữ liệu hoặc khóa thật; test cần MySQL bị bỏ quên | Máy chặn |
| `.github/workflows/tests.yml` | mỗi lần push: test backend, test trên MySQL, test giao diện, đủ 15 luồng trình duyệt | Máy chặn |
| Hook commit/push local | nội dung commit sai quy định | Máy chặn |

## Chưa kiểm được

- `mvnw verify` dùng H2 nên không chứng minh khóa, giao dịch đồng thời và migration trên MySQL; phần này do `mysql_tests.py` kiểm. Các test nghiệp vụ còn lại chỉ chạy trên H2.
- Email nhắc trước ngày nhận, ngày trả chỉ có test backend kiểm; luồng `late` kiểm mail quá hạn khi chạy sau 08:00.
- Chưa có trong luồng: gửi email thật, trợ lý chat với nhà cung cấp thật, tính đường OSRM.
