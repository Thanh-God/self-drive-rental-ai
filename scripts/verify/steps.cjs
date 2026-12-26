// Steps several flows share, each done through the real screens.
const { assert, web, call, open, tokenOf } = require('./lib.cjs');
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const detail = (page, area, id) => page.goto(`${web}/${area}/bookings/${id}`);
const picture = (page, extra = 0) => page.screenshot({ clip: { x: 0, y: 0, width: 320 + extra, height: 200 } });

/** Signed-in customer and Đà Nẵng staff pages plus the tokens used to read results back. */
async function start(browser) {
  // The sign-in form itself is used by core, pages and account.
  const [userToken, staffToken, otherStaff, adminToken] = await Promise.all(['user', 'dn', 'hn', 'admin'].map(tokenOf));
  const user = await open(browser, userToken), staff = await open(browser, staffToken);
  const booking = async id => (await call(userToken, `/bookings/${id}`)).body.booking;
  const free = async (car, from, to, branch = 'dn') => (await call(null, `/vehicles/search?pickupDate=${from}&returnDate=${to}&pickupBranchId=${branch}&returnBranchId=${branch}`)).body.items.some(x => x.vehicle.id === car);
  return { user, staff, userToken, staffToken, otherStaff, adminToken, booking, free };
}
/** The customer declares a licence and its two photos; a licence left by an earlier flow is kept. */
async function licence({ user, userToken }) {
  const saved = await call(userToken, '/me/license');
  if (saved.status === 200 && saved.body?.photos?.front) return;
  await user.goto(`${web}/user/profile?tab=license`);
  await user.locator('[name=scheme]').selectOption('VN_2025'); await user.locator('[name=licenseClass]').selectOption('B');
  await user.locator('[name=licenseNumber]').fill('SYNTHETIC-NOT-REAL'); await user.locator('[name=expiresOn]').fill('2035-12-31');
  await user.getByRole('button', { name: 'Lưu thông tin GPLX' }).click();
  const photos = user.getByRole('region', { name: 'Ảnh GPLX' }), image = await picture(user);
  await photos.locator('[name=front]').waitFor();
  for (const side of ['front', 'back']) await photos.locator(`[name=${side}]`).setInputFiles({ name: `${side}.png`, mimeType: 'image/png', buffer: image });
  await photos.getByRole('button', { name: 'Lưu hai mặt ảnh GPLX' }).click();
  await photos.getByRole('button', { name: 'Xem hai mặt GPLX' }).waitFor();
}
/** Quote and request, picked up at Đà Nẵng and returned at `back`. `seen(quote)` may check the quote first; `press` sends it. Returns the booking id. */
async function request({ user }, car, from, to, seen, back = 'dn', press = button => button.click()) {
  await user.goto(`${web}/vehicles/${car}`); await user.getByRole('link', { name: 'Kiểm tra giá & lịch' }).or(user.getByRole('button', { name: 'Kiểm tra giá & lịch' })).click();
  const trip = user.getByRole('form', { name: 'Chuyến đi thuê xe' });
  await trip.getByLabel('Ngày nhận').fill(from); await trip.getByLabel('Ngày trả').fill(to);
  await trip.getByLabel('Chi nhánh nhận xe').selectOption('dn'); await trip.getByLabel('Chi nhánh trả xe').selectOption(back);
  // The last slot: for a pickup today the earlier ones have passed, and after 18:00 none is left.
  for (const hour of ['Giờ nhận xe', 'Giờ trả xe']) { const slot = trip.getByLabel(hour); await slot.selectOption({ index: await slot.locator('option').count() - 1 }); }
  await trip.getByRole('button', { name: 'Kiểm tra lịch & báo giá' }).click();
  const quote = user.getByRole('region', { name: 'Báo giá chuyến đi' }); await quote.waitFor();
  if (seen) await seen(quote);
  for (const box of await quote.getByRole('checkbox').all()) await box.check();
  await press(quote.getByRole('button', { name: 'Gửi yêu cầu thuê' }));
  await user.waitForURL(url => /\/user\/bookings\/(?!new)[^/]+$/.test(url.pathname));
  return new URL(user.url()).pathname.split('/').pop();
}
/** Staff opens the booking and approves the licence photos when they still wait for a review. */
async function review({ staff, staffToken }, id) {
  await detail(staff, 'staff', id); await tab(staff, 'Giao–nhận & GPLX');
  if ((await call(staffToken, `/bookings/${id}`)).body.license.photos.status === 'APPROVED') return;
  const photos = staff.getByRole('region', { name: 'Ảnh GPLX' });
  await photos.getByLabel('Kết quả kiểm tra').selectOption('APPROVED'); await photos.getByLabel('Nhận xét kiểm tra').fill('Ảnh mẫu');
  await photos.getByRole('button', { name: 'Lưu kiểm tra hồ sơ' }).click(); await staff.waitForLoadState('networkidle');
}
/** Picks an action beside the tabs and returns its form. */
async function actOn({ staff }, next) {
  await staff.getByLabel('Chuyển trạng thái').selectOption(next);
  return staff.locator('form').filter({ has: staff.getByLabel('Chuyển trạng thái') });
}
async function acceptContract({ user }, id) {
  await user.goto(`${web}/user/bookings/${id}/contract`); const accept = user.getByRole('form', { name: 'Đồng ý hợp đồng' });
  await accept.getByRole('checkbox').check(); await accept.getByRole('button', { name: 'Đồng ý' }).click(); await user.getByTestId('contract-accepted').waitFor();
}
async function payRent({ staff }) {
  await staff.reload(); await tab(staff, 'Thanh toán');
  const rent = staff.getByRole('form', { name: 'Ghi nhận phần tiền thuê còn lại' });
  await rent.getByRole('checkbox').check(); await rent.getByRole('button', { name: 'Ghi nhận đã thu' }).click(); await rent.waitFor({ state: 'detached' });
}
async function handOver(s, km, press = button => button.click()) {
  const form = await actOn(s, 'IN_PROGRESS'); await form.getByLabel('Tình trạng xe').fill('Xe sạch'); await form.getByLabel('Mức nhiên liệu').selectOption('6');
  await form.getByLabel('Số km').fill(String(km)); for (const box of await form.getByRole('checkbox').all()) await box.check(); await press(form.getByRole('button', { name: 'Bàn giao xe' }));
}
/** Fills the return form up to its preview; the caller checks the preview and confirms. */
async function previewReturn({ staff }, km, fuel = 6) {
  const back = staff.getByRole('form', { name: 'Ghi nhận trả xe' });
  await back.getByLabel('Tình trạng xe').fill('Xe bình thường'); await back.getByLabel('Mức nhiên liệu').selectOption(String(fuel)); await back.getByLabel('Số km').fill(String(km));
  await back.getByRole('button', { name: 'Xem trước nhận trả' }).click(); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).waitFor(); return back;
}
/** Staff approves the file and asks for the deposit. */
async function askDeposit({ staff }) {
  await tab(staff, 'Thanh toán'); await staff.getByRole('button', { name: 'Duyệt hồ sơ và tạo mã QR cọc' }).click();
  await staff.getByRole('region', { name: 'Ghi nhận cọc chuyển khoản' }).waitFor();
  await staff.waitForTimeout(1100); // transfer times are whole seconds and may not be earlier than the approval
}
/** Staff records one transfer of `amount` found on the bank statement. */
async function receive({ staff }, amount, reference) {
  const form = staff.getByRole('region', { name: 'Ghi nhận cọc chuyển khoản' });
  await form.getByLabel('Mã tham chiếu giao dịch').fill(reference); await form.getByLabel('Số tiền thực nhận').fill(String(amount));
  await form.getByRole('button', { name: 'Điền thời điểm hiện tại' }).click(); await form.getByLabel('Tài khoản nguồn').fill('MAU-0001');
  await form.getByRole('checkbox').check(); await form.getByRole('button', { name: 'Xác minh và ghi nhận' }).click();
  await staff.getByRole('button', { name: 'Xác nhận ghi nhận khoản cọc' }).click();
  await staff.getByText(`Tham chiếu: ${reference}`, { exact: true }).waitFor();
}
/** Six photos in one of the staff upload forms. */
async function sixPhotos(page, form) {
  // The app refuses the same photo twice, so each one is cut to its own size.
  for (const [i, slot] of ['front', 'back', 'left', 'right', 'interior', 'dashboard'].entries()) await form.locator(`[name=${slot}]`).setInputFiles({ name: `${slot}.png`, mimeType: 'image/png', buffer: await picture(page, 10 * i) });
  await form.getByRole('button', { name: 'Lưu 6 ảnh hiện trạng' }).click();
}
/** One more car at Đà Nẵng like the first sample, for a flow that must not book the cars other flows need. Returns its id. */
async function extraCar(adminToken, plate) {
  const { id: _, amenities, images, createdAt, longRentalDiscounts, dayRates, ...like } = (await call(null, '/vehicles')).body.find(c => c.id === 'v1');
  const { status, body } = await call(adminToken, '/admin/vehicles', 'POST', { ...like, name: `Xe thêm ${plate}`, plate, homeBranchId: 'dn', currentBranchId: 'dn', status: 'ACTIVE', version: 0 });
  assert.equal(status, 200, `tạo xe ${plate}: ${JSON.stringify(body)}`);
  const papers = await call(adminToken, `/admin/vehicles/${body.id}/documents`, 'PUT', { inspectionExpiresOn: '2035-12-31', insuranceExpiresOn: '2035-12-31', expectedVersion: body.version });
  assert.equal(papers.status, 200, `giấy tờ ${plate}: ${JSON.stringify(papers.body)}`); return body.id;
}
module.exports = { extraCar, tab, detail, start, licence, request, review, actOn, acceptContract, payRent, handOver, previewReturn, askDeposit, receive, sixPhotos };
