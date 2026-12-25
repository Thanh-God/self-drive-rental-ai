// Walks every page of the feature map as each role, and tries the doors each role must not open.
const { web, check, open, login, run } = require('./lib.cjs');
const PAGES = {
  guest: [['/', /Lên đèn, lên đường/], ['/vehicles', 'Danh sách xe'], ['/vehicles/v1', 'Toyota Vios'], ['/vehicles/compare', 'So sánh xe'], ['/rental-guide', 'Hướng dẫn thuê xe'], ['/login', 'Đăng nhập'], ['/forgot-password', 'Quên mật khẩu'], ['/register', 'Đăng ký tài khoản']],
  user: [['/user/bookings', 'Đơn thuê của tôi'], ['/user/bookings/new?vehicleId=v1', 'Chuyến đi của bạn'], ['/user/profile', 'Thông tin cá nhân'], ['/vehicles/favorites', 'Xe yêu thích'], ['/user/itineraries', 'Hành trình của tôi'], ['/ai/itinerary', 'Gợi ý lộ trình cho chuyến thuê']],
  dn: [['/staff/queue', 'Hàng đợi xử lý'], ['/staff/handover', 'Bàn giao xe'], ['/staff/return', 'Nhận trả xe'], ['/staff/fleet', 'Tình trạng đội xe']],
  admin: [['/admin', 'Tổng quan'], ['/admin/bookings', 'Tra cứu đơn thuê'], ['/admin/payments', /Cọc và hoàn tiền/], ['/admin/accounts', 'Quản lý tài khoản'], ['/admin/vehicles', 'Quản lý xe'], ['/admin/catalog', 'Danh mục xe'], ['/admin/branches', 'Chi nhánh & tuyến nhận/trả'], ['/admin/locations', 'Điểm du lịch'], ['/admin/reviews', 'Kiểm duyệt đánh giá']],
};
const CLOSED = { guest: ['/user/bookings', '/staff/queue', '/admin'], user: ['/staff/queue', '/admin'], dn: ['/admin', '/user/bookings'], admin: ['/staff/queue'] };

run('pages', async browser => {
  await Promise.all(Object.keys(PAGES).map(async who => {
    const page = await open(browser); if (who !== 'guest') await login(page, who);
    for (const [url, title] of PAGES[who]) {
      await page.goto(web + url); await page.getByRole('heading', { level: 1, name: title }).waitFor(); await page.waitForLoadState('networkidle');
      check(`${who} ${url}`, [await page.getByRole('button', { name: 'Thử tải lại' }).count(), page.problems.splice(0)], [0, []]);
    }
    for (const url of CLOSED[who]) {
      await page.goto(web + url); await page.waitForURL(u => /^\/(login|unauthorized)$/.test(u.pathname));
      check(`${who} bị chặn ở ${url}`, new URL(page.url()).pathname, who === 'guest' ? '/login' : '/unauthorized');
    }
  }));
});
