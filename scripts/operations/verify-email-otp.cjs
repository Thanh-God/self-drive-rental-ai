// EV1 browser proof: sign-up, email OTP in dev-log mode, what an unverified USER can and cannot do, and verification.
// Runs only through scripts/coordination/c14-core/run-browser.py on an isolated MySQL fixture schema.
// The OTP is read from the owned backend log (MAIL_MODE=dev-log); no email is sent anywhere.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, base = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const fixture = JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE, 'fixture.json')));
const config = fs.readFileSync(path.join(out, 'application.private.properties'), 'utf8');
assert(config.includes('app.mail.mode=dev-log'));
const password = config.match(/^spring.datasource.password=(.*)$/m)[1], schema = config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
assert.match(schema, /^kdrive_c14_browser_[a-f0-9]+$/);
const checks = [], errors = [];
function check(name, actual, expected) { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 2)); }
function sql(query) { try { return cp.execFileSync('docker', ['exec', '-e', 'MYSQL_PWD=' + password, fixture.name, 'mysql', '-uroot', '--batch', '--raw', '-N', schema, '-e', query], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim(); } catch { throw Error('Isolated fixture readback failed'); } }
async function req(token, endpoint, method = 'GET', body) {
  const r = await fetch(api + endpoint, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await r.text(); let parsed = null; try { parsed = JSON.parse(text); } catch { /* empty or non-JSON body */ }
  return { status: r.status, body: parsed };
}
// The dev-log sender writes one WARN line per issued code; the address is masked, the code is the last six digits.
function codesInLog() { return [...fs.readFileSync(path.join(out, 'backend.log'), 'utf8').matchAll(/OTP email chỉ thử nghiệm \(dev-log\), recipient=(\S+) code=(\d{6})/g)].map(m => ({ recipient: m[1], code: m[2] })); }
async function waitForCodes(count) { for (let i = 0; i < 50; i++) { const c = codesInLog(); if (c.length >= count) return c; await new Promise(r => setTimeout(r, 200)); } throw Error('No OTP line in backend log'); }

async function main() {
  const email = 'ev1-' + crypto.randomBytes(4).toString('hex') + '@example.test';
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  try {
    // 1. A guest signs up through the form and lands on the code page, signed in.
    await page.goto(base + '/register');
    await page.getByLabel('Họ và tên', { exact: true }).fill('Khách thử xác thực email');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('OtpBrowserOnly123!');
    let wait = page.waitForResponse(r => r.url().endsWith('/auth/register'));
    await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
    const registered = await wait; check('Register status', registered.status(), 201);
    check('Register says not verified', (await registered.json()).user.emailVerified, false);
    await page.waitForURL('**/verify-email');
    await page.getByRole('heading', { name: 'Xác thực email', exact: true }).waitFor();
    check('Account stored as pending', sql(`select concat(email_verification_required,':',isnull(email_verified_at),':',isnull(email_otp_hash),':',email_otp_attempts) from users where email='${email}'`), '1:1:0:0');
    const issued = await waitForCodes(1);
    check('One code issued at sign-up', issued.length, 1);
    check('Log masks the address', issued[0].recipient.includes(email), false);
    check('Code never stored in clear', sql(`select email_otp_hash='${issued[0].code}' or length(email_otp_hash)<>64 from users where email='${email}'`), '0');
    const token = await page.evaluate(() => localStorage.getItem('kdrive.jwt'));
    check('Signed in after sign-up', typeof token === 'string' && token.length > 20, true);
    check('Resend waits 60 seconds', await page.getByRole('button', { name: /Gửi lại sau \d+s/ }).isDisabled(), true);
    await page.screenshot({ path: path.join(out, 'verify-email-page.png'), fullPage: true });

    // 2. Unverified: the banner shows, the catalog and the quote work, the request button is blocked with a reason.
    await page.goto(base + '/vehicles');
    await page.getByRole('alert').filter({ hasText: 'Email chưa được xác thực' }).waitFor();
    check('Banner names what is blocked', (await page.getByRole('alert').filter({ hasText: 'Email chưa được xác thực' }).innerText()).includes('đặt xe, đặt cọc hoặc dùng AI'), true);
    // The licence declaration stays open while unverified (a quote needs one; this is the existing booking rule).
    await page.goto(base + '/user/profile'); await page.getByRole('tab', { name: 'GPLX', exact: true }).click();
    await page.getByLabel('Số giấy phép', { exact: true }).fill('SYNTHETIC-EV1-BROWSER');
    await page.getByLabel('Hệ giấy phép', { exact: true }).selectOption('VN_2025'); await page.getByLabel('Hạng bằng', { exact: true }).selectOption('B'); await page.getByLabel('Ngày hết hạn', { exact: true }).fill('2035-12-31');
    wait = page.waitForResponse(r => r.url().endsWith('/me/license') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Lưu thông tin GPLX', exact: true }).click();
    check('Licence declaration allowed while unverified', (await wait).status(), 200);
    // R2: both licence photos too, so that the email is the only thing left blocking the request.
    const imagePage = await browser.newPage(); await imagePage.setContent('<p>GPLX GIẢ LẬP — KHÔNG PHẢI GIẤY TỜ THẬT</p>'); const image = await imagePage.screenshot(); await imagePage.close();
    for (const label of ['Ảnh mặt trước', 'Ảnh mặt sau']) await page.getByLabel(label, { exact: true }).setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: image });
    wait = page.waitForResponse(r => r.url().endsWith('/me/license/photos') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Lưu hai mặt ảnh GPLX', exact: true }).click();
    check('Licence photos allowed while unverified', (await wait).status(), 200);
    const day = new Date(Date.now() + 3 * 86400000 + 7 * 3600000).toISOString().slice(0, 10), end = new Date(Date.now() + 5 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
    await page.goto(base + `/user/bookings/new?vehicleId=v1&start=${day}&end=${end}&pickupBranchId=dn&returnBranchId=dn`);
    wait = page.waitForResponse(r => r.url().endsWith('/bookings/quote'));
    await page.getByRole('button', { name: 'Kiểm tra lịch & báo giá', exact: true }).click();
    check('Quote allowed while unverified', (await wait).status(), 200);
    check('Notice to verify before requesting', await page.getByText('trước khi gửi yêu cầu thuê hoặc vào luồng cọc').count() > 0, true);
    await page.locator('.license-readiness[data-state="PENDING_REVIEW"]').waitFor();
    check('Licence ready, photos waiting for staff review', await page.locator('.license-readiness').getAttribute('data-state'), 'PENDING_REVIEW');
    await page.getByRole('checkbox', { name: 'Tôi xác nhận thời gian, chi nhánh và tổng báo giá.', exact: true }).check();
    check('Request button disabled by the email alone', await page.getByRole('button', { name: 'Gửi yêu cầu thuê', exact: true }).isDisabled(), true);
    check('Assistant hidden while unverified', await page.getByRole('button', { name: 'Mở Trợ lý KDrive', exact: true }).count(), 0);
    await page.screenshot({ path: path.join(out, 'unverified-booking-blocked.png'), fullPage: true });
    const input = { vehicleId: 'v1', pickupBranchId: 'dn', returnBranchId: 'dn', expectedTotal: 1300000, pickupDate: day, returnDate: end };
    for (const [name, endpoint, method, body] of [['Booking create', '/bookings', 'POST', input], ['Chat', '/ai/chat', 'POST', { message: 'Xin chào' }], ['Itinerary list', '/itineraries', 'GET']]) {
      const r = await req(token, endpoint, method, body);
      check(name + ' blocked by backend', [r.status, r.body && r.body.code], [403, 'EMAIL_NOT_VERIFIED']);
    }
    check('No booking created', sql('select count(*) from bookings'), '0');

    // 3. A wrong code is refused and the attempt is persisted (not rolled back).
    await page.goto(base + '/verify-email');
    const wrong = issued[0].code === '000000' ? '999999' : '000000';
    await page.getByLabel('Mã xác thực', { exact: true }).fill(wrong);
    wait = page.waitForResponse(r => r.url().endsWith('/auth/email/verify'));
    await page.getByRole('button', { name: 'Xác thực email', exact: true }).click();
    check('Wrong code status', (await wait).status(), 400);
    await page.getByRole('alert').filter({ hasText: 'Mã xác thực không đúng' }).waitFor();
    check('Wrong attempt persisted', sql(`select email_otp_attempts from users where email='${email}'`), '1');

    // R3: reopening the code page resumes the wait from when the server sent the code instead of restarting it.
    await page.reload(); await page.getByRole('heading', { name: 'Xác thực email', exact: true }).waitFor();
    const waiting = page.getByRole('button', { name: /^Gửi lại sau \d+s$/ }); await waiting.waitFor();
    const left = Number((await waiting.innerText()).match(/(\d+)s/)[1]);
    check('Reload resumes the wait', left > 0 && left <= 60 && await waiting.isDisabled(), true);
    // Once the wait has passed on the server clock, resend is open as soon as the page opens.
    sql(`update users set email_otp_sent_at=DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 2 MINUTE) where email='${email}'`);
    await page.reload(); await page.getByRole('heading', { name: 'Xác thực email', exact: true }).waitFor();
    const resendNow = page.getByRole('button', { name: 'Gửi lại mã', exact: true });
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Gửi lại mã' && !b.disabled));
    check('Resend open once the wait has passed', await resendNow.isEnabled(), true);
    wait = page.waitForResponse(r => r.url().endsWith('/auth/email/resend'));
    await resendNow.click(); check('Resend status', (await wait).status(), 204);
    await page.getByText('Đã gửi mã mới').waitFor();
    const reissued = await waitForCodes(2), fresh = reissued[1].code;
    check('Second code issued', reissued.length, 2);
    check('Wait restarts after a resend', await page.getByRole('button', { name: /^Gửi lại sau \d+s$/ }).isDisabled(), true);
    check('New code resets the wrong attempts', sql(`select email_otp_attempts from users where email='${email}'`), '0');
    if (fresh !== issued[0].code) {
      await page.getByLabel('Mã xác thực', { exact: true }).fill(issued[0].code);
      wait = page.waitForResponse(r => r.url().endsWith('/auth/email/verify'));
      await page.getByRole('button', { name: 'Xác thực email', exact: true }).click();
      check('Old code refused after resend', (await wait).status(), 400);
    }

    // 4. The right (new) code verifies the account; the banner and the blocks go away.
    await page.getByLabel('Mã xác thực', { exact: true }).fill(fresh);
    wait = page.waitForResponse(r => r.url().endsWith('/auth/email/verify'));
    await page.getByRole('button', { name: 'Xác thực email', exact: true }).click();
    const verified = await wait; check('Verify status', verified.status(), 200);
    check('Profile now verified', (await verified.json()).emailVerified, true);
    await page.waitForURL('**/user/bookings');
    check('Stored as verified, code cleared', sql(`select concat(isnull(email_verified_at),':',isnull(email_otp_hash),':',email_otp_attempts) from users where email='${email}'`), '0:1:0');
    check('Banner gone', await page.getByRole('alert').filter({ hasText: 'Email chưa được xác thực' }).count(), 0);
    check('Verifying again after success changes nothing', (await req(token, '/auth/email/verify', 'POST', { code: fresh })).status, 200);
    check('Still verified, no code stored', sql(`select concat(isnull(email_verified_at),':',isnull(email_otp_hash)) from users where email='${email}'`), '0:1');
    check('Resend refused once verified', (await req(token, '/auth/email/resend', 'POST')).status, 409);
    await page.goto(base + `/user/bookings/new?vehicleId=v1&start=${day}&end=${end}&pickupBranchId=dn&returnBranchId=dn`);
    wait = page.waitForResponse(r => r.url().endsWith('/bookings/quote'));
    await page.getByRole('button', { name: 'Kiểm tra lịch & báo giá', exact: true }).click(); await wait;
    check('Verification notice gone', await page.getByText('trước khi gửi yêu cầu thuê hoặc vào luồng cọc').count(), 0);
    // R2: the same request, through the form, now goes all the way to a stored booking.
    await page.getByRole('checkbox', { name: 'Tôi xác nhận thời gian, chi nhánh và tổng báo giá.', exact: true }).check();
    const send = page.getByRole('button', { name: 'Gửi yêu cầu thuê', exact: true });
    check('Request button enabled once verified', await send.isEnabled(), true);
    await page.screenshot({ path: path.join(out, 'verified-booking-form.png'), fullPage: true });
    wait = page.waitForResponse(r => r.url().endsWith('/bookings') && r.request().method() === 'POST');
    await send.click(); const created = await wait; check('Request created through the form', created.status(), 201);
    const bookingId = (await created.json()).id; await page.waitForURL('**/user/bookings/' + bookingId);
    check('One booking, owned by the new account', sql(`select concat(count(*),':',sum(b.user_id=u.id)) from bookings b join users u on u.email='${email}'`), '1:1');
    check('Itinerary list open once verified', (await req(token, '/itineraries')).status, 200);
    await page.screenshot({ path: path.join(out, 'verified-booking-created.png'), fullPage: true });

    // 5. The seeded customer (before V17) is never asked to verify.
    const seed = await req(null, '/auth/login', 'POST', { email: 'user@example.test', password: 'BranchBookingTestOnly123!' });
    check('Seed user verified', seed.body.user.emailVerified, true);
    const seedPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await seedPage.context().addInitScript(jwt => localStorage.setItem('kdrive.jwt', jwt), seed.body.token);
    seedPage.on('pageerror', e => errors.push(e.message));
    await seedPage.goto(base + '/vehicles'); await seedPage.waitForLoadState('networkidle');
    check('Seed user sees no banner', await seedPage.getByRole('alert').filter({ hasText: 'Email chưa được xác thực' }).count(), 0);
    check('Seed user has the assistant', await seedPage.locator('button.assistant-launcher').count(), 1);

    check('Desktop viewport', await page.evaluate(() => [innerWidth, innerHeight]), [1440, 900]);
    check('Browser runtime errors', errors, []);
    fs.writeFileSync(path.join(out, 'LIMITATIONS.txt'), 'MAIL_MODE=dev-log only: the code is read from the owned backend log. No SMTP, no real email delivery. Isolated MySQL fixture schema.');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
