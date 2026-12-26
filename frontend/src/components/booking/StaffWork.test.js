import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";

let vite, WorkRow, WorkHead;
const root = fileURLToPath(new URL("../../..", import.meta.url));
before(async () => {
  vite = await createServer({ root, configFile: `${root}/vite.config.js`, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } });
  ({ WorkRow, WorkHead } = await vite.ssrLoadModule("/src/components/booking/StaffWork.jsx"));
});
after(() => vite?.close());

const base = { id: "b1", status: "CONFIRMED", version: 3, vehicleName: "Toyota Vios", customerName: "Khách mẫu", pickupName: "Đà Nẵng", returnName: "Hà Nội", startAt: "2026-12-30T03:00:00Z", endAt: "2027-01-02T03:00:00Z", createdAt: "2026-12-25T02:24:00Z", total: 1800000 };
const row = (booking, mode = "all", children) => renderToStaticMarkup(h(MemoryRouter, null, h(WorkRow, { booking: { ...base, ...booking }, mode }, children)));
const link = (html) => html.match(/href="([^"]+)"/)[1];

test("a staff row shows who, which car, both dates, both branches and the total", () => {
  const html = row({});
  for (const text of ["Toyota Vios", "Khách mẫu", "30/12/2026", "02/01/2027", "Nhận tại Đà Nẵng, trả tại Hà Nội", "1.800.000", "Đã xác nhận", "Tạo lúc 09:24 25/12/2026", ">b1<"]) assert.ok(html.includes(text), text);
  assert.match(row({ returnName: "Đà Nẵng" }), /Nhận và trả tại Đà Nẵng/);
  assert.doesNotMatch(row({ createdAt: null }), /Tạo lúc/);
});

test("the row opens the booking in its own section only while that work is due", () => {
  assert.equal(link(row({}, "handover")), "/staff/handover/b1");
  assert.equal(link(row({ status: "IN_PROGRESS" }, "return")), "/staff/return/b1");
  assert.equal(link(row({ status: "IN_PROGRESS" }, "handover")), "/staff/bookings/b1");
  assert.equal(link(row({ status: "COMPLETED" }, "return")), "/staff/bookings/b1");
  assert.equal(link(row({})), "/staff/bookings/b1");
});

test("the deposit step is written once: by the deposit check when there is one", () => {
  const waiting = { status: "PENDING", deposit: { required: true, approvedAt: null } };
  assert.match(row(waiting), /Chờ kiểm tra hồ sơ/);
  assert.doesNotMatch(row(waiting, "all", h("p", null, "Đối soát")), /Chờ kiểm tra hồ sơ/);
  assert.doesNotMatch(row({}), /Chờ kiểm tra hồ sơ/);
});

test("a schedule warning shows for this booking only", () => {
  const warn = (bookingId) => row({ scheduleWarnings: { checkedAt: base.createdAt, items: [{ bookingId, kind: "PICKUP_MISSED", lateDays: 2 }] } });
  assert.match(warn("b1"), /notice-warn/);
  assert.doesNotMatch(warn("b2"), /notice-warn/);
});

test("the summary keeps the key facts and survives a missing customer name", () => {
  const html = renderToStaticMarkup(h(WorkHead, { booking: { ...base, customerName: null } }));
  for (const text of ["Tóm tắt đơn", "Chưa có tên", "30/12/2026", "Hà Nội", "1.800.000", "Phiên bản 3"]) assert.ok(html.includes(text), text);
});

test("the administrator's summary has no version number and the staff one does", () => {
  const html = renderToStaticMarkup(h(WorkHead, { booking: base, role: "ADMIN" }));
  assert.match(html, /30\/12\/2026/);
  assert.doesNotMatch(html, /Phiên bản/);
});

test("staff buttons and fields keep a 44px target and staff rules hold no raw teal", () => {
  const css = readFileSync(new URL("../../styles/customer.css", import.meta.url), "utf8").replace(/\r/g, "");
  assert.match(css, /\.workspace :is\(\.btn, \.btn-secondary\) \{ min-height: 44px;/);
  assert.match(css, /\.workspace aside nav a \{ min-height: 48px;/);
  assert.doesNotMatch(css, /teal|#0f766e|#0d9488/i);
});

test("child seats to prepare are shown in the list and at the top of the booking, only when there are any", () => {
  const childSeats = { seats: 1, boosters: 0, label: "1 ghế có đai" };
  assert.match(row({ childSeats }), /Ghế trẻ em: <strong>1 ghế có đai/);
  assert.match(renderToStaticMarkup(h(WorkHead, { booking: { ...base, childSeats } })), /Ghế trẻ em<\/dt><dd>1 ghế có đai/);
  assert.doesNotMatch(row({}) + renderToStaticMarkup(h(WorkHead, { booking: base })), /Ghế trẻ em/);
});

test("the second driver and the review status are at the top of the booking", () => {
  assert.match(renderToStaticMarkup(h(WorkHead, { booking: { ...base, secondDriver: { fullName: "Trần Thị Lái Hai", status: "PENDING" } } })), /Người lái thứ hai<\/dt><dd>Trần Thị Lái Hai \(chờ duyệt ảnh\)/);
  assert.doesNotMatch(renderToStaticMarkup(h(WorkHead, { booking: base })), /Người lái thứ hai/);
});
