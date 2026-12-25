/** RENT-5: surcharges at return. Prices are the ones saved with the booking; an item without a price is not charged. */
export const PRICE_FIELDS = [
  ["fuelStepVnd", "Thiếu mỗi vạch nhiên liệu/pin"],
  ["cleaningVnd", "Vệ sinh xe bẩn nặng"],
  ["odorVnd", "Khử mùi"],
];
const KINDS = { FUEL: "Thiếu nhiên liệu/pin", CLEANING: "Vệ sinh xe bẩn nặng", ODOR: "Khử mùi" };
export const surchargeLabel = (item) => KINDS[item?.surcharge?.kind] || "Phụ phí";
export const priceList = (booking) => booking?.returnPolicy?.terms?.surcharges || null;
export const surchargesOf = (booking) => (booking?.returnAssessment?.otherPenalties || []).filter((item) => item.surcharge);

/** Steps missing against the handover reading, with their price; null when nothing would be charged. */
export function missingFuel(rates, before, after) {
  const steps = Number(before) - Number(after);
  if (!rates?.fuelStepVnd || before == null || after === "" || after == null || !(steps > 0)) return null;
  return { steps, unit: rates.fuelStepVnd, amount: steps * rates.fuelStepVnd };
}

/** "" = not charged (null); otherwise a whole amount from 1 to 10.000.000, or undefined when it is not one. */
export function priceInput(text) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  return /^\d{1,8}$/.test(value) && Number(value) > 0 && Number(value) <= 10_000_000 ? Number(value) : undefined;
}
