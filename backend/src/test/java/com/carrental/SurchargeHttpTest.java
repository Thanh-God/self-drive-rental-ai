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
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** RENT-5: surcharges at return follow the price list saved with the booking; the customer may refuse, Admin decides. */
@SpringBootTest(properties = {"app.jwt-secret=surcharge-test-secret-at-least-32-bytes-long", "app.seed-enabled=true",
    "app.seed-password=SurchargeTestOnly123!", "app.deposit-enabled=false", "app.payment-reconcile-ms=86400000",
    "app.contract-acceptance-enabled=false", "app.rental-balance-enabled=false", "app.return-policy-enabled=true", "app.condition-photos-required=false", "app.vehicle-documents-required=true",
    "spring.jpa.properties.hibernate.type.preferred_instant_jdbc_type=TIMESTAMP"})
@AutoConfigureMockMvc
@Import(SurchargeHttpTest.TimeConfig.class)
class SurchargeHttpTest {
    static final Path LICENSES;
    static { try { LICENSES = Files.createTempDirectory("surcharge-test-files-"); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r) {
        String url = System.getenv("KDRIVE_TEST_DB_URL");
        if (url != null) CancelBoundaryTest.verifySafeIsolatedDatabase(url, System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),
            System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"), System.getenv("KDRIVE_TEST_DB_USER"), System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("spring.datasource.url", () -> url == null ? "jdbc:h2:mem:surcharge;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1" : url);
        r.add("spring.datasource.username", () -> url == null ? "sa" : System.getenv("KDRIVE_TEST_DB_USER"));
        r.add("spring.datasource.password", () -> url == null ? "" : System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        r.add("app.license-photo-directory", LICENSES::toString);
        r.add("app.condition-photo-directory", () -> LICENSES.resolve("condition").toString());
    }
    static class FixtureClock extends Clock {
        Instant value = Instant.parse("2026-10-23T03:00:00Z");
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId z) { return this; }
        public Instant instant() { return value; }
    }
    @TestConfiguration
    static class TimeConfig { @Bean @Primary FixtureClock surchargeClock() { return new FixtureClock(); } }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired FixtureClock clock;
    @Autowired LicenseService licenses;
    @Autowired BookingService bookings;
    @Autowired RentalWorkflow rental;
    @Autowired TokenService tokens;
    @Autowired AccountService accounts;
    final ObjectMapper json = new ObjectMapper();
    final Actor user = new Actor("demo-user", "USER", "Synthetic");
    final Actor staff = new Actor("demo-staff-dn", "STAFF", "Synthetic");
    JsonNode body;

    @BeforeEach
    void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        jdbc.update("delete from booking_return_settlements where kind='REVERSAL'"); // they point at the row they undo
        for (String t : List.of("booking_return_settlements", "payment_events", "payment_refunds", "payment_transactions", "reviews", "incident_events", "incident_cases",
            "vehicle_handover_records", "invoice_items", "invoices", "contracts", "booking_status_history", "bookings"))
            jdbc.update("delete from " + t);
        jdbc.update("update vehicle_categories set fee_fuel_step=130000,fee_cleaning=150000,fee_odor=null where id=(select category_id from vehicles where id='v1')");
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE',seats=5,transmission='AUTO',inspection_expires_on=?,insurance_expires_on=? where id in ('v1','v3')",
            LocalDate.of(2030, 12, 31), LocalDate.of(2030, 12, 31));
        clock.value = Instant.parse("2026-10-23T03:00:00Z");
        var old = licenses.mine(user);
        licenses.save(user, new LicenseService.View(null, "SYNTHETIC-FEES-NOT-REAL", "VN_2025", "B", LocalDate.of(2035, 12, 31), false,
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
    static final String POLICY = com.carrental.modules.booking.service.ReturnPolicy.VERSION;
    long version(String id) { return jdbc.queryForObject("select version from bookings where id=?", Long.class, id); }
    String status(String id) { return jdbc.queryForObject("select status from bookings where id=?", String.class, id); }
    void refused(int expected, int actual, String text) { assertEquals(expected, actual, String.valueOf(body)); assertTrue(body.path("message").asText().contains(text), String.valueOf(body)); }
    String category() { return jdbc.queryForObject("select category_id from vehicles where id='v1'", String.class); }
    JsonNode categoryRow() throws Exception {
        assertEquals(200, send(get("/api/v1/admin/vehicle-categories"), "demo-admin"));
        for (var row : body) if (row.path("id").asText().equals(category())) return row;
        throw new AssertionError(body);
    }
    int prices(Object fuel, Object cleaning, Object odor, String revision, String actor) throws Exception {
        var input = new HashMap<String, Object>(); input.put("fuelStepVnd", fuel); input.put("cleaningVnd", cleaning); input.put("odorVnd", odor); input.put("expectedRevision", revision);
        return jsonCall(put("/api/v1/admin/vehicle-categories/" + category() + "/surcharges"), input, actor);
    }
    /** What the booking page sends: the trip and, when given, exactly the prices the quote showed. */
    Map<String, Object> trip(JsonNode quote) {
        var input = new HashMap<String, Object>(Map.of("vehicleId", "v1", "pickupBranchId", "dn", "returnBranchId", "dn", "pickupDate", "2026-10-26", "returnDate", "2026-10-28", "pickupTime", "09:00", "returnTime", "17:00"));
        if (quote != null) { input.put("expectedTotal", quote.path("total").asLong()); input.put("returnPolicyVersion", POLICY); input.put("returnPolicyAccepted", true);
            if (quote.at("/returnPolicy/terms").has("surcharges")) input.put("surcharges", quote.at("/returnPolicy/terms/surcharges")); }
        return input;
    }
    JsonNode quote() throws Exception { assertEquals(200, jsonCall(post("/api/v1/bookings/quote"), trip(null), "demo-user"), String.valueOf(body)); return body; }
    String confirmed() throws Exception {
        assertEquals(201, jsonCall(post("/api/v1/bookings"), trip(quote()), "demo-user"), String.valueOf(body));
        String id = body.path("id").asText();
        rental.apply(staff, id, TestActions.forNext("CONFIRMED", version(id), "ok", "ok", true, false));
        return id;
    }
    /** Handed over with 6 of 8 steps and received back on time with {@code fuel} steps. */
    String returned(int fuel) throws Exception { String id = confirmed(); giveBack(id, fuel); return id; }
    void giveBack(String id, int fuel) {
        clock.value = Instant.parse("2026-10-26T03:00:00Z");
        rental.apply(staff, id, TestActions.forNext("IN_PROGRESS", version(id), "ok", "ok", true, false));
        clock.value = Instant.parse("2026-10-28T03:00:00Z");
        rental.apply(staff, id, new BookingService.Action("RETURNED", version(id), "ok", "Xe bẩn", false, false, null, LocalDate.of(2026, 10, 28), 0L, fuel, 12150L));
    }
    JsonNode booking(String id) throws Exception { assertEquals(200, send(get("/api/v1/bookings/" + id), "demo-user")); return body.path("booking"); }
    JsonNode items(String id) throws Exception { return booking(id).at("/returnAssessment/otherPenalties"); }
    int charge(String id, String kind, String note, boolean photo, String actor) throws Exception {
        var request = multipart("/api/v1/bookings/" + id + "/surcharges");
        if (photo) request.file(photo());
        request.param("kind", kind).param("note", note).param("version", String.valueOf(version(id)));
        return send(request, actor);
    }
    static org.springframework.mock.web.MockMultipartFile photo() throws Exception {
        var out = new java.io.ByteArrayOutputStream(); javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(40, 30, java.awt.image.BufferedImage.TYPE_INT_RGB), "png", out);
        return new org.springframework.mock.web.MockMultipartFile("photo", "x.png", "image/png", out.toByteArray());
    }
    int answer(String id, String item, boolean agreed, String note, String actor) throws Exception {
        var input = new HashMap<String, Object>(Map.of("agreed", agreed, "version", version(id))); input.put("note", note);
        return jsonCall(post("/api/v1/bookings/" + id + "/surcharges/" + item + "/answer"), input, actor);
    }
    int decide(String id, String item, Object amount, String reason, String actor) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/surcharges/" + item + "/decision"), Map.of("amountVnd", amount, "reason", reason, "version", version(id)), actor);
    }
    int collect(String id, long amount, String reference) throws Exception {
        return jsonCall(post("/api/v1/bookings/" + id + "/return-settlements"), Map.of("kind", "RECEIPT", "amountVnd", amount, "method", "CASH", "reference", reference, "reason", "Thu phụ phí",
            "idempotencyKey", UUID.randomUUID().toString(), "expectedVersion", version(id), "confirmed", true), "demo-staff-dn");
    }
    int complete(String id) throws Exception { return jsonCall(post("/api/v1/bookings/" + id + "/actions"), Map.of("next", "COMPLETED", "version", version(id), "reason", "ok"), "demo-staff-dn"); }
    Map<String, Long> invoice(String id) {
        var lines = new TreeMap<String, Long>();
        jdbc.query("select x.name,x.amount from invoice_items x join invoices i on i.id=x.invoice_id where i.booking_id=?", rs -> { lines.put(rs.getString(1), rs.getLong(2)); }, id);
        lines.put("total", jdbc.queryForObject("select total from invoices where booking_id=?", Long.class, id));
        return lines;
    }

