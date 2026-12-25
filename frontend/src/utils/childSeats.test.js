import assert from "node:assert/strict";
import { test } from "node:test";
import { seatInput, seatRecord, seatsReturned } from "./childSeats.js";

const stock = { childSeats: 1, boosterSeats: 2 };

test("only seats the branch has, on a trip back to the same branch, are asked for", () => {
  assert.deepEqual(seatInput({ seats: 1, boosters: 1 }, stock, false), { childSeats: 1, boosterSeats: 1 });
  assert.deepEqual(seatInput({ seats: 2, boosters: 0 }, stock, false), { childSeats: 1, boosterSeats: 0 });
  assert.deepEqual(seatInput({ seats: 1, boosters: 1 }, stock, true), {}, "one-way");
  assert.deepEqual(seatInput({ seats: 1, boosters: 0 }, undefined, false), {}, "branch not loaded or chosen");
  assert.deepEqual(seatInput({ seats: 0, boosters: 0 }, stock, false), {});
});

test("the return needs a count for every kind that was given, and nothing without seats", () => {
  const booking = { childSeats: { seats: 1, boosters: 0, label: "1 ghế có đai" } };
  assert.match(seatsReturned(booking, { seats: "", boosters: "" }).error, /Ghi số ghế/);
  assert.deepEqual(seatsReturned(booking, { seats: "0", boosters: "" }).payload, { childSeatsReturned: 0, boosterSeatsReturned: 0 });
  assert.deepEqual(seatsReturned({}, { seats: "", boosters: "" }), { error: "", payload: {} });
});

test("records say what was given, what came back and what is missing", () => {
  const given = { kind: "HANDOVER", child_seats: 1, booster_seats: 1 };
  assert.equal(seatRecord(given), "Ghế trẻ em đã giao: 1 ghế có đai, 1 đệm nâng.");
  assert.equal(seatRecord({ kind: "RETURN", child_seats: 1, booster_seats: 0 }, [given]), "Ghế trẻ em nhận lại: 1 ghế có đai, thiếu 1 đệm nâng.");
  assert.equal(seatRecord({ kind: "RETURN", child_seats: 0, booster_seats: 0 }, [given]), "Ghế trẻ em nhận lại: không có, thiếu 1 ghế có đai, 1 đệm nâng.");
  assert.equal(seatRecord({ kind: "RETURN", child_seats: 1, booster_seats: 1 }, [given]), "Ghế trẻ em nhận lại: 1 ghế có đai, 1 đệm nâng, đủ.");
  assert.equal(seatRecord({ kind: "HANDOVER", child_seats: null }), "");
});
