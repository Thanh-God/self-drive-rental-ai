import { useRef, useState } from "react";
import apiClient from "../../api/client";
import DateField from "../common/DateField";
import { Field, Notice, money } from "../common/PageKit";
import { displayCalendarDate } from "../../utils/calendarDate";
import { vietnamDay } from "../../utils/bookingQueue";
import { rentFormula } from "../../utils/dayRates";
import { getErrorMessage } from "../../utils/roles";

const DAY = 86400000;
export const MAX_RESCHEDULES = 2;
const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

/** RENT-4: when the customer may move the dates on their own. The backend checks again, with the rest of the rules. */
export const canReschedule = (booking, role, now) => role === "USER" && now != null && booking?.status === "CONFIRMED"
  && booking.policyVersion === "calendar-2026-10-17" && Date.parse(booking.startAt) - now >= DAY
  && booking.rentalBalance?.status !== "RECORDED" && booking.vehicleSwap?.status !== "PROPOSED"
  && (booking.reschedules?.length || 0) < MAX_RESCHEDULES;

/** The rent is no longer the one from the day of booking once the dates have moved. */
export function totalLabel(booking) {
  if (booking?.extension?.paidTotal) return "Tổng tiền (gồm gia hạn)";
  return booking?.reschedules?.length ? "Tổng tiền sau khi dời ngày" : "Tổng tiền lúc đặt";
}

export default function BookingReschedule({ booking, role, now = null, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [pickup, setPickup] = useState(() => vietnamDay(booking?.startAt));
  const [back, setBack] = useState(() => vietnamDay(booking?.endAt));
  const [quote, setQuote] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  if (!canReschedule(booking, role, now)) return null;
  const url = `/bookings/${encodeURIComponent(booking.id)}/reschedule`;
  const left = MAX_RESCHEDULES - (booking.reschedules?.length || 0);
  const same = pickup === vietnamDay(booking.startAt) && back === vietnamDay(booking.endAt);
  function change(set, value) {
    set(value);
    setQuote(null);
    setAgreed(false);
    setError("");
  }
  async function run(name, call, done) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(name);
    setError("");
    try {
      done((await call()).data);
    } catch (requestError) {
      setQuote(null);
      setAgreed(false);
      setError(getErrorMessage(requestError, "Chưa thực hiện được. Vui lòng tải lại đơn để kiểm tra."));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }
  const locked = Boolean(busy);
  return (
    <section className="panel space-y-3" aria-label="Dời ngày thuê">
      <h2 className="text-lg font-semibold">Dời ngày thuê</h2>
      <p className="text-sm text-muted">Bạn tự dời được khi còn ít nhất 24 giờ trước ngày nhận xe, còn {left} lần. Xe, chi nhánh, giá ngày và tiền cọc giữ nguyên.</p>
      {editing ? (
        <>
          <form className="space-y-3" aria-label="Chọn ngày thuê mới" onSubmit={(event) => {
            event.preventDefault();
            run("quote", () => apiClient.get(`${url}/quote`, { params: { pickupDate: pickup, returnDate: back } }), setQuote);
          }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ngày nhận mới"><DateField aria-label="Ngày nhận mới" value={pickup} min={vietnamDay(now)} required disabled={locked} onChange={(value) => change(setPickup, value)} /></Field>
              <Field label="Ngày trả mới"><DateField aria-label="Ngày trả mới" value={back} min={pickup ? nextDay(pickup) : undefined} required disabled={locked} onChange={(value) => change(setBack, value)} /></Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <button className={quote ? "btn-secondary" : "btn"} disabled={locked || !pickup || !back || same}>{busy === "quote" ? "Đang kiểm tra..." : "Xem giá mới"}</button>
              <button type="button" className="btn-secondary" disabled={locked} onClick={() => { setEditing(false); change(setPickup, vietnamDay(booking.startAt)); setBack(vietnamDay(booking.endAt)); }}>Giữ ngày cũ</button>
            </div>
          </form>
          {quote?.problem ? <Notice error>Chưa dời được sang ngày này: {quote.problem}</Notice> : null}
          {quote && !quote.problem ? (
            <div className="space-y-3 border-t pt-3">
              <dl className="receipt" aria-label="So sánh ngày và tiền">
                <div><dt>Ngày cũ</dt><dd>{displayCalendarDate(quote.currentPickupDate)} đến {displayCalendarDate(quote.currentReturnDate)}</dd></div>
                <div><dt>Ngày mới</dt><dd>{displayCalendarDate(quote.pickupDate)} đến {displayCalendarDate(quote.returnDate)}</dd></div>
                <div><dt>Tổng tiền cũ</dt><dd>{money(quote.currentTotal)}</dd></div>
                <div><dt>Tổng tiền mới ({rentFormula(quote, money)}{quote.discountPercent ? `, giảm ${quote.discountPercent}%` : ""}{booking.oneWayFee ? ` + phí tuyến ${money(booking.oneWayFee)}` : ""})</dt><dd>{money(quote.total)}</dd></div>
                {quote.depositAmount ? <div><dt>Tiền cọc đã đóng</dt><dd>{money(quote.depositAmount)}</dd></div> : null}
                <div className="receipt-total"><dt>Còn trả khi nhận xe</dt><dd>{money(quote.remaining)}</dd></div>
              </dl>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={agreed} disabled={locked} onChange={(event) => setAgreed(event.target.checked)} />
                <span>Tôi đồng ý thuê từ {displayCalendarDate(quote.pickupDate)} đến {displayCalendarDate(quote.returnDate)} với tổng tiền {money(quote.total)}. Hợp đồng được phát hành lại theo ngày và số tiền này, bản cũ vẫn được lưu.</span>
              </label>
              <button type="button" className="btn" disabled={!agreed || locked} onClick={() => run("apply", () => apiClient.post(url, {
                version: booking.version, pickupDate: quote.pickupDate, returnDate: quote.returnDate, expectedTotal: quote.total, accepted: true,
              }), () => onSaved?.())}>{busy === "apply" ? "Đang dời ngày..." : "Xác nhận dời ngày"}</button>
            </div>
          ) : null}
        </>
      ) : <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>Dời ngày thuê</button>}
      {error ? <Notice error>{error}</Notice> : null}
    </section>
  );
}
