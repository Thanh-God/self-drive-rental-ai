// Core rental flow, clicked through the real screens: licence -> booking -> approval -> contract -> rent -> handover ->
// extension -> return -> completion -> invoice. The API is used only to read back what the screens claim.
const { web, check, day, vn, dong, call, open, login, run, shot, savePdf, mailbox } = require('./lib.cjs');
const { start, licence, request, review, actOn, acceptContract, payRent, handOver, previewReturn } = require('./steps.cjs');
const DAILY = 650000, CAR = 'v1'; // Toyota Vios of the sample data

run('core', async browser => {
  const s = await start(browser), { user, staff, userToken, otherStaff, adminToken } = s;
  let id; const booking = () => s.booking(id), free = (from, to) => s.free(CAR, from, to);

  // 1. The customer declares a licence and its two photos.
  await licence(s); const mails = mailbox();

  // Admin enters the child seats of the branch; none are offered before that.
  const admin = await open(browser); await login(admin, 'admin'); await admin.goto(`${web}/admin/branches`);
  const stock = admin.getByRole('form', { name: /^Ghế trẻ em Đà Nẵng/ }); await stock.getByLabel('Ghế có đai').fill('1'); await stock.getByLabel('Đệm nâng').fill('1');
  await stock.getByRole('button', { name: 'Lưu số ghế' }).click(); await admin.getByText(/Đã lưu số ghế trẻ em/).waitFor(); await shot(admin, 'so-ghe-tre-em');

  // 2. Quote and request: today, two days, with one of each child seat.
  check('xe rảnh trước khi đặt', await free(day(1), day(3)), true);
  id = await request(s, CAR, day(0), day(2), async quote => {
    check('báo giá 2 ngày đúng tiền', (await quote.innerText()).includes(dong(2 * DAILY)), true);
    const trip = user.getByRole('form', { name: 'Chuyến đi thuê xe' });
    for (const kind of [/Ghế có đai/, /Đệm nâng/]) await trip.getByLabel(kind).selectOption('1');
    await trip.getByRole('button', { name: 'Kiểm tra lịch & báo giá' }).click(); await quote.getByText(/1 ghế có đai, 1 đệm nâng/).waitFor();
    check('ghế trẻ em miễn phí', (await quote.innerText()).includes(dong(2 * DAILY)), true);
    await shot(user, 'chon-ghe-tre-em'); await user.setViewportSize({ width: 390, height: 844 }); await shot(user, 'chon-ghe-tre-em-dien-thoai'); await user.setViewportSize({ width: 1440, height: 1000 });
  });
  check('đơn mới chờ xác nhận', (await booking()).status, 'PENDING'); check('xe đã được giữ lịch', await free(day(1), day(3)), false);
  check('chi nhánh khác và người lạ không xem được đơn', [(await call(otherStaff, `/bookings/${id}`)).status >= 403, (await call(null, `/bookings/${id}`)).status], [true, 401]);

  // 3. Staff checks the photos, then confirms; the contract appears.
  await review(s, id);
  let form = await actOn(s, 'CONFIRMED'); await form.getByRole('button', { name: 'Xác nhận đơn thuê' }).click();
  await staff.locator('select option[value=IN_PROGRESS]').waitFor({ state: 'attached' });
  check('đơn đã xác nhận', (await booking()).status, 'CONFIRMED'); await mails.arrived('Đơn thuê đã được xác nhận');

  // 4. No handover before the contract is accepted and the rent recorded.
  form = await actOn(s, 'IN_PROGRESS');
  check('chưa đồng ý hợp đồng, chưa thu tiền thì nút giao xe khóa', await form.locator('button.btn').isDisabled(), true);
  // The contract opens with the key points, carries its own licence copy and prints as a clean document.
  const paper = `${web}/user/bookings/${id}/contract`; await user.goto(paper);
  const copies = user.locator('.contract-license img'); await copies.nth(1).waitFor();
  check('hợp đồng có điều cần nhớ, 16 điều và hai mặt GPLX', [await user.locator('.contract-highlights li').count() > 5, await user.locator('.contract-article').count(), await copies.count()], [true, 16, 2]);
  await shot(user, 'hop-dong'); await user.setViewportSize({ width: 390, height: 844 });
  check('hợp đồng không tràn ngang trên điện thoại', await user.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await shot(user, 'hop-dong-dien-thoai'); await user.setViewportSize({ width: 1440, height: 1000 }); await user.emulateMedia({ media: 'print' });
  check('bản in chỉ có hợp đồng, không có menu và nút', [await user.locator('nav:visible, footer:visible, button:visible').count(), await user.getByTestId('contract-number').isVisible()], [0, true]);
  await savePdf(user, 'hop-dong'); await user.emulateMedia({ media: null });
  const copyUrl = `/bookings/${id}/contract/license/front`;
  check('bản sao GPLX: người chưa đăng nhập, chi nhánh khác và quản trị không mở được', await Promise.all([null, otherStaff, adminToken].map(async token => (await call(token, copyUrl)).status)), [401, 404, 403]);
  await acceptContract(s, id); await payRent(s);
  check('đã ghi nhận tiền thuê', (await booking()).rentalBalance.status, 'RECORDED');

  // One more driver: declared by the customer, sent back once, approved; the contract then names them and is accepted again.
  await user.goto(`${web}/user/bookings/${id}`); const second = page => page.getByRole('region', { name: 'Người lái thứ hai' }), photo = `/bookings/${id}/second-driver/license/front`;
  const declare = async () => {
    const form = user.getByRole('form', { name: 'Khai người lái thứ hai' }), image = await user.screenshot({ clip: { x: 0, y: 0, width: 320, height: 200 } });
    await form.getByLabel('Họ tên như trên GPLX').fill('Trần Thị Lái Hai'); await form.getByLabel('Số GPLX').fill('SECOND-NOT-REAL'); await form.getByRole('textbox', { name: 'Ngày hết hạn' }).fill('31/12/2035');
    for (const side of ['trước', 'sau']) await form.getByLabel(`Ảnh GPLX mặt ${side}`).setInputFiles({ name: 'anh.png', mimeType: 'image/png', buffer: image });
    await form.getByLabel(/đã đồng ý cho tôi cung cấp/).check(); return form;
  };
  const answer = async (value, note) => {
    await staff.reload(); await staff.getByRole('tab', { name: 'Giao–nhận & GPLX', exact: true }).click(); const form = staff.getByRole('form', { name: 'Duyệt người lái thứ hai' });
    await form.getByLabel('Kết quả kiểm tra người lái thứ hai').selectOption(value); await form.getByLabel('Nhận xét').fill(note); return form;
  };
  await second(user).getByRole('button', { name: 'Thêm người lái thứ hai' }).click(); let driver = await declare();
  await shot(user, 'khai-nguoi-lai-thu-hai'); await user.setViewportSize({ width: 390, height: 844 }); await shot(user, 'khai-nguoi-lai-thu-hai-dien-thoai'); await user.setViewportSize({ width: 1440, height: 1000 });
  await driver.getByRole('button', { name: 'Gửi chi nhánh duyệt' }).click(); await second(user).getByText('chờ duyệt ảnh', { exact: true }).waitFor();
  check('ảnh người lái thứ hai: người chưa đăng nhập, chi nhánh khác và quản trị không mở được', await Promise.all([null, otherStaff, adminToken].map(async token => (await call(token, photo)).status)), [401, 404, 403]);
  let verdict = await answer('NEEDS_CHANGES', 'Ảnh mờ'); await second(staff).getByRole('button', { name: 'Xem ảnh GPLX người lái thứ hai' }).click(); await second(staff).locator('img').nth(1).waitFor(); await shot(staff, 'duyet-nguoi-lai-thu-hai');
  await verdict.getByRole('button', { name: 'Lưu kết quả' }).click(); await verdict.waitFor({ state: 'detached' });
  await user.reload(); await second(user).getByText('Cần khai lại: Ảnh mờ').waitFor(); await second(user).getByRole('button', { name: 'Khai lại' }).click(); driver = await declare();
  await driver.getByRole('button', { name: 'Gửi chi nhánh duyệt' }).click(); await second(user).getByText('chờ duyệt ảnh', { exact: true }).waitFor();
  verdict = await answer('APPROVED', 'Ảnh rõ'); await verdict.getByRole('button', { name: 'Lưu kết quả' }).click(); await verdict.waitFor({ state: 'detached' });
  form = await actOn(s, 'IN_PROGRESS'); await staff.getByText(/Chưa giao xe được: khách chưa bấm Đồng ý hợp đồng/).waitFor(); check('thêm người lái thì phải đồng ý hợp đồng mới trước khi giao xe', await form.locator('button.btn').isDisabled(), true);
  await acceptContract(s, id); check('hợp đồng mới có tên người lái thứ hai', (await user.getByTestId('contract-document').innerText()).includes('chỉ bạn và người lái thứ hai Trần Thị Lái Hai được lái'), true); await shot(user, 'hop-dong-hai-nguoi-lai');
  await user.goto(`${web}/user/bookings/${id}`); await second(user).getByText('đã duyệt', { exact: true }).waitFor(); await shot(user, 'nguoi-lai-thu-hai-da-duyet');
  await staff.reload(); await staff.getByText('Ghế trẻ em', { exact: true }).waitFor(); await actOn(s, 'IN_PROGRESS'); await staff.getByText(/Người lái thứ hai Trần Thị Lái Hai có mặt/).waitFor(); await staff.getByText(/Đã giao ghế trẻ em: 1 ghế có đai, 1 đệm nâng/).waitFor(); await shot(staff, 'giao-xe-co-ghe');
  await handOver(s, 12000);
  await staff.getByRole('form', { name: 'Ghi nhận trả xe' }).waitFor(); check('đang thuê', (await booking()).status, 'IN_PROGRESS');

  // 5. Extension by one day: only the recorded money moves the return day.
  await user.goto(`${web}/user/bookings/${id}`); await user.locator('.trip-steps').waitFor();
  check('vạch tiến độ dừng ở bước nhận xe', [await user.locator('.trip-steps .is-done').count(), await user.locator('.trip-steps [aria-current=step]').innerText()], [3, 'Nhận xe']);
  await shot(user, 'dang-thue'); await user.setViewportSize({ width: 390, height: 844 }); await shot(user, 'dang-thue-dien-thoai'); await user.setViewportSize({ width: 1440, height: 1000 });
  const more = page => page.getByRole('region', { name: 'Gia hạn thuê' });
  await more(user).getByRole('textbox', { name: 'Ngày trả mới' }).fill(vn(day(3))); await more(user).getByRole('button', { name: 'Xem giá gia hạn' }).click();
  await more(user).getByRole('checkbox').check(); await more(user).getByRole('button', { name: 'Gửi yêu cầu gia hạn' }).click();
  await more(user).getByRole('heading', { name: /Chờ chi nhánh trả duyệt/ }).waitFor();
  await staff.reload(); await more(staff).getByRole('button', { name: 'Duyệt gia hạn' }).click();
  const pay = staff.getByRole('form', { name: 'Ghi nhận tiền gia hạn' }); await pay.waitFor();
  check('duyệt xong ngày trả chưa đổi', (await booking()).endAt.slice(0, 10), day(2)); await mails.arrived('Yêu cầu gia hạn đã được duyệt');
  await pay.getByRole('checkbox').check(); await pay.getByRole('button', { name: 'Ghi nhận và gia hạn' }).click(); await more(staff).getByRole('heading', { name: /Đã gia hạn/ }).waitFor();
  let now = await booking(); check('gia hạn đổi ngày trả và tổng tiền', [now.endAt.slice(0, 10), now.rentalDays, now.total], [day(3), 3, 3 * DAILY]); await mails.arrived('Đã gia hạn thuê xe');

  // 6. Return, completion, invoice.
  const seats = staff.getByRole('group', { name: 'Ghế trẻ em nhận lại' }); await seats.getByLabel('Số ghế có đai nhận lại').selectOption('1'); await seats.getByLabel('Số đệm nâng nhận lại').selectOption('0');
  await seats.getByText(/Thiếu ghế/).waitFor(); await shot(staff, 'nhan-lai-thieu-ghe');
  const back = await previewReturn(s, 12150); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click();
  await staff.locator('select option[value=COMPLETED]').waitFor({ state: 'attached' });
  const records = (await call(userToken, `/bookings/${id}`)).body.records.map(r => `${r.kind} ${r.child_seats}+${r.booster_seats}`).sort();
  check('biên bản ghi đủ số ghế giao và nhận lại', records, ['HANDOVER 1+1', 'RETURN 1+0']);
  form = await actOn(s, 'COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); await form.waitFor({ state: 'detached' });
  now = await booking(); check('đơn hoàn tất', now.status, 'COMPLETED'); check('xe rảnh lại sau khi hoàn tất', await free(day(4), day(5)), true);
  await user.goto(`${web}/user/bookings/${id}/invoice`); await user.getByRole('heading', { level: 1, name: 'Hóa đơn thuê xe' }).waitFor(); await user.waitForLoadState('networkidle');
  check('hóa đơn đủ tiền 3 ngày', (await user.locator('main').innerText()).includes(dong(3 * DAILY)), true); await shot(user, 'hoa-don');
  check('quản trị thấy đúng một đơn', (await call(adminToken, '/bookings')).body.filter(b => b.id === id).length, 1);
  check('mỗi mail chỉ gửi một lần', await mails.all(), ['Đơn thuê đã được xác nhận', 'Yêu cầu gia hạn đã được duyệt', 'Đã gia hạn thuê xe']);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...admin.problems], []);
});
