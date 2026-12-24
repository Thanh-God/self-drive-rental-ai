import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { act, createElement } from 'react';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { matchesScheduleWarning } from '../../utils/scheduleWarnings.js';
import { paymentSchedule } from '../../utils/paymentSchedule.js';
// NV8 (25/12/2026): the customer asks to keep the car longer; Staff of the return branch approves and records the money.
let dom, vite, Extension, Badge, Contract, client, createRoot, root, container, handler, requests, saves;
const globals = new Map();
const request = { id: 'r1', status: 'REQUESTED', previousReturnDate: '2026-10-28', newReturnDate: '2026-10-30', extraDays: 2, dailyPrice: 650000, amount: 1300000, requestedAt: '2026-10-27T03:00:00Z', paidTotal: 0 };
const booking = { id: 'b/1', version: 7, status: 'IN_PROGRESS', policyVersion: 'calendar-2026-10-17', endAt: '2026-10-28T16:59:59.999999Z', returnName: 'KDrive Hà Nội' };
const NOW = Date.parse('2026-10-27T03:00:00Z');
function deferred() { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; }
before(async () => {
  dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost' });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  ({ createRoot } = await import('react-dom/client'));
  const dir = fileURLToPath(new URL('../../..', import.meta.url));
  vite = await createServer({ root: dir, configFile: `${dir}/vite.config.js`, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
  ({ default: Extension, ExtensionBadge: Badge } = await vite.ssrLoadModule('/src/components/booking/BookingExtension.jsx'));
  ({ default: Contract } = await vite.ssrLoadModule('/src/components/booking/ContractDocument.jsx'));
  ({ default: client } = await vite.ssrLoadModule('/src/api/client.js'));
  client.defaults.adapter = async config => { const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data; requests.push({ ...config, body }); return { config, data: await handler({ ...config, body }), status: 200, statusText: 'OK', headers: {} }; };
});
after(async () => {
  if (root) await act(async () => root.unmount()); await vite?.close();
  for (const [key, value] of globals) { if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; }
  dom?.window.close();
});
async function mount(props, custom = () => ({})) {
  if (root) await act(async () => root.unmount());
  document.body.replaceChildren(); requests = []; saves = 0; handler = custom;
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(createElement(Extension, { now: NOW, onSaved: () => { saves++; }, ...props })));
}
const button = name => [...container.querySelectorAll('button')].find(e => e.textContent.trim() === name);
const refused = message => { throw Object.assign(Error('x'), { response: { status: 409, data: { message } } }); };

async function type(element, value) {
  const proto = element.tagName === 'SELECT' ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value); element.dispatchEvent(new dom.window.Event('input', { bubbles: true })); element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
}
const field = text => [...container.querySelectorAll('label')].find(e => e.textContent.startsWith(text))?.querySelector('input,select');
const quote = { currentReturnDate: '2026-10-28', newReturnDate: '2026-10-30', extraDays: 2, dailyPrice: 650000, amount: 1300000, newTotal: 2600000, problem: null };
async function askPrice(date = '30/10/2026') { await type(field('Ngày trả mới'), date); await act(async () => button('Xem giá gia hạn').click()); }

