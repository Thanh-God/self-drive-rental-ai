import { useState } from "react";
import { Link } from "react-router-dom";
import { Field, money } from "../common/PageKit";
import { NextDiscount } from "../booking/LongRental";
import { useApiData } from "../../hooks/useApiData";
import { discountPercent, estimateRent } from "../../utils/longRental";
import { raisedDays, raisedText } from "../../utils/dayRates";
import { searchParams, searchSuffix, tripErrors } from "../../utils/vehicleSearch";

/** Dates and branches chosen on the vehicle page. Only a rough price here; the quote page checks schedule, route and price. */
export default function TripStarter({ vehicle, params, branches, children }) {
  const [trip, setTrip] = useState(() => ({
    start: (params.get("start") || "").slice(0, 10),
    end: (params.get("end") || "").slice(0, 10),
    pickupBranchId: params.get("pickupBranchId") || "",
    returnBranchId: params.get("returnBranchId") || "",
  }));
  const [touched, setTouched] = useState(false);
  const change = (key) => (event) => {
    setTouched(true);
    setTrip((old) => ({ ...old, [key]: event.target.value }));
  };
  const errors = trip.start && trip.end ? tripErrors({ ...trip, pickupBranchId: "chosen" }) : {};
  const datesReady = Boolean(trip.start && trip.end && !errors.start && !errors.end);
  const days = datesReady ? Math.round((Date.parse(trip.end) - Date.parse(trip.start)) / 86400000) : 0;
  const discount = discountPercent(vehicle.longRentalDiscounts, days);
  const calendar = useApiData("/vehicles/holidays", Boolean(vehicle.dayRates?.holiday));
  const raised = (count) => raisedDays(vehicle.price, trip.start, count, vehicle.dayRates, calendar.data?.days);
  const included = raisedText(raised(days));
  // An untouched trip is passed on exactly as it came. Half a trip would only show an error on the quote page.
  const next = touched ? searchParams(params, datesReady ? trip : { ...trip, start: "", end: "" }) : params;
  const branchField = (key, label, empty) => (
    <Field label={label}>
      <select value={trip[key]} onChange={change(key)} disabled={!branches.length}>
        <option value="">{empty}</option>
        {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select>
    </Field>
  );
  return (
    <aside className="trip-starter day" aria-label="Đặt chuyến">
      <h2>Đặt chuyến</h2>
      {vehicle.status === "ACTIVE" ? (
        <>
          <div className="trip-starter-grid">
            {branchField("pickupBranchId", "Nơi nhận", "Chọn sau")}
            {branchField("returnBranchId", "Nơi trả", "Cùng nơi nhận")}
            <Field label="Ngày nhận"><input type="date" value={trip.start} onChange={change("start")} /></Field>
            <Field label="Ngày trả"><input type="date" value={trip.end} min={trip.start || undefined} onChange={change("end")} /></Field>
          </div>
          {errors.start || errors.end ? <p role="alert" className="field-error">{errors.start || errors.end}</p> : null}
          <p className="trip-estimate" aria-live="polite">
            <span>{days ? `Tạm tính ${days} ngày${included ? `, có ${included}` : ""}${discount ? `, đã giảm ${discount}%` : ""}` : "Giá một ngày"}</span>
            <strong key={days} className={days ? "price-swap" : undefined}>{money(estimateRent(vehicle.price, days || 1, vehicle.longRentalDiscounts, raised(days).amount))}</strong>
          </p>
          <NextDiscount discounts={vehicle.longRentalDiscounts} days={days} daily={vehicle.price} raisedFor={(count) => raised(count).amount} />
          <Link className="btn" to={`/user/bookings/new?vehicleId=${encodeURIComponent(vehicle.id)}${searchSuffix(next).replace(/^\?/, "&")}`}>
            Kiểm tra giá &amp; lịch
          </Link>
          <small>{calendar.error ? "Chưa tải được lịch lễ nên giá này chưa gồm mức cộng ngày lễ. " : ""}Chưa gồm phí trả xe khác nơi nhận. Báo giá sẽ kiểm tra lịch xe, tuyến chi nhánh và giá hiện tại.</small>
        </>
      ) : (
        <p>{vehicle.status === "MAINTENANCE" ? "Xe đang bảo trì" : "Xe đang tạm ngưng"} nên chưa nhận đặt. Hãy chọn xe khác trong danh sách.</p>
      )}
      {children}
    </aside>
  );
}
