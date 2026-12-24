package com.carrental;

import com.carrental.modules.booking.service.*;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.operation.service.RentalWorkflow;
import com.carrental.modules.user.service.*;
import com.carrental.security.*;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.*;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import java.time.*;
import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:schedule-warnings;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=", "app.jwt-secret=schedule-warning-test-secret-at-least-32-bytes",
        "app.seed-enabled=true", "app.seed-password=WarningFixtureOnly123!", "app.deposit-enabled=false", "app.return-policy-enabled=false"})
@AutoConfigureMockMvc
@Import(ScheduleWarningHttpTest.TimeConfig.class)
class ScheduleWarningHttpTest {
    static final Path PHOTOS;
    static { try { PHOTOS=Files.createTempDirectory("schedule-warning-synthetic-"); } catch(Exception e) {throw new IllegalStateException(e);} }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry r) {
        r.add("app.license-photo-directory",()->PHOTOS.toString());
        String url=System.getenv("KDRIVE_TEST_DB_URL");
        if(url!=null) {
            CancelBoundaryTest.verifySafeIsolatedDatabase(url,System.getenv("KDRIVE_TEST_REQUIRED_SCHEMA_PREFIX"),System.getenv("KDRIVE_TEST_FIXTURE_MARKER_TOKEN"),System.getenv("KDRIVE_TEST_DB_USER"),System.getenv("KDRIVE_TEST_DB_PASSWORD"));
            r.add("spring.datasource.url",()->url);
            r.add("spring.datasource.username",()->System.getenv("KDRIVE_TEST_DB_USER"));
            r.add("spring.datasource.password",()->System.getenv("KDRIVE_TEST_DB_PASSWORD"));
        }
    }
    static class TestClock extends Clock {
        Instant now=Instant.parse("2026-10-25T03:00:00Z");
        public Instant instant(){return now;} public ZoneId getZone(){return ZoneOffset.UTC;}
        public Clock withZone(ZoneId zone){return Clock.fixed(now,zone);}
    }
    @TestConfiguration static class TimeConfig {@Bean @Primary TestClock warningClock(){return new TestClock();}}
    @Autowired BookingService bookings;
    @Autowired RentalWorkflow rental;
    @Autowired LicenseService licenses;
    @Autowired AccountService accounts;
    @Autowired TokenService tokens;
    @Autowired TestClock clock;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @org.springframework.boot.test.mock.mockito.SpyBean BookingRepository repo;
    final Actor user=new Actor("demo-user","USER","Synthetic"), staff=new Actor("demo-staff-dn","STAFF","DN"),
            wrongStaff=new Actor("demo-staff-hn","STAFF","HN"), admin=new Actor("demo-admin","ADMIN","Admin");
    String a,b;
    Actor other;
    @BeforeEach void setup() {
        CancelBoundaryTest.verifySafeIsolatedDatabase(jdbc);
        if(System.getenv("KDRIVE_TEST_DB_URL")!=null) {
            try(var connection=jdbc.getDataSource().getConnection()) {
                assertEquals("MySQL",connection.getMetaData().getDatabaseProductName());
                assertEquals(System.getenv("KDRIVE_TEST_EXPECTED_SCHEMA"),connection.getCatalog());
            } catch(java.sql.SQLException e) {throw new IllegalStateException(e);}
        }
        for(String t:List.of("booking_return_settlements","payment_events","payment_refunds","payment_transactions","reviews","incident_events","incident_cases","vehicle_handover_records","invoice_items","invoices","contracts","booking_status_history","bookings"))jdbc.update("delete from "+t);
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE',daily_price=650000 where id='v1'");
        clock.now=Instant.parse("2026-10-25T03:00:00Z");
        var old=licenses.mine(user);
        licenses.save(user,new LicenseService.View(null,"SYNTHETIC-WARNING-NOT-REAL","VN_2025","B",LocalDate.of(2035,12,31),false,"PENDING",old==null?0:old.version()));
        LicensePhotoFixture.approved(licenses,user);
        a=bookings.create(user,new BookingService.Input("v1","dn","dn",null,null,1300000L,LocalDate.of(2026,10,25),LocalDate.of(2026,10,27))).id();
        action(a,"CONFIRMED");action(a,"IN_PROGRESS");
        clock.now=Instant.parse("2026-10-27T03:00:00Z");
        b=bookings.create(user,new BookingService.Input("v1","dn","dn",null,null,650000L,LocalDate.of(2026,10,28),LocalDate.of(2026,10,29))).id();
        action(b,"CONFIRMED");
        var account=accounts.registerUserPendingVerification("warning-"+UUID.randomUUID()+"@example.test","Other synthetic","WarningFixtureOnly123!");
        jdbc.update("update users set email_verified_at=current_timestamp where id=?", account.id);
        other=new Actor(account.id,"USER","Other synthetic");
        jdbc.update("update bookings set user_id=? where id=?",other.id(),a);
        clearInvocations(repo);
    }
    void action(String id,String next){var current=bookings.view(bookings.require(admin,id));rental.apply(staff,id,TestActions.forNext(next,current.version(),"Synthetic","Synthetic condition",true,false));}
    org.springframework.mock.web.MockHttpServletResponse response(Actor actor,String path)throws Exception{
        return mvc.perform(get("/api/v1/bookings"+path).header("Authorization","Bearer "+tokens.issue(accounts.require(actor.id())))).andReturn().getResponse();
    }
    JsonNode read(Actor actor,String path)throws Exception{var r=response(actor,path);assertEquals(200,r.getStatus());return json.readTree(r.getContentAsString());}
    JsonNode row(JsonNode list,String id){for(var node:list)if(id.equals(node.path("id").asText()))return node;throw new AssertionError("Missing row "+id);}
    @Test void staffAndAdminGetEarlyWarningAndExistingFieldsUnchanged()throws Exception{
        for(var actor:List.of(staff,admin)){
            var list=read(actor,"");var detail=read(actor,"/"+a).get("booking");
            assertEquals(row(list,a),detail);
            var warning=detail.at("/scheduleWarnings/items/0");
            assertEquals("RETURN_DUE_NEXT_DAY_BOOKING",warning.path("kind").asText());
            assertEquals(b,warning.path("relatedBookingId").asText());assertEquals("2026-10-27",warning.path("bookedReturnDate").asText());
            assertEquals(clock.now.toString(),detail.at("/scheduleWarnings/checkedAt").asText());
            ObjectNode withoutWarning=detail.deepCopy();withoutWarning.remove("scheduleWarnings");
            // Compare the wire JSON on both sides (valueToTree retains Java LongNode vs parsed IntNode).
            assertEquals(json.readTree(json.writeValueAsString(bookings.view(bookings.require(admin,a)))),withoutWarning);
            for(String field:List.of("deposit","returnPolicy","returnAssessment","returnSettlement"))assertTrue(detail.has(field));
        }
    }
    @Test void overdueListAndSingleDetailUseCompleteScheduleAndRefreshAfterReturn()throws Exception{
        clock.now=Instant.parse("2026-10-27T17:00:00Z");
        var next=read(staff,"/"+b).at("/booking/scheduleWarnings/items/0");
        assertEquals("PREDECESSOR_NOT_RETURNED",next.path("kind").asText());assertEquals(a,next.path("relatedBookingId").asText());assertEquals(1,next.path("lateDays").asInt());
        assertEquals("OVERDUE",read(admin,"/"+a).at("/booking/scheduleWarnings/items/0/kind").asText());
        action(a,"RETURNED");
        assertTrue(read(staff,"/"+b).at("/booking/scheduleWarnings/items").isEmpty());
        assertTrue(read(admin,"/"+a).at("/booking/scheduleWarnings/items").isEmpty());
    }
    @Test void usersNeverReceiveWarningsOrOtherBookingIds()throws Exception{
        clock.now=Instant.parse("2026-10-27T17:00:00Z");
        var list=read(user,"");assertEquals(1,list.size());assertEquals(b,list.get(0).path("id").asText());
        assertFalse(list.get(0).has("scheduleWarnings"));
        var detail=response(user,"/"+b);assertFalse(detail.getContentAsString().contains(a));
        assertFalse(json.readTree(detail.getContentAsString()).get("booking").has("scheduleWarnings"));
        assertEquals(404,response(user,"/"+a).getStatus());
        assertFalse(read(other,"/"+a).get("booking").has("scheduleWarnings"));
        verify(repo,never()).searchSchedule(anyList(),any());
    }
    @Test void wrongBranchCannotReadOrDiscoverRelatedIds()throws Exception{
        assertTrue(read(wrongStaff,"").isEmpty());assertEquals(404,response(wrongStaff,"/"+a).getStatus());assertEquals(404,response(wrongStaff,"/"+b).getStatus());
        verify(repo,never()).searchSchedule(anyList(),any());
    }
    @Test void scheduleReadIsBatchedAndDoesNotWrite()throws Exception{
        jdbc.update("update vehicles set current_branch_id='dn',status='ACTIVE' where id='v3'");
        var request=new BookingService.Input("v3","dn","dn",null,null,null,LocalDate.of(2026,11,2),LocalDate.of(2026,11,3));
        long total=bookings.quote(user,request).total();
        String otherVehicle=bookings.create(user,new BookingService.Input("v3","dn","dn",null,null,total,request.pickupDate(),request.returnDate())).id();
        clearInvocations(repo);
        var before=jdbc.queryForList("select id,status,version,return_assessment,deposit_amount from bookings order by id");
        var list=read(admin,"");assertEquals(3,list.size());
        assertTrue(row(list,otherVehicle).at("/scheduleWarnings/items").isEmpty());
        verify(repo,times(1)).searchSchedule(argThat(ids->ids.size()==2 && new HashSet<>(ids).equals(Set.of("v1","v3"))),eq(clock.now));
        assertEquals(before,jdbc.queryForList("select id,status,version,return_assessment,deposit_amount from bookings order by id"));
        assertEquals(0,jdbc.queryForObject("select count(*) from payment_transactions",Integer.class));
    }
    @Test void noRiskIsExplicitEmptyArrayAndTimestampAdvances()throws Exception{
        clock.now=Instant.parse("2026-10-26T03:00:00Z");
        var early=read(staff,"/"+a).at("/booking/scheduleWarnings");assertTrue(early.path("items").isArray());assertTrue(early.path("items").isEmpty());
        clock.now=clock.now.plusSeconds(60);var later=read(staff,"/"+a).at("/booking/scheduleWarnings");
        assertEquals(clock.now.toString(),later.path("checkedAt").asText());assertNotEquals(early.path("checkedAt"),later.path("checkedAt"));
    }

    String confirmed(String from,String to,LocalDate pickup,LocalDate back){
        var ask=new BookingService.Input("v1",from,to,null,null,null,pickup,back);
        long total=bookings.quote(user,ask).total();
        String id=bookings.create(user,new BookingService.Input("v1",from,to,null,null,total,pickup,back)).id();
        action(id,"CONFIRMED");return id;
    }
    void noShow(String id){bookings.noShow(staff,id,bookings.view(bookings.require(admin,id)).version(),true,true,true,"Synthetic no-show");}
    @Test void confirmedBookingPastItsPickupDayIsFlaggedToStaffUntilItIsClosed()throws Exception{
        action(a,"RETURNED");
        clock.now=Instant.parse("2026-10-28T16:59:59Z"); // still 28/10 in Vietnam
        assertTrue(read(staff,"/"+b).at("/booking/scheduleWarnings/items").isEmpty());
        clock.now=Instant.parse("2026-10-28T17:00:00Z");
        for(var actor:List.of(staff,admin)){
            var items=read(actor,"/"+b).at("/booking/scheduleWarnings/items");
            assertEquals(1,items.size());assertEquals("PICKUP_MISSED",items.at("/0/kind").asText());
            assertEquals(1,items.at("/0/lateDays").asInt());assertTrue(items.at("/0/relatedBookingId").isNull());
        }
        assertFalse(read(user,"/"+b).get("booking").has("scheduleWarnings"));
        noShow(b);
        assertTrue(read(staff,"/"+b).at("/booking/scheduleWarnings/items").isEmpty());
    }
    @Test void twoMissedPickupsDoNotBlockEachOtherFromBeingClosedAfterTheCarMoved(){
        action(a,"RETURNED");
        String c=confirmed("dn","dn",LocalDate.of(2026,10,30),LocalDate.of(2026,10,31));
        clock.now=Instant.parse("2026-11-02T03:00:00Z");
        jdbc.update("update vehicles set current_branch_id='hn' where id='v1'");
        noShow(b);
        rental.apply(staff,c,TestActions.forNext("CANCELLED",bookings.view(bookings.require(admin,c)).version(),"Synthetic","Synthetic condition",true,false));
        for(String id:List.of(b,c))assertEquals("CANCELLED",jdbc.queryForObject("select status from bookings where id=?",String.class,id));
        assertTrue(bookings.quote(user,new BookingService.Input("v1","hn","hn",null,null,null,LocalDate.of(2026,11,5),LocalDate.of(2026,11,6))).total()>0);
    }
    @Test void closingAOneWayTripStillProtectsTheNextLiveBookingAtItsDestination(){
        action(a,"RETURNED");
        String oneWay=confirmed("dn","hn",LocalDate.of(2026,10,30),LocalDate.of(2026,10,31));
        String next=confirmed2("hn",LocalDate.of(2026,11,5),LocalDate.of(2026,11,6));
        clock.now=Instant.parse("2026-11-02T03:00:00Z");
        var error=assertThrows(com.carrental.exception.DomainException.class,()->noShow(oneWay));
        assertTrue(error.getMessage().contains("chi nhánh nhận"),error.getMessage());
        for(String id:List.of(oneWay,next))assertEquals("CONFIRMED",jdbc.queryForObject("select status from bookings where id=?",String.class,id));
    }
    String confirmed2(String branch,LocalDate pickup,LocalDate back){
        var ask=new BookingService.Input("v1",branch,branch,null,null,null,pickup,back);
        long total=bookings.quote(user,ask).total();
        String id=bookings.create(user,new BookingService.Input("v1",branch,branch,null,null,total,pickup,back)).id();
        rental.apply(wrongStaff,id,TestActions.forNext("CONFIRMED",bookings.view(bookings.require(admin,id)).version(),"Synthetic","Synthetic condition",true,false));return id;
    }
}
