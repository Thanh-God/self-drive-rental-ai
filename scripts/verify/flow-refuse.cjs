// The answers that are not "yes", and the corrections: licence sent back, booking refused, second driver taken off, another car declined,
// rent recorded by mistake and undone, rent paid back, extension withdrawn and refused, a penalty Admin does not allow.
const { web, check, day, vn, dong, call, open, run, shot } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, askDeposit, receive, acceptContract, payRent, handOver, previewReturn, sixPhotos } = require('./steps.cjs');
const CAR = 'v1', OTHER = 'v3', TOTAL = 2 * 650000, DEPOSIT = TOTAL * 0.3, REST = TOTAL - DEPOSIT, PENALTY = 200000, EXTRA = 100000;

run('refuse', async browser => {
  const s = await start(browser), { user, staff, userToken } = s, admin = await open(browser, s.adminToken); await licence(s);
  const read = async id => (await call(userToken, `/bookings/${id}`)).body, region = (page, name) => page.getByRole('region', { name, exact: true });

  // 1. The licence photos are sent back with a reason; the customer sends new ones.
  let id = await request(s, CAR, day(40), day(42)); await detail(staff, 'staff', id); await tab(staff, 'Giao–nhận & GPLX');
  const checkup = region(staff, 'Ảnh GPLX'); await checkup.getByRole('button', { name: 'Xem hai mặt GPLX' }).click(); await checkup.locator('img').nth(1).waitFor();
  await checkup.getByLabel('Kết quả kiểm tra').selectOption('NEEDS_CHANGES'); await checkup.getByLabel('Nhận xét kiểm tra').fill('Ảnh bị lóa'); await checkup.getByRole('button', { name: 'Lưu kiểm tra hồ sơ' }).click(); await checkup.getByText('Kết quả kiểm tra: Ảnh bị lóa').waitFor(); await staff.getByText(/Đã lưu kết quả kiểm tra hồ sơ/).first().waitFor();
  await user.goto(`${web}/user/profile?tab=license`); const mine = region(user, 'Ảnh GPLX'); await mine.getByText('Kết quả kiểm tra: Ảnh bị lóa').waitFor(); await shot(user, 'gplx-tra-lai');
  await mine.getByRole('button', { name: 'Xem hai mặt GPLX' }).click(); await mine.locator('img').nth(1).waitFor();
  const image = await user.screenshot({ clip: { x: 0, y: 0, width: 340, height: 210 } });
  for (const side of ['front', 'back']) await mine.locator(`[name=${side}]`).setInputFiles({ name: `${side}.png`, mimeType: 'image/png', buffer: image });
  await mine.getByRole('button', { name: 'Lưu hai mặt ảnh GPLX' }).click(); await user.getByText(/Đã lưu hai mặt ảnh GPLX/).first().waitFor();
  check('khách gửi lại ảnh thì chờ duyệt lại, lý do cũ hết', await mine.getByText('Ảnh bị lóa').count(), 0);

  // 2. The branch refuses the booking: the days are free again and the customer reads why.
  check('đơn chờ duyệt đang giữ xe', await s.free(CAR, day(40), day(42)), false); await detail(staff, 'staff', id);
  let form = await actOn(s, 'REJECTED'); await form.getByLabel('Lý do').fill('Xe cần sửa dài ngày'); await form.locator('button.btn, button.btn-danger').first().click(); await form.waitFor({ state: 'detached' });
  check('đơn bị từ chối, xe rảnh lại', [(await s.booking(id)).status, await s.free(CAR, day(40), day(42))], ['REJECTED', true]);
  await detail(user, 'user', id); await user.getByText('Lịch sử trạng thái').click(); await user.getByText('Xe cần sửa dài ngày').first().waitFor(); await shot(user, 'don-bi-tu-choi');

  // 3. A second driver is declared, then taken off by the customer.
  id = await request(s, CAR, day(20), day(22)); const second = region(user, 'Người lái thứ hai');
  await second.getByRole('button', { name: 'Thêm người lái thứ hai' }).click(); form = user.getByRole('form', { name: 'Khai người lái thứ hai' });
  await form.getByLabel('Họ tên như trên GPLX').fill('Trần Thị Lái Hai'); await form.getByLabel('Số GPLX').fill('SECOND-NOT-REAL'); await form.getByRole('textbox', { name: 'Ngày hết hạn' }).fill('31/12/2035');
  for (const side of ['trước', 'sau']) await form.getByLabel(`Ảnh GPLX mặt ${side}`).setInputFiles({ name: 'anh.png', mimeType: 'image/png', buffer: image });
  await form.getByLabel(/đã đồng ý cho tôi cung cấp/).check(); await form.getByRole('button', { name: 'Gửi chi nhánh duyệt' }).click(); await second.getByText('chờ duyệt ảnh', { exact: true }).waitFor();
  await second.getByRole('button', { name: 'Bỏ người lái thứ hai' }).click(); await user.getByRole('form', { name: 'Bỏ người lái thứ hai' }).getByRole('button', { name: 'Bỏ khỏi đơn' }).click(); await second.getByRole('button', { name: 'Thêm người lái thứ hai' }).waitFor();
  check('bỏ người lái thứ hai thì ảnh cũng không còn', (await call(s.staffToken, `/bookings/${id}/second-driver/license/front`)).status, 404);

  // 4. Rent recorded by mistake: only Admin undoes it, and it can be recorded again.
  await review(s, id); await askDeposit(s); await receive(s, DEPOSIT, 'MAU-TUCHOI'); await acceptContract(s, id); await detail(staff, 'staff', id); await payRent(s);
  const rent = async () => { const b = await s.booking(id); return [b.rentalBalance.status, b.rentalBalance.dueAmount]; }; check('đã ghi nhận tiền thuê', (await rent())[0], 'RECORDED');
  check('nhân viên không có nút đảo bản ghi', await staff.getByRole('button', { name: 'Đảo bản ghi' }).count(), 0);
  await detail(admin, 'admin', id); await tab(admin, 'Thanh toán'); const undo = admin.getByRole('form', { name: 'Đảo bản ghi phần tiền thuê còn lại' });
  await undo.getByLabel('Lý do đảo').fill('Ghi nhầm đơn'); await undo.getByRole('button', { name: 'Đảo bản ghi' }).click(); await undo.waitFor({ state: 'detached' }); check('đảo xong lại còn phải thu', await rent(), ['DUE', REST]);
  await detail(staff, 'staff', id); await payRent(s); check('ghi nhận lại được', (await rent())[0], 'RECORDED');

  // 5. The car breaks down and the customer does not want the other one: the booking keeps its car until the branch cancels and pays everything back.
  await staff.goto(`${web}/staff/fleet`); const car = staff.getByLabel('Thao tác xe Toyota Vios'); await car.getByRole('button', { name: 'Bảo trì', exact: true }).click();
  await staff.getByRole('dialog').or(staff.getByRole('alertdialog')).getByRole('button').last().click(); await car.getByRole('button', { name: 'Đơn bị ảnh hưởng' }).waitFor();
  await detail(staff, 'staff', id); await staff.getByRole('button', { name: 'Tìm xe thay thế' }).click(); const offer = staff.getByRole('form', { name: 'Đề xuất xe thay thế' });
  await offer.getByRole('radio', { name: /Hyundai Accent/ }).check(); await offer.getByLabel('Lý do đổi xe').fill('Xe đang sửa'); await offer.getByRole('button', { name: 'Gửi đề xuất cho khách' }).click(); await offer.waitFor({ state: 'detached' });
  await detail(user, 'user', id); const ask = region(user, 'Đề xuất đổi xe'); await ask.getByRole('button', { name: 'Không đồng ý' }).click(); await ask.waitFor({ state: 'detached' });
  check('từ chối đổi xe: đơn giữ xe cũ, xe kia vẫn rảnh', [(await s.booking(id)).vehicleId, await s.free(OTHER, day(20), day(22))], [CAR, true]);
  await staff.reload(); await staff.getByText('Khách không đồng ý đổi xe').first().waitFor();
  form = await actOn(s, 'CANCELLED'); await form.getByLabel('Lý do').fill('Không còn xe phù hợp'); await form.getByLabel(/Nguyên nhân hủy/).selectOption('BUSINESS'); await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Xác nhận hủy đơn' }).click(); await form.waitFor({ state: 'detached' });
  const back = (await call(userToken, `/bookings/${id}/deposit`)).body.refunds.reduce((sum, r) => sum + r.amount, 0), owed = (await s.booking(id)).rentalBalance;
  check('hủy do cửa hàng: phải hoàn đủ cọc và tiền thuê', [back, owed.status, owed.refund.amount], [DEPOSIT, 'REFUND_DUE', REST]);
  await admin.reload(); await tab(admin, 'Thanh toán'); const repay = admin.getByRole('form', { name: 'Ghi nhận hoàn tiền thuê' }); check('quản trị thấy đúng số phải hoàn', (await repay.innerText()).includes(dong(REST)), true);
  await repay.getByRole('checkbox').check(); await repay.getByRole('button', { name: 'Ghi nhận đã hoàn' }).click(); await repay.waitFor({ state: 'detached' }); check('đã hoàn tiền thuê', (await rent())[0], 'REFUNDED');
  await detail(user, 'user', id); await shot(user, 'don-huy-da-hoan');
  await staff.goto(`${web}/staff/fleet`); await car.getByRole('button', { name: 'Hoạt động', exact: true }).click(); await car.getByRole('button', { name: 'Bảo trì', exact: true }).and(staff.locator(':enabled')).waitFor();

  // 6. On the road: one extension withdrawn by the customer, one refused by the branch; neither moves the return day.
  id = await request(s, OTHER, day(0), day(2)); await review(s, id); await askDeposit(s); await receive(s, EXTRA, 'MAU-LE');
  // A first transfer is only part of the deposit and the customer wants it back: Admin asks for the refund, then decides on it.
  await admin.goto(`${web}/admin/payments`); const money = async () => (await call(s.adminToken, '/admin/payments')).body, paid = (await money()).payments.find(p => p.bookingId === id), sure = () => admin.getByRole('dialog', { name: 'Xác nhận thao tác hoàn tiền' }).getByRole('button', { name: 'Xác nhận thao tác' }).click();
  const got = region(admin, `Khoản nhận ${paid.id}`); await got.getByRole('button', { name: 'Tạo yêu cầu hoàn phần chưa áp dụng' }).click(); const more2 = region(admin, 'Tạo yêu cầu hoàn thủ công');
  await more2.getByLabel(/Số tiền yêu cầu hoàn/).fill(String(EXTRA + 1)); await more2.getByLabel('Lý do yêu cầu hoàn').fill('Khách chuyển nhầm'); await more2.getByRole('button', { name: 'Tạo yêu cầu hoàn' }).click();
  const over = await call(s.adminToken, '/admin/refunds/create-manual', 'POST', { paymentId: paid.id, amount: EXTRA + 1, reason: 'Thử' }); // past the form, straight to the server
  check('không yêu cầu hoàn quá số đã nhận', [over.status, (await money()).refunds.filter(r => r.bookingId === id).length], [400, 0]);
  await more2.getByLabel(/Số tiền yêu cầu hoàn/).fill(String(EXTRA)); await more2.getByRole('button', { name: 'Tạo yêu cầu hoàn' }).click(); await sure(); await got.getByText(/Đã có yêu cầu hoàn thủ công/).waitFor();
  const asked = (await money()).refunds.find(r => r.bookingId === id), line = region(admin, `Yêu cầu hoàn ${asked.id}`); await line.getByLabel('Lý do quyết định').fill('Đúng số đã nhận'); await line.getByRole('button', { name: 'Duyệt khoản hoàn' }).click(); await sure(); await line.getByRole('button', { name: /Bắt đầu xử lý hoàn/ }).waitFor();
  check('khoản chuyển lẻ được duyệt hoàn', (await money()).refunds.filter(r => r.bookingId === id).map(r => [r.status, r.amount]), [['APPROVED', EXTRA]]); check('đơn vẫn chờ đủ cọc', (await s.booking(id)).status, 'PENDING');
  await staff.reload(); await tab(staff, 'Thanh toán'); await receive(s, DEPOSIT, 'MAU-GIAHAN'); await acceptContract(s, id); await detail(staff, 'staff', id); await payRent(s);
  await sixPhotos(staff, staff.getByRole('form', { name: 'Chụp ảnh trước khi giao' })); await staff.getByTestId('condition-awaiting').waitFor();
  await detail(user, 'user', id); const seen = user.getByRole('form', { name: 'Xác nhận hiện trạng xe' }); await seen.getByLabel('Đúng hiện trạng xe').check(); await seen.getByRole('button', { name: 'Gửi phản hồi' }).click(); await user.getByTestId('condition-response').waitFor();
  await staff.reload(); await handOver(s, 9000); await staff.getByRole('form', { name: 'Ghi nhận trả xe' }).waitFor(); await user.reload();
  const more = page => region(page, 'Gia hạn thuê'), wish = async () => {
    await more(user).getByRole('textbox', { name: 'Ngày trả mới' }).fill(vn(day(3))); await more(user).getByRole('button', { name: 'Xem giá gia hạn' }).click();
    await more(user).getByRole('checkbox').check(); await more(user).getByRole('button', { name: 'Gửi yêu cầu gia hạn' }).click(); await more(user).getByRole('button', { name: 'Rút yêu cầu' }).waitFor();
  };
  const trip = async () => { const b = await s.booking(id); return [b.endAt.slice(0, 10), b.total]; }, before = await trip();
  await wish(); await more(user).getByRole('button', { name: 'Rút yêu cầu' }).click(); await more(user).getByRole('heading', { name: /Khách đã rút yêu cầu/ }).waitFor(); await wish();
  await staff.reload(); const no = staff.getByRole('form', { name: 'Từ chối gia hạn' }); await no.getByLabel(/Lý do từ chối/).fill('Xe đã có lịch bảo dưỡng'); await no.getByRole('button', { name: 'Từ chối gia hạn' }).click(); await more(staff).getByRole('heading', { name: /Chi nhánh không duyệt/ }).waitFor();
  await user.reload(); await more(user).getByText('Xe đã có lịch bảo dưỡng').waitFor(); await shot(user, 'gia-han-bi-tu-choi'); check('gia hạn không được duyệt thì ngày trả và tiền giữ nguyên', await trip(), before);

  // 7. Return; of two extra penalties Admin allows one, and only that one is owed.
  await sixPhotos(staff, staff.getByRole('form', { name: 'Chụp ảnh khi nhận trả' })); await region(staff, 'Ảnh nhận trả').or(staff.getByRole('region', { name: /Ảnh nhận trả/ })).first().waitFor();
  const receipt = await previewReturn(s, 9100); await receipt.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await receipt.waitFor({ state: 'detached' });
  const fines = async () => (await s.booking(id)).returnAssessment.otherPenalties.map(p => p.status), propose = async (amount, why) => {
    await staff.reload(); await tab(staff, 'Thanh toán'); const f = staff.getByRole('form', { name: 'Đề nghị phạt khác' }); await f.getByLabel(/Số tiền phạt khác/).fill(String(amount)); await f.getByLabel('Lý do đề nghị phạt').fill(why); await f.getByRole('button', { name: 'Gửi Admin duyệt' }).click(); await staff.getByText(why, { exact: true }).waitFor();
  };
  await propose(PENALTY, 'Mất thẻ xe'); await detail(admin, 'admin', id); await tab(admin, 'Thanh toán'); await admin.getByLabel('Lý do từ chối khoản phạt').fill('Đã tìm thấy thẻ'); await admin.getByRole('button', { name: 'Từ chối khoản phạt' }).click(); await admin.getByText('Lý do quyết định: Đã tìm thấy thẻ').waitFor();
  check('khoản phạt bị từ chối thì khách không nợ', [await fines(), (await s.booking(id)).returnSettlement.outstandingAmount], [['REJECTED'], 0]);
  await propose(PENALTY, 'Hút thuốc trong xe'); await admin.reload(); await tab(admin, 'Thanh toán'); await admin.getByRole('button', { name: 'Duyệt khoản phạt' }).click(); await admin.getByRole('button', { name: 'Duyệt khoản phạt' }).waitFor({ state: 'detached' });
  check('khoản được duyệt thành tiền phải thu', [await fines(), (await s.booking(id)).returnSettlement.outstandingAmount], [['REJECTED', 'APPROVED'], PENALTY]); await shot(admin, 'phat-khac');
  await staff.reload(); await tab(staff, 'Thanh toán'); const debt = staff.getByRole('form', { name: 'Xử lý công nợ vượt hạn' }); await debt.getByLabel('Số tiền').fill(String(PENALTY)); await debt.getByLabel('Tham chiếu phiếu thu').fill('MAU-PHAT'); await debt.getByLabel('Lý do').fill('Thu khoản phạt');
  await debt.getByRole('button', { name: 'Kiểm tra ghi nhận' }).click(); await debt.getByRole('button', { name: 'Xác nhận ghi nhận' }).click(); await staff.getByRole('heading', { name: /Đã thu đủ/ }).first().waitFor();
  form = await actOn(s, 'COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); await form.waitFor({ state: 'detached' }); check('đơn hoàn tất', (await read(id)).booking.status, 'COMPLETED');
  // The idle car is photographed again; the customer sees the newest photos on its page.
  await staff.goto(`${web}/staff/fleet`); const idle = staff.locator('article').filter({ hasText: 'Hyundai Accent' }); await idle.getByRole('button', { name: 'Chụp ảnh hiện trạng' }).click();
  await sixPhotos(staff, staff.getByRole('form', { name: 'Ảnh hiện trạng Hyundai Accent' })); await staff.getByText('Đã lưu ảnh hiện trạng của Hyundai Accent.').waitFor();
  await user.goto(`${web}/vehicles/${OTHER}`); const now = region(user, 'Hiện trạng gần nhất'); await now.locator('img').nth(5).waitFor(); check('khách thấy đủ 6 ảnh hiện trạng', await now.locator('img').count(), 6); await shot(user, 'anh-hien-trang');
  check('không có lỗi trang hoặc lỗi máy chủ', [user, staff, admin].flatMap(p => p.problems), []);
});
