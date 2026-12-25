import { useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import { searchSuffix, tripErrors } from "../../utils/vehicleSearch";

const vietnamDay = (offset) => new Date(Date.now() + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);

/** Search on the home photo: hands the trip to the vehicle list, which asks the server which cars are free. */
export default function HomeTripBar({ request }) {
  const id = useId();
  const navigate = useNavigate();
  const [trip, setTrip] = useState(() => ({ pickupBranchId: "", returnBranchId: "", start: vietnamDay(1), end: vietnamDay(3) }));
  const [errors, setErrors] = useState({});
  const branches = (Array.isArray(request.data) ? request.data : []).filter((branch) => branch.status === "ACTIVE");
  const change = (key) => (event) => {
    setTrip((old) => ({ ...old, [key]: event.target.value }));
    setErrors((old) => ({ ...old, [key]: undefined }));
  };
  const cell = (key, label, control) => (
    <div className="trip-cell">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      {control({ id: `${id}-${key}`, value: trip[key], onChange: change(key), "aria-invalid": Boolean(errors[key]), "aria-describedby": errors[key] ? `${id}-${key}-error` : undefined })}
      {errors[key] ? <p className="field-error" id={`${id}-${key}-error`}>{errors[key]}</p> : null}
    </div>
  );
  const branchCell = (key, label, empty) => cell(key, label, (props) => (
    <select {...props} disabled={request.loading || Boolean(request.error)}>
      <option value="">{empty}</option>
      {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
    </select>
  ));
  return (
    <div className="trip-bar wrap">
      <form
        className="day"
        aria-label="Tìm xe trống"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = tripErrors(trip);
          setErrors(found);
          const first = ["pickupBranchId", "start", "end"].find((key) => found[key]);
          if (first) event.currentTarget.querySelector(`[id="${id}-${first}"]`)?.focus();
          else navigate(`/vehicles${searchSuffix(new URLSearchParams(trip))}`);
        }}
      >
        {branchCell("pickupBranchId", "Nơi nhận", "Chọn chi nhánh")}
        {branchCell("returnBranchId", "Nơi trả", "Cùng nơi nhận")}
        {cell("start", "Ngày nhận", (props) => <input {...props} type="date" min={vietnamDay(0)} />)}
        {cell("end", "Ngày trả", (props) => <input {...props} type="date" min={trip.start || undefined} />)}
        <button type="submit">Tìm xe trống</button>
      </form>
      {request.error ? (
        <p className="trip-note" role="alert">Chưa tải được chi nhánh. <button type="button" className="text-link" onClick={request.reload}>Tải lại chi nhánh</button></p>
      ) : (
        <p className="trip-note">Ảnh: Mazda CX-5 của ShangTW, <a className="text-link" href="/media/vehicles/licenses.html">CC BY-SA 4.0</a></p>
      )}
    </div>
  );
}
