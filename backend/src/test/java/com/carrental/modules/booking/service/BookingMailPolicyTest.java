package com.carrental.modules.booking.service;

import static org.junit.jupiter.api.Assertions.*;

import com.carrental.modules.booking.entity.Booking;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** RENT-2: which mail a booking calls for, and when. Times are written in UTC; Vietnam is seven hours ahead. */
class BookingMailPolicyTest {
    static final Instant MORNING = Instant.parse("2026-10-27T02:00:00Z"); // 09:00 on 27/10, the day before pickup

    static Booking booking(String status) {
        var b = new Booking();
        b.id = "b1"; b.status = status; b.customerName = "Khách mẫu"; b.vehicleName = "Toyota Vios"; b.pickupName = "Đà Nẵng"; b.returnName = "Hà Nội";
        b.startAt = ExtensionPolicy.dayEnd(LocalDate.of(2026, 10, 27));
        b.endAt = ExtensionPolicy.endAt(LocalDate.of(2026, 10, 30)); b.total = 1300000;
        return b;
    }

    static BookingMailPolicy.Facts facts(Instant confirmed, Instant closed, Long rentDue, BookingMailPolicy.Refund... refunds) {
        return new BookingMailPolicy.Facts(confirmed, closed, List.of(refunds), rentDue, false, null, null, "http://site/user/bookings/b1");
    }

    static List<String> keys(Booking b, BookingMailPolicy.Facts f, String now) {
        return BookingMailPolicy.due(b, f, Instant.parse(now)).stream().map(BookingMailPolicy.Mail::key).toList();
    }

    @Test void pickupReminderLeavesTheDayBeforeFromEightAndSaysWhatToBring() {
        var b = booking("CONFIRMED"); var f = facts(Instant.parse("2026-10-20T02:00:00Z"), null, 910000L);
        assertEquals(List.of(), keys(b, f, "2026-10-26T02:00:00Z"), "two days before");
        assertEquals(List.of(), keys(b, f, "2026-10-27T00:59:00Z"), "07:59 in Vietnam");
        assertEquals(List.of("PICKUP:2026-10-28"), keys(b, f, "2026-10-27T01:00:00Z"));
        assertEquals(List.of("PICKUP:2026-10-28"), keys(b, f, "2026-10-27T16:59:00Z"));
        assertEquals(List.of(), keys(b, f, "2026-10-27T17:00:00Z"), "midnight: it is the pickup day already");
        String body = BookingMailPolicy.due(b, f, MORNING).getFirst().body();
        assertTrue(body.contains("GPLX bản gốc") && body.contains("910.000") && body.contains("Đà Nẵng") && body.contains("http://site/user/bookings/b1"), body);
        assertFalse(body.contains("Đồng ý"), "the contract was accepted already: " + body);
    }

    @Test void movingTheDatesIsConfirmedOnceForEachChange() {
        var b = booking("CONFIRMED"); var f = facts(Instant.parse("2026-10-10T02:00:00Z"), null, null);
        b.rescheduleLog = "[{\"at\":\"" + MORNING.minusSeconds(60) + "\"}]";
        var mail = BookingMailPolicy.due(b, f, MORNING).getFirst();
        assertEquals("RESCHEDULED:1", mail.key()); assertEquals("KDrive: Đã dời ngày thuê xe", mail.subject()); assertTrue(mail.body().contains("28/10/2026"), mail.body());
        b.rescheduleLog = "[{\"at\":\"2026-10-01T00:00:00Z\"}]";
        assertTrue(BookingMailPolicy.due(b, f, MORNING).stream().noneMatch(m -> m.key().startsWith("RESCHEDULED")), "old news is not sent");
    }

