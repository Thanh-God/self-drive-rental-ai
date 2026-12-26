// What a new customer does around a trip: filter, favourites, compare, being asked to sign in, profile, review after the trip, new password.
// Admin hides and shows the review. The customer is made here, so the sample accounts keep their names and passwords.
const fs = require('node:fs'), path = require('node:path');
const { web, check, day, dong, call, tokenOf, open, run, shot } = require('./lib.cjs');
const { extraCar, detail, start, licence, request, review, actOn, acceptContract, payRent, handOver, previewReturn } = require('./steps.cjs');
const email = `moi-${Date.now()}@customer-flow.test`, OLD = 'Cu!matkhau2026A', NEXT = 'Moi!matkhau2026B', WORDS = 'Xe sạch, giao đúng giờ';
const signIn = async password => (await call(null, '/auth/login', 'POST', { email, password }));
const phone = async token => (await call(token, '/auth/me')).body.phone || '';
async function mailedCode() {
  for (let i = 0; i < 100; i++) { const all = [...fs.readFileSync(path.join(process.env.VERIFY_OUT, 'backend.log'), 'utf8').matchAll(/recipient=m\*\*\*@customer-flow\.test code=(\d{6})/g)]; if (all.length) return all.at(-1)[1]; await new Promise(done => setTimeout(done, 100)); }
  throw Error('không thấy mã xác thực trong nhật ký backend');
}

