// P4-M4.4 (L9, Q8/Q9): real desktop UI against the isolated C14 harness API/MySQL, no interception.
// Run only via c14-core/run-browser.py --rental-balance (rental balance on, deposit off). Synthetic data only;
// DEMO records, never real money; never the website database.
// A: customer cancels after the remaining rent is recorded -> "Cần hoàn cho khách"; Admin records the refund in the UI.
// B: Staff business cancellation after the record -> refund due as well.
// C/D: dated synthetic fixtures (SQL moves the rental dates into the past): no-show is hidden/refused once the rent is
//      recorded; otherwise the no-show form needs "Khách không báo hủy trước khi hết ngày nhận".
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.C11_PLAYWRIGHT);
const out = process.env.C11_EVIDENCE, base = 'http://127.0.0.1:5300', api = 'http://127.0.0.1:8300/api/v1';
const fixture = JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE, 'fixture.json'), 'utf8'));
const config = fs.readFileSync(path.join(out, 'application.private.properties'), 'utf8');
assert(config.includes('app.rental-balance-enabled=true')); assert(!config.includes('app.deposit-enabled=true'));
const password = config.match(/^spring.datasource.password=(.*)$/m)[1];
const accountPassword = config.match(/^app.seed-password=(.*)$/m)[1];
const schema = config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
assert.match(schema, /^kdrive_c14_browser_[a-f0-9]+$/); assert.equal(fixture.port, 33676); assert.match(fixture.name, /^kltn-c14-core-/);
const checks = [], errors = [], consoleErrors = [];
function check(name, actual, expected) { assert.deepEqual(actual, expected, name); checks.push({ name, actual, expected }); fs.writeFileSync(path.join(out, 'browser-assertions.json'), JSON.stringify(checks, null, 2)); }
function sql(q) { try { return cp.execFileSync('docker', ['exec', '-e', 'MYSQL_PWD=' + password, fixture.name, 'mysql', '--default-character-set=utf8mb4', '-uroot', '-N', '--raw', '--batch', schema, '-e', q], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim(); } catch { throw Error('Isolated SQL failed; private details withheld'); } }
async function req(t, url, method = 'GET', body) { const r = await fetch(api + url, { method, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null }; }
async function token(email) { const r = await req(null, '/auth/login', 'POST', { email, password: accountPassword }); assert.equal(r.status, 200); return r.body.token; }
const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const day = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
// Start of a Vietnam calendar day as a UTC DB timestamp (end = last microsecond of that day).
const dbDay = (n, end = false) => new Date(Date.parse(day(n) + 'T00:00:00+07:00') + (end ? 86400000 - 1 : 0)).toISOString().replace('T', ' ').replace('Z', '');
const money = n => n.toLocaleString('vi-VN');
const recordBody = (amount, method, reference, key, version) => ({ amountVnd: amount, method, reference, idempotencyKey: key, expectedVersion: version, confirmed: true });
function balanceRow(id) { return sql(`SELECT status,version,rental_balance_amount,rental_balance_method,rental_balance_reference,rental_balance_log FROM bookings WHERE id='${id}'`); }
function logKinds(id) { const log = sql(`SELECT rental_balance_log FROM bookings WHERE id='${id}'`); return log && log !== 'NULL' ? JSON.parse(log).map(e => e.kind) : []; }

async function main() {
  check('Real MySQL 8.4', sql('SELECT VERSION()').startsWith('8.4.'), true);
  check('DB date Vietnam', sql('SELECT DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)'), today); check('Fresh bookings', sql('SELECT COUNT(*) FROM bookings'), '0');
  sql("UPDATE vehicles SET current_branch_id='dn',status='ACTIVE' WHERE id IN ('v1','v3')");
  const admin = await token('admin@example.test'), user = await token('user@example.test'), dn = await token('staff.dn@example.test');
  const license = await req(user, '/me/license', 'PUT', { licenseNumber: 'SYNTHETIC-L9-NOT-REAL', scheme: 'VN_2025', licenseClass: 'B', expiresOn: '2035-12-31', automaticOnly: false, version: 0 });
  check('License declared', license.status, 200);
  const browser = await chromium.launch({ headless: true }), pages = [];
  const blank = await browser.newPage({ viewport: { width: 320, height: 200 } }); await blank.setContent('<body style="background:#fff3e0;font:20px sans-serif">GPLX GIẢ LẬP L9 — KHÔNG PHẢI GIẤY TỜ THẬT</body>'); const image = await blank.screenshot(); await blank.close();
  const form = new FormData(); form.append('version', String(license.body.version)); for (const side of ['front', 'back']) form.append(side, new Blob([image], { type: 'image/png' }), side + '.png');
  check('Synthetic licence photos uploaded', (await fetch(api + '/me/license/photos', { method: 'PUT', headers: { authorization: 'Bearer ' + user }, body: form })).status, 200);
  let photosApproved = false;
  async function approvePhotos(id) {
    if (photosApproved) return; const current = (await req(user, '/me/license')).body;
    check('Pickup Staff approves synthetic photos', (await req(dn, '/bookings/' + id + '/license-photo-review', 'POST', { version: current.version, approve: true, reason: 'L9 synthetic photos checked' })).status, 200); photosApproved = true;
  }
  async function page(t) {
    const c = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await c.addInitScript(jwt => localStorage.setItem('kdrive.jwt', jwt), t);
    const p = await c.newPage(); pages.push(p); p.setDefaultTimeout(15000);
    p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); }); return p;
  }
  async function open(p, area, id) { const r = p.waitForResponse(x => new URL(x.url()).pathname === '/api/v1/bookings/' + id && x.request().method() === 'GET'); await p.goto(base + `/${area}/bookings/${id}`); check(area + ' opens ' + id, (await r).status(), 200); await p.getByRole('heading', { level: 1 }).first().waitFor(); if(area!=='user') { await p.getByRole('tab', { name: 'Thanh toán', exact: true }).click(); } }
  async function shot(p, name, region) { if (region) await region.scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(out, name + '.png'), fullPage: false }); check(name + ' no horizontal overflow', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); }
  async function apiBooking(vehicle, from, to) {
    const q = await req(user, '/bookings/quote', 'POST', { vehicleId: vehicle, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: day(from), returnDate: day(to) });
    check(vehicle + ' API quote ' + day(from), q.status, 200);
    const b = await req(user, '/bookings', 'POST', { vehicleId: vehicle, pickupBranchId: 'dn', returnBranchId: 'dn', pickupDate: day(from), returnDate: day(to), expectedTotal: q.body.total });
    check(vehicle + ' API booking ' + day(from), b.status, 201); await approvePhotos(b.body.id);
    check(b.body.id + ' API confirm', (await req(dn, '/bookings/' + b.body.id + '/actions', 'POST', { next: 'CONFIRMED', version: b.body.version })).status, 200);
    return b.body.id;
  }
  const version = id => Number(sql(`SELECT version FROM bookings WHERE id='${id}'`));
  const ids = {};
  try {
    const customer = await page(user), staff = await page(dn), manager = await page(admin);

    // ---- A (pickup in 3 days: a customer self-cancels only 24 h or more before pickup): customer books in the UI, Staff confirms and records the remaining rent, customer cancels, Admin refunds.
    await customer.goto(base + `/user/bookings/new?vehicleId=v1&start=${day(3)}&end=${day(5)}&pickupBranchId=dn&returnBranchId=dn`);
    let r = customer.waitForResponse(x => x.url().endsWith('/bookings/quote'));
    await customer.getByRole('button', { name: 'Kiểm tra lịch & báo giá', exact: true }).click(); const qr = await r; check('A quote HTTP', qr.status(), 200); const quote = await qr.json();
    check('A two calendar days', quote.rentalDays, 2);
    r = customer.waitForResponse(x => x.url().endsWith('/bookings') && x.request().method() === 'POST');
    await customer.getByRole('checkbox', { name: 'Tôi xác nhận thời gian, chi nhánh và tổng báo giá.', exact: true }).check();
    await customer.getByRole('button', { name: 'Gửi yêu cầu thuê', exact: true }).click(); const cr = await r; check('A UI booking created', cr.status(), 201);
    const a = ids.a = (await cr.json()).id; const total = Number(sql(`SELECT total FROM bookings WHERE id='${a}'`)); check('A total matches quote', total, quote.total);
    check('A no deposit required', sql(`SELECT deposit_required FROM bookings WHERE id='${a}'`), '0');
    await approvePhotos(a);
    await open(staff, 'staff', a); await staff.getByLabel('Chuyển trạng thái', { exact: true }).selectOption('CONFIRMED');
    r = staff.waitForResponse(x => x.url().endsWith('/bookings/' + a + '/actions'));
    await staff.getByRole('button', { name: 'Xác nhận đơn thuê', exact: true }).click(); check('A Staff UI confirm', (await r).status(), 200);
    check('A policy rental-balance-v1', sql(`SELECT rental_balance_policy FROM bookings WHERE id='${a}'`), 'rental-balance-v1');
    await open(staff, 'staff', a);
    const balance = staff.getByRole('region', { name: 'Phần tiền thuê còn lại', exact: true });
    check('A due heading', (await balance.getByRole('heading').innerText()).includes('Chưa ghi nhận'), true);
    check('A no-show form not offered before pickup day', await staff.getByRole('form', { name: 'Ghi nhận khách không đến nhận', exact: true }).count(), 0);
    const rec = staff.getByRole('form', { name: 'Ghi nhận phần tiền thuê còn lại', exact: true });
    await rec.getByLabel('Phương thức thu', { exact: true }).selectOption('CASH');
    await rec.getByLabel('Số phiếu thu (không bắt buộc)', { exact: true }).fill('PT-L9-0001'); await rec.getByRole('checkbox').check();
    r = staff.waitForResponse(x => x.url().endsWith('/bookings/' + a + '/rental-balance') && x.request().method() === 'POST');
    await rec.getByRole('button', { name: 'Ghi nhận đã thu', exact: true }).click(); check('A Staff UI records remaining rent', (await r).status(), 200);
    check('A SQL rent recorded', sql(`SELECT CONCAT(rental_balance_amount,'|',rental_balance_method,'|',rental_balance_reference,'|',rental_balance_recorded_by) FROM bookings WHERE id='${a}'`), `${total}|CASH|PT-L9-0001|demo-staff-dn`);
    check('A log RECORDED', logKinds(a), ['RECORDED']);
    check('A Admin refund refused while confirmed', (await req(admin, '/bookings/' + a + '/rental-balance/refund', 'POST', recordBody(total, 'CASH', null, randomUUID(), version(a)))).status, 409);

    await open(customer, 'user', a); await customer.getByLabel('Yêu cầu xử lý', { exact: true }).selectOption('CANCELLED');
    await customer.getByLabel('Lý do', { exact: true }).fill('SYNTHETIC L9: khách đổi kế hoạch');
    r = customer.waitForResponse(x => x.url().endsWith('/bookings/' + a + '/actions'));
    await customer.getByRole('button', { name: 'Xác nhận hủy đơn', exact: true }).click(); check('A customer UI cancels', (await r).status(), 200);
    check('A SQL cancelled', sql(`SELECT status FROM bookings WHERE id='${a}'`), 'CANCELLED'); check('A log REFUND_DUE', logKinds(a), ['RECORDED', 'REFUND_DUE']);
    await open(customer, 'user', a);
    const userBalance = customer.getByRole('region', { name: 'Phần tiền thuê còn lại', exact: true });
    check('A customer sees refund due', (await userBalance.getByRole('heading').innerText()).includes('Cần hoàn cho khách'), true);
    check('A customer told Admin records the refund', (await userBalance.innerText()).includes('quản trị viên ghi nhận khi đã hoàn'), true);
    check('A customer has no log', await userBalance.getByText('Nhật ký ghi nhận').count(), 0);
    await shot(customer, 'a-customer-refund-due', userBalance);
    const userView = (await req(user, '/bookings/' + a)).body.booking.rentalBalance;
    check('A API customer REFUND_DUE', [userView.status, userView.refund.status, userView.refund.amount], ['REFUND_DUE', 'REFUND_DUE', total]);

    await open(staff, 'staff', a);
    check('A Staff has no refund form', await staff.getByRole('form', { name: 'Ghi nhận hoàn tiền thuê', exact: true }).count(), 0);
    const beforeRefused = balanceRow(a);
    check('A Staff API refund forbidden', (await req(dn, '/bookings/' + a + '/rental-balance/refund', 'POST', recordBody(total, 'CASH', null, randomUUID(), version(a)))).status, 403);
    check('A customer API refund forbidden', (await req(user, '/bookings/' + a + '/rental-balance/refund', 'POST', recordBody(total, 'CASH', null, randomUUID(), version(a)))).status, 403);
    check('A partial refund refused', (await req(admin, '/bookings/' + a + '/rental-balance/refund', 'POST', recordBody(total - 1000, 'CASH', null, randomUUID(), version(a)))).status, 409);
    check('A refused refunds change nothing', balanceRow(a), beforeRefused);

    await open(manager, 'admin', a);
    const refund = manager.getByRole('form', { name: 'Ghi nhận hoàn tiền thuê', exact: true });
    check('A Admin refund amount locked', (await refund.innerText()).includes(money(total)), true);
    let refundCalls = 0; manager.on('request', x => { if (x.url().endsWith('/rental-balance/refund')) refundCalls++; });
    await refund.getByLabel('Phương thức hoàn', { exact: true }).selectOption('BANK_TRANSFER'); await refund.getByRole('checkbox').check();
    await refund.getByRole('button', { name: 'Ghi nhận đã hoàn', exact: true }).click();
    check('A transfer without reference blocked in the form', await refund.evaluate(f => f.checkValidity()), false);
    check('A blocked form sends nothing', refundCalls, 0); check('A blocked form writes nothing', balanceRow(a), beforeRefused);
    await refund.getByLabel('Mã tham chiếu giao dịch (bắt buộc)', { exact: true }).fill('HT-L9-0001');
    await shot(manager, 'a-admin-refund-form', refund);
    r = manager.waitForResponse(x => x.url().endsWith('/bookings/' + a + '/rental-balance/refund'));
    await refund.getByRole('button', { name: 'Ghi nhận đã hoàn', exact: true }).click(); check('A Admin UI records refund', (await r).status(), 200);
    check('A one refund request', refundCalls, 1);
    check('A log REFUNDED', logKinds(a), ['RECORDED', 'REFUND_DUE', 'REFUNDED']);
    const refundedEntry = JSON.parse(sql(`SELECT rental_balance_log FROM bookings WHERE id='${a}'`)).at(-1);
    check('A refund entry', [refundedEntry.amount, refundedEntry.method, refundedEntry.reference], [total, 'BANK_TRANSFER', 'HT-L9-0001']);
    await open(manager, 'admin', a);
    check('A Admin sees refunded', (await manager.getByRole('region', { name: 'Phần tiền thuê còn lại', exact: true }).getByRole('heading').innerText()).includes('Đã hoàn cho khách'), true);
    check('A refund form gone after refund', await manager.getByRole('form', { name: 'Ghi nhận hoàn tiền thuê', exact: true }).count(), 0);
    const afterRefund = balanceRow(a);
    check('A second refund refused', (await req(admin, '/bookings/' + a + '/rental-balance/refund', 'POST', recordBody(total, 'CASH', null, randomUUID(), version(a)))).status, 409);
    check('A refunded record cannot be reversed', (await req(admin, '/bookings/' + a + '/rental-balance/reverse', 'POST', { reason: 'SYNTHETIC sau hủy', idempotencyKey: randomUUID(), expectedVersion: version(a), confirmed: true })).status, 409);
    check('A refused after refund changes nothing', balanceRow(a), afterRefund);
    await open(customer, 'user', a);
    const done = customer.getByRole('region', { name: 'Phần tiền thuê còn lại', exact: true });
    check('A customer sees refunded with reference', (await done.innerText()).includes('HT-L9-0001'), true);
    await shot(customer, 'a-customer-refunded', done);

    // ---- B: Staff business cancellation after the record also owes the rent back.
    const b = ids.b = await apiBooking('v3', 10, 11); const totalB = Number(sql(`SELECT total FROM bookings WHERE id='${b}'`));
    check('B API record rent', (await req(dn, '/bookings/' + b + '/rental-balance', 'POST', recordBody(totalB, 'CASH', null, randomUUID(), version(b)))).status, 200);
    await open(staff, 'staff', b); await staff.getByLabel('Chuyển trạng thái', { exact: true }).selectOption('CANCELLED');
    await staff.getByLabel('Lý do', { exact: true }).fill('SYNTHETIC L9: xe hỏng, không giao được');
    await staff.getByLabel('Nguyên nhân hủy', { exact: true }).selectOption('BUSINESS');
    await staff.getByRole('checkbox', { name: /Đã liên hệ báo khách/ }).check();
    r = staff.waitForResponse(x => x.url().endsWith('/bookings/' + b + '/actions'));
    await staff.getByRole('button', { name: 'Xác nhận hủy đơn', exact: true }).click(); check('B Staff UI business cancel', (await r).status(), 200);
    check('B log REFUND_DUE', logKinds(b), ['RECORDED', 'REFUND_DUE']);
    check('B refund reason', JSON.parse(sql(`SELECT rental_balance_log FROM bookings WHERE id='${b}'`)).at(-1).reason, 'Đơn bị hủy: SYNTHETIC L9: xe hỏng, không giao được');

    // ---- C/D: dated synthetic fixtures. Bookings are created and confirmed through the API, then SQL moves their rental
    // days into the past so the pickup day has ended (no clock override exists in the running backend).
    const c = ids.c = await apiBooking('v3', 5, 6); const totalC = Number(sql(`SELECT total FROM bookings WHERE id='${c}'`));
    check('C API record rent', (await req(dn, '/bookings/' + c + '/rental-balance', 'POST', recordBody(totalC, 'CASH', null, randomUUID(), version(c)))).status, 200);
    const d = ids.d = await apiBooking('v1', 8, 9);
    sql(`UPDATE bookings SET start_at='${dbDay(-3)}',end_at='${dbDay(-2, true)}' WHERE id='${c}'`);
    sql(`UPDATE bookings SET start_at='${dbDay(-5)}',end_at='${dbDay(-4, true)}' WHERE id='${d}'`);
    fs.writeFileSync(path.join(out, 'fixture-boundaries.json'), JSON.stringify({ ids, today, setup: 'A: UI booking/confirm/record/cancel/refund. B: API booking/confirm/record, UI business cancel. C/D: API booking/confirm (C also records rent), then SQL moves start_at/end_at into the past; the no-show steps run in the UI and API.' }, null, 2));

    await open(staff, 'staff', c);
    check('C no-show form hidden once rent recorded', await staff.getByRole('form', { name: 'Ghi nhận khách không đến nhận', exact: true }).count(), 0);
    const cBefore = balanceRow(c);
    const refusedC = await req(dn, '/bookings/' + c + '/no-show', 'POST', { expectedVersion: version(c), contacted: true, customerDidNotCancel: true, notDelivered: true, reason: 'SYNTHETIC L9: gọi 2 lần lúc 18:00' });
    check('C API no-show refused', refusedC.status, 409); check('C refusal names the branch payment', String(refusedC.body?.message).includes('khách đã thanh toán tại chi nhánh'), true);
    check('C unchanged', balanceRow(c), cBefore);

    await open(staff, 'staff', d);
    const noShow = staff.getByRole('form', { name: 'Ghi nhận khách không đến nhận', exact: true });
    check('D no-show form offered after pickup day', await noShow.count(), 1);
    let noShowCalls = 0; staff.on('request', x => { if (x.url().endsWith('/bookings/' + d + '/no-show')) noShowCalls++; });
    await noShow.getByRole('checkbox', { name: 'Đã liên hệ khách', exact: true }).check();
    await noShow.getByRole('checkbox', { name: 'Xe chưa thực sự được giao', exact: true }).check();
    await noShow.getByLabel('Lý do (ghi kênh và thời điểm đã liên hệ khách)', { exact: true }).fill('SYNTHETIC L9: gọi 2 lần lúc 17:00 và 19:00, khách không nghe máy');
    await noShow.getByRole('button', { name: 'Ghi nhận khách không đến nhận', exact: true }).click();
    check('D form invalid without customer-did-not-cancel', await noShow.evaluate(f => f.checkValidity()), false);
    check('D nothing sent', noShowCalls, 0); check('D still confirmed', sql(`SELECT status FROM bookings WHERE id='${d}'`), 'CONFIRMED');
    check('D API without confirmation refused', (await req(dn, '/bookings/' + d + '/no-show', 'POST', { expectedVersion: version(d), contacted: true, notDelivered: true, reason: 'SYNTHETIC L9 API' })).status, 400);
    check('D refused API writes nothing', sql(`SELECT status FROM bookings WHERE id='${d}'`), 'CONFIRMED');
    await noShow.getByRole('checkbox', { name: 'Khách không báo hủy trước khi hết ngày nhận', exact: true }).check();
    await shot(staff, 'd-no-show-form', noShow);
    r = staff.waitForResponse(x => x.url().endsWith('/bookings/' + d + '/no-show'));
    await noShow.getByRole('button', { name: 'Ghi nhận khách không đến nhận', exact: true }).click(); check('D Staff UI no-show', (await r).status(), 200);
    check('D SQL cancelled', sql(`SELECT status FROM bookings WHERE id='${d}'`), 'CANCELLED');
    check('D history reason', sql(`SELECT reason FROM booking_status_history WHERE booking_id='${d}' AND next_status='CANCELLED'`),
      'Khách không đến nhận, không báo hủy trước khi hết ngày nhận: SYNTHETIC L9: gọi 2 lần lúc 17:00 và 19:00, khách không nghe máy');
    check('D nothing owed back', logKinds(d), []);

    check('Rent never enters the deposit ledger', sql('SELECT (SELECT COUNT(*) FROM payment_transactions)+(SELECT COUNT(*) FROM payment_refunds)'), '0');
    check('No JS errors', errors, []); check('Same VN date at end', sql('SELECT DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)'), today);
    fs.writeFileSync(path.join(out, 'console-health.json'), JSON.stringify({ errors, consoleErrors, expected: 'business refusals (400/403/409) only, from API calls' }, null, 2));
    fs.writeFileSync(path.join(out, 'final-rows.txt'), sql('SELECT id,status,version,total,rental_balance_policy,rental_balance_amount,rental_balance_method,rental_balance_reference FROM bookings ORDER BY id'));
  } catch (e) { for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: path.join(out, 'failure-' + i + '.png'), fullPage: false }).catch(() => {}); throw e; }
  finally { await browser.close(); }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