    @Test void onlyAdminEditsThePricesAndBlankMeansNotCharged() throws Exception {
        String first = categoryRow().path("revision").asText();
        assertEquals(130000, categoryRow().at("/surcharges/fuelStepVnd").asLong());
        assertFalse(categoryRow().path("surcharges").has("odorVnd"));
        for (String other : List.of("demo-user", "demo-staff-dn")) assertEquals(403, prices(1, 1, 1, first, other));
        for (Object wrong : List.of(0, -5, 1.5, 10_000_001)) refused(400, prices(wrong, null, null, first, "demo-admin"), "số tiền nguyên");
        assertEquals(200, prices(180000, null, 500000, first, "demo-admin"));
        assertEquals("{\"fuelStepVnd\":180000,\"odorVnd\":500000}", categoryRow().path("surcharges").toString());
        refused(409, prices(1000, null, null, first, "demo-admin"), "đã thay đổi");
        // Renaming keeps the prices, and a rename based on the old prices is refused.
        String name = categoryRow().path("name").asText(), url = "/api/v1/admin/vehicle-categories/" + category();
        refused(409, jsonCall(put(url), Map.of("name", "X", "expectedRevision", first), "demo-admin"), "đã thay đổi");
        assertEquals(200, jsonCall(put(url), Map.of("name", name, "expectedRevision", categoryRow().path("revision").asText()), "demo-admin"));
        assertEquals(180000, body.at("/surcharges/fuelStepVnd").asLong());
        assertEquals(200, prices(null, null, null, categoryRow().path("revision").asText(), "demo-admin"));
        assertFalse(categoryRow().has("surcharges"));
        assertEquals(200, send(get("/api/v1/admin/vehicle-brands"), "demo-admin")); assertFalse(body.get(0).has("surcharges"));
    }

