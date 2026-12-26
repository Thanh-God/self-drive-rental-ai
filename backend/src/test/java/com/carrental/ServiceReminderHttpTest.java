package com.carrental;

import com.carrental.modules.user.service.AccountService;
import com.carrental.modules.vehicle.service.ServicePlan;
import com.carrental.security.TokenService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** MAINT-1: a car is due for service by distance or by months, whichever comes first; the reminder locks nothing. */
@SpringBootTest(properties = {"app.jwt-secret=service-reminder-test-secret-at-least-32-bytes", "app.seed-enabled=true",
    "app.seed-password=ServiceReminderTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(ServiceReminderHttpTest.TimeConfig.class)
class ServiceReminderHttpTest {
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:servicereminder;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
        r.add("spring.datasource.username", () -> url == null ? "sa" : System.getenv("KDRIVE_TEST_DB_USER"));
        r.add("spring.datasource.password", () -> url == null ? "" : System.getenv("KDRIVE_TEST_DB_PASSWORD"));
    }
    /** 18:00 UTC on the 25th is already the 26th in Vietnam. */
    static final Instant NOW = Instant.parse("2026-12-25T18:00:00Z");
    @TestConfiguration
    static class TimeConfig { @Bean @Primary Clock serviceClock() { return Clock.fixed(NOW, ZoneOffset.UTC); } }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired TokenService tokens;
    @Autowired AccountService accounts;
    final ObjectMapper json = new ObjectMapper();
    JsonNode body;

    @BeforeEach
    void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        for (String t : List.of("payment_events", "payment_refunds", "payment_transactions", "reviews", "incident_events", "incident_cases",
            "vehicle_handover_records", "invoice_items", "invoices", "contracts", "booking_status_history", "bookings"))
            jdbc.update("delete from " + t);
        jdbc.update("update vehicles set status='ACTIVE',service_every_km=5000,service_every_months=6,service_km=null,service_on=null,service_history=null");
    }

    int send(MockHttpServletRequestBuilder request, String actorId) throws Exception {
        if (actorId != null) request.header("Authorization", "Bearer " + tokens.issue(accounts.require(actorId)));
        var r = mvc.perform(request).andReturn().getResponse();
        byte[] bytes = r.getContentAsByteArray();
        body = bytes.length == 0 ? null : json.readTree(bytes);
        return r.getStatus();
    }
    int write(MockHttpServletRequestBuilder request, Map<String, Object> payload, String actorId) throws Exception {
        return send(request.contentType("application/json").content(json.writeValueAsString(payload)), actorId);
    }
    long version() { return jdbc.queryForObject("select version from vehicles where id='v1'", Long.class); }
    Map<String, Object> plan(Integer km, Integer months, Long lastKm, String lastOn) {
        var map = new HashMap<String, Object>(); map.put("everyKm", km); map.put("everyMonths", months); map.put("lastKm", lastKm); map.put("lastOn", lastOn); map.put("expectedVersion", version()); return map;
    }
    int setPlan(Integer km, Integer months, Long lastKm, String lastOn) throws Exception { return write(put("/api/v1/admin/vehicles/v1/service-plan"), plan(km, months, lastKm, lastOn), "demo-admin"); }
    int done(Long km, String on, String actorId) throws Exception {
        var map = new HashMap<String, Object>(); map.put("km", km); map.put("on", on); map.put("expectedVersion", version());
        return write(post("/api/v1/vehicles/v1/service-records"), map, actorId);
    }
    JsonNode car(String id, String actorId) throws Exception {
        assertEquals(200, send(get("/api/v1/vehicles/service-schedule"), actorId));
        for (var row : body) if (id.equals(row.path("id").asText())) return row;
        return null;
    }
    String state() throws Exception { return car("v1", "demo-admin").at("/due/state").asText(); }
    String message() { return body.path("message").asText(); }
    void reading(String kind, String at, long km) {
        String booking = UUID.randomUUID().toString();
        jdbc.update("insert into bookings(id,user_id,vehicle_id,customer_name,vehicle_name,pickup_branch_id,return_branch_id,pickup_name,return_name,start_at,end_at,expires_at,status,daily_price,rental_days,rental_total,one_way_fee,total,policy_version,version,created_at) values(?,'demo-user','v1','Synthetic','Synthetic','dn','dn','dn','dn',?,?,?,'COMPLETED',650000,1,650000,0,650000,'rental-2026-09-28',0,?)",
            booking, Timestamp.from(Instant.parse(at).minus(Duration.ofDays(1))), ts(at), ts(at), ts(at));
        jdbc.update("insert into vehicle_handover_records(id,booking_id,kind,actor_id,branch_id,occurred_at,condition_note,maintenance,fuel_level,odometer_km) values(?,?,?,'demo-staff-dn','dn',?,'Synthetic',false,6,?)",
            UUID.randomUUID().toString(), booking, kind, ts(at), km);
    }
    static Timestamp ts(String at) { return Timestamp.from(Instant.parse(at)); }

    @Test
    void dueByDistanceOrByMonthsWhicheverComesFirst() {
        var plan = new ServicePlan(5000, 6, 10_000L, LocalDate.of(2026, 10, 1));
        var today = LocalDate.of(2026, 12, 26);
        assertEquals("OK", plan.due(14_499L, today).state());
        assertEquals("DUE_SOON", plan.due(14_500L, today).state(), "500 km left");
        assertEquals("DUE_SOON", plan.due(15_000L, today).state(), "exactly at the limit is not past it");
        assertEquals("OVERDUE", plan.due(15_001L, today).state());
        assertEquals("OK", plan.due(12_000L, LocalDate.of(2027, 3, 17)).state(), "15 days left");
        assertEquals("DUE_SOON", plan.due(12_000L, LocalDate.of(2027, 3, 18)).state(), "14 days left");
        assertEquals("DUE_SOON", plan.due(12_000L, LocalDate.of(2027, 4, 1)).state());
        assertEquals("OVERDUE", plan.due(12_000L, LocalDate.of(2027, 4, 2)).state());
        assertEquals("OK", plan.due(null, today).state(), "no reading yet: counted from the last service");
        assertEquals(5000L, plan.due(9_000L, today).kmLeft(), "serviced after the last record");
        assertEquals("MISSING", new ServicePlan(5000, 6, null, null).due(99_999L, today).state());
    }

    @Test
    void currentDistanceComesFromTheLatestRecordOfTheCar() throws Exception {
        assertEquals("MISSING", state()); assertTrue(car("v1", "demo-admin").path("currentKm").isNull());
        assertEquals(5000, car("v1", "demo-admin").path("everyKm").asInt()); assertEquals(6, car("v1", "demo-admin").path("everyMonths").asInt());
        reading("RETURN", "2026-12-20T03:00:00Z", 15_600); reading("HANDOVER", "2026-12-18T03:00:00Z", 15_100); reading("RETURN", "2026-11-01T03:00:00Z", 12_000);
        assertEquals(15_600, car("v1", "demo-admin").path("currentKm").asLong()); assertEquals("MISSING", state(), "a reading alone says nothing about the last service");
        assertTrue(car("v2", "demo-admin").path("currentKm").isNull(), "another car's record is not used");
        assertEquals(200, setPlan(5000, 6, 10_000L, "2026-10-20"), String.valueOf(body));
        assertEquals("OVERDUE", body.at("/due/state").asText()); assertEquals(-600, body.at("/due/kmLeft").asLong()); assertEquals("2027-04-20", body.at("/due/dueOn").asText());
        assertEquals("ACTIVE", jdbc.queryForObject("select status from vehicles where id='v1'", String.class), "a reminder never takes the car out of use");
        assertEquals(200, send(get("/api/v1/vehicles/v1"), null)); assertFalse(body.toString().contains("service"), "customers do not see it");
    }

    @Test
    void adminPlanIsCheckedAndRefusalsChangeNothing() throws Exception {
        reading("RETURN", "2026-12-20T03:00:00Z", 15_600);
        long before = version();
        for (Integer km : Arrays.asList(null, 499, 50_001)) assertEquals(400, setPlan(km, 6, null, null));
        for (Integer months : Arrays.asList(null, 0, 37)) assertEquals(400, setPlan(5000, months, null, null));
        assertEquals(400, setPlan(5000, 6, 10_000L, null)); assertEquals(400, setPlan(5000, 6, null, "2026-10-20"));
        assertEquals(400, setPlan(5000, 6, -1L, "2026-10-20")); assertEquals(400, setPlan(5000, 6, 15_600L, "2026-12-27"), "tomorrow in Vietnam");
        assertEquals(400, setPlan(5000, 6, 16_000L, "2026-12-19")); assertTrue(message().contains("15.600"), message());
        assertEquals(400, setPlan(5000, 6, 15_000L, "2026-12-21")); assertTrue(message().contains("15.600"), message());
        var stale = plan(5000, 6, null, null); stale.put("expectedVersion", before + 1); assertEquals(409, write(put("/api/v1/admin/vehicles/v1/service-plan"), stale, "demo-admin"));
        assertEquals(404, write(put("/api/v1/admin/vehicles/none/service-plan"), plan(5000, 6, null, null), "demo-admin"));
        for (String actor : List.of("demo-staff-dn", "demo-user")) assertEquals(403, write(put("/api/v1/admin/vehicles/v1/service-plan"), plan(5000, 6, null, null), actor));
        assertEquals(before, version());
        assertEquals(200, setPlan(500, 1, 15_700L, "2026-12-26"), "today in Vietnam, after the last record"); assertEquals("DUE_SOON", state());
        assertEquals(200, setPlan(50_000, 36, null, null)); assertEquals("MISSING", state(), "Admin may clear a wrong entry");
    }

    @Test
    void staffOfTheBranchRecordsAServiceAndTheHistoryKeepsWhoDidIt() throws Exception {
        reading("RETURN", "2026-12-20T03:00:00Z", 15_600);
        assertEquals(200, setPlan(5000, 6, 10_000L, "2026-10-20")); assertEquals("OVERDUE", state());
        long before = version();
        assertEquals(400, done(15_599L, "2026-12-26", "demo-staff-dn")); assertEquals("Số km không được nhỏ hơn số đã biết (15.600 km).", message());
        assertEquals(400, done(15_600L, "2026-10-19", "demo-staff-dn")); assertEquals(400, done(15_600L, "2026-12-27", "demo-staff-dn"));
        assertEquals(400, done(null, "2026-12-26", "demo-staff-dn")); assertEquals(400, done(15_600L, null, "demo-staff-dn"));
        assertEquals(403, done(15_600L, "2026-12-26", "demo-staff-hn")); assertEquals(403, done(15_600L, "2026-12-26", "demo-user"));
        assertEquals(before, version());
        assertEquals(200, done(15_650L, "2026-12-26", "demo-staff-dn"), String.valueOf(body));
        assertEquals("OK", body.at("/due/state").asText()); assertEquals(20_650, body.at("/due/dueKm").asLong()); assertEquals("2027-06-26", body.at("/due/dueOn").asText());
        assertEquals(before + 1, body.path("version").asLong());
        var last = body.path("history").get(0);
        assertEquals("DONE", last.path("kind").asText()); assertEquals("demo-staff-dn", last.path("actorId").asText()); assertEquals(15_650, last.path("km").asLong());
        assertEquals("SET", body.path("history").get(1).path("kind").asText());
        assertEquals(400, done(15_649L, "2026-12-26", "demo-admin"), "the last service is a known distance too");
        assertEquals(200, done(15_650L, "2026-12-26", "demo-admin"));
    }

    @Test
    void staffSeeOnlyTheCarsStandingAtTheirBranch() throws Exception {
        jdbc.update("update vehicles set current_branch_id='dn' where id='v1'");
        assertNotNull(car("v1", "demo-staff-dn")); assertNull(car("v1", "demo-staff-hn"));
        assertEquals(403, send(get("/api/v1/vehicles/service-schedule"), "demo-user")); assertEquals(401, send(get("/api/v1/vehicles/service-schedule"), null));
    }
}
