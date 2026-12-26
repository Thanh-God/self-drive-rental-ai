import { vietnamDay } from "./bookingQueue.js";

// MAINT-1: wording of the periodic service reminder. The server decides the state; this file only says it.
const number = (value) => Number(value).toLocaleString("vi-VN");
export const formatKm = (value) => `${number(value)} km`;
// A calendar day (yyyy-MM-dd) has no time zone.
export const formatDay = (value) => value.split("-").reverse().join("/");

export const vietnamToday = () => vietnamDay(new Date());

export const SERVICE_STATE_LABELS = { OVERDUE: "Quá hạn bảo dưỡng", DUE_SOON: "Sắp đến hạn bảo dưỡng", OK: "Còn hạn", MISSING: "Chưa có thông tin" };

/** "quá 600 km; còn 115 ngày (đến 20/04/2027)" */
export function dueText({ kmLeft, daysLeft, dueKm, dueOn }) {
  const distance = kmLeft < 0 ? `quá ${formatKm(-kmLeft)}` : `còn ${formatKm(kmLeft)}`;
  const days = daysLeft < 0 ? `quá ${number(-daysLeft)} ngày` : daysLeft === 0 ? "hết hạn hôm nay" : `còn ${number(daysLeft)} ngày`;
  return `${distance} (mốc ${formatKm(dueKm)}); ${days} (mốc ${formatDay(dueOn)})`;
}
export const intervalText = ({ everyKm, everyMonths }) => `${formatKm(everyKm)} hoặc ${everyMonths} tháng, tới mốc nào trước`;
export const currentText = ({ currentKm }) => currentKm == null ? "Chưa có số km từ biên bản giao, nhận xe" : `Số km ở biên bản gần nhất: ${formatKm(currentKm)}`;
/** The lowest distance a new service may be recorded at. */
export const knownKm = ({ currentKm, lastKm }) => Math.max(currentKm ?? 0, lastKm ?? 0);

/** Cars out of use need no reminder. Overdue first, then the ones that come due next. */
export function serviceGroups(rows) {
  const cars = (Array.isArray(rows) ? rows : []).filter((row) => row.status !== "INACTIVE");
  const pick = (...states) => cars.filter((row) => states.includes(row.due.state));
  return { due: [...pick("OVERDUE"), ...pick("DUE_SOON")], missing: pick("MISSING"), ok: pick("OK") };
}

/** Whole number typed by hand; dots and spaces between thousands are accepted. Null when blank, NaN when wrong. */
export function parseKm(text) {
  const plain = String(text ?? "").replace(/[.\s]/g, "");
  if (!plain) return null;
  return /^\d{1,8}$/.test(plain) ? Number(plain) : NaN;
}
