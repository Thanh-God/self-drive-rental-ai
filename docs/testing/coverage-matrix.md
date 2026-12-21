# Ma trận phủ kiểm thử theo chức năng và vai trò

Tài liệu này mô tả **phạm vi cần kiểm thử** của KDrive: mỗi chức năng, ai được làm gì, tầng test nào chứng minh và còn khoảng trống ở đâu. Đây không phải biên bản nghiệm thu: không ghi PASS/FAIL, thời điểm chạy hay hash. Kết quả chạy được lưu ở evidence của từng lượt.

- Nguồn contract: [use-cases](../requirements/use-cases.md), [decisions](../architecture/decisions.md), các tài liệu trong [modules](../modules/), [database-design](../database/database-design.md). Khi tài liệu này khác contract, contract thắng và tài liệu này phải sửa.
- Cách lập inventory: quét tĩnh các `@GetMapping/@PostMapping/@PutMapping/@PatchMapping/@DeleteMapping` (ghép `@RequestMapping` của lớp) trong `backend/src/main/java`; đối chiếu test bằng cách tìm đường dẫn (kể cả URL ghép chuỗi) trong `backend/src/test/java`, `frontend/src/**/*.test.js`, `scripts/operations/*.cjs`, `scripts/coordination/c14-core/*.cjs`. Quét tĩnh có thể sót test gọi service trực tiếp; inventory chuẩn ở runtime (`RequestMappingHandlerMapping`) và bảng kỳ vọng từng vai trò thuộc test phân quyền (TS1-B).
- "Khoảng trống sơ bộ" nghĩa là chưa thấy bằng chứng ở tầng đó, **không** có nghĩa chức năng đang lỗi.

## 1. Tác nhân dùng trong kịch bản

| Mã | Tác nhân | Ghi chú |
|---|---|---|
| ANON | Khách chưa đăng nhập (Guest) | Guest không phải role; tách "không gửi token" với "token sai/hết hạn/đã thu hồi" |
| U0 | USER tự đăng ký, chưa xác thực email | Được đăng nhập, xem xe, báo giá, hồ sơ, GPLX, review; bị chặn tạo đơn, cọc, AI (403 `EMAIL_NOT_VERIFIED`) |
| U1 | USER chủ đơn, đã xác thực (hoặc tài khoản không yêu cầu xác thực) | |
| U2 | USER khác, đã xác thực | Ca âm sở hữu: đơn người khác trả 404 |
| SP | STAFF thuộc chi nhánh nhận của đơn | Xác nhận, duyệt GPLX/ảnh, giao xe |
| SR | STAFF thuộc chi nhánh trả của đơn | Nhận trả, hoàn tất, quyết toán trả xe |
| SX | STAFF không thuộc chi nhánh nhận/trả | |
| ADMIN | Quản trị | Không kế thừa thao tác giao/nhận của Staff; quản trị danh mục, tài khoản, tiền hoàn |

Đơn một chiều (chi nhánh nhận ≠ trả) bắt buộc dùng SP và SR khác nhau; Staff thuộc cả hai chi nhánh là ca riêng.

## 2. Kịch bản theo chức năng

Mỗi nhóm cần ca chính, ca âm (quyền, trạng thái, phiên bản cũ) và readback dữ liệu; nhóm tiền, trạng thái, thời gian và quyền cần thêm biên và cạnh tranh. Cột "Test hiện có" liệt kê bằng chứng đã có trong repo để tái dùng, không viết lại.

