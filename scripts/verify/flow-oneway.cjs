// Picked up at Đà Nẵng, returned at Hà Nội; then a traffic fine the company has to pay first and a claim the customer disputes.
// Moves the clock, so it runs last in its group.
const { web, check, day, dong, call, open, login, run, shot, jump } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, acceptContract, payRent, handOver, previewReturn } = require('./steps.cjs');
const CAR = 'v3', RENT = 2 * 600000, ROUTE = 1500000, FINE = 900000, AGREED = 600000; // Hyundai Accent: core leaves the Vios reserved

run('oneway', async browser => {
  const s = await start(browser), { user, staff, userToken, staffToken, otherStaff } = s; await licence(s);
  const id = await request(s, CAR, day(0), day(2), async quote => check('báo giá có phí trả khác nơi', [ROUTE, RENT + ROUTE].map((t => n => t.includes(dong(n)))(await quote.innerText())), [true, true]), 'hn');
  const booking = () => s.booking(id);
  await review(s, id); await (await actOn(s, 'CONFIRMED')).getByRole('button', { name: 'Xác nhận đơn thuê' }).click(); await staff.locator('select option[value=IN_PROGRESS]').waitFor({ state: 'attached' });
  await acceptContract(s, id); await payRent(s); check('thu đủ tiền thuê và phí', (await booking()).rentalBalance.dueAmount, RENT + ROUTE);
  await handOver(s, 12000); await staff.getByText(/Đã bàn giao xe thành công/).waitFor();

  // 1. Only the return branch takes the car back, and the car then belongs to that branch.
  await staff.reload(); await staff.getByRole('tab', { name: 'Tổng quan' }).waitFor(); await staff.waitForLoadState('networkidle');
  const stolen = await call(staffToken, `/bookings/${id}/actions`, 'POST', { next: 'RETURNED', version: (await booking()).version, condition: 'Thử', maintenance: false, fuelLevel: 6, odometerKm: 12800 });
  check('chi nhánh giao không nhận trả thay được', [await staff.getByRole('form', { name: 'Ghi nhận trả xe' }).count(), stolen.status, (await booking()).status], [0, 403, 'IN_PROGRESS']);
  const hanoi = await open(browser); await login(hanoi, 'hn'); const h = { ...s, staff: hanoi }; await detail(hanoi, 'staff', id);
  const back = await previewReturn(h, 12800); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.waitFor({ state: 'detached' });
  check('đã trả tại Hà Nội', [(await booking()).status, (await booking()).actualReturnBranchId], ['RETURNED', 'hn']);

  // 1b. The reading of that return makes the car overdue for service. The branch holding it is told and records the service; the car stays in use.
  const admin = await open(browser); await login(admin, 'admin'); await admin.goto(`${web}/admin/vehicles`);
  const service = page => page.getByRole('region', { name: 'Bảo dưỡng định kỳ' }), schedule = async token => (await call(token, '/vehicles/service-schedule')).body.find(c => c.id === CAR);
  await service(admin).getByText(/Chưa có thông tin: \d+ xe/).click(); await service(admin).getByRole('button', { name: /Sửa lịch bảo dưỡng Hyundai Accent/ }).click();
  const plan = admin.getByRole('form', { name: 'Lịch bảo dưỡng xe' }); await plan.getByLabel('Số km lần gần nhất').fill('7.000'); await plan.getByLabel('Ngày bảo dưỡng gần nhất').fill(day(-30));
  await plan.getByRole('button', { name: 'Lưu lịch bảo dưỡng' }).click(); await service(admin).getByText('Quá hạn bảo dưỡng').waitFor(); await shot(admin, 'bao-duong-quan-tri');
  check('chỉ chi nhánh đang giữ xe được nhắc', [(await schedule(otherStaff))?.due.kmLeft, await schedule(staffToken)], [-800, undefined]);
  check('quá hạn bảo dưỡng không khóa xe', (await call(null, `/vehicles/${CAR}`)).body.status, 'ACTIVE');
  await hanoi.goto(`${web}/staff/fleet`); await service(hanoi).getByText(/Quá 800 km/).waitFor(); await service(hanoi).getByRole('button', { name: /Đã bảo dưỡng Hyundai Accent/ }).click();
  const doneForm = hanoi.getByRole('form', { name: 'Ghi nhận bảo dưỡng Hyundai Accent' }); await doneForm.getByLabel('Số km lúc bảo dưỡng').fill('12.799'); await doneForm.getByRole('button', { name: 'Lưu lần bảo dưỡng' }).click();
  await doneForm.getByText(/không được nhỏ hơn số đã biết \(12\.800 km\)/).waitFor(); await shot(hanoi, 'bao-duong-nhan-vien');
  await hanoi.setViewportSize({ width: 375, height: 812 }); check('khung bảo dưỡng không tràn trên điện thoại', await hanoi.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true); await shot(hanoi, 'bao-duong-dien-thoai'); await hanoi.setViewportSize({ width: 1440, height: 1000 });
  await doneForm.getByLabel('Số km lúc bảo dưỡng').fill('12.850'); await doneForm.getByRole('button', { name: 'Lưu lần bảo dưỡng' }).click(); await service(hanoi).getByText('Không có xe nào quá hạn hoặc sắp đến hạn.').waitFor();
  const serviced = await schedule(otherStaff); check('đã ghi lần bảo dưỡng và người ghi', [serviced.due.state, serviced.lastKm, serviced.due.dueKm, serviced.history.map(h => h.kind)], ['OK', 12850, 17850, ['DONE', 'SET']]);
  await detail(hanoi, 'staff', id);

  // 2. A traffic fine: the customer sees it; the company may pay in their place only after the deadline.
  const incident = async () => (await call(otherStaff, `/incidents?bookingId=${id}`)).body.find(i => i.bookingId === id);
  await tab(hanoi, 'Sự cố'); await hanoi.getByLabel('Loại sự cố').selectOption('VIOLATION');
  for (const [name, value] of [['noticeNumber', 'MAU-PHAT-01'], ['issuingAuthority', 'Cơ quan mẫu'], ['violationAct', 'Quá tốc độ'], ['fineAmount', String(FINE)], ['fineDueDate', day(5)]]) await hanoi.locator(`[name=${name}]`).fill(value);
  await hanoi.getByLabel('Mô tả có căn cứ').fill('Phạt nguội'); await hanoi.getByRole('button', { name: 'Lập hồ sơ' }).click(); await hanoi.getByLabel('Ghi nhận nộp phạt').waitFor();
  await user.goto(`${web}/user/profile`); const notices = user.getByRole('region', { name: 'Thông báo vi phạm của tôi' }); await notices.getByText(/MAU-PHAT-01/).waitFor(); await shot(user, 'phat-nguoi');
  check('khách thấy mức phạt', (await notices.innerText()).includes(dong(FINE)), true);
  const companyPays = async () => { await detail(admin, 'admin', id); await tab(admin, 'Sự cố'); await admin.getByLabel('Ghi nhận nộp phạt').selectOption('COMPANY_PAID'); await admin.getByLabel('Căn cứ nộp phạt').fill('Biên lai mẫu'); await admin.getByRole('button', { name: 'Lưu trạng thái nộp phạt' }).click(); };
  await companyPays(); await admin.getByText(/Chỉ nộp thay sau hạn nộp/).waitFor(); check('chưa quá hạn thì công ty chưa nộp thay', (await incident()).fine.paymentStatus, 'UNPAID');
  jump(6); await companyPays(); await admin.getByLabel('Hạn trả bồi thường').waitFor();
  check('nộp thay thành khoản đòi lại khách', [(await incident()).fine.paymentStatus, (await incident()).status, (await incident()).requestedAmount], ['COMPANY_PAID', 'ASSESSED', FINE]);

  // 3. The customer disputes the claim; staff assesses it again and a new claim is sent.
  const claim = async () => { await admin.getByLabel('Hạn trả bồi thường').fill(day(20)); await admin.getByLabel('Ghi chú hồ sơ').fill('Gửi khách'); await admin.getByRole('button', { name: 'Gửi yêu cầu (quản trị viên)' }).click(); await admin.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor(); };
  await claim(); await detail(user, 'user', id); await user.getByLabel('Lý do phản hồi').fill('Tôi đã nộp một phần'); await user.getByRole('button', { name: 'Gửi phản hồi' }).click(); await user.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  check('khách phản đối thì hồ sơ mở lại', (await incident()).status, 'DISPUTED');
  await hanoi.reload(); await tab(hanoi, 'Sự cố'); await hanoi.getByLabel('Thiệt hại xác minh').fill(String(FINE)); await hanoi.getByLabel('Bảo hiểm/bên khác chi trả').fill('0'); await hanoi.getByLabel('Khoản yêu cầu').fill(String(AGREED));
  await hanoi.getByLabel('Căn cứ trách nhiệm').fill('Khách đã nộp 300.000'); await hanoi.getByLabel('Ghi chú hồ sơ').fill('Giảm theo biên lai'); await hanoi.getByRole('button', { name: 'Lưu đánh giá' }).click(); await hanoi.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  await detail(admin, 'admin', id); await tab(admin, 'Sự cố'); await claim(); check('yêu cầu mới theo số đã giảm', [(await incident()).status, (await incident()).requestedAmount], ['CLAIMED', AGREED]);
  await hanoi.reload(); await tab(hanoi, 'Sự cố'); const paid = hanoi.getByRole('form', { name: 'Xử lý bồi thường' }); await paid.getByLabel('Căn cứ thanh toán').fill('Phiếu thu mẫu'); await paid.getByRole('button', { name: 'Lưu xử lý bồi thường' }).click(); await paid.waitFor({ state: 'detached' });

  // 4. Hà Nội completes the booking and can rent the car out; Đà Nẵng no longer has it.
  const done = await actOn(h, 'COMPLETED'); await done.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); await done.waitFor({ state: 'detached' });
  check('đơn hoàn tất, xe chuyển sang Hà Nội', [(await booking()).status, await s.free(CAR, day(7), day(8), 'hn'), await s.free(CAR, day(7), day(8))], ['COMPLETED', true, false]);
  await user.goto(`${web}/user/bookings/${id}/invoice`); await user.getByRole('heading', { level: 1, name: 'Hóa đơn thuê xe' }).waitFor(); await user.waitForLoadState('networkidle');
  check('hóa đơn có phí trả khác nơi', (await user.locator('main').innerText()).includes(dong(RENT + ROUTE)), true); await shot(user, 'hoa-don-khac-noi');
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...hanoi.problems, ...admin.problems], []);
});
