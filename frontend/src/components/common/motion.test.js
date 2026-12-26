import assert from "node:assert/strict";
import process from "node:process";
import { readFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { createElement as h, act } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import { fileURLToPath, URL } from "node:url";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const customer = read("../../styles/customer.css"), index = read("../../index.css");
let dom, vite, createRoot, router, Card, Skeleton, Transition, Ticket, useFirstSight, api, Detail, Auth;
const roots = [], originals = new Map(), oldMode = process.env.VITE_DATA_MODE;

before(async () => {
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  process.env.VITE_DATA_MODE = "api";
  createRoot = (await import("react-dom/client")).createRoot;
  vite = await createServer({ root: fileURLToPath(new URL("../../..", import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  const load = (path) => vite.ssrLoadModule(path);
  router = await load("react-router-dom");
  Card = (await load("/src/components/vehicle/VehicleCard.jsx")).default;
  Skeleton = (await load("/src/components/common/LoadingSkeleton.jsx")).default;
  Transition = (await load("/src/components/common/PageTransition.jsx")).default;
  Ticket = (await load("/src/components/booking/CustomerTrip.jsx")).TripTicket;
  ({ useFirstSight } = await load("/src/hooks/useFirstSight.js"));
  Detail = (await load("/src/pages/api/ApiScreens.jsx")).ApiVehicleDetailPage;
  Auth = (await load("/src/context/AuthContext.jsx")).default;
  api = (await load("/src/api/client.js")).default;
});
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); document.body.replaceChildren(); });
after(async () => {
  await vite.close(); dom.window.close();
  for (const [key, value] of originals) { if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; }
  if (oldMode === undefined) delete process.env.VITE_DATA_MODE; else process.env.VITE_DATA_MODE = oldMode;
});
async function mount(element, entry = "/") {
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host); roots.push(root);
  await act(async () => root.render(h(Auth.Provider, { value: { user: null, isAuthenticated: false, loading: false } }, h(router.MemoryRouter, { initialEntries: [entry] }, element))));
  return host;
}
const car = { id: "v1", name: "Toyota Vios", price: 650000, seats: 5, transmission: "Tự động", status: "ACTIVE", noLocalAsset: true, images: [{ id: "a", url: "/a.jpg" }] };

/** The car page with a server that never answers, so only what the card handed over can be on screen. */
async function openDetail(state) {
  const get = api.get; api.get = () => new Promise(() => {});
  try { return await mount(h(router.Routes, null, h(router.Route, { path: "/vehicles/:vehicleId", element: h(Detail) })), { pathname: "/vehicles/v1", state }); } finally { api.get = get; }
}

test("a card hands its photo and name to the car page, but never a price that may be out of date", async () => {
  let seen; const Target = () => { seen = router.useLocation().state; return null; };
  const host = await mount(h(router.Routes, null, h(router.Route, { path: "/", element: h(Card, { vehicle: car }) }), h(router.Route, { path: "/vehicles/:id", element: h(Target) })));
  await act(async () => host.querySelector("h2 a").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
  assert.deepEqual(seen, { preview: { id: "v1", name: "Toyota Vios", images: car.images, noLocalAsset: true } });
});
test("the car page shows the handed photo at once and waits for the server before naming a price or taking a booking", async () => {
  const host = await openDetail({ preview: { id: "v1", name: "Toyota Vios", images: car.images, noLocalAsset: true } });
  assert.equal(host.querySelector("h1").textContent, "Toyota Vios");
  assert.equal(host.querySelector(".vehicle-stage.is-continued .vehicle-visual img").getAttribute("src"), "/a.jpg");
  assert.match(host.textContent, /Đang tải giá thuê/); assert.doesNotMatch(host.textContent, /₫|Đặt chuyến/);
});
test("a photo of another car is not used, and an address opened directly still says it is loading", async () => {
  for (const state of [{ preview: { id: "v2", name: "Xe khác", images: [] } }, null]) {
    const host = await openDetail(state);
    assert.equal(host.querySelector("h1").textContent, "Chi tiết xe"); assert.equal(host.querySelector(".vehicle-stage"), null);
    assert.ok(host.querySelector('[aria-busy="true"]'));
  }
});
test("when everything on the car page failed, one press of retry brings all of it back", async () => {
  const get = api.get; let up = false; const answers = { "/vehicles/v1": { id: "v1", name: "Toyota Vios", price: 650000, seats: 5, transmission: "AUTO", status: "ACTIVE", currentBranchId: "dn" }, "/vehicles/catalog": { brands: [], categories: [], amenities: [] }, "/branches": [{ id: "dn", name: "Đà Nẵng", status: "ACTIVE" }], "/vehicles/v1/reviews": [] };
  api.get = async (path) => { if (!up) throw new Error("down"); return { data: answers[path] ?? [] }; };
  try {
    const host = await mount(h(router.Routes, null, h(router.Route, { path: "/vehicles/:vehicleId", element: h(Detail) })), "/vehicles/v1");
    const retry = [...host.querySelectorAll("button")].find((b) => /tải lại/i.test(b.textContent)); assert.ok(host.querySelector('[role="alert"]'));
    up = true; await act(async () => retry.click());
    assert.match(host.textContent, /Đà Nẵng/); assert.match(host.textContent, /Xe chưa có đánh giá công khai/); assert.equal(host.querySelector('[role="alert"]'), null);
  } finally { api.get = get; }
});
test("a new address replaces the page; a filter in the same address keeps it", async () => {
  let go; const Go = () => { go = router.useNavigate(); return null; };
  const host = await mount([h(Go, { key: "go" }), h(Transition, { key: "page" }, h("input"))], "/vehicles");
  const first = host.querySelector("input"); first.value = "giữ lại";
  await act(async () => go("/vehicles?brand=a")); assert.equal(host.querySelector("input"), first);
  await act(async () => go("/rental-guide")); assert.notEqual(host.querySelector("input"), first);
});
test("booking steps mark the current one, and a cancelled booking shows none", async () => {
  const booking = (status) => ({ id: "b", status, vehicleName: "Vios", pickupName: "A", returnName: "B", startAt: "2036-01-01T00:00:00Z", endAt: "2036-01-03T00:00:00Z" });
  const steps = async (status) => { const host = await mount(h(Ticket, { booking: booking(status), vehicle: null, now: 0 })); return [host.querySelectorAll(".trip-steps .is-done").length, host.querySelector('.trip-steps [aria-current="step"]')?.textContent]; };
  assert.deepEqual(await steps("PENDING"), [1, "Gửi yêu cầu"]);
  assert.deepEqual(await steps("IN_PROGRESS"), [3, "Nhận xe"]);
  assert.deepEqual(await steps("COMPLETED"), [5, "Hoàn tất"]);
  for (const status of ["CANCELLED", "REJECTED", "EXPIRED"]) assert.deepEqual(await steps(status), [0, undefined]);
});
test("the headlights pass once, only after the strip is on screen, and a browser that cannot tell shows the cars unchanged", async () => {
  let report, stopped = 0; const ref = { current: document.createElement("div") };
  const Probe = ({ ready }) => h("p", null, String(useFirstSight(ref, ready)));
  let host = await mount(h(Probe, { ready: true })); assert.equal(host.textContent, "false");
  dom.window.IntersectionObserver = class { constructor(cb) { report = cb; } observe() {} disconnect() { stopped++; } };
  host = await mount(h(Probe, { ready: false })); assert.equal(report, undefined);
  host = await mount(h(Probe, { ready: true }));
  await act(async () => report([{ isIntersecting: false }])); assert.equal(host.textContent, "false");
  await act(async () => report([{ isIntersecting: true }])); assert.equal(host.textContent, "true"); assert.equal(stopped, 1);
  delete dom.window.IntersectionObserver;
});
test("loading outlines take the shape of the content and stay announced as busy", async () => {
  const host = await mount(h(Skeleton, { shape: "cards", rows: 6 }));
  assert.equal(host.querySelectorAll(".skeleton-cards .skeleton-item").length, 6); assert.ok(host.querySelector('[aria-busy="true"]'));
  assert.equal((await mount(h(Skeleton, { rows: 2 }))).querySelectorAll(".skeleton-row").length, 2);
});
test("less motion switches off page changes too, and nothing is hidden where scroll timelines are missing", () => {
  const reduced = index.slice(index.indexOf("@media (prefers-reduced-motion: reduce)")).split("\n}")[0];
  for (const part of ["*::after", "::view-transition-group(*)", "::view-transition-old(*)", "::view-transition-new(*)"]) assert.ok(reduced.includes(part), part);
  assert.match(customer, /@supports \(animation-timeline: view\(\)\) \{\s*\.price-row, \.how li/);
  assert.match(customer, /\.film-strip \.vehicle-visual::after \{[^}]*opacity: 0; pointer-events: none/);
  // A dialog inside a spaced column must not inherit that column's margin: it left a gap under it on a phone.
  assert.match(read("./Modal.jsx"), /dialog-layer fixed inset-0 z-50 m-0/);
});
