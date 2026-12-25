import { useRef, useState } from "react";
import apiClient from "../../api/client";
import { getErrorMessage } from "../../utils/roles";
import { priceList, surchargeLabel, surchargesOf } from "../../utils/surcharges";
import { dateTime, Field, Notice, money } from "../common/PageKit";
import { ConditionImage } from "./ConditionPhotos";

function outcome(item) {
  const answer = item.surcharge.answer;
  if (item.status === "DISPUTED") return "Khách không đồng ý, chờ quản trị viên quyết định";
  if (item.status === "REJECTED") return "Đã bỏ, không thu";
  if (item.decidedAt) return item.amountVnd < item.surcharge.unitVnd * item.surcharge.quantity ? "Đã giảm" : "Giữ nguyên";
  return answer?.agreed ? "Khách đã đồng ý" : "Khách chưa trả lời";
}

/** RENT-5: fuel, cleaning and odour charges of a returned booking: Staff adds, the customer answers, Admin decides a refusal. */
export default function ReturnSurcharges({ booking, role, assignedReturn, onSaved }) {
  const [refusing, setRefusing] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const items = surchargesOf(booking);
  const returned = booking?.status === "RETURNED";
  const rates = priceList(booking);
  const open = [["CLEANING", "Vệ sinh xe bẩn nặng", rates?.cleaningVnd], ["ODOR", "Khử mùi", rates?.odorVnd]]
    .filter(([kind, , price]) => price && !items.some((item) => item.surcharge.kind === kind));
  const canAdd = returned && role === "STAFF" && assignedReturn && open.length > 0;
  if (!items.length && !canAdd) return null;
  const base = `/bookings/${encodeURIComponent(booking.id)}/surcharges`;
  async function send(call) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await call();
      await onSaved();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Chưa thực hiện được. Vui lòng tải lại đơn để kiểm tra."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const post = (item, action, body) => send(() => apiClient.post(`${base}/${encodeURIComponent(item.id)}/${action}`, { ...body, version: booking.version }));
  return (
    <section className="panel space-y-3" aria-label="Phụ phí khi trả xe">
      <h2 className="text-lg font-semibold">Phụ phí khi trả xe</h2>
      <p className="text-sm text-muted">Tính theo bảng giá đã chốt lúc đặt xe, không tự trừ vào cọc.{role === "USER" && returned ? " Bạn được không đồng ý từng khoản trước khi đơn hoàn tất; quản trị viên sẽ xem căn cứ rồi quyết định." : ""}</p>
      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((item) => {
            const { surcharge } = item;
            const label = surchargeLabel(item);
            const full = surcharge.unitVnd * surcharge.quantity;
            return (
              <li key={item.id} className="space-y-2 border-t pt-3" aria-label={label}>
                <p className="flex flex-wrap justify-between gap-x-4"><strong>{label}</strong><strong>{item.status === "REJECTED" ? money(0) : money(item.amountVnd)}</strong></p>
                {surcharge.quantity > 1 || surcharge.kind === "FUEL" ? <p className="text-sm">{surcharge.quantity} vạch × {money(surcharge.unitVnd)}</p> : null}
                <p className="text-sm">{item.reason}</p>
                {surcharge.kind !== "FUEL" && <div className="max-w-xs"><ConditionImage url={`${base}/${encodeURIComponent(item.id)}/photo`} label={`Căn cứ: ${label}`} /></div>}
                <p className="text-sm text-muted">{outcome(item)}{item.status !== "REJECTED" && item.amountVnd < full ? ` từ ${money(full)}` : ""}{item.decidedAt ? `, ${dateTime(item.decidedAt)}` : ""}</p>
                {surcharge.answer?.note && <p className="text-sm">Lý do của khách: {surcharge.answer.note}</p>}
                {item.decisionReason && <p className="text-sm">Lý do quyết định: {item.decisionReason}</p>}
                {returned && role === "USER" && !surcharge.answer && refusing !== item.id && (
                  <div className="flex flex-wrap gap-3">
                    <button type="button" className="btn" disabled={busy} onClick={() => post(item, "answer", { agreed: true })}>Đồng ý</button>
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setRefusing(item.id); setNote(""); setError(""); }}>Không đồng ý</button>
                  </div>
                )}
                {returned && role === "USER" && !surcharge.answer && refusing === item.id && (
                  <form className="space-y-3" aria-label={`Không đồng ý: ${label}`} onSubmit={(event) => { event.preventDefault(); if (note.trim()) post(item, "answer", { agreed: false, note: note.trim() }); }}>
                    <Field label="Lý do bạn không đồng ý"><textarea required maxLength={1000} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} /></Field>
                    <div className="flex flex-wrap gap-3">
                      <button className="btn" disabled={busy || !note.trim()}>Gửi quản trị viên</button>
                      <button type="button" className="btn-secondary" disabled={busy} onClick={() => setRefusing("")}>Quay lại</button>
                    </div>
                  </form>
                )}
                {returned && role === "ADMIN" && item.status === "DISPUTED" && (
                  <form className="space-y-3" aria-label={`Quyết định: ${label}`} onSubmit={(event) => {
                    event.preventDefault();
                    const value = refusing === item.id ? amount : String(item.amountVnd);
                    if (!/^\d+$/.test(value) || Number(value) > item.amountVnd) { setError(`Số tiền giữ lại phải là số nguyên từ 0 đến ${money(item.amountVnd)}.`); return; }
                    post(item, "decision", { amountVnd: Number(value), reason: note.trim() });
                  }}>
                    <Field label="Số tiền giữ lại (VND), 0 là bỏ khoản này"><input type="text" inputMode="numeric" required disabled={busy} value={refusing === item.id ? amount : String(item.amountVnd)}
                      onChange={(event) => { if (refusing !== item.id) { setRefusing(item.id); setNote(""); } setAmount(event.target.value); }} /></Field>
                    <Field label="Lý do quyết định"><textarea required maxLength={1000} disabled={busy} value={refusing === item.id ? note : ""}
                      onChange={(event) => { if (refusing !== item.id) { setRefusing(item.id); setAmount(String(item.amountVnd)); } setNote(event.target.value); }} /></Field>
                    <button className="btn" disabled={busy || refusing !== item.id || !note.trim()}>Lưu quyết định</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && (
        <form className="space-y-3 border-t pt-3" aria-label="Thêm phụ phí" onSubmit={(event) => {
          event.preventDefault();
          const data = new window.FormData(event.currentTarget);
          data.set("version", String(booking.version));
          send(() => apiClient.post(base, data, { headers: { "Content-Type": undefined } }));
        }}>
          <h3 className="font-semibold">Thêm phụ phí</h3>
          <Field label="Mục thu"><select name="kind" required disabled={busy}>{open.map(([kind, label, price]) => <option key={kind} value={kind}>{label}: {money(price)}</option>)}</select></Field>
          <Field label="Ghi chú làm căn cứ"><textarea name="note" required maxLength={1000} disabled={busy} /></Field>
          <Field label="Ảnh làm căn cứ (JPEG/PNG, tối đa 5 MB)"><input name="photo" type="file" accept="image/jpeg,image/png" required disabled={busy} /></Field>
          <button className="btn-secondary" disabled={busy}>{busy ? "Đang lưu..." : "Thêm khoản thu"}</button>
        </form>
      )}
      {error && <Notice error>{error}</Notice>}
    </section>
  );
}
