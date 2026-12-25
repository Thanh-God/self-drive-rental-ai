import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { act, createElement } from "react";
import { AxiosError } from "axios";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const frontendRoot = fileURLToPath(new URL("../../..", import.meta.url));
const originalGlobals = new Map();
const roots = new Set();
const requests = [];
let dom;
let viteServer;
let apiClient;
let IncidentAlerts;
let MemoryRouter;
let createRoot;
let originalAdapter;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function response(request, data, status = 200) {
  request.resolve({ config: request.config, data, headers: {}, status, statusText: "OK" });
}

function take(url, method) {
  const request = requests.find(
    (candidate) => !candidate.claimed && candidate.config.url === url &&
      (candidate.config.method || "get").toLowerCase() === method,
  );
  assert.ok(request, `expected ${method.toUpperCase()} ${url}`);
  request.claimed = true;
  return request;
}

async function mount(props) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.add(root);
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(IncidentAlerts, props))));
  return container;
}

before(async () => {
  process.env.VITE_DATA_MODE = "api";
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
  for (const [name, value] of Object.entries({
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    HTMLElement: dom.window.HTMLElement,
    MutationObserver: dom.window.MutationObserver,
    Node: dom.window.Node,
    Event: dom.window.Event,
    FormData: dom.window.FormData,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originalGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  ({ createRoot } = await import("react-dom/client"));
  viteServer = await createServer({
    configFile: `${frontendRoot}/vite.config.js`,
    root: frontendRoot,
    appType: "custom",
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true },
  });
  ({ default: IncidentAlerts } = await viteServer.ssrLoadModule("/src/components/booking/IncidentAlerts.jsx"));
  ({ default: apiClient } = await viteServer.ssrLoadModule("/src/api/client.js"));
  ({ MemoryRouter } = await viteServer.ssrLoadModule("react-router-dom"));
  originalAdapter = apiClient.defaults.adapter;
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  requests.length = 0;
  apiClient.defaults.adapter = (config) => {
    const request = { ...deferred(), config, claimed: false };
    requests.push(request);
    return request.promise;
  };
});

afterEach(async () => {
  for (const root of roots) {
    await act(async () => root.unmount());
  }
  roots.clear();
  document.body.replaceChildren();
  apiClient.defaults.adapter = originalAdapter;
});

after(async () => {
  await viteServer?.close();
  for (const [name, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

const URL_WAITING = "/incidents/waiting";
const item = (id, extra = {}) => ({ id, bookingId: `b-${id}`, kind: "DAMAGE", cause: "BREAKDOWN", reportedAt: "2026-12-25T03:00:00Z", description: "Km 5 đèo Hải Vân", customerName: "Khách mẫu", vehicleName: "Toyota Vios", pickupName: "Đà Nẵng", returnName: "Hà Nội", version: 4, ...extra });
const answer = (data) => act(async () => response(take(URL_WAITING, "get"), data));
const fail = (request, status, message) => act(async () => request.reject(new AxiosError("Bad", "ERR", request.config, undefined, { config: request.config, data: { message }, status, headers: {} })));
const button = (scope, text) => [...scope.querySelectorAll("button")].find((x) => x.textContent === text);
const show = (hidden) => act(async () => {
  Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
  document.dispatchEvent(new dom.window.Event("visibilitychange"));
});
const comeBack = () => show(false);

test("a report names the car, customer, time and branches and opens the booking on its incident tab", async () => {
  const c = await mount(); assert.equal(c.textContent, "");
  await answer([item("a")]);
  for (const text of ["Khách vừa báo sự cố", "Xe hỏng kỹ thuật: Toyota Vios", "Khách mẫu, báo lúc 10:00 25/12/2026", "Nhận tại Đà Nẵng, trả tại Hà Nội", "Km 5 đèo Hải Vân"]) assert.ok(c.textContent.includes(text), text);
  assert.equal(c.querySelector("a").getAttribute("href"), "/staff/bookings/b-a?tab=incidents");
  assert.equal(c.querySelector('[aria-live="polite"]').contains(c.querySelector("section")), true, "screen readers hear a new report");
});

test("Admin opens the booking in the admin area", async () => {
  const c = await mount({ area: "admin" }); await answer([item("a")]);
  assert.equal(c.querySelector("a").getAttribute("href"), "/admin/bookings/b-a?tab=incidents");
});

test("nothing is shown without reports, and coming back to the tab checks again", async () => {
  const c = await mount(); await answer([]); assert.equal(c.textContent, "");
  await show(true); assert.equal(requests.length, 1, "a hidden tab asks nothing");
  await comeBack(); await answer([item("a"), item("b", { kind: "ACCIDENT", cause: null })]);
  assert.match(c.textContent, /Khách báo 2 sự cố/); assert.match(c.textContent, /Tai nạn: Toyota Vios/);
});

test("one call is sent once with the version, then the list is read again", async () => {
  const c = await mount(); await answer([item("a")]);
  await act(async () => { button(c, "Đã liên hệ khách").click(); button(c, "Đã liên hệ khách").click(); });
  assert.equal(requests.filter((r) => r.config.method === "post").length, 1);
  const post = take("/incidents/a/contacted", "post"); assert.deepEqual(JSON.parse(post.config.data), { version: 4 });
  assert.match(c.textContent, /Toyota Vios/, "the report stays until the server has it");
  await act(async () => response(post, {})); await answer([]); assert.equal(c.textContent, "");
});

test("a refused call shows why and never hides a report that is still waiting", async () => {
  const c = await mount(); await answer([item("a")]); await act(async () => button(c, "Đã liên hệ khách").click());
  await fail(take("/incidents/a/contacted", "post"), 409, "Hồ sơ đã thay đổi."); await answer([item("a", { version: 5 })]);
  assert.match(c.querySelector('[role="alert"]').textContent, /Hồ sơ đã thay đổi/); assert.equal(button(c, "Đã liên hệ khách").disabled, false);
});

test("when the check fails the reports stay and staff are told; a retry clears the message", async () => {
  const c = await mount(); await answer([item("a")]); await comeBack(); await fail(take(URL_WAITING, "get"), 503, "x");
  assert.match(c.textContent, /Toyota Vios/); assert.match(c.textContent, /Chưa kiểm tra được báo sự cố mới/);
  await act(async () => button(c, "Thử lại").click()); await answer([]); assert.equal(c.textContent, "");
});
