// The office side of Admin: branches, routes, staff accounts, places and the report, seen again by the staff and the customer they concern.
const { web, check, day, dong, call, open, run, shot } = require('./lib.cjs');
const { start, licence, request, detail } = require('./steps.cjs');
const STAFF = 'staff.thu@example.test', SECRET = `Thu-${Date.now()}-a1!`; // made here, for the throwaway copy only

run('office', async browser => {
  const s = await start(browser), admin = await open(browser, s.adminToken), hire = await open(browser), guest = await open(browser);
  const confirm = () => admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
  const said = text => admin.getByText(text).first().waitFor(), branches = async () => (await call(null, '/branches')).body;
  const card = name => admin.locator('article').filter({ has: admin.getByRole('heading', { name, exact: true }) });

  // 1. A new branch with its map point and child seats; a branch nothing depends on can be removed again.
  await admin.goto(`${web}/admin/branches`);
  const form = admin.locator('form').filter({ has: admin.getByLabel('Tên chi nhánh') });
  for (const name of ['Chi nhánh nháp', 'Chi nhánh thử']) {
    await form.getByLabel('Tên chi nhánh').fill(name); await form.getByLabel('Địa chỉ').fill('1 Đường Thử'); await form.locator('button.btn').click(); await card(name).waitFor();
  }
  await admin.getByRole('button', { name: 'Xóa chi nhánh Chi nhánh nháp' }).click(); await confirm(); await card('Chi nhánh nháp').waitFor({ state: 'detached' });
  await card('Chi nhánh thử').getByRole('button', { name: 'Chỉnh sửa' }).click(); await form.getByLabel('Địa chỉ').fill('2 Đường Thử'); await form.getByRole('button', { name: 'Lưu thay đổi' }).click(); await card('Chi nhánh thử').getByText('2 Đường Thử').waitFor();
  const point = admin.getByRole('form', { name: 'Tọa độ chi nhánh Chi nhánh thử' }), bad = async () => (await point.getByRole('alert').count()) > 0;
  await point.getByLabel('Vĩ độ').fill('99'); await point.getByLabel('Kinh độ').fill('107.5'); await point.getByRole('button', { name: 'Lưu tọa độ' }).click(); await point.getByRole('alert').waitFor(); check('vĩ độ sai bị từ chối', await bad(), true);
  await point.getByLabel('Vĩ độ').fill('16.4'); await point.getByRole('button', { name: 'Lưu tọa độ' }).click(); await said('Đã lưu tọa độ của Chi nhánh thử.');
  const seats = admin.getByRole('form', { name: 'Ghế trẻ em Chi nhánh thử' }); await seats.getByLabel('Ghế có đai').fill('2'); await seats.getByLabel('Đệm nâng').fill('1'); await seats.getByRole('button', { name: 'Lưu số ghế' }).click(); await said('Đã lưu số ghế trẻ em của Chi nhánh thử.');
  const made = (await branches()).find(b => b.name === 'Chi nhánh thử'), points = (await call(s.adminToken, '/admin/branch-coordinates')).body;
  check('chi nhánh mới đủ địa chỉ, ghế, tọa độ', [made.address, made.childSeats, made.boosterSeats, points.find(p => p.branchId === made.id).latitude], ['2 Đường Thử', 2, 1, 16.4]);

  // 2. A one-way route from Đà Nẵng; the customer pays its fee.
  const route = admin.locator('form').filter({ has: admin.getByLabel('Phí tuyến (VND)') });
  await route.getByLabel('Chi nhánh nhận').selectOption('dn'); await route.getByLabel('Chi nhánh trả').selectOption(made.id); await route.getByLabel('Phí tuyến (VND)').fill('300000'); await route.getByRole('checkbox').check();
  await route.getByRole('button', { name: 'Lưu tuyến' }).click(); await said('Đã cập nhật tuyến nhận/trả.'); await shot(admin, 'chi-nhanh-moi');
  await admin.getByRole('button', { name: 'Xóa chi nhánh Chi nhánh thử' }).click(); await confirm(); await admin.getByRole('alert').first().waitFor();
  check('chi nhánh đang có tuyến không xóa được', (await branches()).some(b => b.id === made.id), true);
  await licence(s); let fee;
  const id = await request(s, 'v1', day(60), day(62), async quote => { fee = (await quote.innerText()).includes(dong(300000)); }, made.id); check('báo giá có phí tuyến vừa đặt', fee, true);

  // 3. A new employee: nothing to do before being assigned, then only this branch.
  await admin.goto(`${web}/admin/accounts`);
  const create = admin.locator('form').filter({ has: admin.getByLabel('Mật khẩu khởi tạo') }), row = admin.locator('article').filter({ hasText: STAFF });
  const enrol = async () => { await create.getByLabel('Họ và tên').fill('Nhân viên thử'); await create.getByLabel('Email').fill(STAFF); await create.getByLabel('Mật khẩu khởi tạo').fill(SECRET); await create.locator('button.btn').click(); };
  await enrol(); await said('Đã tạo tài khoản nhân viên.'); await row.getByText('Chưa phân công chi nhánh').waitFor();
  await enrol(); await admin.getByRole('alert').first().waitFor(); check('không tạo trùng email', await row.count(), 1);
  const signIn = async () => { await hire.goto(`${web}/login`); await hire.getByLabel(/email/i).first().fill(STAFF); await hire.locator('input[type=password]').first().fill(SECRET); await hire.locator('form button[type=submit], form button.btn').first().click(); };
  const inside = () => hire.waitForURL(url => url.pathname.startsWith('/staff')), token = () => hire.evaluate(() => localStorage.getItem('kdrive.jwt') || sessionStorage.getItem('kdrive.jwt'));
  await signIn(); await inside(); await hire.goto(`${web}/staff/fleet`); await hire.getByText('Chưa được gán chi nhánh').waitFor();
  check('chưa có chi nhánh thì không thấy đơn nào', (await call(await token(), '/bookings')).body.length, 0);
  await row.getByLabel(/Chi nhánh để gán cho/).selectOption(made.id); await row.getByRole('button', { name: 'Gán chi nhánh' }).click(); await said('Đã gán chi nhánh cho Nhân viên thử.');
  check('chỉ thấy đơn trả tại chi nhánh mình', (await call(await token(), '/bookings')).body.map(b => b.id), [id]);
  await detail(hire, 'staff', id); await hire.getByText('Toyota Vios').first().waitFor(); check('chi nhánh trả không duyệt thay chi nhánh nhận', await hire.getByRole('option', { name: /Xác nhận/ }).count(), 0);

  // 4. Locking ends the session at once; unlocking lets the same person in again; taking the branch away empties the list.
  await row.getByRole('button', { name: 'Khóa tài khoản' }).click(); await confirm(); await row.getByRole('button', { name: 'Mở khóa' }).waitFor();
  await hire.goto(`${web}/staff/queue`); await hire.waitForURL(/\/login/); await signIn(); await hire.getByRole('alert').first().waitFor(); check('tài khoản bị khóa không vào được', new URL(hire.url()).pathname, '/login');
  await row.getByRole('button', { name: 'Mở khóa' }).click(); await row.getByRole('button', { name: 'Khóa tài khoản' }).waitFor(); await signIn(); await inside();
  await row.getByRole('button', { name: 'Gỡ Nhân viên thử khỏi Chi nhánh thử' }).click(); await confirm(); await said('Đã gỡ Nhân viên thử khỏi Chi nhánh thử.');
  check('gỡ chi nhánh thì hết thấy đơn', (await call(await token(), '/bookings')).body.length, 0);
  check('không có nút khóa quản trị viên', await admin.locator('article').filter({ hasText: 'admin@example.test' }).getByRole('button', { name: 'Khóa tài khoản' }).count(), 0);
  await hire.goto(`${web}/staff/queue`); const ended = hire.waitForResponse(r => r.url().endsWith('/auth/logout')); await hire.getByRole('button', { name: 'Đăng xuất' }).click(); check('đăng xuất được máy chủ nhận', (await ended).ok(), true);
  await hire.waitForURL(url => !url.pathname.startsWith('/staff')); await hire.goto(`${web}/staff/queue`); await hire.waitForURL(/\/login/);

  // 5. The report agrees with the list of bookings.
  const all = (await call(s.adminToken, '/bookings')).body; await admin.goto(`${web}/admin`);
  const metric = async name => (await admin.locator(`[data-metric="${name}"]`).innerText()).trim();
  await admin.locator('[data-metric="Đơn tạo trong khoảng"]').waitFor(); await shot(admin, 'bao-cao');
  check('báo cáo khớp số đơn và số đơn hoàn tất', [await metric('Đơn tạo trong khoảng'), await metric('Đơn hoàn tất trong khoảng')], [String(all.length), String(all.filter(b => b.status === 'COMPLETED').length)]);
  await admin.getByRole('button', { name: 'Làm mới' }).click(); await admin.locator('[data-metric="Đơn tạo trong khoảng"]').waitFor();

  // 6. Closing the branch: no new trips there, the booking already made goes on.
  await admin.goto(`${web}/admin/branches`); await admin.getByRole('button', { name: /^Ngừng nhận đơn.*Chi nhánh thử/ }).click(); await confirm(); await said(/Đã ngừng nhận đơn mới/);
  await guest.goto(`${web}/vehicles`); const pickup = guest.getByLabel('Điểm nhận'); await pickup.locator('option', { hasText: 'Đà Nẵng' }).waitFor({ state: 'attached' });
  check('khách không chọn được chi nhánh đã ngừng', await pickup.locator('option', { hasText: 'Chi nhánh thử' }).count(), 0); check('đơn cũ giữ nguyên', (await s.booking(id)).status, 'PENDING');

  // 7. Places for the trip planner.
  await admin.goto(`${web}/admin/locations`); await admin.getByRole('tab', { name: /Loại địa điểm/ }).click();
  await admin.getByLabel('Tên loại').fill('Loại điểm thử'); await admin.getByRole('button', { name: 'Tạo loại' }).click(); await said('Đã tạo loại địa điểm.');
  await admin.getByRole('button', { name: 'Sửa Loại điểm thử' }).click(); await admin.getByLabel('Tên loại').fill('Loại điểm mới'); await admin.getByRole('button', { name: 'Lưu loại' }).click(); await said('Đã cập nhật loại địa điểm.');
  await admin.getByRole('tab', { name: /^Địa điểm/ }).click(); await admin.getByLabel('Tên địa điểm').fill('Điểm thử'); await admin.getByLabel('Loại địa điểm', { exact: true }).selectOption({ label: 'Loại điểm mới' });
  await admin.getByLabel('Vĩ độ').fill('16.05'); await admin.getByLabel('Kinh độ').fill('108.2'); await admin.getByRole('button', { name: 'Tạo địa điểm' }).click(); await said('Đã tạo địa điểm.');
  await admin.getByRole('button', { name: 'Sửa Điểm thử' }).click(); await admin.getByLabel('Trạng thái').selectOption('INACTIVE'); await admin.getByRole('button', { name: 'Lưu địa điểm' }).click(); await said('Đã cập nhật địa điểm.');
  check('điểm ngừng hoạt động không đưa ra cho khách', (await call(s.userToken, '/ai/locations')).body.some(p => p.name === 'Điểm thử'), false);

  // 8. The customer cancels, so the car is free for the next flow, and signs out.
  await detail(s.user, 'user', id); await s.user.getByLabel('Yêu cầu xử lý').selectOption('CANCELLED'); await s.user.getByLabel('Lý do').fill('Đổi kế hoạch');
  await s.user.getByRole('button', { name: 'Xác nhận hủy đơn' }).click(); await s.user.getByLabel('Yêu cầu xử lý').waitFor({ state: 'detached' }); check('đơn đã hủy', (await s.booking(id)).status, 'CANCELLED');
  check('không có lỗi trang hoặc lỗi máy chủ', [admin, hire, guest, s.user].flatMap(p => p.problems), []);
});