| ID | Chức năng (UC) | Tác nhân | Nội dung phải chứng minh | Test hiện có | Khoảng trống cần bổ sung |
|---|---|---|---|---|---|
| SC-01 | Tìm/xem xe, catalog, review công khai (UC-G01, G02) | ANON, U0–U2 | Lọc theo ngày/chi nhánh/tuyến, rỗng, lỗi; xe ngừng hoạt động; review bị ẩn không hiện | VehicleSearchTest, VehicleCatalogHttpServerTest, ReviewHttpIntegrationTest; browser verify-catalog-ui, verify-vehicle-search-form, verify-vehicle-list-layout | Ca lỗi API không rơi sang dữ liệu demo |
| SC-02 | Yêu thích, so sánh xe | ANON, U1 | Lưu trữ phía trình duyệt hỏng, xe đã bị xóa | frontend tests; browser verify-vehicle-favorites, verify-vehicle-compare | Chỉ frontend, không có endpoint riêng (N/A backend) |
| SC-03 | Đăng ký + xác thực email (UC-G03) | ANON, U0 | OTP 6 số/10 phút/5 lần sai/60 s gửi lại, mã cũ vô hiệu, lỗi gửi rollback, chặn 403 các chức năng cần xác thực | EmailVerificationHttpTest, EmailVerification* unit; browser verify-email-otp | Race verify/resend song song trên MySQL |
| SC-04 | Đăng nhập, phiên, hồ sơ, đổi mật khẩu (UC-U01) | ANON, U1, SP, ADMIN | Token sai/hết hạn/thu hồi, logout và đổi mật khẩu vô hiệu token cũ, tài khoản bị khóa | AuthSecurityHttpServerTest; browser verify-auth-storage, verify-auth-tabs | Ca tài khoản bị khóa giữa phiên ở tầng browser |
| SC-05 | Khai báo GPLX + ảnh hai mặt (UC-U08, UC-S06) | U0, U1, SP, SR, ADMIN | Scheme VN_PRE_2025/VN_2025, hạng/hộp số/số chỗ, hạn đến hết thuê; ảnh sai MIME/quá cỡ; đổi ảnh đặt lại kết quả duyệt; ảnh chỉ SP xem được (SR/ADMIN/owner bị từ chối) | LicensePhotoHttpTest, RentalIntegrationTest; browser verify-license-photos | Ma trận quyền xem ảnh theo đủ 8 tác nhân |
| SC-06 | Báo giá, kiểm tra khả dụng, tạo đơn (UC-U02, U03) | U0, U1, U2, staff, ADMIN | Tính ngày theo lịch VN, VND nguyên đồng, PENDING giữ tối đa 2 giờ không vượt giờ nhận; chỉ USER tạo đơn; quote cũ/sai tổng bị từ chối | CalendarRentalTermsTest, ScheduleProtection*, BookingQueueOrderTest, ConcurrencyAndRaceTest; browser verify-calendar-rental, verify-schedule-warnings | Ca tạo đơn hộ người khác (userId giả) |
| SC-07 | Cọc giữ chỗ QR sandbox | U1, SP, ADMIN | PENDING → SP duyệt ảnh → `deposit/approve` → khách xem QR/báo chuyển → SP `deposit/verify` → đủ tiền mới tự CONFIRMED và phát hành đúng một hợp đồng; thiếu/thừa/muộn/gửi lặp; xác nhận thủ công đơn cọc bị 400 | DepositHttpTest, QrDemoHttpTest, DepositPolicyTest, QrReconciliation*; browser verify-booking-deposit, verify-qr-deposit | Đơn không cọc và đơn cũ tách ca (HTTP `deposit/approve` đã có ở EndpointAuthorizationMatrixTest, RoleJourneyHttpTest) |
| SC-08 | Hợp đồng và khách đồng ý (UC-S01) | U1, U2, SP, ADMIN | Chỉ chủ đơn đồng ý; lặp lại giữ acceptedAt; chưa đồng ý chặn giao xe; hợp đồng cũ; cạnh tranh hủy/giao/đồng ý | ContractAcceptanceHttpTest, ContractAcceptanceRaceTest, ContractContentHttpTest | Browser proof cho trang `/user/bookings/:id/contract` |
| SC-09 | Ghi nhận tiền thuê còn lại, đảo, hoàn | U1, SP, SR, ADMIN | Ghi nhận thủ công trước bàn giao; đảo; hoàn từng phần không vượt số đã thu; không ghi tiền lần hai khi tải lại | RentalBalanceHttpTest, RentalBalanceDepositHttpTest, RentalBalanceRefundHttpTest, ContractRentalBalanceFlowHttpTest; browser verify-rent-refund-noshow | — |
| SC-10 | Xử lý đơn, giao xe (UC-S01, S02) | SP, SR, SX, ADMIN | SP xác nhận/giao tại chi nhánh nhận; km/nhiên liệu bắt buộc; ADMIN không giao/nhận | RentalIntegrationTest, HandoverReadingsHttpTest, BranchClosureBookingTest; browser verify-staff-queue, verify-handover-groups | — |
| SC-11 | Nhận trả, quyết toán, trả muộn (UC-S03) | SR, SP, U1, ADMIN | Đúng hạn/muộn qua nửa đêm VN; preview cũ bị từ chối; thu từng phần; ADMIN miễn/đảo; còn nợ chặn hoàn tất; one-way khác chính sách cùng chi nhánh | ReturnPolicyHttpTest, ReturnReceiptHttpTest, ReturnSettlementHttpTest, ScheduleWarningHttpTest; browser verify-return-policy, verify-return-late | Không tự suy phí muộn cho đơn một chiều (chờ quyết định) |
| SC-12 | Hủy đơn, no-show (UC-U05) | U1, SP, ADMIN | Khách hủy/chi nhánh hủy, mốc giờ; no-show có/không cọc, bị chặn khi đã ghi tiền còn lại; hoàn tiền theo chính sách | BusinessCancellationHttpTest, CancelBoundary*, NoShowWithoutDepositHttpTest | — |
| SC-13 | Hóa đơn, chứng từ, lịch sử đơn (UC-U04) | U1, U2, SP, SR, ADMIN | Snapshot không đổi khi giá/hồ sơ đổi; hóa đơn không chứng minh thanh toán; USER không thấy trường nội bộ | RentalIntegrationTest, ContractContentHttpTest, QrReconciliationReadServiceTest | Browser proof cho trang hóa đơn của user/staff/admin |
| SC-14 | Sự cố và bồi thường (UC-U09, S05, A09) | U1, SP, SR, ADMIN | occurredAt thuộc thời gian giữ xe thực tế, báo muộn sau COMPLETED, phản hồi, audit, version; không tự trừ cọc | IncidentReportHttpServerTest, IncidentReportIntegrationTest, ConcurrencyAndRaceTest | Browser proof cho luồng sự cố ba vai trò |
| SC-15 | Đánh giá và kiểm duyệt (UC-U06, A04) | U1, U2, ADMIN | Chỉ đơn hoàn tất, chủ đơn, một lần; ẩn/hiện cập nhật trang công khai | ReviewIntegrationTest, ReviewHttpIntegrationTest; c14-core verify-browser | — |
| SC-16 | Tình trạng xe (UC-S04) | SP, SR, SX, ADMIN | Bảo dưỡng chặn lịch; chỉ chi nhánh hiện tại thao tác | VehicleAdminHttpServerTest, ScheduleProtectionHttpTest; browser verify-staff-queue | Ca SX đổi tình trạng xe ngoài chi nhánh |
| SC-17 | Tài khoản, phân công (UC-A01, A07) | ADMIN, SP | Tạo/khóa tài khoản, không khóa trái luật tài khoản ADMIN, phân công không trùng | AccountAssignmentHttpServerTest; browser verify-admin-c | — |
| SC-18 | Xe, ảnh xe, tiện nghi, danh mục (UC-A02, A08) | ADMIN, staff | Thứ tự/ảnh chính, tham chiếu chặn xóa, version | VehicleAdminHttpServerTest, VehicleImageHttpServerTest, VehicleAmenityHttpServerTest, VehicleCatalogHttpServerTest; browser verify-vehicle-admin, verify-admin-reference-delete | — |
| SC-19 | Chi nhánh, tuyến (UC-A06, A10) | ADMIN, staff | Đóng chi nhánh/tuyến với đơn đang có, status/version | BranchStatusHttpServerTest, BranchClosureBookingTest, RentalBranchCatalogTest, RouteVersionGuardTest (hai Admin sửa cùng tuyến: một bên thắng, chạy trên MySQL) | Browser proof cho trang `/admin/branches` |
| SC-20 | Địa điểm tham quan (UC-A03) | ADMIN, U1 | Danh mục, metadata, không thêm DELETE khi chưa có contract | LocationIntegrationTest, LocationCategoryIntegrationTest, CustomerLocationCatalogTest; browser verify-ai3-locations | — |
| SC-21 | Báo cáo vận hành (UC-A05) | ADMIN, staff | Mốc giờ VN, số tiền từ dữ liệu thực | OperationalReportIntegrationTest, OperationalReportMySqlTest | Browser proof cho dashboard ADMIN |
| SC-22 | Thanh toán/hoàn tiền phía ADMIN | ADMIN, SP, U1 | Danh sách/tìm khoản, đối soát, quyết định/xử lý/hoàn tất hoàn tiền tự động và thủ công | QrDemoHttpTest, DepositHttpTest, adminRefundLifecycle.test.js; browser verify-qr-deposit | Đối soát VNPAY thật (sandbox chưa cấu hình: matrix chỉ chứng minh 409/không đổi trạng thái) |
| SC-23 | Gợi ý xe, phân tích tiêu chí (UC-G04) | ANON, U0, U1 | Quyền, quota, flag tắt, lỗi provider; không bịa giá/lịch/ID; không giữ chỗ | RecommendationHttpTest, AiDailyQuotaHttpTest | Lớp live Gemini là opt-in (`GeminiCriteriaLiveIT`, ngoài `verify`) |
| SC-24 | Chat trợ lý | U0, U1, ADMIN | Quota, 400/429/503, câu trả lời theo luật không cần model, khoảng trống tri thức chỉ ADMIN xem | AiChatHttpTest, AiChatSearchHttpTest, AiChatMinimalSearchHttpTest; browser verify-ai-chat, verify-ai-chat-session, verify-ai-assistant | Lớp live là opt-in |
| SC-25 | Lập/lưu hành trình (UC-U07) | U0, U1, U2 | Preview cũ, lưu chủ động, cô lập chủ sở hữu, đọc snapshot khi provider tắt | ItineraryPreviewHttpIntegrationTest, ItineraryStorageIntegrationTest, LocationRouteHttpServerTest; browser verify-itinerary | Routing OSRM live là profile riêng |
| SC-26 | Điều hướng, chặn route theo vai trò | tất cả | Deep link, tải lại, logout rồi Back, đổi tài khoản, chờ xác thực email; lỗi API không rơi sang demo | frontend route/auth tests; browser verify-auth-tabs, verify-role-routes | Route có tham số con (`/contract`, `/invoice`, `/user/itineraries/:id`, `/staff/handover/:id`, `/staff/return/:id`) chỉ kiểm qua proof nghiệp vụ, chưa kiểm guard |

