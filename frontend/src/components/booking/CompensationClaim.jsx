import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Field, Notice, money, dateTime, dateOnly } from "../common/PageKit";
import { useApiData } from "../../hooks/useApiData";
import { getErrorMessage } from "../../utils/roles";
import { incidentStatusLabels } from "../../utils/uiLabels";
import { recordClaimPayment, resendClaim } from "../../api/compensationClaims";

export function ClaimDetails({ incident }) {
  const claim = incident.claim;
  if (!claim || (!claim.dueDate && !claim.paymentStatus)) return null;
  return <div className="my-3 space-y-1 text-sm" aria-label="Chi tiết bồi thường">
    <dl className="receipt" aria-label="Các khoản bồi thường">
      {incident.assessedDamage > 0 ? <div><dt>Thiệt hại đã xác minh</dt><dd>{money(incident.assessedDamage)}</dd></div> : null}
      {incident.assessedDamage > 0 ? <div><dt>Bảo hiểm hoặc bên khác trả</dt><dd>{money(incident.thirdPartyCoverage)}</dd></div> : null}
      {incident.workshop ? <>
        <div><dt>Tiền sửa khách trả</dt><dd>{money(incident.repairAmount)}</dd></div>
        <div><dt>Xe nằm xưởng {incident.workshop.days} ngày × {money(incident.workshop.dailyRate)}</dt><dd>{money(incident.workshop.amount)}</dd></div>
      </> : null}
      <div className="receipt-total"><dt>Yêu cầu bồi thường</dt><dd>{money(incident.requestedAmount)}</dd></div>
    </dl>
    <p>Căn cứ: {incident.responsibilityBasis}</p>
    {incident.workshop ? <p>Căn cứ ngày nằm xưởng: {incident.workshop.basis}</p> : null}
    {claim.replyUntil && !claim.paymentStatus ? <p>Hỏi thêm hoặc không đồng ý: đến hết ngày {dateOnly(claim.replyUntil)}</p> : null}
    {claim.dueDate ? <p>Hạn trả: {dateOnly(claim.dueDate)}. Khoản này không tự trừ vào tiền cọc.</p> : null}
    <p>{claim.paymentStatus === "CUSTOMER_PAID" ? "Khách đã trả" : claim.paymentStatus === "WAIVED" ? "Đã miễn" : "Chưa trả"}</p>
    {claim.paymentEvidence ? <p>Căn cứ xử lý: {claim.paymentEvidence}</p> : null}
    {claim.settledAt ? <p>Ghi nhận lúc: {dateTime(claim.settledAt)}</p> : null}
  </div>;
}

/** Admin's part of the claim: days in the workshop (only where the contract has that term) and the due date. */
export function ClaimRequestFields({ incident }) {
  const [days, setDays] = useState("0");
  const [now] = useState(() => Date.now());
  const { terms } = incident;
  const workshop = terms && incident.kind !== "VIOLATION";
  const count = workshop ? Number(days) || 0 : 0;
  const total = incident.requestedAmount + count * (terms?.dailyRate || 0);
  const earliest = terms ? new Date(now + 7 * 3600000 + terms.replyDays * 86400000).toISOString().slice(0, 10) : undefined;
  return <>
    {workshop ? <Field label="Số ngày xe nằm xưởng" hint={`Tối đa ${terms.maxWorkshopDays} ngày, ${money(terms.dailyRate)} mỗi ngày theo giá thuê của đơn. Không tính ngày bảo hiểm hoặc bên khác đã trả.`}>
      <input name="workshopDays" type="number" min="0" max={terms.maxWorkshopDays} step="1" required value={days} onChange={event => setDays(event.target.value)} />
    </Field> : null}
    {count > 0 ? <>
      <Field label="Căn cứ số ngày nằm xưởng"><input name="workshopBasis" required maxLength={300} placeholder="Ví dụ: phiếu nhận và trả xe của xưởng" /></Field>
      <label className="check-line sm:col-span-2"><input name="customerFault" type="checkbox" required /><span>Hư hỏng do lỗi của khách và xe không cho thuê được trong những ngày này.</span></label>
    </> : null}
    {total > 0 ? <Field label="Hạn trả bồi thường" hint={terms ? `Khách có ${terms.replyDays} ngày để trả lời nên hạn sớm nhất là ${dateOnly(earliest)}.` : undefined}>
      <input name="claimDueDate" type="date" required min={earliest} defaultValue={earliest} />
    </Field> : null}
    {count > 0 ? <p className="font-semibold sm:col-span-2" role="status">Tổng yêu cầu: {money(incident.requestedAmount)} + {count} × {money(terms.dailyRate)} = {money(total)}</p> : null}
  </>;
}

