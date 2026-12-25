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

/** CHILD-1: free child seats are counted per branch and per day, travel with the booking, and are checked back in at return. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=ExtensionTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(ChildSeatHttpTest.TimeConfig.class)
class ChildSeatHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:childseat;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
    final Actor other = new Actor("seat-user", "USER", "Synthetic");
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
        jdbc.update("update branches set child_seats=1,booster_seats=2 where id='dn'");
        if (jdbc.queryForObject("select count(*) from users where id='seat-user'", Long.class) == 0) {
            jdbc.update("insert into users(id,email,password_hash,full_name,role,status,token_version,version) values('seat-user','seat@example.test','x','Khach thu hai','USER','ACTIVE',0,0)");
            licenses.save(other, new LicenseService.View(null, "SYNTHETIC-SEAT-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false, "PENDING", 0));
        }
        LicensePhotoFixture.approved(licenses, other);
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
    static final LocalDate PICKUP = LocalDate.of(2026, 10, 26);
    static final String POLICY = com.carrental.modules.booking.service.ReturnPolicy.VERSION;
    BookingService.Input ask(String car, String back, LocalDate from, int days, Integer seats, Integer boosters, Long total) {
        return new BookingService.Input(car, "dn", back, null, null, total, from, from.plusDays(days), POLICY, true, null, null, null, seats, boosters);
    }
    BookingService.View create(Actor who, String car, LocalDate from, int days, int seats, int boosters) {
        return bookings.create(who, ask(car, "dn", from, days, seats, boosters, bookings.quote(who, ask(car, "dn", from, days, seats, boosters, null)).total()));
    }
    String refused(org.junit.jupiter.api.function.Executable action) { return assertThrows(com.carrental.exception.DomainException.class, action).getMessage(); }
    void refusedWith(String text, org.junit.jupiter.api.function.Executable action) { String message = refused(action); assertTrue(message.contains(text), message); }
    void confirm(String id) { rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false)); contracts.accept(id, clock.instant()); }
    BookingService.Action handover(String id, List<String> checklist) {
        return new BookingService.Action("IN_PROGRESS", version(id), "ok", "ok", true, false, null, null, null, 6, 12000L, false, null, null, true, checklist);
    }
    static final List<String> WITH_SEATS = List.of("PAPERS", "SPARE_TIRE", "INTRODUCTION", "CHILD_SEATS");
    String onTrip(Actor who, String car, int days, int seats, int boosters) {
        String id = create(who, car, PICKUP, days, seats, boosters).id(); confirm(id);
        clock.value = Instant.parse("2026-10-26T03:00:00Z");
        long due = bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount();
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(due), "CASH", null, "k-" + id, version(id), true));
        rental.apply(staff, id, handover(id, seats + boosters > 0 ? WITH_SEATS : TestActions.CHECKLIST));
        return id;
    }
    BookingService.Action giveBack(String id, Integer seats, Integer boosters) {
        var preview = bookings.returnPreview(staff, id);
        return new BookingService.Action("RETURNED", version(id), "ok", "ok", true, false, null, preview.assessment().actualReturnDate(), preview.assessment().amountVnd(), 5, 12150L, false, null, null, false, null, seats, boosters);
    }
    JsonNode contract(String id) throws Exception { return json.readTree(jdbc.queryForObject("select snapshot from contracts where booking_id=?", String.class, id)); }

    @Test void aCustomerChoosesUpToTwoFreeSeatsForATripBackToTheSameBranch() throws Exception {
        long plain = bookings.quote(user, ask("v1", "dn", PICKUP, 2, null, null, null)).total();
        assertNull(bookings.quote(user, ask("v1", "dn", PICKUP, 2, null, null, null)).childSeats());
        var quote = Map.<String, Object>of("vehicleId", "v1", "pickupBranchId", "dn", "returnBranchId", "dn", "pickupDate", PICKUP.toString(), "returnDate", PICKUP.plusDays(2).toString(), "childSeats", 1, "boosterSeats", 1);
        assertEquals(200, jsonCall(post("/api/v1/bookings/quote"), quote, "demo-user"), String.valueOf(body));
        assertEquals(plain, body.path("total").asLong(), "seats cost nothing"); assertEquals("1 ghế có đai, 1 đệm nâng", body.at("/childSeats/label").asText());
        var without = new HashMap<>(quote); without.put("childSeats", 0); without.put("boosterSeats", 0);
        assertEquals(200, jsonCall(post("/api/v1/bookings/quote"), without, "demo-user")); assertFalse(body.has("childSeats"));
        jdbc.update("update branches set child_seats=9,booster_seats=9 where id='dn'");
        for (int[] wrong : new int[][]{{2, 1}, {0, 3}, {-1, 1}}) refusedWith("tối đa 2 ghế trẻ em", () -> bookings.quote(user, ask("v1", "dn", PICKUP, 2, wrong[0], wrong[1], null)));
        refusedWith("cùng một chi nhánh", () -> bookings.quote(user, ask("v1", "hn", PICKUP, 2, 1, 0, null)));
        assertNotNull(bookings.quote(user, ask("v1", "hn", PICKUP, 2, 0, 0, null)), "a one-way trip without seats is unaffected");
    }

    @Test void seatsAreCountedPerDayAndFreedByCancellingOrExpiring() throws Exception {
        String first = create(user, "v1", PICKUP, 2, 1, 0).id(); // 26 to 28 October, the only seat with a harness
        for (int from : new int[]{0, 2}) refusedWith("đã hết ghế có đai", () -> create(other, "v3", PICKUP.plusDays(from), 2, 1, 0));
        assertEquals(1, bookings.quote(other, ask("v3", "dn", PICKUP.plusDays(3), 2, 1, 0, null)).childSeats().seats(), "the day after the return day it is free again");
        assertEquals(2, bookings.quote(other, ask("v3", "dn", PICKUP, 2, 0, 2, null)).childSeats().boosters(), "the other kind is counted apart");
        jdbc.update("update branches set booster_seats=1 where id='dn'");
        refusedWith("chỉ còn 1 đệm nâng", () -> bookings.quote(other, ask("v3", "dn", PICKUP, 2, 0, 2, null)));
        // The request lapses.
        Instant asked = clock.value; clock.value = bookings.view(bookings.require(user, first)).expiresAt().plusSeconds(1);
        assertNotNull(bookings.quote(other, ask("v3", "dn", PICKUP, 2, 1, 0, null))); clock.value = asked;
        // The booking is cancelled.
        confirm(first); refused(() -> create(other, "v3", PICKUP, 2, 1, 0));
        jdbc.update("update bookings set status='CANCELLED' where id=?", first);
        assertEquals("1 ghế có đai", create(other, "v3", PICKUP, 2, 1, 0).childSeats().label());
    }

    @Test void aMissedPickupFreesItsSeatAndALateCarKeepsIt() throws Exception {
        String missed = create(user, "v1", PICKUP, 5, 1, 0).id(); confirm(missed);
        clock.value = Instant.parse("2026-10-27T03:00:00Z");
        assertNotNull(bookings.quote(other, ask("v3", "dn", PICKUP.plusDays(1), 2, 1, 0, null)));
        jdbc.update("update bookings set status='CANCELLED' where id=?", missed);
        clock.value = Instant.parse("2026-10-23T03:00:00Z");
        String late = onTrip(user, "v1", 2, 1, 0);
        assertNotNull(bookings.quote(other, ask("v3", "dn", LocalDate.of(2026, 11, 10), 2, 1, 0, null)), "expected back in time");
        clock.value = Instant.parse("2026-10-30T03:00:00Z");
        refusedWith("đã hết ghế có đai", () -> bookings.quote(other, ask("v3", "dn", LocalDate.of(2026, 11, 10), 2, 1, 0, null)));
        rental.apply(staff, late, giveBack(late, 1, 0));
        assertNotNull(bookings.quote(other, ask("v3", "dn", LocalDate.of(2026, 11, 10), 2, 1, 0, null)));
    }

    @Test void twoCustomersAskingForTheLastSeatTogetherDoNotBothGetIt() throws Exception {
        long a = bookings.quote(user, ask("v1", "dn", PICKUP, 2, 1, 0, null)).total(), b = bookings.quote(other, ask("v3", "dn", PICKUP, 2, 1, 0, null)).total();
        var start = new java.util.concurrent.CountDownLatch(1); var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var tries = List.of(
                pool.submit(() -> { start.await(); return bookings.create(user, ask("v1", "dn", PICKUP, 2, 1, 0, a)); }),
                pool.submit(() -> { start.await(); return bookings.create(other, ask("v3", "dn", PICKUP, 2, 1, 0, b)); }));
            start.countDown(); int refusals = 0;
            for (var one : tries) try { one.get(60, java.util.concurrent.TimeUnit.SECONDS); }
            catch (java.util.concurrent.ExecutionException e) { refusals++; assertTrue(String.valueOf(e.getCause().getMessage()).contains("đã hết ghế có đai"), String.valueOf(e.getCause())); }
            assertEquals(1, refusals); assertEquals(1, jdbc.queryForObject("select sum(child_seats) from bookings", Integer.class));
        } finally { pool.shutdownNow(); }
    }

    @Test void movingAndExtendingCheckTheSeatsOfTheNewDays() throws Exception {
        String mine = create(user, "v1", PICKUP, 2, 1, 0).id(); confirm(mine);
        confirm(create(other, "v3", PICKUP.plusDays(4), 2, 1, 0).id()); // 30 October to 1 November
        String move = "/api/v1/bookings/" + mine + "/reschedule/quote";
        assertEquals(200, send(get(move).param("pickupDate", "2026-10-27").param("returnDate", "2026-10-29"), "demo-user")); assertFalse(body.hasNonNull("problem"), String.valueOf(body));
        assertEquals(200, send(get(move).param("pickupDate", "2026-10-28").param("returnDate", "2026-10-30"), "demo-user")); assertTrue(body.path("problem").asText().contains("đã hết ghế có đai"), String.valueOf(body));
        assertEquals(409, jsonCall(post("/api/v1/bookings/" + mine + "/reschedule"), Map.of("version", version(mine), "pickupDate", "2026-10-28", "returnDate", "2026-10-30", "expectedTotal", 1_300_000, "accepted", true), "demo-user"), String.valueOf(body));

        jdbc.update("update bookings set status='CANCELLED' where id=?", mine);
        mine = onTrip(user, "v1", 2, 1, 0); String extend = "/api/v1/bookings/" + mine + "/extension";
        assertEquals(200, jsonCall(post(extend), Map.of("version", version(mine), "returnDate", "2026-10-29", "expectedAmount", 650_000, "accepted", true), "demo-user"), String.valueOf(body));
        String step = extend + "/" + body.at("/extension/id").asText();
        assertEquals(200, jsonCall(post(step + "/approve"), Map.of("version", version(mine)), "demo-staff-dn"), String.valueOf(body));
        assertEquals(200, jsonCall(post(step + "/payment"), Map.of("version", version(mine), "amountVnd", 650_000, "method", "CASH", "confirmed", true), "demo-staff-dn"), String.valueOf(body));
        assertEquals("1 ghế có đai", contract(mine).path("childSeats").asText(), "the reissued contract keeps the seat");
        int next = jsonCall(post(extend), Map.of("version", version(mine), "returnDate", "2026-10-30", "expectedAmount", 650_000, "accepted", true), "demo-user");
        assertEquals(409, next, String.valueOf(body)); assertTrue(body.path("message").asText().contains("đã hết ghế có đai"), String.valueOf(body));
    }

    @Test void theContractHandoverAndReturnCarryTheSeats() throws Exception {
        String id = create(user, "v1", PICKUP, 2, 1, 1).id(); confirm(id);
        assertEquals("1 ghế có đai, 1 đệm nâng", contract(id).path("childSeats").asText());
        var delivery = contract(id).path("articles").get(3); assertEquals("Giao và nhận xe", delivery.path("title").asText());
        assertTrue(delivery.path("clauses").toString().contains("kèm ghế trẻ em, không tính tiền: 1 ghế có đai, 1 đệm nâng"));
        jdbc.update("update bookings set status='CANCELLED' where id=?", id);

        String trip = create(user, "v1", PICKUP, 2, 1, 1).id(); confirm(trip); clock.value = Instant.parse("2026-10-26T03:00:00Z");
        bookings.recordRentalBalance(staff, trip, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(1_300_000), "CASH", null, "k", version(trip), true));
        refusedWith("đã giao ghế trẻ em (1 ghế có đai, 1 đệm nâng)", () -> rental.apply(staff, trip, handover(trip, TestActions.CHECKLIST)));
        rental.apply(staff, trip, handover(trip, WITH_SEATS));
        clock.value = Instant.parse("2026-10-28T03:00:00Z");
        refusedWith("Cần ghi số ghế", () -> rental.apply(staff, trip, giveBack(trip, null, null)));
        refusedWith("Cần ghi số ghế", () -> rental.apply(staff, trip, giveBack(trip, 1, null)));
        for (int[] wrong : new int[][]{{2, 1}, {-1, 1}, {1, 2}}) refusedWith("từ 0 đến số đã giao", () -> rental.apply(staff, trip, giveBack(trip, wrong[0], wrong[1])));
        rental.apply(staff, trip, giveBack(trip, 1, 0)); // one cushion missing: recorded, not hidden
        assertEquals(200, send(get("/api/v1/bookings/" + trip), "demo-user"));
        var seats = new ArrayList<String>(); for (var record : body.path("records")) seats.add(record.path("kind").asText() + record.path("child_seats").asInt() + record.path("booster_seats").asInt());
        assertEquals(Set.of("HANDOVER11", "RETURN10"), Set.copyOf(seats)); assertEquals("1 ghế có đai, 1 đệm nâng", body.at("/booking/childSeats/label").asText());
    }

    @Test void aBookingWithoutSeatsWorksAsBefore() throws Exception {
        String id = onTrip(user, "v1", 2, 0, 0);
        assertFalse(contract(id).has("childSeats")); assertFalse(contract(id).toString().contains("ghế trẻ em"));
        clock.value = Instant.parse("2026-10-28T03:00:00Z");
        refusedWith("không có ghế trẻ em", () -> rental.apply(staff, id, giveBack(id, 0, 0)));
        rental.apply(staff, id, giveBack(id, null, null));
        assertEquals(2, jdbc.queryForObject("select count(*) from vehicle_handover_records where booking_id=? and child_seats is null and booster_seats is null", Integer.class, id));
    }

    @Test void onlyAdminSetsTheStockAndBookedSeatsStay() throws Exception {
        String id = create(user, "v1", PICKUP, 2, 1, 0).id(), url = "/api/v1/admin/branches/dn/child-seats";
        long version = jdbc.queryForObject("select version from branches where id='dn'", Long.class);
        var none = new HashMap<String, Object>(Map.of("childSeats", 0, "boosterSeats", 4, "expectedVersion", version));
        for (String who : List.of("demo-user", "demo-staff-dn")) assertEquals(403, jsonCall(put(url), none, who));
        assertEquals(401, jsonCall(put(url), none, null));
        for (Object wrong : new Object[]{-1, 100, "x"}) { var bad = new HashMap<>(none); bad.put("childSeats", wrong); assertEquals(400, jsonCall(put(url), bad, "demo-admin"), String.valueOf(wrong)); }
        var missing = new HashMap<>(none); missing.remove("boosterSeats"); assertEquals(400, jsonCall(put(url), missing, "demo-admin"));
        assertEquals(200, jsonCall(put(url), none, "demo-admin"), String.valueOf(body));
        assertEquals(List.of(0, 4), List.of(body.path("childSeats").asInt(), body.path("boosterSeats").asInt()));
        assertEquals(409, jsonCall(put(url), none, "demo-admin"), "a second save from the old page is refused");
        assertEquals(200, send(get("/api/v1/branches"), null));
        for (var branch : body) if ("dn".equals(branch.path("id").asText())) assertEquals(4, branch.path("boosterSeats").asInt());
        confirm(id); assertEquals("1 ghế có đai", bookings.view(bookings.require(user, id)).childSeats().label(), "a lower stock does not take back a booked seat");
        refusedWith("đã hết ghế có đai", () -> bookings.quote(other, ask("v3", "dn", PICKUP.plusDays(9), 2, 1, 0, null)));
    }
}
