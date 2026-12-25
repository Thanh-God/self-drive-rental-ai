---
version: alpha
name: Chạng vạng
description: Giao diện KDrive. Xe đậu lúc trời vừa tối, đèn pha là thứ sáng nhất trên màn hình.
colors:
  night: "#17232e"
  dusk: "#22333f"
  steel: "#8fa5b3"
  sky: "#dfe6e8"
  lamp: "#ffe3a3"
  lamp-hover: "#fff0cc"
  white: "#ffffff"
  muted-on-night: "#b9c7cf"
  muted-on-day: "#42545f"
  line-on-night: "#3c505e"
  line-on-day: "#b4c2c9"
  control-on-day: "#5f7686"
  error-on-night: "#ffb9ae"
  error-on-day: "#a3182b"
typography:
  display:
    fontFamily: Archivo
    fontSize: 92px
    fontWeight: 600
    lineHeight: 1.06
    letterSpacing: -0.025em
    fontVariation: '"wdth" 125'
  section:
    fontFamily: Archivo
    fontSize: 52px
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: -0.025em
    fontVariation: '"wdth" 125'
  body:
    fontFamily: Archivo
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.55
  control:
    fontFamily: Archivo
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.25
  small:
    fontFamily: Archivo
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
rounded:
  photo: 8px
  control: 6px
  panel: 10px
spacing:
  gutter: 20px
  control-gap: 12px
  field-gap: 16px
  section: 88px
motion:
  lamp:
    duration: 1600ms
    timingFunction: cubic-bezier(.2,.7,.2,1)
  press:
    duration: 150ms
    timingFunction: cubic-bezier(.2,.7,.2,1)
components:
  button-night:
    backgroundColor: "{colors.lamp}"
    textColor: "{colors.night}"
    rounded: "{rounded.control}"
    height: 48px
  button-day:
    backgroundColor: "{colors.night}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    height: 48px
  form-panel:
    backgroundColor: "{colors.sky}"
    textColor: "{colors.night}"
    rounded: "{rounded.panel}"
---

# Chạng vạng

## Overview

KDrive cho thuê xe tự lái. Người xem cần nhìn rõ chiếc xe, biết giá, rồi chọn ngày và chi nhánh. Vì vậy ảnh xe chiếm
chỗ lớn nhất, nền tối và yên, chỉ có một màu sáng là màu đèn pha.

Có hai bề mặt, chọn bằng class và không trộn trong cùng một khối:

- **Đêm (`.night`)** cho lúc xem xe: trang chủ, danh sách xe, chi tiết xe, đăng nhập, đăng ký, thanh trên, chân trang.
- **Ngày (`.day`, mặc định trong `.urban-shell`)** cho lúc điền và đọc giấy tờ: biểu mẫu đặt chuyến, đơn thuê, hồ sơ.

## Colors

- **Lamp** chỉ dành cho việc chính trên nền đêm: nút chính, giá, mục đang chọn. Một màn hình có nhiều nút giống nhau
  (thẻ xe trong danh sách) thì dùng viền lamp, không tô kín.
- Trên nền ngày, nút chính là **night** chữ trắng. Không đặt chữ hay nút lamp trên nền sáng vì không đủ tương phản.
- Thành phần chỉ đọc biến `--c-*`, không ghi thẳng mã màu, để dùng được trên cả hai bề mặt.
- Chữ thường từ 4,5:1, viền ô nhập từ 3:1. `customerRedesign.test.js` tính lại các cặp màu này.

## Typography

Một họ chữ là Archivo, phục vụ từ `frontend/public/fonts/archivo` (giấy phép OFL kèm theo). Tiêu đề dùng bề ngang rộng
125% để khác hẳn chữ thường. Không có chữ nhỏ hơn 14px. Ô nhập luôn từ 16px để điện thoại không tự phóng to trang.

## Layout

