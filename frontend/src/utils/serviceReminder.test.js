import test from "node:test";
import assert from "node:assert/strict";
import { currentText, dueText, knownKm, parseKm, serviceGroups } from "./serviceReminder.js";

test("both limits are said, past or still ahead", () => {
  assert.equal(dueText({ kmLeft: -600, daysLeft: 115, dueKm: 15000, dueOn: "2027-04-20" }), "quá 600 km (mốc 15.000 km); còn 115 ngày (mốc 20/04/2027)");
  assert.equal(dueText({ kmLeft: 1200, daysLeft: -3, dueKm: 15000, dueOn: "2026-12-23" }), "còn 1.200 km (mốc 15.000 km); quá 3 ngày (mốc 23/12/2026)");
  assert.match(dueText({ kmLeft: 0, daysLeft: 0, dueKm: 15000, dueOn: "2026-12-26" }), /còn 0 km .*; hết hạn hôm nay/);
});

test("the known distance is the higher of the last record and the last service", () => {
  assert.equal(knownKm({ currentKm: 15600, lastKm: 10000 }), 15600);
  assert.equal(knownKm({ currentKm: 9000, lastKm: 10000 }), 10000);
  assert.equal(knownKm({ currentKm: null, lastKm: null }), 0);
  assert.match(currentText({ currentKm: null }), /Chưa có số km/);
  assert.match(currentText({ currentKm: 0 }), /0 km/);
});

test("overdue cars come first and cars out of use are left out", () => {
  const row = (id, state, status = "ACTIVE") => ({ id, status, due: { state } });
  const groups = serviceGroups([row("a", "DUE_SOON"), row("b", "OVERDUE", "MAINTENANCE"), row("c", "MISSING"), row("d", "OK"), row("e", "OVERDUE", "INACTIVE")]);
  assert.deepEqual(Object.values(groups).map((list) => list.map((item) => item.id)), [["b", "a"], ["c"], ["d"]]);
  assert.deepEqual(serviceGroups(null), { due: [], missing: [], ok: [] });
});

test("distances are typed with or without separators", () => {
  assert.deepEqual(["15600", "15.600", " 15 600 ", "0"].map((text) => parseKm(text)), [15600, 15600, 15600, 0]);
  assert.equal(parseKm(" "), null);
  for (const wrong of ["-1", "abc", "15,5", "123456789"]) assert.ok(Number.isNaN(parseKm(wrong)), wrong);
});
