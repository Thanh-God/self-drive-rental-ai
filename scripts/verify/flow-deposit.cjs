// Long-rental discount set by Admin and seen on the car page and the quote. Deposit by QR transfer, then a cancellation in time and its refund: file approved -> QR -> two transfers -> confirmed ->
// customer cancels -> Admin pays the deposit back -> the customer sees it.
const { web, check, day, vn, dong, call, open, login, run, shot, mailbox } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, askDeposit, receive } = require('./steps.cjs');
const CAR = 'v1', TOTAL = 2 * 650000, DEPOSIT = TOTAL * 0.3, WEEK = 7 * 650000 * 0.95;

run('deposit', async browser => {
  const s = await start(browser), { user, staff, userToken, adminToken } = s; await licence(s);
  const mails = mailbox();
  // 0. Admin sets the discounts of the category; the customer sees them, the hint one day short of 7 and the price from 7 days.
  const admin = await open(browser); await login(admin, 'admin'); await admin.goto(`${web}/admin/catalog`);
  const lists = admin.getByRole('region', { name: 'Giảm thuê dài ngày' }), list = lists.getByRole('form', { name: 'Giảm thuê dài ngày Sedan' });
  await lists.getByRole('button', { name: 'Sửa giảm thuê dài ngày Sedan' }).click();
  for (const [days, percent] of [[7, 5], [14, 10], [30, 15]]) await list.getByLabel(`Từ ${days} ngày (%)`).fill(String(percent));
  await list.getByRole('button', { name: 'Lưu mức giảm' }).click(); await lists.getByText(/Từ 7 ngày: 5%; Từ 14 ngày: 10%; Từ 30 ngày: 15%/).waitFor(); await shot(admin, 'giam-dai-ngay-quan-tri');
  await user.goto(`${web}/vehicles/${CAR}`); const starter = user.getByRole('complementary', { name: 'Đặt chuyến' }), covers = user.getByRole('region', { name: 'Giá thuê gồm những gì' });
  await starter.getByLabel('Nơi nhận').selectOption('dn'); await starter.getByLabel('Ngày nhận').fill(day(3)); await starter.getByLabel('Ngày trả').fill(day(9));
  check('trang xe: 6 ngày chưa giảm, gợi ý thêm 1 ngày', [dong(6 * 650000), 'Thuê thêm 1 ngày để được giảm 5%', dong(WEEK)].map((t => n => t.includes(n))(await starter.innerText())), [true, true, true]);
  check('trang xe nêu phần đã gồm và chưa gồm', ['Đã gồm', 'Chưa gồm', 'từ 7 ngày giảm 5%'].map((t => n => t.includes(n))(await covers.innerText())), [true, true, true]); await shot(user, 'da-gom-trang-xe');
  await user.setViewportSize({ width: 375, height: 812 }); check('trang xe không tràn trên điện thoại', await user.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true); await covers.scrollIntoViewIfNeeded(); await shot(user, 'da-gom-dien-thoai'); await user.setViewportSize({ width: 1440, height: 1000 });
  await starter.getByLabel('Ngày trả').fill(day(10)); check('trang xe: 7 ngày đã giảm', (await starter.innerText()).includes(dong(WEEK)), true);
  await starter.getByRole('link', { name: 'Kiểm tra giá & lịch' }).click();
  for (const hour of ['Giờ nhận xe', 'Giờ trả xe']) await user.getByLabel(hour).selectOption('09:30');
  await user.getByRole('button', { name: 'Kiểm tra lịch & báo giá' }).click();
  const week = user.getByRole('region', { name: 'Báo giá chuyến đi' }); await week.waitFor();
  check('báo giá 7 ngày: tiền đủ, dòng giảm, tổng và cọc trên giá đã giảm', [7 * 650000, 7 * 650000 - WEEK, WEEK, WEEK * 0.3].map((t => n => t.includes(dong(n)))(await week.innerText())), [true, true, true, true]); await shot(user, 'bao-gia-giam-dai-ngay');
  const id = await request(s, CAR, day(3), day(5), async quote => check('báo giá nêu tiền cọc 30%', (await quote.innerText()).includes(dong(DEPOSIT)), true));
  const booking = () => s.booking(id);

  // 1. Staff approves the file; the customer sees the QR code, the amount and reports the transfer.
  await review(s, id); await askDeposit(s); await mails.arrived('Đơn đã được duyệt, mời đóng cọc');
  check('duyệt hồ sơ xong đơn vẫn chờ cọc', [(await booking()).status, (await booking()).deposit.amount], ['PENDING', DEPOSIT]);
  await detail(user, 'user', id); await user.getByRole('button', { name: 'Hiển thị mã QR cọc' }).click();
  await user.getByRole('img', { name: /Mã QR/ }).waitFor();
  check('mã QR nêu đúng số tiền', (await user.getByLabel('Mã QR cọc', { exact: true }).first().innerText()).includes(dong(DEPOSIT)), true); await shot(user, 'coc-qr');
  await Promise.all([user.waitForResponse(r => r.url().endsWith('/deposit/report')), user.getByRole('button', { name: 'Gửi báo đã chuyển khoản' }).click()]);
  check('báo đã chuyển chưa phải là đã nhận tiền', [(await booking()).status, Boolean((await booking()).deposit.reportedAt)], ['PENDING', true]);

  // 2. The money arrives in two transfers; only the full deposit confirms the booking.
  await staff.reload(); await tab(staff, 'Thanh toán'); await receive(s, 200000, 'MAU-COC-1');
  check('chuyển thiếu thì đơn chưa xác nhận', [(await booking()).status, (await booking()).deposit.missingAmount], ['PENDING', DEPOSIT - 200000]);
  await receive(s, DEPOSIT - 200000, 'MAU-COC-2');
  check('đủ cọc thì đơn được xác nhận và xe bị giữ', [(await booking()).status, await s.free(CAR, day(3), day(5))], ['CONFIRMED', false]);
  await mails.arrived('Đơn thuê đã được xác nhận');

  // The customer moves the agreed hours; staff sees them, dates and money stay.
  check('giờ hẹn lúc đặt được giữ', [(await booking()).pickupTime, (await booking()).returnTime], ['18:00', '18:00']);
  await user.reload(); await user.getByRole('button', { name: 'Đổi giờ hẹn' }).click(); const hours = user.getByRole('form', { name: 'Đổi giờ hẹn' });
  await hours.getByLabel('Giờ nhận xe').selectOption('09:30'); await shot(user, 'gio-hen'); await hours.getByRole('button', { name: 'Lưu giờ hẹn' }).click(); await hours.waitFor({ state: 'detached' });
  const moved = await booking(); check('đổi giờ không đổi ngày và tiền', [moved.pickupTime, moved.returnTime, moved.startAt.slice(0, 13), moved.total, moved.status], ['09:30', '18:00', `${day(2)}T17`, TOTAL, 'CONFIRMED']);
  await staff.goto(`${web}/staff/handover`); const row = staff.locator('article', { hasText: id }); await row.waitFor(); await shot(staff, 'gio-hen-nhan-vien');
  check('nhân viên thấy giờ hẹn mới', /Nhận: 09:30\. Trả: 18:00/.test(await row.innerText()), true);

  // The customer moves the dates: the old days are free, the deposit stays, the rent and the contract follow.
  await user.reload(); await user.getByRole('button', { name: 'Dời ngày thuê' }).click(); const dates = user.getByRole('region', { name: 'Dời ngày thuê' });
  await dates.getByRole('textbox', { name: 'Ngày trả mới' }).fill(vn(day(13))); await dates.getByRole('textbox', { name: 'Ngày nhận mới' }).fill(vn(day(6)));
  await dates.getByRole('button', { name: 'Xem giá mới' }).click(); await dates.getByRole('checkbox').check(); await shot(user, 'doi-ngay');
  check('xem trước chưa đổi đơn', (await booking()).startAt.slice(0, 13), `${day(2)}T17`);
  await dates.getByRole('button', { name: 'Xác nhận dời ngày' }).click(); await user.getByText('Tổng tiền sau khi dời ngày').first().waitFor();
  const later = await booking(), NEW = WEEK;
  check('dời sang 7 ngày: tổng tiền được giảm 5%, phần còn lại theo tổng mới, cọc giữ nguyên', [later.startAt.slice(0, 13), later.endAt.slice(0, 10), later.total, later.deposit.amount, later.rentalBalance.dueAmount, later.pickupTime],
    [`${day(5)}T17`, day(13), NEW, DEPOSIT, NEW - DEPOSIT, '09:30']);
  check('ngày cũ trống lại, ngày mới được giữ', [await s.free(CAR, day(3), day(5)), await s.free(CAR, day(6), day(13))], [true, false]);
  const [paper] = (await call(userToken, `/bookings/${id}/contract`)).body, text = JSON.parse(paper.snapshot);
  check('hợp đồng phát hành lại theo ngày, mức giảm và tiền mới', [paper.revision, text.rentalDiscount.percent, text.total, text.remainingRent, text.articles.at(-1).title], [2, 5, NEW, NEW - DEPOSIT, 'Dời ngày thuê']);
  await mails.arrived('Đã dời ngày thuê xe');

  // 3. The customer cancels more than 24 hours before pickup: the whole deposit is to be paid back.
  await user.reload(); await user.getByLabel('Yêu cầu xử lý').selectOption('CANCELLED'); await user.getByLabel('Lý do').fill('Đổi kế hoạch');
  await user.getByRole('button', { name: 'Xác nhận hủy đơn' }).click(); await user.getByLabel('Yêu cầu xử lý').waitFor({ state: 'detached' });
  const refunds = async () => (await call(userToken, `/bookings/${id}/deposit`)).body.refunds;
  const sum = rows => rows.reduce((total, row) => total + row.amount, 0);
  check('đã hủy, xe rảnh lại', [(await booking()).status, await s.free(CAR, day(6), day(13))], ['CANCELLED', true]);
  check('hủy sớm được hoàn toàn bộ cọc', sum(await refunds()), DEPOSIT);
  check('chưa chuyển tiền thì chưa ghi là đã hoàn', (await refunds()).filter(r => r.status === 'SUCCEEDED').length, 0);
  await mails.arrived('Đơn thuê đã hủy');

  // 4. Admin sends each refund to the account the money came from.
  await admin.goto(`${web}/admin/payments`);
  const mine = (await call(adminToken, '/admin/payments')).body.refunds.filter(r => r.bookingId === id);
  for (const [i, { id: refund }] of mine.entries()) {
    const row = admin.getByRole('region', { name: `Yêu cầu hoàn ${refund}` }), confirm = admin.getByRole('dialog', { name: 'Xác nhận thao tác hoàn tiền' });
    await row.getByRole('button', { name: /Bắt đầu xử lý hoàn/ }).click(); await confirm.getByRole('button', { name: 'Xác nhận thao tác' }).click();
    await row.getByLabel('Tài khoản nhận hoàn').fill('MAU-0001'); await row.getByLabel('Tham chiếu hoàn').fill(`MAU-HOAN-${i + 1}`);
    await row.getByRole('button', { name: /Điền thời điểm hoàn hiện tại/ }).click(); await row.getByRole('checkbox').check();
    await row.getByRole('button', { name: 'Xác nhận đã hoàn tiền' }).click(); await confirm.getByRole('button', { name: 'Xác nhận thao tác' }).click();
    await row.waitFor({ state: 'detached' });
  }
  check('đã hoàn đủ cọc', sum((await refunds()).filter(r => r.status === 'SUCCEEDED')), DEPOSIT);
  await mails.arrived('Đã hoàn tiền cọc', mine.length);
  await user.reload(); await user.waitForLoadState('networkidle'); await shot(user, 'hoan-coc');
  check('khách thấy đã hoàn', /Đã hoàn/.test(await user.locator('main').innerText()), true);
  check('mỗi mail chỉ gửi một lần', await mails.all(), ['Đơn đã được duyệt, mời đóng cọc', 'Đơn thuê đã được xác nhận', 'Đã dời ngày thuê xe', 'Đơn thuê đã hủy', ...mine.map(() => 'Đã hoàn tiền cọc')]);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...admin.problems], []);
});
