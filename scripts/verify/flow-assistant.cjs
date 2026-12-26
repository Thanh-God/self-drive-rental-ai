// The trip planner and the assistant without any outside model: places with opening hours -> a day plan -> saved and opened again -> a route between branches -> a few questions.
// Driving times come from a small stand-in on the routing port, so this proves the screens and the rules, not the real map.
const http = require('node:http');
const { web, check, day, call, sql, open, run, shot } = require('./lib.cjs');
const { start } = require('./steps.cjs');
const PLACES = [['Chùa Thử', 16.06, 108.21], ['Bảo tàng Thử', 16.07, 108.23], ['Bãi biển Thử', 16.05, 108.25]];
const km = (a, b) => 111 * Math.hypot(a[1] - b[1], (a[0] - b[0]) * Math.cos(a[1] * Math.PI / 180));
/** Straight lines at 40 km/h, in the shape the backend reads from the routing service. */
function router() {
  const server = http.createServer((req, res) => {
    const points = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/').pop().split(';').map(p => p.split(',').map(Number));
    const legs = points.slice(1).map((p, i) => { const distance = Math.round(km(points[i], p) * 1000); return { distance, duration: Math.round(distance / 11.1) }; }), sum = key => legs.reduce((t, l) => t + l[key], 0);
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ code: 'Ok', routes: [{ distance: sum('distance'), duration: sum('duration'), legs, geometry: { type: 'LineString', coordinates: points } }] }));
  });
  return new Promise((done, fail) => { server.once('error', () => fail(Error('cổng 5000 đang được dùng (máy tính đường của website?), tắt rồi chạy lại'))); server.listen(5000, '127.0.0.1', () => done(server)); });
}

