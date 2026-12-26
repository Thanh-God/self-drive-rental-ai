// Not only "does it work" but "does it work well": double clicks, a stale window, phone and tablet width, names for screen readers,
// Esc, a broken or unreachable server, and how long the pages take with 3 cars and with about 200 cars and 500 bookings.
const { web, check, day, call, sql, open, run, shot } = require('./lib.cjs');
const { extraCar, tab, detail, start, licence, request, review, actOn, acceptContract, handOver } = require('./steps.cjs');
const PAGES = require('./pages.cjs');
const SLOW = 3000, CARS = 200, BOOKINGS = 500;

/** What is wrong with the page at its present width: sideways overflow, controls without a name, main buttons something else lies on. */
const faults = page => page.evaluate(() => {
  const found = [], root = document.documentElement, wide = root.scrollWidth - innerWidth; if (wide > 0) found.push(`tràn ngang ${wide}px`);
  const seen = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const text = ids => (ids || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join('').trim();
  const words = e => (e.innerText || '').trim() || [...e.querySelectorAll('img[alt], [aria-label], svg title')].map(x => x.getAttribute('alt') || x.getAttribute('aria-label') || x.textContent).join('').trim();
  const name = e => e.getAttribute('aria-label') || text(e.getAttribute('aria-labelledby')) || [...(e.labels || [])].map(l => l.textContent).join('').trim() || e.title || (/^(A|BUTTON|SUMMARY)$/.test(e.tagName) ? words(e) : '');
  const say = e => `<${e.tagName.toLowerCase()} class="${e.className}" name="${e.getAttribute('name') || ''}">`;
  for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea, button, a[href], [role=button], [role=tab]')) if (seen(e) && !name(e)) found.push(`không có tên: ${say(e)}`);
  for (const e of document.querySelectorAll('.btn:not(:disabled)')) {
    if (!seen(e)) continue; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (!e.contains(top) && !top?.contains(e)) found.push(`nút bị che: ${words(e)} bởi ${top ? say(top) : 'mép màn hình'}`);
  }
  scrollTo(0, 0); return [...new Set(found)];
});

const failed = page => page.getByRole('alert').filter({ visible: true });

run('quality', async browser => {
  const s = await start(browser), { user, staff, userToken, staffToken, adminToken } = s; await licence(s);
  const mine = async () => (await call(userToken, '/bookings')).body;
  const writes = page => { const sent = []; page.on('request', r => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname.replace(/^.*\/bookings/, '')); }); return sent; };
  const second = await open(browser, staffToken), again = page => page.goto(page.url()), twice = button => button.dblclick();

  // 1. Double clicks and two windows write once. The second window still shows the page as it was and is told so.
  await user.route('**/api/v1/bookings', async route => { if (route.request().method() === 'POST') await new Promise(done => setTimeout(done, 400)); await route.continue(); });
  const before = (await mine()).length, sent = writes(user), id = await request(s, 'v1', day(0), day(2), undefined, 'dn', twice);
  check('bấm đúp gửi yêu cầu chỉ tạo một đơn', [(await mine()).length - before, sent.filter(p => p === '').length], [1, 1]);
  await review(s, id); await detail(second, 'staff', id); const stale = await actOn({ staff: second }, 'CONFIRMED');
  const form = await actOn(s, 'CONFIRMED'); await form.getByRole('button', { name: 'Xác nhận đơn thuê' }).dblclick(); await staff.locator('select option[value=IN_PROGRESS]').waitFor({ state: 'attached' });
  const version = (await s.booking(id)).version; await stale.getByRole('button', { name: 'Xác nhận đơn thuê' }).click(); await second.getByRole('alert').first().waitFor();
  check('cửa sổ cũ được báo đơn đã đổi, không ghi gì thêm', [/đã|tải lại/i.test(await second.getByRole('alert').first().innerText()), (await s.booking(id)).version], [true, version]); await shot(second, 'cua-so-cu');
  await acceptContract(s, id); await staff.reload(); await tab(staff, 'Thanh toán'); await again(second); await tab(second, 'Thanh toán');
  const rent = page => page.getByRole('form', { name: 'Ghi nhận phần tiền thuê còn lại' }); for (const page of [staff, second]) await rent(page).getByRole('checkbox').check();
  const paid = writes(staff); await rent(staff).getByRole('button', { name: 'Ghi nhận đã thu' }).dblclick(); await rent(staff).waitFor({ state: 'detached' });
  const after = (await s.booking(id)).version; await rent(second).getByRole('button', { name: 'Ghi nhận đã thu' }).click(); await second.getByRole('alert').first().waitFor();
  check('thu tiền chỉ ghi một lần dù bấm đúp hay hai người cùng ghi', [paid.length, (await s.booking(id)).rentalBalance.status, (await s.booking(id)).version], [1, 'RECORDED', after]);
  await staff.reload(); const given = writes(staff); await handOver(s, 12000, twice); await staff.getByText('Đang thuê').first().waitFor();
  check('giao xe chỉ ghi một lần', [given.filter(p => p.endsWith('/actions')).length, (await s.booking(id)).status], [1, 'IN_PROGRESS']);

  // 2. Every page of every role, at both narrow widths, then with a server that fails and with none at all.
  const list = { ...PAGES, user: [...PAGES.user, [`/user/bookings/${id}`, /./], [`/user/bookings/${id}/contract`, /./]], dn: [...PAGES.dn, [`/staff/bookings/${id}`, /./]], admin: [...PAGES.admin, [`/admin/bookings/${id}`, /./]] };
  const token = { user: userToken, dn: staffToken, admin: adminToken }, wrong = [], times = {};
  const visit = async (page, url, title) => { const from = Date.now(); await page.goto(web + url); await page.getByRole('heading', { level: 1, name: title }).first().waitFor(); await page.waitForLoadState('networkidle'); return Date.now() - from - 500; }; // networkidle itself waits half a second
  await Promise.all(Object.keys(list).map(async who => {
    const page = await open(browser, token[who]); let asked = 0; page.on('request', r => { if (/\/api\/v1\/(?!auth\/me)/.test(r.url())) asked++; });
    for (const [url, title] of list[who]) {
      asked = 0;
      for (const [width, height] of [[1440, 1000], [375, 812], [768, 1024]]) {
        await page.setViewportSize({ width, height }); await visit(page, url, title); const areas = await page.getByRole('tab').count();
        if (width !== 768) await shot(page, `trang-${who}-${url.replace(id, 'don').replace(/\W+/g, '-')}-${width}`);
        for (let i = 0; i < Math.max(1, areas); i++) { if (areas) { await page.getByRole('tab').nth(i).click(); await page.waitForLoadState('networkidle'); } for (const fault of await faults(page)) wrong.push(`${who} ${url} ${width}px${areas ? ` thẻ ${i + 1}` : ''}: ${fault}`); }
      }
      wrong.push(...page.problems.splice(0).map(p => `${who} ${url}: ${p}`)); if (!asked) continue;
      for (const [kind, answer] of [['lỗi 500', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Lỗi thử"}' })], ['mất mạng', r => r.abort()]]) {
        await page.route(/\/api\/v1\/(?!auth\/me)/, answer); await page.goto(web + url); await page.waitForLoadState('networkidle');
        const told = await failed(page).count(), button = await page.getByRole('button', { name: /tải lại|thử lại/i }).count(), scripts = page.problems.splice(0).filter(p => p.startsWith('script'));
        if (!told) wrong.push(`${who} ${url} ${kind}: không báo lỗi`); if (!button) wrong.push(`${who} ${url} ${kind}: không có nút tải lại`); wrong.push(...scripts.map(p => `${who} ${url} ${kind}: ${p}`));
        if (!told || !button || scripts.length) await shot(page, `loi-${who}-${url.replace(/\W+/g, '-')}-${kind === 'mất mạng' ? 'mang' : '500'}`);
        await page.unroute(/\/api\/v1\/(?!auth\/me)/); if (!told || !button || kind === 'mất mạng') continue;
        // The server is back: the button must bring the page back too.
        for (let i = 0; i < button && await failed(page).count(); i++) { const again = page.getByRole('button', { name: /tải lại|thử lại/i }).filter({ visible: true }).first(); if (!await again.count()) break; const now = await failed(page).count(); await again.click(); for (let t = 0; t < 30 && await failed(page).count() >= now; t++) await page.waitForTimeout(100); await page.waitForTimeout(500); }
        const left = await failed(page).count(); if (left) { wrong.push(`${who} ${url}: máy chủ đã chạy lại mà bấm tải lại vẫn còn ${left} báo lỗi`); await shot(page, `con-loi-${who}-${url.replace(/\W+/g, '-')}`); }
      }
    }
  }));

  if (wrong.length) console.log('  ' + wrong.join('\n  '));

  // 3. Esc closes what opened, and the keyboard goes back to the button that opened it.
  const admin = await open(browser, adminToken); await admin.goto(`${web}/admin/catalog`); const remove = admin.getByRole('button', { name: /^Xóa / }).first(); await remove.click(); await admin.getByRole('dialog').waitFor(); await admin.keyboard.press('Escape'); await admin.getByRole('dialog').waitFor({ state: 'detached' });
  check('Esc đóng hộp thoại, con trỏ về nút cũ', await remove.evaluate(e => e === document.activeElement), true);
  await user.goto(web); await user.getByRole('button', { name: /Trợ lý/ }).first().click(); await user.getByRole('dialog').waitFor(); await user.keyboard.press('Escape'); await user.getByRole('dialog').waitFor({ state: 'detached' });

  // 4. Opening times, first with the three sample cars, then with a full shop. Slow pages are listed; they do not fail the run.
  const measure = async when => { for (const who of Object.keys(list)) { const page = await open(browser, token[who]); for (const [url, title] of list[who]) (times[`${who} ${url.replace(id, '…')}`] ??= {})[when] = await visit(page, url, title); wrong.push(...page.problems.map(p => `${who} ${when}: ${p}`)); await page.context().close(); } };
  await measure('ít');
  const inTurn = async (count, job) => { let next = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (next < count) await job(next++); })); };
  const made = []; await inTurn(CARS - 3, async i => { made.push(await extraCar(adminToken, `NHIEU-${i}`)); });
  // One account may not hold two bookings for the same days, so the history is copied from the booking above, spread over the new cars.
  const when = 'DATEADD(DAY, CASE WHEN MOD(x, 5) = 0 THEN 3 * x ELSE -3 * x END,';
  sql(`CREATE TABLE many AS SELECT b.*, r."X" AS x FROM bookings b, SYSTEM_RANGE(1, ${BOOKINGS}) r WHERE b.id = '${id}';
    UPDATE many SET id = RANDOM_UUID(), start_at = ${when} start_at), end_at = ${when} end_at), created_at = DATEADD(MINUTE, -x, created_at),
      vehicle_id = (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY plate) n FROM vehicles WHERE plate LIKE 'NHIEU-%') WHERE n = 1 + MOD(x, ${CARS - 3})),
      expires_at = DATEADD(DAY, 1, expires_at), status = CASE MOD(x, 5) WHEN 0 THEN 'PENDING' WHEN 1 THEN 'CANCELLED' WHEN 2 THEN 'REJECTED' ELSE 'COMPLETED' END;
    ALTER TABLE many DROP COLUMN x; INSERT INTO bookings SELECT * FROM many; DROP TABLE many;`);
  check('đã có đủ dữ liệu lớn', [(await call(null, '/vehicles')).body.length >= CARS, (await mine()).length >= BOOKINGS], [true, true]);
  await measure('nhiều');
  for (const [page, t] of Object.entries(times)) if (Math.max(t.ít, t.nhiều) > SLOW) console.log(`  cần xem: ${page} mở ${t.ít} ms với 3 xe, ${t.nhiều} ms với ${CARS} xe`);
  console.log('  thời gian (ms, ít → nhiều):', Object.entries(times).map(([page, t]) => `${page} ${t.ít}→${t.nhiều}`).join('; '));
  check('không trang nào tràn, che nút, thiếu tên hoặc im lặng khi lỗi', wrong, []);
});
