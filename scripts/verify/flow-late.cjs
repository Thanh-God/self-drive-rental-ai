// Condition photos, a return two days late, a breakdown reported on the road and a damage claim with workshop days: six photos the customer answers -> handover -> the clock moves ->
// late fee and surcharges from the price list (one refused, Admin lowers it) -> settlement -> incident assessed, claimed, paid, closed -> completion -> invoice. Moves the clock, so it runs last.
const { web, check, day, dong, call, open, run, shot, jump, mailbox } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, askDeposit, receive, acceptContract, payRent, handOver, previewReturn, sixPhotos } = require('./steps.cjs');
const CAR = 'v1', DAILY = 650000, TOTAL = 2 * DAILY, LATE_RENT = 2 * DAILY, LATE = LATE_RENT * 1.1, DAMAGE = 500000, WORKSHOP = 3 * DAILY, CLAIM = DAMAGE + WORKSHOP;
const STEP = 130000, FUEL = 2 * STEP, CLEANING = 150000, KEPT = 100000, OWED = LATE + FUEL + KEPT;

run('late', async browser => {
  const s = await start(browser), { user, staff, userToken, staffToken } = s; await licence(s);
  const mails = mailbox();
  // 0. Admin sets the prices; the quote shows them and the booking keeps them when they change later.
  const admin = await open(browser, s.adminToken); const prices = admin.getByRole('region', { name: 'Phụ phí khi trả xe' });
  const setPrices = async (step, cleaning) => {
    await admin.goto(`${web}/admin/catalog`); await prices.getByRole('button', { name: 'Sửa phụ phí Sedan' }).click(); const form = prices.getByRole('form', { name: 'Phụ phí Sedan' });
    await form.getByLabel('Thiếu mỗi vạch').fill(step); await form.getByLabel('Vệ sinh').fill(cleaning); await form.getByRole('button', { name: 'Lưu bảng giá' }).click(); await admin.getByText(/Đã lưu bảng giá/).first().waitFor();
  };
  await setPrices(String(STEP), String(CLEANING)); await shot(admin, 'bang-gia-phu-phi');
  const id = await request(s, CAR, day(0), day(2), async quote => check('báo giá nêu bảng phụ phí', [STEP, CLEANING].map((t => n => t.includes(dong(n)))(await quote.innerText())), [true, true])), booking = () => s.booking(id);
  await setPrices('', '');
  await review(s, id); await askDeposit(s); await receive(s, TOTAL * 0.3, 'MAU-TREHAN'); await acceptContract(s, id);
  check('hợp đồng ghi giá phụ phí lúc đặt', /130\.000 đ cho mỗi vạch thiếu/.test(await user.locator('main').innerText()), true); await payRent(s);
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

  // The car breaks down: the customer opens the guide, reads the steps and sends the report from the same place.
  await detail(user, 'user', id); await user.getByRole('button', { name: 'Xe gặp sự cố' }).click(); const guide = user.getByRole('dialog'); await shot(user, 'su-co-chon');
  await guide.getByRole('button', { name: /Xe hỏng kỹ thuật/ }).click(); await guide.getByRole('listitem').first().waitFor();
  check('hướng dẫn nêu hotline và ai trả tiền cứu hộ', [/Hotline chi nhánh: 10008888/, /KDrive chịu tiền cứu hộ/].map((t => r => r.test(t))(await guide.innerText())), [true, true]);
  await guide.getByLabel('Nơi xảy ra').fill('Km 5 đèo Hải Vân'); await guide.getByLabel('Xe còn chạy được không').selectOption('NO'); await guide.getByLabel('Chuyện gì đã xảy ra').fill('Đèn đỏ, máy nóng'); await shot(user, 'su-co-huong-dan');
  await user.setViewportSize({ width: 375, height: 812 }); check('hộp hướng dẫn không tràn trên điện thoại', await guide.evaluate(box => box.scrollWidth <= box.clientWidth), true); await shot(user, 'su-co-dien-thoai'); await user.setViewportSize({ width: 1366, height: 900 });
  await guide.getByRole('button', { name: 'Gửi báo cáo' }).click(); await guide.getByRole('heading', { name: 'Đã gửi báo cáo' }).waitFor(); await guide.getByRole('button', { name: 'Đóng', exact: true }).last().click();
  await user.getByRole('heading', { name: /Xe hỏng kỹ thuật · Đã tiếp nhận/ }).waitFor();
  // Staff of the branch are told on any page they have open, without looking for the booking.
  const alerts = staff.getByRole('region', { name: 'Khách báo sự cố' }), waiting = async token => (await call(token, '/incidents/waiting')).body.length;
  await staff.goto(`${web}/staff/fleet`); await alerts.waitFor();
  check('trang khác của nhân viên vẫn hiện báo sự cố', ['Xe hỏng kỹ thuật: ', 'Km 5 đèo Hải Vân', 'Khách mẫu'].map((t => n => t.includes(n))(await alerts.innerText())), [true, true, true]);
  check('chi nhánh không liên quan không thấy', [await waiting(staffToken), await waiting(s.otherStaff)], [1, 0]); await shot(staff, 'bao-su-co-nhan-vien');
  await staff.setViewportSize({ width: 375, height: 812 }); check('khung báo sự cố không tràn trên điện thoại', await alerts.evaluate(box => box.scrollWidth <= box.clientWidth), true); await shot(staff, 'bao-su-co-dien-thoai'); await staff.setViewportSize({ width: 1366, height: 900 });
  await admin.goto(`${web}/admin`); const overview = admin.getByRole('region', { name: 'Khách báo sự cố' }); await overview.waitFor(); await shot(admin, 'bao-su-co-quan-tri');
  await overview.getByRole('link', { name: 'Mở đơn' }).click(); await admin.getByRole('tab', { name: 'Sự cố', selected: true }).waitFor(); check('quản trị thấy báo sự cố và mở được đơn', admin.url().includes(`/admin/bookings/${id}`), true);
  await alerts.getByRole('link', { name: 'Mở đơn' }).click(); await staff.getByRole('tab', { name: 'Sự cố', selected: true }).waitFor(); await staff.getByRole('heading', { name: /Xe hỏng kỹ thuật/ }).waitFor();
  await alerts.getByRole('button', { name: 'Đã liên hệ khách' }).click(); await alerts.waitFor({ state: 'detached' });
  await admin.goto(`${web}/admin/vehicles`); await admin.getByRole('heading', { level: 1 }).waitFor(); await admin.waitForLoadState('networkidle'); check('nhân viên đã liên hệ thì quản trị cũng hết nhắc', await overview.count(), 0);
  const cases = async () => (await call(staffToken, `/incidents?bookingId=${id}`)).body, broken = (await cases())[0];
  check('báo cáo của khách lưu đúng loại và nơi xảy ra', [broken.kind, broken.cause, broken.description.startsWith('Nơi xảy ra: Km 5 đèo Hải Vân')], ['DAMAGE', 'BREAKDOWN', true]);
  check('đã liên hệ khách: hết nhắc, hồ sơ vẫn mở', [await waiting(staffToken), broken.status], [0, 'OPEN']);
  check('biên bản giao xe có đủ danh sách', (await call(userToken, `/bookings/${id}`)).body.records[0].handover_checklist, 'PAPERS,SPARE_TIRE,INTRODUCTION');

  // 2. Four days later the car comes back, two days late: 110% of the daily price for each late day.
  jump(4); await staff.reload();
  if (new Date(Date.now() + 7 * 36e5).getUTCHours() >= 8) await mails.arrived('Xe đã quá ngày trả'); // reminders leave from 08:00
  let back = await previewReturn(s, 12400); const preview = await back.innerText();
  check('xem trước nêu tiền thuê trễ, phạt 10% và tổng', [LATE_RENT, LATE - LATE_RENT, LATE].map(n => preview.includes(dong(n))), [true, true, true]);
  await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.getByRole('alert').first().waitFor();
  check('chưa có ảnh nhận trả thì không nhận xe được', (await booking()).status, 'IN_PROGRESS');
  await staff.reload(); await sixPhotos(staff, staff.getByRole('form', { name: 'Chụp ảnh khi nhận trả' })); await staff.getByRole('region', { name: /Ảnh nhận trả/ }).waitFor();
  back = await previewReturn(s, 12400, 4); check('nhân viên thấy tiền thiếu 2 vạch trước khi nhận xe', (await back.innerText()).includes(dong(FUEL)), true); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.waitFor({ state: 'detached' }); await tab(staff, 'Thanh toán');
  check('trả muộn 2 ngày và thiếu 2 vạch, còn phải thu đủ', [(await booking()).status, (await booking()).returnAssessment.timing, (await booking()).returnSettlement.outstandingAmount], ['RETURNED', 'LATE', LATE + FUEL]);

  // Surcharges: cleaning needs a photo, the customer refuses it, nothing is collected until Admin decides.
  const extra = staff.getByRole('form', { name: 'Thêm phụ phí' }); await extra.getByLabel('Ghi chú làm căn cứ').fill('Bùn đất ở sàn xe');
  await extra.getByLabel('Ảnh làm căn cứ').setInputFiles({ name: 'san-xe.png', mimeType: 'image/png', buffer: await staff.screenshot({ clip: { x: 0, y: 0, width: 330, height: 210 } }) });
  await extra.getByRole('button', { name: 'Thêm khoản thu' }).click(); await staff.getByRole('listitem', { name: 'Vệ sinh xe bẩn nặng' }).getByRole('img').waitFor();
  await detail(user, 'user', id); const fees = user.getByRole('region', { name: 'Phụ phí khi trả xe', exact: true }), dirty = fees.getByRole('listitem', { name: 'Vệ sinh xe bẩn nặng' });
  await dirty.getByRole('img').waitFor(); await shot(user, 'phu-phi-khach');
  await fees.getByRole('listitem', { name: 'Thiếu nhiên liệu/pin' }).getByRole('button', { name: 'Đồng ý', exact: true }).click(); await fees.getByText('Khách đã đồng ý').waitFor();
  await dirty.getByRole('button', { name: 'Không đồng ý' }).click(); await dirty.getByLabel('Lý do bạn không đồng ý').fill('Xe chỉ bám bụi'); await dirty.getByRole('button', { name: 'Gửi quản trị viên' }).click(); await fees.getByText(/chờ quản trị viên quyết định/).waitFor();
  const early = await call(staffToken, `/bookings/${id}/actions`, 'POST', { next: 'COMPLETED', version: (await booking()).version, reason: 'Thử' });
  check('khách không đồng ý thì chưa hoàn tất được', [early.status, (await booking()).status], [409, 'RETURNED']);
  await detail(admin, 'admin', id); await tab(admin, 'Thanh toán'); const ruling = admin.getByRole('form', { name: 'Quyết định: Vệ sinh xe bẩn nặng' });
  await ruling.getByLabel('Số tiền giữ lại').fill(String(KEPT)); await ruling.getByLabel('Lý do quyết định').fill('Bẩn nhẹ'); await shot(admin, 'phu-phi-quyet-dinh'); await ruling.getByRole('button', { name: 'Lưu quyết định' }).click(); await ruling.waitFor({ state: 'detached' });
  check('quản trị giảm khoản vệ sinh, tổng còn phải thu đúng', (await booking()).returnSettlement.outstandingAmount, OWED); await staff.reload();

  // 3. Damage found at the return: staff assesses, Admin claims with three workshop days, the customer sees every part of the claim.
  const incident = async () => (await cases()).find(i => i.id !== broken.id);
  await tab(staff, 'Sự cố'); await staff.getByLabel('Mô tả có căn cứ').fill('Móp cản sau');
  await staff.getByLabel('Đưa xe vào bảo trì').uncheck(); await staff.getByRole('button', { name: 'Lập hồ sơ' }).click();
  await staff.getByRole('heading', { name: /Hư hỏng · Đã tiếp nhận/ }).waitFor(); const damage = staff.getByRole('article').filter({ hasText: 'Móp cản sau' });
  await damage.getByLabel('Thiệt hại xác minh').fill(String(DAMAGE + 300000)); await damage.getByLabel('Bảo hiểm/bên khác chi trả').fill('300000'); await damage.getByLabel('Khoản yêu cầu').fill(String(DAMAGE));
  await damage.getByLabel('Căn cứ trách nhiệm').fill('So ảnh giao và ảnh nhận'); await damage.getByLabel('Ghi chú hồ sơ').fill('Báo giá mẫu'); await damage.getByRole('button', { name: 'Lưu đánh giá' }).click();
  await staff.getByRole('form', { name: 'Xử lý bồi thường' }).waitFor(); check('đã đánh giá khoản bồi thường', [(await incident()).status, (await incident()).requestedAmount], ['ASSESSED', DAMAGE]);
  await detail(admin, 'admin', id); await tab(admin, 'Sự cố');
  const one = await incident(), body = { next: 'CLAIMED', version: one.version, note: 'Thử', claimDueDate: day(30), workshopDays: 12, workshopBasis: 'Phiếu xưởng', customerFault: true };
  const twelve = await call(s.adminToken, `/incidents/${one.id}/actions`, 'POST', body), hasty = await call(s.adminToken, `/incidents/${one.id}/actions`, 'POST', { ...body, workshopDays: 3, claimDueDate: day(10) });
  check('12 ngày nằm xưởng và hạn dưới 14 ngày đều bị từ chối', [twelve.status, hasty.status, (await incident()).status], [400, 400, 'ASSESSED']);
  const claimed = admin.getByRole('article').filter({ hasText: 'Móp cản sau' }); await claimed.getByLabel('Số ngày xe nằm xưởng').fill('3'); await claimed.getByLabel('Căn cứ số ngày nằm xưởng').fill('Phiếu xưởng mẫu'); await claimed.getByRole('checkbox', { name: /do lỗi của khách/ }).check();
  check('quản trị thấy tổng trước khi gửi', (await claimed.getByRole('status').innerText()).includes(dong(CLAIM)), true); await shot(admin, 'ngay-nam-xuong');
  await claimed.getByLabel('Hạn trả bồi thường').fill(day(20)); await claimed.getByLabel('Ghi chú hồ sơ').fill('Gửi khách'); await claimed.getByRole('button', { name: 'Gửi yêu cầu (quản trị viên)' }).click();
  await admin.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  await user.goto(`${web}/user/profile`); const claims = user.getByRole('region', { name: 'Yêu cầu bồi thường của tôi' }); await claims.getByText(/Hạn trả/).waitFor();
  check('khách thấy riêng tiền sửa, bảo hiểm trả, ngày nằm xưởng, tổng và hạn trả lời', [dong(DAMAGE), dong(300000), dong(WORKSHOP), dong(CLAIM), 'Hỏi thêm hoặc không đồng ý'].map((t => n => t.includes(n))(await claims.innerText())), [true, true, true, true, true]); await shot(user, 'boi-thuong');

  // 4. Completion waits for both debts.
  const finish = async () => { const form = await actOn(s, 'COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); return form; };
  await staff.reload(); await tab(staff, 'Thanh toán'); const debt = staff.getByRole('form', { name: 'Xử lý công nợ vượt hạn' }); await debt.waitFor();
  check('còn nợ khoản trễ và phụ phí thì chưa có nút hoàn tất', await staff.getByLabel('Chuyển trạng thái').count(), 0);
  await debt.getByLabel('Số tiền').fill(String(OWED)); await debt.getByLabel('Tham chiếu phiếu thu').fill('MAU-THU'); await debt.getByLabel('Lý do').fill('Thu khoản trễ');
  await debt.getByRole('button', { name: 'Kiểm tra ghi nhận' }).click(); await debt.getByRole('button', { name: 'Xác nhận ghi nhận' }).click(); await staff.getByRole('heading', { name: /Đã thu đủ/ }).first().waitFor();
  check('đã thu đủ khoản trễ và phụ phí', (await booking()).returnSettlement.outstandingAmount, 0);
  await (await finish()).getByRole('alert').waitFor(); check('còn bồi thường thì chưa hoàn tất được', (await booking()).status, 'RETURNED');
  await staff.reload(); await tab(staff, 'Sự cố'); const paid = staff.getByRole('form', { name: 'Xử lý bồi thường' }); await paid.getByLabel('Căn cứ thanh toán').fill('Phiếu thu mẫu');
  await paid.getByRole('button', { name: 'Lưu xử lý bồi thường' }).click(); await paid.waitFor({ state: 'detached' });
  await admin.reload(); await tab(admin, 'Sự cố'); await claimed.getByLabel('Ghi chú đóng hồ sơ').fill('Xong'); await claimed.getByRole('button', { name: 'Đóng hồ sơ' }).click(); await admin.getByText(/Đã cập nhật hồ sơ sự cố/).waitFor();
  await claimed.getByRole('button', { name: 'Lịch sử' }).click(); await claimed.getByRole('listitem').first().waitFor();
  check('hồ sơ sự cố đã đóng', (await incident()).status, 'CLOSED');
  await (await finish()).waitFor({ state: 'detached' }); check('đơn hoàn tất', (await booking()).status, 'COMPLETED');
  await user.goto(`${web}/user/bookings/${id}/invoice`); await user.getByRole('heading', { level: 1, name: 'Hóa đơn thuê xe' }).waitFor(); await user.waitForLoadState('networkidle'); await shot(user, 'hoa-don-tre');
  check('hóa đơn có tiền thuê, tiền thiếu nhiên liệu, vệ sinh đã giảm và tổng', [TOTAL, FUEL, KEPT, TOTAL + OWED].map((t => n => t.includes(dong(n)))(await user.locator('main').innerText())), [true, true, true, true]);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...admin.problems], []);
});
