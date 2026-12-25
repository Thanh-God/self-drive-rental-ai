package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.service.ReturnPolicy.Assessment;
import com.carrental.modules.booking.service.ReturnPolicy.CustomerAnswer;
import com.carrental.modules.booking.service.ReturnPolicy.OtherPenalty;
import com.carrental.modules.booking.service.ReturnPolicy.Surcharge;
import com.carrental.modules.vehicle.service.SurchargeRates;
import java.time.Instant;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.UnaryOperator;

/**
 * RENT-5: surcharges at return from the price list saved with the booking. Missing fuel is worked out from the two readings;
 * cleaning and odour are added by the return branch with a photo. The customer may refuse a charge until the booking completes;
 * Admin then keeps, lowers or drops it. No answer blocks nothing, and nothing is taken from the deposit.
 */
public final class SurchargePolicy {
    public static final String FUEL = "FUEL", CLEANING = "CLEANING", ODOR = "ODOR";
    static final String APPROVED = "APPROVED", DISPUTED = "DISPUTED", REJECTED = "REJECTED";
    static final int MAX_NOTE = 1000;
    private SurchargePolicy() {}

    public static String label(Surcharge s) {
        return switch (s.kind()) {
            case FUEL -> "Thiếu nhiên liệu/pin (" + s.quantity() + " vạch)";
            case CLEANING -> "Vệ sinh xe bẩn nặng";
            case ODOR -> "Khử mùi";
            default -> throw new IllegalStateException("Unknown surcharge " + s.kind());
        };
    }

    /** What the contract says about the saved prices; an item without a price is not mentioned or charged. */
    public static List<String> contractClauses(SurchargeRates r) {
        if (r == null) return List.of();
        var c = new ArrayList<String>();
        if (r.fuelStepVnd() != null) c.add("Trả xe thiếu nhiên liệu hoặc pin so với biên bản bàn giao: " + vnd(r.fuelStepVnd()) + " cho mỗi vạch thiếu (đồng hồ chia 8 vạch); trả dư không hoàn tiền.");
        if (r.cleaningVnd() != null) c.add("Xe bẩn nặng cần vệ sinh: " + vnd(r.cleaningVnd()) + "; chỉ thu khi chi nhánh trả có ảnh và ghi chú làm căn cứ.");
        if (r.odorVnd() != null) c.add("Xe có mùi cần khử: " + vnd(r.odorVnd()) + "; chỉ thu khi chi nhánh trả có ảnh và ghi chú làm căn cứ.");
        c.add("Bên thuê được không đồng ý từng khoản phụ phí trước khi đơn hoàn tất; quản trị viên xem căn cứ rồi quyết định giữ, giảm hoặc bỏ. Phụ phí không tự trừ vào tiền cọc.");
        return c;
    }
    private static String vnd(long amount) { return NumberFormat.getIntegerInstance(Locale.forLanguageTag("vi-VN")).format(amount) + " đ"; }

    /** Charges the steps missing against the handover reading; a fuller tank is not paid back. */
    static Assessment fuel(Assessment assessment, SurchargeRates rates, Integer before, Integer after, String actorId, Instant now) {
        if (rates == null || rates.fuelStepVnd() == null || before == null || after == null || after >= before) return assessment;
        return add(assessment, FUEL, rates.fuelStepVnd(), before - after, "Lúc giao " + before + "/8 vạch, lúc trả " + after + "/8 vạch.", null, actorId, now);
    }

    /** Cleaning or odour, once each, at the price saved with the booking. */
    public static Assessment inspected(Assessment assessment, SurchargeRates rates, String kind, String note, String photo, String actorId, Instant now) {
        if (!CLEANING.equals(kind) && !ODOR.equals(kind)) throw DomainException.bad("Chọn vệ sinh xe hoặc khử mùi.");
        Long price = rates == null ? null : CLEANING.equals(kind) ? rates.cleaningVnd() : rates.odorVnd();
        if (price == null) throw DomainException.conflict("Bảng giá của đơn này không thu mục đã chọn.");
        String reason = note(note, "Ghi rõ tình trạng xe làm căn cứ thu.");
        if (assessment.otherPenalties().stream().anyMatch(p -> p.surcharge() != null && kind.equals(p.surcharge().kind())))
            throw DomainException.conflict("Đơn đã có khoản này.");
        return add(assessment, kind, price, 1, reason, photo, actorId, now);
    }

    public static Assessment answer(Assessment assessment, String itemId, Boolean agreed, String note, Instant now) {
        if (agreed == null) throw DomainException.bad("Chọn đồng ý hoặc không đồng ý.");
        String reason = agreed ? null : note(note, "Ghi lý do bạn không đồng ý.");
        return change(assessment, itemId, p -> {
            var s = p.surcharge();
            if (s.answer() != null) throw DomainException.conflict("Bạn đã trả lời khoản này.");
            return new OtherPenalty(p.id(), p.amountVnd(), p.reason(), agreed ? APPROVED : DISPUTED, p.proposedBy(), p.proposedAt(), null, null, null,
                new Surcharge(s.kind(), s.unitVnd(), s.quantity(), s.photo(), new CustomerAnswer(agreed, reason, now)));
        });
    }

    /** Admin keeps (same amount), lowers or drops (0) a charge the customer refused. */
    public static Assessment decide(Assessment assessment, String itemId, java.math.BigDecimal amount, String reason, String actorId, Instant now) {
        String why = note(reason, "Ghi lý do quyết định.");
        return change(assessment, itemId, p -> {
            if (!DISPUTED.equals(p.status())) throw DomainException.conflict("Chỉ quyết định khoản khách không đồng ý và chưa được xử lý.");
            long value;
            try { value = amount.longValueExact(); } catch (ArithmeticException | NullPointerException e) { value = -1; }
            if (value < 0 || value > p.amountVnd()) throw DomainException.bad("Số tiền giữ lại phải là số nguyên từ 0 đến " + p.amountVnd() + " đ.");
            // A dropped charge keeps its amount for the record; its status takes it out of the total.
            return new OtherPenalty(p.id(), value == 0 ? p.amountVnd() : value, p.reason(), value == 0 ? REJECTED : APPROVED, p.proposedBy(), p.proposedAt(), actorId, now, why, p.surcharge());
        });
    }

    public static OtherPenalty find(Assessment assessment, String itemId) {
        return assessment == null ? null : assessment.otherPenalties().stream().filter(p -> p.surcharge() != null && p.id().equals(itemId)).findFirst().orElse(null);
    }

    private static Assessment change(Assessment assessment, String itemId, UnaryOperator<OtherPenalty> next) {
        if (find(assessment, itemId) == null) throw DomainException.missing();
        return assessment.withPenalties(assessment.otherPenalties().stream().map(p -> p.id().equals(itemId) ? next.apply(p) : p).toList());
    }
    private static Assessment add(Assessment assessment, String kind, long unit, int quantity, String reason, String photo, String actorId, Instant now) {
        var items = new ArrayList<>(assessment.otherPenalties());
        items.add(new OtherPenalty(UUID.randomUUID().toString(), Math.multiplyExact(unit, quantity), reason, APPROVED, actorId, now, null, null, null,
            new Surcharge(kind, unit, quantity, photo, null)));
        return assessment.withPenalties(items);
    }
    private static String note(String value, String missing) {
        if (value == null || value.isBlank()) throw DomainException.bad(missing);
        String text = value.strip();
        if (text.length() > MAX_NOTE) throw DomainException.bad("Ghi chú tối đa " + MAX_NOTE + " ký tự.");
        return text;
    }
}
