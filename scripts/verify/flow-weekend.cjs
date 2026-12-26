// Weekend and holiday prices: Admin sets the percents, then the car page, search, quote, booking, contract and a new date all agree.
// The expected money is worked out here day by day, from the public calendar and not from the page.
const { web, check, day, vn, dong, call, open, login, run, shot } = require('./lib.cjs');
const { detail, start, licence, request, review, actOn } = require('./steps.cjs');
const CAR = 'v1', DAILY = 650000, CATEGORY = 'Sedan', WEEKEND = 10, HOLIDAY = 20, SATURDAY = 715000, FEAST = 780000;
const add = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10), weekday = iso => new Date(iso).getUTCDay();

run('weekend', async browser => {
  const s = await start(browser), { user, staff, userToken } = s; await licence(s);
  const holidays = (await call(null, '/vehicles/holidays')).body, free = new Set(holidays.days.map(h => h.date));
  const rent = (from, to) => { let sum = 0; for (let d = from; d < to; d = add(d, 1)) sum += DAILY * (100 + (free.has(d) ? HOLIDAY : [0, 6].includes(weekday(d)) ? WEEKEND : 0)) / 100; return sum; };
  const plain = from => ![0, 1, 2, 3].some(n => free.has(add(from, n)));
  let friday = day(30); while (weekday(friday) !== 5 || !plain(friday) || !plain(add(friday, 4))) friday = add(friday, 1);
  const monday = add(friday, 3), TOTAL = rent(friday, monday), has = (text, ...parts) => parts.map(p => text.includes(p));
  check('thứ Sáu đến thứ Hai trả ba ngày, hai ngày cuối tuần', TOTAL, DAILY + 2 * SATURDAY);

  // 1. Nothing is added before Admin sets the percents; a wrong number stays on the form.
  const found = async () => (await call(null, `/vehicles/search?pickupDate=${friday}&returnDate=${monday}&pickupBranchId=dn&returnBranchId=dn`)).body.items.find(i => i.vehicle.id === CAR);
  check('chưa có mức cộng thì giá như cũ', (await found()).total, 3 * DAILY);
  const admin = await open(browser); await login(admin, 'admin'); await admin.goto(`${web}/admin/catalog`);
  const lists = admin.getByRole('region', { name: 'Giá cuối tuần, ngày lễ' }), form = lists.getByRole('form', { name: `Giá cuối tuần, ngày lễ ${CATEGORY}` });
  const set = async (weekend, holiday) => {
    await lists.getByRole('button', { name: `Sửa giá cuối tuần, ngày lễ ${CATEGORY}` }).click();
    await form.getByLabel('Thứ Bảy, Chủ nhật (%)').fill(weekend); await form.getByLabel('Ngày lễ (%)').fill(holiday); await form.getByRole('button', { name: 'Lưu mức cộng' }).click();
  };
  await set('101', '20'); await lists.getByText(/từ 1 đến 100 phần trăm/).first().waitFor(); check('mức sai không được lưu', (await found()).total, 3 * DAILY);
  await form.getByRole('button', { name: 'Hủy sửa mức cộng' }).click(); await set(String(WEEKEND), String(HOLIDAY)); await lists.getByText(/Thứ Bảy, Chủ nhật: \+10%; Ngày lễ: \+20%/).waitFor();
  check('quản trị thấy các năm đã có lịch lễ', has(await admin.locator('main').innerText(), `Đã có lịch lễ năm ${holidays.years.join(', ')}`), [true]); await shot(admin, 'gia-cuoi-tuan-quan-tri');
  check('cảnh báo thiếu lịch lễ chỉ hiện khi thiếu', await admin.getByText(/Chưa có lịch nghỉ lễ năm/).count(), holidays.missingYears.length ? 1 : 0);

  // 2. The car page estimates the same money as search and quote, for a weekend and for a holiday.
  await user.goto(`${web}/vehicles/${CAR}`); const starter = user.getByRole('complementary', { name: 'Đặt chuyến' });
  await starter.getByLabel('Nơi nhận').selectOption('dn'); await starter.getByLabel('Ngày nhận').fill(friday); await starter.getByLabel('Ngày trả').fill(monday);
  check('trang xe tạm tính đúng và nêu số ngày cuối tuần', has(await starter.innerText(), dong(TOTAL), '2 ngày cuối tuần'), [true, true]);
  check('trang xe nêu mức cộng', has(await user.getByRole('region', { name: 'Giá thuê gồm những gì' }).innerText(), 'Thứ Bảy, Chủ nhật cộng 10%', 'ngày lễ cộng 20%'), [true, true]); await shot(user, 'gia-cuoi-tuan-trang-xe');
  const feast = holidays.days.find(h => h.date > day(1))?.date;
  if (feast) {
    await starter.getByLabel('Ngày nhận').fill(feast); await starter.getByLabel('Ngày trả').fill(add(feast, 1));
    check('trang xe tính ngày lễ', has(await starter.innerText(), dong(FEAST), '1 ngày lễ'), [true, true]);
  }
  check('tìm xe ra cùng số tiền', (await found()).total, TOTAL);
  await user.goto(`${web}/vehicles?start=${friday}&end=${monday}&pickupBranchId=dn&returnBranchId=dn`); const card = user.locator('article').filter({ has: user.locator(`a[href*="/vehicles/${CAR}?"]`) }).first(); await card.waitFor();
  check('thẻ xe nêu tổng chuyến và lý do', has(await card.innerText(), dong(TOTAL), 'có ngày cuối tuần hoặc lễ'), [true, true]); await shot(user, 'gia-cuoi-tuan-danh-sach');

  // 3. Quote, booking and contract list the days by price.
  const lines = [dong(DAILY), dong(SATURDAY), dong(2 * SATURDAY), dong(TOTAL)];
  const id = await request(s, CAR, friday, monday, async quote => {
    check('báo giá nêu từng nhóm ngày', has(await quote.innerText(), 'Ngày thường: 1 ngày', 'Cuối tuần +10%: 2 ngày', ...lines), [true, true, true, true, true, true]); await shot(user, 'gia-cuoi-tuan-bao-gia');
    await user.setViewportSize({ width: 375, height: 812 }); check('báo giá không tràn trên điện thoại', await user.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await quote.scrollIntoViewIfNeeded(); await shot(user, 'gia-cuoi-tuan-dien-thoai'); await user.setViewportSize({ width: 1280, height: 800 });
  });
  check('đơn lưu đúng tổng tiền', (await s.booking(id)).total, TOTAL);
  await review(s, id); await (await actOn(s, 'CONFIRMED')).getByRole('button', { name: 'Xác nhận đơn thuê' }).click();
  for (let i = 0; i < 50 && (await s.booking(id)).status !== 'CONFIRMED'; i++) await staff.waitForTimeout(200);
  check('nhân viên đã xác nhận đơn', (await s.booking(id)).status, 'CONFIRMED');
  await user.goto(`${web}/user/bookings/${id}/contract`); await user.getByText('Tiền thuê theo ngày').waitFor();
  check('hợp đồng nêu từng nhóm ngày', has(await user.locator('main').innerText(), 'Ngày thường: 1 ngày', 'Cuối tuần +10%: 2 ngày', ...lines), [true, true, true, true, true, true]); await shot(user, 'gia-cuoi-tuan-hop-dong');

  // 4. New percents are for new bookings; this one keeps 10% when its dates move, to four plain days and one Saturday.
  await admin.reload(); await set('50', ''); await lists.getByText(/Thứ Bảy, Chủ nhật: \+50%; Ngày lễ: không cộng/).waitFor();
  check('đổi mức không đổi đơn đã đặt', [(await s.booking(id)).total, (await found())?.total], [TOTAL, undefined]);
  await detail(user, 'user', id); await user.getByRole('button', { name: 'Dời ngày thuê' }).click(); const dates = user.getByRole('region', { name: 'Dời ngày thuê' });
  const from = add(friday, 4), to = add(friday, 9), moved = 4 * DAILY + SATURDAY;
  await dates.getByRole('textbox', { name: 'Ngày trả mới' }).fill(vn(to)); await dates.getByRole('textbox', { name: 'Ngày nhận mới' }).fill(vn(from));
  await dates.getByRole('button', { name: 'Xem giá mới' }).click(); await dates.getByRole('checkbox').waitFor();
  check('dời ngày tính theo mức của đơn', has(await dates.innerText(), 'Cuối tuần +10%: 1 ngày', dong(moved)), [true, true]); await dates.getByRole('checkbox').check(); await shot(user, 'gia-cuoi-tuan-doi-ngay');
  await dates.getByRole('button', { name: 'Xác nhận dời ngày' }).click(); await user.getByText('Tổng tiền sau khi dời ngày').first().waitFor();
  const [paper] = (await call(userToken, `/bookings/${id}/contract`)).body, text = JSON.parse(paper.snapshot);
  check('đơn và hợp đồng theo ngày mới', [(await s.booking(id)).total, text.total, text.dayPrices.groups.map(g => [g.days, g.dailyPrice])], [moved, moved, [[4, DAILY], [1, SATURDAY]]]);
  await admin.reload(); await set('', ''); await lists.getByText(/Thứ Bảy, Chủ nhật: không cộng; Ngày lễ: không cộng/).first().waitFor();
  check('không có lỗi trang hoặc lỗi máy chủ', [...user.problems, ...staff.problems, ...admin.problems], []);
});
