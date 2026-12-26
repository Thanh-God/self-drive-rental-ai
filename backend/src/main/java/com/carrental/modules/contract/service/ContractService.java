package com.carrental.modules.contract.service;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.exception.DomainException;
import com.carrental.modules.booking.service.BookingService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
@Service public class ContractService {
 /** Terms saved by contracts issued before L7 (terms_version terms-2026-09-28 or the deposit policy); kept for reference only. */
 public static final String TERMS="Người thuê chịu trách nhiệm đối với vi phạm và thiệt hại thuộc trách nhiệm của mình trong thời gian thuê, theo chứng cứ, căn cứ xử lý và thỏa thuận phù hợp. Yêu cầu bồi thường phải nêu thiệt hại, căn cứ trách nhiệm và khoản được bảo hiểm/bên khác chi trả. Không tự động khấu trừ cọc. Hợp đồng phục vụ đồ án, chưa là mẫu được thẩm định pháp lý.";
 private static final ZoneId VN=ZoneId.of("Asia/Ho_Chi_Minh");
 private final JdbcTemplate jdbc;private final ObjectMapper json;private final Clock clock;private final com.carrental.modules.booking.service.ReturnPolicy returnPolicies;
 private final ContractParties parties;private final String hotline;
 /** L8: when on, new contracts use the terms that need the customer's "Đồng ý" before handover; off issues the L7 terms. */
 @Value("${app.contract-acceptance-enabled:true}") boolean acceptanceEnabled=true;
 public ContractService(JdbcTemplate j,ObjectMapper m,Clock c,com.carrental.modules.booking.service.ReturnPolicy returnPolicies,ContractParties parties,
                        @Value("${app.ai-hotline:10008888}") String hotline){jdbc=j;json=m;clock=c;this.returnPolicies=returnPolicies;this.parties=parties;this.hotline=hotline;}

 /** Common facts of a booking at the moment the contract is issued. */
 private record Source(String id,String userId,String vehicleId,String pickupBranchId,String returnBranchId,String customer,String vehicle,String pickup,String returnName,
                       Instant startAt,Instant endAt,long dailyPrice,long rentalTotal,long oneWayFee,long total,String policyVersion,int rentalDays,
                       boolean depositRequired,long depositAmount,String depositPolicy,Object deposit,Object returnPolicy,boolean rentalBalancePolicy,int discountPercent,long discountAmount,com.carrental.modules.booking.service.RentalPrice.View dayPrices,String childSeats,com.carrental.modules.booking.service.SecondDriver.View secondDriver){}

