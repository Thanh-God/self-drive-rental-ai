import assert from "node:assert/strict";
import process from "node:process";
import { readFileSync, statSync } from "node:fs";
import { before, after, afterEach, test } from "node:test";
import { createElement as h, act } from "react";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import { fileURLToPath, URL } from "node:url";
import { depositPendingLabel } from "./qrReconciliation.js";
import { onePerModel, priceRows } from "./homeVehicles.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../styles/customer.css"), index = read("../index.css");
let List, Detail, Profile, Route, Routes, tripGroups;
let dom, vite, createRoot, Router, Location, Auth, Bar, Starter, Navbar, Login, client;
const roots = [], originals = new Map(), oldMode = process.env.VITE_DATA_MODE;

before(async () => {
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  process.env.VITE_DATA_MODE = "api";
  createRoot = (await import("react-dom/client")).createRoot;
  vite = await createServer({ root: fileURLToPath(new URL("../..", import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  const load = async (path) => (await vite.ssrLoadModule(path)).default;
  const router = await vite.ssrLoadModule("react-router-dom");
  Router = router.MemoryRouter;
  Location = () => { const { pathname, search } = router.useLocation(); return h("output", null, pathname + search); };
  Auth = await load("/src/context/AuthContext.jsx");
  Bar = await load("/src/components/vehicle/HomeTripBar.jsx");
  Starter = await load("/src/components/vehicle/TripStarter.jsx");
  Navbar = await load("/src/components/common/Navbar.jsx");
  Login = await load("/src/pages/guest/LoginPage.jsx");
  client = await load("/src/api/client.js");
  ({ ApiBookingListPage: List, ApiBookingDetailPage: Detail, ApiProfilePage: Profile } = await vite.ssrLoadModule("/src/pages/api/ApiScreens.jsx"));
  ({ Route, Routes } = router);
  ({ tripGroups } = await vite.ssrLoadModule("/src/components/booking/CustomerTrip.jsx"));
});
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); document.body.replaceChildren(); });
after(async () => {
  await vite.close(); dom.window.close();
  for (const [key, value] of originals) { if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; }
  if (oldMode === undefined) delete process.env.VITE_DATA_MODE; else process.env.VITE_DATA_MODE = oldMode;
});
async function mount(element, path = "/", user = null) {
  const c = document.createElement("div"); document.body.append(c);
  const root = createRoot(c); roots.push(root);
  await act(async () => root.render(h(Auth.Provider, { value: { user, isAuthenticated: Boolean(user), loading: false, login: async () => { throw new Error("offline"); } } }, h(Router, { initialEntries: [path] }, element, h(Location)))));
  return c;
}
async function change(control, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value").set.call(control, value);
    control.dispatchEvent(new dom.window.Event(control.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
const submit = (form) => act(async () => { form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
const field = (c, name) => [...c.querySelectorAll("label")].find((label) => label.textContent.startsWith(name));
const control = (c, name) => { const label = field(c, name); return label.htmlFor ? document.getElementById(label.htmlFor) : label.querySelector("input,select"); };
const where = (c) => c.querySelector("output").textContent;

const car = (id, name, brandId, price = 100, more = {}) => ({ id, name, brandId, brand: brandId, price, seats: 5, transmission: "Tự động", category: "Sedan", plate: "", status: "ACTIVE", ...more });

test("home strip shows different brands first, rentable cars before stopped ones, and never invents or repeats a car", () => {
  const cars = [car("1", "Alpha A", "a"), car("2", "Alpha A", "a"), car("3", "Alpha B", "a"), car("4", "Beta", "b"), car("5", "Gamma", "c", 100, { status: "MAINTENANCE" })];
  assert.deepEqual(onePerModel(cars, 4).map((c) => c.id), ["1", "4", "5", "3"]);
  assert.deepEqual(onePerModel(cars, 9).map((c) => c.id).sort(), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(onePerModel([], 6), []);
});
test("price list counts identical cars once, keeps different prices apart and filters by name or brand", () => {
  const cars = [car("1", "Vios", "toyota", 650), car("2", "Vios", "toyota", 650), car("3", "Vios", "toyota", 600), car("4", "City", "honda", 500)];
  assert.deepEqual(priceRows(cars).map((r) => [r.name, r.price, r.count]), [["City", 500, 1], ["Vios", 600, 1], ["Vios", 650, 2]]);
  assert.deepEqual(priceRows(cars, " HONDA ").map((r) => r.name), ["City"]);
  assert.deepEqual(priceRows(cars, "không có"), []);
});

const branches = { data: [{ id: "dn", name: "Đà Nẵng", status: "ACTIVE" }, { id: "hn", name: "Hà Nội", status: "ACTIVE" }, { id: "x", name: "Đã đóng", status: "INACTIVE" }], loading: false, error: "", reload() {} };
test("home search needs a branch and a valid period, then opens the list with the whole trip", async () => {
  const c = await mount(h(Bar, { request: branches })), form = c.querySelector("form");
  assert.doesNotMatch(c.textContent, /Đã đóng/);
  await submit(form);
  assert.equal(where(c), "/"); assert.match(c.textContent, /Chọn điểm nhận xe/); assert.equal(document.activeElement, control(c, "Nơi nhận"));
  await change(control(c, "Nơi nhận"), "dn"); await change(control(c, "Ngày nhận"), "2036-01-05"); await change(control(c, "Ngày trả"), "2036-01-05");
  await submit(form); assert.equal(where(c), "/"); assert.match(c.textContent, /Thời gian trả phải sau/);
  await change(control(c, "Ngày trả"), "2036-01-08"); await submit(form);
  const url = new URL(where(c), "http://localhost");
  assert.equal(url.pathname, "/vehicles");
  assert.deepEqual(Object.fromEntries(url.searchParams), { start: "2036-01-05", end: "2036-01-08", pickupBranchId: "dn", returnBranchId: "dn" });
});
test("home search offers a retry when branches cannot be loaded", async () => {
  let asked = 0;
  const c = await mount(h(Bar, { request: { data: null, loading: false, error: "offline", reload: () => { asked += 1; } } }));
  assert.equal(control(c, "Nơi nhận").disabled, true);
  await act(async () => [...c.querySelectorAll("button")].find((b) => b.textContent === "Tải lại chi nhánh").click());
  assert.equal(asked, 1);
});

const starter = (query = "", more = {}) => h(Starter, { vehicle: { id: "v1", price: 650000, status: "ACTIVE", ...more }, params: new URLSearchParams(query), branches: branches.data });
const booking = (c) => new URL(c.querySelector("a.btn").href).searchParams;
test("vehicle page estimates by calendar days and hands the chosen trip to the quote", async () => {
  const c = await mount(starter("brand=toyota"));
  assert.match(c.textContent, /Giá một ngày/); assert.equal(booking(c).get("vehicleId"), "v1");
  await change(control(c, "Ngày nhận"), "2036-01-05");
  assert.equal(booking(c).get("start"), null, "half a trip is not passed on");
  await change(control(c, "Ngày trả"), "2036-01-08"); await change(control(c, "Nơi nhận"), "dn");
  assert.match(c.textContent, /Tạm tính 3 ngày/); assert.match(c.textContent, /1\.950\.000/);
  assert.deepEqual([booking(c).get("start"), booking(c).get("end"), booking(c).get("pickupBranchId"), booking(c).get("brand")], ["2036-01-05", "2036-01-08", "dn", "toyota"]);
  await change(control(c, "Ngày trả"), "2036-01-04");
  assert.match(c.querySelector('[role="alert"]').textContent, /Thời gian trả phải sau/); assert.doesNotMatch(c.textContent, /Tạm tính/);
});
test("a stopped car cannot be booked from its page", async () => {
  const c = await mount(starter("", { status: "MAINTENANCE" }));
  assert.equal(c.querySelector("a.btn"), null); assert.match(c.textContent, /đang bảo trì/);
});

test("top bar lies over the photo only on pages that open with one, and turns solid after scrolling", async () => {
  const over = async (path) => (await mount(h(Navbar), path)).querySelector("header").classList.contains("is-over");
  assert.deepEqual([await over("/"), await over("/vehicles/v1"), await over("/vehicles"), await over("/vehicles/compare"), await over("/vehicles/favorites"), await over("/login")], [true, true, false, false, false, false]);
  const c = await mount(h(Navbar), "/");
  try {
    dom.window.scrollY = 200;
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event("scroll")); });
    assert.equal(c.querySelector("header").classList.contains("is-over"), false);
  } finally { dom.window.scrollY = 0; }
});
test("failed sign-in is announced and keeps the email", async () => {
  assert.ok(client);
  const c = await mount(h(Login), "/login");
  await change(control(c, "Email"), "a@example.test"); await change(control(c, "Mật khẩu"), "Wrong 1!");
  await submit(c.querySelector("form"));
  assert.ok(c.querySelector('[role="alert"]').textContent); assert.equal(control(c, "Email").value, "a@example.test");
});

const hex = (value) => /^#/.test(value) ? value : index.match(new RegExp(`${value.match(/--[\w-]+/)[0]}: (#[0-9a-f]{6})`))[1];
const surface = (selector) => { const block = css.match(new RegExp(`\\n${selector} \\{([^}]*)\\}`))[1]; return (name) => hex(block.match(new RegExp(`--c-${name}: ([^;]+);`))[1]); };
const light = (color) => { const [r, g, b] = color.slice(1).match(/../g).map((v) => { const n = parseInt(v, 16) / 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString();
const trip = (id, status, more = {}) => ({ id, status, vehicleId: `car-${id}`, vehicleName: `Xe ${id}`, customerName: "Khách", version: 1, startAt: day(5), endAt: day(7), createdAt: day(-1), pickupBranchId: "dn", returnBranchId: "hn", pickupName: "Đà Nẵng", returnName: "Hà Nội", rentalDays: 2, dailyPrice: 500000, oneWayFee: 0, total: 1000000, ...more });
const customer = { id: "u1", role: "USER", fullName: "Khách", email: "k@example.test" };
async function withApi(answers, run) {
  const adapter = client.defaults.adapter;
  client.defaults.adapter = async (config) => {
    const answer = answers[config.url];
    if (answer instanceof Error) throw answer;
    return { config, data: answer ?? [], status: 200, statusText: "OK", headers: {} };
  };
  try { await run(); } finally { client.defaults.adapter = adapter; }
}
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 20); }); });
const headings = (c, level = "h2") => [...c.querySelectorAll(level)].map((item) => item.textContent.trim());

test("trips under way come before finished ones and an empty part is left out", () => {
  const rows = [trip("a", "CANCELLED"), trip("b", "RETURNED"), trip("c", "COMPLETED"), trip("d", "PENDING")];
  assert.deepEqual(tripGroups(rows).map(([name, list]) => [name, list.map((row) => row.id)]), [["Sắp tới và đang thuê", ["b", "d"]], ["Đã kết thúc", ["a", "c"]]]);
  assert.deepEqual(tripGroups([trip("a", "EXPIRED")]).map(([name]) => name), ["Đã kết thúc"]);
  assert.deepEqual(tripGroups([]), []);
});
test("my bookings show the car's own photo, and still work when the car list cannot be read", async () => {
  const waiting = trip("a", "PENDING", { deposit: { required: true, method: "DEMO_QR_MANUAL", amount: 300000 } });
  const cars = [{ id: "car-a", name: "Xe a", images: [{ id: "i", url: "/media/xe-a.jpg", sortOrder: 0 }], price: 500000, seats: 5 }];
  await withApi({ "/bookings": [waiting], "/vehicles": cars }, async () => {
    const c = await mount(h(List, { area: "user" }), "/", customer); await settle();
    assert.match(c.querySelector("article img").getAttribute("src"), /xe-a\.jpg/);
    assert.ok(c.querySelector("article").textContent.includes(depositPendingLabel(waiting, "USER")));
  });
  await withApi({ "/bookings": [waiting], "/vehicles": new Error("offline") }, async () => {
    const c = await mount(h(List, { area: "user" }), "/", customer); await settle();
    assert.match(c.querySelector("article").textContent, /Xe a.*Nhận tại Đà Nẵng, trả tại Hà Nội.*1\.000\.000/);
    assert.equal(c.querySelector("article a.btn").getAttribute("href"), "/user/bookings/a");
  });
});
test("a customer without bookings is sent to the cars; a filter without matches keeps the filters", async () => {
  await withApi({ "/bookings": [] }, async () => {
    const c = await mount(h(List, { area: "user" }), "/", customer); await settle();
    assert.match(c.textContent, /Bạn chưa có đơn thuê nào/);
    assert.equal(c.querySelector(".empty-state a").getAttribute("href"), "/vehicles");
    assert.equal(c.querySelector(".urban-filter"), null);
  });
  await withApi({ "/bookings": [trip("a", "PENDING")] }, async () => {
    const c = await mount(h(List, { area: "user" }), "/", customer); await settle();
    await change(c.querySelector(".urban-filter input"), "không có xe này");
    assert.match(c.textContent, /Không có đơn phù hợp/);
    assert.ok(c.querySelector(".urban-filter"));
  });
  await withApi({ "/bookings": new Error("offline") }, async () => {
    const c = await mount(h(List, { area: "user" }), "/", customer); await settle();
    assert.doesNotMatch(c.textContent, /chưa có đơn thuê nào/, "an error is not an empty list");
  });
});
const open = async (booking) => {
  const c = await mount(h(Routes, null, h(Route, { path: "/user/bookings/:bookingId", element: h(Detail, { area: "user" }) })), `/user/bookings/${booking.id}`, customer);
  await settle(); return c;
};
test("a booking page opens with the trip and what to do next, then the step that is due", async () => {
  const waiting = trip("a", "PENDING", { deposit: { required: true, method: "DEMO_QR_MANUAL", amount: 300000 } });
  await withApi({ "/bookings/a": { booking: waiting, history: [], records: [] } }, async () => {
    const c = await open(waiting), ticket = c.querySelector(".trip-ticket");
    assert.equal(c.querySelector("h1").textContent, "Xe a");
    assert.equal(ticket.querySelector(".trip-ticket-now").textContent, depositPendingLabel(waiting, "USER"));
    assert.match(ticket.textContent, /Nhận xe.*Đà Nẵng.*Trả xe.*Hà Nội/);
    const list = headings(c);
    assert.match(list[0], /^Cọc giữ chỗ/);
    for (const name of ["Thông tin thuê", "Lịch thanh toán", "Tiến trình đơn thuê"]) assert.equal(list.filter((item) => item === name).length, 1, name);
  });
  const late = trip("b", "CONFIRMED", { startAt: day(-3), endAt: day(1) });
  await withApi({ "/bookings/b": { booking: late, history: [], records: [] } }, async () => {
    const c = await open(late);
    assert.match(c.querySelector(".trip-ticket-next").textContent, /Đã qua ngày nhận xe/);
    assert.equal(c.querySelector(".trip-ticket .badge"), null, "no badge repeating the line below it");
  });
});
test("profile notices stay one quiet line until there is something to read", async () => {
  await withApi({ "/me": customer, "/me/license": {}, "/incidents/my-violations": [], "/incidents/my-claims": { claims: [], debt: { count: 0 } } }, async () => {
    const c = await mount(h(Profile), "/user/profile", customer); await settle();
    const notices = c.querySelector(".profile-notices");
    assert.equal(notices.querySelectorAll(".panel").length, 0);
    assert.match(notices.textContent, /Chưa có thông báo vi phạm.*Chưa có yêu cầu bồi thường/);
  });
  await withApi({ "/me": customer, "/incidents/my-violations": new Error("offline"), "/incidents/my-claims": new Error("offline") }, async () => {
    const c = await mount(h(Profile), "/user/profile", customer); await settle();
    const notices = c.querySelector(".profile-notices");
    assert.equal(notices.querySelectorAll(".panel").length, 2, "a failed load is shown, not hidden");
    assert.doesNotMatch(notices.textContent, /Chưa có thông báo/);
  });
});
test("both surfaces keep text, errors, buttons and control borders readable", () => {
  for (const [name, get] of [["day", surface("\\.urban-shell, \\.day")], ["night", surface("\\.night")]]) {
    for (const ground of ["bg", "surface"]) {
      for (const text of ["text", "heading", "muted", "error"]) assert.ok(contrast(get(text), get(ground)) >= 4.5, `${name}: ${text} on ${ground}`);
      for (const mark of ["control", "accent"]) assert.ok(contrast(get(mark), get(ground)) >= 3, `${name}: ${mark} on ${ground}`);
    }
    for (const button of ["btn", "btn-hover"]) assert.ok(contrast(get("btn-text"), get(button)) >= 4.5, `${name}: ${button}`);
  }
});
test("customer styles use the shared palette: no old teal, no text under 14px, fonts served by the site itself", () => {
  const chat = read("../components/ai/AssistantWidget.css");
  assert.doesNotMatch(css + chat, /teal|0f766e|0d9488|https?:/);
  assert.deepEqual([...(css + chat).matchAll(/font-size: (\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1])).filter((size) => size < 14), []);
  for (const [, file] of css.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)) assert.ok(statSync(new URL(`../../public${file}`, import.meta.url)).size > 10000, file);
  assert.match(index, /@media \(prefers-reduced-motion: reduce\)/);
  for (const page of ["../components/common/Navbar.jsx", "../components/common/Footer.jsx", "../components/common/AuthPage.jsx", "../components/vehicle/VehicleCard.jsx", "../components/vehicle/VehicleGallery.jsx", "../components/vehicle/HomeTripBar.jsx", "../components/vehicle/TripStarter.jsx", "../pages/guest/LoginPage.jsx", "../pages/guest/RegisterPage.jsx", "../pages/guest/ForgotPasswordPage.jsx", "../pages/user/VerifyEmailPage.jsx", "../components/booking/CustomerTrip.jsx", "../components/booking/ContractDocument.jsx", "../components/booking/ContractAcceptance.jsx", "../components/booking/TripPlanEntry.jsx", "../components/ai/AssistantChat.jsx", "../pages/api/ApiItineraryPlannerPage.jsx", "../pages/api/ApiSavedItinerariesPage.jsx", "../pages/api/ApiItineraryDetailPage.jsx"]) assert.doesNotMatch(read(page), /teal-|orange-/, page);
});

test("no page or shared rule keeps the old teal, and no heading carries a line above it", async () => {
  const { readdirSync } = await import("node:fs");
  const root = new URL("..", import.meta.url), files = readdirSync(root, { recursive: true }).map(String).filter((name) => /\.(jsx|css)$/.test(name));
  assert.ok(files.length > 60);
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(name.replaceAll("\\", "/"), root), "utf8"), /-teal-\d|eyebrow|#0d9488|#115e59|--admin-/, name);
});
