package com.carrental.modules.booking.service;

import static com.carrental.common.mail.MailDisplay.*;

import com.carrental.modules.booking.entity.Booking;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * RENT-2: which mails a booking calls for right now, read from its state (user decision 25/12/2026). Nothing is queued, so a
 * step that was overtaken (approved and paid within the same minute) is never announced late. Each mail has a key; one key is sent once.
 */
public final class BookingMailPolicy {
    /** News older than this is not sent any more, for example after the site was off for days. */
    public static final Duration NEWS = Duration.ofHours(24);
    public static final Duration RETRY_AFTER = Duration.ofMinutes(5);
    public static final int MAX_TRIES = 3;
    /** Reminders leave during the day, Vietnam time. */
    static final LocalTime REMIND_FROM = LocalTime.of(8, 0);

    private BookingMailPolicy() {}

    public record Mail(String key, String subject, String body) {}
    /** completedAt is null until the money was sent. */
    public record Refund(String id, long amount, String status, Instant completedAt) {}
    /** What the booking row alone does not say. rentDue is null when the remaining rent is not recorded on the system. */
    public record Facts(Instant confirmedAt, Instant closedAt, List<Refund> refunds, Long rentDue, boolean contractWaiting,
                        Long rentRefunded, Instant rentRefundedAt, String link) {}

