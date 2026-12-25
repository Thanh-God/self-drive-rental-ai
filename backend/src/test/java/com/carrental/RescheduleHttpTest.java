package com.carrental;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.operation.service.RentalWorkflow;
import com.carrental.modules.user.service.AccountService;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.security.Actor;
import com.carrental.security.TokenService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** RENT-4: the customer moves the dates of a confirmed booking; car, branches, daily price and deposit stay. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=RescheduleTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(RescheduleHttpTest.TimeConfig.class)
class RescheduleHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:reschedule;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
        r.add("spring.datasource.username", () -> url == null ? "sa" : System.getenv("KDRIVE_TEST_DB_USER"));
        r.add("spring.datasource.password", () -> url == null ? "" : System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("app.license-photo-directory", LICENSES::toString);
    }
    static class FixtureClock extends Clock {
        Instant value = Instant.parse("2026-10-23T03:00:00Z");
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId z) { return this; }
        public Instant instant() { return value; }
    }
    @TestConfiguration
    static class TimeConfig { @Bean @Primary FixtureClock rescheduleClock() { return new FixtureClock(); } }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired FixtureClock clock;
    @Autowired LicenseService licenses;
    @Autowired BookingService bookings;
    @Autowired RentalWorkflow rental;
    @Autowired TokenService tokens;
    @Autowired AccountService accounts;
    @Autowired com.carrental.modules.contract.service.ContractService contracts;
    final ObjectMapper json = new ObjectMapper();
    final Actor user = new Actor("demo-user", "USER", "Synthetic");
    final Actor staff = new Actor("demo-staff-dn", "STAFF", "Synthetic");
    JsonNode body;

    @BeforeEach
    void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        for (String t : List.of("payment_events", "payment_refunds", "payment_transactions", "reviews", "incident_events", "incident_cases",
            "vehicle_handover_records", "invoice_items", "invoices", "contracts", "booking_status_history", "bookings"))
            jdbc.update("delete from " + t);
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE',seats=5,transmission='AUTO',inspection_expires_on=?,insurance_expires_on=? where id in ('v1','v3')",
            LocalDate.of(2030, 12, 31), LocalDate.of(2030, 12, 31));
        clock.value = Instant.parse("2026-10-23T03:00:00Z");
        var old = licenses.mine(user);
        licenses.save(user, new LicenseService.View(null, "SYNTHETIC-MOVE-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false,
            "PENDING", old == null ? 0 : old.version()));
        LicensePhotoFixture.approved(licenses, user);
    }

    String bearer(String actorId) { return "Bearer " + tokens.issue(accounts.require(actorId)); }
    int send(MockHttpServletRequestBuilder request, String actorId) throws Exception {
        if (actorId != null) request.header("Authorization", bearer(actorId));
        MockHttpServletResponse r = mvc.perform(request).andReturn().getResponse();
        byte[] bytes = r.getContentAsByteArray();
        body = bytes.length == 0 ? null : json.readTree(bytes);
        return r.getStatus();
    }
    int jsonCall(MockHttpServletRequestBuilder request, Object payload, String actorId) throws Exception {
        return send(request.contentType("application/json").content(json.writeValueAsString(payload)), actorId);
    }
    long version(String id) { return jdbc.queryForObject("select version from bookings where id=?", Long.class, id); }
    Map<String, Object> row(String id) { return jdbc.queryForMap("select end_at,rental_days,rental_total,total,extension_total,rental_balance_amount,status from bookings where id=?", id); }
    Map<String, Object> contract(String id) { return jdbc.queryForMap("select snapshot,terms_version,accepted_at,issued_at,revision,revision_history from contracts where booking_id=?", id); }
    static final Actor HN = new Actor("demo-staff-hn", "STAFF", "Synthetic");
    BookingService.View create(Actor who, String car, String from, String to, LocalDate pickup, LocalDate back) {
        var ask = new BookingService.Input(car, from, to, null, null, null, pickup, back, com.carrental.modules.booking.service.ReturnPolicy.VERSION, true);
        long total = bookings.quote(who, ask).total();
        return bookings.create(who, new BookingService.Input(car, from, to, null, null, total, pickup, back, com.carrental.modules.booking.service.ReturnPolicy.VERSION, true));
    }
    /** 26/10 -> 28/10, two days at 650.000 đ, confirmed, contract issued. */
    String confirmed(String to) {
        String id = create(user, "v1", "dn", to, LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28)).id();
        rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false));
        return id;
    }
    /** The same booking with its 390.000 đ deposit paid. */
    String withDeposit() {
        String id = confirmed("dn");
        jdbc.update("update bookings set deposit_required=true,deposit_amount=390000,deposit_policy='demo-qr-manual-30-v2',deposit_method='DEMO_QR_MANUAL' where id=?", id);
        jdbc.update("delete from contracts where booking_id=?", id);
        contracts.issueDeposit(bookings.view(bookings.require(user, id)));
        return id;
    }
    int move(String id, String from, String to, long total, String actor) throws Exception { return move(id, version(id), from, to, total, true, actor); }
    int move(String id, long version, String from, String to, long total, boolean accepted, String actor) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/reschedule"), Map.of("version", version, "pickupDate", from, "returnDate", to, "expectedTotal", total, "accepted", accepted), actor);
    }
    JsonNode quote(String id, String from, String to) throws Exception {
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", from).param("returnDate", to), "demo-user"), String.valueOf(body)); return body;
    }
    Map<String, Object> state(String id) { return jdbc.queryForMap("select start_at,end_at,rental_days,rental_total,total,deposit_amount,version,coalesce(reschedule_log,'') moves from bookings where id=?", id); }
    void refused(int expected, int actual, String text) { assertEquals(expected, actual, String.valueOf(body)); assertTrue(body.path("message").asText().contains(text), String.valueOf(body)); }
    Actor secondCustomer() {
        var account = accounts.registerUserPendingVerification("move-" + UUID.randomUUID() + "@example.test", "Other synthetic", "RescheduleTestOnly123!");
        jdbc.update("update users set email_verified_at=current_timestamp where id=?", account.id);
        var other = new Actor(account.id, "USER", "Other synthetic");
        licenses.save(other, new LicenseService.View(null, "SYNTHETIC-MOVE-2-" + account.id.substring(0, 8), "VN_2025", "B", LocalDate.of(2035, 12, 31), false, "PENDING", 0));
        LicensePhotoFixture.approved(licenses, other);
        return other;
    }

    @Test
    void datesRentAndContractFollowWhileDepositAndDailyPriceStay() throws Exception {
        String id = withDeposit(); contracts.accept(id, clock.instant());
        var first = json.readTree((String) contract(id).get("snapshot")); var before = state(id);
        jdbc.update("update vehicles set daily_price=990000 where id='v1'"); // a later list price never changes the agreed one
        var q = quote(id, "2026-11-02", "2026-11-05");
        assertTrue(q.path("problem").isNull(), q.toString());
        assertEquals(List.of(3L, 650000L, 1300000L, 1950000L, 390000L, 1560000L), List.of(q.path("rentalDays").asLong(), q.path("dailyPrice").asLong(), q.path("currentTotal").asLong(),
            q.path("total").asLong(), q.path("depositAmount").asLong(), q.path("remaining").asLong()));
        assertEquals(before, state(id), "a preview reserves and changes nothing");
        clock.value = Instant.parse("2026-10-23T04:00:00Z");
        assertEquals(200, move(id, "2026-11-02", "2026-11-05", 1950000, "demo-user"), String.valueOf(body));
        jdbc.update("update vehicles set daily_price=650000 where id='v1'");
        assertEquals("2026-11-01T17:00:00Z", body.path("startAt").asText()); assertEquals("2026-11-05T16:59:59.999999Z", body.path("endAt").asText());
        assertEquals("CONFIRMED", body.path("status").asText()); assertEquals(1950000, body.path("total").asLong()); assertEquals(390000, body.at("/deposit/amount").asLong());
        assertEquals(1560000, body.at("/rentalBalance/dueAmount").asLong(), "the difference goes into the remaining rent");
        assertEquals("2026-10-26", body.at("/reschedules/0/previousPickupDate").asText());

        var c = contract(id); var snapshot = json.readTree((String) c.get("snapshot"));
        assertEquals(2, ((Number) c.get("revision")).intValue()); assertEquals(first, json.readTree((String) c.get("revision_history")).get(0).path("snapshot"), "the exact earlier contract is kept");
        assertEquals(java.sql.Timestamp.from(clock.value), c.get("accepted_at"), "an accepted contract stays accepted");
        assertEquals(body.path("startAt"), snapshot.path("startAt")); assertEquals(body.path("endAt"), snapshot.path("endAt")); assertEquals(1560000, snapshot.path("remainingRent").asLong());
        for (String same : List.of("contractNumber", "customer", "vehiclePlate", "pickup", "return", "depositAmount", "deposit")) assertEquals(first.path(same), snapshot.path(same), same);
        String payment = snapshot.path("articles").get(1).toString();
        assertTrue(payment.contains("1.560.000 đ") && payment.contains("390.000 đ (30% tiền thuê lúc đặt)") && !payment.contains("910.000"), payment);
        var articles = snapshot.path("articles"); assertEquals("Dời ngày thuê", articles.get(articles.size() - 1).path("title").asText());
        for (int i = 2; i < articles.size() - 1; i++) assertEquals(first.path("articles").get(i), articles.get(i));

        // The old days are free for another customer and the new ones are held.
        assertNotNull(create(secondCustomer(), "v1", "dn", "dn", LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28)));
        var late = secondCustomer();
        assertThrows(com.carrental.exception.DomainException.class, () -> create(late, "v1", "dn", "dn", LocalDate.of(2026, 11, 5), LocalDate.of(2026, 11, 6)));
        // The trip then runs as usual: remaining rent, handover on the new day.
        clock.value = Instant.parse("2026-11-02T03:00:00Z");
        assertEquals(1560000, bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount());
    }

    @Test
    void aContractNotYetAcceptedStillWaitsForTheCustomer() throws Exception {
        String id = confirmed("dn");
        assertEquals(200, move(id, "2026-10-27", "2026-10-28", 650000, "demo-user"), String.valueOf(body));
        assertNull(contract(id).get("accepted_at")); assertEquals(2, ((Number) contract(id).get("revision")).intValue());
        assertEquals("CONFIRMED|Khách dời ngày nhận từ 26/10/2026 sang 27/10/2026, ngày trả từ 28/10/2026 sang 28/10/2026; tổng tiền từ 1300000 đ thành 650000 đ, tiền cọc giữ nguyên, hợp đồng được phát hành lại.",
            jdbc.queryForObject("select concat(next_status,'|',reason) from booking_status_history where booking_id=? and reason like 'Khách dời%'", String.class, id));
    }

    @Test
    void theTotalNeverDropsBelowTheDepositAndTheCustomerConfirmsWhatTheySaw() throws Exception {
        String id = withDeposit(); jdbc.update("update bookings set deposit_amount=700000 where id=?", id);
        var before = state(id);
        refused(409, move(id, "2026-10-27", "2026-10-28", 650000, "demo-user"), "thấp hơn tiền cọc");
        assertEquals(409, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", "2026-10-27").param("returnDate", "2026-10-28"), "demo-user"));
        refused(409, move(id, "2026-10-27", "2026-10-29", 1, "demo-user"), "Tổng tiền đã thay đổi");
        assertEquals(400, move(id, version(id), "2026-10-27", "2026-10-29", 1300000, false, "demo-user"));
        refused(400, move(id, "2026-10-26", "2026-10-28", 1300000, "demo-user"), "Chọn ngày khác");
        assertEquals(400, move(id, "2026-10-22", "2026-10-28", 3900000, "demo-user"), "a past day");
        assertEquals(400, move(id, "2026-10-27", "2026-10-27", 0, "demo-user"));
        assertEquals(400, move(id, "2026-10-27", "2027-01-26", 59150000, "demo-user"), "91 days");
        refused(409, move(id, version(id) - 1, "2026-10-27", "2026-10-29", 1300000, true, "demo-user"), "Đơn đã thay đổi");
        assertEquals(before, state(id));
    }

    @Test
    void onlyConfirmedBookingsADayAheadWithoutTheRestPaidAndAtMostTwice() throws Exception {
        String pending = create(user, "v1", "dn", "dn", LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28)).id();
        refused(409, move(pending, "2026-10-27", "2026-10-29", 1300000, "demo-user"), "đơn đã xác nhận");
        rental.apply(staff, pending, TestActions.forNext("CONFIRMED", version(pending), "ok", "ok", true, false));
        String id = pending;
        assertEquals(403, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-staff-dn")); assertEquals(403, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-admin"));
        assertEquals(404, move(id, "2026-10-27", "2026-10-29", 1300000, secondCustomer().id()));

        jdbc.update("update bookings set vehicle_swap_proposal='{\"status\":\"PROPOSED\",\"expiresAt\":\"2026-10-24T00:00:00Z\"}' where id=?", id);
        refused(409, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-user"), "đề nghị đổi xe");
        jdbc.update("update bookings set vehicle_swap_proposal=null,policy_version='rental-2026-09-28' where id=?", id);
        refused(409, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-user"), "kiểu cũ");
        jdbc.update("update bookings set policy_version='calendar-2026-10-17' where id=?", id);

        clock.value = Instant.parse("2026-10-24T17:00:01Z"); // a second less than 24 hours before 26/10 begins
        refused(409, move(id, "2026-10-28", "2026-10-29", 650000, "demo-user"), "24 giờ");
        clock.value = Instant.parse("2026-10-24T17:00:00Z");
        assertEquals(200, move(id, "2026-10-28", "2026-10-30", 1300000, "demo-user"), String.valueOf(body));
        assertEquals(200, move(id, "2026-10-29", "2026-10-30", 650000, "demo-user"), String.valueOf(body));
        refused(409, move(id, "2026-10-30", "2026-10-31", 650000, "demo-user"), "tối đa 2 lần");
        assertEquals(2, body == null ? 0 : json.readTree(jdbc.queryForObject("select reschedule_log from bookings where id=?", String.class, id)).size());
        assertEquals(3, ((Number) contract(id).get("revision")).intValue());
    }

    @Test
    void onceTheBranchHasTheRestTheDatesStay() throws Exception {
        String id = confirmed("dn");
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(1300000), "CASH", null, "k-" + id, version(id), true));
        var before = state(id);
        refused(409, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-user"), "đã thu phần tiền thuê còn lại");
        assertEquals(before, state(id));
    }

    @Test
    void theNewDaysMustSuitTheCarItsNextBookingsTheLicenceAndTheCustomer() throws Exception {
        String id = confirmed("dn"); var other = secondCustomer();
        String next = create(other, "v1", "dn", "dn", LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 3)).id();
        var before = state(id);
        assertTrue(quote(id, "2026-10-31", "2026-11-01").path("problem").asText().contains("giữ tạm"), String.valueOf(body));
        rental.apply(staff, next, TestActions.forNext("CONFIRMED", version(next), "ok", "ok", true, false));
        assertFalse(quote(id, "2026-10-31", "2026-11-01").path("problem").isNull());
        refused(409, move(id, "2026-10-31", "2026-11-01", 650000, "demo-user"), "trùng");
        jdbc.update("update vehicles set insurance_expires_on='2026-10-29' where id='v1'");
        refused(409, move(id, "2026-10-28", "2026-10-30", 1300000, "demo-user"), "Hạn bảo hiểm");
        jdbc.update("update vehicles set insurance_expires_on='2030-12-31',status='MAINTENANCE' where id='v1'");
        refused(409, move(id, "2026-10-28", "2026-10-30", 1300000, "demo-user"), "bảo trì");
        jdbc.update("update vehicles set status='ACTIVE' where id='v1'"); jdbc.update("update driver_licenses set expires_on='2026-10-29' where user_id='demo-user'");
        assertTrue(quote(id, "2026-10-28", "2026-10-30").path("problem").asText().contains("GPLX"));
        refused(400, move(id, "2026-10-28", "2026-10-30", 1300000, "demo-user"), "GPLX");
        jdbc.update("update driver_licenses set expires_on='2035-12-31' where user_id='demo-user'");
        create(user, "v3", "dn", "dn", LocalDate.of(2026, 11, 10), LocalDate.of(2026, 11, 12));
        refused(409, move(id, "2026-11-11", "2026-11-13", 1300000, "demo-user"), "trùng thời gian thuê");
        assertEquals(before, state(id));
        // Touching its own old days is not a conflict.
        assertEquals(200, move(id, "2026-10-27", "2026-10-31", 2600000, "demo-user"), String.valueOf(body));
    }

    @Test
    void aOneWayBookingCannotJumpBehindOneThatNeedsTheCarHere() throws Exception {
        String id = confirmed("hn");
        String next = create(secondCustomer(), "v1", "hn", "hn", LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 3)).id();
        assertEquals("PENDING", jdbc.queryForObject("select status from bookings where id=?", String.class, next));
        assertFalse(quote(id, "2026-11-05", "2026-11-07").path("problem").isNull(), "the next customer collects the car in Hanoi");
        long total = body.path("total").asLong(); var before = state(id);
        assertEquals(409, move(id, "2026-11-05", "2026-11-07", total, "demo-user")); assertEquals(before, state(id));
    }

    @Test
    void anHourThatHasPassedIsNotKeptForToday() throws Exception {
        String id = confirmed("dn"); jdbc.update("update bookings set pickup_time='09:00',return_time='10:30' where id=?", id);
        assertEquals(200, move(id, "2026-10-23", "2026-10-25", 1300000, "demo-user"), String.valueOf(body)); // it is 10:00
        assertTrue(body.path("pickupTime").isMissingNode()); assertEquals("10:30", body.path("returnTime").asText());
    }

    @Test
    void conditionPhotosOfTheOldDayAreTakenAgain() throws Exception {
        String id = confirmed("dn"); jdbc.update("update bookings set condition_set='{\"id\":\"old\"}' where id=?", id);
        assertEquals(200, move(id, "2026-10-27", "2026-10-29", 1300000, "demo-user"), String.valueOf(body));
        assertNull(jdbc.queryForObject("select condition_set from bookings where id=?", String.class, id));
        assertFalse(body.path("reschedules").toString().contains("conditionSetBefore"));
        assertTrue(jdbc.queryForObject("select reschedule_log from bookings where id=?", String.class, id).contains("conditionSetBefore"));
    }

    @Test
    void twoChangesAtOnceKeepOne() throws Exception {
        String id = confirmed("dn"); long version = version(id); String token = bearer("demo-user");
        var runs = java.util.stream.Stream.of("2026-10-27", "2026-10-28").map(from -> java.util.concurrent.CompletableFuture.supplyAsync(() -> {
            try {
                return mvc.perform(post("/api/v1/bookings/" + id + "/reschedule").header("Authorization", token).contentType("application/json").content(json.writeValueAsString(
                    Map.of("version", version, "pickupDate", from, "returnDate", "2026-10-" + (Integer.parseInt(from.substring(8)) + 2), "expectedTotal", 1300000, "accepted", true)))).andReturn().getResponse().getStatus();
            } catch (Exception e) { throw new IllegalStateException(e); }
        })).toList();
        assertEquals(List.of(200, 409), runs.stream().map(java.util.concurrent.CompletableFuture::join).sorted().toList());
        assertEquals(2, ((Number) contract(id).get("revision")).intValue());
    }
}
