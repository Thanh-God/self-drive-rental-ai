package com.carrental.modules.booking.service;

import com.carrental.modules.booking.entity.Booking;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.Set;

/** NV8: rules of keeping the car longer (user decision 25/12/2026). The stored request is a plain JSON map, instants as ISO text. */
public final class ExtensionPolicy {
    public static final String REQUESTED = "REQUESTED", APPROVED = "APPROVED", APPLIED = "APPLIED", REJECTED = "REJECTED",
        WITHDRAWN = "WITHDRAWN", EXPIRED = "EXPIRED";
    /** After approval the extra days stay reserved at most this long, and never past the current return day. */
    public static final Duration PAYMENT_WINDOW = Duration.ofHours(24);
    /** Every applied extension keeps the full previous contract; this bound keeps that history within its column. */
    public static final int MAX_APPLIED = 3;
    public static final int MAX_RENTAL_DAYS = 90;

    private ExtensionPolicy() {}

    public static LocalDate returnDate(Booking b) { return b.endAt.atZone(RentalTerms.VIETNAM).toLocalDate(); }

    /** First moment after the return day (Vietnam): from here the car is late and can no longer be extended. */
    public static Instant dayEnd(LocalDate date) { return date.plusDays(1).atStartOfDay(RentalTerms.VIETNAM).toInstant(); }

    /** Stored end of a rental returning on this day, as RentalTerms.calendar writes it. */
    public static Instant endAt(LocalDate date) { return dayEnd(date).minusNanos(1000); }

    public static Instant payBy(Booking b, Instant now) {
        Instant window = now.plus(PAYMENT_WINDOW), dayEnd = dayEnd(returnDate(b));
        return window.isBefore(dayEnd) ? window : dayEnd;
    }

    /** Status as of now: an open request lapses with its deadline or when the car is no longer out with the customer. */
    public static String status(Booking b, Map<String, Object> r, Instant now) {
        String status = (String) r.get("status");
        if (!Set.of(REQUESTED, APPROVED).contains(status)) return status;
        Instant until = APPROVED.equals(status) ? Instant.parse((String) r.get("payBy")) : dayEnd(returnDate(b));
        return "IN_PROGRESS".equals(b.status) && now.isBefore(until) ? status : EXPIRED;
    }

    /** End of the time the car is reserved: an approved extension holds its days while the customer pays. */
    public static Instant reservedEnd(Booking b, Instant now) {
        if (b.extensionRequest == null || !"IN_PROGRESS".equals(b.status)) return b.endAt;
        var r = VehicleSwapPolicy.read(b.extensionRequest);
        return APPROVED.equals(status(b, r, now)) ? endAt(LocalDate.parse((String) r.get("newReturnDate"))) : b.endAt;
    }

    /** What the booking page shows; who handled it stays in the status history. */
    public static Map<String, Object> view(Booking b, Instant now) {
        var r = VehicleSwapPolicy.read(b.extensionRequest);
        if (r == null) return null;
        r.put("status", status(b, r, now));
        r.put("paidTotal", b.extensionTotal);
        return r;
    }
}