run('assistant', async browser => {
  const roads = await router();
  try {
    const s = await start(browser), { user } = s, post = (url, body) => call(s.adminToken, url, 'POST', body);
    const week = Object.fromEntries(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map(d => [d, { state: 'INTERVALS', intervals: [{ start: '07:30', end: '17:00', nextDay: false }] }]));
    const proof = { url: 'https://example.com/a', verifiedAt: '2026-10-01T00:00:00Z' }, kind = (await post('/admin/location-categories', { name: 'Tham quan thử' })).body.id;
    for (const [name, latitude, longitude] of PLACES) check(`tạo ${name}`, (await post('/admin/locations', { categoryId: kind, name, latitude, longitude, status: 'ACTIVE', metadata: { timezone: 'Asia/Ho_Chi_Minh', weekly: week, exceptions: {}, durationMinutes: 60, hoursEvidence: proof, durationEvidence: proof } })).status, 201);
    const admin = await open(browser, s.adminToken); await admin.goto(`${web}/admin/branches`);
    for (const [name, lat, lng] of [['Đà Nẵng', '16.0544', '108.2022'], ['Hà Nội', '21.0285', '105.8542']]) { const form = admin.getByRole('form', { name: new RegExp(`^Tọa độ chi nhánh ${name}`) }); await form.getByLabel('Vĩ độ').fill(lat); await form.getByLabel('Kinh độ').fill(lng); await form.getByRole('button', { name: 'Lưu tọa độ' }).click(); await admin.getByText(new RegExp(`Đã lưu tọa độ của ${name}`)).waitFor(); }

    // 1. A day plan, saved under a name, opened again; another account does not see it.
    await user.goto(`${web}/ai/itinerary`); await user.getByLabel('Ngày xuất phát').fill(day(5)); await user.getByText('Tùy chọn thêm').click();
    await user.getByLabel(/^Trạm nhận xe/).selectOption('dn'); await user.waitForLoadState('networkidle'); await user.getByLabel('Lựa chọn cho Bảo tàng Thử').selectOption({ label: 'Phải ghé' });
    await user.getByRole('button', { name: 'Lập lịch' }).click(); await user.getByText(/xuất phát từ chi nhánh hiện chỉ xem trước/).waitFor(); await shot(user, 'hanh-trinh-tu-chi-nhanh');
    await user.getByLabel(/^Trạm nhận xe/).selectOption(''); await user.waitForLoadState('networkidle'); await user.getByLabel(/^Điểm tham quan đầu tiên/).selectOption({ index: 1 }); await user.getByLabel('Lựa chọn cho Bảo tàng Thử').or(user.getByLabel('Lựa chọn cho Bãi biển Thử')).first().waitFor();
    await user.getByRole('button', { name: 'Lập lịch' }).click(); const name = user.getByLabel('Tên hành trình'); await name.waitFor(); await shot(user, 'hanh-trinh');
    check('lịch có điểm phải ghé', (await user.getByRole('region', { name: 'Lịch tham quan' }).first().innerText()).includes('Bảo tàng Thử'), true);
    await name.fill('Một ngày Đà Nẵng'); await user.getByRole('button', { name: 'Lưu vào tài khoản' }).click(); await user.getByText('Hành trình đã được lưu thành công!').waitFor();
    await user.goto(`${web}/user/itineraries`); const item = user.getByRole('listitem').filter({ hasText: 'Một ngày Đà Nẵng' }); await item.getByRole('link', { name: 'Xem chi tiết hành trình' }).click();
    await user.getByRole('heading', { name: 'Bảo tàng Thử' }).waitFor(); const saved = new URL(user.url()).pathname.split('/').pop(); await shot(user, 'hanh-trinh-da-luu');
    // Another customer has the right role and a proven address, so only the owner check stands in the way.
    const email = `la-${Date.now()}@assistant-flow.test`, other = await call(null, '/auth/register', 'POST', { email, fullName: 'Khách lạ', password: 'La!matkhau2026A' }); sql(`update users set email_verified_at = current_timestamp where email = '${email}'`);
    check('người khác không mở được hành trình', [other.status, ...(await Promise.all([null, s.staffToken, other.body.token].map(async token => (await call(token, `/itineraries/${saved}`)).status)))], [201, 401, 403, 404]);

    // 2. A route from one branch to the other.
    await user.goto(`${web}/ai/itinerary`); await user.getByRole('tab', { name: 'Lộ trình chuyến đi' }).click(); const trip = user.getByRole('form', { name: 'Chọn chuyến' });
    await trip.getByLabel('Chi nhánh nhận').selectOption('dn'); await trip.getByLabel('Chi nhánh trả').selectOption('dn'); await trip.getByLabel('Ngày đi').fill(day(5)); await trip.getByRole('button', { name: 'Xem gợi ý lộ trình' }).click();
    await user.getByRole('checkbox', { name: /Chùa Thử/ }).waitFor(); await user.getByRole('checkbox', { name: /Chùa Thử/ }).check(); await user.getByRole('button', { name: 'Tính lại tuyến qua điểm đã chọn' }).click(); await user.getByRole('button', { name: 'Tính lại tuyến qua điểm đã chọn' }).waitFor(); await shot(user, 'lo-trinh');

    // 3. The assistant answers these from the server's own data; a question that needs the model says so and gives the text back.
    await user.getByRole('button', { name: 'Mở Trợ lý KDrive' }).click(); const chat = user.getByRole('dialog', { name: /Trợ lý/ }), log = chat.getByRole('log'), box = chat.getByLabel('Câu hỏi cho trợ lý');
    const settled = async before => { await user.waitForFunction(n => { const l = document.querySelector('[role=log]'); return l.getAttribute('aria-busy') === 'false' && (l.innerText.length > n || document.querySelector('.assistant-panel [role=alert]')); }, before); return (await log.innerText()).slice(before); };
    const ask = async text => { const before = (await log.innerText()).length; await box.fill(text); await chat.getByRole('button', { name: 'Gửi', exact: true }).click(); return settled(before + text.length + 1); };
    await chat.getByText('Còn 10/10 lượt hỏi AI hôm nay.').waitFor();
    const answers = {}; for (const [key, text] of Object.entries({ branches: 'KDrive có những chi nhánh nào?', act: 'Đặt giúp mình chiếc Vios ngày mai', plan: 'Gợi ý lịch trình 1 ngày ở Đà Nẵng', hello: 'xin chào', vague: 'cọc' })) answers[key] = await ask(text);
    check('trả lời theo dữ liệu và quy định, không đặt hộ, hỏi lại khi chưa rõ', [/chi nhánh KDrive đang hoạt động/.test(answers.branches), /không đặt, hủy hay sửa đơn thay bạn/.test(answers.act), /Đà Nẵng · mẫu, Hà Nội · mẫu/.test(answers.plan), /Thuê xe cần giấy tờ gì\?/.test(answers.hello), /Có phải đặt cọc không\?/.test(answers.vague)], [true, true, true, true, true]); await shot(user, 'tro-ly');
    const before = (await log.innerText()).length; await log.getByRole('group').last().getByRole('button').first().click(); check('chọn câu gợi ý thì có câu trả lời đã duyệt', /cọc bằng 30% tiền thuê/.test(await settled(before)), true);
    await box.fill('Tìm xe 5 chỗ dưới 700 nghìn'); await chat.getByRole('button', { name: 'Gửi', exact: true }).click(); await chat.getByText('Chưa bật trợ lý hỏi đáp.').waitFor();
    check('chưa có mô hình thì trả lại câu hỏi và không trừ lượt', [await box.inputValue(), await chat.getByText('Còn 10/10 lượt hỏi AI hôm nay.').count()], ['Tìm xe 5 chỗ dưới 700 nghìn', 1]);
    await chat.getByText('Khám phá địa điểm và tuyến đường').click(); await chat.getByLabel('Điểm 1', { exact: true }).selectOption({ index: 1 }); await chat.getByLabel('Điểm 2', { exact: true }).selectOption({ index: 2 }); await chat.getByRole('button', { name: 'Xem tuyến ô tô' }).click(); await chat.getByText(/ km/).first().waitFor(); await shot(user, 'tro-ly-tuyen');
    // The daily limit is counted by the server only when the model answers, so its last screen is shown with a stand-in reply.
    await user.route('**/api/v1/ai/quota', r => r.fulfill({ json: { limit: 10, used: 10, remaining: 0, resetAt: `${day(1)}T17:00:00Z`, hotline: { number: '10008888', sample: true } } })); await user.reload(); await user.getByRole('button', { name: 'Mở Trợ lý KDrive' }).click();
    await chat.locator('.assistant-quota-empty').waitFor(); check('hết lượt thì khóa ô hỏi và chỉ đường khác', [await box.isDisabled(), /10008888/.test(await chat.locator('.assistant-quota-empty').innerText())], [true, true]); await shot(user, 'tro-ly-het-luot');
    check('không có lỗi trang hoặc lỗi máy chủ', [user, admin].flatMap(p => p.problems).filter(p => p !== '503 /api/v1/ai/chat'), []);
  } finally { roads.close(); }
});