    @Test void anAgreedHourIsNamedAndAMissingOneIsNot() {
        var b = booking("CONFIRMED"); var f = facts(Instant.parse("2026-10-20T02:00:00Z"), null, null);
        assertFalse(BookingMailPolicy.due(b, f, MORNING).getFirst().body().contains("hẹn"));
        b.pickupTime = "09:30"; b.returnTime = "17:00";
        String body = BookingMailPolicy.due(b, f, MORNING).getFirst().body();
        assertTrue(body.contains("28/10/2026, hẹn 09:30, tại Đà Nẵng") && body.contains("30/10/2026, hẹn 17:00, tại Hà Nội"), body);
    }

    @Test void aBookingConfirmedTodayForTomorrowGetsOneMailNotTwo() {
        assertEquals(List.of("CONFIRMED"), keys(booking("CONFIRMED"), facts(MORNING.minusSeconds(60), null, null), MORNING.toString()));
    }

    @Test void returnReminderAndOverdueNoticeFollowTheCurrentReturnDate() {
        var b = booking("IN_PROGRESS"); var f = facts(null, null, null);
        assertEquals(List.of("RETURN:2026-10-30"), keys(b, f, "2026-10-29T02:00:00Z"));
        assertEquals(List.of(), keys(b, f, "2026-10-30T02:00:00Z"), "the return day itself is not late");
        assertEquals(List.of("OVERDUE:2026-10-30"), keys(b, f, "2026-10-31T02:00:00Z"));
        assertEquals(List.of("OVERDUE:2026-10-30"), keys(b, f, "2026-11-05T02:00:00Z"), "still one key, so still one mail");
        b.endAt = ExtensionPolicy.endAt(LocalDate.of(2026, 11, 2)); // extended
        assertEquals(List.of(), keys(b, f, "2026-10-31T02:00:00Z"));
        assertEquals(List.of("RETURN:2026-11-02"), keys(b, f, "2026-11-01T02:00:00Z"));
        b.status = "RETURNED";
        assertEquals(List.of(), keys(b, f, "2026-11-05T02:00:00Z"));
    }

    @Test void extensionOutcomesAreToldOnceEachAndAPendingOneIsNot() {
        var b = booking("IN_PROGRESS"); var f = facts(null, null, null); String now = "2026-10-28T08:00:00Z";
        var r = new LinkedHashMap<String, Object>(Map.of("id", "x1", "status", "REQUESTED", "newReturnDate", "2026-11-01", "amount", 1300000));
        b.extensionRequest = VehicleSwapPolicy.write(r); assertEquals(List.of(), keys(b, f, now));
        r.put("status", "APPROVED"); r.put("approvedAt", "2026-10-28T07:00:00Z"); r.put("payBy", "2026-10-29T07:00:00Z");
        b.extensionRequest = VehicleSwapPolicy.write(r); assertEquals(List.of("EXTENSION:x1:APPROVED"), keys(b, f, now));
        r.put("status", "APPLIED"); r.put("paidAt", "2026-10-28T07:30:00Z");
        b.extensionRequest = VehicleSwapPolicy.write(r); assertEquals(List.of("EXTENSION:x1:APPLIED"), keys(b, f, now));
        r.put("status", "REJECTED"); r.put("closedAt", "2026-10-28T07:30:00Z"); r.put("closeReason", "Xe đã có khách sau");
        b.extensionRequest = VehicleSwapPolicy.write(r); assertEquals(List.of("EXTENSION:x1:REJECTED"), keys(b, f, now));
        assertTrue(BookingMailPolicy.due(b, f, Instant.parse(now)).getFirst().body().contains("Xe đã có khách sau"));
        r.put("status", "WITHDRAWN"); b.extensionRequest = VehicleSwapPolicy.write(r); assertEquals(List.of(), keys(b, f, now), "the customer took it back");
    }

