package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;

/** RENT-3: half-hour slots the customer picks for coming to the branch (user decision 25/12/2026). Expected times only. */
public final class AppointmentPolicy {
    /** 08:00, 08:30 ... 18:00. */
    public static final List<String> SLOTS = IntStream.rangeClosed(16, 36).mapToObj(i -> LocalTime.of(i / 2, i % 2 * 30).toString()).toList();

    private AppointmentPolicy() {}

    /** The chosen slot, or null for "no time agreed". */
    public static String slot(String value) {
        if (value == null || value.isEmpty()) return null;
        if (!SLOTS.contains(value)) throw DomainException.bad("Giờ hẹn phải theo khung 30 phút, từ 08:00 đến 18:00.");
        return value;
    }

    /** A pickup booked for today cannot be planned for an hour that has passed. */
    public static String pickupSlot(String value, LocalDate pickup, Instant now) {
        String slot = slot(value);
        var local = now.atZone(RentalTerms.VIETNAM);
        if (slot != null && pickup.equals(local.toLocalDate()) && !LocalTime.parse(slot).isAfter(local.toLocalTime()))
            throw DomainException.bad("Giờ hẹn nhận xe đã qua. Vui lòng chọn giờ khác.");
        return slot;
    }

    /** The customer may change both times until the pickup day begins. */
    public static boolean open(Booking b, String effectiveStatus, Instant now) {
        return RentalTerms.CALENDAR_POLICY.equals(b.policyVersion) && Set.of("PENDING", "CONFIRMED").contains(effectiveStatus)
            && now.atZone(RentalTerms.VIETNAM).toLocalDate().isBefore(b.startAt.atZone(RentalTerms.VIETNAM).toLocalDate());
    }

    static String describe(String slot) { return slot == null ? "chưa hẹn" : slot; }
}
