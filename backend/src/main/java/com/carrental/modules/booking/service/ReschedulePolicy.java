package com.carrental.modules.booking.service;

import com.carrental.modules.booking.entity.Booking;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** RENT-4 (user decision 25/12/2026): when a customer may move the dates of a confirmed booking on their own. */
public final class ReschedulePolicy {
    public static final int MAX = 2;

    private ReschedulePolicy() {}

    /** Why the dates cannot be moved now; null when they can. The new dates are checked separately. */
    public static String refusal(Booking b, Instant now) {
        if (!RentalTerms.CALENDAR_POLICY.equals(b.policyVersion)) return "Đơn tính theo giờ kiểu cũ không dời ngày được trên hệ thống; liên hệ chi nhánh nhận.";
        if (!"CONFIRMED".equals(b.status)) return "Chỉ dời ngày cho đơn đã xác nhận và chưa nhận xe.";
        if (!DepositPolicy.early(now, b.startAt)) return "Chỉ dời ngày khi còn ít nhất 24 giờ trước ngày nhận xe. Vui lòng liên hệ chi nhánh nhận.";
        if (b.rentalBalanceAmount != null) return "Chi nhánh đã thu phần tiền thuê còn lại nên không dời ngày được trên hệ thống; liên hệ chi nhánh nhận.";
        var swap = VehicleSwapPolicy.view(b.vehicleSwapProposal, now);
        if (swap != null && VehicleSwapPolicy.PROPOSED.equals(swap.get("status"))) return "Đơn đang có đề nghị đổi xe. Hãy trả lời đề nghị đó trước khi dời ngày.";
        if (log(b).size() >= MAX) return "Mỗi đơn dời ngày tối đa " + MAX + " lần.";
        return null;
    }

    static List<Map<String, Object>> log(Booking b) { return VehicleSwapPolicy.readList(b.rescheduleLog); }

    /** What pages show; null when the dates were never moved. The photo set taken for the old dates stays internal. */
    public static List<Map<String, Object>> view(Booking b) {
        var log = log(b);
        if (log.isEmpty()) return null;
        log.forEach(entry -> entry.remove("conditionSetBefore"));
        return log;
    }
}