Nội dung rộng tối đa 1240px, lề 20px. Ảnh mở đầu trải hết chiều ngang và nằm dưới thanh trên. Dữ liệu dạng bảng dùng
hàng có đường kẻ, không bọc từng dòng vào thẻ. Dưới 860px chuyển về một cột; trên trang xe, khung đặt chuyến lên trước.

Trang làm việc của khách (đơn thuê, hồ sơ, lịch trình) dùng nền sáng. Trang một đơn mở đầu bằng dải tối `trip-ticket`:
ảnh xe, tình trạng, việc cần làm, hai đầu chuyến đi. Bên dưới, cột rộng xếp việc đang đến hạn lên trước, cột hẹp giữ tiền
và giấy tờ. Bảng tiền dùng `receipt`: dòng tổng có vạch đậm và chữ to nhất. Thông báo không có nội dung thu về một dòng.
Khu nhân viên (`workspace`) dùng cùng nền sáng trong khung tối, chữ và khoảng cách gọn hơn, nút và ô nhập tối thiểu 44px.
Danh sách đơn là hàng nhiều cột `work-row`. Trang một đơn mở bằng `work-head` (khách, ngày, nơi, tiền), rồi việc đang đến
hạn. Trên điện thoại, bốn mục làm việc nằm trên một hàng dưới thanh trên.

Khu quản trị (`admin-shell workspace`) dùng cùng khung. Chỉ thanh bên và vùng làm việc cuộn, trang không cuộn. Trên điện
thoại, chín mục nằm sau một nút ghi tên mục đang mở; bảng đơn thuê chuyển thành từng khối. Nút xóa, khóa là nút viền đỏ;
chỉ nút xác nhận trong hộp thoại mới tô đỏ đặc.

Nhãn trạng thái là ô vuông nhỏ theo tông màu; bỏ nhãn khi dòng chữ bên cạnh đã nói cùng điều đó.

## Elevation & Depth

Phân lớp bằng độ sáng của nền, không dùng bóng. Chỉ trình đơn nổi mới có bóng.

## Motion

Mọi hiệu ứng đều là ánh đèn hoặc cho thấy điều vừa thay đổi. Không thêm hiệu ứng chỉ để trang trí.

- **Ánh đèn:** ảnh mở đầu sáng dần như bật đèn pha. Lần đầu thấy dải xe ở trang chủ, đèn quét qua từng xe. Ảnh xe hơi tối
  và sáng lên khi trỏ vào.
- **Điểm nhấn:** ảnh xe phóng liền từ thẻ xe sang trang xe (0,32 giây). Các trang khách khác hiện chồng lên trang cũ (0,22
  giây). Đổi bộ lọc hoặc thẻ trong cùng trang thì không chuyển trang.
- **Khi thao tác:** hộp thoại trượt lên, câu trả lời mở ra, giá mới và báo giá hiện lên (0,2 đến 0,25 giây). Nút lún nhẹ khi
  nhấn. Bước hiện tại của đơn chạy đầy vạch.
- **Khi cuộn:** chỉ bảng giá và bốn bước ở trang chủ, mờ từ 40% nên luôn đọc được.

Chỉ đổi độ mờ, độ sáng và vị trí; không dùng thư viện. Trang nhân viên và quản trị không có hiệu ứng chuyển trang. Tất cả
tắt khi máy bật chế độ giảm chuyển động, kể cả `::view-transition-*`.

Khung chờ tải có hình dạng của nội dung sắp hiện (thẻ xe, đơn thuê, chi tiết đơn).

## Do's and Don'ts

- Ghi rõ ảnh xe là ảnh minh họa và ghi nguồn ảnh lớn.
- Chỉ hiện số liệu lấy từ hệ thống. Không thêm đánh giá, giải thưởng hay số khách.
- Mỗi trạng thái đang tải, trống và lỗi đều nói bước tiếp theo.
- Không đặt nhãn nhỏ phía trên tiêu đề, không nối thông số bằng dấu chấm giữa dòng, không đánh số khi nội dung không
  phải các bước.
- Không dùng ký tự hoặc emoji thay biểu tượng; dùng `lucide-react`.