### 2.1. Test bổ sung trong đợt TS1 theo dòng

Ba lớp test mới phủ chéo nhiều dòng; cột "Phạm vi" nói rõ test chứng minh gì để không đọc "route mở được" thành "luồng nghiệp vụ đúng". Tất cả chạy ở desktop; giao diện di động nằm ngoài phạm vi kiểm thử (mục 7).

| Test | Tầng | Dòng | Phạm vi |
|---|---|---|---|
| `EndpointAuthorizationMatrixTest` | Backend HTTP (MockMvc, H2) | SC-03 → SC-25 (mọi endpoint) | Inventory runtime đúng 105 endpoint, mỗi endpoint một ca; mã trả về cho 9 tác nhân (ANON, token hỏng, U0, U1, U2, SP, SR, SX, ADMIN); ca từ chối không đổi trạng thái; ca đọc không lộ dữ liệu. Có `deposit/approve` (API-065), `admin/payments/{id}/reconcile` (API-018), `admin/refunds/{id}/decide-manual` (API-022), `admin/refunds/{id}/reconcile` (API-025) |
| `RoleJourneyHttpTest` | Backend HTTP (H2) | SC-03, SC-05 → SC-15, SC-17, SC-22 | Năm hành trình nhiều vai trò: cùng chi nhánh từ đăng ký đến trả muộn, hóa đơn, review được duyệt; một chiều trả ở chi nhánh khác kèm sự cố; hủy sớm hoàn cọc; hủy dưới 24 giờ qua chi nhánh; no-show có cọc QR |
| `verify-role-routes.cjs` | Browser, backend + MySQL fixture | SC-04, SC-26 | Các route được liệt kê trong script của từng vai trò mở được (không rơi vào trang 403/404/đăng nhập), route chéo vai trò về `/unauthorized`, Guest về `/login` và deep link sau đăng nhập, đơn của khách khác/chi nhánh khác trả 404 không hiện dữ liệu, logout + Back, token bị thu hồi, token hỏng, đổi tài khoản. Không kiểm nội dung chức năng của từng trang |
| `verify-branch-routes.cjs` | Browser, backend + MySQL fixture | SC-06, SC-10, SC-11, SC-13, SC-19 | Sáu chuyến một chiều qua UI thật giữa bốn chi nhánh; danh sách chi nhánh trả chỉ gồm tuyến đang bật; báo giá/đơn/hợp đồng/hóa đơn giữ phí tuyến; vị trí xe hiện tại đổi theo chi nhánh trả, chi nhánh gốc không đổi; ca âm tuyến chưa cấu hình (400), tuyến tắt (409), xe không ở chi nhánh nhận (409), Staff sai chi nhánh (403/404). Không kiểm cọc, chính sách trả muộn hoặc Staff thuộc cả hai chi nhánh |

## 3. Route frontend theo vai trò

| Khu vực | Route | Chặn ở frontend | Kịch bản |
|---|---|---|---|
| Công khai | `/`, `/vehicles`, `/vehicles/:vehicleId`, `/vehicles/favorites`, `/vehicles/compare`, `/rental-guide`, `/ai/recommend`, `/login`, `/register` | Không | SC-01, SC-02, SC-03, SC-23 |
| USER | `/verify-email`, `/ai/itinerary`, `/user/bookings`, `/user/bookings/new`, `/user/bookings/:bookingId`, `/user/bookings/:bookingId/contract`, `/user/bookings/:bookingId/invoice`, `/user/payment-return`, `/user/itineraries`, `/user/itineraries/:itineraryId`, `/user/profile` | `ProtectedRoute roles=[USER]` | SC-03 → SC-15, SC-25 |
| STAFF | `/staff/queue`, `/staff/bookings`, `/staff/bookings/:bookingId` (+ `/contract`, `/invoice`), `/staff/handover`, `/staff/handover/:bookingId`, `/staff/return`, `/staff/return/:bookingId`, `/staff/fleet` | `ProtectedRoute roles=[STAFF]` | SC-05, SC-07 → SC-14, SC-16 |
| ADMIN | `/admin`, `/admin/accounts`, `/admin/vehicles`, `/admin/catalog`, `/admin/locations`, `/admin/branches`, `/admin/payments`, `/admin/reviews`, `/admin/bookings`, `/admin/bookings/:bookingId` (+ `/contract`, `/invoice`) | `ProtectedRoute roles=[ADMIN]` | SC-13 → SC-22 |
| Chung | `/unauthorized`, `*` | Không | SC-26 |

Chặn ở frontend chỉ là trải nghiệm; quyền thật luôn được kiểm ở backend (bảng mục 4 và test phân quyền).

## 4. Inventory API (105 endpoint)

Cổng bảo mật lấy từ `SecurityConfig` (công khai / đăng nhập / ADMIN). Mọi dòng dưới đây đều có ca trong `EndpointAuthorizationMatrixTest` (mục 2.1); cột "Test backend" chỉ liệt kê thêm test nghiệp vụ, trừ bốn dòng mà matrix là test HTTP duy nhất. Quyền chi tiết theo chủ sở hữu, chi nhánh và trạng thái nằm ở tầng service và được kiểm trong test phân quyền; cột này không thay thế bảng kỳ vọng đó.

