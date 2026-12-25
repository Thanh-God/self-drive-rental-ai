package com.carrental;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.operation.service.RentalWorkflow;
import com.carrental.modules.user.service.AccountService;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.security.Actor;
import com.carrental.security.TokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** RENT-3: agreed hours on the pickup and return day. Expected times only: nothing else about a booking may move. */
@SpringBootTest(properties = {"app.jwt-secret=appointment-test-secret-at-least-32-bytes", "app.seed-enabled=true",
    "app.seed-password=AppointmentTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(AppointmentHttpTest.TimeConfig.class)
class AppointmentHttpTest {
    static final Path ROOT;
    static {
        try { ROOT = Files.createTempDirectory("appointment-synthetic-photos-"); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:appointment;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
        r.add("spring.datasource.username", () -> url == null ? "sa" : System.getenv("KDRIVE_TEST_DB_USER"));
        r.add("spring.datasource.password", () -> url == null ? "" : System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("app.license-photo-directory", ROOT::toString);
    }

    static class FixtureClock extends Clock {
        Instant value = Instant.parse("2026-10-23T03:00:00Z");
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId z) { return this; }
        public Instant instant() { return value; }
    }

    @TestConfiguration
    static class TimeConfig { @Bean @Primary FixtureClock appointmentClock() { return new FixtureClock(); } }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired FixtureClock clock;
    @Autowired LicenseService licenses;
    @Autowired BookingService bookings;
    @Autowired RentalWorkflow rental;
    @Autowired TokenService tokens;
    @Autowired AccountService accounts;
    final Actor user = new Actor("demo-user", "USER", "Synthetic");
    final Actor staff = new Actor("demo-staff-dn", "STAFF", "Synthetic");

    @BeforeEach
    void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        for (String t : List.of("payment_events", "payment_refunds", "payment_transactions", "reviews", "incident_events", "incident_cases",
            "vehicle_handover_records", "invoice_items", "invoices", "contracts", "booking_status_history", "bookings"))
            jdbc.update("delete from " + t);
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE' where id='v1'");
        clock.value = Instant.parse("2026-10-23T03:00:00Z");
        var old = licenses.mine(user);
        licenses.save(user, new LicenseService.View(null, "SYNTHETIC-APPOINTMENT-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false,
            "PENDING", old == null ? 0 : old.version()));
        LicensePhotoFixture.approved(licenses, user);
    }

    BookingService.Input input(LocalDate from, LocalDate to, String pickup, String back) {
        return new BookingService.Input("v1", "dn", "dn", null, null, 1300000L, from, to, null, null, pickup, back);
    }
    BookingService.View book(String pickup, String back) { return bookings.create(user, input(LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28), pickup, back)); }
    BookingService.View current(String id) { return bookings.list(user).stream().filter(x -> x.id().equals(id)).findFirst().orElseThrow(); }

    MockHttpServletResponse change(String actor, String id, long version, String pickup, String back) throws Exception {
        var body = new LinkedHashMap<String, Object>();
        body.put("version", version); body.put("pickupTime", pickup); body.put("returnTime", back);
        return mvc.perform(post("/api/v1/bookings/" + id + "/appointment").header("Authorization", "Bearer " + tokens.issue(accounts.require(actor)))
            .contentType("application/json").content(new ObjectMapper().writeValueAsString(body))).andReturn().getResponse();
    }

    @Test void theChosenSlotsAreKeptAndChangeNothingElse() {
        var plain = bookings.quote(user, input(LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28), null, null));
        var b = book("08:00", "18:00");
        assertEquals("08:00", b.pickupTime()); assertEquals("18:00", b.returnTime());
        assertEquals(List.of(plain.total(), plain.rentalDays(), plain.startAt(), plain.endAt(), plain.expiresAt()),
            List.of(b.total(), b.rentalDays(), b.startAt(), b.endAt(), b.expiresAt()));
    }

    @Test void noTimeIsAllowedAndStaysEmpty() {
        var b = book(null, ""); assertNull(b.pickupTime()); assertNull(b.returnTime());
    }

    @Test void onlyHalfHourSlotsWithinOpeningHours() {
        for (String wrong : List.of("07:30", "18:30", "09:15", "9:00", "09:00:00", "abc")) {
            assertThrows(DomainException.class, () -> book(wrong, "10:00"), wrong);
            assertThrows(DomainException.class, () -> book("10:00", wrong), wrong);
        }
        assertEquals(0, jdbc.queryForObject("select count(*) from bookings", Integer.class));
        assertEquals(21, com.carrental.modules.booking.service.AppointmentPolicy.SLOTS.size());
    }

    @Test void aPickupTodayCannotBePlannedForAPassedHour() {
        // It is 10:00 in Vietnam.
        LocalDate today = LocalDate.of(2026, 10, 23), to = LocalDate.of(2026, 10, 25);
        assertThrows(DomainException.class, () -> bookings.create(user, input(today, to, "10:00", "08:00")));
        assertEquals("10:30", bookings.create(user, input(today, to, "10:30", "08:00")).pickupTime());
    }

    @Test void theCustomerChangesBothTimesUntilThePickupDay() throws Exception {
        var b = book("08:00", "18:00");
        assertEquals(200, change("demo-user", b.id(), b.version(), "09:30", null).getStatus());
        var after = current(b.id());
        assertEquals("09:30", after.pickupTime()); assertNull(after.returnTime());
        assertEquals(List.of(b.total(), b.startAt(), b.endAt(), b.status()), List.of(after.total(), after.startAt(), after.endAt(), after.status()));
        assertEquals("Khách đổi giờ hẹn: nhận 08:00 → 09:30, trả 18:00 → chưa hẹn.",
            jdbc.queryForObject("select reason from booking_status_history where booking_id=? and previous_status='PENDING'", String.class, b.id()));
        assertEquals(409, change("demo-user", b.id(), b.version(), "10:00", null).getStatus(), "an old page");
        assertEquals(200, change("demo-user", b.id(), after.version(), "09:30", null).getStatus());
        assertEquals(after.version(), current(b.id()).version(), "saving the same times records nothing");
        assertEquals(400, change("demo-user", b.id(), after.version(), "09:45", null).getStatus());

        rental.apply(staff, b.id(), new BookingService.Action("CONFIRMED", after.version(), null, null, false, false));
        clock.value = Instant.parse("2026-10-25T16:59:00Z"); // 23:59 the day before pickup
        assertEquals(200, change("demo-user", b.id(), current(b.id()).version(), "11:00", "12:00").getStatus());
        clock.value = Instant.parse("2026-10-25T17:00:00Z"); // the pickup day begins
        assertEquals(409, change("demo-user", b.id(), current(b.id()).version(), "13:00", "12:00").getStatus());
        assertEquals("11:00", current(b.id()).pickupTime());
    }

    @Test void onlyTheOwnerChangesAnOpenBooking() throws Exception {
        var b = book("08:00", "18:00");
        assertEquals(403, change("demo-staff-dn", b.id(), b.version(), "09:00", "18:00").getStatus());
        assertEquals(403, change("demo-admin", b.id(), b.version(), "09:00", "18:00").getStatus());
        rental.apply(user, b.id(), new BookingService.Action("CANCELLED", b.version(), "Synthetic", null, false, false));
        assertEquals(409, change("demo-user", b.id(), current(b.id()).version(), "09:00", "18:00").getStatus(), "cancelled");
        var lapsed = book("08:00", "18:00"); clock.value = lapsed.expiresAt();
        assertEquals(409, change("demo-user", lapsed.id(), lapsed.version(), "09:00", "18:00").getStatus(), "the hold ran out");
    }

    @Test void twoChangesAtOnceKeepOne() throws Exception {
        var b = book("08:00", "18:00");
        var runs = java.util.stream.Stream.of("09:00", "10:00").map(t -> java.util.concurrent.CompletableFuture.supplyAsync(() -> {
            try { return change("demo-user", b.id(), b.version(), t, "18:00").getStatus(); } catch (Exception e) { throw new IllegalStateException(e); }
        })).toList();
        assertEquals(List.of(200, 409), runs.stream().map(java.util.concurrent.CompletableFuture::join).sorted().toList());
    }

    @Test void aBookingByTheOldHourlyTermsHasNoSlots() {
        var old = new BookingService.Input("v1", "dn", "dn", Instant.parse("2026-10-26T03:00:00Z"), Instant.parse("2026-10-28T03:00:00Z"), 1300000L, null, null, null, null, "09:00", null);
        assertThrows(DomainException.class, () -> bookings.quote(user, old));
    }
}
