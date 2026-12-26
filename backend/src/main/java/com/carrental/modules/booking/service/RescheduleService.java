package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.user.service.LicensePolicy;
import com.carrental.modules.user.service.LicenseService;
import com.carrental.modules.vehicle.entity.Vehicle;
import com.carrental.modules.vehicle.service.LongRentalDiscounts;
import com.carrental.modules.vehicle.service.VehicleService;
import com.carrental.security.Actor;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * RENT-4: the customer moves the dates of a confirmed booking. Car, branches, daily price and deposit stay; the rent follows
 * the new number of days and the difference goes into the remaining rent paid at pickup, so no money moves here.
 * Locks: customer account -> car -> booking -> schedule of the car (same order as every booking change).
 */
@Service
public class RescheduleService {
    public record Quote(LocalDate currentPickupDate, LocalDate currentReturnDate, LocalDate pickupDate, LocalDate returnDate, int rentalDays,
                        long dailyPrice, long currentTotal, long total, long depositAmount, long remaining, String problem, int discountPercent,
                        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) RentalPrice.View dayPrices) {}
    public record Request(long version, LocalDate pickupDate, LocalDate returnDate, Long expectedTotal, boolean accepted) {}
    public record Applied(Booking booking, String clause, Instant agreedAt) {}

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final BookingService bookings;
    private final BookingRepository repo;
    private final VehicleService vehicles;
    private final LicenseService licenses;
    private final Clock clock;

    public RescheduleService(BookingService bookings, BookingRepository repo, VehicleService vehicles, LicenseService licenses, Clock clock) {
        this.bookings = bookings; this.repo = repo; this.vehicles = vehicles; this.licenses = licenses; this.clock = clock;
    }

    private record Plan(RentalTerms.CalendarPeriod period, long rent, long total, long deposit, int discountPercent, RentalPrice price) {}

    /** Price and feasibility before confirming; nothing is reserved. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Quote quote(Actor customer, String id, LocalDate pickup, LocalDate returned) {
        customer.require("USER");
        Booking b = bookings.require(customer, id);
        Instant now = clock.instant();
        open(b, now);
        Plan plan = plan(b, pickup, returned, now);
        String problem = null;
        try { requireFits(b, vehicles.get(b.vehicleId), plan, now, false); }
        catch (DomainException e) { problem = e.getMessage(); }
        return new Quote(day(b.startAt), ExtensionPolicy.returnDate(b), pickup, returned, plan.period().days(), b.dailyPrice, b.total,
            plan.total(), plan.deposit(), plan.total() - plan.deposit(), problem, plan.discountPercent(), plan.price().view(RentalPrice.rates(b)));
    }

    /** The caller reissues the contract in the same transaction. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Applied apply(Actor customer, String id, Request input) {
        customer.require("USER");
        Booking b = bookings.lockDepositBooking(id);
        bookings.require(customer, id);
        if (b.version != input.version()) throw DomainException.conflict("Đơn đã thay đổi. Vui lòng tải lại đơn.");
        Instant now = clock.instant();
        open(b, now);
        Plan plan = plan(b, input.pickupDate(), input.returnDate(), now);
        if (!input.accepted()) throw DomainException.bad("Cần đồng ý ngày thuê và tổng tiền mới.");
        if (input.expectedTotal() == null || input.expectedTotal() != plan.total())
            throw DomainException.conflict("Tổng tiền đã thay đổi. Vui lòng xem lại trước khi dời ngày.");
        requireFits(b, vehicles.get(b.vehicleId), plan, now, true);

        LocalDate oldPickup = day(b.startAt), oldReturn = ExtensionPolicy.returnDate(b);
        var entry = new LinkedHashMap<String, Object>();
        entry.put("at", now.truncatedTo(ChronoUnit.MICROS).toString());
        entry.put("previousPickupDate", oldPickup.toString());
        entry.put("previousReturnDate", oldReturn.toString());
        entry.put("previousTotal", b.total);
        entry.put("newPickupDate", input.pickupDate().toString());
        entry.put("newReturnDate", input.returnDate().toString());
        entry.put("newTotal", plan.total());
        // Photos taken for the old pickup day do not show the car on the new one; Staff takes them again before handover.
        if (b.conditionSet != null) entry.put("conditionSetBefore", b.conditionSet);
        b.conditionSet = null;
        b.rescheduleLog = VehicleSwapPolicy.append(b.rescheduleLog, entry);
        b.startAt = plan.period().start();
        b.endAt = plan.period().end();
        b.rentalDays = plan.period().days();
        b.discountPercent = plan.discountPercent();
        b.raisedDays = plan.price().save();
        b.rentalTotal = plan.rent();
        b.total = plan.total();
        if (passed(b.pickupTime, input.pickupDate(), now)) b.pickupTime = null;
        repo.flush();
        String change = "ngày nhận từ " + DAY.format(oldPickup) + " sang " + DAY.format(input.pickupDate()) + ", ngày trả từ " + DAY.format(oldReturn)
            + " sang " + DAY.format(input.returnDate());
        bookings.history(b, "CONFIRMED", customer, "Khách dời " + change + "; tổng tiền từ " + entry.get("previousTotal") + " đ thành " + b.total
            + " đ, tiền cọc giữ nguyên, hợp đồng được phát hành lại.");
        return new Applied(b, change, now);
    }

    private static void open(Booking b, Instant now) {
        String refusal = ReschedulePolicy.refusal(b, now);
        if (refusal != null) throw DomainException.conflict(refusal);
    }

    private static Plan plan(Booking b, LocalDate pickup, LocalDate returned, Instant now) {
        var period = RentalTerms.calendar(pickup, returned, now);
        if (pickup.equals(day(b.startAt)) && returned.equals(ExtensionPolicy.returnDate(b))) throw DomainException.bad("Chọn ngày khác với ngày thuê hiện tại.");
        // The new number of days is priced with the percents of the day the booking was made.
        int percent = LongRentalDiscounts.percent(LongRentalDiscounts.read(b.longRentalDiscounts), period.days());
        var price = RentalPrice.of(b.dailyPrice, pickup, period.days(), RentalPrice.rates(b), percent);
        long rent = price.rent(), total = RentalTerms.total(rent, b.oneWayFee);
        long deposit = b.depositRequired ? b.depositAmount : 0;
        if (total < deposit) throw DomainException.conflict("Tổng tiền mới thấp hơn tiền cọc đã đóng nên không dời ngày được. Hãy chọn thêm ngày hoặc liên hệ chi nhánh nhận.");
        return new Plan(period, rent, total, deposit, percent, price);
    }

    /** Papers, licence, the customer's other bookings and the car's whole schedule must hold with the new dates. */
    private void requireFits(Booking b, Vehicle v, Plan plan, Instant now, boolean locked) {
        Instant start = plan.period().start(), end = plan.period().end();
        if (!"ACTIVE".equals(v.status)) throw DomainException.conflict("Xe đang cần kiểm tra hoặc bảo trì nên chưa dời ngày được; liên hệ chi nhánh nhận.");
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
        bookings.ensureNoActiveUserOverlap(b.userId, start, end, b.id, now, true);
        bookings.requireChildSeats(b, start, end, now);
        var rows = new ArrayList<SchedulePolicy.Slot>();
        var own = bookings.slot(b);
        var moved = new SchedulePolicy.Slot(own.id(), own.pickup(), own.destination(), start, end, own.status(), own.expires(), own.calendar(), own.userId());
        rows.add(moved);
        for (Booking other : locked ? repo.lockScheduleByVehicleId(v.id) : repo.findByVehicleIdOrderByStartAtAsc(v.id)) {
            var slot = bookings.slot(other);
            if (!other.id.equals(b.id) && !SchedulePolicy.pickupMissed(slot, now)) rows.add(slot);
        }
        SchedulePolicy.validate(v.currentBranchId, rows, now, moved);
    }

    private static boolean passed(String appointment, LocalDate pickup, Instant now) {
        ZonedDateTime local = now.atZone(RentalTerms.VIETNAM);
        return appointment != null && pickup.equals(local.toLocalDate()) && !java.time.LocalTime.parse(appointment).isAfter(local.toLocalTime());
    }

    private static LocalDate day(Instant at) { return at.atZone(RentalTerms.VIETNAM).toLocalDate(); }
}
