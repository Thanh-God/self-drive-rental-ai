import { useRef, useState } from "react";
import apiClient from "../../api/client";
import { getErrorMessage } from "../../utils/roles";
import { SERVICE_STATE_LABELS, currentText, dueText, formatDay, formatKm, vietnamToday, intervalText, knownKm, parseKm, serviceGroups } from "../../utils/serviceReminder";
import { Field, Notice } from "../common/PageKit";

// MAINT-1 (26/12/2026): periodic service is a reminder only. "Bảo trì" is the separate status that takes a car out of use.

/** Sends one write and keeps a second click from sending it again. */
function useSave(onSaved, fallback) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  async function save(send) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { onSaved((await send()).data); } catch (failure) { setError(getErrorMessage(failure, fallback)); } finally { pending.current = false; setBusy(false); }
  }
  return { busy, error, setError, save };
}

/** "Đã bảo dưỡng": distance and day of the service just done. */
function ServiceDoneForm({ row, version, onSaved, onCancel }) {
  const [km, setKm] = useState("");
  const [on, setOn] = useState(vietnamToday());
  const { busy, error, setError, save } = useSave(onSaved, "Không thể ghi nhận bảo dưỡng.");
  const known = knownKm(row);
  function submit(event) {
    event.preventDefault();
    const value = parseKm(km);
    if (value === null || Number.isNaN(value)) { setError("Nhập số km trên đồng hồ, chỉ gồm chữ số."); return; }
    if (value < known) { setError(`Số km không được nhỏ hơn số đã biết (${formatKm(known)}).`); return; }
    if (!on) { setError("Chọn ngày bảo dưỡng."); return; }
    save(() => apiClient.post(`/vehicles/${encodeURIComponent(row.id)}/service-records`, { km: value, on, expectedVersion: version }));
  }
  return <form aria-label={`Ghi nhận bảo dưỡng ${row.name}`} className="mt-3 space-y-3 rounded-lg border border-slate-200 p-4" noValidate onSubmit={submit}>
    {error ? <Notice error>{error}</Notice> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Số km lúc bảo dưỡng"><input inputMode="numeric" disabled={busy} value={km} placeholder={known ? `Từ ${formatKm(known)}` : ""} onChange={(event) => setKm(event.target.value)} /></Field>
      <Field label="Ngày bảo dưỡng"><input type="date" max={vietnamToday()} disabled={busy} value={on} onChange={(event) => setOn(event.target.value)} /></Field>
    </div>
    <div className="flex flex-wrap gap-2">
      <button className="btn" disabled={busy}>{busy ? "Đang lưu..." : "Lưu lần bảo dưỡng"}</button>
      <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>
    </div>
  </form>;
}

const capital = (text) => text[0].toUpperCase() + text.slice(1);

function ServiceRow({ row, version, open, onOpen, onSaved, onPlan }) {
  const tone = { OVERDUE: "text-red-700", DUE_SOON: "text-amber-700" }[row.due.state] || "";
  return <li className="border-t py-3 text-sm">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-64">
        <p><strong>{row.name}</strong> {row.plate} <strong className={tone}>{SERVICE_STATE_LABELS[row.due.state]}</strong></p>
        <p className="text-slate-600">{row.due.state === "MISSING" ? currentText(row) : capital(dueText(row.due))}</p>
      </div>
      {open ? null : <button type="button" className="btn-secondary" aria-label={`Đã bảo dưỡng ${row.name} ${row.plate}`} onClick={() => onOpen(row.id)}>Đã bảo dưỡng</button>}
      {onPlan ? <button type="button" className="btn-secondary" aria-label={`Sửa lịch bảo dưỡng ${row.name} ${row.plate}`} onClick={() => onPlan(row.id)}>Sửa lịch</button> : null}
    </div>
    {open ? <ServiceDoneForm row={row} version={version} onSaved={onSaved} onCancel={() => onOpen(null)} /> : null}
  </li>;
}

/** The reminder list: Admin sees every car, Staff the cars at their branch. `versions` are those of the vehicle list, which reloads more often. */
export function ServiceOverview({ request, versions, onSaved, onPlan }) {
  const [open, setOpen] = useState(null);
  const { due, missing, ok } = serviceGroups(request.data);
  const list = (rows) => <ul>{rows.map((row) => <ServiceRow key={row.id} row={row} version={versions.get(row.id) ?? row.version} open={open === row.id} onOpen={setOpen} onPlan={onPlan}
    onSaved={() => { setOpen(null); onSaved(row); }} />)}</ul>;
  return <section className="panel space-y-3" aria-label="Bảo dưỡng định kỳ">
    <h2 className="font-semibold">Bảo dưỡng định kỳ</h2>
    {request.loading && !request.data ? <p>Đang tải lịch bảo dưỡng...</p> : request.error ? <>
      <Notice error>{request.error}</Notice>
      <button type="button" className="btn-secondary" onClick={request.reload}>Tải lại lịch bảo dưỡng</button>
    </> : <>
      <p className="text-sm text-slate-600">Chỉ là nhắc việc: xe quá hạn vẫn nhận đơn cho đến khi chuyển sang Bảo trì.</p>
      {due.length ? list(due) : <p className="text-sm text-slate-600">Không có xe nào quá hạn hoặc sắp đến hạn.</p>}
      {missing.length ? <details><summary className="cursor-pointer text-sm">Chưa có thông tin: {missing.length} xe</summary>{list(missing)}</details> : null}
      {ok.length ? <details><summary className="cursor-pointer text-sm">Còn hạn: {ok.length} xe</summary>{list(ok)}</details> : null}
    </>}
  </section>;
}

/** Admin tab of one car: interval, last service and who entered what. */
export default function ServicePlanEditor({ row, version, onSaved }) {
  const [everyKm, setEveryKm] = useState(String(row.everyKm));
  const [everyMonths, setEveryMonths] = useState(String(row.everyMonths));
  const [lastKm, setLastKm] = useState(row.lastKm == null ? "" : String(row.lastKm));
  const [lastOn, setLastOn] = useState(row.lastOn || "");
  const { busy, error, setError, save } = useSave(onSaved, "Không thể lưu lịch bảo dưỡng.");
  function submit(event) {
    event.preventDefault();
    const km = parseKm(everyKm), months = parseKm(everyMonths), last = parseKm(lastKm);
    if (!(km >= 500 && km <= 50000)) { setError("Chu kỳ theo km phải từ 500 đến 50.000 km."); return; }
    if (!(months >= 1 && months <= 36)) { setError("Chu kỳ theo tháng phải từ 1 đến 36 tháng."); return; }
    if (Number.isNaN(last)) { setError("Số km chỉ gồm chữ số."); return; }
    if ((last === null) !== !lastOn) { setError("Nhập cả số km và ngày bảo dưỡng gần nhất, hoặc để trống cả hai."); return; }
    save(() => apiClient.put(`/admin/vehicles/${encodeURIComponent(row.id)}/service-plan`, { everyKm: km, everyMonths: months, lastKm: last, lastOn: lastOn || null, expectedVersion: version }));
  }
  return <form aria-label="Lịch bảo dưỡng xe" className="panel space-y-4" noValidate onSubmit={submit}>
    <h2 className="text-lg font-semibold">Bảo dưỡng định kỳ</h2>
    {error ? <Notice error>{error}</Notice> : null}
    <p className="text-sm">Trạng thái: <strong>{SERVICE_STATE_LABELS[row.due.state]}</strong>{row.due.state === "MISSING" ? null : `, ${dueText(row.due)}`}</p>
    <p className="text-sm text-slate-600">{currentText(row)}.</p>
    <Field label="Chu kỳ theo km"><input inputMode="numeric" disabled={busy} value={everyKm} onChange={(event) => setEveryKm(event.target.value)} /></Field>
    <Field label="Chu kỳ theo tháng"><input inputMode="numeric" disabled={busy} value={everyMonths} onChange={(event) => setEveryMonths(event.target.value)} /></Field>
    <Field label="Số km lần gần nhất"><input inputMode="numeric" disabled={busy} value={lastKm} onChange={(event) => setLastKm(event.target.value)} /></Field>
    <Field label="Ngày bảo dưỡng gần nhất"><input type="date" max={vietnamToday()} disabled={busy} value={lastOn} onChange={(event) => setLastOn(event.target.value)} /></Field>
    <button className="btn" disabled={busy}>{busy ? "Đang lưu..." : "Lưu lịch bảo dưỡng"}</button>
    {row.history.length ? <div className="space-y-1 text-sm">
      <h3 className="font-semibold">Lịch sử</h3>
      <ul className="space-y-1">{row.history.map((item) => <li key={item.at}>
        {item.kind === "DONE" ? "Đã bảo dưỡng" : "Sửa lịch"}{item.km == null ? "" : ` ${formatKm(item.km)}, ngày ${formatDay(item.on)}`}. {item.kind === "SET" ? `Chu kỳ ${intervalText(item)}. ` : ""}Người ghi: {item.actorName}.
      </li>)}</ul>
    </div> : null}
  </form>;
}