 public void issue(Booking b){
  write(new Source(b.id,b.userId,b.vehicleId,b.pickupBranchId,b.returnBranchId,b.customerName,b.vehicleName,b.pickupName,b.returnName,b.startAt,b.endAt,
   b.dailyPrice,b.rentalTotal,b.oneWayFee,b.total,b.policyVersion,b.rentalDays,b.depositRequired,b.depositAmount,b.depositPolicy,null,
   b.returnPolicyVersion!=null?returnPolicies.view(b.returnPolicyVersion,b.returnPolicySnapshot,b.returnPolicyAcceptedAt):null,b.rentalBalancePolicy!=null,b.discountPercent,com.carrental.modules.booking.service.RentalPrice.of(b).full()-b.rentalTotal,com.carrental.modules.booking.service.RentalPrice.viewOf(b),com.carrental.modules.booking.service.ChildSeatPolicy.label(b),com.carrental.modules.booking.service.SecondDriver.view(b)));
 }
 public void issueDeposit(BookingService.View b){write(source(b));}
 private Source source(BookingService.View b){
  return new Source(b.id(),b.userId(),b.vehicleId(),b.pickupBranchId(),b.returnBranchId(),b.customerName(),b.vehicleName(),b.pickupName(),b.returnName(),b.startAt(),b.endAt(),
   b.dailyPrice(),b.rentalTotal(),b.oneWayFee(),b.total(),b.policyVersion(),b.rentalDays(),b.deposit().required(),b.deposit().amount(),b.deposit().policy(),b.deposit(),b.returnPolicy(),b.rentalBalance()!=null,b.longRental()==null?0:b.longRental().percent(),b.longRental()==null?0:b.longRental().amount(),b.dayPrices(),b.childSeats()==null?null:b.childSeats().label(),b.secondDriver());
 }
 /** PRICE-1, PRICE-2: percent and amount already taken off the rent, and its days by price; each absent when the booking has none. */
 private static void rentDetails(Map<String,Object> snapshot,int percent,long amount,com.carrental.modules.booking.service.RentalPrice.View dayPrices){
  if(percent>0)snapshot.put("rentalDiscount",Map.of("percent",percent,"amount",amount));
  else snapshot.remove("rentalDiscount");
  if(dayPrices!=null)snapshot.put("dayPrices",dayPrices);
  else snapshot.remove("dayPrices");
 }
 private static void rentDetails(Map<String,Object> snapshot,BookingService.View b){rentDetails(snapshot,b.longRental()==null?0:b.longRental().percent(),b.longRental()==null?0:b.longRental().amount(),b.dayPrices());}
 public Object get(String bookingId){
  var rows=jdbc.queryForList("select id,issued_at,snapshot,terms_version,accepted_at,revision,license_front_copy,license_back_copy from contracts where booking_id=?",bookingId);
  // The file names stay on the server; the page only needs to know that there is a copy to ask for.
  for(var row:rows){boolean front=row.remove("license_front_copy")!=null,back=row.remove("license_back_copy")!=null;row.put("license_copy",front&&back);}
  return rows;
 }
 /** INCIDENT-1: the booking's contract has the workshop-day and reply-time terms. */
 public boolean hasDamageTerms(String bookingId){
  return jdbc.queryForList("select terms_version from contracts where booking_id=?",String.class,bookingId).stream().anyMatch(ContractTerms::damageTerms);
 }
 /** CONTRACT-1: private file name of one side of the licence copy, or null. */
 public String licenseCopy(String bookingId,String side){
  String column=switch(side){case "front"->"license_front_copy";case "back"->"license_back_copy";default->throw DomainException.missing();};
  var rows=jdbc.queryForList("select "+column+" from contracts where booking_id=?",String.class,bookingId);
  return rows.isEmpty()?null:rows.get(0);
 }
 /** CONTRACT-1: the copy could not be made when the contract was issued (photos changed after the deposit); make it at handover, when they are approved again. */
 public void completeLicenseCopy(String bookingId,String userId){
  var rows=jdbc.queryForList("select terms_version,license_front_copy from contracts where booking_id=? for update",bookingId);
  if(rows.isEmpty()||rows.get(0).get("license_front_copy")!=null||!ContractTerms.damageTerms((String)rows.get(0).get("terms_version")))return;
  var copy=parties.copyLicense(userId);
  if(copy==null)throw DomainException.conflict("Chưa lưu được bản sao GPLX kèm hợp đồng. Kiểm tra lại ảnh GPLX của khách trước khi giao xe.");
  jdbc.update("update contracts set license_front_copy=?,license_back_copy=? where booking_id=?",copy.front(),copy.back(),bookingId);
 }

 /**
  * NV5c: the booking moved to another car with the customer's consent. The same contract row gets a new revision built from
  * the booking as it is now (same number, price and deposit); the exact previous snapshot is kept in revision_history and the
  * customer must press "Đồng ý" again before handover, whatever terms the earlier revision used.
  */
 public void reissue(BookingService.View b,String reason){
  revise(b.id(),reason,(snapshot,termsVersion,issuedAt)->{
   // Only the car changes: every other agreed fact (parties, addresses, money, deposit, return policy, number) is copied from the previous revision.
   var p=parties.find(b.userId(),b.vehicleId(),b.pickupBranchId(),b.returnBranchId());
   snapshot.put("vehicle",b.vehicleName());snapshot.put("vehiclePlate",p.vehiclePlate());snapshot.put("vehicleSeats",p.vehicleSeats());snapshot.put("vehicleTransmission",p.vehicleTransmission());
   if(snapshot.containsKey("vehiclePapers"))vehicleFacts(snapshot,p); // contracts before CONTRACT-1 do not list them
   // A contract issued without the acceptance step keeps every agreed article; only "Hiệu lực" is swapped for the wording that
   // needs the customer's "Đồng ý" (the reissue always does). Nothing else is rebuilt from today's settings (hotline, policies).
   if(!ContractTerms.acceptanceRequired(termsVersion))snapshot.put("articles",withAcceptance(snapshot.get("articles")));
   return new Revision(reissuedVersion(termsVersion),null);
  });
 }

