import { useRef, useState } from "react";
import apiClient from "../../api/client";
import DateField from "../common/DateField";
import { Field, Notice, dateOnly } from "../common/PageKit";
import { PrivatePhoto } from "../user/LicensePhotos";
import { LICENSE_CLASSES } from "../../utils/licenseClasses";
import { driverStatusLabels, licenseSchemeLabels } from "../../utils/uiLabels";
import { vietnamDay } from "../../utils/bookingQueue";
import { getErrorMessage } from "../../utils/roles";

const MAX_BYTES = 5 * 1024 * 1024;
const urlOf = (id) => `/bookings/${encodeURIComponent(id)}/second-driver`;
const loadPhoto = (id, side, signal) => apiClient.get(`${urlOf(id)}/license/${side}`, { responseType: "blob", signal }).then(({ data }) => data);

/** DRIVER-1: one more person who may drive. The customer declares them, Staff of the pickup branch checks the photos, both may remove them before handover. */
export default function SecondDriver({ booking, role, assignedPickup = false, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [scheme, setScheme] = useState("VN_2025");
  const [expiresOn, setExpiresOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const driver = booking?.secondDriver;
  const customer = role === "USER", staff = role === "STAFF" && assignedPickup;
  const open = (customer || staff) && ["PENDING", "CONFIRMED"].includes(booking?.status);
  if (!driver && !(customer && open)) return null;
  const approved = driver?.status === "APPROVED";

  async function run(call) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await call();
      setEditing(false);
      setRemoving(false);
      onSaved();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Chưa thực hiện được. Vui lòng tải lại đơn để kiểm tra."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function declare(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (["front", "back"].some((side) => data.get(side)?.size > MAX_BYTES)) {
      setError("Mỗi ảnh tối đa 5 MB. Hãy chọn ảnh nhỏ hơn.");
      return;
    }
    data.set("version", String(booking.version));
    data.set("expiresOn", expiresOn);
    for (const box of ["automaticOnly", "consent"]) data.set(box, String(data.get(box) === "on"));
    run(() => apiClient.put(urlOf(booking.id), data, { headers: { "Content-Type": undefined } }));
  }
  function review(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(() => apiClient.post(`${urlOf(booking.id)}/review`, { version: booking.version, approve: data.get("decision") === "APPROVED", reason: data.get("reason") }));
  }
  function remove(event) {
    event.preventDefault();
    run(() => apiClient.post(`${urlOf(booking.id)}/removal`, { version: booking.version, reason: new FormData(event.currentTarget).get("reason") }));
  }

  return (
    <section className="panel space-y-3" aria-label="Người lái thứ hai">
      <h2 className="text-lg font-semibold">Người lái thứ hai</h2>
      {driver ? (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">Họ tên</dt><dd className="mt-1 font-semibold">{driver.fullName}</dd></div>
            <div><dt className="text-slate-500">Trạng thái</dt><dd className="mt-1 font-semibold first-letter:uppercase" data-testid="second-driver-status">{driverStatusLabels[driver.status] || "chưa xác định"}</dd></div>
            <div><dt className="text-slate-500">Số GPLX</dt><dd className="mt-1 font-semibold">{driver.licenseNumber}</dd></div>
            <div><dt className="text-slate-500">Hệ / Hạng</dt><dd className="mt-1 font-semibold">{licenseSchemeLabels[driver.scheme] || "Chưa xác định"} / {driver.licenseClass}{driver.automaticOnly ? ", chỉ số tự động" : ""}</dd></div>
            <div><dt className="text-slate-500">Hạn dùng</dt><dd className="mt-1 font-semibold">{dateOnly(driver.expiresOn)}</dd></div>
          </dl>
          {driver.status === "NEEDS_CHANGES" && driver.reason ? <Notice error>Cần khai lại: {driver.reason}</Notice> : null}
          {customer && open ? <p className="text-sm text-muted">{approved
            ? "Người này được lái xe sau khi bạn đồng ý bản hợp đồng mới. Cả hai cùng có mặt với bản gốc GPLX khi nhận xe."
            : driver.status === "PENDING" ? "Chi nhánh nhận đang xem ảnh. Chưa duyệt thì người này chưa được lái." : "Khai lại hoặc bỏ người này trước khi nhận xe."}</p> : null}
          {staff && open ? <p className="text-sm text-muted">Lúc giao xe, người này phải có mặt với bản gốc GPLX. Không đủ thì bỏ khỏi đơn và giao cho khách thuê chính.</p> : null}
        </>
      ) : (
        <p className="text-sm text-muted">Bạn có thể thêm một người cùng lái, miễn phí, đến trước lúc nhận xe. Bạn vẫn là người chịu trách nhiệm với KDrive.</p>
      )}
      {error ? <Notice error>{error}</Notice> : null}

      {customer || staff ? (
        <div className="flex flex-wrap gap-3">
          {driver ? <button type="button" className="btn-secondary" onClick={() => setShowPhotos(!showPhotos)}>{showPhotos ? "Đóng ảnh GPLX" : "Xem ảnh GPLX người lái thứ hai"}</button> : null}
          {customer && open && !approved && !editing && !removing ? <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>{driver ? "Khai lại" : "Thêm người lái thứ hai"}</button> : null}
          {driver && open && !editing && !removing ? <button type="button" className="btn-secondary" onClick={() => setRemoving(true)}>Bỏ người lái thứ hai</button> : null}
        </div>
      ) : null}
      {driver && showPhotos ? <div className="grid grid-cols-2 gap-3">{["front", "back"].map((side) => <PrivatePhoto key={side} bookingId={booking.id} side={side} load={loadPhoto} />)}</div> : null}

      {staff && open && driver?.status === "PENDING" ? (
        <form className="space-y-3" aria-label="Duyệt người lái thứ hai" onSubmit={review}>
          <Field label="Kết quả kiểm tra người lái thứ hai"><select name="decision" required defaultValue=""><option value="">Chọn kết quả</option><option value="APPROVED">Duyệt</option><option value="NEEDS_CHANGES">Yêu cầu khai lại</option></select></Field>
          <Field label="Nhận xét"><textarea name="reason" required maxLength={1000} /></Field>
          <button className="btn" disabled={busy}>{busy ? "Đang lưu…" : "Lưu kết quả"}</button>
        </form>
      ) : null}

      {customer && open && !approved && editing ? (
        <form className="space-y-3" aria-label="Khai người lái thứ hai" onSubmit={declare}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Họ tên như trên GPLX"><input name="fullName" required maxLength={120} /></Field>
            <Field label="Số GPLX"><input name="licenseNumber" required maxLength={40} /></Field>
            <Field label="Hệ giấy phép"><select name="scheme" value={scheme} onChange={(event) => setScheme(event.target.value)}>
              {Object.keys(LICENSE_CLASSES).map((value) => <option key={value} value={value}>{licenseSchemeLabels[value]}</option>)}
            </select></Field>
            <Field label="Hạng"><select key={scheme} name="licenseClass" required>{LICENSE_CLASSES[scheme].map((value) => <option key={value}>{value}</option>)}</select></Field>
            <Field label="Ngày hết hạn"><DateField aria-label="Ngày hết hạn" value={expiresOn} min={vietnamDay(booking.endAt)} required disabled={busy} onChange={setExpiresOn} /></Field>
          </div>
          <label className="check-line"><input type="checkbox" name="automaticOnly" /><span>Chỉ được lái xe số tự động</span></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Ảnh GPLX mặt trước"><input type="file" name="front" accept="image/jpeg,image/png" required /></Field>
            <Field label="Ảnh GPLX mặt sau"><input type="file" name="back" accept="image/jpeg,image/png" required /></Field>
          </div>
          <p className="text-sm text-muted">Ảnh JPEG hoặc PNG, tối đa 5 MB mỗi mặt. Chỉ bạn và nhân viên chi nhánh nhận xem được.</p>
          <label className="check-line"><input type="checkbox" name="consent" required /><span>Người lái thứ hai đã đồng ý cho tôi cung cấp thông tin và ảnh GPLX của họ.</span></label>
          <div className="flex flex-wrap gap-3">
            <button className="btn" disabled={busy}>{busy ? "Đang gửi…" : "Gửi chi nhánh duyệt"}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setEditing(false)}>Đóng</button>
          </div>
        </form>
      ) : null}

      {driver && open && removing ? (
        <form className="space-y-3" aria-label="Bỏ người lái thứ hai" onSubmit={remove}>
          <p className="text-sm">Bỏ {driver.fullName} khỏi đơn và xóa ảnh GPLX của người này?{approved && booking.status === "CONFIRMED" ? " Hợp đồng được lập lại và khách cần đồng ý lại trước khi nhận xe." : ""}</p>
          {staff ? <Field label="Lý do bỏ người lái thứ hai"><input name="reason" required maxLength={500} /></Field> : null}
          <div className="flex flex-wrap gap-3">
            <button className="btn" disabled={busy}>{busy ? "Đang bỏ…" : "Bỏ khỏi đơn"}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setRemoving(false)}>Giữ lại</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
