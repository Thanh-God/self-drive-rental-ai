import assert from "node:assert/strict";
import { test } from "node:test";
import { raisedDays, raisedText, ratesText, rentFormula, rentRows } from "./dayRates.js";
import { estimateRent, nextDiscount } from "./longRental.js";
import { invoiceRows } from "./invoiceSummary.js";

const rates = { weekend: 10, holiday: 20 }, list = { days7: 5 };
const tet = ["04", "05", "06", "07", "08", "09", "10"].map((day) => ({ date: `2027-02-${day}`, name: "Tết Nguyên đán" }));
const groups = [{ label: "Ngày thường", days: 5, dailyPrice: 650000, amount: 3250000 }, { label: "Cuối tuần +10%", days: 2, dailyPrice: 715000, amount: 1430000 }];
const vnd = (value) => `${value}đ`;

test("the estimate pays Friday, Saturday and Sunday for Friday to Monday and nothing extra without percents", () => {
  assert.deepEqual(raisedDays(650000, "2026-10-30", 3, rates), { amount: 130000, weekend: 2, holiday: 0 });
  assert.equal(raisedDays(650000, "2026-10-30", 1, rates).amount, 0); // Saturday is the return day
  assert.equal(raisedDays(333333, "2026-10-30", 3, rates).amount, 66666); // rounded down per day, like the server
  assert.equal(raisedDays(650000, "2026-12-31", 3, rates, [{ date: "2027-01-01" }]).amount, 195000); // across the year end
  for (const none of [undefined, {}]) assert.equal(raisedDays(650000, "2026-10-30", 3, none).amount, 0);
  assert.equal(raisedDays(650000, "", 1, rates).amount, 0);
});
test("on a holiday weekend the higher percent counts once, and the long discount comes after", () => {
  const raised = raisedDays(650000, "2027-02-03", 13, rates, tet);
  assert.deepEqual([raised.weekend, raised.holiday], [2, 7]);
  assert.equal(estimateRent(650000, 13, list, raised.amount), 9015500); // the amount of WeekendHolidayPriceHttpTest
  assert.deepEqual([raisedDays(100, "2027-02-04", 7, { weekend: 30, holiday: 20 }, tet)].map((r) => [r.weekend, r.holiday, r.amount]), [[2, 5, 160]]);
  assert.equal(raisedText(raised), "2 ngày cuối tuần, 7 ngày lễ");
  assert.equal(raisedText({ weekend: 0, holiday: 0 }), "");
});
test("the hint for one more day counts the raised days of the longer trip", () => {
  const raisedFor = (days) => raisedDays(650000, "2026-10-26", days, rates).amount;
  assert.deepEqual(nextDiscount(list, 6, 650000, raisedFor), { more: 1, days: 7, percent: 5, rent: 4446000 });
});
test("prices read as one line without raised days and one line per price with them", () => {
  const plain = { rentalDays: 3, dailyPrice: 650000 };
  assert.deepEqual(rentRows(plain), [{ label: "", days: 3, dailyPrice: 650000, amount: 1950000 }]);
  assert.equal(rentFormula({ ...plain, dayPrices: { surcharge: 0, groups: [{ label: "Ngày thường", days: 3 }] } }, vnd), "3 ngày × 650000đ");
  assert.equal(rentFormula({ rentalDays: 7, dailyPrice: 650000, dayPrices: { surcharge: 130000, groups } }, vnd), "Ngày thường: 5 ngày × 650000đ; Cuối tuần +10%: 2 ngày × 715000đ");
  assert.deepEqual([rates, { holiday: 20 }, {}, null].map(ratesText), ["Thứ Bảy, Chủ nhật cộng 10%; ngày lễ cộng 20%", "ngày lễ cộng 20%", "", ""]);
});
test("the invoice lists the days by price and still adds up to the stored rent", () => {
  const items = [{ name: "Tiền thuê xe", quantity: 7, unitPrice: 650000, amount: 4446000 }, { name: "Phí tuyến nhận/trả", quantity: 1, unitPrice: 0, amount: 0 }];
  const rows = invoiceRows({ items, rentalDiscount: { percent: 5, amount: 234000 }, dayPrices: { surcharge: 130000, groups } });
  assert.deepEqual(rows.map((row) => row.name), ["Tiền thuê xe, Ngày thường", "Tiền thuê xe, Cuối tuần +10%", "Giảm thuê dài ngày 5%", "Phí tuyến nhận/trả"]);
  assert.equal(rows.reduce((sum, row) => sum + (row.discount ? -row.amount : row.amount), 0), 4446000);
  assert.equal(invoiceRows({ items, dayPrices: { surcharge: 130000, groups } }).length, 3);
});