| ID | Method | Đường dẫn (/api/v1) | Controller | Cổng bảo mật | Test backend | Test frontend | Browser proof | Khoảng trống sơ bộ |
|---|---|---|---|---|---|---|---|---|
| API-001 | GET | `/admin/accounts` | UserController | ADMIN | AccountAssignmentHttpServerTest, RentalIntegrationTest | accountManagement.test, profileReturnLink.test | verify-admin-c, verify-admin-live, verify-browser | — |
| API-002 | POST | `/admin/accounts` | UserController | ADMIN | AccountAssignmentHttpServerTest, RentalIntegrationTest | accountManagement.test, profileReturnLink.test | verify-admin-c, verify-admin-live, verify-browser | — |
| API-003 | PATCH | `/admin/accounts/{id}` | UserController | ADMIN | AccountAssignmentHttpServerTest | accountManagement.test | — | chưa có browser proof |
| API-004 | GET | `/admin/ai/chat-gaps` | ChatGapsController | ADMIN | AiChatHttpTest | — | — | chưa có browser proof |
| API-005 | PUT | `/admin/branch-routes` | BranchController | ADMIN | BackendRegressionTest, RentalIntegrationTest, RouteVersionGuardTest | branchStatus.test | verify-admin-live, verify-admin-p01-p04-review | — |
| API-006 | POST | `/admin/branches` | BranchController | ADMIN | BranchStatusHttpServerTest | branchStatus.test | verify-admin-c, verify-admin-live, verify-admin-reference-delete, verify-browser (+1) | — |
| API-007 | DELETE | `/admin/branches/{id}` | BranchController | ADMIN | BranchStatusHttpServerTest | branchStatus.test | verify-admin-reference-delete, verify-browser | — |
| API-008 | PUT | `/admin/branches/{id}` | BranchController | ADMIN | BranchStatusHttpServerTest | branchStatus.test | verify-admin-reference-delete, verify-browser | — |
| API-009 | PUT | `/admin/branches/{id}/status` | BranchController | ADMIN | ApiErrorsTest, BranchStatusHttpServerTest | branchStatus.test | verify-browser | — |
| API-010 | GET | `/admin/location-categories` | LocationCategoryController | ADMIN | AiLiveSmokeIT, ItineraryLivePreviewIT, ItineraryPreviewHttpIntegrationTest, ItineraryStorageIntegrationTest (+4) | locationsManagement.test | verify-ai3-locations, verify-browser, verify-itinerary | — |
| API-011 | POST | `/admin/location-categories` | LocationCategoryController | ADMIN | AiLiveSmokeIT, ItineraryLivePreviewIT, ItineraryPreviewHttpIntegrationTest, ItineraryStorageIntegrationTest (+4) | locationsManagement.test | verify-ai3-locations, verify-browser, verify-itinerary | — |
| API-012 | PUT | `/admin/location-categories/{id}` | LocationCategoryController | ADMIN | LocationCategoryIntegrationTest | locationsManagement.test | — | chưa có browser proof |
| API-013 | GET | `/admin/locations` | LocationController | ADMIN | AiLiveSmokeIT, ItineraryLivePreviewIT, ItineraryPreviewHttpIntegrationTest, ItineraryStorageIntegrationTest (+4) | locationsManagement.test | verify-admin-c, verify-ai3-locations, verify-browser, verify-itinerary | — |
| API-014 | POST | `/admin/locations` | LocationController | ADMIN | AiLiveSmokeIT, ItineraryLivePreviewIT, ItineraryPreviewHttpIntegrationTest, ItineraryStorageIntegrationTest (+4) | locationsManagement.test | verify-admin-c, verify-ai3-locations, verify-browser, verify-itinerary | — |
| API-015 | GET | `/admin/locations/{id}` | LocationController | ADMIN | ItineraryStorageIntegrationTest | locationsManagement.test | — | chưa có browser proof |
| API-016 | PUT | `/admin/locations/{id}` | LocationController | ADMIN | ItineraryStorageIntegrationTest | locationsManagement.test | — | chưa có browser proof |
| API-017 | GET | `/admin/payments` | DepositController | ADMIN | DepositHttpTest, QrDemoHttpTest | adminRefundLifecycle.test | verify-booking-deposit, verify-qr-deposit | — |
| API-018 | POST | `/admin/payments/{id}/reconcile` | DepositController | ADMIN | EndpointAuthorizationMatrixTest | — | — | chưa có browser proof |
| API-019 | POST | `/admin/refunds/create-manual` | DepositController | ADMIN | QrDemoHttpTest | — | — | chưa có browser proof |
| API-020 | POST | `/admin/refunds/{id}/complete-manual` | DepositController | ADMIN | QrDemoHttpTest | — | verify-qr-deposit | — |
| API-021 | POST | `/admin/refunds/{id}/decide` | DepositController | ADMIN | QrDemoHttpTest | — | verify-booking-deposit, verify-qr-deposit | — |
| API-022 | POST | `/admin/refunds/{id}/decide-manual` | DepositController | ADMIN | EndpointAuthorizationMatrixTest | — | — | chưa có browser proof |
| API-023 | POST | `/admin/refunds/{id}/process` | DepositController | ADMIN | QrDemoHttpTest | — | — | chưa có browser proof |
| API-024 | POST | `/admin/refunds/{id}/process-manual` | DepositController | ADMIN | QrDemoHttpTest | adminRefundLifecycle.test | verify-qr-deposit | — |
| API-025 | POST | `/admin/refunds/{id}/reconcile` | DepositController | ADMIN | EndpointAuthorizationMatrixTest | — | — | chưa có browser proof |
| API-026 | GET | `/admin/reports/operations` | OperationalReportController | ADMIN | OperationalReportIntegrationTest, OperationalReportMySqlTest | — | verify-browser | — |
| API-027 | GET | `/admin/reviews` | ReviewController | ADMIN | ReviewHttpIntegrationTest | reviewState.test, roles.test | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c (+1) | — |
| API-028 | PATCH | `/admin/reviews/{id}` | ReviewController | ADMIN | ReviewHttpIntegrationTest | reviewState.test | moderate-desktop-reviews, test-moderate-desktop-reviews | — |
| API-029 | GET | `/admin/staff-branches` | BranchController | ADMIN | AccountAssignmentHttpServerTest | accountManagement.test | — | chưa có browser proof |
| API-030 | POST | `/admin/staff-branches` | BranchController | ADMIN | AccountAssignmentHttpServerTest | accountManagement.test | — | chưa có browser proof |
| NV8-UNASSIGN | DELETE | `/admin/staff-branches` | BranchController | ADMIN | AccountAssignmentHttpServerTest, EndpointAuthorizationMatrixTest | accountManagement.test | — | Gỡ có hiệu lực ngay; trả số nhân viên đang hoạt động còn lại |
| API-031 | POST | `/admin/vehicles` | VehicleController | ADMIN | BackendRegressionTest, RentalIntegrationTest, VehicleAdminHttpServerTest, VehicleAmenityHttpServerTest (+1) | adminVisual.test, vehicleAmenity.test, vehiclesManagement.test | verify-admin-c, verify-admin-live, verify-admin-p01-p04-review, verify-browser (+4) | — |
| API-032 | DELETE | `/admin/vehicles/{id}` | VehicleController | ADMIN | VehicleAdminHttpServerTest, VehicleAmenityHttpServerTest, VehicleImageHttpServerTest | vehicleAmenity.test, vehiclesManagement.test | verify-admin-p01-p04-review, verify-browser, verify-rental-presentation, verify-vehicle-admin (+1) | — |
| API-033 | PUT | `/admin/vehicles/{id}` | VehicleController | ADMIN; thông số đăng ký khóa, giá/tên/trạng thái/mô tả được sửa | VehicleAdminHttpServerTest, VehicleAmenityHttpServerTest, VehicleImageHttpServerTest | vehicleAmenity.test, vehiclesManagement.test | verify-admin-p01-p04-review, verify-browser, verify-rental-presentation, verify-vehicle-admin (+1) | — |
| NV1-CORRECT | POST | `/admin/vehicles/{id}/spec-correction` | VehicleSpecCorrectionController | ADMIN | VehicleAdminHttpServerTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | — | Lý do, version, đơn chưa kết thúc, biển số trùng, lịch sử append-only |
| NV1-HISTORY | GET | `/admin/vehicles/{id}/spec-corrections` | VehicleSpecCorrectionController | ADMIN | VehicleAdminHttpServerTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | — | Mới nhất trước, không lộ qua GET xe công khai |
| NV6-TRANSFER | POST | `/admin/vehicles/{id}/transfer` | VehicleSpecCorrectionController | ADMIN | VehicleAdminHttpServerTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | verify-vehicle-transfer.cjs | Lý do, version, chi nhánh đích hoạt động, chặn khi đơn giữ lịch |
| NV6-HISTORY | GET | `/admin/vehicles/{id}/transfers` | VehicleSpecCorrectionController | ADMIN | VehicleAdminHttpServerTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | verify-vehicle-transfer.cjs | Mới nhất trước, không lộ qua GET xe |
| NV7-DOCUMENTS | PUT | `/admin/vehicles/{id}/documents` | VehicleSpecCorrectionController | ADMIN | VehicleDocumentsHttpTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | verify-vehicle-documents.cjs | Đủ hai ngày, version, trả danh sách đơn bị ảnh hưởng; quote/create/confirm/cọc/bàn giao/tìm xe chặn xe thiếu hoặc hết hạn, trả xe không chặn |
| NV7-OVERVIEW | GET | `/admin/vehicles/documents` | VehicleSpecCorrectionController | ADMIN | VehicleDocumentsHttpTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test | verify-vehicle-documents.cjs | MISSING/EXPIRED/EXPIRING (≤ 30 ngày)/OK theo hạn sớm hơn |
| NV3-01 | POST | `/vehicles/{id}/condition` | ConditionPhotoController | STAFF chi nhánh hiện tại | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-02 | GET | `/vehicles/{id}/condition` | ConditionPhotoController | Đăng nhập | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-03 | GET | `/vehicles/{id}/condition/{slot}` | ConditionPhotoController | Đăng nhập | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-04 | POST | `/bookings/{id}/condition-photos` | ConditionPhotoController | STAFF chi nhánh nhận/trả | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-05 | POST | `/bookings/{id}/condition-response` | ConditionPhotoController | USER chủ đơn | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-06 | GET | `/bookings/{id}/condition` | ConditionPhotoController | Người đọc được đơn | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV3-07 | GET | `/bookings/{id}/condition/{source}/{slot}` | ConditionPhotoController | Người đọc được đơn | ConditionPhotoHttpTest, EndpointAuthorizationMatrixTest | conditionPhotos.test | verify-condition-photos.cjs | Ảnh hiện trạng (6 góc), chặn giao/trả khi thiếu |
| NV5-IMPACT | GET | `/vehicles/{id}/maintenance-impact` | VehicleMaintenanceController | ADMIN, STAFF chi nhánh xe | VehicleMaintenanceHttpTest, EndpointAuthorizationMatrixTest | vehiclesManagement.test, incidentReport.test | verify-vehicle-maintenance.cjs | PENDING còn hạn + CONFIRMED chưa giao, muộn nhất trước, revision; bảo trì chủ động (Staff/Admin) phải gửi revision khớp, sự cố/nhận trả khóa ngay |
| NV5C-CANDIDATES | GET | `/bookings/{id}/vehicle-swap/candidates` | VehicleSwapController | STAFF chi nhánh nhận | VehicleSwapHttpTest, EndpointAuthorizationMatrixTest | VehicleSwap.test | verify-vehicle-swap.cjs | Xe ACTIVE cùng hộp số, đủ chỗ, giấy tờ/GPLX/lịch hợp lệ |
| NV5C-PROPOSE | POST | `/bookings/{id}/vehicle-swap` | VehicleSwapController | STAFF chi nhánh nhận | VehicleSwapHttpTest, EndpointAuthorizationMatrixTest | VehicleSwap.test | verify-vehicle-swap.cjs | Đơn CONFIRMED chưa giao, xe đang bảo trì, trước hạn nhận; không giữ chỗ xe thay thế |
| NV5C-ACCEPT | POST | `/bookings/{id}/vehicle-swap/{proposalId}/accept` | VehicleSwapController | USER chủ đơn | VehicleSwapHttpTest, EndpointAuthorizationMatrixTest | VehicleSwap.test, ContractAcceptance.test | verify-vehicle-swap.cjs | Kiểm lại dưới khóa; giá giữ nguyên; hợp đồng revision mới, phải đồng ý lại |
| NV5C-DECLINE | POST | `/bookings/{id}/vehicle-swap/{proposalId}/decline` | VehicleSwapController | USER chủ đơn | VehicleSwapHttpTest, EndpointAuthorizationMatrixTest | VehicleSwap.test | verify-vehicle-swap.cjs | Đơn giữ xe cũ; Staff hủy BUSINESS |
| API-034 | GET | `/admin/vehicles/{id}/amenities` | VehicleAmenityController | ADMIN | VehicleAmenityHttpServerTest | vehicleAmenity.test, vehicleCatalog.test, vehiclesManagement.test | verify-admin-live, verify-admin-p01-p04-review | — |
| API-035 | PUT | `/admin/vehicles/{id}/amenities` | VehicleAmenityController | ADMIN | VehicleAmenityHttpServerTest | vehicleAmenity.test, vehicleCatalog.test, vehiclesManagement.test | verify-admin-live, verify-admin-p01-p04-review | — |
| API-036 | GET | `/admin/vehicles/{vehicleId}/images` | VehicleImageController | ADMIN | VehicleImageHttpServerTest | vehiclesManagement.test | verify-admin-live, verify-admin-p01-p04-review, verify-browser | — |
| API-037 | POST | `/admin/vehicles/{vehicleId}/images` | VehicleImageController | ADMIN | VehicleImageHttpServerTest | vehiclesManagement.test | verify-admin-live, verify-admin-p01-p04-review, verify-browser | — |
| API-038 | PUT | `/admin/vehicles/{vehicleId}/images/order` | VehicleImageController | ADMIN | VehicleImageHttpServerTest | — | — | chưa có browser proof |
| API-039 | PUT | `/admin/vehicles/{vehicleId}/images/{imageId}` | VehicleImageController | ADMIN | VehicleAdminHttpServerTest, VehicleAmenityHttpServerTest, VehicleImageHttpServerTest | — | — | chưa có browser proof |
| API-040 | GET | `/admin/{kind:vehicle-brands\|vehicle-categories\|amenities}` | VehicleCatalogController | ADMIN | AccountAssignmentHttpServerTest, AiChatHttpTest, AiLiveSmokeIT, BackendRegressionTest (+20) | accountManagement.test, adminRefundLifecycle.test, adminVisual.test, bookingProgress.test (+10) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c-zoom (+16) | — |
| API-041 | POST | `/admin/{kind:vehicle-brands\|vehicle-categories\|amenities}` | VehicleCatalogController | ADMIN | AccountAssignmentHttpServerTest, AiChatHttpTest, AiLiveSmokeIT, BackendRegressionTest (+20) | accountManagement.test, adminRefundLifecycle.test, adminVisual.test, bookingProgress.test (+10) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c-zoom (+16) | — |
| API-042 | DELETE | `/admin/{kind:vehicle-brands\|vehicle-categories\|amenities}/{id}` | VehicleCatalogController | ADMIN | AccountAssignmentHttpServerTest, AiChatHttpTest, OperationalReportIntegrationTest, OperationalReportMySqlTest (+5) | accountManagement.test, adminVisual.test, bookingQueue.test, branchStatus.test (+5) | moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-p01-p04-review, verify-admin-reference-delete (+5) | — |
| API-043 | PUT | `/admin/{kind:vehicle-brands\|vehicle-categories\|amenities}/{id}` | VehicleCatalogController | ADMIN | AccountAssignmentHttpServerTest, AiChatHttpTest, OperationalReportIntegrationTest, OperationalReportMySqlTest (+5) | accountManagement.test, adminVisual.test, bookingQueue.test, branchStatus.test (+5) | moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-p01-p04-review, verify-admin-reference-delete (+5) | — |
| API-044 | POST | `/ai/chat` | ChatController | Đăng nhập | AiChatEvaluationIT, AiChatHttpTest, AiChatLiveIT, AiChatMinimalSearchHttpTest (+2) | assistantWidget.test | verify-ai-chat-session, verify-ai-chat, verify-email-otp | — |
| API-045 | POST | `/ai/criteria/parse` | CriteriaExtractionController | Đăng nhập | CriteriaProviderSelectionTest, EmailVerificationHttpTest, EndpointAuthorizationMatrixTest, LocationIntegrationTest | — | — | — |
| API-046 | POST | `/ai/itineraries/preview` | ItineraryPreviewController | Đăng nhập | AiEvaluationFixtureTest, AiLiveSmokeIT, EmailVerificationHttpTest, ItineraryLivePreviewIT (+2) | itineraries.test, itineraryPlannerLifecycle.test | verify-itinerary | — |
| API-047 | GET | `/ai/locations` | CustomerLocationController | Đăng nhập | LocationIntegrationTest, LocationsPilotDatasetTest | assistantWidget.test, itineraryPlannerLifecycle.test | — | chưa có browser proof |
| API-048 | GET | `/ai/quota` | AiQuotaController | Đăng nhập | AiChatHttpTest, AiDailyQuotaHttpTest | assistantWidget.test | verify-ai-chat | — |
| API-049 | POST | `/ai/recommendations` | RecommendationController | Đăng nhập | AiEvaluationFixtureTest, EmailVerificationHttpTest, RecommendationHttpTest | — | verify-ai-assistant | — |
| API-050 | POST | `/ai/routes/preview` | LocationRouteController | Đăng nhập | EmailVerificationHttpTest, LocationIntegrationTest, LocationRouteHttpServerTest | assistantWidget.test | verify-ai3-locations | — |
| API-051 | POST | `/auth/email/resend` | AuthController | Đăng nhập | EmailVerificationHttpTest | — | verify-email-otp | — |
| API-052 | POST | `/auth/email/verify` | AuthController | Đăng nhập | EmailVerificationHttpTest | — | verify-email-otp | — |
| API-053 | POST | `/auth/login` | AuthController | Công khai | AccountAssignmentHttpServerTest, AiLiveSmokeIT, AuthSecurityHttpServerTest, BackendRegressionTest (+10) | authResponseRace.test, authUiReview.test | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c-zoom (+24) | — |
| API-054 | POST | `/auth/logout` | AuthController | Đăng nhập | RentalIntegrationTest | authResponseRace.test, authUiReview.test | verify-auth-storage, verify-auth-tabs, verify-browser, verify-vehicle-favorites | — |
| API-055 | GET | `/auth/me` | AuthController | Đăng nhập | AuthSecurityHttpServerTest, EmailVerificationHttpTest, RentalIntegrationTest | authResponseRace.test, profileReturnLink.test | verify-auth-storage, verify-auth-tabs, verify-browser | — |
| API-056 | POST | `/auth/register` | AuthController | Công khai | AuthSecurityHttpServerTest, EmailVerificationHttpTest, ItineraryStorageIntegrationTest, RentalIntegrationTest | — | verify-browser, verify-email-otp, verify-itinerary, verify-qr-deposit (+1) | — |
| API-057 | GET | `/bookings` | BookingController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, ContractContentHttpTest (+19) | BookingDeposit.test, ContractAcceptance.test, ContractDocument.test, LicensePhotos.test (+20) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c-zoom (+21) | — |
| API-058 | POST | `/bookings` | BookingController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, ContractContentHttpTest (+19) | BookingDeposit.test, ContractAcceptance.test, ContractDocument.test, LicensePhotos.test (+20) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c-zoom (+21) | — |
| API-059 | POST | `/bookings/quote` | BookingController | Đăng nhập | BranchClosureBookingTest, EmailVerificationHttpTest, LicensePhotoHttpTest, OperationalReportMySqlTest (+5) | bookingFormLifecycle.test, rentalPresentation.test | verify-admin-live, verify-ai-chat, verify-booking-deposit, verify-browser (+13) | — |
| API-060 | GET | `/bookings/{id}` | BookingController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, ContractContentHttpTest (+18) | ContractAcceptance.test, ContractDocument.test, LicensePhotos.test, NoShowForm.test (+17) | verify-admin-live, verify-ai-chat, verify-booking-deposit, verify-browser (+14) | — |
| API-061 | POST | `/bookings/{id}/actions` | RentalWorkflowController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, DepositHttpTest (+10) | incidentReport.test, rentalPresentation.test | verify-admin-live, verify-browser, verify-calendar-rental, verify-handover-groups (+8) | — |
| API-062 | GET | `/bookings/{id}/contract` | RentalWorkflowController | Đăng nhập | ContractAcceptanceHttpTest, ContractContentHttpTest, QrDemoHttpTest, RentalIntegrationTest (+1) | ContractAcceptance.test, ContractDocument.test, assistant.test, bookingProgress.test | verify-browser, verify-calendar-rental, verify-qr-deposit, verify-rental-guide (+2) | — |
| API-063 | POST | `/bookings/{id}/contract/accept` | RentalWorkflowController | Đăng nhập | ContractAcceptanceHttpTest | ContractAcceptance.test | verify-browser, verify-return-policy | — |
| API-064 | GET | `/bookings/{id}/deposit` | DepositController | Đăng nhập | ContractRentalBalanceFlowHttpTest, EmailVerificationHttpTest, QrDemoHttpTest, ReturnPolicyHttpTest (+1) | ContractAcceptance.test, NoShowForm.test, bookingQueue.test, qrReceiptLifecycle.test (+1) | verify-qr-deposit | — |
| API-065 | POST | `/bookings/{id}/deposit/approve` | DepositController | Đăng nhập | EndpointAuthorizationMatrixTest, RoleJourneyHttpTest | — | verify-booking-deposit, verify-qr-deposit, verify-return-policy | — |
| API-066 | GET | `/bookings/{id}/deposit/qr` | DepositController | Đăng nhập | EmailVerificationHttpTest, QrDemoHttpTest | userQrDeposit.test | verify-qr-deposit | — |
| API-067 | GET | `/bookings/{id}/deposit/qr-payload` | DepositController | Đăng nhập | EmailVerificationHttpTest, QrDemoHttpTest | userQrDeposit.test | verify-qr-deposit | — |
| API-068 | POST | `/bookings/{id}/deposit/report` | DepositController | Đăng nhập | EmailVerificationHttpTest, QrDemoHttpTest, ReturnPolicyHttpTest | userQrDeposit.test | verify-qr-deposit, verify-return-policy | — |
| API-069 | POST | `/bookings/{id}/deposit/session` | DepositController | Đăng nhập | EmailVerificationHttpTest | — | — | chưa có browser proof |
| API-070 | POST | `/bookings/{id}/deposit/verify` | DepositController | Đăng nhập | ContractRentalBalanceFlowHttpTest, QrDemoHttpTest, ReturnPolicyHttpTest, ReturnReceiptHttpTest | — | verify-qr-deposit, verify-return-policy | — |
| API-071 | GET | `/bookings/{id}/invoice` | RentalWorkflowController | Đăng nhập | RentalIntegrationTest | bookingProgress.test | verify-browser, verify-calendar-rental | — |
| API-072 | POST | `/bookings/{id}/license-photo-review` | BookingController | Đăng nhập | LicensePhotoHttpTest | LicensePhotos.test | verify-booking-deposit, verify-browser, verify-license-photos, verify-qr-deposit (+3) | — |
| API-073 | GET | `/bookings/{id}/license-photos/{side}` | BookingController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, ContractContentHttpTest (+14) | — | — | chưa có browser proof |
| API-074 | POST | `/bookings/{id}/no-show` | DepositController | Đăng nhập | NoShowWithoutDepositHttpTest, RentalBalanceRefundHttpTest | NoShowForm.test | verify-booking-deposit, verify-rent-refund-noshow | — |
| API-075 | POST | `/bookings/{id}/rental-balance` | BookingController | Đăng nhập | RentalBalanceHttpTest, RentalBalanceRefundHttpTest | RentalBalance.test | verify-rent-refund-noshow | — |
| API-076 | POST | `/bookings/{id}/rental-balance/refund` | BookingController | Đăng nhập | RentalBalanceRefundHttpTest | RentalBalance.test | verify-rent-refund-noshow | — |
| API-077 | POST | `/bookings/{id}/rental-balance/reverse` | BookingController | Đăng nhập | RentalBalanceHttpTest, RentalBalanceRefundHttpTest | RentalBalance.test | verify-rent-refund-noshow | — |
| API-078 | GET | `/bookings/{id}/return-preview` | BookingController | Đăng nhập | ReturnReceiptHttpTest, ReturnSettlementHttpTest | ReturnReceipt.test, bookingQueue.test | verify-return-late, verify-return-policy | — |
| API-079 | POST | `/bookings/{id}/return-settlements` | BookingController | Đăng nhập | ReturnSettlementHttpTest | ReturnSettlement.test | verify-return-late | — |
| API-080 | GET | `/bookings/{id}/review` | ReviewController | Đăng nhập | RentalIntegrationTest, ReviewHttpIntegrationTest | ContractAcceptance.test, NoShowForm.test, RentalBalance.test, bookingQueue.test (+2) | — | chưa có browser proof |
| API-081 | GET | `/branch-routes` | BranchController | Công khai | BackendRegressionTest, RentalIntegrationTest, RouteVersionGuardTest | bookingFormLifecycle.test, branchStatus.test, rentalPresentation.test, vehicleSearch.test | verify-admin-live, verify-admin-p01-p04-review | — |
| API-082 | GET | `/branches` | BranchController | Công khai | AccountAssignmentHttpServerTest, BranchStatusHttpServerTest | ContractAcceptance.test, NoShowForm.test, RentalBalance.test, ScheduleWarnings.test (+12) | verify-admin-c, verify-admin-live, verify-admin-p01-p04-review, verify-admin-reference-delete (+2) | — |
| API-083 | GET | `/health` | HealthController | Công khai | ItineraryPreviewHttpIntegrationTest | — | — | — |
| API-084 | GET | `/incidents` | IncidentController | Đăng nhập | IncidentReportHttpServerTest, IncidentReportIntegrationTest, RentalIntegrationTest | bookingQueue.test, incidentReport.test, reviewState.test | verify-browser | — |
| API-085 | POST | `/incidents` | IncidentController | Đăng nhập | IncidentReportHttpServerTest, IncidentReportIntegrationTest, RentalIntegrationTest | bookingQueue.test, incidentReport.test, reviewState.test | verify-browser | — |
| API-086 | POST | `/incidents/{id}/actions` | IncidentController | Đăng nhập | BranchClosureBookingTest, BusinessCancellationHttpTest, ContractAcceptanceHttpTest, DepositHttpTest (+10) | incidentReport.test, rentalPresentation.test | verify-admin-live, verify-browser, verify-calendar-rental, verify-handover-groups (+8) | — |
| API-087 | GET | `/incidents/{id}/events` | IncidentController | Đăng nhập | IncidentReportHttpServerTest, IncidentReportIntegrationTest, RentalIntegrationTest | incidentReport.test | — | chưa có browser proof |
| API-088 | GET | `/itineraries` | CustomerItineraryController | Đăng nhập | AiEvaluationFixtureTest, AiLiveSmokeIT, EmailVerificationHttpTest, ItineraryLivePreviewIT (+2) | itineraries.test, itineraryPlannerLifecycle.test | verify-email-otp, verify-itinerary | — |
| API-089 | POST | `/itineraries` | CustomerItineraryController | Đăng nhập | AiEvaluationFixtureTest, AiLiveSmokeIT, EmailVerificationHttpTest, ItineraryLivePreviewIT (+2) | itineraries.test, itineraryPlannerLifecycle.test | verify-email-otp, verify-itinerary | — |
| API-090 | GET | `/itineraries/{id}` | CustomerItineraryController | Đăng nhập | AiEvaluationFixtureTest, AiLiveSmokeIT, EmailVerificationHttpTest, ItineraryLivePreviewIT (+2) | itineraries.test, itineraryPlannerLifecycle.test | verify-itinerary | — |
| API-091 | GET | `/me/branches` | BranchController | Đăng nhập | AccountAssignmentHttpServerTest | ContractAcceptance.test, NoShowForm.test, RentalBalance.test, ScheduleWarnings.test (+5) | — | chưa có browser proof |
| API-092 | GET | `/me/license` | UserController | Đăng nhập | LicensePhotoHttpTest, RentalIntegrationTest | LicensePhotos.test, authUiReview.test, bookingFormLifecycle.test, profileReturnLink.test (+1) | verify-admin-live, verify-ai-chat, verify-booking-deposit, verify-browser (+7) | — |
| API-093 | PUT | `/me/license` | UserController | Đăng nhập | LicensePhotoHttpTest, RentalIntegrationTest | LicensePhotos.test, authUiReview.test, bookingFormLifecycle.test, profileReturnLink.test (+1) | verify-admin-live, verify-ai-chat, verify-booking-deposit, verify-browser (+7) | — |
| API-094 | PUT | `/me/license/photos` | LicensePhotoController | Đăng nhập | LicensePhotoHttpTest | LicensePhotos.test | verify-booking-deposit, verify-browser, verify-email-otp, verify-license-photos (+5) | — |
| API-095 | GET | `/me/license/photos/{side}` | LicensePhotoController | Đăng nhập | LicensePhotoHttpTest | — | verify-license-photos | — |
| API-096 | PUT | `/me/password` | UserController | Đăng nhập | AuthSecurityHttpServerTest | authUiReview.test | verify-browser | — |
| API-097 | PUT | `/me/profile` | UserController | Đăng nhập | AuthSecurityHttpServerTest | authUiReview.test | verify-browser | — |
| API-098 | GET | `/payments/vnpay/ipn` | DepositController | Công khai | DepositHttpTest | — | verify-booking-deposit | — |
| API-099 | POST | `/reviews` | ReviewController | Đăng nhập | RentalIntegrationTest, ReviewHttpIntegrationTest | reviewState.test, roles.test, vehicleAmenity.test, vehicleCompare.test (+1) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c (+1) | — |
| API-100 | GET | `/vehicles` | VehicleController | Công khai | BackendRegressionTest, ContractAcceptanceRaceTest, EmailVerificationHttpTest, RentalIntegrationTest (+6) | adminVisual.test, assistant.test, assistantWidget.test, authUiReview.test (+12) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c (+22) | — |
| API-101 | GET | `/vehicles/catalog` | VehicleController | Công khai | VehicleCatalogHttpServerTest | adminVisual.test, assistantWidget.test, rentalPresentation.test, reviewState.test (+4) | verify-admin-live, verify-admin-reference-delete, verify-browser, verify-catalog-ui | — |
| API-102 | GET | `/vehicles/search` | VehicleSearchController | Công khai | VehicleSearchTest | vehicleCompare.test, vehicleSearch.test | verify-calendar-rental, verify-desktop-ux, verify-vehicle-list-layout, verify-vehicle-search-form | — |
| API-103 | GET | `/vehicles/{id}` | VehicleController | Công khai | BackendRegressionTest, ContractAcceptanceRaceTest, EmailVerificationHttpTest, RentalIntegrationTest (+6) | adminVisual.test, assistant.test, assistantWidget.test, catalogAssets.test (+8) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-live (+15) | — |
| API-104 | PATCH | `/vehicles/{id}/operation` | VehicleController | Đăng nhập | BackendRegressionTest, RentalIntegrationTest | — | — | chưa có browser proof |
| API-105 | GET | `/vehicles/{id}/reviews` | ReviewController | Công khai | RentalIntegrationTest, ReviewHttpIntegrationTest | reviewState.test, roles.test, vehicleAmenity.test, vehicleCompare.test (+1) | map-reviews-booking-vehicle, moderate-desktop-reviews, test-moderate-desktop-reviews, verify-admin-c (+1) | — |

