// Manual SMTP proof, only through run-browser.py on its guarded isolated fixture.
// Never read an OTP from logs/SQL, capture screenshots/traces, or print raw errors.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');

async function main() {
  const out = process.env.C11_EVIDENCE;
  const checks = [];
  function check(name, actual, expected) {
    // Callers supply only status codes, booleans and aggregate DB state, never personal data.
    checks.push({ name, actual, expected });
    fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 2));
    assert.deepEqual(actual, expected, name);
  }
  assert.equal(process.env.KDRIVE_MAIL_MODE, 'smtp');
  assert.equal(process.env.KDRIVE_HEADED, '1');
  const email = process.env.KDRIVE_OTP_RECIPIENT || '';
  assert.match(email, /^[A-Za-z0-9.!#$%&*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/);
  const seconds = Number(process.env.KDRIVE_MANUAL_OTP_TIMEOUT_SECONDS || '600');
  assert(Number.isInteger(seconds) && seconds >= 1 && seconds <= 1800);
  const fixture = JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE, 'fixture.json')));
  assert(fixture.name.startsWith('kltn-c14-core-') && fixture.port === 33676);
  const config = fs.readFileSync(path.join(out, 'application.private.properties'), 'utf8');
  assert.match(config, /^app.mail.mode=smtp$/m);
  const dbPassword = config.match(/^spring.datasource.password=(.*)$/m)[1];
  const schema = config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
  assert.match(schema, /^kdrive_c14_browser_[a-f0-9]+$/);
  // Hex literal prevents SQL interpolation and keeps the recipient out of SQL diagnostics.
  const emailSql = "CONVERT(0x" + Buffer.from(email.toLowerCase()).toString('hex') + " USING utf8mb4)";
  function sql(query) {
    try {
      return cp.execFileSync('docker', ['exec', '-e', 'MYSQL_PWD=' + dbPassword, fixture.name,
        'mysql', '-uroot', '--batch', '--raw', '-N', schema, '-e', query],
      { encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch { throw Error('Isolated fixture readback failed'); }
  }
  const base = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
  async function req(endpoint, method, body, token) {
    const response = await fetch(api + endpoint, { method, signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  const password = 'Otp!' + crypto.randomBytes(18).toString('hex') + 'A9';
  const fullName = 'Khách SMTP ' + crypto.randomBytes(5).toString('hex');
  const phone = '09' + String(crypto.randomInt(10000000, 100000000));
  const { chromium } = require(process.env.C11_PLAYWRIGHT);
  const browser = await chromium.launch({ headless: false });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    let runtimeErrors = 0;
    page.on('pageerror', () => runtimeErrors++);
    check('Recipient unused in fresh schema', sql(`select count(*) from users where email=${emailSql}`), '0');
    await page.goto(base + '/register');
    await page.getByLabel('Họ và tên', { exact: true }).fill(fullName);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    let wait = page.waitForResponse(r => r.url().endsWith('/auth/register') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
    const registered = await wait;
    check('Register status', registered.status(), 201);
    const registration = await registered.json();
    check('Registered profile unverified', registration.user.emailVerified, false);
    await page.waitForURL('**/verify-email');
    await page.getByRole('heading', { name: 'Xác thực email', exact: true }).waitFor();
    check('Verification form shown', await page.getByLabel('Mã xác thực', { exact: true }).isVisible(), true);
    check('Account pending with hashed OTP', sql(`select concat(email_verification_required,':',isnull(email_verified_at),':',length(email_otp_hash),':',email_otp_attempts) from users where email=${emailSql}`), '1:1:64:0');
    // Register has no phone field; use the existing profile contract, without changing the product.
    const profile = await req('/me/profile', 'PUT', { fullName, phone, currentPassword: password, version: registration.user.version }, registration.token);
    check('Synthetic phone saved through profile', [profile.status, profile.body.phone === phone], [200, true]);
    // Approved contract allows login while unverified; protected operations return EMAIL_NOT_VERIFIED.
    const pendingLogin = await req('/auth/login', 'POST', { email, password });
    check('Pending login allowed by contract', [pendingLogin.status, pendingLogin.body.user?.emailVerified], [200, false]);
    const blocked = await req('/itineraries', 'GET', null, pendingLogin.body.token);
    check('Unverified protected operation blocked', [blocked.status, blocked.body.code], [403, 'EMAIL_NOT_VERIFIED']);

    // 000000 may equal the real code with probability 1e-6; then this negative assertion fails honestly.
    await page.getByLabel('Mã xác thực', { exact: true }).fill('000000');
    wait = page.waitForResponse(r => r.url().endsWith('/auth/email/verify') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Xác thực email', exact: true }).click();
    check('Wrong code refused', (await wait).status(), 400);
    await page.getByRole('alert').filter({ hasText: 'Mã xác thực không đúng' }).waitFor();
    check('Wrong code leaves pending account and persists attempt', sql(`select concat(isnull(email_verified_at),':',email_otp_attempts) from users where email=${emailSql}`), '1:1');
    await page.getByLabel('Mã xác thực', { exact: true }).fill('');
    // Observe only response status/profile, never request contents or the code typed by the user.
    const verifiedResponse = page.waitForResponse(r => r.url().endsWith('/auth/email/verify') &&
      r.request().method() === 'POST' && r.status() === 200, { timeout: seconds * 1000 });
    console.log('Nhập mã trong Gmail vào ô trên trình duyệt');
    const verified = await verifiedResponse;
    check('Manual verification profile', (await verified.json()).emailVerified, true);
    await page.waitForURL('**/user/bookings');
    check('Verified in DB and OTP cleared', sql(`select concat(isnull(email_verified_at),':',isnull(email_otp_hash),':',email_otp_attempts) from users where email=${emailSql}`), '0:1:0');

    // Independent browser session proves login through the form, not the registration session.
    const loginContext = await browser.newContext();
    const loginPage = await loginContext.newPage();
    loginPage.setDefaultTimeout(15000);
    loginPage.on('pageerror', () => runtimeErrors++);
    await loginPage.goto(base + '/login');
    await loginPage.getByLabel('Email', { exact: true }).fill(email);
    await loginPage.getByLabel('Mật khẩu', { exact: true }).fill(password);
    wait = loginPage.waitForResponse(r => r.url().endsWith('/auth/login') && r.request().method() === 'POST');
    await loginPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    const login = await wait;
    check('Verified login succeeds', login.status(), 200);
    check('Login returns verified account', (await login.json()).user.emailVerified, true);
    await loginPage.waitForURL(base + '/');
    check('Login session token present', await loginPage.evaluate(() => Boolean(localStorage.getItem('kdrive.jwt'))), true);
    check('Browser runtime error count', runtimeErrors, 0);
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'PASS SMTP browser proof', checks }, null, 2));
    fs.writeFileSync(path.join(out, 'LIMITATIONS.txt'), 'Manual SMTP OTP on isolated fixture. Login before verification is allowed by contract. Register has no phone field; synthetic phone set through profile API. Fixed wrong code can coincide with real OTP (1e-6). No screenshots, trace, OTP, passwords or recipient stored. Delivery confirmed by manual verification, not mailbox inspection.');
  } finally { await browser.close(); }
}
main().catch(() => { console.error('SMTP proof failed or timed out; inspect safe browser assertions. Private diagnostics omitted.'); process.exitCode = 1; });
