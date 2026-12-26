// The customer changes plans too late: under 24 hours only staff may cancel (full refund), and a customer who never comes
// loses the deposit. Moves the clock, so it runs last.
const { web, check, day, call, open, run, shot, jump, jumpPage } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, askDeposit, receive } = require('./steps.cjs');
const CAR = 'v1', DAILY = 650000;

run('noshow', async browser => {
  const s = await start(browser), { user, staff, userToken, staffToken } = s; await licence(s);
  // Someone registers now and asks for a new code the day after, when the clock has moved past the waiting time.
  const late = await open(browser), email = `cho-ma-${Date.now()}@noshow-flow.test`; await late.goto(`${web}/register`); await late.getByLabel('Họ và tên').fill('Khách chờ mã'); await late.getByLabel('Email').fill(email); await late.locator('[name=password]').fill('Cho!matkhau2026A'); await late.getByRole('button', { name: 'Đăng ký' }).click(); await late.waitForURL(/\/verify-email$/);
  check('vừa đăng ký thì phải chờ mới gửi lại được mã', await late.getByRole('button', { name: /^Gửi lại/ }).isDisabled(), true);
  const refunds = async id => (await call(userToken, `/bookings/${id}/deposit`)).body.refunds;

  // 1. Pickup is tomorrow, less than 24 hours away: the customer has no cancel button and the server refuses too.
  let id = await request(s, CAR, day(1), day(2)); await review(s, id); await askDeposit(s); await receive(s, DAILY * 0.3, 'MAU-SATGIO');
  await detail(user, 'user', id); await user.getByText(/Đã sát giờ nhận xe/).waitFor(); await shot(user, 'sat-gio');
  check('sát giờ thì khách không có nút hủy', await user.getByLabel('Yêu cầu xử lý').count(), 0);
  const version = (await s.booking(id)).version;
  const self = await call(userToken, `/bookings/${id}/actions`, 'POST', { next: 'CANCELLED', version, reason: 'Thử' });
  check('máy chủ cũng từ chối khách tự hủy', [self.status, /dưới 24 giờ/.test(JSON.stringify(self.body)), (await s.booking(id)).status], [400, true, 'CONFIRMED']);
  await staff.reload(); const cancel = await actOn(s, 'CANCELLED'); await cancel.getByLabel('Lý do').fill('Khách gọi báo bận');
  await cancel.getByLabel(/Nguyên nhân hủy/).selectOption('LATE_CUSTOMER'); check('màn hình nêu khách được hoàn đủ', /Hoàn toàn bộ cọc/.test(await staff.getByTestId('cancel-refund-rule').innerText()), true);
  await cancel.getByRole('button', { name: 'Xác nhận hủy đơn' }).click(); await cancel.waitFor({ state: 'detached' });
  check('nhân viên hủy hộ sát giờ, khách được hoàn đủ cọc', [(await s.booking(id)).status, (await refunds(id)).reduce((t, r) => t + r.amount, 0), await s.free(CAR, day(1), day(2))], ['CANCELLED', DAILY * 0.3, true]);

  // 2. Pickup today. During the day staff cannot call it a no-show.
  id = await request(s, CAR, day(0), day(3)); await review(s, id); await askDeposit(s); await receive(s, 3 * DAILY * 0.3, 'MAU-KHONGDEN');
  const form = staff.getByRole('form', { name: 'Ghi nhận khách không đến nhận' });
  const early = await call(staffToken, `/bookings/${id}/no-show`, 'POST', { expectedVersion: (await s.booking(id)).version, contacted: true, customerDidNotCancel: true, notDelivered: true, reason: 'Thử' });
  check('chưa hết ngày nhận thì chưa ghi khách không đến', [await form.count(), early.status, /sau hết ngày nhận/.test(JSON.stringify(early.body)), (await s.booking(id)).status], [0, 400, true, 'CONFIRMED']);

  // 3. The next day: the booking ends, the deposit is kept, the car can be rented again.
  jump(1); await jumpPage(staff, 1); await detail(staff, 'staff', id); await tab(staff, 'Thanh toán'); check('trước khi ghi nhận xe vẫn bị giữ', await s.free(CAR, day(1), day(2)), false);
  for (const box of await form.getByRole('checkbox').all()) await box.check();
  await form.getByLabel(/Lý do/).fill('Gọi 2 lần, khách không nghe máy'); await form.getByRole('button', { name: 'Ghi nhận khách không đến nhận' }).click(); await form.waitFor({ state: 'detached' });
  check('đơn đóng lại và xe rảnh', [(await s.booking(id)).status, (await s.booking(id)).deposit.cancellationKind, await s.free(CAR, day(1), day(2))], ['CANCELLED', 'NO_SHOW', true]);
  check('khách không đến thì không hoàn cọc', (await refunds(id)).map(r => [r.status, r.amount]), [['DECLINED', 0]]);
  await user.goto(user.url().replace(/[^/]+$/, id)); await user.getByText(/Bạn không đến nhận xe nên cọc giữ chỗ không được hoàn/).first().waitFor(); await shot(user, 'khong-den');
  await jumpPage(late, 1); await late.reload(); await late.getByRole('button', { name: 'Gửi lại mã' }).click(); await late.getByText(/Đã gửi mã mới/).waitFor();
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...late.problems], []);
});