    public static List<Mail> due(Booking b, Facts f, Instant now) {
        var mails = new ArrayList<Mail>();
        LocalDate today = now.atZone(RentalTerms.VIETNAM).toLocalDate();
        LocalDate pickup = b.startAt.atZone(RentalTerms.VIETNAM).toLocalDate(), back = ExtensionPolicy.returnDate(b);
        boolean daytime = !now.atZone(RentalTerms.VIETNAM).toLocalTime().isBefore(REMIND_FROM);
        String trip = b.vehicleName + ", nhận " + date(pickup) + hour(b.pickupTime) + " tại " + b.pickupName + ", trả " + date(back) + hour(b.returnTime) + " tại " + b.returnName + ".";
        switch (b.status) {
            case "PENDING" -> {
                if (fresh(b.depositApprovedAt, now) && b.reportedAt == null && b.paymentDueAt != null && now.isBefore(b.paymentDueAt))
                    add(mails, b, f, "APPROVED", "Đơn đã được duyệt, mời đóng cọc", "Hồ sơ của bạn đã được duyệt.\n" + trip
                        + "\nTiền cọc giữ chỗ: " + money(b.depositAmount) + "\nHạn đóng cọc: " + time(b.paymentDueAt)
                        + "\nMở đơn để xem mã chuyển khoản. Quá hạn mà chưa đóng cọc thì đơn hết hiệu lực.");
            }
            case "CONFIRMED" -> {
                if (fresh(f.confirmedAt(), now))
                    add(mails, b, f, "CONFIRMED", "Đơn thuê đã được xác nhận", "Xe đã được giữ cho bạn.\n" + trip
                        + "\nTổng tiền: " + money(b.total) + (b.depositRequired ? "\nĐã đóng cọc: " + money(b.depositAmount) : "") + prepare(f));
                var moves = ReschedulePolicy.view(b);
                if (moves != null && fresh(instant(moves.getLast(), "at"), now))
                    add(mails, b, f, "RESCHEDULED:" + moves.size(), "Đã dời ngày thuê xe", "Ngày thuê mới đã được ghi nhận.\n" + trip + "\nTổng tiền mới: " + money(b.total)
                        + (b.depositRequired ? "\nTiền cọc đã đóng giữ nguyên: " + money(b.depositAmount) : "") + prepare(f));
                // Confirmed today for tomorrow: the mail above already says what to bring.
                if (daytime && today.equals(pickup.minusDays(1)) && (f.confirmedAt() == null || f.confirmedAt().atZone(RentalTerms.VIETNAM).toLocalDate().isBefore(today)))
                    add(mails, b, f, "PICKUP:" + pickup, "Ngày mai bạn nhận xe", trip + prepare(f));
                var swap = VehicleSwapPolicy.view(b.vehicleSwapProposal, now);
                if (swap != null && VehicleSwapPolicy.PROPOSED.equals(swap.get("status")) && fresh(instant(swap, "proposedAt"), now))
                    add(mails, b, f, "SWAP:" + swap.get("id"), "Đề nghị đổi sang xe khác", "Xe " + swap.get("originalVehicleName")
                        + " của bạn đang bảo trì. KDrive đề nghị đổi sang " + swap.get("replacementVehicleName") + ".\n" + VehicleSwapPolicy.PRICE_NOTE
                        + "\nHạn trả lời: " + time(instant(swap, "expiresAt")) + "\nMở đơn để đồng ý hoặc từ chối.");
            }
            case "IN_PROGRESS" -> {
                extension(b, f, now, mails);
                if (daytime && today.equals(back.minusDays(1)))
                    add(mails, b, f, "RETURN:" + back, "Ngày mai bạn trả xe", "Xe " + b.vehicleName + " cần trả trong ngày " + date(back) + hour(b.returnTime) + " tại " + b.returnName
                        + ".\nMuốn thuê thêm, hãy gửi yêu cầu gia hạn trong đơn trước khi hết ngày trả.");
                if (daytime && today.isAfter(back))
                    add(mails, b, f, "OVERDUE:" + back, "Xe đã quá ngày trả", "Xe " + b.vehicleName + " phải trả trong ngày " + date(back) + " tại " + b.returnName
                        + " nhưng chưa được ghi nhận trả.\nHãy trả xe sớm nhất có thể và liên hệ chi nhánh trả."
                        + (b.returnPolicyVersion == null ? "" : "\nMỗi ngày trả muộn tính phí theo chính sách trong đơn."));
            }
            case "CANCELLED", "REJECTED" -> {
                if (fresh(f.closedAt(), now)) add(mails, b, f, "CLOSED", closedSubject(b), closedText(b) + "\n" + trip + refundText(b, f));
                if (f.rentRefunded() != null && fresh(f.rentRefundedAt(), now))
                    add(mails, b, f, "RENT_REFUND", "Đã hoàn tiền thuê", "Chi nhánh đã hoàn " + money(f.rentRefunded()) + " tiền thuê bạn đã trả cho đơn " + b.vehicleName + ".");
            }
            default -> { }
        }
        for (Refund r : f.refunds())
            if ("SUCCEEDED".equals(r.status()) && fresh(r.completedAt(), now))
                add(mails, b, f, "REFUND:" + r.id(), "Đã hoàn tiền cọc", "KDrive đã chuyển trả " + money(r.amount()) + " cho đơn " + b.vehicleName
                    + ".\nNgân hàng có thể cần thêm thời gian để báo có. Nếu chưa nhận được, hãy liên hệ chi nhánh.");
        return mails;
    }

    private static void extension(Booking b, Facts f, Instant now, List<Mail> mails) {
        var r = ExtensionPolicy.view(b, now);
        if (r == null) return;
        String status = (String) r.get("status"), key = "EXTENSION:" + r.get("id") + ":" + status;
        String to = date(LocalDate.parse((String) r.get("newReturnDate"))), amount = money((Number) r.get("amount"));
        if (ExtensionPolicy.APPROVED.equals(status) && fresh(instant(r, "approvedAt"), now))
            add(mails, b, f, key, "Yêu cầu gia hạn đã được duyệt", "Bạn được thuê " + b.vehicleName + " đến hết ngày " + to + " sau khi trả thêm " + amount
                + ".\nTrả tại chi nhánh " + b.returnName + " trước " + time(instant(r, "payBy")) + ". Quá hạn thì ngày trả giữ như cũ.");
        if (ExtensionPolicy.APPLIED.equals(status) && fresh(instant(r, "paidAt"), now))
            add(mails, b, f, key, "Đã gia hạn thuê xe", "Chi nhánh đã nhận " + amount + ". Ngày trả mới của " + b.vehicleName + ": " + to + ".");
        if (ExtensionPolicy.REJECTED.equals(status) && fresh(instant(r, "closedAt"), now))
            add(mails, b, f, key, "Yêu cầu gia hạn không được duyệt", "Ngày trả của " + b.vehicleName + " vẫn là " + date(ExtensionPolicy.returnDate(b))
                + ".\nLý do: " + r.get("closeReason"));
    }