    @Test void theCustomerAgreesToTheQuotedPricesAndTheyStayWithTheBooking() throws Exception {
        var quoted = quote();
        assertEquals("{\"fuelStepVnd\":130000,\"cleaningVnd\":150000}", quoted.at("/returnPolicy/terms/surcharges").toString());
        assertEquals(200, prices(140000, 150000, null, categoryRow().path("revision").asText(), "demo-admin"));
        refused(409, jsonCall(post("/api/v1/bookings"), trip(quoted), "demo-user"), "Bảng phụ phí khi trả xe đã thay đổi");
        var silent = trip(quote()); silent.remove("surcharges");
        refused(409, jsonCall(post("/api/v1/bookings"), silent, "demo-user"), "Bảng phụ phí");
        String id = confirmed();
        var articles = json.readTree(jdbc.queryForObject("select snapshot from contracts where booking_id=?", String.class, id)).path("articles").toString();
        for (String clause : List.of("140.000 đ cho mỗi vạch thiếu", "Xe bẩn nặng cần vệ sinh: 150.000 đ", "không tự trừ vào tiền cọc")) assertTrue(articles.contains(clause), clause);
        assertFalse(articles.contains("có mùi"), "an item without a price is not in the contract");
        assertEquals(200, prices(9000, null, null, categoryRow().path("revision").asText(), "demo-admin"));
        giveBack(id, 4);
        assertEquals(280000, items(id).get(0).path("amountVnd").asLong());
    }

