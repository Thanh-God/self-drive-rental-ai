/** PRICE-1: percent off the rent from 7, 14 and 30 days. The server calculates every price; this only explains it or estimates before a quote. */
export const STEPS = [["days7", 7], ["days14", 14], ["days30", 30]];
const NEAR = 2;

const steps = (list) => STEPS.filter(([key]) => list?.[key]).map(([key, days]) => ({ days, percent: list[key] }));

export function discountPercent(list, days) {
  return steps(list).filter((step) => days >= step.days).at(-1)?.percent || 0;
}
/** Rent after the discount; `raised` is what weekend days and holidays add. Rounded the way the server does. */
export function estimateRent(daily, days, list, raised = 0) {
  const full = daily * days + raised;
  return full - Math.floor(full * discountPercent(list, days) / 100);
}
/** "từ 7 ngày giảm 5%, từ 14 ngày giảm 10%", or "" without a list. */
export const discountSummary = (list) => steps(list).map((step) => `từ ${step.days} ngày giảm ${step.percent}%`).join(", ");

/** The next step when the trip is at most two days short of it: how many days more, its percent and the rent for that long. `raisedFor(days)` is what raised days add. */
export function nextDiscount(list, days, daily, raisedFor = () => 0) {
  const now = discountPercent(list, days);
  const step = steps(list).find((item) => item.days > days && item.percent > now);
  if (!days || !step || step.days - days > NEAR) return null;
  return { more: step.days - days, days: step.days, percent: step.percent, rent: estimateRent(daily, step.days, list, raisedFor(step.days)) };
}
/** "" = no discount (null); otherwise a whole percent from 1 to `max`, or undefined when it is not one. */
export function percentInput(text, max = 50) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  return /^\d{1,3}$/.test(value) && Number(value) > 0 && Number(value) <= max ? Number(value) : undefined;
}
