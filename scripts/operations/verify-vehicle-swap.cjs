// NV5c: a confirmed booking whose car is in maintenance moves to another car only when the customer accepts, in a real
// browser against the isolated harness API/MySQL (scripts/coordination/c14-core/run-browser.py), no interception.
// Synthetic cars, customer licence and bookings only; price unchanged; the reissued contract is accepted again.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, origin = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const password = 'BranchBookingTestOnly123!';
const day = n => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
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
  const makeCar = async (name, plate, price) => {
    const car = (await http('POST', '/admin/vehicles', { name, plate, brandId: seed.brandId, categoryId: seed.categoryId, homeBranchId: 'dn', seats: seed.seats, transmission: seed.transmission, dailyPrice: price, status: 'ACTIVE', description: 'Xe tổng hợp' }, admin)).body;
    check('Papers for ' + plate, (await http('PUT', `/admin/vehicles/${car.id}/documents`, { inspectionExpiresOn: '2030-12-31', insuranceExpiresOn: '2030-12-31', expectedVersion: car.version }, admin)).status, 200);
    return car;
  };
  const first = await makeCar('NV5c xe đã đặt', `SWA-${tag}`, 700000), spare = await makeCar('NV5c xe thay thế', `SWB-${tag}`, 550000);
  const existing = await http('GET', '/me/license', null, user);
  const license = await http('PUT', '/me/license', { licenseNumber: 'NV5C-SWAP-FIXTURE', scheme: 'VN_2025', licenseClass: 'B', expiresOn: '2030-12-31', automaticOnly: false, version: existing.status === 200 && existing.body ? existing.body.version : 0 }, user);
  check('Licence declared', license.status, 200);
  const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const pages = new FormData(); pages.append('version', String(license.body.version));
  for (const side of ['front', 'back']) pages.append(side, new Blob([side === 'front' ? sample : Buffer.concat([sample, Buffer.from([0])])], { type: 'image/png' }), side + '.png');
  check('Licence photos uploaded', (await fetch(api + '/me/license/photos', { method: 'PUT', headers: { Authorization: 'Bearer ' + user }, body: pages })).status, 200);
  const book = async (from, to) => {
    const trip = { vehicleId: first.id, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: day(from), returnDate: day(to) };
    const quote = await http('POST', '/bookings/quote', trip, user); assert.equal(quote.status, 200, JSON.stringify(quote.body));
    const made = await http('POST', '/bookings', { ...trip, expectedTotal: quote.body.total }, user); assert.equal(made.status, 201, JSON.stringify(made.body));
    await http('POST', `/bookings/${made.body.id}/license-photo-review`, { version: (await http('GET', '/me/license', null, user)).body.version, approve: true, reason: 'NV5c synthetic licence pages' }, staff);
    const b = (await http('GET', '/bookings/' + made.body.id, null, staff)).body.booking;
    check('Confirmed ' + from, (await http('POST', `/bookings/${b.id}/actions`, { next: 'CONFIRMED', version: b.version }, staff)).status, 200);
    return (await http('GET', '/bookings/' + b.id, null, user)).body.booking;
  };
  const early = await book(3, 5), late = await book(8, 10);
  const contractOf = async id => (await http('GET', `/bookings/${id}/contract`, null, user)).body[0];
  check('Customer accepted the first contract', (await http('POST', `/bookings/${early.id}/contract/accept`, { revision: 1 }, user)).status, 200);
  const impact = (await http('GET', `/vehicles/${first.id}/maintenance-impact`, null, staff)).body;
  const car = (await http('GET', '/vehicles/' + first.id)).body;
  check('Car put into maintenance with the shown list', (await http('PATCH', `/vehicles/${first.id}/operation`, { status: 'MAINTENANCE', version: car.version, impactRevision: impact.revision }, staff)).status, 200);
  check('Staff of the return-less branch cannot list cars', [403, 404].includes((await http('GET', `/bookings/${early.id}/vehicle-swap/candidates`, null, staffHn)).status));
  check('Admin cannot propose', (await http('POST', `/bookings/${early.id}/vehicle-swap`, { version: early.version, replacementVehicleId: spare.id, reason: 'x' }, admin)).status, 403);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = async (email) => {
      const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
      p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(e.message));
      await p.goto(origin + '/login'); await p.getByLabel('Email', { exact: true }).fill(email); await p.getByLabel('Mật khẩu', { exact: true }).fill(password);
      await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await p.waitForURL(u => u.pathname !== '/login');
      return p;
    };
    const propose = async (p, booking) => {
      await p.goto(`${origin}/staff/bookings/${booking.id}`);
      const section = p.locator('[aria-label="Đổi xe do bảo trì"]'); await section.waitFor();
      await section.getByRole('button', { name: 'Tìm xe thay thế' }).click();
      const option = section.getByLabel(new RegExp(spare.plate)); await option.waitFor();
      check('Only cars that fit are offered ' + booking.id, (await section.textContent()).includes(first.plate), false);
      await option.check();
      await section.locator('textarea').fill('Xe đang bảo trì hệ thống phanh (thử)');
      const wait = p.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/bookings/${booking.id}/vehicle-swap`));
      await section.getByRole('button', { name: 'Gửi đề xuất cho khách' }).click(); check('Proposal saved ' + booking.id, (await wait).status(), 200);
      await section.getByText('Đang chờ khách trả lời').waitFor();
    };
    const sp = await page('staff.dn@example.test');
    await propose(sp, early);
    await sp.screenshot({ path: path.join(out, 'a-staff-proposal.png'), fullPage: true });
    check('Nothing moved before the answer', (await http('GET', '/bookings/' + early.id, null, user)).body.booking.vehicleId, first.id);
    await propose(sp, late);

    const up = await page('user@example.test');
    await up.goto(`${origin}/user/bookings/${early.id}`);
    let offer = up.locator('[aria-label="Đề xuất đổi xe"]'); await offer.waitFor();
    const text = await offer.textContent();
    check('Offer names the replacement', text.includes(spare.plate));
    check('Offer keeps the price', text.includes('giữ nguyên'));
    await up.screenshot({ path: path.join(out, 'b-customer-offer.png'), fullPage: true });
    let wait = up.waitForResponse(r => r.request().method() === 'POST' && r.url().includes(`/bookings/${early.id}/vehicle-swap/`) && r.url().endsWith('/accept'));
    await offer.getByRole('button', { name: 'Đồng ý đổi xe' }).click(); check('Customer accepted', (await wait).status(), 200);
    await up.getByTestId('vehicle-swap-status').waitFor();
    const moved = (await http('GET', '/bookings/' + early.id, null, user)).body.booking;
    check('Booking moved to the replacement', [moved.vehicleId, moved.vehicleName], [spare.id, 'NV5c xe thay thế']);
    check('Price, total and deposit unchanged', [moved.dailyPrice, moved.total, moved.deposit?.amount], [early.dailyPrice, early.total, early.deposit?.amount]);
    let contract = await contractOf(early.id);
    check('Contract reissued and waiting for acceptance', [contract.revision, contract.accepted_at], [2, null]);
    check('An old page cannot accept the new revision', (await http('POST', `/bookings/${early.id}/contract/accept`, { revision: 1 }, user)).status, 409);

    await up.goto(`${origin}/user/bookings/${early.id}/contract`);
    await up.getByText('Hợp đồng phát hành lại (bản 2)', { exact: false }).waitFor();
    const form = up.locator('form[aria-label="Đồng ý hợp đồng"]');
    await form.locator('input[type="checkbox"]').check();
    wait = up.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/bookings/${early.id}/contract/accept`));
    await form.getByRole('button', { name: 'Đồng ý' }).click(); check('New contract accepted', (await wait).status(), 200);
    await up.getByTestId('contract-accepted').waitFor();
    await up.screenshot({ path: path.join(out, 'c-reissued-contract.png'), fullPage: true });
    contract = await contractOf(early.id);
    check('Acceptance stored on revision 2', [contract.revision, contract.accepted_at !== null], [2, true]);

    await up.goto(`${origin}/user/bookings/${late.id}`);
    offer = up.locator('[aria-label="Đề xuất đổi xe"]'); await offer.waitFor();
    wait = up.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/decline'));
    await offer.getByRole('button', { name: 'Không đồng ý' }).click(); check('Customer declined', (await wait).status(), 200);
    await up.getByTestId('vehicle-swap-status').waitFor();
    const kept = (await http('GET', '/bookings/' + late.id, null, staff)).body.booking;
    check('Declined booking keeps its car and contract', [kept.vehicleId, kept.vehicleSwap.status, (await contractOf(late.id)).revision], [first.id, 'DECLINED', 1]);
    check('Staff cancels it as BUSINESS', (await http('POST', `/bookings/${late.id}/actions`, { next: 'CANCELLED', version: kept.version, reason: 'Khách không đồng ý đổi xe (thử)', cancellationKind: 'BUSINESS', customerContacted: true }, staff)).status, 200);
    check('Maintenance list empty', (await http('GET', `/vehicles/${first.id}/maintenance-impact`, null, staff)).body.bookings.length, 0);
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
