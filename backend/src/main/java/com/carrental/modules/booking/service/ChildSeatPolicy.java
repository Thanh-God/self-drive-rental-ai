package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import java.time.Instant;
import java.util.List;
import java.util.function.ToIntFunction;
import java.util.stream.Stream;

/** CHILD-1 (user decision 26/12/2026): free child seats, at most two for one trip, returned where they were picked up. */
public final class ChildSeatPolicy {
    public static final int MAX = 2;
    private ChildSeatPolicy() {}

    /** Seats out from start to end (both inside the rental days); end is null while a late car has not come back. */
    record Use(Instant start, Instant end, int seats, int boosters) {
        boolean covers(Instant at) { return !start.isAfter(at) && (end == null || !end.isBefore(at)); }
    }

    static void requireValid(int seats, int boosters, boolean oneWay) {
        if (seats < 0 || boosters < 0 || seats + boosters > MAX) throw DomainException.bad("Mỗi chuyến chọn tối đa " + MAX + " ghế trẻ em.");
        if (seats + boosters > 0 && oneWay) throw DomainException.bad("Ghế trẻ em chỉ có cho chuyến nhận và trả xe tại cùng một chi nhánh.");
    }

    /** Most seats out at one moment between start and end: it can only rise when one of the uses begins. */
    static int peak(List<Use> uses, Instant start, Instant end, ToIntFunction<Use> kind) {
        return Stream.concat(Stream.of(start), uses.stream().map(Use::start).filter(at -> at.isAfter(start) && !at.isAfter(end)))
            .mapToInt(at -> uses.stream().filter(use -> use.covers(at)).mapToInt(kind).sum()).max().orElse(0);
    }

    static void requireFree(String branch, String kind, int wanted, int stock, int used) {
        int free = Math.max(0, stock - used);
        if (wanted > free) throw DomainException.conflict(free == 0
            ? "Chi nhánh " + branch + " đã hết " + kind + " trong những ngày này. Hãy bỏ chọn, đổi ngày hoặc đổi chi nhánh."
            : "Chi nhánh " + branch + " chỉ còn " + free + " " + kind + " trong những ngày này.");
    }

    /** "1 ghế có đai, 1 đệm nâng", or null without any. */
    public static String label(int seats, int boosters) {
        if (seats + boosters == 0) return null;
        return Stream.of(seats > 0 ? seats + " ghế có đai" : null, boosters > 0 ? boosters + " đệm nâng" : null)
            .filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.joining(", "));
    }
    public static String label(Booking b) { return label(b.childSeats, b.boosterSeats); }

    /** What came back with the car, counted by Staff: never more than was given. */
    static void requireReturned(Booking b, Integer seats, Integer boosters) {
        if (label(b) == null) {
            if (seats != null || boosters != null) throw DomainException.bad("Đơn này không có ghế trẻ em.");
            return;
        }
        if (seats == null || boosters == null) throw DomainException.bad("Cần ghi số ghế trẻ em nhận lại.");
        if (seats < 0 || boosters < 0 || seats > b.childSeats || boosters > b.boosterSeats)
            throw DomainException.bad("Số ghế trẻ em nhận lại phải từ 0 đến số đã giao (" + label(b) + ").");
    }
}
