import { useState } from "react";
import apiClient from "../../api/client";
import { getErrorMessage } from "../../utils/roles";

/** CHILD-1: how many child seats this branch owns. `version` is the newest version of the branch the page knows. */
export default function BranchSeatsEditor({ branch, version, onSaved }) {
  const [seats, setSeats] = useState(String(branch.childSeats ?? 0));
  const [boosters, setBoosters] = useState(String(branch.boosterSeats ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await apiClient.put(`/admin/branches/${encodeURIComponent(branch.id)}/child-seats`, { childSeats: Number(seats), boosterSeats: Number(boosters), expectedVersion: version });
      onSaved?.();
    } catch (failure) {
      setError(getErrorMessage(failure, "Chưa lưu được số ghế trẻ em."));
    } finally {
      setBusy(false);
    }
  }
  const field = (label, value, setter) => (
    <label className="field">{label}<input type="number" min="0" max="99" step="1" required value={value} disabled={busy} onChange={(event) => setter(event.target.value)} /></label>
  );
  return (
    <form className="space-y-2" aria-label={`Ghế trẻ em ${branch.name}`} onSubmit={submit}>
      <div className="branch-coordinates">
        {field("Ghế có đai", seats, setSeats)}
        {field("Đệm nâng", boosters, setBoosters)}
        <button type="submit" className="btn-secondary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu số ghế"}</button>
      </div>
      <p className="text-xs text-slate-500">Tổng số ghế trẻ em của chi nhánh. Giảm số này không hủy ghế khách đã đặt.</p>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </form>
  );
}
