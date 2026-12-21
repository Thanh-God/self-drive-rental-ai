// NV5: Staff puts a car with bookings into maintenance in a real browser against the isolated harness API/MySQL
// (scripts/coordination/c14-core/run-browser.py), no interception. Synthetic car, customer and bookings only.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, origin = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const password = 'BranchBookingTestOnly123!';
const day = n => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const CHANGED = 'Danh sách đơn bị ảnh hưởng đã thay đổi. Vui lòng xem lại danh sách trước khi chuyển xe sang bảo trì.';
async function main() {
  const checks = [], errors = [];
  const check = (name, actual, expected = true) => { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); };
  const http = async (method, url, body, token) => {
    const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  const login = async email => (await http('POST', '/auth/login', { email, password })).body.token;
  const admin = await login('admin@example.test'), staff = await login('staff.dn@example.test'), staffHn = await login('staff.hn@example.test'), user = await login('user@example.test');
  const seed = (await http('GET', '/vehicles/v1')).body, tag = Date.now().toString(36).toUpperCase();
  let car = (await http('POST', '/admin/vehicles', { name: 'NV5 xe thử', plate: `NV5-${tag}`, brandId: seed.brandId, categoryId: seed.categoryId, homeBranchId: 'dn', seats: seed.seats, transmission: seed.transmission, dailyPrice: 500000, status: 'ACTIVE', description: 'Xe tổng hợp' }, admin)).body;
  check('Papers entered for the synthetic car', (await http('PUT', `/admin/vehicles/${car.id}/documents`, { inspectionExpiresOn: '2030-12-31', insuranceExpiresOn: '2030-12-31', expectedVersion: car.version }, admin)).status, 200);
  // The seed customer has no licence: declare one and upload synthetic pages (pickup Staff approve them per booking).
  const existing = await http('GET', '/me/license', null, user);
  const license = await http('PUT', '/me/license', { licenseNumber: 'NV5-MAINT-FIXTURE', scheme: 'VN_2025', licenseClass: 'B', expiresOn: '2030-12-31', automaticOnly: false, version: existing.status === 200 && existing.body ? existing.body.version : 0 }, user);
  check('Licence declared', license.status, 200);
  const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const pages = new FormData(); pages.append('version', String(license.body.version));
  for (const side of ['front', 'back']) pages.append(side, new Blob([side === 'front' ? sample : Buffer.concat([sample, Buffer.from([0])])], { type: 'image/png' }), side + '.png');
  check('Licence photos uploaded', (await fetch(api + '/me/license/photos', { method: 'PUT', headers: { Authorization: 'Bearer ' + user }, body: pages })).status, 200);
  const book = async (from, to) => {
    const trip = { vehicleId: car.id, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: day(from), returnDate: day(to) };
    const quote = await http('POST', '/bookings/quote', trip, user); assert.equal(quote.status, 200, JSON.stringify(quote.body));
    const made = await http('POST', '/bookings', { ...trip, expectedTotal: quote.body.total }, user); assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body;
  };
  const confirm = async (id) => {
    await http('POST', `/bookings/${id}/license-photo-review`, { version: (await http('GET', '/me/license', null, user)).body.version, approve: true, reason: 'NV5 synthetic licence pages' }, staff);
    const b = (await http('GET', '/bookings/' + id, null, staff)).body.booking;
    return http('POST', `/bookings/${id}/actions`, { next: 'CONFIRMED', version: b.version }, staff);
  };
  const early = await book(3, 5); check('Early trip confirmed', (await confirm(early.id)).status, 200);
  const late = await book(8, 10);
  const impact = async (token) => http('GET', `/vehicles/${car.id}/maintenance-impact`, null, token);
  let list = await impact(staff);
  check('Impact lists the live hold and the confirmed trip, latest first', list.body.bookings.map(b => [b.bookingId, b.status]), [[late.id, 'PENDING'], [early.id, 'CONFIRMED']]);
  check('Staff of another branch cannot read it', (await impact(staffHn)).status, 403);
  check('Customer cannot read it', (await impact(user)).status, 403);
  car = (await http('GET', '/vehicles/' + car.id)).body;
  check('API refuses maintenance without the list', (await http('PATCH', `/vehicles/${car.id}/operation`, { status: 'MAINTENANCE', version: car.version }, staff)).body.message, CHANGED);

  const browser = await chromium.launch({ headless: true });
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(origin + '/login'); await p.getByLabel('Email', { exact: true }).fill('staff.dn@example.test'); await p.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await p.waitForURL(u => u.pathname !== '/login');
    const openCard = async () => {
      await p.goto(origin + '/staff/fleet'); // the Staff fleet view lists every car of the assigned branches, unfiltered
      const card = p.locator('article').filter({ hasText: car.plate }); await card.waitFor(); return card;
    };
    let card = await openCard();
    await card.getByRole('button', { name: 'Bảo trì', exact: true }).click();
    let dialog = p.getByRole('dialog'); await dialog.waitFor();
    const text = await dialog.textContent();
    check('Dialog counts both bookings', text.includes('ảnh hưởng 2 đơn'));
    check('Dialog names the hold and the confirmed trip', text.includes(`Đơn ${late.id} · Đang giữ chỗ`) && text.includes(`Đơn ${early.id} · Đã xác nhận`));
    await p.screenshot({ path: path.join(out, 'a-maintenance-confirm.png'), fullPage: true });
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    check('Cancel keeps the car active', (await http('GET', '/vehicles/' + car.id)).body.status, 'ACTIVE');

    // The list changes while the dialog is open: the old confirmation is refused.
    await card.getByRole('button', { name: 'Bảo trì', exact: true }).click(); dialog = p.getByRole('dialog'); await dialog.waitFor();
    check('Hold confirmed meanwhile', (await confirm(late.id)).status, 200);
    let wait = p.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith(`/vehicles/${car.id}/operation`));
    await dialog.getByRole('button', { name: 'Xác nhận' }).click(); check('Stale list refused', (await wait).status(), 409);
    await p.getByText(CHANGED).first().waitFor();
    check('Car still active after refusal', (await http('GET', '/vehicles/' + car.id)).body.status, 'ACTIVE');
    check('No impact panel after refusal', await p.locator('[aria-label="Đơn bị ảnh hưởng do xe bảo trì"]').count(), 0);

    card = await openCard();
    await card.getByRole('button', { name: 'Bảo trì', exact: true }).click(); dialog = p.getByRole('dialog'); await dialog.waitFor();
    check('Fresh dialog shows both as confirmed', (await dialog.textContent()).includes(`Đơn ${late.id} · Đã xác nhận`));
    wait = p.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith(`/vehicles/${car.id}/operation`));
    await dialog.getByRole('button', { name: 'Xác nhận' }).click(); check('Maintenance saved', (await wait).status(), 200);
    const panel = p.locator('[aria-label="Đơn bị ảnh hưởng do xe bảo trì"]');
    await panel.getByText(`Đơn ${late.id}`, { exact: false }).waitFor();
    check('Panel tells Staff to cancel latest first', (await panel.textContent()).includes('đơn muộn nhất'));
    await p.screenshot({ path: path.join(out, 'b-maintenance-list.png'), fullPage: true });
    check('Car in maintenance', (await http('GET', '/vehicles/' + car.id)).body.status, 'MAINTENANCE');
    check('Nothing cancelled automatically', [(await http('GET', '/bookings/' + early.id, null, staff)).body.booking.status, (await http('GET', '/bookings/' + late.id, null, staff)).body.booking.status], ['CONFIRMED', 'CONFIRMED']);

    // Staff cancels as BUSINESS, latest first, after contacting the customer.
    for (const b of (await impact(staff)).body.bookings) {
      const current = (await http('GET', '/bookings/' + b.bookingId, null, staff)).body.booking;
      check('Business cancellation ' + b.bookingId, (await http('POST', `/bookings/${b.bookingId}/actions`, { next: 'CANCELLED', version: current.version, reason: 'Xe bảo trì đột xuất (thử)', cancellationKind: 'BUSINESS', customerContacted: true }, staff)).status, 200);
    }
    check('List empty after handling', (await impact(staff)).body.bookings.length, 0);
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
