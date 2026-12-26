// The life of a car as Admin runs it: catalogue, a new car, its pictures, papers, price, correction, transfer and removal.
// Everything is done on a car and catalogue entries this flow makes itself; the sample cars stay as they were.
const { web, check, day, dong, call, open, run, shot } = require('./lib.cjs');
const { tab, start } = require('./steps.cjs');

run('fleet', async browser => {
  const s = await start(browser), admin = await open(browser, s.adminToken), hanoi = await open(browser, s.otherStaff), guest = await open(browser);
  const confirm = () => admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
  const cars = async () => (await call(null, '/vehicles')).body, car = async () => (await cars()).find(c => c.plate === 'THU-001');
  const said = text => admin.getByText(text).first().waitFor();

  // 1. Catalogue: add, rename, and an entry in use cannot be removed.
  await admin.goto(`${web}/admin/catalog`);
  const group = name => admin.getByRole('region', { name, exact: true });
  for (const [kind, name] of [['Hãng xe', 'Hãng thử'], ['Loại xe', 'Loại thử'], ['Tiện nghi', 'Camera thử']]) {
    await group(kind).getByLabel('Tên danh mục').fill(name); await group(kind).getByRole('button', { name: 'Tạo mới' }).click();
    await group(kind).getByRole('button', { name: `Sửa ${name}`, exact: true }).waitFor();
  }
  await group('Hãng xe').getByRole('button', { name: 'Sửa Hãng thử', exact: true }).click(); await group('Hãng xe').getByLabel('Tên mới').fill('Hãng thử mới');
  await group('Hãng xe').getByRole('button', { name: 'Lưu thay đổi' }).click(); await group('Hãng xe').getByRole('button', { name: 'Sửa Hãng thử mới', exact: true }).waitFor();
  await group('Hãng xe').getByRole('button', { name: 'Xóa Toyota', exact: true }).click(); await confirm(); await group('Hãng xe').getByText(/đang được|đã được|sử dụng/).first().waitFor();
  const brands = async () => (await call(null, '/vehicles/catalog')).body.brands.map(b => b.name);
  check('hãng đang có xe không xóa được, tên mới được lưu', [(await brands()).includes('Toyota'), (await brands()).includes('Hãng thử mới')], [true, true]);

  // 2. A new car. Nothing is created before the papers were compared.
  await admin.goto(`${web}/admin/vehicles`);
  const info = admin.locator('form').filter({ has: admin.getByLabel('Biển số') });
  await info.getByLabel('Tên xe').fill('Xe thử mới'); await info.getByLabel('Biển số').fill('THU-001');
  await info.getByLabel('Hãng xe').selectOption({ label: 'Hãng thử mới' }); await info.getByLabel('Loại xe').selectOption({ label: 'Loại thử' });
  await info.getByLabel('Chi nhánh quản lý').selectOption('dn'); await info.getByLabel('Giá/ngày (VND)').fill('500000');
  await info.getByRole('button', { name: 'Tạo xe' }).click(); check('chưa đối chiếu giấy đăng ký thì chưa tạo xe', await car(), undefined);
  await info.getByRole('checkbox').check(); await info.getByRole('button', { name: 'Tạo xe' }).click(); await said(/Đã tạo xe Xe thử mới/);
  const id = (await car()).id;
  const unserviced = n => admin.getByRole('region', { name: 'Bảo dưỡng định kỳ' }).getByText(`Chưa có thông tin: ${n} xe`).waitFor(), count = (await cars()).length;
  await unserviced(count);

  // 3. Pictures: two are added, their order is changed, an address outside the rules is refused.
  const images = admin.getByRole('region', { name: 'Quản lý ảnh xe' });
  for (const [i, file] of ['accent-01.jpg', 'accent-02.jpg'].entries()) {
    await images.getByLabel('URL ảnh xe').fill(`/media/vehicles/${file}`); await images.getByLabel('Tác giả / nguồn / giấy phép').fill('Ảnh thử');
    await images.getByRole('button', { name: 'Thêm ảnh xe' }).click(); await images.getByRole('button', { name: `Sửa ảnh ${i + 1}` }).waitFor();
  }
  await images.getByRole('button', { name: 'Đưa ảnh 2 lên' }).click(); await images.getByText(/Đã/).first().waitFor();
  await images.getByRole('button', { name: 'Sửa ảnh 1' }).click(); await images.getByLabel('Tác giả / nguồn / giấy phép').fill('Nguồn đã sửa');
  await images.getByRole('button', { name: 'Lưu thông tin ảnh' }).click(); await images.getByRole('button', { name: 'Thêm ảnh xe' }).waitFor();
  await images.getByLabel('URL ảnh xe').fill('javascript:alert(1)'); await images.getByRole('button', { name: 'Thêm ảnh xe' }).click(); await images.getByText(/URL/).nth(1).waitFor();
  const pictures = (await call(s.adminToken, `/admin/vehicles/${id}/images`)).body.images;
  check('hai ảnh theo thứ tự mới, địa chỉ lạ bị từ chối', pictures.map(p => [p.url.split('/').pop(), p.attribution]), [['accent-02.jpg', 'Nguồn đã sửa'], ['accent-01.jpg', 'Ảnh thử']]);

  // 4. Amenities and papers.
  await tab(admin, 'Tiện nghi'); const amenities = admin.getByRole('form', { name: 'Tiện nghi xe' });
  await amenities.getByLabel('Camera thử').check(); await amenities.getByRole('button', { name: 'Lưu tiện nghi' }).click(); await said('Đã lưu tiện nghi thành công.');
  await tab(admin, 'Giấy tờ'); const papers = admin.getByRole('form', { name: 'Hạn giấy tờ xe' });
  await papers.getByLabel('Hạn đăng kiểm').fill(day(10)); await papers.getByLabel('Hạn bảo hiểm bắt buộc').fill(day(400));
  await papers.getByRole('button', { name: 'Lưu giấy tờ xe' }).click(); await confirm(); await said('Đã lưu hạn đăng kiểm và bảo hiểm.');
  await admin.getByRole('region', { name: 'Hạn đăng kiểm và bảo hiểm' }).getByText(/Xe thử mới/).waitFor();
  const rentable = async (from, to) => s.free(id, day(from), day(to));
  check('đăng kiểm còn 10 ngày: thuê trong hạn được, quá hạn không', [await rentable(3, 5), await rentable(20, 22)], [true, false]);

  // 5. The customer sees the car, its equipment and the new price.
  await tab(admin, 'Thông tin xe'); await info.getByLabel('Giá/ngày (VND)').fill('550000'); await info.getByRole('button', { name: 'Lưu thay đổi' }).click(); await said('Đã cập nhật xe.');
  await guest.goto(`${web}/vehicles/${id}`); await guest.getByRole('heading', { level: 1, name: 'Xe thử mới' }).waitFor(); await guest.getByText('Camera thử').first().waitFor();
  await guest.getByText(new RegExp(dong(550000).replace('.', '\\.'))).first().waitFor(); await shot(guest, 'xe-moi-khach-xem');
  check('ảnh xe mở được', await guest.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), []);

  // 6. A wrong number of seats is corrected with a reason; the car is then moved to Hà Nội.
  await tab(admin, 'Đính chính'); const fix = admin.getByRole('form', { name: 'Đính chính thông số xe' });
  await fix.getByLabel('Số chỗ đính chính').fill('7'); await fix.getByLabel('Lý do đính chính').fill('Giấy đăng ký ghi 7 chỗ');
  await fix.getByRole('button', { name: 'Lưu đính chính' }).click(); await confirm(); await said('Đã đính chính thông số xe.');
  await admin.getByRole('region', { name: 'Lịch sử đính chính' }).getByText(/5.* → .*7/).waitFor();
  const at = async page => { await page.goto(`${web}/staff/fleet`); await page.getByRole('heading', { level: 1, name: 'Tình trạng đội xe' }).waitFor(); await page.waitForLoadState('networkidle'); return page.getByRole('heading', { name: 'Xe thử mới' }).count(); };
  check('trước điều chuyển: Đà Nẵng thấy xe, Hà Nội không', [await at(s.staff), await at(hanoi)], [1, 0]);
  await tab(admin, 'Điều chuyển'); const move = admin.getByRole('form', { name: 'Điều chuyển xe' });
  await move.getByLabel('Chi nhánh đích').selectOption('hn'); await move.getByLabel('Lý do điều chuyển').fill('Hà Nội thiếu xe'); await move.getByRole('button', { name: 'Lưu điều chuyển' }).click(); await confirm(); await said('Đã ghi nhận điều chuyển xe.');
  await admin.getByRole('region', { name: 'Lịch sử điều chuyển' }).getByText(/Hà Nội thiếu xe/).waitFor(); await shot(admin, 'xe-moi-quan-tri');
  check('sau điều chuyển: Hà Nội thấy xe, Đà Nẵng không', [await at(s.staff), await at(hanoi)], [0, 1]);
  check('thông số mới và chi nhánh mới', [(await car()).seats, (await car()).currentBranchId, (await car()).dailyPrice], [7, 'hn', 550000]);

  // 7. Two Admin windows: the older one is told, and does not overwrite.
  const old = await open(browser, s.adminToken); await old.goto(`${web}/admin/vehicles`); const row = page => page.locator('article').filter({ hasText: 'THU-001' });
  await row(old).getByRole('button', { name: 'Chỉnh sửa' }).click();
  await tab(admin, 'Thông tin xe'); await info.getByLabel('Giá/ngày (VND)').fill('560000'); await info.getByRole('button', { name: 'Lưu thay đổi' }).click(); await said('Đã cập nhật xe.');
  const oldForm = old.locator('form').filter({ has: old.getByLabel('Biển số') }); await oldForm.getByLabel('Giá/ngày (VND)').fill('1'); await oldForm.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await old.getByRole('alert').first().waitFor(); check('cửa sổ cũ không ghi đè giá mới', (await car()).dailyPrice, 560000);

  // 8. Remove what was made: the car first, then the entries it used.
  await row(admin).getByRole('button', { name: 'Xóa xe' }).click(); await confirm(); await said('Đã xóa xe Xe thử mới.');
  await unserviced(count - 1); check('xe đã xóa', await car(), undefined);
  await admin.goto(`${web}/admin/catalog`);
  for (const [kind, name] of [['Hãng xe', 'Hãng thử mới'], ['Loại xe', 'Loại thử'], ['Tiện nghi', 'Camera thử']]) {
    await group(kind).getByRole('button', { name: `Xóa ${name}`, exact: true }).click(); await confirm(); await group(kind).getByRole('button', { name: `Xóa ${name}`, exact: true }).waitFor({ state: 'detached' });
  }
  check('danh mục trở lại như đầu', (await brands()).includes('Hãng thử mới'), false);
  check('không có lỗi trang hoặc lỗi máy chủ', [admin, old, hanoi, guest, s.staff].flatMap(p => p.problems), []);
});