    private static String hour(String appointment) { return appointment == null ? "" : ", hẹn " + appointment + ","; }

    private static String prepare(Facts f) {
        return "\nKhi nhận xe, bạn cần:\n- Mang GPLX bản gốc."
            + (f.rentDue() != null && f.rentDue() > 0 ? "\n- Trả phần tiền thuê còn lại: " + money(f.rentDue()) + "." : "")
            + (f.contractWaiting() ? "\n- Đọc hợp đồng trong đơn và bấm Đồng ý trước khi đến." : "");
    }

    private static String closedSubject(Booking b) {
        return "REJECTED".equals(b.status) ? "Yêu cầu thuê không được chấp nhận" : "Đơn thuê đã hủy";
    }

    private static String closedText(Booking b) {
        if ("REJECTED".equals(b.status)) return "Rất tiếc, chi nhánh không nhận được yêu cầu thuê này.";
        return switch (b.cancellationKind == null ? "" : b.cancellationKind) {
            case "BUSINESS" -> "Rất tiếc, KDrive phải hủy đơn thuê này.";
            case "NO_SHOW" -> "Đơn đã đóng vì hết ngày nhận mà bạn chưa đến nhận xe.";
            default -> "Đơn thuê đã được hủy.";
        };
    }

    private static String refundText(Booking b, Facts f) {
        long owed = 0; boolean undecided = false;
        for (Refund r : f.refunds()) {
            if (List.of("APPROVED", "PROCESSING", "UNKNOWN", "FAILED").contains(r.status())) owed = Math.addExact(owed, r.amount());
            if ("REQUESTED".equals(r.status())) undecided = true;
        }
        return ("NO_SHOW".equals(b.cancellationKind) && b.depositRequired && DepositPolicy.fixedCancellationRules(b.depositPolicy)
                ? "\nTiền cọc giữ chỗ " + money(b.depositAmount) + " không được hoàn, theo chính sách của đơn." : "")
            + (owed > 0 ? "\nSố tiền được hoàn: " + money(owed) + ". KDrive sẽ báo khi đã chuyển." : "")
            + (undecided ? "\nKDrive đang xem xét khoản hoàn cọc và sẽ báo khi đã chuyển." : "");
    }

    private static void add(List<Mail> mails, Booking b, Facts f, String key, String subject, String body) {
        mails.add(new Mail(key, "KDrive: " + subject, "Chào " + b.customerName + ",\n\n" + body + "\n\nXem đơn thuê: " + f.link() + "\nKDrive"));
    }

    private static boolean fresh(Instant at, Instant now) { return at != null && !at.isAfter(now) && at.isAfter(now.minus(NEWS)); }

    private static Instant instant(Map<String, Object> stored, String field) {
        Object value = stored.get(field);
        return value == null ? null : Instant.parse((String) value);
    }

    /** The log with one more try of this mail, or null when it was sent, was tried enough, or was tried moments ago. */
    static Map<String, Object> claim(Map<String, Object> log, String key, Instant now) {
        int tries = 0;
        if (log.get(key) instanceof Map<?, ?> entry) {
            tries = ((Number) entry.get("tries")).intValue();
            if (entry.get("sentAt") != null || tries >= MAX_TRIES || Instant.parse((String) entry.get("triedAt")).plus(RETRY_AFTER).isAfter(now)) return null;
        }
        var entry = new LinkedHashMap<String, Object>();
        entry.put("tries", tries + 1); entry.put("triedAt", now.toString());
        log.put(key, entry);
        return log;
    }

    static Map<String, Object> sent(Map<String, Object> log, String key, Instant now) {
        @SuppressWarnings("unchecked") var entry = (Map<String, Object>) log.get(key);
        entry.put("sentAt", now.toString());
        return log;
    }
}