    @Test void missingFuelIsChargedPerStepAndCollectedBeforeCompletion() throws Exception {
        String id = returned(4);
        var fuel = items(id).get(0);
        assertEquals(1, items(id).size());
        assertEquals(List.of("FUEL", "130000", "2", "260000", "APPROVED"), List.of(fuel.at("/surcharge/kind").asText(), fuel.at("/surcharge/unitVnd").asText(), fuel.at("/surcharge/quantity").asText(), fuel.path("amountVnd").asText(), fuel.path("status").asText()));
        assertEquals(260000, booking(id).at("/returnSettlement/outstandingAmount").asLong());
        refused(409, complete(id), "chưa thu");
        assertEquals(200, collect(id, 260000, "PT-1"), String.valueOf(body));
        assertEquals(200, complete(id), "the customer's silence blocks nothing: " + body);
        assertEquals(Map.of("Tiền thuê xe", 1300000L, "Phí tuyến nhận/trả", 0L, "Thiếu nhiên liệu/pin (2 vạch)", 260000L, "total", 1560000L), withoutZeroLateRows(invoice(id)));
        refused(409, answer(id, fuel.path("id").asText(), true, null, "demo-user"), "chưa hoàn tất");
    }
    static Map<String, Long> withoutZeroLateRows(Map<String, Long> lines) { lines.remove("Tiền thuê ngày trễ"); lines.remove("Phạt trả muộn 10%"); return lines; }

    @Test void aFullerTankIsNeitherChargedNorPaidBack() throws Exception {
        String id = returned(8);
        assertEquals(0, items(id).size()); assertEquals(0, booking(id).at("/returnSettlement/originalAmount").asLong());
        assertEquals(200, complete(id), String.valueOf(body)); assertEquals(1300000, invoice(id).get("total"));
    }

    @Test void bookingsMadeWithoutPricesAreNeverCharged() throws Exception {
        jdbc.update("update vehicle_categories set fee_fuel_step=null,fee_cleaning=null");
        String id = confirmed();
        assertFalse(booking(id).at("/returnPolicy/terms").has("surcharges"));
        jdbc.update("update vehicle_categories set fee_fuel_step=130000,fee_cleaning=150000");
        giveBack(id, 1);
        assertEquals(0, items(id).size());
        refused(409, charge(id, "CLEANING", "Bùn", true, "demo-staff-dn"), "không thu mục");
    }