"Browser proof" chỉ tính script chạy qua runner c14-core trên backend + MySQL thật. Endpoint chỉ dành cho hạ tầng (`/health`) và callback cổng thanh toán (`/payments/vnpay/ipn`, xác thực bằng chữ ký chứ không theo vai trò) được kiểm ở trục riêng.

## 5. Khoảng trống đã xác nhận bằng đọc code

Bốn endpoint trước đây chưa có test HTTP (`POST /bookings/{id}/deposit/approve`, `/admin/payments/{id}/reconcile`, `/admin/refunds/{id}/reconcile`, `/admin/refunds/{id}/decide-manual`) nay có ca trong `EndpointAuthorizationMatrixTest`; `deposit/approve` còn được gọi trong `RoleJourneyHttpTest`. Hai endpoint đối soát VNPAY chỉ chứng minh ADMIN tới được service và nhận 409 khi sandbox chưa cấu hình; đối soát với cổng thật nằm ngoài phạm vi.

Điểm cần điều tra (chưa kết luận là lỗi): `SecurityConfig` cho CORS các method GET/POST/PUT/PATCH/OPTIONS, không có DELETE, trong khi có ba endpoint DELETE của ADMIN. Khi frontend gọi qua proxy cùng origin thì CORS không áp dụng; chỉ ảnh hưởng nếu triển khai khác origin. Cần một ca preflight để phân định.

