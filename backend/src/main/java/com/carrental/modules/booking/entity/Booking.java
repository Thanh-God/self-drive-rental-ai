package com.carrental.modules.booking.entity;

import jakarta.persistence.*;
import java.time.*;
import java.util.UUID;

@Entity
@Table(name = "bookings")
public class Booking {
    @Id public String id = UUID.randomUUID().toString();
    @Version public long version;
    public String userId;
    public String vehicleId;
    public String pickupBranchId;
    public String returnBranchId;
    public String actualReturnBranchId;
    public Instant startAt;
    public Instant endAt;
    public Instant createdAt;
    public Instant expiresAt;
    public String status;
    public long dailyPrice;
    public int rentalDays;
    public long rentalTotal;
    /** PRICE-1 (V34): discount list of the day the booking was made (LongRentalDiscounts.save), null for older ones, and the percent in rentalTotal. */
    public String longRentalDiscounts;
    public int discountPercent;
    /** PRICE-2 (V37): weekend and holiday percents of the day the booking was made, null for older ones, and its days that cost more (RentalPrice.save). */
    public Integer weekendPercent;
    public Integer holidayPercent;
    @Column(columnDefinition = "TEXT") public String raisedDays;
    /** CHILD-1 (V35): free child seats with a harness and booster cushions to give with the car. */
    public int childSeats;
    public int boosterSeats;
    /** DRIVER-1 (V36): SecondDriver as JSON; null when only the customer drives. */
    public String secondDriver;
    public long oneWayFee;
    public long total;
    public String customerName;
    public String vehicleName;
    public String pickupName;
    public String returnName;
    public String policyVersion;
    public String returnPolicyVersion;
    @Column(columnDefinition = "TEXT") public String returnPolicySnapshot;
    public Instant returnPolicyAcceptedAt;
    @Column(columnDefinition = "TEXT") public String returnAssessment;
    public boolean depositRequired;
    public long depositAmount;
    public String depositPolicy;
    public Instant depositApprovedAt;
    public String depositApprovedBy;
    public Long depositLicenseVersion;
    public String depositTxnRef;
    public String cancellationKind;
    public String depositMethod;
    public String depositMode;
    public Instant originalHoldUntil;
    public Instant paymentDueAt;
    public Instant reviewDueAt;
    public Instant reportedAt;
    public String depositReceiverSnapshot;
    /** L4 (V14): policy version when the remaining rent must be recorded before handover; null for older bookings. */
    public String rentalBalancePolicy;
    public Long rentalBalanceAmount;
    public String rentalBalanceMethod;
    public String rentalBalanceReference;
    public String rentalBalanceRecordedBy;
    public String rentalBalanceRecordedByName;
    public Instant rentalBalanceRecordedAt;
    public String rentalBalanceKey;
    public Boolean rentalBalanceDemo;
    @Column(columnDefinition = "TEXT") public String rentalBalanceLog;
    /** NV3: condition photo set taken for this booking's handover or return, with the customer's response (JSON). */
    @Column(columnDefinition = "TEXT") public String conditionSet;
    /** NV5c: latest proposal to move this booking to another car while its car is in maintenance (JSON). */
    @Column(columnDefinition = "TEXT") public String vehicleSwapProposal;
    /** NV5c: closed proposals (superseded, declined, accepted with the photo set they replaced), oldest first (JSON list). */
    @Column(columnDefinition = "TEXT") public String vehicleSwapHistory;
    /** NV8: latest request to keep the car longer (JSON), earlier ones oldest first (JSON list), and the money paid for extra days. */
    @Column(columnDefinition = "TEXT") public String extensionRequest;
    @Column(columnDefinition = "TEXT") public String extensionHistory;
    public long extensionTotal;
    /** RENT-3: agreed hour on the pickup and return day (HH:mm, Vietnam); null when none was agreed. Never used for money or status. */
    public String pickupTime;
    public String returnTime;
    /** RENT-4: date changes made by the customer before pickup, oldest first (JSON list). */
    @Column(columnDefinition = "TEXT") public String rescheduleLog;
    /** RENT-2: mails sent for this booking; written only by BookingMail with its own statement, so sending never changes {@link #version}. */
    @Column(columnDefinition = "TEXT", insertable = false, updatable = false) public String mailLog;
}