    @Test void cleaningNeedsTheReturnBranchAPhotoAndANoteAndIsChargedOnce() throws Exception {
        String id = returned(6);
        refused(400, charge(id, "CLEANING", "Bùn đất ở sàn xe", false, "demo-staff-dn"), "Thiếu ảnh");
        refused(400, charge(id, "CLEANING", "  ", true, "demo-staff-dn"), "căn cứ thu");
        refused(400, charge(id, "FUEL", "Thêm tay", true, "demo-staff-dn"), "Chọn vệ sinh xe hoặc khử mùi");
        refused(409, charge(id, "ODOR", "Mùi thuốc lá", true, "demo-staff-dn"), "không thu mục");
        for (String other : List.of("demo-user", "demo-admin")) assertEquals(403, charge(id, "CLEANING", "Bùn", true, other), other);
        assertEquals(404, charge(id, "CLEANING", "Bùn", true, "demo-staff-hn"), "a branch outside the trip does not even see the booking");
        assertEquals(0, items(id).size());
        assertEquals(200, charge(id, "CLEANING", " Bùn đất ở sàn xe ", true, "demo-staff-dn"), String.valueOf(body));
        refused(409, charge(id, "CLEANING", "Lần hai", true, "demo-staff-dn"), "đã có khoản này");
        var item = items(id).get(0);
        assertEquals(List.of("150000", "Bùn đất ở sàn xe", "APPROVED"), List.of(item.path("amountVnd").asText(), item.path("reason").asText(), item.path("status").asText()));
        assertFalse(booking(id).toString().contains(".jpg"), "the private file name stays on the server");
        String url = "/api/v1/bookings/" + id + "/surcharges/" + item.path("id").asText() + "/photo";
        for (String reader : List.of("demo-user", "demo-staff-dn", "demo-admin")) {
            var r = mvc.perform(get(url).header("Authorization", bearer(reader))).andReturn().getResponse();
            assertEquals(200, r.getStatus()); assertEquals("image/jpeg", r.getContentType()); assertTrue(r.getContentAsByteArray().length > 100);
        }
        assertEquals(404, send(get(url.replace(item.path("id").asText(), "khong-co")), "demo-user"));
    }

    @Test void aRefusedChargeWaitsForAdminWhoMayLowerIt() throws Exception {
        String id = returned(5); charge(id, "CLEANING", "Bùn đất", true, "demo-staff-dn");
        String fuel = items(id).get(0).path("id").asText(), cleaning = items(id).get(1).path("id").asText();
        refused(400, answer(id, cleaning, false, " ", "demo-user"), "lý do");
        for (String other : List.of("demo-staff-dn", "demo-admin")) assertEquals(403, answer(id, cleaning, false, "Không", other));
        refused(409, decide(id, cleaning, 0, "Bỏ", "demo-admin"), "khách không đồng ý");
        assertEquals(200, answer(id, fuel, true, null, "demo-user"));
        assertEquals(200, answer(id, cleaning, false, "Xe chỉ bám bụi", "demo-user"));
        refused(409, answer(id, cleaning, true, null, "demo-user"), "đã trả lời");
        refused(409, collect(id, 280000, "PT-2"), "quản trị viên quyết định");
        refused(409, complete(id), "quản trị viên quyết định");
        for (String other : List.of("demo-staff-dn", "demo-user")) assertEquals(403, decide(id, cleaning, 100000, "Giảm", other));
        for (Object wrong : List.of(150001, -1, 0.5)) refused(400, decide(id, cleaning, wrong, "Giảm", "demo-admin"), "từ 0 đến 150000");
        assertEquals(200, decide(id, cleaning, 100000, "Bẩn nhẹ", "demo-admin"), String.valueOf(body));
        refused(409, decide(id, cleaning, 0, "Đổi ý", "demo-admin"), "khách không đồng ý");
        assertEquals(230000, booking(id).at("/returnSettlement/outstandingAmount").asLong());
        assertEquals(200, collect(id, 230000, "PT-3"), String.valueOf(body)); assertEquals(200, complete(id), String.valueOf(body));
        assertEquals(List.of(130000L, 100000L, 1530000L), List.of(invoice(id).get("Thiếu nhiên liệu/pin (1 vạch)"), invoice(id).get("Vệ sinh xe bẩn nặng"), invoice(id).get("total")));
        assertFalse(jdbc.queryForObject("select snapshot from invoices where booking_id=?", String.class, id).contains(".jpg"));
    }