## 6. Hồ sơ chạy kiểm thử

| Hồ sơ | Gồm | Bắt buộc khi nghiệm thu |
|---|---|---|
| core | Backend `verify` (H2), frontend test/lint/build api + demo, MySQL native các suite không live và không routing, mọi browser proof xác định | Có |
| qr-return-balance | MySQL native các suite tiền, browser proof cọc QR, trả xe theo chính sách/trả muộn, tiền thuê còn lại và no-show (mỗi proof có chế độ runner riêng) | Có |
| routing | Tuyến đường với OSRM fixture đã đăng ký, hành trình xếp thứ tự bằng backend search | Không (opt-in, chạy với `--live`); không chạy thì ghi NOT RUN, không tính đạt |

Lớp AI xác định (quyền, quota, flag tắt, lỗi provider, không bịa dữ liệu) thuộc hồ sơ core. SMTP thật và cổng thanh toán thật nằm ngoài phạm vi; chế độ dev-log và QR sandbox không chứng minh hai phần này.

Phân loại 66 script browser `.cjs` (proof chạy được trên runner hiện hành, proof cần nhà cung cấp, helper, runner lịch sử, script vận hành) và profile `ts1-browser-proofs`: xem [browser-proofs.md](browser-proofs.md).

## 7. Quyết định phạm vi

