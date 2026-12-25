import useConfirmAction from "../../hooks/useConfirmAction";
import { useRef, useState } from "react";
import apiClient from "../../api/client";
import { useApiData } from "../../hooks/useApiData";
import { getErrorMessage } from "../../utils/roles";
import { Page, Notice, Field, money } from "../../components/common/PageKit";
import { PRICE_FIELDS, priceInput } from "../../utils/surcharges";

const groups = [["vehicle-brands", "Hãng xe"], ["vehicle-categories", "Loại xe"], ["amenities", "Tiện nghi"]];

/** RENT-5: surcharge prices per vehicle category, on the same list the names come from. Bookings already made keep their prices. */
function SurchargePrices({ request }) {
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  function start(item) {
    setEditing(item); setError(""); setNotice("");
    setValues(Object.fromEntries(PRICE_FIELDS.map(([key]) => [key, String(item.surcharges?.[key] ?? "")])));
  }
  async function save(event) {
    event.preventDefault();
    if (pending.current) return;
    const prices = Object.fromEntries(PRICE_FIELDS.map(([key]) => [key, priceInput(values[key])]));
    if (Object.values(prices).includes(undefined)) { setError("Giá phải là số tiền nguyên từ 1 đến 10.000.000 đ; để trống nếu không thu."); return; }
    pending.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiClient.put(`/admin/vehicle-categories/${encodeURIComponent(editing.id)}/surcharges`, { ...prices, expectedRevision: editing.revision });
      setNotice(`Đã lưu bảng giá cho loại xe “${editing.name}”.`); setEditing(null); request.reload();
    } catch (failure) { setError(getErrorMessage(failure, "Không thể lưu bảng giá.")); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="space-y-4 border-t pt-4" aria-label="Phụ phí khi trả xe">
    <h3 className="text-lg font-semibold">Phụ phí khi trả xe</h3>
    <p className="text-sm text-muted">Áp dụng cho đơn đặt từ lúc lưu; đơn đã đặt giữ giá cũ. Để trống thì không thu mục đó.</p>
    {error && <Notice error toast>{error}</Notice>}{notice && <Notice toast>{notice}</Notice>}
    {request.loading || request.error || !request.data?.length ? null : <ul className="space-y-3">{request.data.map(item => <li key={item.id} className="border-t pt-3">
        {editing?.id === item.id ? <form onSubmit={save} className="space-y-3" aria-label={`Phụ phí ${item.name}`}>
          <h4 className="font-semibold">{item.name}</h4>
          <div className="grid gap-3">{PRICE_FIELDS.map(([key, label]) => <Field key={key} label={`${label} (VND)`}><input inputMode="numeric" value={values[key]} disabled={busy} onChange={event => setValues({ ...values, [key]: event.target.value })} /></Field>)}</div>
          <div className="flex flex-wrap gap-3"><button className="btn" disabled={busy}>{busy ? "Đang lưu..." : "Lưu bảng giá"}</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(null); setError(""); request.reload(); }}>Hủy sửa giá</button></div>
        </form> : <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0"><h4 className="break-words font-semibold">{item.name}</h4>
            <p className="text-sm">{PRICE_FIELDS.map(([key, label]) => `${label}: ${item.surcharges?.[key] ? money(item.surcharges[key]) : "không thu"}`).join("; ")}</p></div>
          <button type="button" className="btn-secondary" aria-label={`Sửa phụ phí ${item.name}`} disabled={busy} onClick={() => start(item)}>Sửa giá</button>
        </div>}
      </li>)}</ul>}
  </section>;
}

function CatalogGroup({ kind, title }) {
  const { confirm, confirmation } = useConfirmAction();
  const request = useApiData(`/admin/${kind}`);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function remove(item) {
    if (pending.current || !(await confirm(`Xóa ${title.toLowerCase()} “${item.name}”? Chỉ xóa được danh mục chưa được xe sử dụng. Thao tác không thể hoàn tác.`))) return;
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiClient.delete(`/admin/${kind}/${encodeURIComponent(item.id)}`, { params: { expectedRevision: item.revision } });
      if (editing?.id === item.id) { setEditing(null); setName(""); }
      setNotice(`Đã xóa ${title.toLowerCase()} “${item.name}”.`); request.reload();
    } catch (failure) { setError(getErrorMessage(failure, "Không thể xóa danh mục.")); }
    finally { pending.current = false; setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      if (editing) await apiClient.put(`/admin/${kind}/${encodeURIComponent(editing.id)}`, { name, expectedRevision: editing.revision });
      else await apiClient.post(`/admin/${kind}`, { name });
      setEditing(null); setName(""); setNotice("Đã lưu danh mục."); request.reload();
    } catch (failure) { setError(getErrorMessage(failure, "Không thể lưu danh mục.")); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="panel space-y-4" aria-label={title}>
    <h2 className="text-xl font-semibold">{title}</h2>{confirmation}
    {error && <Notice error toast>{error}</Notice>}{notice && <Notice toast>{notice}</Notice>}
    {request.loading ? <p role="status">Đang tải danh mục...</p> : request.error ? <><Notice error>{request.error}</Notice><button className="btn-secondary" onClick={request.reload}>Thử tải lại</button></> : <>
      {request.data?.length ? <ul className="space-y-2">{request.data.map(item => <li key={item.id} className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{item.name}</span><div className="flex shrink-0 gap-2"><button aria-label={`Sửa ${item.name}`} className="btn-secondary whitespace-nowrap" disabled={busy} onClick={() => { setEditing(item); setName(item.name); setError(""); setNotice(""); }}>Sửa</button><button type="button" aria-label={`Xóa ${item.name}`} className="btn-secondary text-red-700" disabled={busy} onClick={() => remove(item)}>Xóa</button></div></li>)}</ul> : <p>Chưa có danh mục</p>}
      <form onSubmit={save} className="space-y-3">
        <Field label={editing ? "Tên mới" : "Tên danh mục"}><input name="name" value={name} onChange={event => setName(event.target.value)} required maxLength={100} disabled={busy} /></Field>
        <button className="btn" disabled={busy}>{busy ? "Đang lưu..." : editing ? "Lưu thay đổi" : "Tạo mới"}</button>
        {editing && <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(null); setName(""); setError(""); }}>Hủy sửa</button>}
        {editing && <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(null); request.reload(); }}>Tải lại bản mới</button>}
      </form>
    </>}
    {kind === "vehicle-categories" && <SurchargePrices request={request} />}
  </section>;
}
export default function ApiVehicleCatalogPage() {
  return <Page title="Danh mục xe" description="Quản lý hãng, loại xe và tiện nghi. Chỉ xóa danh mục chưa được xe sử dụng; thao tác này không xóa xe."><div className="grid gap-6 lg:grid-cols-2">{groups.map(([kind, title]) => <CatalogGroup key={kind} kind={kind} title={title} />)}</div></Page>;
}
