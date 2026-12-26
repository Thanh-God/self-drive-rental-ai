package com.carrental.modules.operation.service;
import com.carrental.common.mail.MailDisplay;
import com.carrental.common.mail.TextEmailSender;
import com.carrental.modules.operation.repository.IncidentCaseRepository;
import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.user.service.AccountService;
import com.carrental.security.Actor;
import java.time.Clock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
@Service
public class ViolationNoticeMail {
 public record Requested(String caseId, Actor actor) {}
 private final IncidentCaseRepository cases;
 private final BookingService bookings;
 private final AccountService accounts;
 private final TextEmailSender sender;
 private final Clock clock;
 public ViolationNoticeMail(IncidentCaseRepository cases, BookingService bookings, AccountService accounts, TextEmailSender sender, Clock clock){
  this.cases=cases;this.bookings=bookings;this.accounts=accounts;this.sender=sender;this.clock=clock;
 }
 /** DRIVER-1: the notice still goes to the customer, who is told that someone else could have been driving. */
 private static String two(com.carrental.modules.booking.entity.Booking b){
  var second=com.carrental.modules.booking.service.SecondDriver.view(b);
  return second==null?"":"\nĐơn này có hai người lái: "+b.customerName+" và "+second.fullName()+". Thông báo gửi cho người thuê; hai người tự đối chiếu ai cầm lái lúc đó.";
 }
 @TransactionalEventListener
 @Transactional(propagation=Propagation.REQUIRES_NEW)
 public void deliver(Requested event){
  var c=cases.lock(event.caseId()).orElseThrow();
  if(c.emailSentAt!=null)return;
  var b=bookings.require(event.actor(),c.bookingId);
  var recipient=accounts.profile(b.userId).email();
  try{
   sender.send(recipient,"Thông báo vi phạm KDrive", "Thông báo: "+c.noticeNumber
    +"\nCơ quan: "+c.issuingAuthority+"\nXe: "+b.vehicleName+"; đơn: "+b.id
    +"\nThời điểm: "+MailDisplay.time(c.occurredAt)
    +"\nMô tả: "+c.description+"\nHành vi: "+c.violationAct+"\nMức phạt: "+MailDisplay.money(c.fineAmount)
    +"\nHạn nộp: "+MailDisplay.date(c.fineDueDate)+two(b)+"\nKhách tự nộp phạt. Xem thông báo trong hồ sơ cá nhân KDrive.");
  }catch(RuntimeException failure){
   org.slf4j.LoggerFactory.getLogger(getClass()).warn("Violation notification delivery failed; retry available");return;
  }
  c.emailSentAt=clock.instant();cases.flush();
 }
}
