import { Link } from "react-router-dom";
import { Clock, MapPin } from "lucide-react";
import { bookingDate, dateTime, money, Status } from "../common/PageKit";
import { VehicleVisual } from "../vehicle/VehicleCard";
import { depositPendingLabel } from "../../utils/qrReconciliation";
import { bookingGuide, bookingStageLabels, endReason } from "./BookingProgress";
import { ExtensionBadge } from "./BookingExtension";
import { appointmentLabel } from "../../utils/appointment";

const ENDED = ["COMPLETED", "CANCELLED", "REJECTED", "EXPIRED"];

/** Trips still to come or under way first, finished ones after; each part keeps the order it was given. */
export function tripGroups(bookings) {
  const open = bookings.filter((booking) => !ENDED.includes(booking.status));
  const ended = bookings.filter((booking) => ENDED.includes(booking.status));
  return [["Sắp tới và đang thuê", open], ["Đã kết thúc", ended]].filter(([, rows]) => rows.length);
}

const places = ({ pickupName, returnName }) =>
  pickupName === returnName ? `Nhận và trả tại ${pickupName}` : `Nhận tại ${pickupName}, trả tại ${returnName}`;
const photoOf = (vehicle, booking) => ({ name: booking.vehicleName, images: [], ...vehicle, noLocalAsset: true });

/** One of the customer's bookings in their list. */
export function TripRow({ booking, vehicle, hasRoute }) {
  return (
    <article className="trip-row urban-booking-card">
      <VehicleVisual vehicle={photoOf(vehicle, booking)} bare />
      <div className="trip-row-main">
        <div className="trip-row-status">
          <Status status={booking.status} />
          {booking.status === "PENDING" && booking.deposit?.required ? <span>{depositPendingLabel(booking, "USER")}</span> : null}
        </div>
        <h3>{booking.vehicleName}</h3>
        <p className="trip-row-dates">{bookingDate(booking, booking.startAt)} đến {bookingDate(booking, booking.endAt)}</p>
        <p>{places(booking)}</p>
        <ExtensionBadge booking={booking} />
        <p className="trip-row-id">Mã đơn {booking.id}{booking.createdAt ? `, tạo lúc ${dateTime(booking.createdAt)}` : ""}</p>
      </div>
      <div className="trip-row-side">
        <strong>{money(booking.total)}</strong>
        <Link className="btn" to={`/user/bookings/${booking.id}`}>Chi tiết</Link>
        {/* RT-ROUTE-BTN: a shortcut to the route tab; the list itself never calls OSRM. */}
        {hasRoute ? <Link className="btn-secondary" to={`/user/bookings/${booking.id}?tab=route`}>Lộ trình chuyến đi</Link> : null}
      </div>
    </article>
  );
}

const STEPS = [["PENDING", "Gửi yêu cầu"], ["CONFIRMED", "Xác nhận"], ["IN_PROGRESS", "Nhận xe"], ["RETURNED", "Trả xe"], ["COMPLETED", "Hoàn tất"]];

/** How far the booking has come. A cancelled, rejected or expired one has no steps left to show. */
function TripSteps({ status }) {
  const current = STEPS.findIndex(([step]) => step === status);
  if (current < 0) return null;
  return (
    <ol className="trip-steps" aria-label="Các bước của đơn">
      {STEPS.map(([step, label], index) => (
        <li key={step} className={index <= current ? "is-done" : undefined} aria-current={index === current ? "step" : undefined}>{label}</li>
      ))}
    </ol>
  );
}

/** Head of the customer's booking page: the car, where the booking stands, what to do next, and both ends of the trip. */
export function TripTicket({ booking, vehicle, history, now }) {
  const why = endReason(booking, history);
  const guide = bookingGuide(booking, "USER", now);
  const ends = [["Nhận xe", booking.startAt, booking.pickupName, appointmentLabel(booking)], [booking.actualReturnBranchId ? "Đã trả xe tại" : "Trả xe", booking.endAt, booking.returnName, appointmentLabel(booking, "return")]];
  return (
    <section className="trip-ticket night" aria-label="Tóm tắt chuyến đi">
      <VehicleVisual vehicle={photoOf(vehicle, booking)} large bare />
      <div className="trip-ticket-body">
        {/* The badge would only repeat the line below unless that line says something more precise. */}
        {guide.label === bookingStageLabels[booking.status] ? null : <Status status={booking.status} />}
        <p className="trip-ticket-now" aria-live="polite">{guide.label}</p>
        <p className="trip-ticket-next">{guide.explanation || "Tải lại đơn để kiểm tra trạng thái hiện tại."}</p>
        {why ? <p className="trip-ticket-next whitespace-pre-wrap break-words font-semibold">Lý do: {why}</p> : null}
        {booking.status === "PENDING" && booking.expiresAt && !booking.deposit?.required ? (
          <p className="trip-ticket-next">Yêu cầu giữ lịch đến {dateTime(booking.expiresAt)}.</p>
        ) : null}
        <TripSteps status={booking.status} />
        <dl className="trip-ends">
          {ends.map(([label, at, place, hour]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd><strong>{bookingDate(booking, at)}</strong>{hour ? <span><Clock size={16} aria-hidden="true" />{hour}</span> : null}<span><MapPin size={16} aria-hidden="true" />{place || "—"}</span></dd>
            </div>
          ))}
        </dl>
        {booking.childSeats ? <p className="trip-ticket-next">Kèm ghế trẻ em, miễn phí: {booking.childSeats.label}.</p> : null}
      </div>
    </section>
  );
}