 /** DRIVER-1: who may drive changed after the contract was made. Everything else stays, and the customer must press "Đồng ý" again before handover. */
 public void secondDriver(BookingService.View b,String reason){
  revise(b.id(),reason,(snapshot,termsVersion,issuedAt)->{
   if(!ContractTerms.acceptanceRequired(termsVersion))snapshot.put("articles",withAcceptance(snapshot.get("articles")));
   secondDriver(snapshot,b.secondDriver());
   return new Revision(reissuedVersion(termsVersion),null);
  });
 }
 /** Names an approved second driver in the snapshot, or takes the previous one out; other clauses keep their wording. */
 private void secondDriver(Map<String,Object> snapshot,com.carrental.modules.booking.service.SecondDriver.View d){
  boolean named=d!=null&&d.approved();
  if(!named&&!snapshot.containsKey("secondDriver"))return;
  if(named){var row=new LinkedHashMap<String,Object>();row.put("fullName",d.fullName());row.put("licenseNumber",d.licenseNumber());row.put("licenseClass",d.licenseClass());row.put("scheme",d.scheme());snapshot.put("secondDriver",row);}
  else snapshot.remove("secondDriver");
  var articles=json.convertValue(snapshot.get("articles"),new com.fasterxml.jackson.core.type.TypeReference<List<ContractTerms.Article>>(){});
  if(articles!=null)snapshot.put("articles",articles.stream().map(a->{
   if(!ContractTerms.DRIVER_TITLE.equals(a.title()))return a;
   var clauses=new ArrayList<>(a.clauses());clauses.removeIf(c->c.startsWith(ContractTerms.SECOND));
   if(named)clauses.addAll(Math.min(1,clauses.size()),ContractTerms.secondDriver(d.fullName(),d.licenseNumber(),d.licenseClass()));
   return new ContractTerms.Article(a.number(),a.title(),clauses);}).toList());
  if(snapshot.get("highlights") instanceof List<?> lines)snapshot.put("highlights",lines.stream().map(l->!String.valueOf(l).startsWith(ContractTerms.BRING)?l:named?ContractTerms.twoDrivers(d.fullName()):ContractTerms.ONE_DRIVER).toList());
 }

 /**
  * NV8: the paid extension moves the return day. Dates, days and money follow the booking and one article records the agreement; everything
  * else stays as agreed. The customer agreed to exactly this day and amount when asking, so that moment is the acceptance of the revision.
  */
 public void extend(BookingService.View b,String clause,Instant agreedAt){
  revise(b.id(),clause,(snapshot,termsVersion,issuedAt)->{
   snapshot.put("endAt",b.endAt());snapshot.put("rentalDays",b.rentalDays());snapshot.put("rentalTotal",b.rentalTotal());snapshot.put("total",b.total());
   rentDetails(snapshot,b);
   snapshot.put("articles",withClause(snapshot.get("articles"),EXTENSION_TITLE,clause));
   return new Revision(termsVersion,ContractTerms.acceptanceRequired(termsVersion)?agreedAt:null);
  });
 }

 /**
  * RENT-4: the customer moved the dates before pickup. Dates, days, money and the payment article follow the booking; the deposit and every
  * other article stay. A contract already accepted counts as accepted again, since the customer agreed to these dates and this total; one that
  * was not yet accepted still waits for "Đồng ý".
  */
 public void reschedule(BookingService.View b,String clause,Instant agreedAt){
  boolean accepted=!jdbc.queryForList("select id from contracts where booking_id=? and accepted_at is not null for update",b.id()).isEmpty();
  revise(b.id(),clause,(snapshot,termsVersion,issuedAt)->{
   long deposit=b.deposit().required()?b.deposit().amount():0,remaining=b.total()-deposit;
   snapshot.put("startAt",b.startAt());snapshot.put("endAt",b.endAt());snapshot.put("rentalDays",b.rentalDays());snapshot.put("rentalTotal",b.rentalTotal());snapshot.put("total",b.total());
   snapshot.put("remainingRent",remaining);rentDetails(snapshot,b);
   var facts=new ContractTerms.Facts(b.deposit().required(),deposit,b.deposit().policy(),remaining,b.rentalBalance()!=null,b.returnPolicy()!=null,hotline);
   snapshot.put("articles",withClause(withPayment(snapshot.get("articles"),ContractTerms.rescheduledPayment(facts)),RESCHEDULE_TITLE,clause));
   return new Revision(termsVersion,accepted&&ContractTerms.acceptanceRequired(termsVersion)?agreedAt:null);
  });
 }

