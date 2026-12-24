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

/** NV8 (user decision 25/12/2026): keeping the car longer — request, approval, recorded money, new return day and contract revision. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=ExtensionTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(ExtensionHttpTest.TimeConfig.class)
class ExtensionHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:extension;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
    static class TimeConfig { @Bean @Primary FixtureClock extensionClock() { return new FixtureClock(); } }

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
        licenses.save(user, new LicenseService.View(null, "SYNTHETIC-EXT-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false,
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
    /** 26/10 -> 28/10, two days at 650.000 đ, accepted contract, rent recorded, car handed over on 26/10. */
    String onTrip(String to) {
        String id = create(user, "v1", "dn", to, LocalDate.of(2026, 10, 26), LocalDate.of(2026, 10, 28)).id();
        rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false));
        contracts.accept(id, clock.instant());
        clock.value = Instant.parse("2026-10-26T03:00:00Z");
        long due = bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount();
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(due), "CASH", null, "k-" + id, version(id), true));
        rental.apply(staff, id, TestActions.handover(version(id), "ok", "ok", true, false));
        clock.value = Instant.parse("2026-10-27T03:00:00Z");
        return id;
    }
    int ask(String id, String day, long amount, String actor) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/extension"), Map.of("version", version(id), "returnDate", day, "expectedAmount", amount, "accepted", true), actor);
    }
    int step(String id, String verb, String actor) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/extension/" + request(id).path("id").asText() + "/" + verb), Map.of("version", version(id), "reason", "Xe cần về kiểm tra"), actor);
    }
    int pay(String id, long amount, String method, String actor) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/extension/" + request(id).path("id").asText() + "/payment"),
            Map.of("version", version(id), "amountVnd", amount, "method", method, "confirmed", true), actor);
    }
    JsonNode request(String id) throws Exception { return json.readTree(jdbc.queryForObject("select extension_request from bookings where id=?", String.class, id)); }
    JsonNode quote(String id, String day) throws Exception {
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/extension/quote").param("returnDate", day), "demo-user"), String.valueOf(body)); return body;
    }
    void refused(int expected, int actual, String text) { assertEquals(expected, actual, String.valueOf(body)); assertTrue(body.path("message").asText().contains(text), String.valueOf(body)); }
    Actor secondCustomer() {
        var account = accounts.registerUserPendingVerification("ext-" + UUID.randomUUID() + "@example.test", "Other synthetic", "ExtensionTestOnly123!");
        jdbc.update("update users set email_verified_at=current_timestamp where id=?", account.id);
        var other = new Actor(account.id, "USER", "Other synthetic");
        licenses.save(other, new LicenseService.View(null, "SYNTHETIC-EXT-2-" + account.id.substring(0, 8), "VN_2025", "B", LocalDate.of(2035, 12, 31), false, "PENDING", 0));
        LicensePhotoFixture.approved(licenses, other);
        return other;
    }

    @Test
    void onlyRecordedMoneyMovesTheReturnDayAndReissuesTheContract() throws Exception {
        String id = onTrip("dn");
        var before = row(id); var first = contract(id);
        var q = quote(id, "2026-10-30");
        assertEquals(2, q.path("extraDays").asInt()); assertEquals(1300000, q.path("amount").asLong(), "the agreed daily price, no 10% penalty");
        assertEquals(2600000, q.path("newTotal").asLong()); assertTrue(q.path("problem").isNull(), q.toString());
        jdbc.update("update vehicles set daily_price=990000 where id='v1'"); // a later list price never changes the agreed one
        assertEquals(200, ask(id, "2026-10-30", 1300000, "demo-user"), String.valueOf(body));
        jdbc.update("update vehicles set daily_price=650000 where id='v1'");
        assertEquals("REQUESTED", body.at("/extension/status").asText());
        refused(409, pay(id, 1300000, "CASH", "demo-staff-dn"), "không còn ở bước này");
        assertEquals(200, step(id, "approve", "demo-staff-dn"), String.valueOf(body));
        assertEquals("2026-10-28T03:00:00Z", body.at("/extension/payBy").asText(), "24 hours to pay");
        assertEquals(before, row(id), "a request or an approval changes no date and no money"); assertEquals(1, ((Number) contract(id).get("revision")).intValue());

        refused(409, pay(id, 1299999, "CASH", "demo-staff-dn"), "đúng bằng");
        refused(400, pay(id, 1300000, "BANK_TRANSFER", "demo-staff-dn"), "mã tham chiếu");
        assertEquals(before, row(id));
        assertEquals(200, pay(id, 1300000, "CASH", "demo-staff-dn"), String.valueOf(body));
        assertEquals("APPLIED", body.at("/extension/status").asText()); assertEquals("2026-10-30T16:59:59.999999Z", body.path("endAt").asText());
        assertEquals(4, body.path("rentalDays").asInt()); assertEquals(2600000, body.path("total").asLong()); assertEquals(2600000, body.path("rentalTotal").asLong());
        assertEquals(1300000, body.at("/rentalBalance/dueAmount").asLong(), "the original rent stays what was recorded before handover");
        assertEquals("RECORDED", body.at("/rentalBalance/status").asText());
        assertFalse(body.path("extension").toString().contains("demo-staff"), "no internal staff id for the customer");

        var now = contract(id); var snapshot = json.readTree((String) now.get("snapshot"));
        assertEquals(2, ((Number) now.get("revision")).intValue()); assertEquals(first.get("terms_version"), now.get("terms_version"));
        assertEquals(java.sql.Timestamp.from(Instant.parse("2026-10-27T03:00:00Z")), now.get("accepted_at"), "agreed with the request itself");
        assertEquals(body.path("endAt"), snapshot.path("endAt"), "the contract shows the booking's new return day");
        assertEquals(4, snapshot.path("rentalDays").asInt()); assertEquals(2600000, snapshot.path("total").asLong());
        var old = json.readTree((String) first.get("snapshot"));
        for (String same : List.of("contractNumber", "customer", "vehicle", "vehiclePlate", "pickup", "return", "remainingRent", "depositAmount", "startAt"))
            assertEquals(old.path(same), snapshot.path(same), same);
        var last = snapshot.path("articles").get(snapshot.path("articles").size() - 1);
        assertEquals("Gia hạn thuê", last.path("title").asText()); assertTrue(last.path("clauses").get(0).asText().contains("28/10/2026 sang 30/10/2026"), last.toString());
        assertEquals(old, json.readTree((String) now.get("revision_history")).get(0).path("snapshot"), "the exact earlier contract is kept");
        refused(409, pay(id, 1300000, "CASH", "demo-staff-dn"), "không còn ở bước này");

        // Returned on the new day: on time, and the invoice carries the whole agreed rent.
        clock.value = Instant.parse("2026-10-30T10:00:00Z");
        var preview = bookings.returnPreview(staff, id);
        assertEquals("ON_TIME", preview.assessment().timing());
        rental.apply(staff, id, new BookingService.Action("RETURNED", version(id), "ok", "ok", true, false, null, preview.assessment().actualReturnDate(), 0L, TestActions.RETURN_FUEL, TestActions.RETURN_KM));
        rental.apply(staff, id, TestActions.forNext("COMPLETED", version(id), "ok", "ok", true, false));
        var invoice = jdbc.queryForMap("select total,snapshot from invoices where booking_id=?", id);
        assertEquals(2600000, ((Number) invoice.get("total")).longValue());
        assertEquals(1300000, json.readTree((String) invoice.get("snapshot")).at("/extension/amount").asLong());
    }

    @Test
    void theNextBookingIsNeverDisplacedAndAnApprovalReservesTheDays() throws Exception {
        String id = onTrip("dn"); var other = secondCustomer();
        String next = create(other, "v1", "dn", "dn", LocalDate.of(2026, 10, 31), LocalDate.of(2026, 11, 1)).id();
        rental.apply(staff, next, TestActions.forNext("CONFIRMED", version(next), "ok", "ok", true, false));
        assertTrue(quote(id, "2026-10-31").path("problem").asText().contains("31/10/2026"), String.valueOf(body));
        refused(409, ask(id, "2026-10-31", 1950000, "demo-user"), "31/10/2026");
        assertEquals(200, ask(id, "2026-10-30", 1300000, "demo-user"), String.valueOf(body));

        // Only asked: the days are still free for someone else, and then the approval must refuse.
        String rival = create(secondCustomer(), "v1", "dn", "dn", LocalDate.of(2026, 10, 29), LocalDate.of(2026, 10, 30)).id();
        refused(409, step(id, "approve", "demo-staff-dn"), "29/10/2026");
        jdbc.update("update bookings set status='CANCELLED' where id=?", rival);
        assertEquals(200, step(id, "approve", "demo-staff-dn"), String.valueOf(body));
        var late = secondCustomer();
        assertThrows(com.carrental.exception.DomainException.class, () -> create(late, "v1", "dn", "dn", LocalDate.of(2026, 10, 29), LocalDate.of(2026, 10, 30)), "approved days are held");
        assertEquals(200, send(get("/api/v1/vehicles/search?pickupDate=2026-10-29&returnDate=2026-10-30&pickupBranchId=dn&returnBranchId=dn"), null), String.valueOf(body));
        assertFalse(body.toString().contains("\"id\":\"v1\""), "search hides the car too");
        // The deadline passes unpaid: the days are free again and the booking is as before.
        clock.value = Instant.parse("2026-10-28T03:00:00Z");
        refused(409, pay(id, 1300000, "CASH", "demo-staff-dn"), "hết hạn");
        assertEquals("EXPIRED", bookings.view(bookings.require(user, id)).extension().get("status"));
        assertNotNull(create(late, "v1", "dn", "dn", LocalDate.of(2026, 10, 29), LocalDate.of(2026, 10, 30)));
        assertEquals("CONFIRMED", jdbc.queryForObject("select status from bookings where id=?", String.class, next));
    }

    @Test
    void requestRulesProtectDatesPapersLicenceAndLateReturns() throws Exception {
        String id = onTrip("dn"); var before = row(id);
        refused(400, ask(id, "2026-10-28", 0, "demo-user"), "phải sau ngày trả hiện tại");
        refused(400, ask(id, "2027-01-25", 57850000, "demo-user"), "tối đa 90 ngày");
        refused(409, ask(id, "2026-10-29", 1, "demo-user"), "Số tiền gia hạn đã thay đổi");
        assertEquals(400, jsonCall(post("/api/v1/bookings/" + id + "/extension"), Map.of("version", version(id), "returnDate", "2026-10-29", "expectedAmount", 650000, "accepted", false), "demo-user"));
        jdbc.update("update vehicles set insurance_expires_on='2026-10-28' where id='v1'");
        assertTrue(quote(id, "2026-10-29").path("problem").asText().contains("Hạn bảo hiểm"));
        refused(409, ask(id, "2026-10-29", 650000, "demo-user"), "Hạn bảo hiểm");
        jdbc.update("update vehicles set insurance_expires_on='2030-12-31' where id='v1'");
        jdbc.update("update driver_licenses set expires_on='2026-10-28' where user_id='demo-user'");
        assertTrue(quote(id, "2026-10-29").path("problem").asText().contains("GPLX"), String.valueOf(body));
        refused(400, ask(id, "2026-10-29", 650000, "demo-user"), "GPLX");
        jdbc.update("update driver_licenses set expires_on='2035-12-31' where user_id='demo-user'");
        // Last second of the return day still works; the next second is a late return.
        clock.value = Instant.parse("2026-10-28T16:59:59Z");
        assertEquals(200, ask(id, "2026-10-29", 650000, "demo-user"), String.valueOf(body));
        assertEquals(200, step(id, "approve", "demo-staff-dn")); assertEquals("2026-10-28T17:00:00Z", body.at("/extension/payBy").asText(), "never past the return day");
        clock.value = Instant.parse("2026-10-28T17:00:00Z");
        refused(409, pay(id, 650000, "CASH", "demo-staff-dn"), "hết hạn");
        refused(409, ask(id, "2026-10-30", 1300000, "demo-user"), "Đã hết ngày trả");
        assertEquals(before, row(id));
    }

    @Test
    void aCarBlockedForMaintenanceCannotBeKeptLongerAtAnyStep() throws Exception {
        String id = onTrip("dn"); var before = row(id);
        String block = "update vehicles set status='MAINTENANCE' where id='v1'", free = "update vehicles set status='ACTIVE' where id='v1'";
        jdbc.update(block);
        assertTrue(quote(id, "2026-10-29").path("problem").asText().contains("bảo trì"), String.valueOf(body));
        refused(409, ask(id, "2026-10-29", 650000, "demo-user"), "bảo trì");
        jdbc.update(free); assertEquals(200, ask(id, "2026-10-29", 650000, "demo-user"), String.valueOf(body));
        jdbc.update(block); refused(409, step(id, "approve", "demo-staff-dn"), "bảo trì");
        jdbc.update(free); assertEquals(200, step(id, "approve", "demo-staff-dn"), String.valueOf(body));
        jdbc.update(block); refused(409, pay(id, 650000, "CASH", "demo-staff-dn"), "bảo trì");
        assertEquals(before, row(id)); assertEquals("APPROVED", request(id).path("status").asText());
        assertEquals(200, step(id, "reject", "demo-staff-dn"), "Staff can still close the request");
        jdbc.update(free);
    }

    @Test
    void withdrawnRejectedAndRepeatedRequestsKeepTheirHistory() throws Exception {
        String id = onTrip("dn");
        assertEquals(200, ask(id, "2026-10-29", 650000, "demo-user")); refused(409, ask(id, "2026-10-30", 1300000, "demo-user"), "chưa xong");
        assertEquals(200, step(id, "withdraw", "demo-user")); assertEquals("WITHDRAWN", request(id).path("status").asText());
        assertEquals(200, ask(id, "2026-10-29", 650000, "demo-user")); assertEquals(200, step(id, "approve", "demo-staff-dn"));
        assertEquals(200, step(id, "reject", "demo-staff-dn"), "Staff may still refuse before the money is recorded");
        assertEquals("Xe cần về kiểm tra", body.at("/extension/closeReason").asText());
        assertEquals(1, ((Number) contract(id).get("revision")).intValue());
        for (int i = 0; i < 3; i++) {
            assertEquals(200, ask(id, "2026-10-" + (29 + i), 650000, "demo-user"), String.valueOf(body));
            assertEquals(200, step(id, "approve", "demo-staff-dn"), String.valueOf(body)); assertEquals(200, pay(id, 650000, "CASH", "demo-staff-dn"), String.valueOf(body));
        }
        refused(409, ask(id, "2026-11-01", 650000, "demo-user"), "tối đa 3 lần");
        var after = row(id); assertEquals(3250000L, ((Number) after.get("total")).longValue()); assertEquals(1950000L, ((Number) after.get("extension_total")).longValue());
        var c = contract(id); assertEquals(4, ((Number) c.get("revision")).intValue());
        assertTrue(((String) c.get("revision_history")).getBytes(java.nio.charset.StandardCharsets.UTF_8).length < 50000, "three extensions leave room for a car swap revision");
        var last = json.readTree((String) c.get("snapshot")).path("articles"); assertEquals(3, last.get(last.size() - 1).path("clauses").size());
        assertEquals(4, json.readTree(jdbc.queryForObject("select extension_history from bookings where id=?", String.class, id)).size());
    }

    @Test
    void oneWayTripsAreHandledByTheReturnBranchAndAnUnfinishedRequestDiesWithTheReturn() throws Exception {
        String id = onTrip("hn");
        assertEquals(200, ask(id, "2026-10-29", 650000, "demo-user"), String.valueOf(body));
        assertEquals(403, step(id, "approve", "demo-staff-dn"), "the pickup branch reads the booking but does not decide"); assertEquals(403, step(id, "approve", "demo-admin"));
        assertEquals(200, step(id, "approve", "demo-staff-hn"), String.valueOf(body));
        var preview = bookings.returnPreview(HN, id);
        rental.apply(HN, id, new BookingService.Action("RETURNED", version(id), "ok", "ok", true, false, null, preview.assessment().actualReturnDate(), 0L, TestActions.RETURN_FUEL, TestActions.RETURN_KM));
        assertEquals("EXPIRED", bookings.view(bookings.require(user, id)).extension().get("status"));
        refused(409, pay(id, 650000, "CASH", "demo-staff-hn"), "hết hạn");
        refused(409, ask(id, "2026-10-30", 1300000, "demo-user"), "đang thuê");
    }
}
