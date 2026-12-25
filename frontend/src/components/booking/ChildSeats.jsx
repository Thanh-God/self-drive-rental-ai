import { Field } from "../common/PageKit";
import { KINDS, MAX_CHILD_SEATS } from "../../utils/childSeats";

/** CHILD-1: free seats the customer asks for with the car. `stock` is the pickup branch; the server counts what is still free on those days. */
export function ChildSeatPicker({ stock, oneWay, value, onChange, disabled }) {
  const offered = KINDS.filter(({ stockKey }) => stock?.[stockKey] > 0);
  if (!stock) return null;
  return (
    <fieldset className="space-y-3" aria-label="Ghế trẻ em">
      <legend className="font-semibold">Ghế trẻ em (miễn phí)</legend>
      {oneWay ? <p className="text-sm text-muted">Chỉ có khi nhận và trả xe tại cùng một chi nhánh.</p>
        : !offered.length ? <p className="text-sm text-muted">Chi nhánh nhận chưa có ghế trẻ em. Bạn có thể mang ghế của mình.</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {offered.map(({ key, stockKey, field }) => {
                const other = value.seats + value.boosters - value[key];
                const most = Math.min(stock[stockKey], MAX_CHILD_SEATS - other);
                return (
                  <Field key={key} label={field}>
                    <select value={value[key]} disabled={disabled} onChange={(event) => onChange({ ...value, [key]: Number(event.target.value) })}>
                      {Array.from({ length: Math.max(most, value[key]) + 1 }, (_, count) => <option key={count} value={count}>{count || "Không cần"}</option>)}
                    </select>
                  </Field>
                );
              })}
            </div>
            <p className="text-sm text-muted">Tối đa {MAX_CHILD_SEATS} ghế một chuyến. Trẻ dưới 10 tuổi và cao dưới 1,35 m cần ghế hoặc đệm phù hợp với tuổi, cân nặng khi đi ô tô.</p>
          </>
        )}
    </fieldset>
  );
}

/** Staff count what came back; `value` holds text so an empty choice stays empty. Nothing when the booking has no seats. */
export function ChildSeatsReturned({ booking, value, onChange, disabled }) {
  const given = booking?.childSeats;
  if (!given) return null;
  const missing = KINDS.filter(({ key }) => value[key] !== "" && Number(value[key]) < given[key]);
  return (
    <fieldset className="space-y-3" aria-label="Ghế trẻ em nhận lại">
      <legend className="text-sm font-semibold">Ghế trẻ em nhận lại (bắt buộc)</legend>
      <p className="text-sm text-muted">Lúc giao: {given.label}.</p>
      <div className="grid gap-3">
        {KINDS.filter(({ key }) => given[key] > 0).map(({ key, back }) => (
          <Field key={key} label={back}>
            <select required value={value[key]} disabled={disabled} onChange={(event) => onChange({ ...value, [key]: event.target.value })}>
              <option value="">Chọn số lượng</option>
              {Array.from({ length: given[key] + 1 }, (_, i) => given[key] - i).map((count) => <option key={count} value={String(count)}>{count}</option>)}
            </select>
          </Field>
        ))}
      </div>
      {missing.length ? <p className="font-semibold" role="status">Thiếu ghế: lập hồ sơ ở tab Sự cố nếu khách phải bồi thường, và báo quản trị viên sửa số ghế của chi nhánh.</p> : null}
    </fieldset>
  );
}
