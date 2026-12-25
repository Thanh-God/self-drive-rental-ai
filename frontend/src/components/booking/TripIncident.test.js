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
let AuthProvider;
let ApiBookingDetailPage;
let MemoryRouter;
let Routes;
let Route;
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

function setValue(element, value) {
  const prototype = element instanceof dom.window.HTMLTextAreaElement
    ? dom.window.HTMLTextAreaElement.prototype
    : element instanceof dom.window.HTMLSelectElement
      ? dom.window.HTMLSelectElement.prototype
      : dom.window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, value);
  element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
}

async function mount(area = "user") {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.add(root);
  await act(async () => root.render(createElement(
    AuthProvider,
    null,
    createElement(MemoryRouter, { initialEntries: [`/${area}/bookings/c7-report-ui`] },
      createElement(Routes, null, createElement(Route, {
        path: "/:area/bookings/:bookingId",
        element: createElement(ApiBookingDetailPage, { area }),
      })),
    ),
  )));
  return { container, root };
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
  ({ AuthProvider } = await viteServer.ssrLoadModule("/src/context/AuthContext.jsx"));
  ({ ApiBookingDetailPage } = await viteServer.ssrLoadModule("/src/pages/api/ApiScreens.jsx"));
  ({ default: apiClient } = await viteServer.ssrLoadModule("/src/api/client.js"));
  ({ MemoryRouter, Routes, Route } = await viteServer.ssrLoadModule("react-router-dom"));
  originalAdapter = apiClient.defaults.adapter;
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  requests.length = 0;
  apiClient.defaults.adapter = (config) => {
    if (config.url === "/bookings/c7-report-ui/review") {
      return Promise.resolve({ config, data: null, headers: {}, status: 200, statusText: "OK" });
    }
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

const ID = "c7-report-ui";
const HANDOVER = { kind: "HANDOVER", occurred_at: "2026-10-10T02:00:00Z" };
const button = (scope, text) => [...scope.querySelectorAll("button")].find((item) => item.textContent.startsWith(text));
const submit = (form) => act(async () => form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
async function page(area, booking, incidents = [], extra = {}) {
  const { container } = await mount(area);
  await act(async () => response(take(`/bookings/${ID}`, "get"), {
    booking: { id: ID, status: "IN_PROGRESS", version: 0, ...booking }, records: [HANDOVER], hotline: { number: "10008888", sample: true }, ...extra,
  }));
  await act(async () => response(take(`/incidents?bookingId=${ID}`, "get"), incidents));
  return container;
}

test("the customer holding the car goes from what happened to steps, calls and a filled-in report", async () => {
  const c = await page("user");
  await act(async () => button(c, "Xe gặp sự cố").click());
  const dialog = c.querySelector('[role="dialog"]');
  assert.deepEqual([...dialog.querySelectorAll(".trip-incident-choices strong")].map((x) => x.textContent), ["Va chạm, tai nạn", "Xe hỏng kỹ thuật", "Mất đồ, mất giấy tờ xe"]);
  assert.match(dialog.textContent, /10008888 \(số minh họa\)/);
  assert.equal(dialog.querySelector('a[href^="tel:1000"]'), null, "a sample hotline is never a call link");
  await act(async () => button(dialog, "Va chạm").click());
  assert.ok(dialog.querySelector('a[href="tel:115"]')); assert.ok(dialog.querySelector('a[href="tel:113"]'));
  await act(async () => button(dialog, "Chọn loại khác").click());
  await act(async () => button(dialog, "Xe hỏng").click());
  assert.match(dialog.querySelector("ol").textContent, /Gọi hotline/); assert.match(dialog.textContent, /KDrive chịu tiền cứu hộ khi xe hỏng không do lỗi của bạn/);
  const form = dialog.querySelector("form"), at = form.querySelector('[name="occurredAt"]');
  assert.equal(at.value, at.max); assert.equal(at.min, "2026-10-10T09:00"); assert.equal(form.checkValidity(), false);
  setValue(form.querySelector('[name="place"]'), "Km 5 đèo Hải Vân"); setValue(form.querySelector('[name="drivable"]'), "NO"); setValue(form.querySelector('[name="what"]'), "Đèn đỏ, máy nóng");
  assert.equal(form.checkValidity(), true);
  await submit(form); await submit(form);
  const post = take("/incidents", "post"), sent = JSON.parse(post.config.data);
  assert.equal(requests.filter((r) => r.config.url === "/incidents").length, 1);
  assert.deepEqual([sent.bookingId, sent.kind, sent.cause, sent.blockVehicle], [ID, "DAMAGE", "BREAKDOWN", false]);
  assert.equal(sent.description, "Nơi xảy ra: Km 5 đèo Hải Vân\nTình trạng xe: Không chạy được\nĐèn đỏ, máy nóng");
  await act(async () => response(post, { id: "new" }));
  assert.match(dialog.textContent, /Đã gửi báo cáo/); assert.match(dialog.textContent, /không thay cho cuộc gọi/);
  await act(async () => response(take(`/incidents?bookingId=${ID}`, "get"), [{ id: "new", kind: "DAMAGE", cause: "BREAKDOWN", status: "OPEN", description: sent.description, version: 0 }]));
  assert.match(c.textContent, /Xe hỏng kỹ thuật · Đã tiếp nhận/);
});

test("a report the server refuses keeps the form and never claims success", async () => {
  const c = await page("user"); await act(async () => button(c, "Xe gặp sự cố").click());
  const dialog = c.querySelector('[role="dialog"]'); await act(async () => button(dialog, "Mất đồ").click());
  const form = dialog.querySelector("form"); assert.equal(form.querySelector('[name="drivable"]'), null);
  setValue(form.querySelector('[name="place"]'), "Bãi xe"); setValue(form.querySelector('[name="what"]'), "Mất giấy đăng kiểm"); await submit(form);
  const post = take("/incidents", "post"); assert.equal(JSON.parse(post.config.data).cause, "LOSS");
  await act(async () => post.reject(new AxiosError("Bad", "ERR_BAD_REQUEST", post.config, undefined, { config: post.config, data: { message: "Thời điểm không hợp lệ." }, status: 400, headers: {} })));
  assert.match(dialog.textContent, /Thời điểm không hợp lệ/); assert.doesNotMatch(dialog.textContent, /Đã gửi báo cáo/); assert.equal(form.querySelector('[name="what"]').value, "Mất giấy đăng kiểm");
});

test("the button is only for the customer and only while they hold the car", async () => {
  for (const [area, status] of [["user", "RETURNED"], ["user", "COMPLETED"], ["staff", "IN_PROGRESS"], ["admin", "IN_PROGRESS"]]) {
    const c = await page(area, { status }); assert.equal(button(c, "Xe gặp sự cố"), undefined, `${area} ${status}`); requests.length = 0;
  }
});

const assessed = { id: "case-1", bookingId: ID, kind: "DAMAGE", status: "ASSESSED", description: "Móp cản", assessedDamage: 800000, thirdPartyCoverage: 300000, requestedAmount: 500000, repairAmount: 500000, responsibilityBasis: "So ảnh", version: 3, claim: {}, terms: { dailyRate: 650000, maxWorkshopDays: 10, replyDays: 14 } };
test("admin adds workshop days with a basis and the customer's fault; the total and the earliest due date follow", async () => {
  const c = await page("admin", { status: "RETURNED" }, [assessed]);
  const days = c.querySelector('[name="workshopDays"]'), form = days.closest("form");
  assert.equal(days.max, "10"); assert.equal(form.querySelector('[name="workshopBasis"]'), null, "no days: nothing more to fill in");
  const due = form.querySelector('[name="claimDueDate"]'), earliest = new Date(Date.now() + 7 * 3600000 + 14 * 86400000).toISOString().slice(0, 10);
  assert.deepEqual([due.min, due.value], [earliest, earliest]);
  await act(async () => setValue(days, "12")); assert.equal(days.checkValidity(), false);
  await act(async () => setValue(days, "3"));
  assert.match(form.textContent.replace(/\s/g, " "), /3 × 650\.000 ₫ = 2\.450\.000 ₫/);
  const fault = form.querySelector('[name="customerFault"]'); assert.ok(fault.required); assert.ok(form.querySelector('[name="workshopBasis"]').required);
  setValue(form.querySelector('[name="workshopBasis"]'), "Phiếu xưởng"); await act(async () => fault.click()); setValue(form.querySelector('[name="note"]'), "Gửi khách");
  await submit(form); const sent = JSON.parse(take("/incidents/case-1/actions", "post").config.data);
  assert.deepEqual([sent.next, sent.workshopDays, sent.workshopBasis, sent.customerFault, sent.claimDueDate], ["CLAIMED", 3, "Phiếu xưởng", true, earliest]);
});
test("contracts without the term and traffic violations offer no workshop days", async () => {
  let c = await page("admin", { status: "RETURNED" }, [{ ...assessed, terms: null }]);
  assert.equal(c.querySelector('[name="workshopDays"]'), null); assert.equal(c.querySelector('[name="claimDueDate"]').min, ""); requests.length = 0;
  c = await page("admin", { status: "RETURNED" }, [{ ...assessed, kind: "VIOLATION" }]); assert.equal(c.querySelector('[name="workshopDays"]'), null);
});
test("the customer sees every part of the claim, the reply date and that the deposit is not touched", async () => {
  const c = await page("user", { status: "RETURNED" }, [{ ...assessed, status: "CLAIMED", requestedAmount: 2450000, workshop: { days: 3, dailyRate: 650000, amount: 1950000, basis: "Phiếu xưởng" }, claim: { dueDate: "2026-11-05", replyUntil: "2026-11-01" } }]);
  const rows = Object.fromEntries([...c.querySelectorAll('[aria-label="Các khoản bồi thường"] > div')].map((row) => [row.querySelector("dt").textContent.replace(/\s/g, " "), row.querySelector("dd").textContent.replace(/\s/g, " ")]));
  assert.deepEqual(rows, { "Thiệt hại đã xác minh": "800.000 ₫", "Bảo hiểm hoặc bên khác trả": "300.000 ₫", "Tiền sửa khách trả": "500.000 ₫", "Xe nằm xưởng 3 ngày × 650.000 ₫": "1.950.000 ₫", "Yêu cầu bồi thường": "2.450.000 ₫" });
  assert.match(c.textContent, /đến hết ngày 01\/11\/2026/); assert.match(c.textContent, /không tự trừ vào tiền cọc/);
});
test("the handover record lists what was done; older records show nothing", async () => {
  let c = await page("user", {}, [], { records: [{ ...HANDOVER, handover_checklist: "PAPERS,SPARE_TIRE,INTRODUCTION" }] });
  assert.equal(c.querySelectorAll('[aria-label="Đã làm khi giao xe"] li').length, 3); requests.length = 0;
  c = await page("user"); assert.equal(c.querySelector('[aria-label="Đã làm khi giao xe"]'), null);
});
