package com.carrental.modules.operation.service;
import com.carrental.modules.operation.entity.IncidentCase;
import com.carrental.modules.operation.repository.IncidentCaseRepository;
import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.vehicle.service.VehicleService;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.modules.contract.service.ContractTerms;
import com.carrental.exception.DomainException;
import com.carrental.security.Actor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.JdbcTemplate;
import java.time.*;
import java.util.*;
@Service public class IncidentService {
 private final IncidentCaseRepository repo;private final BookingService bookings;private final VehicleService vehicles;private final BranchService branches;private final JdbcTemplate jdbc;private final Clock clock;private final org.springframework.context.ApplicationEventPublisher publisher;private final com.carrental.modules.contract.service.ContractService contracts;
 private static final ZoneId VN=ZoneId.of("Asia/Ho_Chi_Minh");
 public IncidentService(IncidentCaseRepository r,BookingService b,VehicleService v,BranchService br,JdbcTemplate j,Clock c,org.springframework.context.ApplicationEventPublisher p,com.carrental.modules.contract.service.ContractService ct){publisher=p;contracts=ct;repo=r;bookings=b;vehicles=v;branches=br;jdbc=j;clock=c;}
 public record Input(String bookingId,String kind,Instant occurredAt,String description,String evidenceReference,boolean blockVehicle,FineInput fine,String cause){
  public Input(String bookingId,String kind,Instant occurredAt,String description,String evidenceReference,boolean blockVehicle,FineInput fine){this(bookingId,kind,occurredAt,description,evidenceReference,blockVehicle,fine,null);}
  public Input(String bookingId,String kind,Instant occurredAt,String description,String evidenceReference,boolean blockVehicle){this(bookingId,kind,occurredAt,description,evidenceReference,blockVehicle,null);}
 }
 public record FineInput(String noticeNumber,String issuingAuthority,String violationAct,java.math.BigDecimal fineAmount,LocalDate fineDueDate){}
 public record FinePayment(String next,long version,String evidence){}
 public record Version(long version){}
 public record FineView(String noticeNumber,String issuingAuthority,String violationAct,Long fineAmount,LocalDate fineDueDate,String paymentStatus,String paymentEvidence,Instant emailSentAt){}
 public record MyNotice(View incident,String vehicleId,String vehicleName,@com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String secondDriver){
  static MyNotice of(View incident,com.carrental.modules.booking.entity.Booking b){var d=com.carrental.modules.booking.service.SecondDriver.view(b);return new MyNotice(incident,b.vehicleId,b.vehicleName,d==null?null:d.fullName());}
 }
 public record Update(String next,long version,long assessedDamage,long thirdPartyCoverage,long requestedAmount,String responsibilityBasis,String note,LocalDate claimDueDate,Integer workshopDays,String workshopBasis,boolean customerFault){
  public Update(String next,long version,long assessedDamage,long thirdPartyCoverage,long requestedAmount,String responsibilityBasis,String note,LocalDate claimDueDate){this(next,version,assessedDamage,thirdPartyCoverage,requestedAmount,responsibilityBasis,note,claimDueDate,null,null,false);}
  public Update(String next,long version,long assessedDamage,long thirdPartyCoverage,long requestedAmount,String responsibilityBasis,String note){this(next,version,assessedDamage,thirdPartyCoverage,requestedAmount,responsibilityBasis,note,null);}
 }
 public record ClaimPayment(String next,Long version,java.math.BigDecimal amount,String evidence){}
 public record ClaimView(LocalDate dueDate,String paymentStatus,String paymentEvidence,Instant settledAt,Instant emailSentAt,LocalDate replyUntil){}
 /** Part of requestedAmount: days in the workshop at the booking's daily price. */
 public record WorkshopView(int days,long dailyRate,long amount,String basis){}
 /** What Điều 10 of the booking's contract allows; null for contracts without it. */
 public record DamageTerms(long dailyRate,int maxWorkshopDays,int replyDays){}
 public record View(String id,String bookingId,String kind,Instant occurredAt,Instant reportedAt,String description,String evidenceReference,String status,long assessedDamage,long thirdPartyCoverage,long requestedAmount,String responsibilityBasis,long version,FineView fine,ClaimView claim,String cause,long repairAmount,WorkshopView workshop,DamageTerms terms){}
 private DamageTerms terms(IncidentCase c){return contracts.hasDamageTerms(c.bookingId)?new DamageTerms(bookings.dailyPrice(c.bookingId),ContractTerms.MAX_WORKSHOP_DAYS,ContractTerms.REPLY_DAYS):null;}
 private View view(IncidentCase c){return view(c,terms(c));}
 private View view(IncidentCase c,DamageTerms terms){return new View(c.id,c.bookingId,c.kind,c.occurredAt,c.reportedAt,c.description,c.evidenceReference,c.status,c.assessedDamage,c.thirdPartyCoverage,c.requestedAmount,c.responsibilityBasis,c.version,c.noticeNumber==null?null:new FineView(c.noticeNumber,c.issuingAuthority,c.violationAct,c.fineAmount,c.fineDueDate,c.finePaymentStatus,c.finePaymentEvidence,c.emailSentAt),new ClaimView(c.claimDueDate,c.claimPaymentStatus,c.claimPaymentEvidence,c.claimSettledAt,c.claimEmailSentAt,c.claimReplyUntil),c.cause,c.requestedAmount-c.workshopAmount(),c.workshopDays==null?null:new WorkshopView(c.workshopDays,c.workshopDailyRate,c.workshopAmount(),c.workshopBasis),terms);}
 public List<View> list(Actor a,String bookingId){bookings.require(a,bookingId);return repo.findAll().stream().filter(c->c.bookingId.equals(bookingId)).map(this::view).toList();}
 @Transactional public View create(Actor a,Input i){
  if(i.fine()!=null)staffOrAdmin(a);
  var b=bookings.require(a,i.bookingId());
  if(!Set.of("IN_PROGRESS","RETURNED","COMPLETED").contains(b.status))throw DomainException.bad("Chỉ ghi nhận sự cố của chuyến đã giao xe.");
  var handoverRows=jdbc.queryForList("select kind,occurred_at from vehicle_handover_records where booking_id=?",b.id);
  var handoverRecord=handoverRows.stream().filter(r->"HANDOVER".equals(r.get("kind"))).findFirst();
  var returnRecord=handoverRows.stream().filter(r->"RETURN".equals(r.get("kind"))).findFirst();
  if(handoverRecord.isEmpty())throw DomainException.conflict("Chưa có biên bản bàn giao xe.");
  Instant custodyStart=((java.sql.Timestamp)handoverRecord.get().get("occurred_at")).toInstant();
  Instant custodyEnd=returnRecord.isPresent()?((java.sql.Timestamp)returnRecord.get().get("occurred_at")).toInstant():clock.instant();
  // P4-M4.1 (F-01): the form gives minutes only, so the handover minute itself counts as inside custody.
  if(i.kind()==null||!Set.of("ACCIDENT","DAMAGE","VIOLATION").contains(i.kind())||i.occurredAt()==null||i.occurredAt().isAfter(clock.instant())||i.occurredAt().isBefore(custodyStart.truncatedTo(java.time.temporal.ChronoUnit.MINUTES))||i.occurredAt().isAfter(custodyEnd))throw DomainException.bad("Thời điểm sự việc phải trong thời gian khách giữ xe thực tế.");
  if(i.cause()!=null&&(!"DAMAGE".equals(i.kind())||!Set.of("BREAKDOWN","LOSS").contains(i.cause())))throw DomainException.bad("Loại sự cố không hợp lệ.");
  text(i.description());if(i.evidenceReference()!=null&&i.evidenceReference().length()>2000)throw DomainException.bad("Tham chiếu tài liệu quá dài.");
  if(i.blockVehicle()){
   if(a.is("USER"))throw DomainException.forbidden();
   var veh=vehicles.lock(b.vehicleId);
   if(a.is("STAFF"))branches.requireStaff(a,veh.currentBranchId);
   veh.status="MAINTENANCE";
  }
  var c=new IncidentCase();c.bookingId=b.id;c.reportedBy=a.id();c.kind=i.kind();c.cause=i.cause();c.occurredAt=i.occurredAt();c.reportedAt=clock.instant();c.description=i.description().strip();c.evidenceReference=i.evidenceReference();c.status="OPEN";
  if(i.fine()!=null){
   if(!"VIOLATION".equals(i.kind()))throw DomainException.bad("Thông báo phạt chỉ dành cho vi phạm.");
   var f=i.fine();text(f.noticeNumber());text(f.issuingAuthority());text(f.violationAct());
   long amount;
   try{amount=f.fineAmount().longValueExact();}catch(ArithmeticException|NullPointerException invalid){throw DomainException.bad("Mức phạt phải là VND nguyên đồng dương.");}
   if(amount<=0||f.fineDueDate()==null||f.fineDueDate().getYear()<1970||f.fineDueDate().getYear()>9999)throw DomainException.bad("Thiếu mức phạt dương hoặc hạn nộp hợp lệ.");
   c.noticeNumber=f.noticeNumber().strip();c.issuingAuthority=f.issuingAuthority().strip();c.violationAct=f.violationAct().strip();c.fineAmount=amount;c.fineDueDate=f.fineDueDate();c.finePaymentStatus="UNPAID";
  }
  repo.saveAndFlush(c);
  if(c.noticeNumber!=null)publisher.publishEvent(new ViolationNoticeMail.Requested(c.id,a));
  event(c,a,null,"OPEN","Tiếp nhận hồ sơ; chưa kết luận trách nhiệm.");return view(c);
 }
 @Transactional public View update(Actor a,String id,Update i){
  var c=repo.lock(id).orElseThrow(DomainException::missing);bookings.require(a,c.bookingId);
  if(c.version!=i.version())throw DomainException.conflict("Hồ sơ đã thay đổi.");
  if("CLOSED".equals(c.status))throw DomainException.conflict("Hồ sơ đã đóng.");
  if(c.claimPaymentStatus!=null&&!"CLOSED".equals(i.next()))throw DomainException.conflict("Khoản bồi thường đã xử lý; chỉ được đóng hồ sơ.");
  text(i.note());String next=i.next();if(next==null)throw DomainException.bad("Thiếu trạng thái.");
  if(a.is("USER")){
   if(!"DISPUTED".equals(next)||!"CLAIMED".equals(c.status))throw DomainException.forbidden();
  }else if("ASSESSED".equals(next)){
   if(c.noticeNumber!=null&&!"COMPANY_PAID".equals(c.finePaymentStatus))throw DomainException.conflict("Chỉ yêu cầu bồi thường phạt sau khi công ty nộp thay.");
   if(!Set.of("OPEN","DISPUTED","ASSESSED").contains(c.status))throw DomainException.conflict("Cần giải quyết phản hồi trước khi đánh giá lại.");
   if(i.assessedDamage()<0||i.thirdPartyCoverage()<0||i.thirdPartyCoverage()>i.assessedDamage()||i.requestedAmount()<0||i.requestedAmount()>i.assessedDamage()-i.thirdPartyCoverage())throw DomainException.bad("Khoản yêu cầu phải trong thiệt hại còn lại sau chi trả bên khác.");
   text(i.responsibilityBasis());
   c.assessedDamage=i.assessedDamage();c.thirdPartyCoverage=i.thirdPartyCoverage();c.requestedAmount=i.requestedAmount();c.responsibilityBasis=i.responsibilityBasis().strip();
   c.workshopDays=null;c.workshopDailyRate=null;c.workshopBasis=null;c.claimReplyUntil=null; // Admin enters the workshop days again with each new claim
  }else if("CLAIMED".equals(next)){
   a.require("ADMIN");if(!"ASSESSED".equals(c.status))throw DomainException.conflict("Cần đánh giá có căn cứ trước khi gửi yêu cầu.");
   var terms=terms(c);workshop(c,i,terms);
   var today=clock.instant().atZone(VN).toLocalDate();
   if(c.requestedAmount>0&&(i.claimDueDate()==null||!i.claimDueDate().isAfter(today)||i.claimDueDate().getYear()>9999))throw DomainException.bad("Hạn trả bồi thường phải sau hôm nay theo giờ Việt Nam.");
   if(c.requestedAmount>0&&terms!=null&&i.claimDueDate().isBefore(today.plusDays(terms.replyDays())))throw DomainException.bad("Hợp đồng cho khách "+terms.replyDays()+" ngày để trả lời; hạn trả sớm nhất là "+com.carrental.common.mail.MailDisplay.date(today.plusDays(terms.replyDays()))+".");
   c.claimReplyUntil=c.requestedAmount>0&&terms!=null?today.plusDays(terms.replyDays()):null;
   c.claimDueDate=c.requestedAmount>0?i.claimDueDate():null;c.claimEmailSentAt=null;
  }else if("CLOSED".equals(next)){a.require("ADMIN");if(c.requestedAmount>0&&c.claimPaymentStatus==null)throw DomainException.conflict("Cần ghi nhận đã trả hoặc miễn trước khi đóng hồ sơ.");}
  else throw DomainException.bad("Thao tác không được hỗ trợ.");
  String previous=c.status;c.status=next;repo.flush();
  event(c,a,previous,next,i.note()+" | thiệt hại="+c.assessedDamage+"; bên khác="+c.thirdPartyCoverage+"; yêu cầu="+c.requestedAmount+(c.workshopDays==null?"":"; ngày xưởng="+c.workshopDays+" x "+c.workshopDailyRate+" ("+c.workshopBasis+")")+"; hạn trả="+c.claimDueDate);
  if("CLAIMED".equals(next)&&c.requestedAmount>0)publisher.publishEvent(new CompensationMail.Requested(c.id,a));
  return view(c);
 }
  /** INCIDENT-1: days in the workshop, only by Admin with the claim, only when the contract says so and the customer caused the damage. */
 private void workshop(IncidentCase c,Update i,DamageTerms terms){
  if(i.workshopDays()==null||i.workshopDays()==0)return;
  if(terms==null)throw DomainException.conflict("Hợp đồng của đơn này không có điều khoản tính ngày xe nằm xưởng.");
  if("VIOLATION".equals(c.kind))throw DomainException.bad("Vi phạm giao thông không tính ngày xe nằm xưởng.");
  if(i.workshopDays()<0||i.workshopDays()>terms.maxWorkshopDays())throw DomainException.bad("Số ngày xe nằm xưởng từ 0 đến "+terms.maxWorkshopDays()+" ngày.");
  if(!i.customerFault())throw DomainException.bad("Chỉ tính ngày xe nằm xưởng khi hư hỏng do lỗi của khách và xe không cho thuê được.");
  if(i.workshopBasis()==null||i.workshopBasis().isBlank()||i.workshopBasis().length()>300)throw DomainException.bad("Cần căn cứ số ngày nằm xưởng, tối đa 300 ký tự.");
  c.workshopDays=i.workshopDays();c.workshopDailyRate=terms.dailyRate();c.workshopBasis=i.workshopBasis().strip();
  c.requestedAmount=Math.addExact(c.requestedAmount,c.workshopAmount());
 }
 public List<MyNotice> myNotices(Actor a){
  a.require("USER");
  return repo.findNoticesForUser(a.id()).stream().map(c->{var b=bookings.require(a,c.bookingId);return MyNotice.of(view(c),b);}).toList();
 }
 @Transactional public View payFine(Actor a,String id,FinePayment i){
  staffOrAdmin(a);var c=fineForUpdate(a,id,i.version());text(i.evidence());
  if(!"UNPAID".equals(c.finePaymentStatus)||!"OPEN".equals(c.status))throw DomainException.conflict("Thông báo đã được xử lý.");
  String previous=c.status;
  if("COMPANY_PAID".equals(i.next())){
   a.require("ADMIN");
   if(!clock.instant().atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate().isAfter(c.fineDueDate))throw DomainException.conflict("Chỉ nộp thay sau hạn nộp.");
   c.assessedDamage=c.fineAmount;c.thirdPartyCoverage=0;c.requestedAmount=c.fineAmount;c.responsibilityBasis=i.evidence().strip();c.status="ASSESSED";
  }else if(!"CUSTOMER_PAID".equals(i.next()))throw DomainException.bad("Trạng thái nộp không hợp lệ.");
  c.finePaymentStatus=i.next();c.finePaymentEvidence=i.evidence().strip();repo.flush();event(c,a,previous,i.next(),i.evidence());return view(c);
 }
 @Transactional public View resendFine(Actor a,String id,Version i){
  staffOrAdmin(a);var c=fineForUpdate(a,id,i.version());
  if(c.emailSentAt!=null)throw DomainException.conflict("Thông báo đã gửi thành công.");
  publisher.publishEvent(new ViolationNoticeMail.Requested(c.id,a));return view(c);
 }
 private IncidentCase fineForUpdate(Actor a,String id,long version){
  var c=repo.lock(id).orElseThrow(DomainException::missing);bookings.require(a,c.bookingId);
  if(c.noticeNumber==null)throw DomainException.bad("Hồ sơ không có thông báo phạt.");
  if(c.version!=version)throw DomainException.conflict("Hồ sơ đã thay đổi.");return c;
 }
 public List<MyNotice> myClaims(Actor a){
  a.require("USER");return repo.findClaimsForUser(a.id()).stream().map(c->{var b=bookings.require(a,c.bookingId);return MyNotice.of(view(c),b);}).toList();
 }
 @Transactional public View settleClaim(Actor a,String id,ClaimPayment i){
  staffOrAdmin(a);var c=repo.lock(id).orElseThrow(DomainException::missing);bookings.require(a,c.bookingId);
  if(i.version()==null)throw DomainException.bad("Cần phiên bản hồ sơ.");
  if(c.version!=i.version())throw DomainException.conflict("Hồ sơ đã thay đổi.");
  if(c.requestedAmount<=0||!Set.of("ASSESSED","CLAIMED","DISPUTED").contains(c.status)||c.claimPaymentStatus!=null)throw DomainException.conflict("Khoản bồi thường không còn chờ xử lý.");
  if("WAIVED".equals(i.next()))a.require("ADMIN");
  else if(!"CUSTOMER_PAID".equals(i.next()))throw DomainException.bad("Thao tác thanh toán không hợp lệ.");
  text(i.evidence());
  if("CUSTOMER_PAID".equals(i.next())&&(i.amount()==null||i.amount().compareTo(java.math.BigDecimal.valueOf(c.requestedAmount))!=0))throw DomainException.bad("Cần ghi nhận đủ đúng khoản yêu cầu bồi thường.");
  c.claimPaymentStatus=i.next();c.claimPaymentEvidence=i.evidence().strip();c.claimSettledAt=clock.instant();repo.flush();
  event(c,a,c.status,i.next(),i.evidence()+" | yêu cầu="+c.requestedAmount);return view(c);
 }
 @Transactional public View resendClaim(Actor a,String id,Version i){
  staffOrAdmin(a);var c=repo.lock(id).orElseThrow(DomainException::missing);bookings.require(a,c.bookingId);
  if(c.version!=i.version())throw DomainException.conflict("Hồ sơ đã thay đổi.");
  if(!"CLAIMED".equals(c.status)||c.requestedAmount<=0||c.claimDueDate==null||c.claimPaymentStatus!=null||c.claimEmailSentAt!=null)throw DomainException.conflict("Yêu cầu không cần gửi lại.");
  publisher.publishEvent(new CompensationMail.Requested(c.id,a));return view(c);
 }
 private void staffOrAdmin(Actor a){if(!a.is("STAFF")&&!a.is("ADMIN"))throw DomainException.forbidden();}
 private void text(String s){if(s==null||s.isBlank()||s.length()>1500)throw DomainException.bad("Cần nội dung có căn cứ, tối đa 1500 ký tự.");}
 private void event(IncidentCase c,Actor a,String previous,String action,String note){
  jdbc.update("insert into incident_events(id,case_id,actor_id,occurred_at,action,note,previous_status,next_status,assessed_damage,third_party_coverage,requested_amount,responsibility_basis) values(?,?,?,?,?,?,?,?,?,?,?,?)",UUID.randomUUID().toString(),c.id,a.id(),java.sql.Timestamp.from(clock.instant()),action,note,previous,c.status,c.assessedDamage,c.thirdPartyCoverage,c.requestedAmount,c.responsibilityBasis);
 }
 /** INCIDENT-2: what someone still has to call the customer about: staff see their branches, Admin sees all of them. */
 public record Waiting(String id,String bookingId,String kind,String cause,Instant occurredAt,Instant reportedAt,String description,String customerName,String vehicleName,String pickupName,String returnName,long version){}
 @Transactional(readOnly=true) public List<Waiting> waiting(Actor a){
  staffOrAdmin(a);var mine=a.is("ADMIN")?branches.list().stream().map(BranchService.BranchView::id).toList():branches.assignments(a);if(mine.isEmpty())return List.of();
  return repo.findOpenCustomerReports(mine).stream().filter(c->!contacted(c)).map(c->{var b=bookings.require(a,c.bookingId);return new Waiting(c.id,c.bookingId,c.kind,c.cause,c.occurredAt,c.reportedAt,c.description,b.customerName,b.vehicleName,b.pickupName,b.returnName,c.version);}).toList();
 }
 /** Staff or Admin called the customer: the reminder stops for everyone; the case itself stays open and unchanged. */
 @Transactional public View contact(Actor a,String id,Version i){
  staffOrAdmin(a);var c=repo.lock(id).orElseThrow(DomainException::missing);var b=bookings.require(a,c.bookingId);
  if(contacted(c))throw DomainException.conflict("Đã có người ghi nhận liên hệ khách về sự cố này.");
  if(c.version!=i.version())throw DomainException.conflict("Hồ sơ đã thay đổi.");
  if(!"OPEN".equals(c.status)||c.noticeNumber!=null||!b.userId.equals(c.reportedBy))throw DomainException.conflict("Hồ sơ này không còn chờ liên hệ khách.");
  event(c,a,"OPEN","CONTACTED","KDrive đã liên hệ khách về sự cố.");return view(c);
 }
 private boolean contacted(IncidentCase c){return jdbc.queryForObject("select count(*) from incident_events where case_id=? and action='CONTACTED'",Long.class,c.id)>0;}
 public Object events(Actor a,String id){var c=repo.findById(id).orElseThrow(DomainException::missing);bookings.require(a,c.bookingId);return jdbc.queryForList("select id,actor_id,occurred_at,action,note,previous_status,next_status,assessed_damage,third_party_coverage,requested_amount,responsibility_basis from incident_events where case_id=? order by occurred_at,id",id);}
}