 /** The version names the wording the contract carries: older articles are never relabelled as the current terms. */
 private static String reissuedVersion(String termsVersion){
  return ContractTerms.VERSION_DIRECT.equals(termsVersion)?ContractTerms.VERSION:ContractTerms.acceptanceRequired(termsVersion)?termsVersion:ContractTerms.VERSION_L8;
 }
 private record Revision(String termsVersion,Instant acceptedAt){}
 @FunctionalInterface private interface Change{Revision apply(Map<String,Object> snapshot,String termsVersion,Instant issuedAt);}

 /** Keeps the exact previous snapshot in revision_history and stores the changed one under the same contract number. */
 private void revise(String bookingId,String reason,Change change){
  var rows=jdbc.queryForList("select id,issued_at,snapshot,terms_version,accepted_at,revision,revision_history from contracts where booking_id=? for update",bookingId);
  if(rows.isEmpty())throw DomainException.conflict("Đơn chưa có hợp đồng để phát hành lại.");
  var old=rows.get(0);int revision=((Number)old.get("revision")).intValue();
  Instant issuedAt=clock.instant();
  try{
   var archived=new LinkedHashMap<String,Object>();
   archived.put("revision",revision);archived.put("issuedAt",String.valueOf(toInstant(old.get("issued_at"))));archived.put("termsVersion",old.get("terms_version"));
   archived.put("acceptedAt",old.get("accepted_at")==null?null:String.valueOf(toInstant(old.get("accepted_at"))));archived.put("supersededAt",issuedAt.toString());archived.put("reason",reason);
   archived.put("snapshot",json.readTree((String)old.get("snapshot")));
   var history=new ArrayList<Object>();
   if(old.get("revision_history")!=null)history.addAll(json.readValue((String)old.get("revision_history"),List.class));
   history.add(archived);
   String historyJson=json.writeValueAsString(history);
   if(historyJson.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>1_000_000)throw DomainException.conflict("Hợp đồng đã phát hành lại quá nhiều lần; không thể phát hành thêm cho đơn này.");
   @SuppressWarnings("unchecked") Map<String,Object> snapshot=json.readValue((String)old.get("snapshot"),LinkedHashMap.class);
   var next=change.apply(snapshot,(String)old.get("terms_version"),issuedAt);
   snapshot.put("issuedAt",issuedAt);snapshot.put("revision",revision+1);snapshot.put("revisionReason",reason);
   jdbc.update("update contracts set issued_at=?,snapshot=?,terms_version=?,accepted_at=?,revision=?,revision_history=? where id=?",
    java.sql.Timestamp.from(issuedAt),json.writeValueAsString(snapshot),next.termsVersion(),next.acceptedAt()==null?null:java.sql.Timestamp.from(next.acceptedAt()),revision+1,historyJson,old.get("id"));
  }catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new IllegalStateException(e);}
 }
 private static final String EXTENSION_TITLE="Gia hạn thuê",RESCHEDULE_TITLE="Dời ngày thuê";
 private static List<Object> withPayment(Object stored,List<String> clauses){
  var articles=new ArrayList<Object>(stored instanceof List<?> l?l:List.of());
  for(int i=0;i<articles.size();i++)if(articles.get(i) instanceof Map<?,?> m&&ContractTerms.PAYMENT_TITLE.equals(m.get("title"))){
   var article=new LinkedHashMap<String,Object>();article.put("number",m.get("number"));article.put("title",m.get("title"));article.put("clauses",clauses);articles.set(i,article);
  }
  return articles;
 }
 private static List<Object> withClause(Object stored,String title,String clause){
  var articles=new ArrayList<Object>(stored instanceof List<?> l?l:List.of());
  var clauses=new ArrayList<Object>();Object number=articles.size()+1;
  if(!articles.isEmpty()&&articles.get(articles.size()-1) instanceof Map<?,?> last&&title.equals(last.get("title"))){
   clauses.addAll((List<?>)last.get("clauses"));number=last.get("number");articles.remove(articles.size()-1);
  }
  clauses.add(clause);
  var article=new LinkedHashMap<String,Object>();article.put("number",number);article.put("title",title);article.put("clauses",clauses);
  articles.add(article);return articles;
 }
 @SuppressWarnings("unchecked")
 private static List<Object> withAcceptance(Object stored){
  var articles=new ArrayList<Object>(stored instanceof List<?> l?l:List.of());
  var effect=new LinkedHashMap<String,Object>();effect.put("number",null);effect.put("title",ContractTerms.EFFECT_TITLE);effect.put("clauses",List.of(ContractTerms.effect(true)));
  for(int i=0;i<articles.size();i++)if(articles.get(i) instanceof Map<?,?> m&&ContractTerms.EFFECT_TITLE.equals(m.get("title"))){effect.put("number",m.get("number"));articles.set(i,effect);return articles;}
  effect.put("number",articles.size()+1);articles.add(effect);return articles;
 }
 private static Instant toInstant(Object value){return value instanceof java.sql.Timestamp t?t.toInstant():value instanceof java.time.OffsetDateTime o?o.toInstant():value instanceof java.time.LocalDateTime l?l.atZone(ZoneOffset.UTC).toInstant():(Instant)value;}

 /** L8: the customer accepts the contract once; a repeated press keeps the first time. Older contracts do not take an acceptance. */
 public void accept(String bookingId,Instant now){accept(bookingId,now,null);}
 /** NV5c: a page that shows an older revision cannot accept the reissued contract it has not shown. */
 public void accept(String bookingId,Instant now,Integer expectedRevision){
  var rows=jdbc.queryForList("select terms_version,accepted_at,revision from contracts where booking_id=? for update",bookingId);
  if(rows.isEmpty())throw DomainException.conflict("Hợp đồng chưa được phát hành.");
  int stored=((Number)rows.get(0).get("revision")).intValue();
  // A reissued contract (revision > 1) is accepted only by a page that names the revision it shows; revision 1 keeps older pages working.
  if(expectedRevision==null?stored>1:expectedRevision!=stored)throw DomainException.conflict("Hợp đồng đã được phát hành lại. Vui lòng tải lại và xem bản mới trước khi đồng ý.");
  if(!ContractTerms.acceptanceRequired((String)rows.get(0).get("terms_version")))throw DomainException.conflict("Hợp đồng này lập trước khi có bước đồng ý trên hệ thống; không cần bấm đồng ý.");
  if(rows.get(0).get("accepted_at")!=null)return;
  jdbc.update("update contracts set accepted_at=? where booking_id=? and accepted_at is null",java.sql.Timestamp.from(now),bookingId);
 }

 /** L8: handover waits until the customer has accepted a contract that requires it. */
 public void requireAcceptedForHandover(String bookingId){
  // R9: locking read so a handover that waited behind an acceptance sees the committed time, not its older snapshot.
  var rows=jdbc.queryForList("select terms_version,accepted_at from contracts where booking_id=? for update",bookingId);
  if(!rows.isEmpty()&&ContractTerms.acceptanceRequired((String)rows.get(0).get("terms_version"))&&rows.get(0).get("accepted_at")==null)
   throw DomainException.conflict("Khách chưa bấm Đồng ý hợp đồng trên hệ thống; chưa thể bàn giao xe.");
 }

 private void write(Source s){
  Instant issuedAt=clock.instant();
  var snapshot=snapshot(s,issuedAt,acceptanceEnabled);
  var copy=parties.copyLicense(s.userId());
  try{jdbc.update("insert into contracts(id,booking_id,issued_at,snapshot,terms_version,license_front_copy,license_back_copy) values(?,?,?,?,?,?,?)",UUID.randomUUID().toString(),s.id(),java.sql.Timestamp.from(issuedAt),json.writeValueAsString(snapshot),acceptanceEnabled?ContractTerms.VERSION:ContractTerms.VERSION_DIRECT,copy==null?null:copy.front(),copy==null?null:copy.back());}
  catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new IllegalStateException(e);}
 }
 /** CONTRACT-1: null means the number or date was not entered yet; the page then says so. */
 private static void vehicleFacts(Map<String,Object> snapshot,ContractParties.Parties p){
  snapshot.put("vehicleChassisNumber",p.chassisNumber());snapshot.put("vehicleEngineNumber",p.engineNumber());
  snapshot.put("vehicleInspectionExpiresOn",p.inspectionExpiresOn()==null?null:p.inspectionExpiresOn().toString());
  snapshot.put("vehicleInsuranceExpiresOn",p.insuranceExpiresOn()==null?null:p.insuranceExpiresOn().toString());
 }
 private LinkedHashMap<String,Object> snapshot(Source s,Instant issuedAt,boolean acceptanceRequired){
  var p=parties.find(s.userId(),s.vehicleId(),s.pickupBranchId(),s.returnBranchId());
  long deposit=s.depositRequired()?Math.max(0,Math.min(s.depositAmount(),s.total())):0;
  long remaining=s.depositRequired()?s.total()-deposit:s.total();
  var snapshot=new LinkedHashMap<String,Object>();
  snapshot.put("contractNumber","HĐ-"+issuedAt.atZone(VN).format(DateTimeFormatter.ofPattern("yyyyMMdd"))+"-"+s.id().replace("-","").substring(0,8).toUpperCase(Locale.ROOT));
  snapshot.put("issuedAt",issuedAt);
  var lessor=new LinkedHashMap<String,Object>();
  lessor.put("name",ContractTerms.LESSOR_NAME);lessor.put("representative","Nhân viên chi nhánh nhận xe");lessor.put("address",s.pickup()+(p.pickupAddress()!=null?" — "+p.pickupAddress():""));
  lessor.put("hotline",hotline);lessor.put("sample",true);
  snapshot.put("lessor",lessor);
  snapshot.put("customer",s.customer());snapshot.put("customerPhone",p.customerPhone());snapshot.put("customerEmail",p.customerEmail());
  if(p.licenseNumber()!=null){var l=new LinkedHashMap<String,Object>();l.put("number",p.licenseNumber());l.put("licenseClass",p.licenseClass());l.put("scheme",p.licenseScheme());snapshot.put("license",l);}
  snapshot.put("vehicle",s.vehicle());snapshot.put("vehiclePlate",p.vehiclePlate());snapshot.put("vehicleSeats",p.vehicleSeats());snapshot.put("vehicleTransmission",p.vehicleTransmission());
  vehicleFacts(snapshot,p);snapshot.put("vehiclePapers",ContractTerms.PAPERS);if(s.childSeats()!=null)snapshot.put("childSeats",s.childSeats());
  snapshot.put("pickup",s.pickup());snapshot.put("pickupAddress",p.pickupAddress());snapshot.put("return",s.returnName());snapshot.put("returnAddress",p.returnAddress());
  snapshot.put("startAt",s.startAt());snapshot.put("endAt",s.endAt());snapshot.put("rentalDays",s.rentalDays());
  snapshot.put("rentalTotal",s.rentalTotal());snapshot.put("oneWayFee",s.oneWayFee());snapshot.put("total",s.total());snapshot.put("dailyPrice",s.dailyPrice());
  rentDetails(snapshot,s.discountPercent(),s.discountAmount(),s.dayPrices());
  if(s.depositRequired())snapshot.put("deposit",s.deposit()!=null?s.deposit():Map.of("required",true,"amount",s.depositAmount(),"policy",String.valueOf(s.depositPolicy())));
  snapshot.put("depositAmount",deposit);snapshot.put("remainingRent",remaining);
  snapshot.put("policyVersion",s.policyVersion());
  if(s.returnPolicy()!=null)snapshot.put("returnPolicy",s.returnPolicy());
  var facts=new ContractTerms.Facts(s.depositRequired(),deposit,s.depositPolicy(),remaining,s.rentalBalancePolicy(),s.returnPolicy()!=null,hotline,acceptanceRequired,
   s.returnPolicy() instanceof com.carrental.modules.booking.service.ReturnPolicy.View policy?com.carrental.modules.booking.service.SurchargePolicy.contractClauses(policy.terms().surcharges()):List.of(),s.childSeats());
  snapshot.put("highlights",ContractTerms.highlights(facts));snapshot.put("articles",ContractTerms.articles(facts));
  secondDriver(snapshot,s.secondDriver());
  snapshot.put("termsNote",ContractTerms.NOTE);
  return snapshot;
 }
}
