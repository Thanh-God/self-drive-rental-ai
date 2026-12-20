// NV1/NV2/NV8: locked vehicle facts + correction, profile phone/password, staff unassignment.
// Real browser against the isolated harness API/MySQL (scripts/coordination/c14-core/run-browser.py), no interception.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, origin = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
async function main() {
  const checks = [], errors = [];
  const check = (name, actual, expected = true) => { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); };
  const http = async (method, url, body, token) => {
    const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  const password = 'BranchBookingTestOnly123!';
  const admin = (await http('POST', '/auth/login', { email: 'admin@example.test', password })).body.token;
  const browser = await chromium.launch({ headless: true });
  const open = async email => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/login'); await page.getByLabel('Email', { exact: true }).fill(email); await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(); await page.waitForURL(u => u.pathname !== '/login'); return page;
  };
  const sent = (page, method, end) => page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname.endsWith(end));
  const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
  try {
    const page = await open('admin@example.test');
    // NV1
    const seed = (await http('GET', '/vehicles/v1')).body, name = 'Xe NV1 ' + Date.now();
    const created = await http('POST', '/admin/vehicles', { name, plate: 'NV1-' + Date.now().toString().slice(-8), brandId: seed.brandId, categoryId: seed.categoryId, homeBranchId: 'dn', seats: 5, transmission: 'AUTO', dailyPrice: 700000, status: 'ACTIVE' }, admin);
    check('Fixture vehicle', created.status, 200);
    await page.goto(origin + '/admin/vehicles');
    await page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) }).getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    for (const label of ['Biển số', 'Hãng xe', 'Loại xe', 'Số chỗ', 'Hộp số']) check('Locked: ' + label, await page.getByLabel(label, { exact: true }).isDisabled());
    check('Price editable', await page.getByLabel('Giá/ngày (VND)', { exact: true }).isEnabled());
    await shot(page, 'nv1-locked');
    await page.getByRole('tab', { name: 'Đính chính', exact: true }).click();
    await page.getByText('Chưa có đính chính.').waitFor();
    await page.getByLabel('Số chỗ đính chính', { exact: true }).fill('7'); await page.getByLabel('Lý do đính chính', { exact: true }).fill('Nhập sai số chỗ khi tạo xe');
    await page.getByRole('button', { name: 'Lưu đính chính', exact: true }).click();
    let wait = sent(page, 'POST', '/spec-correction'); await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    check('Correction saved', (await wait).status(), 200);
    await page.getByText('Số chỗ: 5 → 7').waitFor(); check('History shows the reason', await page.getByRole('region', { name: 'Lịch sử đính chính' }).getByText('Nhập sai số chỗ khi tạo xe').isVisible());
    check('Server has 7 seats', (await http('GET', '/vehicles/' + created.body.id)).body.seats, 7);
    await shot(page, 'nv1-corrected');
    // NV8
    const staff = { email: `nv8-${Date.now()}@example.test`, fullName: 'Nhân viên NV8', password };
    const staffId = (await http('POST', '/admin/accounts', staff, admin)).body.id;
    for (const branchId of ['dn', 'hn']) check('Assigned ' + branchId, (await http('POST', '/admin/staff-branches', { userId: staffId, branchId }, admin)).status, 200);
    const branchName = (await http('GET', '/branches')).body.find(b => b.id === 'dn').name;
    await page.goto(origin + '/admin/accounts');
    const remove = page.getByRole('button', { name: `Gỡ ${staff.fullName} khỏi ${branchName}`, exact: true }); await remove.waitFor(); await shot(page, 'nv8-before');
    await remove.click(); wait = sent(page, 'DELETE', '/admin/staff-branches'); await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    check('Unassigned', (await wait).status(), 200); await remove.waitFor({ state: 'detached' });
    check('Other branch kept', (await http('GET', '/admin/staff-branches', null, admin)).body.filter(l => l.userId === staffId).map(l => l.branchId), ['hn']);
    // NV2
    const me = await open('user@example.test'); await me.goto(origin + '/user/profile');
    await me.getByTestId('profile-email').waitFor(); check('Email is text', await me.getByTestId('profile-email').textContent(), 'user@example.test');
    check('Tabs', await me.getByRole('tab').allTextContents(), ['Hồ sơ', 'GPLX', 'Đổi mật khẩu']);
    const confirmField = me.getByLabel('Mật khẩu hiện tại (để đổi số điện thoại)', { exact: true }); check('No password asked yet', await confirmField.count(), 0);
    await shot(me, 'nv2-profile');
    await me.getByLabel('Số điện thoại').fill('0907654321'); await confirmField.fill('Wrong password 2026!'); await shot(me, 'nv2-phone');
    wait = sent(me, 'PUT', '/me/profile'); await me.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click(); check('Wrong password refused', (await wait).status(), 400);
    await me.getByText('Mật khẩu hiện tại không đúng.').waitFor(); check('Password cleared', await confirmField.inputValue(), '');
    await confirmField.fill(password); wait = sent(me, 'PUT', '/me/profile'); await me.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click(); check('Phone saved', (await wait).status(), 200);
    await me.getByText('Đã cập nhật hồ sơ.').waitFor(); check('Password field gone', await confirmField.count(), 0); check('Phone kept', await me.getByLabel('Số điện thoại').inputValue(), '0907654321');
    check('No page errors', errors, []);
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 1)); }
  console.log('PASS', checks.length);
}
main().catch(e => { console.error(e); process.exit(1); });
