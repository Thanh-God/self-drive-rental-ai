/** PRICE-2: weekend and holiday percents. The server calculates every price; this estimates on the car page and puts prices into words. */
const plusDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

/** What the raised days among `days` days from `start` add, and how many there are. The higher percent wins on a holiday weekend. */
export function raisedDays(daily, start, days, rates, holidays = []) {
  const result = { amount: 0, weekend: 0, holiday: 0 };
  if (!rates || !start) return result;
  const free = new Set(holidays.map((item) => item.date));
  for (let index = 0; index < days; index += 1) {
    const day = plusDays(start, index);
    const onHoliday = free.has(day) ? rates.holiday || 0 : 0;
    const onWeekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) ? rates.weekend || 0 : 0;
    if (!onHoliday && !onWeekend) continue;
    result[onHoliday >= onWeekend ? "holiday" : "weekend"] += 1;
    result.amount += Math.floor(daily * Math.max(onHoliday, onWeekend) / 100);
  }
  return result;
}
/** "2 ngày cuối tuần, 1 ngày lễ", or "" without raised days. */
export const raisedText = ({ weekend, holiday }) => [weekend && `${weekend} ngày cuối tuần`, holiday && `${holiday} ngày lễ`].filter(Boolean).join(", ");

/** "Thứ Bảy, Chủ nhật cộng 10%; ngày lễ cộng 20%", or "" without percents. */
export const ratesText = (rates) => [rates?.weekend && `Thứ Bảy, Chủ nhật cộng ${rates.weekend}%`, rates?.holiday && `ngày lễ cộng ${rates.holiday}%`].filter(Boolean).join("; ");

/** The price lines of a rent: one per group of days, or the single "3 ngày × giá" when no day costs more. */
export function rentRows({ rentalDays, dailyPrice, dayPrices }) {
  return dayPrices?.surcharge ? dayPrices.groups : [{ label: "", days: rentalDays, dailyPrice, amount: rentalDays * dailyPrice }];
}
/** The same in one sentence. */
export const rentFormula = (price, money) =>
  rentRows(price).map((row) => `${row.label ? `${row.label}: ` : ""}${row.days} ngày × ${money(row.dailyPrice)}`).join("; ");
