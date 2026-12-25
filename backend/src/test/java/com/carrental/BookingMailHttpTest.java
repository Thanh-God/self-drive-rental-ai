package com.carrental;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;

import com.carrental.common.mail.TextEmailSender;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.booking.service.BookingMail;
import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.RentalBalanceService;
import com.carrental.modules.operation.service.DepositWorkflow;
import com.carrental.modules.operation.service.RentalWorkflow;
import com.carrental.modules.payment.repository.PaymentRepository;
import com.carrental.modules.payment.service.PaymentService;
import com.carrental.modules.user.service.AccountService;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.security.Actor;
import com.carrental.security.TokenService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.util.AopTestUtils;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.transaction.PlatformTransactionManager;

/** RENT-2: mails about a deposit booking, from the real steps to the sender. No mail leaves the test. */
@SpringBootTest(properties = {"app.jwt-secret=booking-mail-test-secret-at-least-32-bytes", "app.seed-enabled=true", "app.seed-password=BookingMailTestOnly123!",
    "app.deposit-enabled=true", "app.deposit-method=DEMO_QR_MANUAL", "app.payment-reconcile-ms=86400000", "app.rental-balance-enabled=true",
    "app.contract-acceptance-enabled=true", "app.booking-mail-enabled=true", "app.booking-mail-ms=86400000",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(BookingMailHttpTest.TimeConfig.class)
class BookingMailHttpTest {
    static final Path ROOT;
    static { try { ROOT = Files.createTempDirectory("booking-mail-synthetic-photos-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:bookingmail;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
        r.add("spring.datasource.username", () -> url == null ? "sa" : System.getenv("KDRIVE_TEST_DB_USER"));
        r.add("spring.datasource.password", () -> url == null ? "" : System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("app.license-photo-directory", ROOT::toString);
    }

    static class FixtureClock extends Clock {
        volatile Instant value;
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId z) { return this; }
        public Instant instant() { return value; }
    }
    @TestConfiguration static class TimeConfig { @Bean @Primary FixtureClock bookingMailClock() { var c = new FixtureClock(); c.value = Instant.parse("2026-10-23T03:00:00Z"); return c; } }

    @Autowired MockMvc mvc; @Autowired ObjectMapper json; @Autowired JdbcTemplate jdbc; @Autowired FixtureClock clock;
    @Autowired LicenseService licenses; @Autowired BookingService bookings; @Autowired DepositWorkflow workflow; @Autowired RentalWorkflow rental;
    @Autowired PaymentService payments; @Autowired PaymentRepository ledger; @Autowired TokenService tokens; @Autowired AccountService accounts;
    @Autowired BookingRepository repo; @Autowired RentalBalanceService balances; @Autowired PlatformTransactionManager transactions;
    @Autowired BookingMail mail;
    @MockBean TextEmailSender sender;

    record Sent(String to, String subject, String body) {}
    final List<Sent> outbox = Collections.synchronizedList(new ArrayList<>());
    int failures;
    final Actor user = new Actor("demo-user", "USER", "Synthetic"), staff = new Actor("demo-staff-dn", "STAFF", "Synthetic"), admin = new Actor("demo-admin", "ADMIN", "Synthetic");

    @BeforeEach void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        for (String t : List.of("payment_events", "payment_refunds", "payment_transactions", "contracts", "booking_status_history", "bookings")) jdbc.update("delete from " + t);
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE' where id='v1'");
        jdbc.update("update users set email_verified_at='2026-01-01 00:00:00' where id='demo-user'");
        clock.value = Instant.parse("2026-10-23T03:00:00Z");
        var old = licenses.mine(user);
        licenses.save(user, new LicenseService.View(null, "SYNTHETIC-BOOKING-MAIL-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false, "PENDING", old == null ? 0 : old.version()));
        LicensePhotoFixture.approved(licenses, user);
        failures = 0;
        doAnswer(call -> {
            if (failures > 0) { failures--; throw new IllegalStateException("synthetic mail server failure"); }
            outbox.add(new Sent(call.getArgument(0), call.getArgument(1), call.getArgument(2))); return null;
        }).when(sender).send(anyString(), anyString(), anyString());
    }

    BookingService.View create() {
        return bookings.create(user, new BookingService.Input("v1", "dn", "dn", null, null, 1300000L, LocalDate.of(2026, 10, 28), LocalDate.of(2026, 10, 30)));
    }
    String approve() { var b = create(); workflow.approve(staff, b.id(), b.version()); return b.id(); }
    void pay(String id, String ref) throws Exception {
        var body = Map.of("transactionRef", ref, "amountVnd", 390000, "transferTime", clock.instant().toString(), "transferNote", BookingService.requestCode(id),
            "sourceAccount", "DEMO-PAYER", "verified", true, "expectedVersion", current(id).version(), "idempotencyKey", ref);
        var response = mvc.perform(MockMvcRequestBuilders.post("/api/v1/bookings/" + id + "/deposit/verify").contentType("application/json")
            .header("Authorization", "Bearer " + tokens.issue(accounts.require(staff.id()))).content(json.writeValueAsString(body))).andReturn().getResponse();
        assertEquals(200, response.getStatus(), response.getContentAsString()); assertEquals("CONFIRMED", current(id).status());
    }
    BookingService.View current(String id) { return bookings.view(bookings.require(user, id)); }
    /** Runs the worker at this moment and returns the subjects that left. */
    List<String> sentAt(String moment) {
        clock.value = Instant.parse(moment); outbox.clear(); mail.run();
        return outbox.stream().map(s -> s.subject().replace("KDrive: ", "")).toList();
    }
    String log(String id) { return jdbc.queryForObject("select mail_log from bookings where id=?", String.class, id); }

    @Test void eachStepIsToldOnceAndTheReminderComesTheDayBeforePickup() throws Exception {
        var b = create();
        assertEquals(List.of(), sentAt("2026-10-23T03:00:00Z"), "a new request alone sends nothing");
        workflow.approve(staff, b.id(), b.version());
        assertEquals(List.of("Đơn đã được duyệt, mời đóng cọc"), sentAt("2026-10-23T03:00:00Z"));
        assertEquals("user@example.test", outbox.getFirst().to());
        assertTrue(outbox.getFirst().body().contains("390.000") && outbox.getFirst().body().contains("/user/bookings/" + b.id()), outbox.getFirst().body());
        assertEquals(List.of(), sentAt("2026-10-23T03:00:30Z"));

        long version = current(b.id()).version();
        pay(b.id(), "MAIL-A"); long confirmed = current(b.id()).version(); assertNotEquals(version, confirmed);
        assertEquals(List.of("Đơn thuê đã được xác nhận"), sentAt("2026-10-23T03:01:00Z"));
        String body = outbox.getFirst().body();
        assertTrue(body.contains("1.300.000") && body.contains("910.000") && body.contains("bấm Đồng ý"), body);
        assertEquals(confirmed, current(b.id()).version(), "a mail never makes the page of staff or customer out of date");
        assertEquals(List.of(), sentAt("2026-10-24T09:00:00Z"));
        assertEquals(List.of("Ngày mai bạn nhận xe"), sentAt("2026-10-27T01:00:00Z"));
        assertEquals(List.of(), sentAt("2026-10-27T10:00:00Z"));
    }

    @Test void anOvertakenStepIsNotAnnounced() throws Exception {
        String id = approve(); pay(id, "MAIL-B");
        assertEquals(List.of("Đơn thuê đã được xác nhận"), sentAt("2026-10-23T03:01:00Z"));
    }

    @Test void cancellationTellsTheRefundAndThenThatItWasSent() throws Exception {
        String id = approve(); pay(id, "MAIL-C"); mail.run();
        rental.apply(user, id, new BookingService.Action("CANCELLED", current(id).version(), "Đổi kế hoạch", null, false, false));
        assertEquals(List.of("Đơn thuê đã hủy"), sentAt("2026-10-23T04:00:00Z"));
        assertTrue(outbox.getFirst().body().contains("390.000"), outbox.getFirst().body());
        var refund = ledger.refunds(id).getFirst(); payments.processManualRefund(admin, refund.id());
        assertEquals(List.of(), sentAt("2026-10-23T05:00:00Z"), "started is not done");
        payments.completeManualRefund(admin, refund.id(), "DEMO-PAYER", "MAIL-REFUND", clock.instant(), ledger.refund(refund.id()).version());
        assertEquals(List.of("Đã hoàn tiền cọc"), sentAt("2026-10-23T05:00:30Z"));
        assertFalse(outbox.getFirst().body().contains("DEMO-PAYER"), "no account number in a mail");
        assertEquals(List.of(), sentAt("2026-10-23T05:01:00Z"));
    }

    @Test void aBrokenMailServerIsTriedThreeTimesAndNeverHurtsTheBooking() throws Exception {
        String id = approve(); failures = 2;
        assertEquals(List.of(), sentAt("2026-10-23T03:00:00Z"));
        assertEquals(List.of(), sentAt("2026-10-23T03:01:00Z")); assertEquals(1, failures, "not again within five minutes");
        assertEquals(List.of(), sentAt("2026-10-23T03:05:00Z")); assertEquals(0, failures);
        assertEquals(List.of("Đơn đã được duyệt, mời đóng cọc"), sentAt("2026-10-23T03:10:00Z"));
        pay(id, "MAIL-D"); failures = 99;
        for (String at : List.of("03:15", "03:20", "03:25", "03:30", "03:40")) assertEquals(List.of(), sentAt("2026-10-23T" + at + ":00Z"));
        assertEquals(96, failures, "three tries, then no more"); assertEquals("CONFIRMED", current(id).status());
    }

    @Test void onlyProvenAddressesAndOnlyBookingsMadeWithMailsOn() {
        String id = approve();
        jdbc.update("update users set email_verified_at=null where id='demo-user'");
        assertEquals(List.of(), sentAt("2026-10-23T03:00:00Z")); assertEquals("{}", log(id));
        jdbc.update("update users set email_verified_at='2026-01-01 00:00:00',status='LOCKED' where id='demo-user'");
        try { assertEquals(List.of(), sentAt("2026-10-23T03:00:00Z")); } finally { jdbc.update("update users set status='ACTIVE' where id='demo-user'"); }
        jdbc.update("update bookings set mail_log=null where id=?", id);
        assertEquals(List.of(), sentAt("2026-10-23T03:00:00Z"), "an older booking stays silent");
    }

    @Test void switchedOffNothingIsMarkedOrSent() {
        BookingService target = AopTestUtils.getTargetObject(bookings);
        ReflectionTestUtils.setField(target, "bookingMailEnabled", false);
        try { assertNull(log(create().id())); } finally { ReflectionTestUtils.setField(target, "bookingMailEnabled", true); }
        jdbc.update("delete from booking_status_history"); jdbc.update("delete from bookings");
        approve();
        new BookingMail(repo, accounts, balances, jdbc, sender, clock, transactions, false, true, "http://site").run();
        assertEquals(List.of(), outbox);
    }

    @Test void newsOlderThanADayIsLeftOut() {
        approve(); assertEquals(List.of(), sentAt("2026-10-24T03:00:01Z"));
    }

    @Test void twoWorkersAtOnceSendOneMail() throws Exception {
        String id = approve(); pay(id, "MAIL-E"); outbox.clear();
        var runs = java.util.stream.IntStream.range(0, 4).mapToObj(i -> CompletableFuture.runAsync(mail::run)).toArray(CompletableFuture[]::new);
        CompletableFuture.allOf(runs).get(20, java.util.concurrent.TimeUnit.SECONDS);
        assertEquals(1, outbox.size(), outbox.toString());
    }
}
