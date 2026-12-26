import { Link } from "react-router-dom";
import { adminBookingDate } from "../../utils/bookingQueue";
import { bookingDate, dateTime, money, Status } from "../common/PageKit";
import { depositPendingLabel } from "../../utils/qrReconciliation";
import { ExtensionBadge } from "./BookingExtension";
import { appointmentLabel } from "../../utils/appointment";
import { driverStatusLabels } from "../../utils/uiLabels";
import ScheduleWarnings from "./ScheduleWarnings";

const places = ({ pickupName, returnName }) =>
  pickupName === returnName ? `Nhận và trả tại ${pickupName}` : `Nhận tại ${pickupName}, trả tại ${returnName}`;

/** Where "Chi tiết" leads: the handover and return lists open the booking inside their own section. */
function workPath(booking, mode) {
  if (mode === "handover" && booking.status === "CONFIRMED") return `/staff/handover/${booking.id}`;
  if (mode === "return" && booking.status === "IN_PROGRESS") return `/staff/return/${booking.id}`;
  return `/staff/bookings/${booking.id}`;
}

/** One booking in a staff list, laid out in columns so a long list can be scanned. `children`: the deposit check. */
export function WorkRow({ booking, mode, children }) {
  return (
    <article className="work-row">
      <div>
        <h2>{booking.vehicleName}</h2>
        <p>{booking.customerName}</p>
        <p className="work-row-small">{booking.id}</p>
      </div>
      <div>
        <p className="work-row-dates">{bookingDate(booking, booking.startAt)} đến {bookingDate(booking, booking.endAt)}</p>
        {appointmentLabel(booking) ? <p>Nhận: <strong>{appointmentLabel(booking)}</strong>. Trả: <strong>{appointmentLabel(booking, "return")}</strong></p> : null}
        <p>{places(booking)}</p>
        {booking.childSeats ? <p>Ghế trẻ em: <strong>{booking.childSeats.label}</strong></p> : null}
        {booking.createdAt ? <p className="work-row-small">Tạo lúc {dateTime(booking.createdAt)}</p> : null}
      </div>
      <div>
        <Status status={booking.status} />
        {booking.status === "PENDING" && booking.deposit?.required && !children ? <p>{depositPendingLabel(booking, "STAFF")}</p> : null}
        {children}
        <ExtensionBadge booking={booking} />
      </div>
      <strong>{money(booking.total)}</strong>
      <Link className="btn-secondary" to={workPath(booking, mode)}>Chi tiết</Link>
      <ScheduleWarnings booking={booking} area="staff" />
    </article>
  );
}

/** What staff and administrators need in view on every tab of a booking: who, which car, when, where and how much. */
export function WorkHead({ booking, role = "STAFF" }) {
  const date = role === "ADMIN" ? adminBookingDate : bookingDate;
  return (
    <section className="work-head" aria-label="Tóm tắt đơn">
      <div>
        <Status status={booking.status} />
        {booking.status === "PENDING" && booking.deposit?.required ? <p>{depositPendingLabel(booking, role)}</p> : null}
        {role === "STAFF" ? <p className="work-row-small">Phiên bản {booking.version}</p> : null}
      </div>
      <dl>
        <div><dt>Khách</dt><dd>{booking.customerName || "Chưa có tên"}</dd></div>
        <div><dt>Nhận xe</dt><dd>{date(booking, booking.startAt)}<span>{appointmentLabel(booking)}</span><span>{booking.pickupName}</span></dd></div>
        <div><dt>Trả xe</dt><dd>{date(booking, booking.endAt)}<span>{appointmentLabel(booking, "return")}</span><span>{booking.returnName}</span></dd></div>
        <div><dt>Tổng tiền</dt><dd>{money(booking.total)}</dd></div>
        {booking.secondDriver ? <div><dt>Người lái thứ hai</dt><dd>{booking.secondDriver.fullName} ({driverStatusLabels[booking.secondDriver.status]})</dd></div> : null}
        {booking.childSeats ? <div><dt>Ghế trẻ em</dt><dd>{booking.childSeats.label}</dd></div> : null}
      </dl>
    </section>
  );
}
