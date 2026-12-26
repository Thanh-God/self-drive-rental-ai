import useConfirmAction from "../../hooks/useConfirmAction";
import { useRef, useState } from "react";
import apiClient from "../../api/client";
import { useApiData } from "../../hooks/useApiData";
import { getErrorMessage } from "../../utils/roles";
import { Page, Notice, Field, money } from "../../components/common/PageKit";
import { PRICE_FIELDS, priceInput } from "../../utils/surcharges";
import { STEPS, percentInput } from "../../utils/longRental";

const groups = [["vehicle-brands", "Hãng xe"], ["vehicle-categories", "Loại xe"], ["amenities", "Tiện nghi"]];

/** RENT-5, PRICE-1, PRICE-2: the lists of numbers a vehicle category has. Bookings already made keep theirs. */
const LISTS = {
  surcharges: {
    title: "Phụ phí khi trả xe", note: "Áp dụng cho đơn đặt từ lúc lưu; đơn đã đặt giữ giá cũ. Để trống thì không thu mục đó.",
    fields: PRICE_FIELDS.map(([key, label]) => [key, label, `${label} (VND)`]), parse: priceInput, show: (value) => value ? money(value) : "không thu",
    invalid: "Giá phải là số tiền nguyên từ 1 đến 10.000.000 đ; để trống nếu không thu.", item: "Phụ phí", edit: "Sửa giá", save: "Lưu bảng giá", cancel: "Hủy sửa giá", saved: "bảng giá",
  },
  discounts: {
    title: "Giảm thuê dài ngày", note: "Áp dụng cho đơn đặt từ lúc lưu; đơn đã đặt giữ mức cũ. Để trống thì không giảm ở mốc đó.",
    fields: STEPS.map(([key, days]) => [key, `Từ ${days} ngày`, `Từ ${days} ngày (%)`]), parse: percentInput, show: (value) => value ? `${value}%` : "không giảm",
    invalid: "Mức giảm phải là số nguyên từ 1 đến 50 phần trăm; để trống nếu không giảm.", item: "Giảm thuê dài ngày", edit: "Sửa mức giảm", save: "Lưu mức giảm", cancel: "Hủy sửa mức giảm", saved: "mức giảm",
  },
  dayRates: {
    path: "day-rates", title: "Giá cuối tuần, ngày lễ", note: "Cộng thêm vào giá ngày. Ngày lễ rơi vào cuối tuần tính mức cao hơn, không cộng dồn. Áp dụng cho đơn đặt từ lúc lưu; đơn đã đặt giữ mức cũ. Để trống thì không cộng.",
    fields: [["weekend", "Thứ Bảy, Chủ nhật", "Thứ Bảy, Chủ nhật (%)"], ["holiday", "Ngày lễ", "Ngày lễ (%)"]], parse: (value) => percentInput(value, 100), show: (value) => value ? `+${value}%` : "không cộng",
    invalid: "Mức cộng phải là số nguyên từ 1 đến 100 phần trăm; để trống nếu không cộng.", item: "Giá cuối tuần, ngày lễ", edit: "Sửa mức cộng", save: "Lưu mức cộng", cancel: "Hủy sửa mức cộng", saved: "mức cộng",
  },
};
function CategoryNumbers({ request, list }) {
  const text = LISTS[list];
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  function start(item) {
    setEditing(item); setError(""); setNotice("");
    setValues(Object.fromEntries(text.fields.map(([key]) => [key, String(item[list]?.[key] ?? "")])));
  }
  async function save(event) {
    event.preventDefault();
    if (pending.current) return;
    const prices = Object.fromEntries(text.fields.map(([key]) => [key, text.parse(values[key])]));
    if (Object.values(prices).includes(undefined)) { setError(text.invalid); return; }
    pending.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiClient.put(`/admin/vehicle-categories/${encodeURIComponent(editing.id)}/${text.path || list}`, { ...prices, expectedRevision: editing.revision });
      setNotice(`Đã lưu ${text.saved} cho loại xe “${editing.name}”.`); setEditing(null); request.reload();
    } catch (failure) { setError(getErrorMessage(failure, `Không thể lưu ${text.saved}.`)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="space-y-4 border-t pt-4" aria-label={text.title}>
    <h3 className="text-lg font-semibold">{text.title}</h3>
    <p className="text-sm text-muted">{text.note}</p>
    {error && <Notice error toast>{error}</Notice>}{notice && <Notice toast>{notice}</Notice>}
    {request.loading || request.error || !request.data?.length ? null : <ul className="space-y-3">{request.data.map(item => <li key={item.id} className="border-t pt-3">
        {editing?.id === item.id ? <form onSubmit={save} className="space-y-3" aria-label={`${text.item} ${item.name}`}>
          <h4 className="font-semibold">{item.name}</h4>
          <div className="grid gap-3">{text.fields.map(([key, , label]) => <Field key={key} label={label}><input inputMode="numeric" value={values[key]} disabled={busy} onChange={event => setValues({ ...values, [key]: event.target.value })} /></Field>)}</div>
          <div className="flex flex-wrap gap-3"><button className="btn" disabled={busy}>{busy ? "Đang lưu..." : text.save}</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => { setEditing(null); setError(""); request.reload(); }}>{text.cancel}</button></div>
        </form> : <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0"><h4 className="break-words font-semibold">{item.name}</h4>
            <p className="text-sm">{text.fields.map(([key, label]) => `${label}: ${text.show(item[list]?.[key])}`).join("; ")}</p></div>
          <button type="button" className="btn-secondary" aria-label={`Sửa ${text.item.toLowerCase()} ${item.name}`} disabled={busy} onClick={() => start(item)}>{text.edit}</button>
        </div>}
      </li>)}</ul>}
  </section>;
}

/** Which years have holidays, so Admin knows where the holiday percent applies. */
function HolidayYears() {
  const { data } = useApiData("/vehicles/holidays");
  if (!Array.isArray(data?.days)) return null;
  const next = [];
  for (const { date, name } of data.days) if (next.at(-1)?.name !== name) next.push({ name, date });
  return <div className="space-y-2 text-sm"><p>Đã có lịch lễ năm {data.years.join(", ")}. Ngày thuê ở năm khác không cộng mức ngày lễ.</p>
    {next.length ? <p className="text-muted">Sắp tới: {next.slice(0, 4).map((item) => `${item.name} (từ ${item.date.split("-").reverse().join("/")})`).join("; ")}.</p> : null}</div>;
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
    {kind === "vehicle-categories" && <><CategoryNumbers request={request} list="surcharges" /><CategoryNumbers request={request} list="discounts" /><CategoryNumbers request={request} list="dayRates" /><HolidayYears /></>}
  </section>;
}
export default function ApiVehicleCatalogPage() {
  return <Page title="Danh mục xe" description="Quản lý hãng, loại xe và tiện nghi. Chỉ xóa danh mục chưa được xe sử dụng; thao tác này không xóa xe."><div className="grid gap-6 lg:grid-cols-2">{groups.map(([kind, title]) => <CatalogGroup key={kind} kind={kind} title={title} />)}</div></Page>;
}
