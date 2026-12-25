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

/** INCIDENT-2: staff of both branches and Admin see what a customer reported until someone calls the customer or assesses the case. */
@SpringBootTest(properties = {"app.jwt-secret=extension-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=ExtensionTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=true", "app.rental-balance-enabled=true", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(IncidentAlertHttpTest.TimeConfig.class)
class IncidentAlertHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("extension-test-licenses-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:incidentalert;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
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
    static final LocalDate PICKUP = LocalDate.of(2026, 10, 26);
    String trip(String to) {
        String id = create(user, "v1", "dn", to, PICKUP, PICKUP.plusDays(2)).id();
        rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false));
        contracts.accept(id, clock.instant());
        clock.value = Instant.parse("2026-10-26T03:00:00Z");
        long due = bookings.view(bookings.require(staff, id)).rentalBalance().dueAmount();
        bookings.recordRentalBalance(staff, id, new com.carrental.modules.booking.service.RentalBalanceService.Input(java.math.BigDecimal.valueOf(due), "CASH", null, "k-" + id, version(id), true));
        rental.apply(staff, id, TestActions.handover(version(id), "ok", "ok", true, false));
        clock.value = Instant.parse("2026-10-27T03:00:00Z");
        return id;
    }
    String report(String booking, String kind, String actor) throws Exception {
        assertEquals(200, jsonCall(post("/api/v1/incidents"), Map.of("bookingId", booking, "kind", kind, "occurredAt", "2026-10-27T02:00:00Z", "description", "Km 5 đèo Hải Vân, máy nóng", "blockVehicle", false), actor), String.valueOf(body));
        return body.path("id").asText();
    }
    List<String> waiting(String actor) throws Exception {
        assertEquals(200, send(get("/api/v1/incidents/waiting"), actor), String.valueOf(body));
        var ids = new ArrayList<String>(); body.forEach(x -> ids.add(x.path("id").asText())); return ids;
    }
    int contact(String id, long version, String actor) throws Exception { return jsonCall(post("/api/v1/incidents/" + id + "/contacted"), Map.of("version", version), actor); }

    @Test void bothBranchesOfTheTripSeeTheReportAndOneCallClearsItForBoth() throws Exception {
        String booking = trip("hn"); assertEquals(List.of(), waiting("demo-staff-dn"));
        String id = report(booking, "ACCIDENT", "demo-user");
        for (String who : List.of("demo-staff-dn", "demo-staff-hn")) assertEquals(List.of(id), waiting(who), who);
        assertEquals(List.of(booking, "ACCIDENT", "2026-10-27T03:00:00Z", "Km 5 đèo Hải Vân, máy nóng"),
            List.of(body.at("/0/bookingId").asText(), body.at("/0/kind").asText(), body.at("/0/reportedAt").asText(), body.at("/0/description").asText()));
        for (String field : List.of("customerName", "vehicleName", "pickupName", "returnName")) assertFalse(body.at("/0/" + field).asText().isBlank(), field);
        assertEquals(403, send(get("/api/v1/incidents/waiting"), "demo-user")); assertEquals(403, contact(id, 0, "demo-user"));
        assertEquals(List.of(id), waiting("demo-admin"), "Admin sees every branch");
        assertEquals(409, contact(id, 9, "demo-staff-hn")); assertEquals(List.of(id), waiting("demo-staff-hn"));
        assertEquals(200, contact(id, 0, "demo-staff-hn"), String.valueOf(body));
        assertEquals("OPEN", body.path("status").asText(), "calling the customer decides nothing about the case");
        for (String who : List.of("demo-staff-dn", "demo-staff-hn", "demo-admin")) assertEquals(List.of(), waiting(who), who);
        assertEquals(409, contact(id, 0, "demo-staff-dn")); assertTrue(body.path("message").asText().contains("Đã có người"));
        assertEquals(1, jdbc.queryForObject("select count(*) from incident_events where case_id=? and action='CONTACTED' and actor_id='demo-staff-hn'", Integer.class, id));
    }

    @Test void anotherBranchSeesNothing() throws Exception {
        String id = report(trip("dn"), "DAMAGE", "demo-user");
        assertEquals(List.of(), waiting("demo-staff-hn")); assertEquals(404, contact(id, 0, "demo-staff-hn"));
        assertEquals(List.of(id), waiting("demo-staff-dn"));
        jdbc.update("delete from staff_branches where user_id='demo-staff-dn'");
        try { assertEquals(List.of(), waiting("demo-staff-dn"), "staff without a branch"); }
        finally { jdbc.update("insert into staff_branches(user_id,branch_id) values('demo-staff-dn','dn')"); }
    }

    @Test void adminCanCallTheCustomerWhenTheBranchHasNot() throws Exception {
        String id = report(trip("dn"), "ACCIDENT", "demo-user");
        assertEquals(200, contact(id, 0, "demo-admin"), String.valueOf(body)); assertEquals("OPEN", body.path("status").asText());
        assertEquals(List.of(), waiting("demo-staff-dn")); assertEquals(409, contact(id, 0, "demo-staff-dn"));
        assertEquals("demo-admin", jdbc.queryForObject("select actor_id from incident_events where case_id=? and action='CONTACTED'", String.class, id));
    }

    @Test void onlyCustomerReportsStillOpenAreListedNewestFirst() throws Exception {
        String booking = trip("dn"), own = report(booking, "DAMAGE", "demo-staff-dn"), first = report(booking, "DAMAGE", "demo-user");
        clock.value = clock.value.plusSeconds(60); String second = report(booking, "ACCIDENT", "demo-user");
        assertEquals(List.of(second, first), waiting("demo-staff-dn"), "a case staff wrote themselves needs no reminder");
        assertEquals(409, contact(own, 0, "demo-staff-dn"));
        assertEquals(200, jsonCall(post("/api/v1/incidents/" + first + "/actions"), Map.of("next", "ASSESSED", "version", 0, "assessedDamage", 0, "thirdPartyCoverage", 0, "requestedAmount", 0, "responsibilityBasis", "Không hư hỏng", "note", "Đã xem xe"), "demo-staff-dn"), String.valueOf(body));
        assertEquals(List.of(second), waiting("demo-staff-dn")); assertEquals(409, contact(first, 1, "demo-staff-dn"));
    }
}
