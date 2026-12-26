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
@Import(WeekendHolidayPriceHttpTest.TimeConfig.class)
class WeekendHolidayPriceHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:weekendprice;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
        jdbc.update("update vehicle_categories set discount_7_days=5,discount_14_days=10,discount_30_days=15,weekend_percent=10,holiday_percent=20");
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
    int rates(Object weekend, Object holiday, String revision, String actor) throws Exception {
        var input = new HashMap<String, Object>(); input.put("weekend", weekend); input.put("holiday", holiday); input.put("expectedRevision", revision);
        return jsonCall(put("/api/v1/admin/vehicle-categories/" + category() + "/day-rates"), input, actor);
    }
    void refused(int expected, int actual, String text) { assertEquals(expected, actual, String.valueOf(body)); assertTrue(body.path("message").asText().contains(text), String.valueOf(body)); }

    static final LocalDate FRIDAY = LocalDate.of(2026, 10, 30);
    static String groups(JsonNode prices) {
        var text = new ArrayList<String>();
        for (var g : prices.path("groups")) text.add(g.path("days").asInt() + " " + g.path("label").asText() + " " + g.path("dailyPrice").asLong() + " " + g.path("amount").asLong());
        return String.join("; ", text);
    }
    JsonNode searched(LocalDate pickup, int days) throws Exception {
        assertEquals(200, send(get("/api/v1/vehicles/search").param("pickupDate", pickup.toString()).param("returnDate", pickup.plusDays(days).toString()).param("pickupBranchId", "dn").param("returnBranchId", "dn"), null));
        for (var item : body.path("items")) if ("v1".equals(item.at("/vehicle/id").asText())) return item;
        throw new AssertionError(body);
    }
    @org.junit.jupiter.api.AfterEach void noRatesForOtherTests() { jdbc.update("update vehicle_categories set weekend_percent=null,holiday_percent=null"); }

    @Test void withoutPercentsEveryPriceIsTheOldOne() throws Exception {
        for (long daily : new long[]{1, 333_333, 650_000, 100_000_000}) for (int days : new int[]{1, 6, 7, 14, 30, 90}) for (int percent : new int[]{0, 5, 15, 50}) {
            long full = daily * days;
            var price = com.carrental.modules.booking.service.RentalPrice.of(daily, LocalDate.of(2027, 1, 29), days, null, percent);
            assertEquals(full - full * percent / 100, price.rent(), daily + " x " + days + " -" + percent + "%");
            assertNull(price.save()); assertNull(price.view(null));
        }
        jdbc.update("update vehicle_categories set weekend_percent=null,holiday_percent=null");
        var q = quote(LocalDate.of(2027, 2, 4), 7);
        assertEquals(4_322_500, q.path("total").asLong(), "Tet week without percents"); assertFalse(q.has("dayPrices"));
        assertFalse(searched(FRIDAY, 3).has("dayPrices"));
    }

    @Test void paidDaysRunFromThePickupDayToTheDayBeforeTheReturn() throws Exception {
        // Friday to Monday pays Friday, Saturday and Sunday; the return day costs nothing, a weekend day or not.
        var q = quote(FRIDAY, 3);
        assertEquals(List.of(2_080_000L, 2_080_000L, 130_000L), List.of(q.path("rentalTotal").asLong(), q.path("total").asLong(), q.at("/dayPrices/surcharge").asLong()));
        assertEquals("1 Ngày thường 650000 650000; 2 Cuối tuần +10% 715000 1430000", groups(q.path("dayPrices")));
        assertEquals(650_000, quote(FRIDAY, 1).path("total").asLong(), "Saturday is only the return day");
        assertEquals(1_430_000, quote(FRIDAY.plusDays(1), 2).path("total").asLong()); assertEquals("2 Cuối tuần +10% 715000 1430000", groups(body.path("dayPrices")));
        assertEquals("1 Ngày thường 650000 650000", groups(quote(PICKUP, 1).path("dayPrices")), "a plain day still tells the percents");
        var found = searched(FRIDAY, 3);
        assertEquals(2_080_000, found.path("total").asLong(), "search and quote agree"); assertEquals(groups(q.path("dayPrices")), groups(found.path("dayPrices")));
        assertEquals(650_000, q.at("/returnPolicy/terms/dailyPriceVnd").asLong(), "late days use the plain daily price");
        jdbc.update("update vehicles set daily_price=333333 where id='v1'");
        try { assertEquals(333_333 + 2 * 366_666, quote(FRIDAY, 3).path("total").asLong(), "each day's part is rounded down to a whole dong"); }
        finally { jdbc.update("update vehicles set daily_price=650000 where id='v1'"); }
    }

    @Test void theHigherPercentWinsAndTheLongDiscountComesAfter() throws Exception {
        // 04-10/02/2027 is Tet and holds a weekend; 03/02 is a plain Wednesday, 13-14/02 a plain weekend.
        var q = quote(LocalDate.of(2027, 2, 3), 13);
        assertEquals("4 Ngày thường 650000 2600000; 2 Cuối tuần +10% 715000 1430000; 7 Ngày lễ +20% (Tết Nguyên đán) 780000 5460000", groups(q.path("dayPrices")));
        assertEquals(List.of(9_015_500L, 474_500L), List.of(q.path("rentalTotal").asLong(), q.at("/longRental/amount").asLong()));
        assertEquals(9_015_500, searched(LocalDate.of(2027, 2, 3), 13).path("total").asLong());
        jdbc.update("update vehicle_categories set weekend_percent=30");
        assertEquals("2 Cuối tuần +30% 845000 1690000; 5 Ngày lễ +20% (Tết Nguyên đán) 780000 3900000", groups(quote(LocalDate.of(2027, 2, 4), 7).path("dayPrices")));
        assertEquals((5 * 780_000 + 2 * 845_000) * 95L / 100, body.path("total").asLong(), "the weekend percent is the higher one here");
        jdbc.update("update vehicle_categories set weekend_percent=null");
        assertEquals(1_430_000, quote(LocalDate.of(2027, 1, 1), 2).path("total").asLong(), "New Year counts, the Saturday after does not");
        assertEquals("1 Ngày thường 650000 650000; 2 Ngày lễ +20% (30/4 và 1/5) 780000 1560000", groups(quote(LocalDate.of(2027, 4, 29), 3).path("dayPrices")));
    }

    @Test void aYearWithoutAListHasNoHolidayPriceAndIsReported() throws Exception {
        assertEquals("1 Ngày thường 650000 650000; 1 Cuối tuần +10% 715000 715000", groups(quote(LocalDate.of(2027, 12, 31), 2).path("dayPrices")), "01/01/2028 is only a Saturday");
        assertEquals(200, send(get("/api/v1/vehicles/holidays"), null));
        assertEquals("[2026,2027]", body.path("years").toString()); assertEquals("[]", body.path("missingYears").toString());
        assertEquals("{\"date\":\"2026-11-24\",\"name\":\"Ngày Văn hóa Việt Nam\"}", body.path("days").get(0).toString(), "past holidays are left out");
        clock.value = Instant.parse("2027-10-03T16:59:00Z"); send(get("/api/v1/vehicles/holidays"), null); assertEquals("[2028]", body.path("missingYears").toString());
        clock.value = Instant.parse("2027-10-02T10:00:00Z"); send(get("/api/v1/vehicles/holidays"), null); assertEquals("[]", body.path("missingYears").toString());
        clock.value = Instant.parse("2028-12-20T10:00:00Z"); send(get("/api/v1/vehicles/holidays"), null); assertEquals("[2028,2029]", body.path("missingYears").toString());
    }

    @Test void theDepositIsThirtyPercentOfTheRentWithRaisedDays() {
        var service = org.springframework.test.util.AopTestUtils.<BookingService>getUltimateTargetObject(bookings);
        org.springframework.test.util.ReflectionTestUtils.setField(service, "depositEnabled", true);
        try { assertEquals(624_000, bookings.quote(user, new BookingService.Input("v1", "dn", "dn", null, null, null, FRIDAY, FRIDAY.plusDays(3), com.carrental.modules.booking.service.ReturnPolicy.VERSION, true)).deposit().amount()); }
        finally { org.springframework.test.util.ReflectionTestUtils.setField(service, "depositEnabled", false); }
    }

    @Test void onlyAdminEditsThePercentsAndBookingsAlreadyMadeKeepTheirs() throws Exception {
        String id = confirmed(6), first = categoryRow().path("revision").asText();
        assertEquals("{\"weekend\":10,\"holiday\":20}", categoryRow().path("dayRates").toString());
        for (String other : List.of("demo-user", "demo-staff-dn")) assertEquals(403, rates(1, 1, first, other));
        for (Object wrong : List.of(0, -5, 1.5, 101)) { refused(400, rates(wrong, null, first, "demo-admin"), "từ 1 đến 100"); refused(400, rates(null, wrong, first, "demo-admin"), "từ 1 đến 100"); }
        assertEquals(10, jdbc.queryForObject("select weekend_percent from vehicle_categories where id=?", Integer.class, category()), "refused percents change nothing");
        assertEquals(200, rates(50, null, first, "demo-admin"), String.valueOf(body)); assertEquals("{\"weekend\":50}", body.path("dayRates").toString());
        refused(409, rates(1, 1, first, "demo-admin"), "đã thay đổi");
        assertEquals(975_000, quote(LocalDate.of(2026, 12, 5), 1).path("total").asLong());
        assertEquals(200, send(get("/api/v1/vehicles/v1"), null)); assertEquals("{\"weekend\":50}", body.path("dayRates").toString());

        // Monday to Sunday holds one Saturday. Moved to Tet it uses its own 10% and 20%.
        assertEquals(3_965_000, bookings.view(bookings.require(user, id)).total());
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", "2027-02-04").param("returnDate", "2027-02-05"), "demo-user"));
        assertEquals(780_000, body.path("total").asLong()); assertEquals("1 Ngày lễ +20% (Tết Nguyên đán) 780000 780000", groups(body.path("dayPrices")));
        assertEquals(200, rates(null, null, categoryRow().path("revision").asText(), "demo-admin")); assertFalse(categoryRow().has("dayRates"));
        assertFalse(quote(LocalDate.of(2026, 12, 5), 1).has("dayPrices"));
    }

    @Test void aBookingFromBeforeThePercentsNeverGetsThem() throws Exception {
        jdbc.update("update vehicle_categories set weekend_percent=null,holiday_percent=null");
        String id = confirmed(6);
        jdbc.update("update vehicle_categories set weekend_percent=10,holiday_percent=20");
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/reschedule/quote").param("pickupDate", "2026-10-31").param("returnDate", "2026-11-02"), "demo-user"));
        assertEquals(1_300_000, body.path("total").asLong()); assertFalse(body.has("dayPrices"));
        assertEquals(200, send(get("/api/v1/bookings/" + id), "demo-user"));
        assertEquals(3_900_000, body.at("/booking/total").asLong()); assertFalse(body.path("booking").has("dayPrices")); assertFalse(snapshot(id).has("dayPrices"));
    }

    @Test void movingTheDatesFollowsTheNewDaysInTheContract() throws Exception {
        String id = confirmed(6);
        assertEquals("5 Ngày thường 650000 3250000; 1 Cuối tuần +10% 715000 715000", groups(snapshot(id).path("dayPrices")));
        assertEquals(200, jsonCall(post("/api/v1/bookings/" + id + "/reschedule"), Map.of("version", version(id), "pickupDate", "2026-11-20", "returnDate", "2026-11-28", "expectedTotal", 5_187_000, "accepted", true), "demo-user"), String.valueOf(body));
        // Fri 20, Sat 21, Sun 22, Mon 23, holiday 24, Wed-Fri 25-27: 5 plain, 2 weekend, 1 holiday, then 5% off.
        assertEquals("5 Ngày thường 650000 3250000; 2 Cuối tuần +10% 715000 1430000; 1 Ngày lễ +20% (Ngày Văn hóa Việt Nam) 780000 780000", groups(snapshot(id).path("dayPrices")));
        assertEquals(List.of(5_187_000L, 273_000L), List.of(snapshot(id).path("rentalTotal").asLong(), snapshot(id).at("/rentalDiscount/amount").asLong()));
        assertTrue(snapshot(id).path("articles").toString().contains("mức cộng cuối tuần, ngày lễ"));
    }

    @Test void extraDaysUseTheBookingsPercentsWhileLateDaysDoNot() throws Exception {
        String id = onTrip(4), day = "2026-11-02"; // Mon 26 to Fri 30: four plain days; then Fri, Sat, Sun.
        jdbc.update("update vehicle_categories set weekend_percent=90");
        assertEquals(200, send(get("/api/v1/bookings/" + id + "/extension/quote").param("returnDate", day), "demo-user"));
        assertEquals(List.of(2_080_000L, 4_680_000L), List.of(body.path("amount").asLong(), body.path("newTotal").asLong()));
        assertEquals("1 Ngày thường 650000 650000; 2 Cuối tuần +10% 715000 1430000", groups(body.path("dayPrices")));
        String url = "/api/v1/bookings/" + id + "/extension";
        refused(409, jsonCall(post(url), Map.of("version", version(id), "returnDate", day, "expectedAmount", 1_950_000, "accepted", true), "demo-user"), "đã thay đổi");
        assertEquals(200, jsonCall(post(url), Map.of("version", version(id), "returnDate", day, "expectedAmount", 2_080_000, "accepted", true), "demo-user"), String.valueOf(body));
        assertEquals("1 Ngày thường 650000 650000; 2 Cuối tuần +10% 715000 1430000", groups(body.at("/extension/dayPrices")));
        String step = url + "/" + body.at("/extension/id").asText();
        assertEquals(200, jsonCall(post(step + "/approve"), Map.of("version", version(id)), "demo-staff-dn"), String.valueOf(body));
        assertEquals(200, jsonCall(post(step + "/payment"), Map.of("version", version(id), "amountVnd", 2_080_000, "method", "CASH", "confirmed", true), "demo-staff-dn"), String.valueOf(body));
        String all = "5 Ngày thường 650000 3250000; 2 Cuối tuần +10% 715000 1430000";
        assertEquals(all, groups(body.path("dayPrices"))); assertEquals(4_680_000, body.path("total").asLong()); assertEquals(0, body.at("/longRental/amount").asLong());
        assertEquals(all, groups(snapshot(id).path("dayPrices")));

        clock.value = Instant.parse("2026-11-03T03:00:00Z");
        assertEquals(715_000, bookings.returnPreview(staff, id).assessment().amountVnd(), "one late day: 110% of the plain daily price");
        clock.value = Instant.parse("2026-11-02T03:00:00Z");
        var preview = bookings.returnPreview(staff, id);
        rental.apply(staff, id, new BookingService.Action("RETURNED", version(id), "ok", "ok", true, false, null, preview.assessment().actualReturnDate(), 0L, TestActions.HANDOVER_FUEL, TestActions.RETURN_KM));
        rental.apply(staff, id, TestActions.forNext("COMPLETED", version(id), "ok", "ok", true, false));
        var invoice = jdbc.queryForMap("select total,snapshot from invoices where booking_id=?", id);
        assertEquals(4_680_000L, ((Number) invoice.get("total")).longValue()); assertEquals(all, groups(json.readTree((String) invoice.get("snapshot")).path("dayPrices")));
        assertEquals(4_680_000L, jdbc.queryForObject("select sum(amount) from invoice_items where invoice_id=(select id from invoices where booking_id=?)", Long.class, id));
    }
}
