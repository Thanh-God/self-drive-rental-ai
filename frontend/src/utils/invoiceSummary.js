// F-02 (P4-M4.5): the invoice shows the total and the issue date the backend stored. Display only — the total is
// never recomputed here from the items, so a missing or unreadable total stays hidden rather than guessed.
export function invoiceSummary(doc) {
  if (!doc || typeof doc !== "object") return { issuedAt: null, total: null };
  const issuedAt = doc.issuedAt ?? doc.issued_at ?? null;
  const raw = doc.total;
  const total =
    typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : null;
  return {
    issuedAt: issuedAt === "" ? null : issuedAt,
    total: Number.isSafeInteger(total) ? total : null,
  };
}

/** Rent is stored as one line after weekend and holiday prices and the long-rental discount. The page shows its days by price and what was taken off. */
export function invoiceRows(doc) {
  const { percent, amount } = doc.rentalDiscount || {};
  const groups = doc.dayPrices?.surcharge ? doc.dayPrices.groups : null;
  return doc.items.flatMap((item, index) => (!percent && !groups) || index !== doc.items.findIndex((row) => row.name === "Tiền thuê xe") ? [item] : [
    ...(groups ? groups.map((group) => ({ name: `${item.name}, ${group.label}`, quantity: group.days, unitPrice: group.dailyPrice, amount: group.amount }))
      : [{ ...item, amount: item.amount + amount }]),
    ...(percent ? [{ name: `Giảm thuê dài ngày ${percent}%`, amount, discount: true }] : []),
  ]);
}
