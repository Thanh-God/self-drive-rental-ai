// Core rental flow, clicked through the real screens: licence -> booking -> approval -> contract -> rent -> handover ->
// extension -> return -> completion -> invoice. The API is used only to read back what the screens claim.
const { web, check, day, vn, dong, call, tokenOf, open, login, run, shot } = require('./lib.cjs');
const DAILY = 650000, CAR = 'v1'; // Toyota Vios of the sample data

run('core', async browser => {
  const user = await open(browser), staff = await open(browser);
  await login(user, 'user'); await login(staff, 'dn');
  const [userToken, staffToken, otherStaff, admin] = await Promise.all(['user', 'dn', 'hn', 'admin'].map(tokenOf));
  const booking = async () => (await call(userToken, `/bookings/${id}`)).body.booking;
  const free = async (from, to) => (await call(null, `/vehicles/search?pickupDate=${from}&returnDate=${to}&pickupBranchId=dn&returnBranchId=dn`)).body.items.some(x => x.vehicle.id === CAR);
  const actOn = async next => {
    await staff.getByLabel('Chuyển trạng thái').selectOption(next);
    return staff.locator('form').filter({ has: staff.getByLabel('Chuyển trạng thái') });
  };
  let id;

  // 1. The customer declares a licence and its two photos.
  await user.goto(`${web}/user/profile?tab=license`);
  await user.locator('[name=scheme]').selectOption('VN_2025'); await user.locator('[name=licenseClass]').selectOption('B');
  await user.locator('[name=licenseNumber]').fill('SYNTHETIC-NOT-REAL'); await user.locator('[name=expiresOn]').fill('2035-12-31');
  await user.getByRole('button', { name: 'Lưu thông tin GPLX' }).click();
  const photos = user.getByRole('region', { name: 'Ảnh GPLX' }), blank = await user.screenshot({ clip: { x: 0, y: 0, width: 320, height: 200 } });
  await photos.locator('[name=front]').waitFor();
  for (const side of ['front', 'back']) await photos.locator(`[name=${side}]`).setInputFiles({ name: `${side}.png`, mimeType: 'image/png', buffer: blank });
  await photos.getByRole('button', { name: 'Lưu hai mặt ảnh GPLX' }).click();
  await photos.getByRole('button', { name: 'Xem hai mặt GPLX' }).waitFor();

  // 2. Quote and request: today, two days.
  check('xe rảnh trước khi đặt', await free(day(1), day(3)), true);
  await user.goto(`${web}/vehicles/${CAR}`); await user.getByRole('link', { name: 'Kiểm tra giá & lịch' }).or(user.getByRole('button', { name: 'Kiểm tra giá & lịch' })).click();
  const trip = user.getByRole('form', { name: 'Chuyến đi thuê xe' });
  await trip.getByLabel('Ngày nhận').fill(day(0)); await trip.getByLabel('Ngày trả').fill(day(2));
  await trip.getByLabel('Chi nhánh nhận xe').selectOption('dn'); await trip.getByLabel('Chi nhánh trả xe').selectOption('dn');
  await trip.getByRole('button', { name: 'Kiểm tra lịch & báo giá' }).click();
  const quote = user.getByRole('region', { name: 'Báo giá chuyến đi' });
  check('báo giá 2 ngày đúng tiền', (await quote.innerText()).includes(dong(2 * DAILY)), true);
  for (const box of await quote.getByRole('checkbox').all()) await box.check();
  await quote.getByRole('button', { name: 'Gửi yêu cầu thuê' }).click();
  await user.waitForURL(url => /\/user\/bookings\/(?!new)[^/]+$/.test(url.pathname)); id = new URL(user.url()).pathname.split('/').pop();
  check('đơn mới chờ xác nhận', (await booking()).status, 'PENDING'); check('xe đã được giữ lịch', await free(day(1), day(3)), false);
  check('chi nhánh khác và người lạ không xem được đơn', [(await call(otherStaff, `/bookings/${id}`)).status >= 403, (await call(null, `/bookings/${id}`)).status], [true, 401]);

  // 3. Staff checks the photos, then confirms; the contract appears.
  await staff.goto(`${web}/staff/bookings/${id}`); await staff.getByText('Giao–nhận & GPLX', { exact: true }).click();
  const review = staff.getByRole('region', { name: 'Ảnh GPLX' });
  await review.getByLabel('Kết quả kiểm tra').selectOption('APPROVED'); await review.getByLabel('Nhận xét kiểm tra').fill('Ảnh mẫu');
  await review.getByRole('button', { name: 'Lưu kiểm tra hồ sơ' }).click(); await staff.waitForLoadState('networkidle');
  let form = await actOn('CONFIRMED'); await form.getByRole('button', { name: 'Xác nhận đơn thuê' }).click();
  await staff.locator('select option[value=IN_PROGRESS]').waitFor({ state: 'attached' });
  check('đơn đã xác nhận', (await booking()).status, 'CONFIRMED');

  // 4. No handover before the contract is accepted and the rent recorded.
  form = await actOn('IN_PROGRESS');
  check('chưa đồng ý hợp đồng, chưa thu tiền thì nút giao xe khóa', await form.locator('button.btn').isDisabled(), true);
  await user.goto(`${web}/user/bookings/${id}/contract`); const accept = user.getByRole('form', { name: 'Đồng ý hợp đồng' });
  await accept.getByRole('checkbox').check(); await accept.getByRole('button', { name: 'Đồng ý' }).click(); await user.getByTestId('contract-accepted').waitFor();
  await staff.reload(); await staff.getByText('Thanh toán', { exact: true }).click();
  const rent = staff.getByRole('form', { name: 'Ghi nhận phần tiền thuê còn lại' });
  await rent.getByRole('checkbox').check(); await rent.getByRole('button', { name: 'Ghi nhận đã thu' }).click(); await rent.waitFor({ state: 'detached' });
  check('đã ghi nhận tiền thuê', (await booking()).rentalBalance.status, 'RECORDED');
  form = await actOn('IN_PROGRESS'); await form.getByLabel('Tình trạng xe').fill('Xe sạch'); await form.getByLabel('Mức nhiên liệu').selectOption('6');
  await form.getByLabel('Số km').fill('12000'); await form.getByRole('checkbox').check(); await form.getByRole('button', { name: 'Bàn giao xe' }).click();
  await staff.getByRole('form', { name: 'Ghi nhận trả xe' }).waitFor(); check('đang thuê', (await booking()).status, 'IN_PROGRESS');

  // 5. Extension by one day: only the recorded money moves the return day.
  await user.goto(`${web}/user/bookings/${id}`); const more = page => page.getByRole('region', { name: 'Gia hạn thuê' });
  await more(user).getByRole('textbox', { name: 'Ngày trả mới' }).fill(vn(day(3))); await more(user).getByRole('button', { name: 'Xem giá gia hạn' }).click();
  await more(user).getByRole('checkbox').check(); await more(user).getByRole('button', { name: 'Gửi yêu cầu gia hạn' }).click();
  await more(user).getByRole('heading', { name: /Chờ chi nhánh trả duyệt/ }).waitFor();
  await staff.reload(); await more(staff).getByRole('button', { name: 'Duyệt gia hạn' }).click();
  const pay = staff.getByRole('form', { name: 'Ghi nhận tiền gia hạn' }); await pay.waitFor();
  check('duyệt xong ngày trả chưa đổi', (await booking()).endAt.slice(0, 10), day(2));
  await pay.getByRole('checkbox').check(); await pay.getByRole('button', { name: 'Ghi nhận và gia hạn' }).click(); await more(staff).getByRole('heading', { name: /Đã gia hạn/ }).waitFor();
  let now = await booking(); check('gia hạn đổi ngày trả và tổng tiền', [now.endAt.slice(0, 10), now.rentalDays, now.total], [day(3), 3, 3 * DAILY]);

  // 6. Return, completion, invoice.
  const back = staff.getByRole('form', { name: 'Ghi nhận trả xe' });
  await back.getByLabel('Tình trạng xe').fill('Xe bình thường'); await back.getByLabel('Mức nhiên liệu').selectOption('6'); await back.getByLabel('Số km').fill('12150');
  await back.getByRole('button', { name: 'Xem trước nhận trả' }).click(); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click();
  await staff.locator('select option[value=COMPLETED]').waitFor({ state: 'attached' });
  form = await actOn('COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); await form.waitFor({ state: 'detached' });
  now = await booking(); check('đơn hoàn tất', now.status, 'COMPLETED'); check('xe rảnh lại sau khi hoàn tất', await free(day(4), day(5)), true);
  await user.goto(`${web}/user/bookings/${id}/invoice`); await user.getByRole('heading', { level: 1, name: 'Hóa đơn thuê xe' }).waitFor(); await user.waitForLoadState('networkidle');
  check('hóa đơn đủ tiền 3 ngày', (await user.locator('main').innerText()).includes(dong(3 * DAILY)), true); await shot(user, 'hoa-don');
  check('quản trị thấy đúng một đơn', (await call(admin, '/bookings')).body.filter(b => b.id === id).length, 1);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems], []);
});
