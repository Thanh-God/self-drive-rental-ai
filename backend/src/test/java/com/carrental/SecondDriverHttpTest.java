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

/** DRIVER-1: one more person may drive once Staff approved the licence photos and the contract names them; the customer stays responsible. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=ExtensionTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(SecondDriverHttpTest.TimeConfig.class)
class SecondDriverHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:seconddriver;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
    static final List<String> WITH_DRIVER = List.of("PAPERS", "SPARE_TIRE", "INTRODUCTION", "SECOND_DRIVER");
    String booked(String car) { String id = create(user, car, PICKUP, 2, 0, 0).id(); confirm(id); return id; }
    String url(String id) { return "/api/v1/bookings/" + id + "/second-driver"; }
    Map<String, String> form(String id) {
        return new HashMap<>(Map.of("version", "" + version(id), "fullName", "Trần Thị Lái Hai", "licenseNumber", "SECOND-NOT-REAL", "scheme", "VN_2025", "licenseClass", "B", "expiresOn", "2035-12-31", "automaticOnly", "false", "consent", "true"));
    }
    int declare(String id, Map<String, String> form, String who) throws Exception {
        var request = multipart(org.springframework.http.HttpMethod.PUT, url(id)).file(LicensePhotoFixture.image("front")).file(LicensePhotoFixture.image("back"));
        form.forEach(request::param);
        return send(request, who);
    }
    int review(String id, boolean approve, String who) throws Exception { return jsonCall(post(url(id) + "/review"), Map.of("version", version(id), "approve", approve, "reason", "Ảnh giả lập, đã xem"), who); }
    int remove(String id, String who) throws Exception { return jsonCall(post(url(id) + "/removal"), Map.of("version", version(id), "reason", "Không có mặt lúc nhận xe"), who); }
    void approved(String id) throws Exception { assertEquals(200, declare(id, form(id), "demo-user"), String.valueOf(body)); assertEquals(200, review(id, true, "demo-staff-dn"), String.valueOf(body)); }
    void paid(String id) {
        long due = bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount();
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(due), "CASH", null, "k-" + id, version(id), true));
    }
    JsonNode contract(String id) throws Exception { return json.readTree(jdbc.queryForObject("select snapshot from contracts where booking_id=?", String.class, id)); }
    boolean accepted(String id) { return jdbc.queryForObject("select count(*) from contracts where booking_id=? and accepted_at is not null", Integer.class, id) == 1; }
    int revision(String id) { return jdbc.queryForObject("select revision from contracts where booking_id=?", Integer.class, id); }
    static long files() throws Exception { try (var all = Files.list(LICENSES)) { return all.count(); } }

    @Test void approvingPutsTheDriverInTheContractAndTheCustomerAgreesAgain() throws Exception {
        String id = booked("v1"); var plain = contract(id); assertTrue(accepted(id));
        assertTrue(plain.path("highlights").toString().contains("chỉ người ký hợp đồng được lái"));
        assertEquals(200, declare(id, form(id), "demo-user"), String.valueOf(body));
        assertEquals("PENDING", body.at("/secondDriver/status").asText()); assertEquals("Trần Thị Lái Hai", body.at("/secondDriver/fullName").asText());
        assertFalse(body.toString().contains(".png"), "file names stay private"); assertTrue(accepted(id)); assertEquals(1, revision(id), "nobody else may drive yet");
        assertEquals(200, review(id, true, "demo-staff-dn"), String.valueOf(body));
        assertEquals("APPROVED", body.at("/secondDriver/status").asText()); assertFalse(accepted(id)); assertEquals(2, revision(id));
        var named = contract(id); assertEquals("SECOND-NOT-REAL", named.at("/secondDriver/licenseNumber").asText());
        var driving = named.path("articles").get(4); assertEquals("Người lái và sử dụng xe", driving.path("title").asText());
        assertTrue(driving.path("clauses").get(1).asText().startsWith("Người lái thứ hai Trần Thị Lái Hai (GPLX số SECOND-NOT-REAL, hạng B) cũng được điều khiển xe"));
        assertTrue(driving.toString().contains("Bên thuê vẫn chịu trách nhiệm"));
        assertTrue(named.path("highlights").toString().contains("chỉ bạn và người lái thứ hai Trần Thị Lái Hai được lái")); assertFalse(named.path("highlights").toString().contains("chỉ người ký hợp đồng được lái"));
        for (String same : List.of("total", "vehicle", "renterLicenseNumber")) assertEquals(plain.path(same), named.path(same), same);
        assertEquals(200, remove(id, "demo-user"), String.valueOf(body)); assertFalse(body.has("secondDriver")); assertEquals(3, revision(id));
        assertEquals(plain.path("articles"), contract(id).path("articles"), "taking the driver out restores the wording"); assertEquals(plain.path("highlights"), contract(id).path("highlights")); assertFalse(contract(id).has("secondDriver"));
    }

    @Test void aDriverApprovedBeforeConfirmationIsInTheFirstContract() throws Exception {
        String id = create(user, "v1", PICKUP, 2, 0, 0).id(); approved(id);
        assertEquals(0, jdbc.queryForObject("select count(*) from contracts", Integer.class)); confirm(id);
        assertEquals(1, revision(id)); assertEquals("Trần Thị Lái Hai", contract(id).at("/secondDriver/fullName").asText());
    }

    @Test void aLicenceThatDoesNotSuitTheTripOrMissingConsentIsRefused() throws Exception {
        String id = booked("v1"); long before = files();
        var wrong = new LinkedHashMap<String, String[]>();
        wrong.put("expires before the return day", new String[]{"expiresOn", "2026-10-27", "không còn hiệu lực"}); wrong.put("motorbike", new String[]{"licenseClass", "A1", "không phù hợp"});
        wrong.put("no consent", new String[]{"consent", "false", "đã đồng ý cung cấp"}); wrong.put("no name", new String[]{"fullName", " ", "họ tên"}); wrong.put("long number", new String[]{"licenseNumber", "9".repeat(41), "tối đa 40"});
        wrong.put("the customer's own", new String[]{"licenseNumber", "synthetic ext-not-real", "của bạn"});
        for (var one : wrong.entrySet()) {
            var f = form(id); f.put(one.getValue()[0], one.getValue()[1]);
            assertEquals(400, declare(id, f, "demo-user"), one.getKey() + " " + body); assertTrue(body.path("message").asText().contains(one.getValue()[2]), one.getKey() + " " + body);
        }
        var text = new org.springframework.mock.web.MockMultipartFile("back", "x.png", "image/png", "not an image".getBytes());
        var request = multipart(org.springframework.http.HttpMethod.PUT, url(id)).file(LicensePhotoFixture.image("front")).file(text); form(id).forEach(request::param);
        assertEquals(400, send(request, "demo-user"));
        assertNull(jdbc.queryForObject("select second_driver from bookings where id=?", String.class, id)); assertEquals(before, files(), "nothing is left on disk");
        var stale = form(id); stale.put("version", "99"); assertEquals(409, declare(id, stale, "demo-user"));
        var last = form(id); last.put("expiresOn", "2026-10-28"); assertEquals(200, declare(id, last, "demo-user"), "valid through the return day is enough: " + body);
    }

    @Test void onlyOneDriverAndReplacedOrRemovedPhotosAreDeleted() throws Exception {
        String id = booked("v1"); long before = files();
        assertEquals(200, declare(id, form(id), "demo-user")); assertEquals(before + 2, files());
        assertEquals(200, review(id, false, "demo-staff-dn")); assertEquals("NEEDS_CHANGES", body.at("/secondDriver/status").asText()); assertEquals("Ảnh giả lập, đã xem", body.at("/secondDriver/reason").asText()); assertEquals(1, revision(id));
        assertEquals(409, review(id, true, "demo-staff-dn"), "already answered");
        assertEquals(200, declare(id, form(id), "demo-user")); assertEquals("PENDING", body.at("/secondDriver/status").asText()); assertEquals(before + 2, files(), "the first photos are gone");
        assertEquals(200, review(id, true, "demo-staff-dn"));
        assertEquals(409, declare(id, form(id), "demo-user")); assertTrue(body.path("message").asText().contains("đã có người lái thứ hai"), String.valueOf(body)); assertEquals(before + 2, files());
        assertEquals(200, remove(id, "demo-user")); assertEquals(before, files()); assertEquals(409, remove(id, "demo-user"));
    }

    @Test void onlyTheCustomerAndThePickupBranchSeeThePhotosAndDecide() throws Exception {
        String id = booked("v1"); assertEquals(404, declare(id, form(id), "seat-user")); assertEquals(403, declare(id, form(id), "demo-staff-dn"));
        assertEquals(200, declare(id, form(id), "demo-user"));
        for (String who : List.of("demo-user", "demo-staff-dn")) for (String side : List.of("front", "back")) {
            var r = mvc.perform(get(url(id) + "/license/" + side).header("Authorization", bearer(who))).andReturn().getResponse();
            assertEquals(200, r.getStatus()); assertEquals("image/png", r.getContentType()); assertEquals("no-store, private", r.getHeader("Cache-Control"));
        }
        for (String who : List.of("seat-user", "demo-staff-hn", "demo-admin")) {
            assertTrue(Set.of(403, 404).contains(send(get(url(id) + "/license/front"), who)), who);
            assertTrue(Set.of(403, 404).contains(review(id, true, who)), who); assertTrue(Set.of(403, 404).contains(remove(id, who)), who);
        }
        assertEquals(403, review(id, true, "demo-user"), "customers do not approve their own driver"); assertEquals(404, send(get(url(id) + "/license/side"), "demo-user"));
        assertEquals("PENDING", bookings.view(bookings.require(user, id)).secondDriver().status());
    }

    @Test void handoverNeedsAnApprovedDriverWhoIsThereOrNoneAtAll() throws Exception {
        String id = booked("v1"); assertEquals(200, declare(id, form(id), "demo-user"));
        clock.value = Instant.parse("2026-10-26T03:00:00Z"); paid(id);
        refusedWith("chưa được duyệt", () -> rental.apply(staff, id, handover(id, WITH_DRIVER)));
        assertEquals(200, review(id, true, "demo-staff-dn"), String.valueOf(body));
        refusedWith("người lái thứ hai có mặt với bản gốc GPLX", () -> rental.apply(staff, id, handover(id, TestActions.CHECKLIST)));
        assertNotNull(refused(() -> rental.apply(staff, id, handover(id, WITH_DRIVER))), "the customer has not agreed to the new contract");
        assertEquals("CONFIRMED", jdbc.queryForObject("select status from bookings where id=?", String.class, id));
        contracts.accept(id, clock.instant(), revision(id)); rental.apply(staff, id, handover(id, WITH_DRIVER));
        var held = json.readTree(jdbc.queryForObject("select license_snapshot from vehicle_handover_records where booking_id=?", String.class, id));
        assertEquals("Trần Thị Lái Hai", held.at("/secondDriver/fullName").asText()); assertEquals("SYNTHETIC-EXT-NOT-REAL", held.path("licenseNumber").asText());
        assertEquals(409, remove(id, "demo-user")); assertEquals(409, remove(id, "demo-staff-dn")); assertEquals(409, declare(id, form(id), "demo-user"));
        // Extending checks both licences.
        String quote = "/api/v1/bookings/" + id + "/extension/quote";
        assertEquals(200, send(get(quote).param("returnDate", "2026-10-29"), "demo-user")); assertFalse(body.hasNonNull("problem"), String.valueOf(body));
        jdbc.update("update bookings set second_driver=replace(second_driver,'2035-12-31','2026-10-28') where id=?", id);
        assertEquals(200, send(get(quote).param("returnDate", "2026-10-29"), "demo-user")); assertTrue(body.path("problem").asText().contains("GPLX của người lái thứ hai"), String.valueOf(body));
        assertEquals(400, jsonCall(post("/api/v1/bookings/" + id + "/extension"), Map.of("version", version(id), "returnDate", "2026-10-29", "expectedAmount", 650_000, "accepted", true), "demo-user"), String.valueOf(body));
    }

    @Test void staffRemovesAnAbsentDriverAndTheCustomerDrivesAlone() throws Exception {
        String id = booked("v1"); approved(id); contracts.accept(id, clock.instant(), revision(id));
        clock.value = Instant.parse("2026-10-26T03:00:00Z"); paid(id);
        assertEquals(400, jsonCall(post(url(id) + "/removal"), Map.of("version", version(id)), "demo-staff-dn"), "Staff gives a reason");
        assertEquals(200, remove(id, "demo-staff-dn"), String.valueOf(body)); assertFalse(accepted(id));
        contracts.accept(id, clock.instant(), revision(id)); rental.apply(staff, id, handover(id, TestActions.CHECKLIST));
        assertEquals("IN_PROGRESS", jdbc.queryForObject("select status from bookings where id=?", String.class, id));
        assertFalse(jdbc.queryForObject("select license_snapshot from vehicle_handover_records where booking_id=?", String.class, id).contains("secondDriver"));
        assertTrue(jdbc.queryForList("select reason from booking_status_history where booking_id=?", String.class, id).stream().anyMatch(r -> r.contains("Không có mặt lúc nhận xe")));
    }

    @Test void movingTheDatesAndChangingTheCarCheckTheDriverToo() throws Exception {
        String id = booked("v1"); var f = form(id); f.put("expiresOn", "2026-10-30"); f.put("automaticOnly", "true");
        assertEquals(200, declare(id, f, "demo-user"), String.valueOf(body)); assertEquals(200, review(id, true, "demo-staff-dn"));
        String move = "/api/v1/bookings/" + id + "/reschedule/quote";
        assertEquals(200, send(get(move).param("pickupDate", "2026-10-27").param("returnDate", "2026-10-29"), "demo-user")); assertFalse(body.hasNonNull("problem"), String.valueOf(body));
        assertEquals(200, send(get(move).param("pickupDate", "2026-10-29").param("returnDate", "2026-10-31"), "demo-user")); assertTrue(body.path("problem").asText().contains("GPLX của người lái thứ hai"), String.valueOf(body));
        jdbc.update("update vehicles set status='MAINTENANCE' where id='v1'"); String swap = "/api/v1/bookings/" + id + "/vehicle-swap/candidates";
        assertEquals(200, send(get(swap), "demo-staff-dn"), String.valueOf(body)); assertTrue(body.path("vehicles").toString().contains("\"v3\""), String.valueOf(body));
        jdbc.update("update bookings set second_driver=replace(second_driver,'2026-10-30','2026-10-27') where id=?", id);
        assertEquals(200, send(get(swap), "demo-staff-dn")); assertFalse(body.path("vehicles").toString().contains("\"v3\""), String.valueOf(body));
    }
}