run('customer', async browser => {
  const sample = await start(browser), page = await open(browser);
  // 1. A guest looks around: filters agree with the list of cars, a wrong address says so.
  const cars = (await call(null, '/vehicles')).body, shown = async () => (await page.getByText(/^\d+ xe phù hợp$/).innerText()).split(' ')[0], count = test => String(cars.filter(test).length);
  await page.goto(`${web}/vehicles`); await page.getByText(/^\d+ xe phù hợp$/).waitFor(); check('danh sách đủ xe', await shown(), String(cars.length));
  await page.getByLabel('Số chỗ', { exact: true }).selectOption('7'); await page.getByText(`${count(c => c.seats >= 7)} xe phù hợp`).waitFor();
  await page.getByRole('button', { name: 'Xóa bộ lọc' }).click(); await page.getByText(`${cars.length} xe phù hợp`).waitFor();
  await page.getByLabel('Sắp xếp').selectOption('price-desc'); const names = cars.slice().sort((a, b) => b.dailyPrice - a.dailyPrice).map(c => c.name);
  await page.waitForFunction(first => document.querySelector('.vehicle-grid h2, .vehicle-grid h3')?.textContent.includes(first), names[0]);
  check('giá cao đứng trước', (await page.locator('.vehicle-grid').getByRole('button', { name: /^Yêu thích / }).evaluateAll(all => all.map(b => b.getAttribute('aria-label').slice(10)))).slice(0, 3), names.slice(0, 3));
  const trip = page.getByRole('form', { name: 'Tìm xe theo chuyến' }); await trip.getByLabel('Điểm nhận').selectOption('dn');
  await trip.getByLabel('Ngày nhận').fill(day(30)); await trip.getByLabel('Ngày trả').fill(day(32)); await trip.getByRole('button', { name: 'Tìm xe', exact: true }).click(); await page.waitForURL(/start=/);
  const open2 = (await call(null, `/vehicles/search?pickupDate=${day(30)}&returnDate=${day(32)}&pickupBranchId=dn&returnBranchId=dn`)).body.items.length; await page.getByText(`${open2} xe phù hợp`).waitFor(); check('tìm theo ngày chỉ còn xe trống', await shown(), String(open2)); await shot(page, 'tim-theo-ngay');
  await page.goto(`${web}/vehicles?sort=price-desc`); await page.getByText(/^\d+ xe phù hợp$/).waitFor();
  const pick = (kind, name) => page.getByRole('button', { name: `${kind} ${name}`, exact: true });
  await pick('Yêu thích', names[0]).click(); await pick('So sánh', names[0]).click(); await pick('So sánh', names[1]).click(); await page.getByText('Đã chọn 2/3 xe').waitFor();
  await page.getByRole('link', { name: 'So sánh xe (2)' }).click(); const table = page.getByRole('region', { name: 'Bảng so sánh xe' });
  for (const n of names.slice(0, 2)) await table.getByRole('article', { name: `So sánh ${n}` }).getByText('Hộp số').waitFor(); await page.waitForLoadState('networkidle'); await shot(page, 'so-sanh');
  const pair = cars.filter(c => names.slice(0, 2).includes(c.name)); check('bảng so sánh đúng giá hai xe', pair.map(() => true), await Promise.all(pair.map(async c => (await table.getByRole('article', { name: `So sánh ${c.name}` }).innerText()).includes(dong(c.dailyPrice)))));
  await page.goto(`${web}/vehicles/favorites`); await pick('Bỏ yêu thích', names[0]).waitFor(); await pick('Bỏ yêu thích', names[0]).click(); await page.getByText(/^Chưa có xe yêu thích/).waitFor();
  await page.goto(`${web}/khong-co-trang-nay`); await page.getByRole('link').first().waitFor(); check('trang không tồn tại vẫn có lối về', /không tìm thấy|không tồn tại/i.test(await page.locator('body').innerText()), true); await shot(page, 'khong-co-trang');

  // 2. Booking asks to sign in; the guest makes an account and verifies the email.
  const CAR = await extraCar(await tokenOf('admin'), 'KHACH-1');
  await page.goto(`${web}/user/bookings/new?vehicleId=${CAR}`); await page.waitForURL(/\/login/); check('đặt xe thì được mời đăng nhập', new URL(page.url()).pathname, '/login');
  await page.goto(`${web}/register`); await page.getByLabel('Họ và tên').fill('Khách Mới'); await page.getByLabel('Email').fill(email); await page.locator('[name=password]').fill(OLD); await page.getByRole('button', { name: 'Đăng ký' }).click(); await page.waitForURL(/\/verify-email$/);
  await page.getByLabel('Mã xác thực').fill(await mailedCode()); await page.getByRole('button', { name: 'Xác thực email' }).click(); await page.waitForURL(/\/user\/bookings$/);
  const token = (await signIn(OLD)).body.token;

  // 3. Profile: a new phone number needs the current password.
  await page.goto(`${web}/user/profile`); await page.getByLabel('Họ và tên').fill('Khách Đổi Tên'); await page.getByLabel('Số điện thoại', { exact: false }).first().fill('0900000001');
  const proof = page.locator('[name=currentPassword]'), save = page.getByRole('button', { name: 'Lưu hồ sơ' });
  await proof.fill('sai-mat-khau'); await save.click(); await page.getByRole('alert').first().waitFor(); check('sai mật khẩu thì không đổi được số điện thoại', await phone(token), '');
  await proof.fill(OLD); await save.click(); await page.getByText('Đã cập nhật hồ sơ.').waitFor(); const me = (await call(token, '/auth/me')).body; check('hồ sơ đã đổi', [me.fullName, me.phone], ['Khách Đổi Tên', '0900000001']);

  // 4. One finished trip, then the review: once per booking, hidden and shown again by Admin.
  const s = { ...sample, user: page, userToken: token, booking: async id => (await call(token, `/bookings/${id}`)).body.booking }, { staff } = s, admin = await open(browser, s.adminToken); await licence(s);
  const id = await request(s, CAR, day(0), day(2)); const early = await call(token, '/reviews', 'POST', { bookingId: id, rating: 5, content: 'Chưa đi' }); check('chưa đi xong thì chưa đánh giá được', [early.status >= 400 && early.status < 500, await page.getByRole('button', { name: 'Gửi đánh giá' }).count()], [true, 0]);
  check('khách khác không xem được đơn này', (await call(sample.userToken, `/bookings/${id}`)).status >= 403, true);
  await review(s, id); let form = await actOn(s, 'CONFIRMED'); await form.getByRole('button', { name: 'Xác nhận đơn thuê' }).click(); await staff.locator('select option[value=IN_PROGRESS]').waitFor({ state: 'attached' });
  await acceptContract(s, id); await payRent(s); await handOver(s, 5000); const back = await previewReturn(s, 5100); await back.getByRole('button', { name: 'Xác nhận đã nhận xe' }).click(); await back.waitFor({ state: 'detached' });
  form = await actOn(s, 'COMPLETED'); await form.getByRole('button', { name: 'Hoàn tất đơn thuê' }).click(); await form.waitFor({ state: 'detached' });
  await detail(page, 'user', id); await page.getByLabel('Mức hài lòng').selectOption('4'); await page.getByLabel('Nội dung').fill(WORDS); await page.getByRole('button', { name: 'Gửi đánh giá' }).click(); await page.getByRole('heading', { name: 'Đánh giá của bạn' }).waitFor(); await shot(page, 'da-danh-gia');
  check('mỗi đơn chỉ một đánh giá', (await call(token, '/reviews', 'POST', { bookingId: id, rating: 1, content: 'Lần hai' })).status, 409);
  const guest = await open(browser), visible = async () => { await guest.goto(`${web}/vehicles/${CAR}`); await guest.getByRole('heading', { name: 'Đánh giá của khách hàng' }).waitFor(); await guest.waitForLoadState('networkidle'); return guest.getByText(WORDS).count(); };
  check('khách vãng lai đọc được đánh giá', await visible(), 1);
  await admin.goto(`${web}/admin/reviews`); const row = admin.locator('article').filter({ hasText: WORDS }); await row.getByRole('button', { name: 'Ẩn đánh giá' }).click(); await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click(); await row.getByText('Đang ẩn').waitFor();
  check('đánh giá bị ẩn thì không ai thấy nữa', await visible(), 0); await page.reload(); await page.getByText(/đang ẩn bởi kiểm duyệt/).waitFor();
  await row.getByRole('button', { name: 'Hiển thị' }).click(); await row.getByText('Đang công khai').waitFor(); check('hiện lại thì thấy lại', await visible(), 1);

  // 5. A new password ends every old session, on this device and on others.
  const old = (await signIn(OLD)).body.token; page.on('dialog', d => d.accept().catch(() => {}));
  await page.goto(`${web}/user/profile`); await page.getByRole('tab', { name: 'Đổi mật khẩu' }).click(); const change = page.locator('form').filter({ has: page.locator('[name=confirmation]') });
  await change.locator('[name=current]').fill(OLD); await change.locator('[name=next]').fill(NEXT); await change.locator('[name=confirmation]').fill(`${NEXT}x`); await change.getByRole('button', { name: 'Đổi mật khẩu' }).click(); await page.getByText(/Mật khẩu nhập lại chưa khớp/).waitFor();
  await change.locator('[name=confirmation]').fill(NEXT); await change.getByRole('button', { name: 'Đổi mật khẩu' }).click(); await page.waitForURL(/\/login$/);
  check('mật khẩu và mọi phiên cũ hết hiệu lực', [(await signIn(OLD)).status, (await call(old, '/auth/me')).status, (await call(token, '/auth/me')).status, (await signIn(NEXT)).status], [401, 401, 401, 200]);
  check('không có lỗi trang hoặc lỗi máy chủ', [page, staff, admin, guest].flatMap(p => p.problems), []);
});
