// NV3: condition photos end to end in a real browser against the isolated harness API/MySQL
// (scripts/coordination/c14-core/run-browser.py), no interception. Synthetic canvas pixels, no real car or person.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, origin = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const password = 'BranchBookingTestOnly123!';
async function main() {
  const checks = [], errors = [];
  const check = (name, actual, expected = true) => { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); };
  const http = async (method, url, body, token) => {
    const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  const login = async email => (await http('POST', '/auth/login', { email, password })).body.token;
  const staffToken = await login('staff.dn@example.test'), userToken = await login('user@example.test');
  const vietnamDay = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offset * 86400000));
  // A dn car the customer can book from today.
  const cars = (await http('GET', '/vehicles')).body.filter(v => v.currentBranchId === 'dn' && v.status === 'ACTIVE');
  let vehicle, quote;
  const trip = v => ({ vehicleId: v.id, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: vietnamDay(0), returnDate: vietnamDay(2) });
  // The seed customer has no licence: declare one, upload synthetic pages (the pickup Staff approve them per booking).
  const existing = await http('GET', '/me/license', null, userToken);
  const license = await http('PUT', '/me/license', { licenseNumber: 'NV3-PHOTO-FIXTURE', scheme: 'VN_2025', licenseClass: 'B', expiresOn: '2030-12-31', automaticOnly: false, version: existing.status === 200 && existing.body ? existing.body.version : 0 }, userToken);
  check('Licence declared', license.status, 200);
  const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const licenceForm = new FormData(); licenceForm.append('version', String(license.body.version));
  for (const side of ['front', 'back']) licenceForm.append(side, new Blob([side === 'front' ? sample : Buffer.concat([sample, Buffer.from([0])])], { type: 'image/png' }), side + '.png');
  check('Licence photos uploaded', (await fetch(api + '/me/license/photos', { method: 'PUT', headers: { Authorization: 'Bearer ' + userToken }, body: licenceForm })).status, 200);
  const tried = [];
  for (const v of cars) { const q = await http('POST', '/bookings/quote', trip(v), userToken); tried.push([v.id, q.status, q.body?.message]); if (q.status === 200) { vehicle = v; quote = q.body; break; } }
  assert.ok(vehicle, 'a dn car bookable from today: ' + JSON.stringify(tried).slice(0, 600));
  const browser = await chromium.launch({ headless: true });
  const open = async email => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    if (email) {
      await page.goto(origin + '/login'); await page.getByLabel('Email', { exact: true }).fill(email); await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await page.waitForURL(u => u.pathname !== '/login');
    }
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
  const parts = ['front', 'back', 'left', 'right', 'interior', 'dashboard'];
  const pngs = async page => page.evaluate(names => names.map((name, i) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d');
    g.fillStyle = `hsl(${i * 55},60%,55%)`; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText('Ảnh thử ' + name, 40, 240);
    return c.toDataURL('image/png').split(',')[1];
  }), parts);
  const fill = async (page, form, note) => {
    const data = await pngs(page);
    for (const [i, part] of parts.entries())
      await form.locator(`input[name="${part}"]`).setInputFiles({ name: part + '.png', mimeType: 'image/png', buffer: Buffer.from(data[i], 'base64') });
    if (note) await form.getByLabel('Ghi chú vết trầy xước, móp (nếu có)').fill(note);
  };
  const loaded = async (scope, count) => {
    await scope.locator('img[alt^="Ảnh hiện trạng"]').nth(count - 1).waitFor({ state: 'attached' }); // handover photos sit in a closed <details> after the return
    await scope.page().waitForFunction(([sel, n]) => [...document.querySelectorAll(sel)].filter(i => i.complete && i.naturalWidth > 0).length >= n, ['img[alt^="Ảnh hiện trạng"]', count]);
    return scope.locator('img[alt^="Ảnh hiện trạng"]').count();
  };
  try {
    // 3A: Staff photograph the idle car on the fleet page.
    const staff = await open('staff.dn@example.test');
    await staff.goto(origin + '/staff/fleet');
    const card = staff.locator('article').filter({ has: staff.getByRole('heading', { name: vehicle.name, exact: true }) }).filter({ hasText: vehicle.plate });
    await card.first().waitFor();
    check('One fleet card for the car', await card.count(), 1);
    await card.getByRole('button', { name: 'Chụp ảnh hiện trạng', exact: true }).click();
    const fleetForm = card.locator(`form[aria-label="Ảnh hiện trạng ${vehicle.name}"]`);
    check('Six required file inputs', await fleetForm.locator('input[type="file"][required]').count(), 6);
    await fill(staff, fleetForm, 'Xước nhẹ cản trước (ảnh thử)');
    let wait = staff.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/vehicles/${vehicle.id}/condition`));
    await fleetForm.getByRole('button', { name: 'Lưu 6 ảnh hiện trạng' }).click();
    check('Fleet upload saved', (await wait).status(), 200);
    await card.getByText(`Đã lưu ảnh hiện trạng của ${vehicle.name}.`).waitFor(); await shot(staff, 'a-fleet-saved');

    const guest = await open(null); await guest.goto(origin + '/vehicles/' + vehicle.id);
    await guest.getByTestId('condition-login').waitFor(); check('Guest sees a sign-in link', await guest.getByTestId('condition-login').getByRole('link', { name: 'Đăng nhập' }).count(), 1);
    check('Guest loads no photo', await guest.locator('img[alt^="Ảnh hiện trạng"]').count(), 0); await shot(guest, 'b-vehicle-guest');

    const user = await open('user@example.test'); await user.goto(origin + '/vehicles/' + vehicle.id);
    const section = user.locator('section[aria-labelledby="vehicle-condition-title"]');
    await section.getByText('Xước nhẹ cản trước (ảnh thử)', { exact: false }).waitFor();
    check('Customer sees six loaded photos', await loaded(section, 6), 6); await shot(user, 'c-vehicle-user');

    // 3B: booking for today, confirmed; the contract is accepted on the API (L8 runs as in production).
    let booking = (await http('POST', '/bookings', { ...trip(vehicle), expectedTotal: quote.total }, userToken)).body;
    check('Licence photos approved by pickup Staff', (await http('POST', `/bookings/${booking.id}/license-photo-review`, { version: (await http('GET', '/me/license', null, userToken)).body.version, approve: true, reason: 'NV3 synthetic licence pages' }, staffToken)).status, 200);
    booking = (await http('GET', '/bookings/' + booking.id, null, staffToken)).body.booking;
    let r = await http('POST', `/bookings/${booking.id}/actions`, { next: 'CONFIRMED', version: booking.version }, staffToken);
    check('Confirmed', r.status, 200);
    const accept = await http('POST', `/bookings/${booking.id}/contract/accept`, null, userToken); checks.push({ name: 'Contract accept status', actual: accept.status, expected: 'recorded' });
    const handover = async () => {
      const b = (await http('GET', '/bookings/' + booking.id, null, staffToken)).body.booking;
      return http('POST', `/bookings/${booking.id}/actions`, { next: 'IN_PROGRESS', version: b.version, condition: 'Bàn giao thử', licenseChecked: true, fuelLevel: 6, odometerKm: 12000 }, staffToken);
    };
    r = await handover(); check('No handover without photos', r.status, 400);
    await staff.goto(origin + '/staff/bookings/' + booking.id);
    const before = staff.locator('form[aria-label="Chụp ảnh trước khi giao"]'); await before.waitFor();
    await fill(staff, before, 'Trầy cửa sau phải (ảnh thử)');
    wait = staff.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/bookings/${booking.id}/condition-photos`));
    await before.getByRole('button', { name: 'Lưu 6 ảnh hiện trạng' }).click(); check('Handover set saved', (await wait).status(), 200);
    await staff.getByTestId('condition-awaiting').waitFor(); await shot(staff, 'd-staff-awaiting');
    r = await handover(); check('No handover before the customer answers', r.status, 409);

    await user.goto(origin + '/user/bookings/' + booking.id);
    const answer = user.locator('form[aria-label="Xác nhận hiện trạng xe"]'); await answer.waitFor();
    check('Customer sees the set before answering', await loaded(user.getByTestId('booking-condition'), 6), 6);
    await answer.getByLabel('Có điểm khác biệt').check(); await answer.getByLabel('Điểm khác biệt so với xe thực tế').fill('Vết trầy ở cửa trước, không phải cửa sau');
    await shot(user, 'e-customer-answer');
    wait = user.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/condition-response'));
    await answer.getByRole('button', { name: 'Gửi phản hồi' }).click(); check('Answer saved', (await wait).status(), 200);
    await user.getByTestId('condition-response').filter({ hasText: 'Vết trầy ở cửa trước' }).waitFor();

    r = await handover(); check('Handover after the answer', r.status, 200);
    // 3C: return set first, then the return.
    await staff.goto(origin + '/staff/bookings/' + booking.id);
    const back = staff.locator('form[aria-label="Chụp ảnh khi nhận trả"]'); await back.waitFor();
    await fill(staff, back, 'Xước cản sau khi trả (ảnh thử)');
    wait = staff.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/bookings/${booking.id}/condition-photos`));
    await back.getByRole('button', { name: 'Lưu 6 ảnh hiện trạng' }).click(); check('Return set saved', (await wait).status(), 200);
    const current = (await http('GET', `/vehicles/${vehicle.id}/condition`, null, userToken)).body.current;
    check('Car shows the handover set until the return', current.kind, 'HANDOVER');
    const b = (await http('GET', '/bookings/' + booking.id, null, staffToken)).body.booking;
    r = await http('POST', `/bookings/${booking.id}/actions`, { next: 'RETURNED', version: b.version, condition: 'Nhận trả thử', fuelLevel: 5, odometerKm: 12100 }, staffToken);
    check('Return accepted', r.status, 200);

    await user.goto(origin + '/user/bookings/' + booking.id);
    const panel = user.getByTestId('booking-condition');
    await panel.getByText('Ảnh lúc nhận trả xe', { exact: true }).waitFor();
    check('Handover and return copies (12 photos)', await loaded(panel, 12), 12);
    check('Answer kept in the handover record', await panel.getByText('Khách báo khác biệt', { exact: false }).count() > 0);
    await shot(user, 'f-customer-records');
    await user.goto(origin + '/vehicles/' + vehicle.id);
    await user.locator('section[aria-labelledby="vehicle-condition-title"]').getByText('Xước cản sau khi trả (ảnh thử)', { exact: false }).waitFor();
    check('The return set is now the car condition', true);
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
