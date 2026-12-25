package com.carrental.modules.booking.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import com.carrental.exception.DomainException;
import com.carrental.modules.vehicle.service.SurchargeRates;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.stereotype.Component;

/** Saved terms and return assessment; collection and schedule changes are separate workflows. */
@Component
public class ReturnPolicy {
    public static final String V1 = "same-branch-return-v1";
    public static final String VERSION = "return-v2";
    public static final String TEXT = "Trả sớm không tự giảm tiền thuê hoặc hoàn cọc; lịch giữ đến hết ngày trả đã đặt. "
        + "Trả muộn từ 00:00 ngày sau ngày trả đã đặt tính 110% giá/ngày đã lưu (tiền thuê ngày trễ và phạt 10%), kể cả đơn một chiều. "
        + "Cọc giữ chỗ được tính vào tiền thuê, không phải cọc bảo đảm. Khoản vượt hạn không tự được coi là đã thanh toán.";
    public record Terms(long dailyPriceVnd, String timeZone, String lateDayRule, String earlyReturnRule, String text, Integer lateRatePercent,
                        @JsonInclude(JsonInclude.Include.NON_NULL) SurchargeRates surcharges) {}
    public record View(String version, Terms terms, Instant acceptedAt) {}
    public record Assessment(LocalDate bookedReturnDate, LocalDate actualReturnDate, Instant actualReturnedAt,
                             String timing, int lateDays, long dailyPriceVnd, long amountVnd, String collectionStatus,
                             Long lateRent, Long latePenalty, Long lateTotal, java.util.List<OtherPenalty> otherPenalties) {
        public long approvedAmount() {
            long total = amountVnd;
            // A surcharge the customer refuses still counts: Admin decides it before anything more is collected or the booking completes.
            for (var p : otherPenalties) if ("APPROVED".equals(p.status()) || SurchargePolicy.DISPUTED.equals(p.status())) total = Math.addExact(total, p.amountVnd());
            return total;
        }
        public boolean disputed() { return otherPenalties.stream().anyMatch(p -> SurchargePolicy.DISPUTED.equals(p.status())); }
        /** What leaves the server: no names of the private photo files. */
        public Assessment shared() { return withPenalties(otherPenalties.stream().map(p -> p.withPhoto(null)).toList()); }
        public Assessment { otherPenalties = otherPenalties == null ? java.util.List.of() : java.util.List.copyOf(otherPenalties); }
        public boolean pendingApproval() { return otherPenalties.stream().anyMatch(p -> "PENDING_APPROVAL".equals(p.status())); }
        public Assessment withPenalties(java.util.List<OtherPenalty> penalties) {
            return new Assessment(bookedReturnDate, actualReturnDate, actualReturnedAt, timing, lateDays, dailyPriceVnd,
                amountVnd, collectionStatus, lateRent, latePenalty, lateTotal, penalties);
        }
    }
    /**
     * A penalty Staff proposed by hand, or (RENT-5) with {@code surcharge} set, a charge from the booking's own price list.
     */
    public record OtherPenalty(String id, long amountVnd, String reason, String status, String proposedBy,
                               Instant proposedAt, String decidedBy, Instant decidedAt, String decisionReason,
                               @JsonInclude(JsonInclude.Include.NON_NULL) Surcharge surcharge) {
        public OtherPenalty(String id, long amountVnd, String reason, String status, String proposedBy,
                            Instant proposedAt, String decidedBy, Instant decidedAt, String decisionReason) {
            this(id, amountVnd, reason, status, proposedBy, proposedAt, decidedBy, decidedAt, decisionReason, null);
        }
        OtherPenalty withPhoto(String photo) {
            return surcharge == null ? this : new OtherPenalty(id, amountVnd, reason, status, proposedBy, proposedAt, decidedBy, decidedAt, decisionReason,
                new Surcharge(surcharge.kind(), surcharge.unitVnd(), surcharge.quantity(), photo, surcharge.answer()));
        }
    }
    /** {@code unitVnd} × {@code quantity} is the amount from the price list; Admin may lower {@code amountVnd} after a dispute. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Surcharge(String kind, long unitVnd, int quantity, String photo, CustomerAnswer answer) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record CustomerAnswer(boolean agreed, String note, Instant at) {}
    private final ObjectMapper json;
    public ReturnPolicy(ObjectMapper json) { this.json = json; }
    public String snapshot(long dailyPrice) { return snapshot(dailyPrice, null); }
    public String snapshot(long dailyPrice, SurchargeRates surcharges) {
        try { return json.writeValueAsString(new Terms(dailyPrice, "Asia/Ho_Chi_Minh", "VIETNAM_CALENDAR_DAYS_AFTER_RETURN_DATE", "KEEP_BOOKED_PRICE_AND_RESERVED_END", TEXT, 110, surcharges)); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    public View view(String version, String snapshot, Instant acceptedAt) {
        if (version == null && snapshot == null && acceptedAt == null) return null;
        if (version == null || snapshot == null) throw new IllegalStateException("Incomplete return policy snapshot");
        try { return new View(version, json.readValue(snapshot, Terms.class), acceptedAt); }
        catch (JsonProcessingException e) { throw new IllegalStateException("Invalid return policy snapshot", e); }
    }
    public Assessment assess(View policy, Instant bookedEnd, Instant now) {
        boolean v2 = VERSION.equals(policy.version());
        if ((!v2 && !V1.equals(policy.version())) || (v2 && !Integer.valueOf(110).equals(policy.terms().lateRatePercent())) || !"Asia/Ho_Chi_Minh".equals(policy.terms().timeZone())
            || !"VIETNAM_CALENDAR_DAYS_AFTER_RETURN_DATE".equals(policy.terms().lateDayRule())
            || !"KEEP_BOOKED_PRICE_AND_RESERVED_END".equals(policy.terms().earlyReturnRule()) || policy.acceptedAt() == null)
            throw DomainException.conflict("Chính sách đã lưu chưa được hỗ trợ để nhận trả. Cần kiểm tra hồ sơ.");
        var booked = bookedEnd.atZone(RentalTerms.VIETNAM).toLocalDate();
        var actual = now.atZone(RentalTerms.VIETNAM).toLocalDate();
        int days = Math.toIntExact(Math.max(0, ChronoUnit.DAYS.between(booked, actual)));
        long rent = Math.multiplyExact(policy.terms().dailyPriceVnd(), days);
        long penalty = v2 ? java.math.BigDecimal.valueOf(rent).multiply(new java.math.BigDecimal("0.10"))
            .setScale(0, java.math.RoundingMode.HALF_UP).longValueExact() : 0;
        long amount = Math.addExact(rent, penalty);
        return new Assessment(booked, actual, now.truncatedTo(ChronoUnit.MICROS),
            actual.isBefore(booked) ? "EARLY" : days == 0 ? "ON_TIME" : "LATE", days,
            policy.terms().dailyPriceVnd(), amount, amount > 0 ? "UNPAID" : "NOT_DUE",
            v2 ? rent : null, v2 ? penalty : null, v2 ? amount : null, java.util.List.of());
    }
    public String snapshot(Assessment assessment) {
        try { return json.writeValueAsString(assessment); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    public Assessment assessment(String snapshot) {
        if (snapshot == null) return null;
        try { return json.readValue(snapshot, Assessment.class); }
        catch (JsonProcessingException e) { throw new IllegalStateException("Invalid return assessment", e); }
    }
}
