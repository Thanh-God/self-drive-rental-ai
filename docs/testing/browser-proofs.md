# Phân loại script browser (`.cjs`)

Bảng phân loại tĩnh 67 file `.cjs` được Git theo dõi (cập nhật 29/11/2026). Đây là mô tả cách chạy và phạm vi, không ghi kết quả đạt/không đạt; kết quả từng lượt chạy lưu ngoài Git. Xem [ma trận phủ](coverage-matrix.md).

Quy ước:
- **Runner hiện hành**: `scripts/coordination/c14-core/run-browser.py`, gọi qua `run-suite.py` (profile `core`, `ts1-browser-proofs`). Dùng pool fixture MySQL `kltn-c14-core-*` (cổng 33676), backend 8300, Vite 5300, mỗi proof một schema browser mới; chế độ bật bằng cờ của runner.
- **Runner lịch sử**: runner riêng của từng giai đoạn (fixture, cổng 529x/538x hoặc biến môi trường riêng). Theo AGENTS.md chỉ dùng để phát lại lịch sử, không mặc định tạo fixture mới; file được giữ nguyên.
- **Không chạy tự động**: script nhắm `127.0.0.1:8080`/`localhost:5173` (môi trường phát triển của người dùng, có thể là DB website) hoặc cần nhà cung cấp AI chạy thật.

## 1. Proof chạy được trên runner hiện hành (deterministic)

Giao diện di động (375×812) nằm ngoài phạm vi kiểm thử (đã chốt 27/11/2026); mọi proof chạy ở desktop.

| Script | Cờ runner | Phạm vi chính |
|---|---|---|
| `scripts/coordination/c14-core/verify-browser.cjs` | — | Luồng lõi khách/Staff/Admin trên API thật |
| `scripts/operations/verify-admin-live.cjs` | — | Màn hình Admin, lỗi đọc được tiêm có kiểm soát |
| `scripts/operations/verify-admin-reference-delete.cjs` | — | Xóa danh mục bị tham chiếu chặn |
| `scripts/operations/verify-vehicle-admin.cjs` | — | Quản lý xe |
| `scripts/operations/verify-email-otp.cjs` | — | Đăng ký, OTP, chặn chức năng khi chưa xác thực |
| `scripts/operations/verify-license-photos.cjs` | — | Ảnh GPLX hai mặt, Staff duyệt |
| `scripts/operations/verify-schedule-warnings.cjs` | — | Cảnh báo lịch xe |
| `scripts/operations/verify-branch-routes.cjs` | — | Chuyến một chiều dn↔hn, dn↔Huế, dn↔Hội An (Admin tạo chi nhánh/tuyến/Staff trên schema riêng): Staff chi nhánh nhận xác nhận/giao, Staff chi nhánh trả nhận/hoàn tất, xe chuyển sang chi nhánh trả, hóa đơn có phí tuyến; tuyến chưa cấu hình/đã tắt, xe không ở chi nhánh nhận, Staff sai chi nhánh bị từ chối không ghi dữ liệu |
| `scripts/operations/verify-booking-deposit.cjs` | `--synthetic-deposit` | Cọc thanh toán mô phỏng |
| `scripts/operations/verify-qr-deposit.cjs` | `--qr-manual` | Cọc chuyển khoản QR, xác minh, hoàn; không còn chữ demo |
| `scripts/operations/verify-return-policy.cjs` | `--qr-manual --return-policy` | Chính sách nhận trả cùng chi nhánh |
| `scripts/operations/verify-return-late.cjs` | `--qr-manual --return-policy` | Trả muộn, thu khoản vượt hạn |
| `scripts/operations/verify-rent-refund-noshow.cjs` | `--rental-balance` | Tiền thuê còn lại, hoàn, no-show |
| `scripts/operations/verify-role-routes.cjs` | — | Route từng vai trò (desktop 1440×1000): guard chéo vai trò, deep link qua đăng nhập, đơn của khách khác/chi nhánh khác không lộ, đăng xuất + Back, token bị thu hồi/hỏng, đổi tài khoản |

## 2. Proof trên runner hiện hành nhưng cần nhà cung cấp hoặc chế độ chưa có

