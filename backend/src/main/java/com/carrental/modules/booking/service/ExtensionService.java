package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.modules.user.service.AccountService;
import com.carrental.modules.user.service.LicensePolicy;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.modules.vehicle.entity.Vehicle;
import com.carrental.modules.vehicle.service.VehicleService;
import com.carrental.security.Actor;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * NV8: the customer asks to keep the car longer before the return day ends; Staff of the return branch approves, then
 * records the money for the extra days. Only that record moves the return date. Extra days cost the booking's own daily
 * price without the late penalty; the return branch never changes. DEMO records only, no real money moves here.
 * Locks: customer account -> car -> booking -> schedule of the car (same order as every booking change).
 */
@Service
public class ExtensionService {
    public record Quote(LocalDate currentReturnDate, LocalDate newReturnDate, int extraDays, long dailyPrice, long amount,
                        long newTotal, String problem, int discountPercent,
                        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) RentalPrice.View dayPrices) {}
    public record Request(long version, LocalDate returnDate, Long expectedAmount, boolean accepted) {}
    public record Payment(long version, BigDecimal amountVnd, String method, String reference, boolean confirmed) {}
    public record Applied(Booking booking, LocalDate from, LocalDate to, int extraDays, long amount, Instant agreedAt) {}

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final String CHANGED = "Yêu cầu gia hạn hoặc đơn đã thay đổi. Vui lòng tải lại đơn.";

    private final BookingService bookings;
    private final BookingRepository repo;
    private final VehicleService vehicles;
    private final LicenseService licenses;
    private final AccountService accounts;
    private final BranchService branches;
    private final Clock clock;
    @PersistenceContext private EntityManager entityManager;

    public ExtensionService(BookingService bookings, BookingRepository repo, VehicleService vehicles, LicenseService licenses,
                            AccountService accounts, BranchService branches, Clock clock) {
        this.bookings = bookings; this.repo = repo; this.vehicles = vehicles; this.licenses = licenses;
        this.accounts = accounts; this.branches = branches; this.clock = clock;
    }

    /** Price and feasibility before asking; nothing is reserved. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Quote quote(Actor customer, String id, LocalDate returnDate) {
        customer.require("USER");
        Booking b = bookings.require(customer, id);
        Instant now = clock.instant();
        extendable(b, now);
        int extra = extraDays(b, returnDate);
        var price = price(b, extra);
        long amount = price.rent();
        String problem = null;
        try { requireFits(b, vehicles.get(b.vehicleId), returnDate, now, false, true); }
        catch (DomainException e) { problem = e.getMessage(); }
        return new Quote(ExtensionPolicy.returnDate(b), returnDate, extra, b.dailyPrice, amount, Math.addExact(b.total, amount), problem, b.discountPercent, price.view(RentalPrice.rates(b)));
    }

    /** PRICE-1, PRICE-2: the extra days keep the booking's own percents. */
    private static RentalPrice price(Booking b, int extra) {
        return RentalPrice.of(b.dailyPrice, ExtensionPolicy.returnDate(b), extra, RentalPrice.rates(b), b.discountPercent);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public BookingService.View request(Actor customer, String id, Request input) {
        customer.require("USER");
        var locked = lock(id);
        Booking b = locked.booking();
        bookings.require(customer, id);
        if (b.version != input.version()) throw DomainException.conflict(CHANGED);
        Instant now = clock.instant();
        extendable(b, now);
        var current = VehicleSwapPolicy.read(b.extensionRequest);
        if (current != null) {
            String status = ExtensionPolicy.status(b, current, now);
            if (Set.of(ExtensionPolicy.REQUESTED, ExtensionPolicy.APPROVED).contains(status))
                throw DomainException.conflict("Đơn đang có một yêu cầu gia hạn chưa xong. Rút yêu cầu đó trước khi gửi yêu cầu khác.");
            current.put("status", status);
        }
        int extra = extraDays(b, input.returnDate());
        var price = price(b, extra);
        long amount = price.rent();
        if (!input.accepted()) throw DomainException.bad("Cần đồng ý ngày trả mới, số tiền và điều kiện gia hạn.");
        if (input.expectedAmount() == null || input.expectedAmount() != amount)
            throw DomainException.conflict("Số tiền gia hạn đã thay đổi. Vui lòng xem lại trước khi gửi.");
        requireFits(b, locked.vehicle(), input.returnDate(), now, true, true);
        if (current != null) b.extensionHistory = VehicleSwapPolicy.append(b.extensionHistory, current);
        var r = new LinkedHashMap<String, Object>();
        r.put("schema", 1);
        r.put("id", UUID.randomUUID().toString());
        r.put("status", ExtensionPolicy.REQUESTED);
        r.put("previousReturnDate", ExtensionPolicy.returnDate(b).toString());
        r.put("newReturnDate", input.returnDate().toString());
        r.put("extraDays", extra);
        r.put("dailyPrice", b.dailyPrice);
        if (b.discountPercent > 0) r.put("discountPercent", b.discountPercent);
        if (price.view(RentalPrice.rates(b)) != null) r.put("dayPrices", price.view(RentalPrice.rates(b)));
        if (price.save() != null) r.put("raisedDays", price.save());
        r.put("amount", amount);
        r.put("requestedAt", now.truncatedTo(ChronoUnit.MICROS).toString());
        return save(b, r, customer, "Khách xin gia hạn đến " + DAY.format(input.returnDate()) + " (thêm " + extra + " ngày, " + amount + " đ); chờ chi nhánh trả duyệt.");
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public BookingService.View withdraw(Actor customer, String id, String requestId, long version) {
        customer.require("USER");
        Booking b = lock(id).booking();
        bookings.require(customer, id);
        var r = open(b, requestId, version, ExtensionPolicy.REQUESTED, ExtensionPolicy.APPROVED);
        return close(b, r, ExtensionPolicy.WITHDRAWN, null, customer, "Khách rút yêu cầu gia hạn; ngày trả giữ nguyên.");
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public BookingService.View reject(Actor staff, String id, String requestId, long version, String reason) {
        Booking b = staffLock(staff, id).booking();
        if (reason == null || reason.isBlank() || reason.strip().length() > 500) throw DomainException.bad("Cần lý do từ chối gia hạn, tối đa 500 ký tự.");
        var r = open(b, requestId, version, ExtensionPolicy.REQUESTED, ExtensionPolicy.APPROVED);
        return close(b, r, ExtensionPolicy.REJECTED, reason.strip(), staff, "Từ chối gia hạn; ngày trả giữ nguyên. Lý do: " + reason.strip());
    }

    /** The extra days are reserved until payBy; the return date does not change yet. */
    @Transactional(propagation = Propagation.MANDATORY)
    public BookingService.View approve(Actor staff, String id, String requestId, long version) {
        var locked = staffLock(staff, id);
        Booking b = locked.booking();
        var r = open(b, requestId, version, ExtensionPolicy.REQUESTED);
        Instant now = clock.instant(), payBy = ExtensionPolicy.payBy(b, now);
        LocalDate to = LocalDate.parse((String) r.get("newReturnDate"));
        requireFits(b, locked.vehicle(), to, now, true, false);
        r.put("status", ExtensionPolicy.APPROVED);
        r.put("approvedAt", now.truncatedTo(ChronoUnit.MICROS).toString());
        r.put("payBy", payBy.toString());
        return save(b, r, staff, "Duyệt gia hạn đến " + DAY.format(to) + "; giữ lịch xe chờ ghi nhận " + r.get("amount") + " đ. Chưa đổi ngày trả.");
    }

    /** Recording the exact amount applies the extension; the caller reissues the contract in the same transaction. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Applied pay(Actor staff, String id, String requestId, Payment input) {
        var locked = staffLock(staff, id);
        Booking b = locked.booking();
        var r = open(b, requestId, input.version(), ExtensionPolicy.APPROVED);
        Instant now = clock.instant();
        LocalDate from = ExtensionPolicy.returnDate(b), to = LocalDate.parse((String) r.get("newReturnDate"));
        long amount = ((Number) r.get("amount")).longValue();
        int extra = ((Number) r.get("extraDays")).intValue();
        if (!input.confirmed()) throw DomainException.bad("Cần xác nhận đã đối chiếu khoản thu trước khi ghi nhận.");
        if (input.amountVnd() == null || input.amountVnd().compareTo(BigDecimal.valueOf(amount)) != 0)
            throw DomainException.conflict("Số tiền phải đúng bằng tiền gia hạn " + amount + " đ (ghi nhận một lần).");
        if (!RentalBalanceService.METHODS.contains(Objects.toString(input.method(), ""))) throw DomainException.bad("Chọn phương thức thu: tiền mặt hoặc chuyển khoản.");
        String reference = input.reference() == null || input.reference().isBlank() ? null : input.reference().strip();
        if (reference != null && reference.length() > 120) throw DomainException.bad("Mã tham chiếu tối đa 120 ký tự.");
        if ("BANK_TRANSFER".equals(input.method()) && reference == null) throw DomainException.bad("Chuyển khoản cần mã tham chiếu giao dịch.");
        requireFits(b, locked.vehicle(), to, now, true, false);
        b.endAt = ExtensionPolicy.endAt(to);
        b.rentalDays = Math.addExact(b.rentalDays, extra);
        b.raisedDays = RentalPrice.join(b.raisedDays, (String) r.get("raisedDays"));
        b.rentalTotal = Math.addExact(b.rentalTotal, amount);
        b.total = Math.addExact(b.total, amount);
        b.extensionTotal = Math.addExact(b.extensionTotal, amount);
        r.put("status", ExtensionPolicy.APPLIED);
        r.put("paidAt", now.truncatedTo(ChronoUnit.MICROS).toString());
        r.put("method", input.method());
        r.put("reference", reference);
        save(b, r, staff, "Ghi nhận " + amount + " đ tiền gia hạn (" + ("CASH".equals(input.method()) ? "tiền mặt" : "chuyển khoản, mã " + reference)
            + ", bản ghi thử nghiệm). Ngày trả đổi từ " + DAY.format(from) + " sang " + DAY.format(to) + "; hợp đồng được phát hành lại.");
        return new Applied(b, from, to, extra, amount, Instant.parse((String) r.get("requestedAt")));
    }

    private BookingService.View close(Booking b, Map<String, Object> r, String status, String reason, Actor actor, String note) {
        r.put("status", status);
        r.put("closedAt", clock.instant().truncatedTo(ChronoUnit.MICROS).toString());
        if (reason != null) r.put("closeReason", reason);
        return save(b, r, actor, note);
    }

    private BookingService.View save(Booking b, Map<String, Object> r, Actor actor, String note) {
        b.extensionRequest = VehicleSwapPolicy.write(r);
        repo.flush();
        bookings.history(b, b.status, actor, note);
        return bookings.view(b);
    }

    private Map<String, Object> open(Booking b, String requestId, long version, String... allowed) {
        var r = VehicleSwapPolicy.read(b.extensionRequest);
        if (r == null || !Objects.equals(requestId, r.get("id")) || b.version != version) throw DomainException.conflict(CHANGED);
        String status = ExtensionPolicy.status(b, r, clock.instant());
        if (ExtensionPolicy.EXPIRED.equals(status)) throw DomainException.conflict("Yêu cầu gia hạn đã hết hạn; ngày trả của đơn giữ nguyên.");
        if (!List.of(allowed).contains(status)) throw DomainException.conflict("Yêu cầu gia hạn không còn ở bước này. Vui lòng tải lại đơn.");
        return r;
    }

    private static void extendable(Booking b, Instant now) {
        if (!"IN_PROGRESS".equals(b.status)) throw DomainException.conflict("Chỉ gia hạn khi đơn đang thuê (đã nhận xe, chưa trả).");
        if (!RentalTerms.CALENDAR_POLICY.equals(b.policyVersion)) throw DomainException.conflict("Đơn tính theo giờ kiểu cũ không gia hạn được trên hệ thống; liên hệ chi nhánh trả.");
        if (!now.isBefore(ExtensionPolicy.dayEnd(ExtensionPolicy.returnDate(b))))
            throw DomainException.conflict("Đã hết ngày trả nên không gia hạn được; trả xe muộn tính theo chính sách trả muộn.");
        if (appliedCount(b) >= ExtensionPolicy.MAX_APPLIED)
            throw DomainException.conflict("Mỗi đơn gia hạn tối đa " + ExtensionPolicy.MAX_APPLIED + " lần.");
    }

    private static int appliedCount(Booking b) {
        int count = 0;
        for (var r : VehicleSwapPolicy.readList(b.extensionHistory)) if (ExtensionPolicy.APPLIED.equals(r.get("status"))) count++;
        var current = VehicleSwapPolicy.read(b.extensionRequest);
        return current != null && ExtensionPolicy.APPLIED.equals(current.get("status")) ? count + 1 : count;
    }

    private static int extraDays(Booking b, LocalDate returnDate) {
        LocalDate current = ExtensionPolicy.returnDate(b);
        if (returnDate == null || !returnDate.isAfter(current)) throw DomainException.bad("Ngày trả mới phải sau ngày trả hiện tại " + DAY.format(current) + ".");
        long extra = ChronoUnit.DAYS.between(current, returnDate);
        if (b.rentalDays + extra > ExtensionPolicy.MAX_RENTAL_DAYS)
            throw DomainException.bad("Tổng thời gian thuê sau gia hạn tối đa " + ExtensionPolicy.MAX_RENTAL_DAYS + " ngày.");
        return Math.toIntExact(extra);
    }

    /** Papers, licence, the customer's other bookings and the car's schedule must all hold until the new return day. */
    private void requireFits(Booking b, Vehicle v, LocalDate to, Instant now, boolean locked, boolean customerFacing) {
        Instant end = ExtensionPolicy.endAt(to);
        // A car blocked by an incident or maintenance must come back, not stay out longer.
        if (!"ACTIVE".equals(v.status)) throw DomainException.conflict("Xe đang cần kiểm tra hoặc bảo trì nên không gia hạn được; liên hệ chi nhánh trả.");
        vehicles.requireDocuments(v, end);
        if (locked) licenses.eligible(b.userId, v.transmission, v.seats, end);
        else {
            // The quote reports the refusal as text; a failed locking check would doom its transaction.
            var license = licenses.forBooking(b.userId);
            if (license == null || "REJECTED".equals(license.status()) || !LicensePolicy.compatible(license.scheme(), license.licenseClass(),
                license.automaticOnly(), v.transmission, v.seats, license.expiresOn(), end))
                throw DomainException.bad("GPLX không phù hợp xe hoặc không còn hiệu lực đến hết ngày trả mới.");
        }
        SecondDriver.requireFits(b, v, end);
        bookings.ensureNoActiveUserOverlap(b.userId, b.startAt, end, b.id, now, customerFacing);
        // CHILD-1: only the extra days are new; the seats are already with the customer until the current return day.
        bookings.requireChildSeats(b, ExtensionPolicy.dayEnd(ExtensionPolicy.returnDate(b)), end, now);
        var rows = new ArrayList<SchedulePolicy.Slot>();
        for (Booking other : locked ? repo.lockScheduleByVehicleId(v.id) : repo.findByVehicleIdOrderByStartAtAsc(v.id)) {
            var slot = bookings.slot(other);
            if (other.id.equals(b.id)) slot = new SchedulePolicy.Slot(slot.id(), slot.pickup(), slot.destination(), slot.start(), end, slot.status(), slot.expires(), slot.calendar(), slot.userId());
            else if (SchedulePolicy.pickupMissed(slot, now)) continue;
            rows.add(slot);
        }
        for (var other : rows)
            if (!other.id().equals(b.id) && SchedulePolicy.occupies(other, now) && other.start().isAfter(b.startAt) && !other.start().isAfter(end))
                throw DomainException.conflict("Xe đã có đơn khác từ " + DAY.format(other.start().atZone(RentalTerms.VIETNAM)) + "; chỉ gia hạn được đến hết ngày trước đó.");
        SchedulePolicy.validate(v.currentBranchId, rows, now);
    }

    private record Locked(Vehicle vehicle, Booking booking) {}

    private Locked staffLock(Actor staff, String id) {
        staff.require("STAFF");
        var locked = lock(id);
        bookings.require(staff, id);
        branches.requireStaff(staff, locked.booking().returnBranchId);
        return locked;
    }

    private Locked lock(String id) {
        accounts.lock(repo.findUserIdById(id).orElseThrow(DomainException::missing));
        Vehicle v = vehicles.lock(repo.findVehicleIdById(id).orElseThrow(DomainException::missing));
        Booking b = repo.lock(id).orElseThrow(DomainException::missing);
        entityManager.refresh(b, LockModeType.PESSIMISTIC_WRITE);
        if (!v.id.equals(b.vehicleId)) throw DomainException.conflict(CHANGED);
        return new Locked(v, b);
    }
}