export function ClaimActions({ incident, area, onChange }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const unsettled = incident.requestedAmount > 0 && ["ASSESSED", "CLAIMED", "DISPUTED"].includes(incident.status) && !incident.claim?.paymentStatus;
  async function submit(event, retry = false) {
    event.preventDefault();
    if (pending.current) return;
    const form = retry ? null : new FormData(event.currentTarget);
    pending.current = true; setBusy(true); setError(""); setNotice("");
    try {
      if (retry) {
        await resendClaim(incident.id, incident.version);
        setNotice("Đã yêu cầu gửi lại. Kiểm tra trạng thái email sau khi tải lại.");
      } else {
        await recordClaimPayment(incident.id, { version: incident.version, next: form.get("next"), amount: incident.requestedAmount, evidence: form.get("evidence") });
        setNotice("Đã ghi nhận xử lý khoản bồi thường.");
      }
      onChange();
    } catch (failure) { setError(getErrorMessage(failure, "Không thể xử lý khoản bồi thường.")); }
    finally { pending.current = false; setBusy(false); }
  }
  if (area !== "staff" && area !== "admin") return null;
  return <div className="space-y-3">
    {error ? <Notice error>{error}</Notice> : null}
    {notice ? <Notice>{notice}</Notice> : null}
    {incident.claim?.dueDate ? <p>{incident.claim.emailSentAt ? `Email bồi thường đã gửi: ${dateTime(incident.claim.emailSentAt)}` : "Email bồi thường chưa gửi thành công"}</p> : null}
    {unsettled && incident.status === "CLAIMED" && incident.claim?.dueDate && !incident.claim.emailSentAt ? <button className="btn-secondary" disabled={busy} onClick={event => submit(event, true)}>Gửi lại yêu cầu bồi thường</button> : null}
    {unsettled ? <form className="grid gap-3" onSubmit={submit} aria-label="Xử lý bồi thường">
      <Field label="Ghi nhận bồi thường"><select name="next"><option value="CUSTOMER_PAID">Khách đã trả đủ {money(incident.requestedAmount)}</option>{area === "admin" ? <option value="WAIVED">Miễn khoản bồi thường</option> : null}</select></Field>
      <Field label="Căn cứ thanh toán / lý do miễn"><input name="evidence" required maxLength={1500} /></Field>
      <button className="btn-secondary" disabled={busy}>Lưu xử lý bồi thường</button>
    </form> : null}
  </div>;
}

export function MyCompensationClaims() {
  const request = useApiData("/incidents/my-claims");
  const empty = !request.loading && !request.error && !request.data?.claims?.length && !(request.data?.debt?.count > 0);
  return <section className={empty ? "is-empty" : "panel space-y-3"} aria-label="Yêu cầu bồi thường của tôi">
    <h2 className={empty ? "sr-only" : "text-lg font-semibold"}>Yêu cầu bồi thường</h2>
    {request.loading ? <p role="status">Đang tải yêu cầu bồi thường...</p> : request.error ? <Notice error>{request.error}<button className="btn-secondary" onClick={request.reload}>Thử tải lại bồi thường</button></Notice> : <>
      {request.data?.debt?.count > 0 ? <Notice error>Tài khoản có công nợ: {request.data.debt.count} khoản quá hạn, tổng {money(request.data.debt.total)}. Cần trả hoặc được miễn trước khi đặt đơn mới.</Notice> : null}
      {request.data?.claims?.length ? request.data.claims.map(({ incident, vehicleName, vehicleId }) => <article key={incident.id} className="border-t pt-4">
        <p>{vehicleName || vehicleId}, <Link className="text-link" to={`/user/bookings/${encodeURIComponent(incident.bookingId)}`}>Đơn {incident.bookingId}</Link></p>
        <p>{incidentStatusLabels[incident.status] || "Chưa xác định"}</p>
        <ClaimDetails incident={incident} />
      </article>) : <p>Chưa có yêu cầu bồi thường.</p>}
    </>}
  </section>;
}
