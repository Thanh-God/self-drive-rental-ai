import assert from "node:assert/strict";
import { test } from "node:test";
import { discountPercent, discountSummary, estimateRent, nextDiscount, percentInput } from "./longRental.js";
import { invoiceRows } from "./invoiceSummary.js";

const list = { days7: 5, days14: 10, days30: 15 };

test("the longest step reached decides the percent; a missing step falls back to the one before", () => {
  assert.deepEqual([1, 6, 7, 13, 14, 29, 30, 90].map((days) => discountPercent(list, days)), [0, 0, 5, 5, 10, 10, 15, 15]);
  assert.equal(discountPercent({ days7: 5 }, 40), 5);
  assert.equal(discountPercent(undefined, 40), 0);
  assert.equal(estimateRent(650000, 7, list), 4322500);
  assert.equal(estimateRent(333333, 7, list), 2216665); // the server rounds the discount down
  assert.equal(estimateRent(650000, 7, null), 4550000);
});
test("the hint appears only one or two days before a better step", () => {
  assert.equal(nextDiscount(list, 4, 650000), null);
  assert.deepEqual(nextDiscount(list, 5, 650000), { more: 2, days: 7, percent: 5, rent: 4322500 });
  assert.deepEqual(nextDiscount(list, 29, 650000), { more: 1, days: 30, percent: 15, rent: 16575000 });
  for (const days of [0, 7, 30, 31]) assert.equal(nextDiscount(list, days, 650000), null);
  assert.equal(nextDiscount({ days7: 5, days14: 5 }, 13, 650000), null); // the same percent is no reason to stay longer
});
test("the list reads as words, and only whole percents from 1 to 50 are accepted", () => {
  assert.equal(discountSummary({ days7: 5, days30: 15 }), "từ 7 ngày giảm 5%, từ 30 ngày giảm 15%");
  assert.equal(discountSummary(null), "");
  assert.deepEqual(["", " ", "5", "50", "0", "51", "1.5", "-1", "abc"].map((text) => percentInput(text)), [null, null, 5, 50, undefined, undefined, undefined, undefined, undefined]);
});
test("the invoice shows the full rent and the discount as two lines that add up to the stored amount", () => {
  const items = [{ name: "Tiền thuê xe", quantity: 7, unitPrice: 650000, amount: 4322500 }, { name: "Phí tuyến nhận/trả", quantity: 1, unitPrice: 0, amount: 0 }];
  const rows = invoiceRows({ items, rentalDiscount: { percent: 5, amount: 227500 } });
  assert.deepEqual(rows.map((row) => [row.name, row.amount, Boolean(row.discount)]), [["Tiền thuê xe", 4550000, false], ["Giảm thuê dài ngày 5%", 227500, true], ["Phí tuyến nhận/trả", 0, false]]);
  assert.deepEqual(invoiceRows({ items }), items);
});
