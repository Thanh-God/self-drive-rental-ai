// Every page of the feature map with its title, per role. A new page gets a line here; the flows pages and quality then open it.
const PAGES = {
  guest: [['/', /Lên đèn, lên đường/], ['/vehicles', 'Danh sách xe'], ['/vehicles/v1', 'Toyota Vios'], ['/vehicles/compare', 'So sánh xe'], ['/rental-guide', 'Hướng dẫn thuê xe'], ['/login', 'Đăng nhập'], ['/forgot-password', 'Quên mật khẩu'], ['/register', 'Đăng ký tài khoản']],
  user: [['/user/bookings', 'Đơn thuê của tôi'], ['/user/bookings/new?vehicleId=v1', 'Chuyến đi của bạn'], ['/user/profile', 'Thông tin cá nhân'], ['/vehicles/favorites', 'Xe yêu thích'], ['/user/itineraries', 'Hành trình của tôi'], ['/ai/itinerary', 'Gợi ý lộ trình cho chuyến thuê']],
  dn: [['/staff/queue', 'Hàng đợi xử lý'], ['/staff/handover', 'Bàn giao xe'], ['/staff/return', 'Nhận trả xe'], ['/staff/fleet', 'Tình trạng đội xe']],
  admin: [['/admin', 'Tổng quan'], ['/admin/bookings', 'Tra cứu đơn thuê'], ['/admin/payments', /Cọc và hoàn tiền/], ['/admin/accounts', 'Quản lý tài khoản'], ['/admin/vehicles', 'Quản lý xe'], ['/admin/catalog', 'Danh mục xe'], ['/admin/branches', 'Chi nhánh & tuyến nhận/trả'], ['/admin/locations', 'Điểm du lịch'], ['/admin/reviews', 'Kiểm duyệt đánh giá']],
};
module.exports = PAGES;
