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

/** PRICE-1: discounts from 7, 14 and 30 days follow the list kept with the booking, through every later price of that booking. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=ExtensionTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(LongRentalDiscountHttpTest.TimeConfig.class)
class LongRentalDiscountHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:longrental;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
        jdbc.update("update vehicle_categories set discount_7_days=5,discount_14_days=10,discount_30_days=15");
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
    static final LocalDate PICKUP = LocalDate.of(2026, 10, 26);
    String booked(int days) { return create(user, "v1", "dn", "dn", PICKUP, PICKUP.plusDays(days)).id(); }
    String confirmed(int days) {
        String id = booked(days);
        rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false));
        contracts.accept(id, clock.instant());
        return id;
    }
    String onTrip(int days) {
        String id = confirmed(days);
        clock.value = Instant.parse("2026-10-26T03:00:00Z");
        long due = bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount();
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(due), "CASH", null, "k-" + id, version(id), true));
        rental.apply(staff, id, TestActions.handover(version(id), "ok", "ok", true, false));
        return id;
    }
    JsonNode quote(int days) throws Exception { return quote(PICKUP, days); }
    JsonNode quote(LocalDate pickup, int days) throws Exception {
        assertEquals(200, jsonCall(post("/api/v1/bookings/quote"), Map.of("vehicleId", "v1", "pickupBranchId", "dn", "returnBranchId", "dn", "pickupDate", pickup.toString(), "returnDate", pickup.plusDays(days).toString()), "demo-user"), String.valueOf(body));
        return body;
    }
    JsonNode snapshot(String id) throws Exception { return json.readTree((String) contract(id).get("snapshot")); }
    String category() { return jdbc.queryForObject("select category_id from vehicles where id='v1'", String.class); }
    JsonNode categoryRow() throws Exception {
        assertEquals(200, send(get("/api/v1/admin/vehicle-categories"), "demo-admin"));
        for (var row : body) if (row.path("id").asText().equals(category())) return row;
        throw new AssertionError(body);
    }
    int discounts(Object d7, Object d14, Object d30, String revision, String actor) throws Exception {
        var input = new HashMap<String, Object>(); input.put("days7", d7); input.put("days14", d14); input.put("days30", d30); input.put("expectedRevision", revision);
        return jsonCall(put("/api/v1/admin/vehicle-categories/" + category() + "/discounts"), input, actor);
    }
    void refused(int expected, int actual, String text) { assertEquals(expected, actual, String.valueOf(body)); assertTrue(body.path("message").asText().contains(text), String.valueOf(body)); }

    @Test void eachStepPricesTheWholeTripTheSameInQuoteAndSearch() throws Exception {
        // 650.000 đ a day: days, percent, rent.
        for (long[] c : new long[][]{{6, 0, 3_900_000}, {7, 5, 4_322_500}, {13, 5, 8_027_500}, {14, 10, 8_190_000}, {29, 10, 16_965_000}, {30, 15, 16_575_000}}) {
            var q = quote((int) c[0]);
            assertEquals(List.of(c[1], c[2], c[2], 650_000 * c[0] - c[2]), List.of(q.at("/longRental/percent").asLong(), q.path("rentalTotal").asLong(), q.path("total").asLong(), q.at("/longRental/amount").asLong()), c[0] + " days");
            assertEquals(650000, q.path("dailyPrice").asLong()); assertEquals(650000, q.at("/returnPolicy/terms/dailyPriceVnd").asLong(), "late days use the full daily price");
            assertEquals(200, send(get("/api/v1/vehicles/search").param("pickupDate", PICKUP.toString()).param("returnDate", PICKUP.plusDays(c[0]).toString()).param("pickupBranchId", "dn").param("returnBranchId", "dn"), null));
            boolean found = false;
            for (var item : body.path("items")) if ("v1".equals(item.at("/vehicle/id").asText())) { found = true; assertEquals(c[2], item.path("total").asLong(), c[0] + " days in search"); }
            assertTrue(found);
        }
        assertEquals("{\"days7\":5,\"days14\":10,\"days30\":15}", quote(6).at("/longRental/discounts").toString(), "a short trip still tells what a longer one would get");
        jdbc.update("update vehicles set daily_price=333333 where id='v1'");
        try { assertEquals(2_216_665, quote(7).path("rentalTotal").asLong(), "the discount is rounded down to a whole dong"); }
        finally { jdbc.update("update vehicles set daily_price=650000 where id='v1'"); }
    }

    @Test void theDepositIsThirtyPercentOfTheDiscountedRent() {
        var service = org.springframework.test.util.AopTestUtils.<BookingService>getUltimateTargetObject(bookings);
        org.springframework.test.util.ReflectionTestUtils.setField(service, "depositEnabled", true);
        try {
            var view = bookings.quote(user, new BookingService.Input("v1", "dn", "dn", null, null, null, PICKUP, PICKUP.plusDays(7), com.carrental.modules.booking.service.ReturnPolicy.VERSION, true));
            assertEquals(1_296_750, view.deposit().amount());
        } finally { org.springframework.test.util.ReflectionTestUtils.setField(service, "depositEnabled", false); }
    }

    @Test void onlyAdminEditsTheListAndBookingsAlreadyMadeKeepTheirs() throws Exception {
        var later = LocalDate.of(2026, 12, 1);
        String id = confirmed(7), first = categoryRow().path("revision").asText();
        assertEquals(15, categoryRow().at("/discounts/days30").asInt());
        for (String other : List.of("demo-user", "demo-staff-dn")) assertEquals(403, discounts(1, 1, 1, first, other));
        for (Object wrong : List.of(0, -5, 1.5, 51)) refused(400, discounts(wrong, null, null, first, "demo-admin"), "từ 1 đến 50");
        refused(400, discounts(10, 5, null, first, "demo-admin"), "không được giảm ít hơn");
        refused(400, discounts(10, null, 5, first, "demo-admin"), "không được giảm ít hơn");
        assertEquals(5, jdbc.queryForObject("select discount_7_days from vehicle_categories where id=?", Integer.class, category()), "refused lists change nothing");
        assertEquals(200, discounts(null, 20, null, first, "demo-admin"), String.valueOf(body));
        assertEquals("{\"days14\":20}", body.path("discounts").toString());
        refused(409, discounts(1, 1, 1, first, "demo-admin"), "đã thay đổi");
        assertEquals(List.of(0L, 20L, 20L), List.of(quote(later, 7).at("/longRental/percent").asLong(), quote(later, 14).at("/longRental/percent").asLong(), quote(later, 30).at("/longRental/percent").asLong()));

        // The earlier booking: same price, and moving it to 14 days uses its own 10%, not the new 20%.
        assertEquals(4_322_500, bookings.view(bookings.require(user, id)).total());
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", "2026-11-02").param("returnDate", "2026-11-16"), "demo-user"));
        assertEquals(List.of(10L, 8_190_000L), List.of(body.path("discountPercent").asLong(), body.path("total").asLong()));
        assertEquals(200, discounts(null, null, null, categoryRow().path("revision").asText(), "demo-admin"));
        assertFalse(categoryRow().has("discounts")); assertFalse(quote(later, 30).has("longRental"));
    }

    @Test void aBookingFromBeforeTheDiscountsNeverGetsOne() throws Exception {
        String id = confirmed(2);
        jdbc.update("update bookings set long_rental_discounts=null,discount_percent=0 where id=?", id);
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", "2026-11-02").param("returnDate", "2026-11-09"), "demo-user"));
        assertEquals(List.of(0L, 4_550_000L), List.of(body.path("discountPercent").asLong(), body.path("total").asLong()));
        assertEquals(200, send(get("/api/v1/bookings/" + id), "demo-user")); assertFalse(body.path("booking").has("longRental"));
    }

    @Test void movingTheDatesRecalculatesThePercentAndTheContract() throws Exception {
        String id = confirmed(7); var signed = snapshot(id);
        assertEquals(List.of(5L, 227_500L, 4_322_500L), List.of(signed.at("/rentalDiscount/percent").asLong(), signed.at("/rentalDiscount/amount").asLong(), signed.path("rentalTotal").asLong()));
        for (Object[] c : new Object[][]{{"2026-11-08", 6, 0L, 3_900_000L}, {"2026-11-16", 14, 10L, 8_190_000L}}) {
            assertEquals(200, jsonCall(post("/api/v1/bookings/" + id + "/reschedule"), Map.of("version", version(id), "pickupDate", "2026-11-02", "returnDate", c[0], "expectedTotal", c[3], "accepted", true), "demo-user"), String.valueOf(body));
            assertEquals(List.of(c[1], c[2], c[3]), List.of(body.path("rentalDays").asInt(), body.at("/longRental/percent").asLong(), body.path("total").asLong()));
            var now = snapshot(id);
            assertEquals(c[3], now.path("rentalTotal").asLong()); assertEquals((long) c[2] > 0, now.has("rentalDiscount"), "no discount row without a discount");
        }
        assertEquals(910_000, snapshot(id).at("/rentalDiscount/amount").asLong());
    }

    @Test void extraDaysKeepThePercentWhileLateDaysPayTheFullPrice() throws Exception {
        String id = onTrip(7), day = "2026-11-04";
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/extension/quote").param("returnDate", day), "demo-user"));
        assertEquals(List.of(5L, 1_235_000L, 5_557_500L), List.of(body.path("discountPercent").asLong(), body.path("amount").asLong(), body.path("newTotal").asLong()));
        String url = "/api/v1/bookings/" + id + "/extension";
        refused(409, jsonCall(post(url), Map.of("version", version(id), "returnDate", day, "expectedAmount", 1_300_000, "accepted", true), "demo-user"), "đã thay đổi");
        assertEquals(200, jsonCall(post(url), Map.of("version", version(id), "returnDate", day, "expectedAmount", 1_235_000, "accepted", true), "demo-user"), String.valueOf(body));
        String step = url + "/" + body.at("/extension/id").asText();
        assertEquals(200, jsonCall(post(step + "/approve"), Map.of("version", version(id)), "demo-staff-dn"), String.valueOf(body));
        assertEquals(200, jsonCall(post(step + "/payment"), Map.of("version", version(id), "amountVnd", 1_235_000, "method", "CASH", "confirmed", true), "demo-staff-dn"), String.valueOf(body));
        assertEquals(List.of(9L, 5L, 292_500L, 5_557_500L), List.of(body.path("rentalDays").asLong(), body.at("/longRental/percent").asLong(), body.at("/longRental/amount").asLong(), body.path("total").asLong()));
        assertEquals(292_500, snapshot(id).at("/rentalDiscount/amount").asLong());
        assertTrue(snapshot(id).path("articles").toString().contains("giảm 5% thuê dài ngày"));

        clock.value = Instant.parse("2026-11-05T03:00:00Z");
        assertEquals(715_000, bookings.returnPreview(staff, id).assessment().amountVnd(), "one late day: 110% of the full daily price");
        clock.value = Instant.parse("2026-11-04T03:00:00Z");
        var preview = bookings.returnPreview(staff, id);
        rental.apply(staff, id, new BookingService.Action("RETURNED", version(id), "ok", "ok", true, false, null, preview.assessment().actualReturnDate(), 0L, TestActions.HANDOVER_FUEL, TestActions.RETURN_KM));
        rental.apply(staff, id, TestActions.forNext("COMPLETED", version(id), "ok", "ok", true, false));
        var invoice = jdbc.queryForMap("select total,snapshot from invoices where booking_id=?", id);
        assertEquals(5_557_500L, ((Number) invoice.get("total")).longValue());
        assertEquals(292_500, json.readTree((String) invoice.get("snapshot")).at("/rentalDiscount/amount").asLong());
        assertEquals(5_557_500L, jdbc.queryForObject("select sum(amount) from invoice_items where invoice_id=(select id from invoices where booking_id=?)", Long.class, id));
    }
}
