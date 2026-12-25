// The booked car breaks down before pickup: staff offers another car, the customer accepts, the contract is issued again;
// then the shop cancels and the deposit goes back in full.
const { web, check, day, call, run, shot, mailbox } = require('./lib.cjs');
const { tab, detail, start, licence, request, review, actOn, askDeposit, receive, acceptContract } = require('./steps.cjs');
const CAR = 'v1', OTHER = 'v3', TOTAL = 2 * 650000, DEPOSIT = TOTAL * 0.3;

run('swap', async browser => {
  const s = await start(browser), { user, staff, userToken } = s; await licence(s);
  const mails = mailbox();
  const id = await request(s, CAR, day(3), day(5)), booking = () => s.booking(id);
  await review(s, id); await askDeposit(s); await mails.arrived('Đơn đã được duyệt, mời đóng cọc'); await receive(s, DEPOSIT, 'MAU-DOIXE');
  check('đơn đã xác nhận', (await booking()).status, 'CONFIRMED'); await mails.arrived('Đơn thuê đã được xác nhận'); await acceptContract(s, id);
  const named = async () => { const text = JSON.stringify((await call(userToken, `/bookings/${id}/contract`)).body); return ['Toyota Vios', 'Hyundai Accent'].map(car => text.includes(car)); };
  const before = await named();

  // 1. The car goes to maintenance: the screen warns about the booking it can no longer serve.
  await staff.goto(`${web}/staff/fleet`); const car = staff.getByLabel('Thao tác xe Toyota Vios');
  await car.getByRole('button', { name: 'Bảo trì', exact: true }).click();
  const ask = staff.getByRole('dialog').or(staff.getByRole('alertdialog')); await ask.waitFor(); await shot(staff, 'bao-tri');
  check('cảnh báo có đơn bị ảnh hưởng', /1 đơn/.test(await ask.innerText()), true);
  await ask.getByRole('button').last().click(); await car.getByRole('button', { name: 'Đơn bị ảnh hưởng' }).waitFor();

  // 2. Staff offers the other car, the customer accepts; the price stays and the new contract must be accepted again.
  await detail(staff, 'staff', id); await staff.getByRole('button', { name: 'Tìm xe thay thế' }).click();
  const offer = staff.getByRole('form', { name: 'Đề xuất xe thay thế' });
  await offer.getByRole('radio', { name: /Hyundai Accent/ }).check(); await offer.getByLabel('Lý do đổi xe').fill('Xe cũ đang sửa');
  await offer.getByRole('button', { name: 'Gửi đề xuất cho khách' }).click(); await offer.waitFor({ state: 'detached' });
  check('khách chưa đồng ý thì đơn giữ xe cũ', (await booking()).vehicleId, CAR); await mails.arrived('Đề nghị đổi sang xe khác');
  await detail(user, 'user', id); const answer = user.getByRole('region', { name: 'Đề xuất đổi xe' }); await answer.waitFor(); await shot(user, 'doi-xe');
  await answer.getByRole('button', { name: 'Đồng ý đổi xe' }).click(); await user.getByTestId('vehicle-swap-status').waitFor();
  check('đổi xe giữ nguyên tổng tiền', [(await booking()).vehicleId, (await booking()).total], [OTHER, TOTAL]);
  check('hợp đồng phát hành lại theo xe mới', [before, (await named())[1]], [[true, false], true]);
  await staff.reload(); await staff.getByLabel('Chuyển trạng thái').waitFor();
  await acceptContract(s, id);

  // 3. The shop cannot hand over after all and cancels: full refund, both cars' days are free again.
  await detail(staff, 'staff', id); const form = await actOn(s, 'CANCELLED'); await form.getByLabel('Lý do').fill('Không còn xe phù hợp');
  await form.getByLabel(/Nguyên nhân hủy/).selectOption('BUSINESS'); await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Xác nhận hủy đơn' }).click(); await form.waitFor({ state: 'detached' });
  const refunds = (await call(userToken, `/bookings/${id}/deposit`)).body.refunds;
  check('cửa hàng hủy thì hoàn đủ cọc', [(await booking()).status, refunds.reduce((t, r) => t + r.amount, 0)], ['CANCELLED', DEPOSIT]);
  check('xe thay thế rảnh lại', await s.free(OTHER, day(3), day(5)), true);
  await staff.goto(`${web}/staff/fleet`); await car.getByRole('button', { name: 'Hoạt động', exact: true }).click();
  await car.getByRole('button', { name: 'Bảo trì', exact: true }).and(staff.locator(':enabled')).waitFor();
  check('xe cũ hoạt động lại', await s.free(CAR, day(3), day(5)), true);
  check('mỗi mail chỉ gửi một lần', await mails.all(), ['Đơn đã được duyệt, mời đóng cọc', 'Đơn thuê đã được xác nhận', 'Đề nghị đổi sang xe khác', 'Đơn thuê đã hủy']);
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems], []);
});