| Script | Cần | Ghi chú |
|---|---|---|
| `scripts/operations/verify-ai-chat.cjs`, `verify-ai-chat-session.cjs` | `--ai-chat`, Qwen cục bộ | Profile `live-ai`, chỉ chạy với `--live` (opt-in, không bắt buộc) |
| `scripts/operations/verify-itinerary.cjs` | OSRM, thứ tự do backend tính, khối Giải thích (qua `run-routing-proof.py`) | Profile `routing`, chỉ chạy với `--live`; thêm `--gemini-key-env-file` để backend của proof này có khóa Gemini (chỉ dòng `GEMINI_API_KEY` được đọc), không có thì khối hiện giải thích mẫu |
| `scripts/operations/verify-qwen-assistant.cjs` | Qwen cục bộ | Runner chưa có cờ cho proof này |
| `scripts/operations/verify-ai3-locations.cjs` | OSRM | Profile `routing`, chỉ chạy với `--live` |
| `scripts/coordination/ai4/verify-live.cjs` | Ollama + OSRM, runner ai4 | Live |

## 3. Helper và kiểm thử đơn vị (chạy bằng `node`, không cần dịch vụ)

| Script | Vai trò |
|---|---|
| `scripts/coordination/c6-browser-negatives/evidence-contract.cjs` | Helper hợp đồng bằng chứng; kiểm bởi `test-evidence-contract.cjs` |
| `scripts/coordination/c7-incident-report-browser/browser-controls.cjs` | Helper điều khiển; kiểm bởi `browser-controls.test.cjs` |
| `scripts/coordination/c8-account-assignment-browser/browser-controls.cjs` | Helper của proof c8b |
| `scripts/coordination/c14-core/verify-catalog.cjs` | Proof phụ catalog (ghi `catalog-assertions.json`), không có bước runner riêng |
| `scripts/operations/test-moderate-desktop-reviews.cjs` | Kiểm thử đơn vị cho script kiểm duyệt review |
| `scripts/operations/verify-admin-p01-p04-review.cjs` | Hồi quy thành phần Admin (tuyến, lưu xe hai lần) trên jsdom; `node … .runtime/<thư mục mới>` |

## 4. Runner lịch sử

| Nhóm | Script | Runner |
|---|---|---|
| C6 | `c6-browser-negatives/verify-browser-negatives.cjs`, `c6-checkpoint-b/verify-c6-smoke.cjs` | `runner.ps1`, `run-checkpoint-b.ps1` |
| C7 | `c7-incident-report-browser/verify-c7b-browser.cjs`, `verify-c7c-chain.cjs` | `run-c7b-browser.ps1` |
| C8–C10 | `c8-account-assignment-browser/verify-c8b-browser.cjs`, `c9-vehicle-catalog/verify-c9-browser.cjs`, `c10a-ui-browser/verify-c10a-browser.cjs`, `c10b-ui-browser/verify-c10b-browser.cjs` | `run-c8b-browser.ps1`, `run-c9-browser.ps1`, `run-c10a-browser.ps1` |
| C11–C13, giao diện | `c11-final-browser`, `c11-location`, `c12-dashboard`, `c13-profile`, `c13-sessions`, `auth-ui-review`, `logout-register`, `password-feedback`, `profile-timeout`, `urban-brandbar` (`verify-browser.cjs`) | `run-browser.py` riêng của từng thư mục (cổng 5297–5299) |
| OTO (`rehearse_trip_search.py`, cổng 5382) | `verify-oto2-browser`, `verify-vehicle-search-form`, `verify-vehicle-compare`, `verify-vehicle-favorites`, `verify-vehicle-list-layout`, `verify-rental-guide`, `verify-rental-presentation`, `verify-ui-readability`, `verify-auth-storage`, `verify-auth-tabs`, `verify-calendar-rental`, `verify-handover-groups`, `verify-staff-queue` | `scripts/operations/rehearse_trip_search.py` (dùng fixture c14-core đã dừng) |
| Trợ lý dạng form (AI2) | `scripts/operations/verify-ai-assistant.cjs` | Không còn runner phù hợp: giao diện form gợi ý xe trong hộp Trợ lý đã được thay bằng chat (`AssistantChat`); API gợi ý được `RecommendationHttpTest` phủ |
| OTO catalog (cổng 5381/5315) | `verify-oto1-browser.cjs`, `verify-catalog-ui.cjs` | `rehearse_catalog.py`, hướng dẫn `CATALOG-IMPORT.md` |

## 5. Script vận hành/thủ công (không chạy tự động)

| Script | Lý do |
|---|---|
| `scripts/operations/map-reviews-booking-vehicle.cjs`, `moderate-desktop-reviews.cjs` | Thao tác dữ liệu qua API 8080 với mật khẩu Admin; chỉ chạy khi người dùng yêu cầu cụ thể |
| `scripts/operations/verify-admin-c.cjs`, `verify-admin-c-zoom.cjs`, `verify-desktop-ux.cjs` | Kiểm tra giao diện trên môi trường phát triển 5173/8080 của người dùng |
