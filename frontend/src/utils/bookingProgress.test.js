import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { fileURLToPath, URL } from "node:url";
import { readFileSync } from "node:fs";
import { getBookingActions } from "../api/bookingActions.js";

let vite, Progress, Ticket, Guide, Router;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL("../..", import.meta.url)), server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  ({ default: Progress } = await vite.ssrLoadModule("/src/components/booking/BookingProgress.jsx"));
  ({ TripTicket: Ticket } = await vite.ssrLoadModule("/src/components/booking/CustomerTrip.jsx"));
  ({ default: Guide } = await vite.ssrLoadModule("/src/pages/guest/RentalGuidePage.jsx"));
  ({ MemoryRouter: Router } = await vite.ssrLoadModule("react-router-dom"));
});
after(async () => vite?.close());
const booking = { id: "order-1", pickupBranchId: "dn", returnBranchId: "hn", startAt: "2026-11-01T03:00:00Z", endAt: "2026-11-02T03:00:00Z" };
function render(status, props = {}) { return renderToStaticMarkup(h(Router, null, h(Progress, { booking: { ...booking, status }, ...props }))); }
test("all main and terminal statuses explain actual state without inventing history", () => {
  for (const [status, expected] of Object.entries({ PENDING: "Chờ xác nhận", CONFIRMED: "Đã xác nhận", IN_PROGRESS: "Đang thuê", RETURNED: "Đã trả xe", COMPLETED: "Hoàn tất", CANCELLED: "Đã hủy", REJECTED: "Đã từ chối", EXPIRED: "Hết hạn giữ lịch" })) {
    const html = render(status, { role: "USER" });
    assert.match(html, new RegExp(`Hiện tại: ${expected}`));
    assert.match(html, /<details class="booking-history/);assert.doesNotMatch(html, /<details[^>]* open/);assert.match(html, /<summary>Lịch sử trạng thái<\/summary>/);
    assert.match(html, /Chưa có lịch sử trạng thái từ hệ thống/);assert.doesNotMatch(html, /<li/);
  }
  assert.match(render("NEW_UNKNOWN"), /Trạng thái chưa xác định/);
});
test("staff and admin read about the customer, never as the customer", () => {
  for (const status of ["PENDING", "CONFIRMED", "IN_PROGRESS", "RETURNED", "COMPLETED", "CANCELLED", "REJECTED", "EXPIRED"]) for (const role of ["STAFF", "ADMIN"]) {
    const text = render(status, { role }).replace(/<[^>]+>/g, " ");
    assert.doesNotMatch(text, /Bạn |đến chi nhánh nhận đúng thời gian|báo giá lại|chọn chuyến khác/, `${role} ${status}`);
  }
  assert.match(render("IN_PROGRESS", { role: "STAFF" }), /Khách đang giữ xe/);
  assert.match(render("IN_PROGRESS", { role: "USER" }), /Bạn đang giữ xe/);
});
test("why a booking was refused or cancelled is read without opening the history", () => {
  const event = (previous_status, next_status, reason) => ({ previous_status, next_status, reason, occurred_at: "2026-10-15T03:04:00Z" });
  const outside = (html) => html.replace(/<details[\s\S]*?<\/details>/g, "");
  for (const status of ["REJECTED", "CANCELLED"]) {
    // A later note on the same status (a refund, for one) is not why the booking ended.
    const history = [event(null, "PENDING", "Tạo yêu cầu thuê"), event("PENDING", status, "Xe cần sửa <dài ngày>"), event(status, status, "Đã hoàn tiền")];
    const ticket = renderToStaticMarkup(h(Router, null, h(Ticket, { booking: { ...booking, status, vehicleName: "Xe" }, history })));
    for (const html of [ticket, ...["STAFF", "ADMIN"].map((role) => outside(render(status, { role, history })))]) {
      assert.match(html, /Lý do: Xe cần sửa &lt;dài ngày&gt;/); assert.doesNotMatch(html, /Đã hoàn tiền|Lý do: Tạo/);
    }
    assert.doesNotMatch(outside(render(status, { role: "USER", history, compact: true })), /Lý do:/, "the customer's card above already says it");
  }
  assert.doesNotMatch(outside(render("CONFIRMED", { role: "STAFF", history: [event("PENDING", "CONFIRMED", "Đủ giấy tờ")] })), /Lý do:/);
  assert.doesNotMatch(render("CANCELLED", { role: "USER" }), /Lý do:/);
});
test("history uses actual Vietnamese timestamps/reasons, escaped content and API expiry distinct from recorded pending", () => {
  const html = render("EXPIRED", { history: [{ previous_status: null, next_status: "PENDING", occurred_at: "2026-10-15T03:04:00Z", reason: "<script>bad</script>" }] });
  assert.match(html, /10:04/);assert.match(html, /15\/10\/2026/);
  assert.match(html, /Tạo yêu cầu.*Chờ xác nhận/);assert.match(html, /&lt;script&gt;/);assert.doesNotMatch(html, /<script>/);
  assert.equal((html.match(/<li /g) || []).length, 1);
});
test("document links follow issue stages including contract retained after cancellation", () => {
  assert.doesNotMatch(render("PENDING"), /href="\/user\/bookings\/order-1\/contract"/);
  assert.match(render("CONFIRMED"), /href="\/user\/bookings\/order-1\/contract"/);
  assert.doesNotMatch(render("CONFIRMED"), /href="\/user\/bookings\/order-1\/invoice"/);
  assert.match(render("COMPLETED"), /href="\/user\/bookings\/order-1\/invoice"/);
  assert.match(render("CANCELLED", { history: [{ next_status: "CONFIRMED" }] }), /href="\/user\/bookings\/order-1\/contract"/);
});
test("staff wrong branch and admin get no handover action; user links remain role appropriate", () => {
  const current = { ...booking, status: "CONFIRMED" }, now = Date.parse("2026-11-01T04:00:00Z");
  const actions = getBookingActions(current, { role: "STAFF", assignedBranchIds: new Set(["hn"]), now });
  assert.deepEqual(actions, []);assert.match(render("CONFIRMED", { role: "STAFF", actions }), /Hiện không có thao tác khả dụng/);
  const adminActions = getBookingActions(current, { role: "ADMIN", now });
  assert.deepEqual(adminActions, ["CANCELLED"]);assert.match(render("CONFIRMED", { role: "ADMIN", actions: adminActions }), /Quản trị viên không thực hiện giao hoặc nhận trả xe/);
  assert.doesNotMatch(render("CONFIRMED", { role: "STAFF" }), /href="\/user\/profile"/);
  assert.match(render("CONFIRMED", { role: "USER", actions: [] }), /liên hệ nhân viên chi nhánh nhận/);
  assert.match(render("PENDING", { role: "USER", actions: ["CANCELLED"] }), /Có thể yêu cầu hủy/);
});
test("guide covers actual rental contract, FAQ and valid public entry points", () => {
  const html = renderToStaticMarkup(h(Router, null, h(Guide)));
  for (const text of ["4 ngày thuê", "ngày tiếp theo", "Đơn cũ", "block 24 giờ", "ít nhất 24 giờ", "tối đa 2 giờ", "GPLX bản gốc", "không xác nhận đã thanh toán", "hệ bằng cũ hoặc mới",
    "hai mặt ảnh GPLX", "Có phải đặt cọc không?", "30% tiền thuê", "không phải tiền đảm bảo thiệt hại", "mã QR của đơn", "cho biết đơn của bạn có cần cọc", "Đã xác nhận đơn rồi có dời ngày được không?", "Đang thuê có gia hạn được không?", "Trả xe thiếu xăng hoặc xe bẩn thì tính sao?", "ghi nhận đủ tiền gia hạn"]) assert.ok(html.includes(text), text);
  assert.match(html, /href="\/vehicles"/);assert.match(html, /href="\/media\/vehicles\/licenses.html"/);
  assert.equal((html.match(/<details /g) || []).length, 11);
  // The deposit FAQ repeats the owner-approved knowledge entry K-B07 word for word.
  const knowledge = JSON.parse(readFileSync(fileURLToPath(new URL("../../../backend/src/main/resources/ai/kdrive-knowledge.json", import.meta.url)), "utf8"));
  const approved = knowledge.entries.find(entry => entry.id === "K-B07");
  assert.equal(approved.status, "APPROVED");
  assert.ok(html.includes(approved.answer.replaceAll('"', "&quot;")), "FAQ cọc khớp nguyên văn K-B07");
  // RT-QRREAL2 (03/12/2026): the QR deposit is a real transfer channel, so the guide no longer calls it a trial.
  assert.doesNotMatch(html, /không thu tiền thật|thử nghiệm cọc|cọc thử nghiệm|QR thử nghiệm/);
  assert.doesNotMatch(html, /href="\/staff|href="\/admin/);
});
