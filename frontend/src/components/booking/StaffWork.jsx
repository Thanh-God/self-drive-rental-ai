import { Link } from "react-router-dom";
import { bookingDate, dateTime, money, Status } from "../common/PageKit";
import { depositPendingLabel } from "../../utils/qrReconciliation";
import { ExtensionBadge } from "./BookingExtension";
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
        <p>{places(booking)}</p>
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

/** What staff need in view on every tab of a booking: who, which car, when, where and how much. */
export function WorkHead({ booking }) {
  return (
    <section className="work-head" aria-label="Tóm tắt đơn">
      <div>
        <Status status={booking.status} />
        {booking.status === "PENDING" && booking.deposit?.required ? <p>{depositPendingLabel(booking, "STAFF")}</p> : null}
        <p className="work-row-small">Phiên bản {booking.version}</p>
      </div>
      <dl>
        <div><dt>Khách</dt><dd>{booking.customerName || "Chưa có tên"}</dd></div>
        <div><dt>Nhận xe</dt><dd>{bookingDate(booking, booking.startAt)}<span>{booking.pickupName}</span></dd></div>
        <div><dt>Trả xe</dt><dd>{bookingDate(booking, booking.endAt)}<span>{booking.returnName}</span></dd></div>
        <div><dt>Tổng tiền</dt><dd>{money(booking.total)}</dd></div>
      </dl>
    </section>
  );
}
