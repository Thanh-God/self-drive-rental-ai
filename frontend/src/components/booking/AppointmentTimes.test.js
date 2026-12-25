import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { act, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { JSDOM } from "jsdom";
import { createServer } from "vite";
import { SLOTS, appointmentLabel, canChangeAppointment, slotsFor } from "../../utils/appointment.js";
import { visibleBookings } from "../../utils/bookingQueue.js";

const saved = new Map();
let dom, vite, client, createRoot, Times, WorkRow, TripTicket, root, container, sent, reply;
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
  ({ default: Times } = await vite.ssrLoadModule("/src/components/booking/AppointmentTimes.jsx"));
  ({ WorkRow } = await vite.ssrLoadModule("/src/components/booking/StaffWork.jsx"));
  ({ TripTicket } = await vite.ssrLoadModule("/src/components/booking/CustomerTrip.jsx"));
});
after(async () => {
  if (root) await act(async () => root.unmount());
  await vite?.close();
  for (const [key, descriptor] of saved) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  dom?.window.close();
});

const now = Date.parse("2026-12-25T03:00:00Z"); // 10:00 in Vietnam
const booking = { id: "b1", version: 4, status: "CONFIRMED", policyVersion: "calendar-2026-10-17", vehicleName: "Toyota Vios", customerName: "Khách mẫu", pickupName: "Đà Nẵng", returnName: "Hà Nội",
  startAt: "2026-12-27T17:00:00Z", endAt: "2026-12-29T16:59:59Z", total: 1300000, pickupTime: "08:30" };

test("half-hour slots from 08:00 to 18:00; today keeps only the hours to come", () => {
  assert.equal(SLOTS.length, 21); assert.deepEqual([SLOTS[0], SLOTS[1], SLOTS.at(-1)], ["08:00", "08:30", "18:00"]);
  assert.equal(slotsFor("2026-12-26", now).length, 21);
  assert.equal(slotsFor("2026-12-25", now)[0], "10:30");
  assert.deepEqual(slotsFor("2026-12-25", Date.parse("2026-12-25T11:00:00Z")), []);
});

test("the customer may change the hours only before the pickup day of an open booking", () => {
  assert.equal(canChangeAppointment(booking, "USER", now), true);
  assert.equal(canChangeAppointment(booking, "USER", Date.parse("2026-12-27T17:00:00Z")), false);
  for (const change of [{ status: "IN_PROGRESS" }, { status: "CANCELLED" }, { status: "EXPIRED" }, { policyVersion: "rental-2026-09-28" }]) assert.equal(canChangeAppointment({ ...booking, ...change }, "USER", now), false);
  for (const role of ["STAFF", "ADMIN", undefined]) assert.equal(canChangeAppointment(booking, role, now), false);
});

test("staff and customer see the hour, or that none was agreed; old hourly bookings stay as they were", () => {
  assert.deepEqual([appointmentLabel(booking), appointmentLabel(booking, "return"), appointmentLabel({ policyVersion: "rental-2026-09-28" })], ["08:30", "Chưa hẹn giờ", ""]);
  const row = renderToStaticMarkup(h(MemoryRouter, null, h(WorkRow, { booking, mode: "handover" }))); assert.match(row, /08:30.*Chưa hẹn giờ/s);
  const ticket = renderToStaticMarkup(h(MemoryRouter, null, h(TripTicket, { booking, vehicle: null, now }))); assert.match(ticket, /08:30.*Chưa hẹn giờ/s);
});

test("staff lists follow the next visit: day, then hour, no hour last, finished bookings below", () => {
  const at = (id, day, extra) => ({ id, status: "CONFIRMED", startAt: `2026-12-${day}T03:00:00Z`, endAt: "2026-12-31T03:00:00Z", createdAt: "2026-12-20T03:00:00Z", vehicleName: "x", ...extra });
  const rows = [at("none", 27, {}), at("late", 27, { pickupTime: "15:00" }), at("done", 21, { status: "COMPLETED" }), at("early", 27, { pickupTime: "08:00" }), at("first", 26, {}),
    at("back", 20, { status: "IN_PROGRESS", endAt: "2026-12-27T03:00:00Z", returnTime: "09:30" })];
  assert.deepEqual(visibleBookings(rows, { sort: "visit_asc" }).map((b) => b.id), ["first", "early", "back", "late", "none", "done"]);
});

async function mount(props = {}) {
  if (root) await act(async () => root.unmount());
  sent = []; let reloads = 0;
  client.defaults.adapter = async (config) => { sent.push(config); return { config, data: await reply(), headers: {}, status: 200, statusText: "OK" }; };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(h(Times, { booking, role: "USER", now, onSaved: () => { reloads += 1; }, ...props })));
  return () => reloads;
}
const press = (text) => act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === text).click());
async function pick(index, value) {
  await act(async () => { const el = container.querySelectorAll("select")[index]; el.value = value; el.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
}

test("saving sends both hours with the booking version, then reloads; a refusal stays on the page", async () => {
  reply = async () => ({});
  const reloads = await mount(); await press("Đổi giờ hẹn"); await pick(0, "09:30"); await pick(1, "17:00"); await press("Lưu giờ hẹn");
  assert.equal(sent[0].url, "/bookings/b1/appointment"); assert.deepEqual(JSON.parse(sent[0].data), { version: 4, pickupTime: "09:30", returnTime: "17:00" }); assert.equal(reloads(), 1);
  reply = async () => { throw { response: { status: 409, data: { message: "Đơn đã thay đổi. Vui lòng tải lại đơn." } } }; };
  const again = await mount(); await press("Đổi giờ hẹn"); await pick(1, "17:00"); await press("Lưu giờ hẹn");
  assert.match(container.textContent, /Đơn đã thay đổi/); assert.equal(again(), 0); assert.equal(container.querySelectorAll("select")[1].value, "17:00");
});

test("nothing is offered to staff or on the pickup day", async () => {
  await mount({ role: "STAFF" }); assert.equal(container.innerHTML, "");
  await mount({ now: Date.parse("2026-12-28T01:00:00Z") }); assert.equal(container.innerHTML, "");
});
