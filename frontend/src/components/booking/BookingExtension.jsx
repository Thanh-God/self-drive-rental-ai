import { useRef, useState } from "react";
import apiClient from "../../api/client";
import DateField from "../common/DateField";
import { Field, Notice, dateTime, money } from "../common/PageKit";
import { displayCalendarDate } from "../../utils/calendarDate";
import { vietnamDay } from "../../utils/bookingQueue";
import { rentFormula } from "../../utils/dayRates";
import { getErrorMessage } from "../../utils/roles";

/**
 * NV8: while the customer has the car, they may ask to keep it longer. Staff of the return branch approves, then records
 * the money; only that record moves the return day. Every amount and rule comes from the backend.
 */
const STATUS = {
  REQUESTED: "Chờ chi nhánh trả duyệt",
  APPROVED: "Đã duyệt, chờ thanh toán",
  APPLIED: "Đã gia hạn",
  REJECTED: "Chi nhánh không duyệt",
  WITHDRAWN: "Khách đã rút yêu cầu",
  EXPIRED: "Yêu cầu đã hết hạn",
};
const OPEN = ["REQUESTED", "APPROVED"];
const path = (id) => `/bookings/${encodeURIComponent(id)}/extension`;
const nextDay = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** One write at a time; the page reloads after success so the next step always uses the new booking version. */
function useAction(onSaved) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function run(name, call, done) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(name);
    setError("");
    try {
      const response = await call();
      (done || onSaved)?.(response?.data);
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Chưa thực hiện được. Vui lòng tải lại đơn để kiểm tra."));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }
  return { busy, error, run };
}

function RequestFacts({ request }) {
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-500">Ngày trả</dt><dd>{displayCalendarDate(request.previousReturnDate)} → <strong>{displayCalendarDate(request.newReturnDate)}</strong></dd></div>
      <div><dt className="text-slate-500">Tiền gia hạn</dt><dd>{rentFormula({ ...request, rentalDays: request.extraDays }, money)}{request.discountPercent ? `, giảm ${request.discountPercent}%` : ""} = <strong>{money(request.amount)}</strong></dd></div>
      <div><dt className="text-slate-500">Gửi lúc</dt><dd>{dateTime(request.requestedAt)}</dd></div>
      {request.status === "APPROVED" ? <div><dt className="text-slate-500">Thanh toán trước</dt><dd>{dateTime(request.payBy)}</dd></div> : null}
      {request.closeReason ? <div className="sm:col-span-2"><dt className="text-slate-500">Lý do</dt><dd>{request.closeReason}</dd></div> : null}
    </dl>
  );
}

function CustomerForm({ booking, onSaved }) {
  const current = vietnamDay(booking.endAt);
  const [date, setDate] = useState("");
  const [quote, setQuote] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const { busy, error, run } = useAction(onSaved);
  function change(value) {
    setDate(value);
    setQuote(null);
    setAgreed(false);
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">Bạn cần giữ xe thêm? Gửi yêu cầu trước khi hết ngày trả {displayCalendarDate(current)}. Các ngày thêm tính theo giá ngày{booking.dayPrices ? ", mức cộng cuối tuần, ngày lễ" : ""}{booking.longRental?.percent ? " và mức giảm" : ""} đã chốt trong đơn, không tính phạt trả muộn.</p>
      <form className="flex flex-wrap items-end gap-3" aria-label="Xem giá gia hạn" onSubmit={(event) => {
        event.preventDefault();
        if (date) run("quote", () => apiClient.get(`${path(booking.id)}/quote`, { params: { returnDate: date } }), setQuote);
      }}>
        <Field label="Ngày trả mới"><DateField aria-label="Ngày trả mới" value={date} min={nextDay(current)} required onChange={change} /></Field>
        <button className="btn-secondary" disabled={!date || Boolean(busy)}>{busy === "quote" ? "Đang kiểm tra..." : "Xem giá gia hạn"}</button>
      </form>
      {quote?.problem ? <Notice error>Chưa gia hạn được đến ngày này: {quote.problem}</Notice> : null}
      {quote && !quote.problem ? (
        <div className="space-y-3 border-t pt-3">
          <p>Thêm {quote.dayPrices?.surcharge ? `${quote.extraDays} ngày. ` : ""}{rentFormula({ ...quote, rentalDays: quote.extraDays }, money)}{quote.discountPercent ? `, giảm ${quote.discountPercent}% như đơn` : ""} = <strong>{money(quote.amount)}</strong>. Tổng tiền thuê mới: {money(quote.newTotal)}.</p>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>Tôi đồng ý trả xe ngày {displayCalendarDate(quote.newReturnDate)} với tiền gia hạn {money(quote.amount)}. Ngày trả chỉ đổi khi chi nhánh trả đã duyệt và ghi nhận đủ tiền; khi đó hợp đồng được phát hành lại theo nội dung này. Trả sớm hơn không được giảm tiền.</span>
          </label>
          <button type="button" className="btn" disabled={!agreed || Boolean(busy)} onClick={() => run("request", () => apiClient.post(path(booking.id), {
            version: booking.version, returnDate: quote.newReturnDate, expectedAmount: quote.amount, accepted: true,
          }))}>{busy === "request" ? "Đang gửi..." : "Gửi yêu cầu gia hạn"}</button>
        </div>
      ) : null}
      {error ? <Notice error>{error}</Notice> : null}
    </div>
  );
}

