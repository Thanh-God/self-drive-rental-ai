package com.carrental.modules.operation.entity;

import jakarta.persistence.*;
import java.time.*;
import java.util.UUID;

@Entity
@Table(name = "incident_cases")
public class IncidentCase {
    @Id public String id = UUID.randomUUID().toString();
    @Version public long version;
    public String bookingId;
    public String reportedBy;
    public String kind;
    public Instant occurredAt;
    public Instant reportedAt;
    /** BREAKDOWN or LOSS, only for DAMAGE; null for plain damage and older cases. */
    public String cause;
    public String description;
    public String evidenceReference;
    public String status;
    public long assessedDamage;
    public long thirdPartyCoverage;
    public long requestedAmount;
    public String responsibilityBasis;
    public String noticeNumber;
    public String issuingAuthority;
    public String violationAct;
    public Long fineAmount;
    public LocalDate fineDueDate;
    public String finePaymentStatus;
    public String finePaymentEvidence;
    public Instant emailSentAt;
    public LocalDate claimDueDate;
    public String claimPaymentStatus;
    public String claimPaymentEvidence;
    public Instant claimSettledAt;
    public Instant claimEmailSentAt;
    public LocalDate claimReplyUntil;
    /** Days in the workshop charged at the booking's daily price; already part of requestedAmount. */
    public Integer workshopDays;
    public Long workshopDailyRate;
    public String workshopBasis;

    public long workshopAmount() { return workshopDays == null ? 0 : workshopDays * workshopDailyRate; }
}
