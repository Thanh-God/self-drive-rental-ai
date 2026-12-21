// NV6: Admin records a car moved between branches in a real browser against the isolated harness API/MySQL
// (scripts/coordination/c14-core/run-browser.py), no interception. Synthetic cars only.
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
  const admin = await login('admin@example.test'), staff = await login('staff.dn@example.test');
  const seed = (await http('GET', '/vehicles/v1')).body, tag = Date.now().toString(36).toUpperCase();
  const car = async (suffix) => (await http('POST', '/admin/vehicles', { name: 'NV6 xe thử ' + suffix, plate: `NV6-${tag}-${suffix}`, brandId: seed.brandId, categoryId: seed.categoryId, homeBranchId: 'dn', seats: seed.seats, transmission: seed.transmission, dailyPrice: 500000, status: 'ACTIVE', description: 'Xe tổng hợp' }, admin)).body;
  const moved = await car('A'), stale = await car('B');
  check('Staff cannot transfer', (await http('POST', `/admin/vehicles/${moved.id}/transfer`, { toBranchId: 'hn', reason: 'x', expectedVersion: moved.version }, staff)).status, 403);
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    p.setDefaultTimeout(20000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(origin + '/login'); await p.getByLabel('Email', { exact: true }).fill('admin@example.test'); await p.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await p.waitForURL(u => u.pathname !== '/login');
    const open = async (vehicle) => {
      await p.goto(origin + '/admin/vehicles'); await p.getByLabel('Tìm kiếm xe', { exact: true }).fill(vehicle.plate);
      const card = p.locator('article').filter({ hasText: vehicle.plate }); await card.waitFor();
      await card.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
      await p.getByRole('tab', { name: 'Điều chuyển', exact: true }).click();
      const form = p.locator('form[aria-label="Điều chuyển xe"]'); await form.waitFor(); return form;
    };
    let form = await open(moved);
    check('Current branch shown', await form.getByText('Chi nhánh hiện tại:').textContent(), 'Chi nhánh hiện tại: Đà Nẵng · mẫu');
    check('Target choices exclude current branch', await form.getByLabel('Chi nhánh đích').locator('option').allTextContents(), ['Chọn chi nhánh…', 'Hà Nội · mẫu']);
    await form.getByLabel('Chi nhánh đích').selectOption('hn'); await form.getByLabel('Lý do điều chuyển').fill('Cân đối xe cho cao điểm (thử)');
    await form.getByRole('button', { name: 'Lưu điều chuyển' }).click();
    const dialog = p.getByRole('dialog'); check('Confirmation names both branches', (await dialog.textContent()).includes('từ Đà Nẵng · mẫu tới Hà Nội · mẫu'));
    let wait = p.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/admin/vehicles/${moved.id}/transfer`));
    await dialog.getByRole('button', { name: 'Xác nhận' }).click(); check('Transfer saved', (await wait).status(), 200);
    await p.getByText('Đã ghi nhận điều chuyển xe.').waitFor();
    const history = p.locator('[aria-label="Lịch sử điều chuyển"]'); await history.getByText('Đà Nẵng · mẫu → Hà Nội · mẫu').waitFor();
    check('History names the reason', (await history.textContent()).includes('Cân đối xe cho cao điểm (thử)'));
    await p.screenshot({ path: path.join(out, 'a-transfer-saved.png'), fullPage: true });
    const after = (await http('GET', `/vehicles/${moved.id}`)).body;
    check('Car now at hn, home kept', [after.currentBranchId, after.homeBranchId], ['hn', 'dn']);
    check('Public view hides history', 'transferHistory' in after, false);

    form = await open(stale);
    check('Another admin moved the car first', (await http('POST', `/admin/vehicles/${stale.id}/transfer`, { toBranchId: 'hn', reason: 'Đi trước', expectedVersion: stale.version }, admin)).status, 200);
    await form.getByLabel('Chi nhánh đích').selectOption('hn'); await form.getByLabel('Lý do điều chuyển').fill('Bản nháp cũ');
    await form.getByRole('button', { name: 'Lưu điều chuyển' }).click();
    wait = p.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/admin/vehicles/${stale.id}/transfer`));
    await p.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click(); check('Stale form refused', (await wait).status(), 409);
    await p.getByText('Xe đã thay đổi.').first().waitFor();
    check('No success after refusal', await p.getByText('Đã ghi nhận điều chuyển xe.').count(), 0);
    check('Draft kept', await form.getByLabel('Lý do điều chuyển').inputValue(), 'Bản nháp cũ');
    check('Only the first move recorded', (await http('GET', `/admin/vehicles/${stale.id}/transfers`, null, admin)).body.length, 1);
    await p.screenshot({ path: path.join(out, 'b-transfer-stale.png'), fullPage: true });
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
