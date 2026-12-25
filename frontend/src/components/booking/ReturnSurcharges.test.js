import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { act, createElement as h } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const saved = new Map();
let dom, vite, client, createRoot, Surcharges, Readings, Policy, utils, root, container, sent, reply;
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
  ({ default: Surcharges } = await vite.ssrLoadModule("/src/components/booking/ReturnSurcharges.jsx"));
  ({ default: Readings } = await vite.ssrLoadModule("/src/components/booking/HandoverReadingsFields.jsx"));
  ({ default: Policy } = await vite.ssrLoadModule("/src/components/booking/ReturnPolicySummary.jsx"));
  utils = await vite.ssrLoadModule("/src/utils/surcharges.js");
});
after(async () => {
  if (root) await act(async () => root.unmount());
  await vite?.close();
  for (const [key, descriptor] of saved) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  dom?.window.close();
});

const rates = { fuelStepVnd: 130000, cleaningVnd: 150000 };
const fuel = { id: "f1", amountVnd: 260000, reason: "Lúc giao 6/8 vạch, lúc trả 4/8 vạch.", status: "APPROVED", surcharge: { kind: "FUEL", unitVnd: 130000, quantity: 2 } };
const cleaning = { id: "c1", amountVnd: 150000, reason: "Bùn đất", status: "APPROVED", surcharge: { kind: "CLEANING", unitVnd: 150000, quantity: 1 } };
const refused = { ...cleaning, status: "DISPUTED", surcharge: { ...cleaning.surcharge, answer: { agreed: false, note: "Chỉ bám bụi" } } };
const booking = (items, extra = {}) => ({ id: "b1", version: 7, status: "RETURNED", returnPolicy: { terms: { surcharges: rates } }, returnAssessment: { otherPenalties: items }, ...extra });
let reloads;
async function render(element) {
  if (root) await act(async () => root.unmount());
  sent = []; reloads = 0;
  dom.window.URL.createObjectURL = () => "blob:x"; dom.window.URL.revokeObjectURL = () => {};
  client.defaults.adapter = async (config) => { if (config.method !== "get") sent.push(config); return { config, data: config.method === "get" ? {} : await reply(config), headers: {}, status: 200, statusText: "OK" }; };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(element));
}
const show = (value, role, assignedReturn = false) => render(h(Surcharges, { booking: value, role, assignedReturn, onSaved: () => { reloads += 1; } }));
const buttons = () => [...container.querySelectorAll("button")].map((b) => b.textContent);
const press = (text) => act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === text).click());
async function type(label, value) {
  await act(async () => {
    const el = [...container.querySelectorAll("label")].find((l) => l.textContent.includes(label)).querySelector("input,textarea");
    const proto = el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement : dom.window.HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

test("prices: blank is not charged, anything but a whole amount is refused; fuel counts missing steps only", () => {
  assert.deepEqual(["", " 130000 ", "10000000", "0", "-1", "1.5", "10000001", "abc"].map(utils.priceInput), [null, 130000, 10000000, undefined, undefined, undefined, undefined, undefined]);
  assert.deepEqual(utils.missingFuel(rates, 6, "4"), { steps: 2, unit: 130000, amount: 260000 });
  for (const args of [[rates, 6, "6"], [rates, 6, "8"], [rates, 6, ""], [rates, null, "1"], [{ cleaningVnd: 1 }, 6, "1"], [null, 6, "1"]]) assert.equal(utils.missingFuel(...args), null);
});

test("the customer agrees or refuses with a reason; each item only once", async () => {
  reply = async () => ({});
  await show(booking([fuel, cleaning]), "USER");
  assert.match(container.textContent, /260\.000.*2 vạch × 130\.000.*Lúc giao 6\/8.*150\.000/s);
  await press("Đồng ý");
  assert.equal(sent[0].url, "/bookings/b1/surcharges/f1/answer"); assert.deepEqual(JSON.parse(sent[0].data), { agreed: true, version: 7 }); assert.equal(reloads, 1);
  await show(booking([cleaning]), "USER"); await press("Không đồng ý");
  assert.equal([...container.querySelectorAll("button")].find((b) => b.textContent === "Gửi quản trị viên").disabled, true);
  await type("Lý do bạn không đồng ý", " Chỉ bám bụi "); await press("Gửi quản trị viên");
  assert.deepEqual(JSON.parse(sent[0].data), { agreed: false, note: "Chỉ bám bụi", version: 7 });
  await show(booking([refused]), "USER"); assert.deepEqual(buttons(), []); assert.match(container.textContent, /chờ quản trị viên quyết định.*Chỉ bám bụi/s);
  await show(booking([fuel], { status: "COMPLETED" }), "USER"); assert.deepEqual(buttons(), []);
});

test("Admin decides a refused item only, within its amount and with a reason", async () => {
  reply = async () => ({});
  await show(booking([fuel]), "ADMIN"); assert.deepEqual(buttons(), []);
  await show(booking([refused]), "ADMIN");
  await type("Số tiền giữ lại", "150001"); await type("Lý do quyết định", "Bẩn nhẹ"); await press("Lưu quyết định");
  assert.equal(sent.length, 0); assert.match(container.textContent, /từ 0 đến 150\.000/);
  await type("Số tiền giữ lại", "100000"); await press("Lưu quyết định");
  assert.equal(sent[0].url, "/bookings/b1/surcharges/c1/decision"); assert.deepEqual(JSON.parse(sent[0].data), { amountVnd: 100000, reason: "Bẩn nhẹ", version: 7 });
  await show(booking([{ ...refused, status: "REJECTED", decidedAt: "2026-12-25T03:00:00Z", decisionReason: "Ảnh mờ" }]), "USER"); assert.match(container.textContent, /Đã bỏ, không thu.*Ảnh mờ/s);
});

test("only Staff of the return branch adds, only items with a price, each once", async () => {
  await show(booking([]), "STAFF", true);
  assert.deepEqual([...container.querySelectorAll("option")].map((o) => o.value), ["CLEANING"]); assert.ok(container.querySelector('input[type="file"][required]'));
  await show(booking([cleaning]), "STAFF", true); assert.equal(container.querySelector("form"), null);
  for (const [value, role, assigned] of [[booking([]), "STAFF", false], [booking([]), "USER", false], [booking([]), "ADMIN", false], [booking([], { status: "IN_PROGRESS" }), "STAFF", true], [booking([], { returnPolicy: { terms: {} } }), "STAFF", true]]) {
    await show(value, role, assigned); assert.equal(container.innerHTML, "");
  }
});

test("a refusal by the server is shown and the page stays", async () => {
  reply = async () => { throw { response: { status: 409, data: { message: "Đơn đã thay đổi. Tải lại trước khi xử lý." } } }; };
  await show(booking([fuel]), "USER"); await press("Đồng ý"); assert.match(container.textContent, /Đơn đã thay đổi/); assert.equal(reloads, 0);
});

test("staff sees the missing fuel before confirming; the policy lists only items with a price", async () => {
  const fields = (extra) => render(h(Readings, { kind: "RETURN", fuel: "4", odometer: "", onFuel() {}, onOdometer() {}, baseline: { fuelLevel: 6, odometerKm: 1 }, ...extra }));
  await fields({ rates }); assert.match(container.textContent, /Thiếu 2 vạch × 130\.000\s₫ = 260\.000\s₫/);
  await fields({}); assert.match(container.textContent, /đơn này không thu phí nhiên liệu/); assert.doesNotMatch(container.textContent, /Thiếu 2/);
  await render(h(Policy, { policy: { terms: { text: "x", dailyPriceVnd: 1, surcharges: rates } } }));
  assert.match(container.textContent, /Thiếu mỗi vạch nhiên liệu\/pin130\.000.*Vệ sinh xe bẩn nặng150\.000/s); assert.doesNotMatch(container.textContent, /Khử mùi/);
});
