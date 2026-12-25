import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { act, createElement as h } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const saved = new Map();
let dom, vite, client, createRoot, Reschedule, canReschedule, totalLabel, root, container, sent, reply;
before(async () => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  ({ createRoot } = await import("react-dom/client"));
  const base = fileURLToPath(new URL("../../..", import.meta.url));
  vite = await createServer({ root: base, configFile: `${base}/vite.config.js`, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
  ({ default: client } = await vite.ssrLoadModule("/src/api/client.js"));
  ({ default: Reschedule, canReschedule, totalLabel } = await vite.ssrLoadModule("/src/components/booking/BookingReschedule.jsx"));
});
after(async () => {
  if (root) await act(async () => root.unmount());
  await vite?.close();
  for (const [key, descriptor] of saved) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  dom?.window.close();
});

const now = Date.parse("2026-12-25T03:00:00Z"); // 10:00 in Vietnam
const booking = { id: "b1", version: 4, status: "CONFIRMED", policyVersion: "calendar-2026-10-17", dailyPrice: 650000, total: 1300000,
  startAt: "2026-12-27T17:00:00Z", endAt: "2026-12-30T16:59:59Z", rentalBalance: { status: "DUE" } };
const quote = { currentPickupDate: "2026-12-28", currentReturnDate: "2026-12-30", pickupDate: "2027-01-02", returnDate: "2027-01-05", rentalDays: 3, dailyPrice: 650000,
  currentTotal: 1300000, total: 1950000, depositAmount: 390000, remaining: 1560000, problem: null };

test("offered to the customer of a confirmed booking a day ahead, before the rest is paid, at most twice", () => {
  assert.equal(canReschedule(booking, "USER", now), true);
  assert.equal(canReschedule(booking, "USER", Date.parse("2026-12-26T17:00:00Z")), true);
  assert.equal(canReschedule(booking, "USER", Date.parse("2026-12-26T17:00:01Z")), false);
  for (const change of [{ status: "PENDING" }, { status: "IN_PROGRESS" }, { policyVersion: "rental-2026-09-28" }, { rentalBalance: { status: "RECORDED" } }, { vehicleSwap: { status: "PROPOSED" } }, { reschedules: [{}, {}] }])
    assert.equal(canReschedule({ ...booking, ...change }, "USER", now), false, JSON.stringify(change));
  for (const role of ["STAFF", "ADMIN", undefined]) assert.equal(canReschedule(booking, role, now), false);
});

test("the total is not called the one from the day of booking after a change", () => {
  assert.deepEqual([totalLabel(booking), totalLabel({ reschedules: [{}] }), totalLabel({ reschedules: [{}], extension: { paidTotal: 1 } })], ["Tổng tiền lúc đặt", "Tổng tiền sau khi dời ngày", "Tổng tiền (gồm gia hạn)"]);
});

async function mount() {
  if (root) await act(async () => root.unmount());
  sent = []; let reloads = 0;
  client.defaults.adapter = async (config) => { sent.push(config); return { config, data: await reply(config), headers: {}, status: 200, statusText: "OK" }; };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(h(Reschedule, { booking, role: "USER", now, onSaved: () => { reloads += 1; } })));
  await press("Dời ngày thuê");
  return () => reloads;
}
const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
const press = (text) => act(async () => button(text).click());
const submit = () => act(async () => container.querySelector("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
async function date(label, value) {
  await act(async () => {
    const el = container.querySelector(`input[aria-label="${label}"]`);
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
async function preview() { await date("Ngày trả mới", "05/01/2027"); await date("Ngày nhận mới", "02/01/2027"); await submit(); }

test("the new price is shown first, then exactly what was shown is confirmed", async () => {
  reply = async (config) => (config.method === "get" ? quote : {});
  const reloads = await mount();
  assert.equal(button("Xem giá mới").disabled, true, "nothing to check while the dates are the same");
  await preview();
  assert.deepEqual(sent[0].params, { pickupDate: "2027-01-02", returnDate: "2027-01-05" });
  assert.match(container.textContent, /1\.300\.000.*1\.950\.000.*390\.000.*Còn trả khi nhận xe1\.560\.000/s);
  assert.equal(button("Xác nhận dời ngày").disabled, true);
  await act(async () => container.querySelector('input[type="checkbox"]').click()); await press("Xác nhận dời ngày");
  assert.equal(sent[1].url, "/bookings/b1/reschedule");
  assert.deepEqual(JSON.parse(sent[1].data), { version: 4, pickupDate: "2027-01-02", returnDate: "2027-01-05", expectedTotal: 1950000, accepted: true }); assert.equal(reloads(), 1);
});

test("changing a date drops the price and the consent; a day that does not fit cannot be confirmed", async () => {
  reply = async () => quote;
  await mount(); await preview(); await act(async () => container.querySelector('input[type="checkbox"]').click());
  await date("Ngày trả mới", "06/01/2027"); assert.equal(button("Xác nhận dời ngày"), undefined);
  reply = async () => ({ ...quote, problem: "Xe đã có đơn trùng khoảng thuê." }); await submit();
  assert.match(container.textContent, /Chưa dời được sang ngày này: Xe đã có đơn trùng/); assert.equal(button("Xác nhận dời ngày"), undefined);
});

test("a refusal when confirming is shown and asks for a new price", async () => {
  reply = async (config) => { if (config.method === "get") return quote; throw { response: { status: 409, data: { message: "Đơn đã thay đổi. Vui lòng tải lại đơn." } } }; };
  const reloads = await mount(); await preview(); await act(async () => container.querySelector('input[type="checkbox"]').click()); await press("Xác nhận dời ngày");
  assert.match(container.textContent, /Đơn đã thay đổi/); assert.equal(button("Xác nhận dời ngày"), undefined); assert.equal(reloads(), 0);
});
