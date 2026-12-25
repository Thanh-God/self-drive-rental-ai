import { vietnamDay } from './bookingQueue.js';

/** RENT-3: half-hour slots a customer may pick (the backend accepts the same list). Expected times only. */
export const SLOTS = Array.from({ length: 21 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
export const NO_APPOINTMENT = 'Chưa hẹn giờ';

/** Slots still possible on `day` (YYYY-MM-DD): on the current day only the hours to come. */
export function slotsFor(day, now) {
  if (vietnamDay(now) !== day) return SLOTS;
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
  return SLOTS.filter(slot => slot > time);
}

/** "09:30" or "Chưa hẹn giờ"; empty for bookings by the old hourly terms, whose dates already carry a time. */
export function appointmentLabel(booking, end) {
  if (booking?.policyVersion !== 'calendar-2026-10-17') return '';
  return (end === 'return' ? booking.returnTime : booking.pickupTime) || NO_APPOINTMENT;
}

/** The customer may change the times until the pickup day begins. The backend checks again. */
export const canChangeAppointment = (booking, role, now) => role === 'USER' && now != null
  && booking?.policyVersion === 'calendar-2026-10-17' && ['PENDING', 'CONFIRMED'].includes(booking.status)
  && vietnamDay(now) < vietnamDay(booking.startAt);
