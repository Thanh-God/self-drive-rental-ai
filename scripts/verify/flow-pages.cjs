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

  // Motion. Every other check runs with less motion, so this is the only place where a page change is seen moving.
  const PHONE = { viewport: { width: 390, height: 844 } };
  const openCar = async (page, back) => {
    await page.goto(`${web}/vehicles`); const link = page.locator('.vehicle-card h2 a').first(); await link.waitFor();
    await page.evaluate(() => {
      window.seen = null; const start = document.startViewTransition;
      document.startViewTransition = function (update) { const t = start.call(this, update); t.ready.then(() => { window.seen = document.getAnimations().map(a => `${a.effect.pseudoElement} ${a.animationName}`).join(); }, () => {}); return t; };
    });
    const name = await link.innerText(); await page.evaluate(() => scrollTo(0, 400)); await link.click();
    await page.getByRole('heading', { level: 1, name }).waitFor(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
    const seen = await page.evaluate(() => window.seen) || '';
    const result = [/view-transition-group\(car-/.test(seen), /page-in/.test(seen), await page.evaluate(() => scrollY)];
    if (back) { await page.goBack(); await page.locator('.vehicle-card').first().waitFor(); }
    return result;
  };
  const moving = await open(browser, null, { ...PHONE, reducedMotion: 'no-preference' }), still = await open(browser, null, PHONE);
  check('ảnh xe nối từ thẻ sang trang xe, trang mới ở đầu trang', await openCar(moving, true), [true, true, 0]);
  check('giảm chuyển động thì không có hiệu ứng', await openCar(still, true), [false, false, 0]);
  await moving.goto(web); await moving.locator('.film-strip').scrollIntoViewIfNeeded(); await moving.locator('.how li').last().scrollIntoViewIfNeeded(); await moving.waitForTimeout(300);
  check('trang chủ không tràn ngang, bước cuối hiện rõ', await moving.evaluate(() => [document.documentElement.scrollWidth - innerWidth, getComputedStyle([...document.querySelectorAll('.how li')].at(-1)).opacity]), [0, '1']);
  check('không lỗi script khi có hiệu ứng', [moving.problems, still.problems], [[], []]);

  // A dialog on a phone sits on the bottom edge.
  const admin = await open(browser, null, PHONE); await login(admin, 'admin'); await admin.goto(`${web}/admin/catalog`);
  await admin.getByRole('button', { name: /^Xóa / }).first().click(); const dialog = admin.getByRole('dialog'); await dialog.waitFor();
  const box = await dialog.boundingBox(); check('hộp thoại sát mép dưới điện thoại', Math.round(box.y + box.height), 844);
  await dialog.getByRole('button', { name: 'Hủy' }).click(); await dialog.waitFor({ state: 'detached' });
});
