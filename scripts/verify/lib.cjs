// Shared helpers of the browser flows. run.py starts the app and passes the addresses; nothing here can reach another host.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { VERIFY_WEB: web, VERIFY_API: api, VERIFY_PASSWORD: password, VERIFY_OUT: out, VERIFY_CLOCK: clock, VERIFY_PLAYWRIGHT } = process.env;
for (const url of [web, api]) if (!/^http:\/\/127\.0\.0\.1:(5300|8300)(\/|$)/.test(url || '')) throw Error('Chạy qua scripts/verify/run.py; không chạy trực tiếp.');
const { chromium } = require(VERIFY_PLAYWRIGHT);
const EMAIL = { user: 'user@example.test', dn: 'staff.dn@example.test', hn: 'staff.hn@example.test', admin: 'admin@example.test' };

const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); console.log('  ok', name); };
const vnToday = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
const day = n => new Date(Date.parse(vnToday()) + n * 864e5).toISOString().slice(0, 10);
const vn = iso => iso.split('-').reverse().join('/');
const dong = n => n.toLocaleString('vi-VN');

async function call(token, url, method = 'GET', body) {
  const response = await fetch(api + url, { method, headers: { ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
/** The app allows 30 sign-ins in 15 minutes from one address, so the flows of a group share the session of each sample account. */
async function tokenOf(who) {
  const kept = path.join(out, `phien-${who}`); // the throwaway copy's folder, never in git
  if (fs.existsSync(kept)) { const token = fs.readFileSync(kept, 'utf8'); if ((await call(token, '/auth/me')).status === 200) return token; }
  const { status, body } = await call(null, '/auth/login', 'POST', { email: EMAIL[who], password });
  assert.equal(status, 200, `đăng nhập ${who}`); fs.writeFileSync(kept, body.token); return body.token;
}
/** A page of its own session. `problems` collects script errors and server failures the eye would miss. */
async function open(browser, token, more = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', ...more });
  if (token) await context.addInitScript(value => localStorage.setItem('kdrive.jwt', value), token);
  const page = await context.newPage(); page.setDefaultTimeout(12000); page.problems = [];
  page.on('pageerror', e => page.problems.push(`script: ${e.message}`));
  page.on('response', r => {
    const at = new URL(r.url()).pathname; if (!at.startsWith('/api/v1/')) return;
    // What the screens themselves asked for; coverage.py compares it with the list of endpoints.
    fs.appendFileSync(path.join(out, 'calls.jsonl'), JSON.stringify([r.request().method(), at.slice(7), r.status()]) + '\n');
    if (r.status() >= 500) page.problems.push(`${r.status()} ${at}`);
  });
  return page;
}
async function login(page, who) {
  await page.goto(`${web}/login`);
  await page.getByLabel(/email/i).first().fill(EMAIL[who]); await page.locator('input[type=password]').first().fill(password);
  await page.locator('form button[type=submit], form button.btn').first().click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'));
}
/** Runs one flow; on failure every open page is photographed and the exit code is 1. */
async function run(name, body) {
  const browser = await chromium.launch(); const started = Date.now();
  try { await body(browser); console.log(`  xong ${name} sau ${Math.round((Date.now() - started) / 1000)} giây`); } catch (error) {
    let i = 0; for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: path.join(out, `hong-${name}-${++i}.png`), fullPage: true }).catch(() => {});
    console.error(`  HỎNG ${name}: ${String(error.message).slice(0, 1200)}`); process.exitCode = 1;
  } finally { await browser.close(); }
}
/** Moves the backend of the throwaway copy to the same time `days` later. The browser keeps the real date. */
const jump = days => fs.writeFileSync(clock, String(days));
/** The same for one page, for screens that offer an action by the browser's own date. Reload afterwards. */
const jumpPage = (page, days) => page.clock.setSystemTime(Date.now() + days * 864e5);
/** Mails about bookings from now on. The throwaway copy writes their subjects to backend.log instead of sending them. */
function mailbox() {
  const read = () => [...fs.readFileSync(path.join(out, 'backend.log'), 'utf8').matchAll(/dev-log mode: KDrive: (.+)/g)].map(m => m[1].trim());
  const before = read().length, now = () => read().slice(before);
  return {
    /** Waits until `subject` was sent `times` times. */
    async arrived(subject, times = 1) {
      for (let i = 0; i < 60 && now().filter(s => s === subject).length < times; i++) await new Promise(done => setTimeout(done, 200));
      check(`có mail "${subject}"`, now().filter(s => s === subject).length, times);
    },
    /** Everything sent, after the sender had time for two more rounds: a repeated mail would show here. */
    async all() { await new Promise(done => setTimeout(done, 2500)); return now(); },
  };
}
const shot = async (page, name) => { await page.waitForLoadState('networkidle'); await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true }); };
const savePdf = (page, name) => page.pdf({ path: path.join(out, `${name}.pdf`), preferCSSPageSize: true, printBackground: true });
/** Runs SQL on the H2 file of the throwaway copy, only to put in more data than a person would type. */
function sql(statements) {
  const [java, ...args] = JSON.parse(process.env.VERIFY_SQL); if (!args.some(a => a.startsWith('jdbc:h2:file:'))) throw Error('Chỉ dùng với H2 tạm.');
  const said = require('node:child_process').execFileSync(java, [...args, statements], { encoding: 'utf8' }); // the shell exits with 0 even after an error
  assert.ok(!said.includes('Error:'), said.slice(0, 600));
}
module.exports = { sql, assert, web, check, day, vn, dong, call, tokenOf, open, login, run, shot, savePdf, jump, jumpPage, mailbox };
