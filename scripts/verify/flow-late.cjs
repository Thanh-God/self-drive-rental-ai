// Condition photos, a return two days late and a damage claim: six photos the customer answers -> handover -> the clock moves ->
// late fee -> settlement -> incident assessed, claimed, paid, closed -> completion -> invoice. Moves the clock, so it runs last.
const { web, check, day, dong, call, open, login, run, shot, jump, mailbox } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, askDeposit, receive, acceptContract, payRent, handOver, previewReturn, sixPhotos } = require('./steps.cjs');
const CAR = 'v1', DAILY = 650000, TOTAL = 2 * DAILY, LATE_RENT = 2 * DAILY, LATE = LATE_RENT * 1.1, DAMAGE = 500000;

run('late', async browser => {
  const s = await start(browser), { user, staff, userToken, staffToken } = s; await licence(s);
  const mails = mailbox();
  const id = await request(s, CAR, day(0), day(2)), booking = () => s.booking(id);
  await review(s, id); await askDeposit(s); await receive(s, TOTAL * 0.3, 'MAU-TREHAN'); await acceptContract(s, id); await payRent(s);
  check('phần còn lại là tiền thuê trừ cọc', (await booking()).rentalBalance.dueAmount, TOTAL * 0.7);

  // 1. No handover without the six photos and the customer's answer.
  const refused = async name => { await handOver(s, 12000); await staff.getByRole('alert').first().waitFor(); check(name, (await booking()).status, 'CONFIRMED'); await staff.reload(); };
  await refused('chưa có ảnh xe thì không giao được');
  await sixPhotos(staff, staff.getByRole('form', { name: 'Chụp ảnh trước khi giao' })); await staff.getByTestId('condition-awaiting').waitFor();
  await refused('khách chưa trả lời ảnh thì không giao được');
  await detail(user, 'user', id); const answer = user.getByRole('form', { name: 'Xác nhận hiện trạng xe' });
  await answer.getByLabel('Có điểm khác biệt').check(); await answer.getByLabel(/Điểm khác biệt so với/).fill('Trầy nhẹ cửa trái'); await shot(user, 'anh-xe');
  await answer.getByRole('button', { name: 'Gửi phản hồi' }).click(); await user.getByTestId('condition-response').waitFor();
  await staff.reload(); check('nhân viên thấy khách báo khác biệt', /Trầy nhẹ cửa trái/.test(await staff.getByTestId('condition-response').innerText()), true);
  await handOver(s, 12000); await staff.getByRole('form', { name: 'Ghi nhận trả xe' }).waitFor(); check('đang thuê', (await booking()).status, 'IN_PROGRESS');

  // 2. Four days later the car comes back, two days late: 110% of the daily price for each late day.
  jump(4); await staff.reload();
  if (new Date(Date.now() + 7 * 36e5).getUTCHours() >= 8) await mails.arrived('Xe đã quá ngày trả'); // reminders leave from 08:00
  let back = await previewReturn(s, 12400); const preview = await back.innerText();
  check('xem trước nêu tiền thuê trễ, phạt 10% và tổng', [LATE_RENT, LATE - LATE_RENT, LATE].map(n => preview.includes(dong(n))), [true, true, true]);
  await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.getByRole('alert').first().waitFor();
  check('chưa có ảnh nhận trả thì không nhận xe được', (await booking()).status, 'IN_PROGRESS');
  await staff.reload(); await sixPhotos(staff, staff.getByRole('form', { name: 'Chụp ảnh khi nhận trả' })); await staff.getByRole('region', { name: /Ảnh nhận trả/ }).waitFor();
  back = await previewReturn(s, 12400); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.waitFor({ state: 'detached' }); await tab(staff, 'Thanh toán');
  check('trả muộn 2 ngày, còn phải thu đủ khoản trễ', [(await booking()).status, (await booking()).returnAssessment.timing, (await booking()).returnSettlement.outstandingAmount], ['RETURNED', 'LATE', LATE]);

  // 3. Damage found at the return: staff assesses, Admin claims, the customer sees the claim.
  const incident = async () => (await call(staffToken, `/incidents?bookingId=${id}`)).body.find(i => i.bookingId === id);
  await tab(staff, 'Sự cố'); await staff.getByLabel('Mô tả có căn cứ').fill('Móp cản sau');
  await staff.getByLabel('Đưa xe vào bảo trì').uncheck(); await staff.getByRole('button', { name: 'Lập hồ sơ' }).click();
  await staff.getByLabel('Thiệt hại xác minh').fill(String(DAMAGE + 300000)); await staff.getByLabel('Bảo hiểm/bên khác chi trả').fill('300000'); await staff.getByLabel('Khoản yêu cầu').fill(String(DAMAGE));
  await staff.getByLabel('Căn cứ trách nhiệm').fill('So ảnh giao và ảnh nhận'); await staff.getByLabel('Ghi chú hồ sơ').fill('Báo giá mẫu'); await staff.getByRole('button', { name: 'Lưu đánh giá' }).click();
  await staff.getByRole('form', { name: 'Xử lý bồi thường' }).waitFor(); check('đã đánh giá khoản bồi thường', [(await incident()).status, (await incident()).requestedAmount], ['ASSESSED', DAMAGE]);
  const admin = await open(browser); await login(admin, 'admin'); await detail(admin, 'admin', id); await tab(admin, 'Sự cố');
  await admin.getByLabel('Hạn trả bồi thường').fill(day(20)); await admin.getByLabel('Ghi chú hồ sơ').fill('Gửi khách'); await admin.getByRole('button', { name: 'Gửi yêu cầu (quản trị viên)' }).click();
  await admin.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  await user.goto(`${web}/user/profile`); const claims = user.getByRole('region', { name: 'Yêu cầu bồi thường của tôi' }); await claims.getByText(/Hạn trả/).waitFor();
  check('khách thấy khoản phải trả', (await claims.innerText()).includes(dong(DAMAGE)), true); await shot(user, 'boi-thuong');

  // 4. Completion waits for both debts.
  const finish = async () => { const form = await actOn(s, 'COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); return form; };
  await staff.reload(); await tab(staff, 'Thanh toán'); const debt = staff.getByRole('form', { name: 'Xử lý công nợ vượt hạn' }); await debt.waitFor();
  check('còn nợ khoản trễ thì chưa có nút hoàn tất', await staff.getByLabel('Chuyển trạng thái').count(), 0);
  await debt.getByLabel('Số tiền').fill(String(LATE)); await debt.getByLabel('Tham chiếu phiếu thu').fill('MAU-THU'); await debt.getByLabel('Lý do').fill('Thu khoản trễ');
  await debt.getByRole('button', { name: 'Kiểm tra ghi nhận' }).click(); await debt.getByRole('button', { name: 'Xác nhận ghi nhận' }).click(); await staff.getByRole('heading', { name: /Đã thu đủ/ }).first().waitFor();
  check('đã thu đủ khoản trễ', (await booking()).returnSettlement.outstandingAmount, 0);
  await (await finish()).getByRole('alert').waitFor(); check('còn bồi thường thì chưa hoàn tất được', (await booking()).status, 'RETURNED');
  await staff.reload(); await tab(staff, 'Sự cố'); const paid = staff.getByRole('form', { name: 'Xử lý bồi thường' }); await paid.getByLabel('Căn cứ thanh toán').fill('Phiếu thu mẫu');
  await paid.getByRole('button', { name: 'Lưu xử lý bồi thường' }).click(); await paid.waitFor({ state: 'detached' });
  await admin.reload(); await tab(admin, 'Sự cố'); await admin.getByLabel('Ghi chú đóng hồ sơ').fill('Xong'); await admin.getByRole('button', { name: 'Đóng hồ sơ' }).click(); await admin.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  check('hồ sơ sự cố đã đóng', (await incident()).status, 'CLOSED');
  await (await finish()).waitFor({ state: 'detached' }); check('đơn hoàn tất', (await booking()).status, 'COMPLETED');
  await user.goto(`${web}/user/bookings/${id}/invoice`); await user.getByRole('heading', { level: 1, name: 'Hóa đơn thuê xe' }).waitFor(); await user.waitForLoadState('networkidle'); await shot(user, 'hoa-don-tre');
  check('hóa đơn có tiền thuê và khoản trễ', [TOTAL, LATE].map((t => n => t.includes(dong(n)))(await user.locator('main').innerText())), [true, true]);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...admin.problems], []);
});
