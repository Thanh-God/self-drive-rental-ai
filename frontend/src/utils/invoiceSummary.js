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

/** Rent is stored after the long-rental discount. The page shows the full rent and what was taken off as two lines. */
export function invoiceRows(doc) {
  const { percent, amount } = doc.rentalDiscount || {};
  return doc.items.flatMap((item, index) => !percent || index !== doc.items.findIndex((row) => row.name === "Tiền thuê xe") ? [item] : [
    { ...item, amount: item.amount + amount },
    { name: `Giảm thuê dài ngày ${percent}%`, amount, discount: true },
  ]);
}
