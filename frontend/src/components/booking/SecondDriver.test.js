import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { act, createElement as h } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const saved = new Map();
let dom, vite, client, createRoot, SecondDriver, HandoverChecklist, root, container, sent, reply;
before(async () => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, FormData: dom.window.FormData, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  ({ createRoot } = await import("react-dom/client"));
  const base = fileURLToPath(new URL("../../..", import.meta.url));
  vite = await createServer({ root: base, configFile: `${base}/vite.config.js`, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
  ({ default: client } = await vite.ssrLoadModule("/src/api/client.js"));
  ({ default: SecondDriver } = await vite.ssrLoadModule("/src/components/booking/SecondDriver.jsx"));
  ({ default: HandoverChecklist } = await vite.ssrLoadModule("/src/components/booking/HandoverChecklist.jsx"));
});
after(async () => {
  if (root) await act(async () => root.unmount());
  await vite?.close();
  for (const [key, descriptor] of saved) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  dom?.window.close();
});

const booking = { id: "b1", version: 4, status: "CONFIRMED", endAt: "2026-12-30T16:59:59Z" };
const driver = { fullName: "Trần Thị Lái Hai", licenseNumber: "SECOND-NOT-REAL", scheme: "VN_2025", licenseClass: "B", expiresOn: "2035-12-31", automaticOnly: false, status: "PENDING" };
const button = (text) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
const press = (text) => act(async () => button(text).click());
const form = (name) => container.querySelector(`form[aria-label="${name}"]`);
const submit = (name) => act(async () => form(name).dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
async function mount(props) {
  if (root) await act(async () => root.unmount());
  sent = []; let reloads = 0;
  client.defaults.adapter = async (config) => { sent.push(config); return { config, data: await reply(config), headers: {}, status: 200, statusText: "OK" }; };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(h(SecondDriver, { booking, role: "USER", onSaved: () => { reloads += 1; }, ...props })));
  return () => reloads;
}
const withDriver = (change = {}, more = {}) => ({ booking: { ...booking, ...more, secondDriver: { ...driver, ...change } } });

test("only the customer is offered to add a driver, and only before handover", async () => {
  reply = async () => ({});
  await mount({}); assert.ok(button("Thêm người lái thứ hai"));
  for (const props of [{ role: "STAFF", assignedPickup: true }, { role: "ADMIN" }, { booking: { ...booking, status: "IN_PROGRESS" } }, { booking: { ...booking, status: "CANCELLED" } }]) {
    await mount(props); assert.equal(container.textContent, "", JSON.stringify(props));
  }
});

test("the form sends the licence, both photos and the consent with the booking version", async () => {
  reply = async () => ({});
  const reloads = await mount({}); await press("Thêm người lái thứ hai");
  const f = form("Khai người lái thứ hai"), setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  for (const name of ["front", "back", "consent", "fullName", "licenseNumber", "licenseClass"]) assert.equal(f.elements[name].required, true, name);
  assert.ok([...f.elements.licenseClass.options].some((o) => o.value === "C1"));
  f.elements.fullName.value = driver.fullName; f.elements.licenseNumber.value = driver.licenseNumber;
  await act(async () => { const day = f.querySelector('input[aria-label="Ngày hết hạn"]'); setter.call(day, "31/12/2035"); day.dispatchEvent(new dom.window.Event("input", { bubbles: true })); });
  await act(async () => f.elements.consent.click());
  await submit("Khai người lái thứ hai");
  assert.deepEqual([sent[0].method, sent[0].url], ["put", "/bookings/b1/second-driver"]);
  const data = sent[0].data; assert.deepEqual(["version", "fullName", "licenseNumber", "scheme", "licenseClass", "expiresOn", "automaticOnly", "consent"].map((k) => data.get(k)),
    ["4", driver.fullName, driver.licenseNumber, "VN_2025", "B", "2035-12-31", "false", "true"]);
  assert.ok(data.has("front") && data.has("back")); assert.equal(reloads(), 1);
});

test("the customer sees where the review stands and may start again when asked to", async () => {
  await mount(withDriver()); assert.match(container.textContent, /chờ duyệt ảnh/); assert.match(container.textContent, /chưa được lái/); assert.equal(form("Duyệt người lái thứ hai"), null);
  await mount(withDriver({ status: "NEEDS_CHANGES", reason: "Ảnh mờ" })); assert.match(container.textContent, /Cần khai lại: Ảnh mờ/); assert.ok(button("Khai lại"));
  await mount(withDriver({ status: "APPROVED" })); assert.equal(button("Khai lại"), undefined); assert.match(container.textContent, /đồng ý bản hợp đồng mới/);
  await mount(withDriver({ status: "APPROVED" }, { status: "IN_PROGRESS" })); assert.match(container.textContent, /Trần Thị Lái Hai/); assert.equal(button("Bỏ người lái thứ hai"), undefined);
});

test("removing asks first and says that the contract is made again", async () => {
  reply = async () => ({});
  const reloads = await mount(withDriver({ status: "APPROVED" })); await press("Bỏ người lái thứ hai");
  assert.match(form("Bỏ người lái thứ hai").textContent, /Hợp đồng được lập lại/); assert.equal(sent.length, 0); await press("Giữ lại"); assert.equal(form("Bỏ người lái thứ hai"), null);
  await press("Bỏ người lái thứ hai"); await submit("Bỏ người lái thứ hai");
  assert.equal(sent[0].url, "/bookings/b1/second-driver/removal"); assert.deepEqual(JSON.parse(sent[0].data), { version: 4, reason: null }); assert.equal(reloads(), 1);
});

test("Staff of the pickup branch reviews; others only read the facts", async () => {
  reply = async () => ({});
  await mount({ ...withDriver(), role: "STAFF", assignedPickup: true });
  const f = form("Duyệt người lái thứ hai"); f.elements.decision.value = "APPROVED"; f.elements.reason.value = "Ảnh rõ"; await submit("Duyệt người lái thứ hai");
  assert.equal(sent[0].url, "/bookings/b1/second-driver/review"); assert.deepEqual(JSON.parse(sent[0].data), { version: 4, approve: true, reason: "Ảnh rõ" });
  await press("Bỏ người lái thứ hai"); assert.equal(form("Bỏ người lái thứ hai").elements.reason.required, true);
  for (const props of [{ role: "STAFF" }, { role: "ADMIN" }]) { await mount({ ...withDriver(), ...props }); assert.match(container.textContent, /Trần Thị Lái Hai/); assert.equal(container.querySelectorAll("button").length, 0); }
});

test("a refusal stays on the screen", async () => {
  reply = async () => { throw { response: { status: 409, data: { message: "Đơn đã thay đổi. Vui lòng tải lại." } } }; };
  const reloads = await mount(withDriver()); await press("Bỏ người lái thứ hai"); await submit("Bỏ người lái thứ hai");
  assert.match(container.textContent, /Đơn đã thay đổi/); assert.equal(reloads(), 0);
});

test("the handover list asks for the second driver only when there is one", async () => {
  await mount({});
  await act(async () => root.render(h(HandoverChecklist, { value: [], onChange: () => {}, secondDriver: driver.fullName })));
  assert.ok(container.querySelector('input[name="SECOND_DRIVER"]').required); assert.match(container.textContent, /Người lái thứ hai Trần Thị Lái Hai có mặt/);
  await act(async () => root.render(h(HandoverChecklist, { value: [], onChange: () => {} }))); assert.equal(container.querySelector('input[name="SECOND_DRIVER"]'), null);
});