Đã chốt (27/11/2026): không kiểm thử giao diện di động (375×812). Mọi browser proof chạy ở desktop; kết quả không được dùng để khẳng định giao diện di động đạt.

Đã chốt (28/11/2026): hồ sơ `routing` là opt-in, không bắt buộc khi nghiệm thu, vì cần OSRM fixture đã đăng ký và graph cục bộ (hồ sơ `live-ai` dùng Qwen cục bộ đã gỡ ngày 05/12/2026). Khi các dịch vụ này có sẵn thì chạy với `--live`; khi không chạy, kết quả ghi NOT RUN và không được dùng để khẳng định lớp live đạt.

Còn mở:

1. Cách xử lý script browser lịch sử không còn khớp giao diện: đánh dấu legacy (giữ file) hay sửa lại. Hiện các script chạy bằng runner lịch sử chỉ được ghi trong [browser-proofs.md](browser-proofs.md) mục 4, file giữ nguyên.
2. Danh sách test được phép bỏ qua (skip) theo tên phương thức và lý do. Đã chốt phần MySQL (27/11/2026): mỗi method được bỏ qua trên H2 phải chạy trên MySQL trong cùng hồ sơ hoặc có lý do ghi trong manifest; tranh chấp cập nhật tuyến chạy trong `core`, các probe tự bảo vệ của bộ test và báo cáo AI không chạy trong `core`.
