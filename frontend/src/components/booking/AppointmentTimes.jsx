import { useRef, useState } from "react";
import apiClient from "../../api/client";
import { Field, Notice } from "../common/PageKit";
import { NO_APPOINTMENT, SLOTS, canChangeAppointment } from "../../utils/appointment";
import { getErrorMessage } from "../../utils/roles";

/** One half-hour slot. `slots` leaves out hours that have passed. */
export function SlotField({ label, value, slots = SLOTS, onChange, ...props }) {
  return (
    <Field label={label}>
      <select value={slots.includes(value) ? value : ""} onChange={(event) => onChange(event.target.value)} {...props}>
        <option value="">{slots.length ? "Chọn giờ" : "Hết khung giờ hôm nay"}</option>
        {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
      </select>
    </Field>
  );
}

/** RENT-3: before the pickup day the customer may move the hours they agreed to come; dates and money stay the same. */
export default function AppointmentTimes({ booking, role, now = null, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [pickup, setPickup] = useState(booking?.pickupTime || "");
  const [dropoff, setDropoff] = useState(booking?.returnTime || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  if (!canChangeAppointment(booking, role, now)) return null;
  async function save(event) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await apiClient.post(`/bookings/${encodeURIComponent(booking.id)}/appointment`, { version: booking.version, pickupTime: pickup, returnTime: dropoff });
      onSaved?.();
      setEditing(false);
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Chưa đổi được giờ hẹn. Vui lòng tải lại đơn."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="panel space-y-3" aria-label="Giờ hẹn">
      <h2 className="text-lg font-semibold">Giờ hẹn</h2>
      <p>Nhận xe: <strong>{booking.pickupTime || NO_APPOINTMENT}</strong>. Trả xe: <strong>{booking.returnTime || NO_APPOINTMENT}</strong>.</p>
      <p className="text-sm text-muted">Đây là giờ dự kiến để chi nhánh chuẩn bị xe. Đổi giờ không làm thay đổi ngày thuê và tiền thuê. Bạn đổi được đến hết ngày trước ngày nhận xe.</p>
      {editing ? (
        <form className="space-y-3" aria-label="Đổi giờ hẹn" onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            <SlotField label="Giờ nhận xe" value={pickup} onChange={setPickup} required disabled={busy} />
            <SlotField label="Giờ trả xe" value={dropoff} onChange={setDropoff} required disabled={busy} />
          </div>
          <div className="flex flex-wrap gap-3">
            <button className="btn" disabled={busy}>{busy ? "Đang lưu..." : "Lưu giờ hẹn"}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(false); setError(""); setPickup(booking.pickupTime || ""); setDropoff(booking.returnTime || ""); }}>Bỏ thay đổi</button>
          </div>
        </form>
      ) : <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>{booking.pickupTime || booking.returnTime ? "Đổi giờ hẹn" : "Chọn giờ hẹn"}</button>}
      {error ? <Notice error>{error}</Notice> : null}
    </section>
  );
}