    @Test void aDroppedChargeLeavesNothingToPay() throws Exception {
        String id = returned(6); charge(id, "CLEANING", "Bùn đất", true, "demo-staff-dn");
        String cleaning = items(id).get(0).path("id").asText();
        answer(id, cleaning, false, "Xe sạch", "demo-user");
        assertEquals(200, decide(id, cleaning, 0, "Ảnh không rõ", "demo-admin"));
        assertEquals("REJECTED", items(id).get(0).path("status").asText());
        assertEquals(200, complete(id), String.valueOf(body)); assertFalse(invoice(id).containsKey("Vệ sinh xe bẩn nặng"));
    }

    @Test void adminCannotGoBelowWhatWasAlreadyCollected() throws Exception {
        String id = returned(4); String fuel = items(id).get(0).path("id").asText();
        assertEquals(200, collect(id, 260000, "PT-4"));
        assertEquals(200, answer(id, fuel, false, "Đồng hồ sai", "demo-user"));
        refused(409, decide(id, fuel, 130000, "Giảm", "demo-admin"), "Đảo ghi nhận");
        String receipt = booking(id).at("/returnSettlement/entries/0/id").asText();
        assertEquals(200, jsonCall(post("/api/v1/bookings/" + id + "/return-settlements"), Map.of("kind", "REVERSAL", "reversesId", receipt, "reason", "Trả lại khách",
            "idempotencyKey", UUID.randomUUID().toString(), "expectedVersion", version(id), "confirmed", true), "demo-admin"), String.valueOf(body));
        assertEquals(200, decide(id, fuel, 130000, "Giảm", "demo-admin"), String.valueOf(body));
        assertEquals(130000, booking(id).at("/returnSettlement/outstandingAmount").asLong());
    }

    @Test void nobodyElseReadsOrAnswersAndOldPagesAreRefused() throws Exception {
        String id = returned(4), fuel = items(id).get(0).path("id").asText();
        var account = accounts.registerUserPendingVerification("fees-" + UUID.randomUUID() + "@example.test", "Other synthetic", "SurchargeTestOnly123!");
        jdbc.update("update users set email_verified_at=current_timestamp where id=?", account.id);
        assertEquals(404, answer(id, fuel, true, null, account.id));
        refused(409, jsonCall(post("/api/v1/bookings/" + id + "/surcharges/" + fuel + "/answer"), Map.of("agreed", true, "version", version(id) - 1), "demo-user"), "đã thay đổi");
        assertEquals("null", String.valueOf(items(id).get(0).at("/surcharge/answer").isMissingNode() ? null : "answered"));
    }

    @Test void twoAnswersAtTheSameMomentLeaveOne() throws Exception {
        String id = returned(4), fuel = items(id).get(0).path("id").asText(); long version = version(id);
        var gate = new CountDownLatch(1); var pool = Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> agree = () -> race(gate, id, fuel, Map.of("agreed", true, "version", version)), refuse = () -> race(gate, id, fuel, Map.of("agreed", false, "note", "Không", "version", version));
            var a = pool.submit(agree); var b = pool.submit(refuse); gate.countDown();
            var codes = new ArrayList<>(List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS))); Collections.sort(codes);
            assertEquals(List.of(200, 409), codes);
        } finally { pool.shutdownNow(); }
        assertEquals(1, items(id).size()); assertTrue(items(id).get(0).at("/surcharge/answer").isObject());
    }
    int race(CountDownLatch gate, String id, String item, Map<String, Object> input) throws Exception {
        gate.await();
        return mvc.perform(post("/api/v1/bookings/" + id + "/surcharges/" + item + "/answer").contentType("application/json").content(json.writeValueAsString(input))
            .header("Authorization", bearer("demo-user"))).andReturn().getResponse().getStatus();
    }
}
