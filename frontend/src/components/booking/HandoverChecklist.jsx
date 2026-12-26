import { HANDOVER_CHECKLIST } from "../../utils/handoverReadings";

/** INCIDENT-1: what Staff goes through with the customer before giving the keys; every line is needed. */
export default function HandoverChecklist({ value, onChange, disabled, childSeats = null, secondDriver = null }) {
  return (
    <fieldset aria-label="Danh sách khi giao xe">
      <legend className="text-sm font-semibold">Danh sách khi giao xe (bắt buộc)</legend>
      {[...HANDOVER_CHECKLIST, ...(childSeats ? [["CHILD_SEATS", `Đã giao ghế trẻ em: ${childSeats}, và chỉ khách cách lắp.`]] : []),
        ...(secondDriver ? [["SECOND_DRIVER", `Người lái thứ hai ${secondDriver} có mặt, đã đối chiếu bản gốc GPLX.`]] : [])].map(([code, label]) => (
        <label className="check-line" key={code}>
          <input type="checkbox" name={code} required disabled={disabled} checked={value.includes(code)}
            onChange={(event) => onChange(event.target.checked ? [...value, code] : value.filter((item) => item !== code))} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
