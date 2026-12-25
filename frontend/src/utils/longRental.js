/** PRICE-1: percent off the rent from 7, 14 and 30 days. The server calculates every price; this only explains it or estimates before a quote. */
export const STEPS = [["days7", 7], ["days14", 14], ["days30", 30]];
const NEAR = 2;

const steps = (list) => STEPS.filter(([key]) => list?.[key]).map(([key, days]) => ({ days, percent: list[key] }));

export function discountPercent(list, days) {
  return steps(list).filter((step) => days >= step.days).at(-1)?.percent || 0;
}
/** Rent after the discount, rounded the way the server does. */
export function estimateRent(daily, days, list) {
  const full = daily * days;
  return full - Math.floor(full * discountPercent(list, days) / 100);
}
/** "từ 7 ngày giảm 5%, từ 14 ngày giảm 10%", or "" without a list. */
export const discountSummary = (list) => steps(list).map((step) => `từ ${step.days} ngày giảm ${step.percent}%`).join(", ");

/** The next step when the trip is at most two days short of it: how many days more, its percent and the rent for that long. */
export function nextDiscount(list, days, daily) {
  const now = discountPercent(list, days);
  const step = steps(list).find((item) => item.days > days && item.percent > now);
  if (!days || !step || step.days - days > NEAR) return null;
  return { more: step.days - days, days: step.days, percent: step.percent, rent: estimateRent(daily, step.days, list) };
}
/** "" = no discount (null); otherwise a whole percent from 1 to 50, or undefined when it is not one. */
export function percentInput(text) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  return /^\d{1,2}$/.test(value) && Number(value) > 0 && Number(value) <= 50 ? Number(value) : undefined;
}
