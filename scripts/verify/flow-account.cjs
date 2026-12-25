// A customer's own account through the real screens: register -> verify the email -> forget the password -> set a new one.
// The throwaway copy writes its codes to backend.log instead of sending mail.
const fs = require('node:fs'), path = require('node:path');
const { assert, web, check, call, open, run } = require('./lib.cjs');
const email = `quen-mat-khau-${Date.now()}@account-flow.test`, OLD = 'Cu!matkhau2026A', NEXT = 'Moi!matkhau2026B';
const codes = () => [...fs.readFileSync(path.join(process.env.VERIFY_OUT, 'backend.log'), 'utf8').matchAll(/recipient=q\*\*\*@account-flow\.test code=(\d{6})/g)].map(m => m[1]);
async function nextCode(seen) {
  for (let i = 0; i < 100; i++) { const all = codes(); if (all.length > seen) return all.at(-1); await new Promise(done => setTimeout(done, 100)); }
  throw Error('không thấy mã mới trong nhật ký backend');
}
const signIn = async password => { const r = await call(null, '/auth/login', 'POST', { email, password }); return { status: r.status, token: r.body?.token }; };

run('account', async browser => {
  const page = await open(browser);
  await page.goto(`${web}/register`);
  await page.getByLabel('Họ và tên').fill('Khách quên mật khẩu'); await page.getByLabel('Email').fill(email); await page.locator('[name=password]').fill(OLD);
  await page.getByRole('button', { name: 'Đăng ký' }).click(); await page.waitForURL(/\/verify-email$/);
  await page.getByLabel('Mã xác thực').fill(await nextCode(0)); await page.getByRole('button', { name: 'Xác thực email' }).click();
  await page.waitForURL(/\/user\/bookings$/); check('đăng ký và xác thực email xong', (await signIn(OLD)).status, 200);
  const session = (await signIn(OLD)).token;

  // Another browser, not signed in: the customer no longer remembers the password.
  const lost = await open(browser), before = codes().length;
  await lost.goto(`${web}/login`); await lost.getByRole('link', { name: 'Quên mật khẩu?' }).click(); await lost.getByRole('heading', { level: 1, name: 'Quên mật khẩu' }).waitFor();
  await lost.getByLabel('Email').fill(email); await lost.getByRole('button', { name: 'Gửi mã' }).click();
  await lost.getByRole('heading', { level: 1, name: 'Đặt mật khẩu mới' }).waitFor();
  const code = await nextCode(before), wrong = code === '000000' ? '999999' : '000000', save = lost.getByRole('button', { name: 'Đổi mật khẩu' });
  await lost.getByLabel('Mã trong email').fill(wrong); await lost.locator('[name=password]').fill(NEXT); await save.click();
  await lost.getByRole('alert').filter({ hasText: 'Mã không đúng hoặc đã hết hạn' }).waitFor(); check('mã sai không đổi được mật khẩu', (await signIn(OLD)).status, 200);
  check('phải chờ mới gửi lại được mã', await lost.getByRole('button', { name: /^Gửi lại sau/ }).isDisabled(), true);
  await lost.getByLabel('Mã trong email').fill(code); await save.click(); await lost.waitForURL(/\/login$/);
  await lost.getByRole('status').filter({ hasText: 'Đã đổi mật khẩu' }).waitFor();
  check('mật khẩu cũ bị từ chối, phiên cũ hết hiệu lực', [(await signIn(OLD)).status, (await call(session, '/auth/me')).status], [401, 401]);
  await lost.getByLabel('Email').fill(email); await lost.locator('[name=password]').fill(NEXT); await lost.locator('form button.btn').click();
  await lost.waitForURL(url => !url.pathname.startsWith('/login')); check('đăng nhập bằng mật khẩu mới', (await signIn(NEXT)).status, 200);

  // An email nobody registered gets the same screen and no mail.
  const stranger = await open(browser), count = codes().length;
  await stranger.goto(`${web}/forgot-password`); await stranger.getByLabel('Email').fill('khong-co-ai@account-flow.test'); await stranger.getByRole('button', { name: 'Gửi mã' }).click();
  await stranger.getByRole('heading', { level: 1, name: 'Đặt mật khẩu mới' }).waitFor();
  check('email lạ không được tiết lộ', codes().length, count);
  assert.deepEqual([...page.problems, ...lost.problems, ...stranger.problems], []);
});
