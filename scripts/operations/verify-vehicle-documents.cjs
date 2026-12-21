// NV7: Admin enters inspection/insurance expiry in a real browser against the isolated harness API/MySQL
// (scripts/coordination/c14-core/run-browser.py), no interception. Synthetic cars only; production default (rule on).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, origin = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const password = 'BranchBookingTestOnly123!';
// Vietnam calendar day + n, as yyyy-MM-dd.
const day = n => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const shown = iso => iso.split('-').reverse().join('/');
async function main() {
  const checks = [], errors = [];
  const check = (name, actual, expected = true) => { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); };
  const http = async (method, url, body, token) => {
    const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  const login = async email => (await http('POST', '/auth/login', { email, password })).body.token;
  const admin = await login('admin@example.test'), staff = await login('staff.dn@example.test'), user = await login('user@example.test');
  const seed = (await http('GET', '/vehicles/v1')).body, tag = Date.now().toString(36).toUpperCase();
  const car = (await http('POST', '/admin/vehicles', { name: 'NV7 xe thử', plate: `NV7-${tag}`, brandId: seed.brandId, categoryId: seed.categoryId, homeBranchId: 'dn', seats: seed.seats, transmission: seed.transmission, dailyPrice: 500000, status: 'ACTIVE', description: 'Xe tổng hợp' }, admin)).body;
  const trip = (from, to) => ({ vehicleId: car.id, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: day(from), returnDate: day(to), expectedTotal: 1000000 });
  const offered = async (from, to) => (await http('GET', `/vehicles/search?pickupBranchId=dn&returnBranchId=dn&pickupDate=${day(from)}&returnDate=${day(to)}`)).body.items.some(i => i.vehicle.id === car.id);
  let quote = await http('POST', '/bookings/quote', trip(2, 4), user);
  check('New car without papers cannot be quoted', [quote.status, quote.body.message], [409, 'Xe chưa được cập nhật hạn đăng kiểm và bảo hiểm nên chưa thể cho thuê.']);
  check('Search hides the car without papers', await offered(2, 4), false);
  check('Seed car still offered', (await http('GET', `/vehicles/search?pickupBranchId=dn&returnBranchId=dn&pickupDate=${day(2)}&returnDate=${day(4)}`)).body.items.some(i => i.vehicle.id === 'v1'), true);
  check('Staff cannot set dates', (await http('PUT', `/admin/vehicles/${car.id}/documents`, { inspectionExpiresOn: day(9), insuranceExpiresOn: day(200), expectedVersion: car.version }, staff)).status, 403);
  check('Staff cannot read overview', (await http('GET', '/admin/vehicles/documents', null, staff)).status, 403);
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(origin + '/login'); await p.getByLabel('Email', { exact: true }).fill('admin@example.test'); await p.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await p.waitForURL(u => u.pathname !== '/login');
    await p.goto(origin + '/admin/vehicles');
    const overview = p.locator('[aria-label="Hạn đăng kiểm và bảo hiểm"]');
    const row = overview.locator('li').filter({ hasText: car.plate }); await row.waitFor();
    check('Overview flags the new car as missing', (await row.textContent()).includes('Chưa nhập hạn'));
    check('Overview leaves seed car (valid to 2030) out', await overview.locator('li').filter({ hasText: seed.plate }).count(), 0);
    await row.getByRole('button', { name: 'Cập nhật hạn' }).click();
    const form = p.locator('form[aria-label="Hạn giấy tờ xe"]'); await form.waitFor();
    await form.getByLabel('Hạn đăng kiểm').fill(day(9)); await form.getByLabel('Hạn bảo hiểm bắt buộc').fill(day(200));
    await form.getByRole('button', { name: 'Lưu hạn giấy tờ' }).click();
    const dialog = p.getByRole('dialog');
    check('Confirmation names both dates', (await dialog.textContent()).includes(`đăng kiểm đến ${shown(day(9))}, bảo hiểm đến ${shown(day(200))}`));
    const wait = p.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(`/admin/vehicles/${car.id}/documents`));
    await dialog.getByRole('button', { name: 'Xác nhận' }).click(); check('Dates saved', (await wait).status(), 200);
    await p.getByText('Đã lưu hạn đăng kiểm và bảo hiểm.').waitFor();
    await p.locator('[aria-label="Đơn bị ảnh hưởng bởi hạn giấy tờ"]').getByText('Không có đơn nào bị ảnh hưởng bởi hạn mới.').waitFor();
    await form.getByText('Trạng thái: Sắp hết hạn (≤ 30 ngày)').waitFor();
    check('Form shows saved inspection date', await form.getByLabel('Hạn đăng kiểm').inputValue(), day(9));
    await overview.locator('li').filter({ hasText: car.plate }).getByText('Sắp hết hạn (≤ 30 ngày)').waitFor();
    await p.screenshot({ path: path.join(out, 'a-documents-saved.png'), fullPage: true });
    check('Public car view hides the dates', 'inspectionExpiresOn' in (await http('GET', `/vehicles/${car.id}`)).body, false);
    check('Trip ending on the expiry day is offered', await offered(7, 9), true);
    check('Trip ending after the expiry day is hidden', await offered(8, 10), false);
    quote = await http('POST', '/bookings/quote', trip(8, 10), user);
    check('Quote after expiry names the inspection date', [quote.status, quote.body.message], [409, `Hạn đăng kiểm của xe (${shown(day(9))}) kết thúc trước ngày trả xe nên chưa thể cho thuê.`]);
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