function CustomerOpenRequest({ booking, request, onSaved }) {
  const { busy, error, run } = useAction(onSaved);
  return (
    <div className="space-y-3">
      <p className="text-sm">{request.status === "APPROVED"
        ? `Liên hệ chi nhánh trả ${booking.returnName || ""} để thanh toán trước hạn. Ngày trả của bạn vẫn là ${displayCalendarDate(request.previousReturnDate)} cho đến khi chi nhánh ghi nhận tiền.`
        : `Chi nhánh trả sẽ kiểm tra lịch xe. Ngày trả của bạn vẫn là ${displayCalendarDate(request.previousReturnDate)}.`}</p>
      <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => run("withdraw", () => apiClient.post(`${path(booking.id)}/${encodeURIComponent(request.id)}/withdraw`, { version: booking.version }))}>{busy ? "Đang rút..." : "Rút yêu cầu"}</button>
      {error ? <Notice error>{error}</Notice> : null}
    </div>
  );
}

function StaffActions({ booking, request, onSaved }) {
  const { busy, error, run } = useAction(onSaved);
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState("");
  const send = (verb, body) => run(verb, () => apiClient.post(`${path(booking.id)}/${encodeURIComponent(request.id)}/${verb}`, { version: booking.version, ...body }));
  return (
    <div className="space-y-4">
      {request.status === "REQUESTED" ? (
        <div className="space-y-2">
          <p className="text-sm">Duyệt sẽ giữ lịch xe cho các ngày thêm trong lúc chờ khách thanh toán (tối đa 24 giờ, không quá ngày trả hiện tại). Ngày trả chưa đổi.</p>
          <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => send("approve", {})}>{busy === "approve" ? "Đang duyệt..." : "Duyệt gia hạn"}</button>
        </div>
      ) : (
        <form className="space-y-3" aria-label="Ghi nhận tiền gia hạn" onSubmit={(event) => {
          event.preventDefault();
          send("payment", { amountVnd: request.amount, method, reference: reference.trim() || null, confirmed: checked });
        }}>
          <p className="text-sm">Ghi nhận đúng {money(request.amount)} một lần. Ngày trả, tổng tiền và hợp đồng đổi ngay sau bước này và không hoàn tác được trên hệ thống.</p>
          <Field label="Phương thức thu tiền gia hạn">
            <select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="CASH">Tiền mặt</option>
              <option value="BANK_TRANSFER">Chuyển khoản đã đối chiếu</option>
            </select>
          </Field>
          <Field label={method === "BANK_TRANSFER" ? "Mã tham chiếu giao dịch (bắt buộc)" : "Số phiếu thu (không bắt buộc)"}>
            <input value={reference} maxLength={120} required={method === "BANK_TRANSFER"} onChange={(event) => setReference(event.target.value)} />
          </Field>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)} />
            Tôi đã thu và đối chiếu đủ {money(request.amount)} với khách.
          </label>
          <button className="btn" disabled={!checked || Boolean(busy)}>{busy === "payment" ? "Đang ghi nhận..." : "Ghi nhận và gia hạn"}</button>
        </form>
      )}
      <form className="space-y-2 border-t pt-3" aria-label="Từ chối gia hạn" onSubmit={(event) => { event.preventDefault(); send("reject", { reason: reason.trim() }); }}>
        <Field label="Lý do từ chối (khách sẽ thấy)"><input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></Field>
        <button className="btn-secondary" disabled={!reason.trim() || Boolean(busy)}>{busy === "reject" ? "Đang gửi..." : "Từ chối gia hạn"}</button>
      </form>
      {error ? <Notice error>{error}</Notice> : null}
    </div>
  );
}

/** Short line for booking lists, so Staff sees which bookings are waiting for them. */
export function ExtensionBadge({ booking }) {
  const request = booking?.extension;
  if (!OPEN.includes(request?.status)) return null;
  return <p className="mt-2 text-sm font-semibold" data-testid="extension-badge">Gia hạn đến {displayCalendarDate(request.newReturnDate)}: {STATUS[request.status]}</p>;
}

export default function BookingExtension({ booking, role, assignedReturn, now = null, onSaved }) {
  const request = booking?.extension;
  const open = OPEN.includes(request?.status);
  const beforeReturnDayEnds = now != null && vietnamDay(now) <= vietnamDay(booking?.endAt);
  const canAsk = role === "USER" && !open && booking?.status === "IN_PROGRESS" && booking.policyVersion === "calendar-2026-10-17" && beforeReturnDayEnds;
  if (!request && !canAsk) return null;
  return (
    <section className="panel mb-5 space-y-3" aria-label="Gia hạn thuê">
      <h2 className="text-lg font-semibold">Gia hạn thuê{request ? ` — ${STATUS[request.status] || "Chưa xác định"}` : ""}</h2>
      {request ? <RequestFacts request={request} /> : null}
      {open && role === "USER" ? <CustomerOpenRequest booking={booking} request={request} onSaved={onSaved} /> : null}
      {open && role === "STAFF" && assignedReturn ? <StaffActions booking={booking} request={request} onSaved={onSaved} /> : null}
      {open && (role === "ADMIN" || (role === "STAFF" && !assignedReturn)) ? <p className="text-sm text-slate-600">Nhân viên chi nhánh trả {booking.returnName || ""} xử lý yêu cầu này.</p> : null}
      {canAsk ? <CustomerForm booking={booking} onSaved={onSaved} /> : null}
    </section>
  );
}
