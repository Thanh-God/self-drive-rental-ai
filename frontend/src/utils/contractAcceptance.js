// Contracts issued with these terms take effect when the customer presses "Đồng ý"; the backend refuses the handover until
// then. L8 terms (12/11/2026) stay listed: contracts issued with them still wait. Older contracts do not need it.
export const CONTRACT_ACCEPTANCE_VERSIONS = ["contract-2026-11-12-v2", "contract-2026-12-25"];

/** Reads GET /bookings/{id}/contract (a list with at most one row). */
export function contractAcceptance(data) {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { issued: false, required: false, acceptedAt: null, revision: null };
  // NV5c: a contract reissued after a car swap carries its revision; acceptance names the one the page shows.
  return { issued: true, required: CONTRACT_ACCEPTANCE_VERSIONS.includes(row.terms_version), acceptedAt: row.accepted_at ?? null, revision: row.revision ?? null };
}

export function handoverBlockedByContract(acceptance) {
  return Boolean(acceptance?.required && !acceptance.acceptedAt);
}