test('the customer sees the price, must agree, and sends exactly the quoted day and amount once', async () => {
  const pending = deferred();
  await mount({ booking, role: 'USER' }, config => config.method === 'get' ? quote : pending.promise);
  assert.equal(button('Gửi yêu cầu gia hạn'), undefined, 'no request before a price');
  await askPrice();
  assert.equal(requests[0].url, '/bookings/b%2F1/extension/quote'); assert.deepEqual(requests[0].params, { returnDate: '2026-10-30' });
  assert.match(container.textContent, /Thêm 2 ngày × 650\.000/); assert.match(container.textContent, /2\.600\.000/); assert.match(container.textContent, /Ngày trả chỉ đổi khi/);
  assert.equal(button('Gửi yêu cầu gia hạn').disabled, true);
  await act(async () => container.querySelector('input[type=checkbox]').click());
  const send = button('Gửi yêu cầu gia hạn');
  await act(async () => { send.click(); send.click(); });
  assert.equal(requests.length, 2); assert.deepEqual(requests[1].body, { version: 7, returnDate: '2026-10-30', expectedAmount: 1300000, accepted: true });
  await act(async () => pending.resolve({})); assert.equal(saves, 1);
});
test('a refusal is explained and changing the day drops the old price and the agreement', async () => {
  let problem = 'Xe đã có đơn khác từ 30/10/2026';
  await mount({ booking, role: 'USER' }, () => ({ ...quote, problem }));
  await askPrice(); assert.match(container.textContent, /Xe đã có đơn khác từ 30\/10\/2026/); assert.equal(button('Gửi yêu cầu gia hạn'), undefined);
  problem = null; await act(async () => button('Xem giá gia hạn').click()); assert.ok(button('Gửi yêu cầu gia hạn'));
  await type(field('Ngày trả mới'), '29/10/2026'); assert.equal(button('Gửi yêu cầu gia hạn'), undefined);
});
test('asking is offered only to the customer who has the car and until the return day ends in Vietnam', async () => {
  const lastSecond = Date.parse('2026-10-28T16:59:59Z');
  await mount({ booking, role: 'USER', now: lastSecond }); assert.ok(button('Xem giá gia hạn'));
  for (const props of [{ booking, role: 'USER', now: lastSecond + 1000 }, { booking: { ...booking, status: 'CONFIRMED' }, role: 'USER' }, { booking: { ...booking, status: 'RETURNED' }, role: 'USER' },
    { booking: { ...booking, policyVersion: 'old' }, role: 'USER' }, { booking, role: 'STAFF', assignedReturn: true }, { booking, role: 'ADMIN' }]) {
    await mount(props); assert.equal(container.textContent, '');
  }
});
test('an open request can be withdrawn and says the return day has not moved', async () => {
  await mount({ booking: { ...booking, extension: { ...request, status: 'APPROVED', payBy: '2026-10-28T03:00:00Z' } }, role: 'USER' });
  assert.match(container.textContent, /Đã duyệt, chờ thanh toán/); assert.match(container.textContent, /10:00 28\/10\/2026/); assert.match(container.textContent, /vẫn là 28\/10\/2026/);
  assert.equal(button('Xem giá gia hạn'), undefined);
  await act(async () => button('Rút yêu cầu').click());
  assert.equal(requests[0].url, '/bookings/b%2F1/extension/r1/withdraw'); assert.deepEqual(requests[0].body, { version: 7 }); assert.equal(saves, 1);
});
test('Staff of the return branch approves, refuses with a reason, then records the exact money', async () => {
  await mount({ booking: { ...booking, extension: request }, role: 'STAFF', assignedReturn: true });
  assert.equal(button('Ghi nhận và gia hạn'), undefined, 'money only after approval'); assert.equal(button('Từ chối gia hạn').disabled, true);
  await act(async () => button('Duyệt gia hạn').click()); assert.equal(requests[0].url, '/bookings/b%2F1/extension/r1/approve');
  await type(field('Lý do từ chối'), 'Xe cần kiểm tra'); await act(async () => button('Từ chối gia hạn').click());
  assert.deepEqual(requests[1].body, { version: 7, reason: 'Xe cần kiểm tra' });
  const approved = { ...booking, extension: { ...request, status: 'APPROVED', payBy: '2026-10-28T03:00:00Z' } };
  await mount({ booking: approved, role: 'STAFF', assignedReturn: true }, () => refused('Yêu cầu gia hạn đã hết hạn; ngày trả của đơn giữ nguyên.'));
  assert.equal(button('Ghi nhận và gia hạn').disabled, true);
  await type(field('Phương thức thu'), 'BANK_TRANSFER'); await type(field('Mã tham chiếu'), ' FT-1 ');
  await act(async () => container.querySelector('input[type=checkbox]').click()); await act(async () => button('Ghi nhận và gia hạn').click());
  assert.equal(requests[0].url, '/bookings/b%2F1/extension/r1/payment');
  assert.deepEqual(requests[0].body, { version: 7, amountVnd: 1300000, method: 'BANK_TRANSFER', reference: 'FT-1', confirmed: true });
  assert.equal(saves, 0); assert.match(container.textContent, /đã hết hạn/);
});
test('other Staff and Admin only read; finished requests show their result', async () => {
  for (const props of [{ role: 'STAFF', assignedReturn: false }, { role: 'ADMIN' }]) {
    await mount({ booking: { ...booking, extension: request }, ...props }); assert.equal(container.querySelector('button'), null); assert.match(container.textContent, /KDrive Hà Nội xử lý/);
  }
  await mount({ booking: { ...booking, status: 'RETURNED', extension: { ...request, status: 'REJECTED', closeReason: 'Xe cần kiểm tra' } }, role: 'USER' });
  assert.match(container.textContent, /không duyệt/); assert.match(container.textContent, /Xe cần kiểm tra/); assert.equal(container.querySelector('button'), null);
});
test('lists flag waiting requests, and money lines separate the extra days', async () => {
  const html = element => renderToStaticMarkup(element);
  assert.match(html(createElement(Badge, { booking: { extension: request } })), /Gia hạn đến 30\/10\/2026: Chờ chi nhánh trả duyệt/);
  assert.equal(html(createElement(Badge, { booking: { extension: { ...request, status: 'APPLIED' } } })), '');
  const rows = [{ id: 'a', extension: request }, { id: 'b', extension: { ...request, status: 'APPLIED' } }, { id: 'c' }];
  assert.deepEqual(rows.filter(b => matchesScheduleWarning(b, 'extension')).map(b => b.id), ['a']);
  const paid = { status: 'IN_PROGRESS', total: 2600000, deposit: { required: true, amount: 390000, appliedAmount: 390000 }, extension: { paidTotal: 1300000 } };
  assert.equal(paymentSchedule(paid).remainder.amount, 910000); assert.equal(paymentSchedule(paid).extension, 1300000);
  const doc = { contractNumber: 'X', total: 2600000, rentalTotal: 2600000, depositAmount: 390000, remainingRent: 910000, articles: [] };
  assert.match(html(createElement(Contract, { doc, formatDate: () => 'd' })), /Tiền gia hạn đã ghi nhận.*1\.300\.000/);
  assert.doesNotMatch(html(createElement(Contract, { doc: { ...doc, total: 1300000 }, formatDate: () => 'd' })), /gia hạn/);
});
