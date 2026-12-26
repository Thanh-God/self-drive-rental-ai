import { useState } from "react";
import { CarFront } from "lucide-react";
import { Link } from "react-router-dom";
import { money } from "../common/PageKit";
import { CarPhoto } from "../common/PageTransition";
import { discountPercent } from "../../utils/longRental";
import { ratesText } from "../../utils/dayRates";
import { getVehicleMedia } from "../../assets/images/vehicles";

/** `bare` leaves out the "Ảnh minh họa" tag where the page already says so. */
export function VehicleVisual({ vehicle, large = false, customSrc = null, alt = "", bare = false }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const media = vehicle?.noLocalAsset ? null : getVehicleMedia(vehicle);
  const imageSrc = customSrc || (vehicle?.noLocalAsset ? vehicle?.images?.[0]?.url : media?.main || vehicle?.image);
  const frame = `vehicle-visual relative flex items-center justify-center overflow-hidden rounded-lg ${large ? "h-64 sm:h-96" : "h-52"}`;

  if (imageSrc && failedSrc !== imageSrc) {
    return (
      <div className={`${frame} bg-slate-100`}>
        <img
          src={imageSrc}
          alt={alt || vehicle?.name || "Ảnh xe"}
          className="h-full w-full object-cover object-center"
          loading={large ? "eager" : "lazy"}
          onError={() => setFailedSrc(imageSrc)}
        />
        {bare ? null : (
          <span className="absolute bottom-3 right-3 rounded bg-night/80 px-2 py-0.5 text-sm text-white">
            {vehicle?.noLocalAsset ? "Ảnh minh họa" : vehicle?.plate || "Minh họa"}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`${frame} flex-col gap-2 bg-dusk text-steel`}>
      <CarFront
        aria-hidden="true"
        strokeWidth={1}
        style={vehicle?.color ? { color: vehicle.color } : undefined}
        className={large ? "h-40 w-64" : "h-28 w-44"}
      />
      <span className="text-sm text-sky">
        {vehicle?.noLocalAsset ? "Ảnh chưa cập nhật" : "Minh họa · Dữ liệu mẫu"}
      </span>
    </div>
  );
}

const statusLabel = { ACTIVE: "Đang khai thác", MAINTENANCE: "Đang bảo trì" };

export default function VehicleCard({ vehicle, search = "", rentalDays = 0, compareControl = null, heading: Heading = "h2" }) {
  const to = `/vehicles/${vehicle.id}${search}`;
  const total = vehicle.tripTotal ?? (rentalDays > 0 ? vehicle.price * rentalDays : null);
  const totalDays = vehicle.tripTotal != null ? vehicle.tripDays : rentalDays;
  const discount = vehicle.tripTotal != null ? discountPercent(vehicle.longRentalDiscounts, totalDays) : 0;
  // The car page can show this photo and name at once, before its own data arrives.
  const state = vehicle.noLocalAsset ? { preview: { id: vehicle.id, name: vehicle.name, images: vehicle.images, noLocalAsset: true } } : undefined;
  const known = (value) => value && !["Chưa cập nhật", "Chưa phân loại"].includes(value);

  return (
    <article className="vehicle-card night">
      <div className="vehicle-card-main">
        <CarPhoto vehicleId={vehicle.id}><VehicleVisual vehicle={vehicle} bare /></CarPhoto>
        <div className="vehicle-card-caption">
          <Heading><Link to={to} state={state}>{vehicle.name}</Link></Heading>
          <p><strong>{money(vehicle.price)}</strong> một ngày</p>
          {vehicle.tripTotal == null && ratesText(vehicle.dayRates) ? <p>{ratesText(vehicle.dayRates)}</p> : null}
        </div>
      </div>
      <ul className="vehicle-card-facts">
        <li>{vehicle.seats} chỗ</li>
        <li>{vehicle.transmission}</li>
        {known(vehicle.fuel) ? <li>{vehicle.fuel}</li> : null}
        {known(vehicle.category) ? <li>{vehicle.category}</li> : null}
        {(vehicle.amenities || []).slice(0, 3).map((item) => (
          <li key={typeof item === "object" ? item.id : item}>{typeof item === "object" ? item.name : item}</li>
        ))}
        <li className={vehicle.status === "ACTIVE" ? "" : "is-stopped"}>{statusLabel[vehicle.status] || "Tạm ngưng"}</li>
      </ul>
      {total != null ? (
        <p className="vehicle-card-total">{vehicle.tripTotal != null ? "Tổng chuyến" : "Ước tính"}: {money(total)} ({totalDays} ngày{vehicle.tripRaised ? ", có ngày cuối tuần hoặc lễ" : ""}{discount ? `, đã giảm ${discount}%` : ""})</p>
      ) : null}
      <div className="vehicle-card-foot">
        {compareControl ? <div className="vehicle-card-actions">{compareControl}</div> : null}
        <Link className="btn" to={to} state={state}>Xem chi tiết</Link>
      </div>
    </article>
  );
}
