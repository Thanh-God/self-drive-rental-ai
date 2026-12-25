/** CHILD-1: free child seats. The server decides what is free and how many came back; these are the shared wordings. */
export const MAX_CHILD_SEATS = 2;
export const NO_SEATS = { seats: 0, boosters: 0 };
export const NOT_COUNTED = { seats: "", boosters: "" };
export const KINDS = [
  { key: "seats", stockKey: "childSeats", name: "ghế có đai", field: "Ghế có đai, cho trẻ nhỏ", back: "Số ghế có đai nhận lại" },
  { key: "boosters", stockKey: "boosterSeats", name: "đệm nâng", field: "Đệm nâng, cho trẻ lớn hơn", back: "Số đệm nâng nhận lại" },
];

/** What the quote and the booking send: nothing at all without seats. A choice the branch or route no longer allows does not count. */
export function seatInput(value, stock, oneWay) {
  const childSeats = oneWay ? 0 : Math.min(value.seats, stock?.childSeats || 0);
  const boosterSeats = oneWay ? 0 : Math.min(value.boosters, stock?.boosterSeats || 0);
  return childSeats + boosterSeats ? { childSeats, boosterSeats } : {};
}

/** Fields of the return action, or an error while a count is missing. A booking without seats sends nothing. */
export function seatsReturned(booking, value) {
  const given = booking?.childSeats;
  if (!given) return { error: "", payload: {} };
  const count = (key) => (given[key] === 0 ? 0 : value[key] === "" ? null : Number(value[key]));
  const childSeatsReturned = count("seats"), boosterSeatsReturned = count("boosters");
  if (childSeatsReturned === null || boosterSeatsReturned === null) return { error: "Ghi số ghế trẻ em nhận lại.", payload: null };
  return { error: "", payload: { childSeatsReturned, boosterSeatsReturned } };
}

/** "Ghế trẻ em đã giao: …" or "Ghế trẻ em nhận lại: …, thiếu …" for one handover or return record; "" without seats. */
export function seatRecord(record, records = []) {
  if (record?.child_seats == null) return "";
  const text = (seats, boosters) => [seats ? `${seats} ghế có đai` : "", boosters ? `${boosters} đệm nâng` : ""].filter(Boolean).join(", ");
  const seats = Number(record.child_seats), boosters = Number(record.booster_seats);
  if (record.kind === "HANDOVER") return `Ghế trẻ em đã giao: ${text(seats, boosters)}.`;
  const given = records.find((item) => item.kind === "HANDOVER");
  const missing = given?.child_seats == null ? "" : text(Number(given.child_seats) - seats, Number(given.booster_seats) - boosters);
  return `Ghế trẻ em nhận lại: ${text(seats, boosters) || "không có"}${missing ? `, thiếu ${missing}` : ", đủ"}.`;
}