    @Test void anotherCarIsAnnouncedOnlyWhileItCanBeAnswered() {
        var b = booking("CONFIRMED"); var f = facts(Instant.parse("2026-10-20T02:00:00Z"), null, null);
        var p = new LinkedHashMap<String, Object>(Map.of("id", "s1", "status", "PROPOSED", "originalVehicleName", "Toyota Vios",
            "replacementVehicleName", "Hyundai Accent", "proposedAt", "2026-10-25T02:00:00Z", "expiresAt", "2026-10-26T02:00:00Z"));
        b.vehicleSwapProposal = VehicleSwapPolicy.write(p);
        assertEquals(List.of("SWAP:s1"), keys(b, f, "2026-10-25T03:00:00Z"));
        assertTrue(BookingMailPolicy.due(b, f, Instant.parse("2026-10-25T03:00:00Z")).getFirst().body().contains("Hyundai Accent"));
        assertEquals(List.of(), keys(b, f, "2026-10-26T02:00:00Z"), "expired");
        p.put("status", "ACCEPTED"); b.vehicleSwapProposal = VehicleSwapPolicy.write(p);
        assertEquals(List.of(), keys(b, f, "2026-10-25T03:00:00Z"));
    }

    @Test void aClosedBookingSaysWhyAndWhatIsPaidBack() {
        Instant closed = Instant.parse("2026-10-25T02:00:00Z"); String now = "2026-10-25T03:00:00Z";
        var b = booking("CANCELLED"); b.cancellationKind = "BUSINESS";
        var f = facts(null, closed, null, new BookingMailPolicy.Refund("r1", 390000, "APPROVED", null), new BookingMailPolicy.Refund("r2", 0, "DECLINED", null));
        var mail = BookingMailPolicy.due(b, f, Instant.parse(now)).getFirst();
        assertEquals("CLOSED", mail.key()); assertTrue(mail.body().contains("KDrive phải hủy") && mail.body().contains("390.000"), mail.body());
        b.cancellationKind = "NO_SHOW"; b.depositRequired = true; b.depositAmount = 390000; b.depositPolicy = DepositPolicy.QR_VERSION;
        String noShow = BookingMailPolicy.due(b, facts(null, closed, null), Instant.parse(now)).getFirst().body();
        assertTrue(noShow.contains("chưa đến nhận xe") && noShow.contains("không được hoàn"), noShow);
        assertEquals("KDrive: Yêu cầu thuê không được chấp nhận", BookingMailPolicy.due(booking("REJECTED"), facts(null, closed, null), Instant.parse(now)).getFirst().subject());
        assertEquals(List.of(), keys(b, facts(null, closed, null), "2026-10-26T02:00:01Z"), "older than a day: no late news");
    }

    @Test void rentPaidBackAtTheBranchIsAnnounced() {
        var f = new BookingMailPolicy.Facts(null, Instant.parse("2026-10-20T02:00:00Z"), List.of(), null, false, 910000L, Instant.parse("2026-10-25T02:00:00Z"), "x");
        assertEquals(List.of("RENT_REFUND"), keys(booking("CANCELLED"), f, "2026-10-25T03:00:00Z"));
    }

    @Test void oneMailIsTriedAtMostThreeTimesFiveMinutesApart() {
        Map<String, Object> log = new LinkedHashMap<>(); Instant t = MORNING;
        assertNotNull(BookingMailPolicy.claim(log, "K", t));
        assertNull(BookingMailPolicy.claim(log, "K", t.plusSeconds(299)));
        log = VehicleSwapPolicy.read(VehicleSwapPolicy.write(log)); // as it comes back from the database
        assertNotNull(BookingMailPolicy.claim(log, "K", t.plusSeconds(300)));
        assertNotNull(BookingMailPolicy.claim(log, "K", t.plusSeconds(600)));
        assertNull(BookingMailPolicy.claim(log, "K", t.plusSeconds(90000)));
        assertNotNull(BookingMailPolicy.claim(log, "OTHER", t), "mails are counted apart");
        BookingMailPolicy.sent(log, "OTHER", t);
        assertNull(BookingMailPolicy.claim(log, "OTHER", t.plusSeconds(90000)));
    }
}
