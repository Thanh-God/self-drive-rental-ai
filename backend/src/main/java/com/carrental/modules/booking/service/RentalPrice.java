package com.carrental.modules.booking.service;

import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.vehicle.service.DayRates;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * The one place the rent is calculated: every day costs the daily price, weekend days and holidays a percent more (PRICE-2, the higher
 * percent when both apply), then the long-rental discount is taken off the sum (PRICE-1). Paid days run from the pickup day to the day
 * before the return day. Late days, workshop days and a changed car use the plain daily price and do not come here.
 */
public record RentalPrice(long dailyPrice, int days, List<Raised> raised, int discountPercent) {
    /** A paid day that costs more; holiday is its name, null for a weekend day. */
    public record Raised(LocalDate date, int percent, String holiday) {}
    /** Days with the same price, as quotes, contracts and invoices list them. */
    public record Group(String label, int days, long dailyPrice, long amount) {}
    /** The percents kept with the booking and the groups of its days. surcharge is what the raised days add before the discount. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record View(DayRates rates, long surcharge, List<Group> groups) {}

    public static RentalPrice of(long dailyPrice, LocalDate pickup, int days, DayRates rates, int discountPercent) {
        return new RentalPrice(dailyPrice, days, raised(pickup, days, rates), discountPercent);
    }
    /** The price a booking has now, from what is stored with it. */
    public static RentalPrice of(Booking b) { return new RentalPrice(b.dailyPrice, b.rentalDays, read(b.raisedDays), b.discountPercent); }
    public static DayRates rates(Booking b) { return new DayRates(b.weekendPercent, b.holidayPercent).orNull(); }

    private static List<Raised> raised(LocalDate first, int days, DayRates rates) {
        var result = new ArrayList<Raised>();
        if (rates == null) return result;
        for (LocalDate day = first; day.isBefore(first.plusDays(days)); day = day.plusDays(1)) {
            String holiday = HolidayCalendar.name(day);
            boolean weekendDay = day.getDayOfWeek() == DayOfWeek.SATURDAY || day.getDayOfWeek() == DayOfWeek.SUNDAY;
            int onHoliday = holiday == null || rates.holiday() == null ? 0 : rates.holiday();
            int onWeekend = weekendDay && rates.weekend() != null ? rates.weekend() : 0;
            if (onHoliday > 0 && onHoliday >= onWeekend) result.add(new Raised(day, onHoliday, holiday));
            else if (onWeekend > 0) result.add(new Raised(day, onWeekend, null));
        }
        return result;
    }

    private long raisedPrice(int percent) { return Math.addExact(dailyPrice, Math.multiplyExact(dailyPrice, percent) / 100); }
    public long surcharge() { return raised.stream().mapToLong(day -> raisedPrice(day.percent()) - dailyPrice).reduce(0, Math::addExact); }
    /** Rent before the long-rental discount. */
    public long full() { return Math.addExact(Math.multiplyExact(dailyPrice, days), surcharge()); }
    /** The discount is rounded down to a whole dong. */
    public long rent() { return full() - Math.multiplyExact(full(), discountPercent) / 100; }

    public List<Group> groups() {
        var result = new ArrayList<Group>();
        if (days > raised.size()) result.add(group("Ngày thường", days - raised.size(), dailyPrice));
        raised.stream().collect(Collectors.groupingBy(day -> (day.holiday() == null ? "Cuối tuần" : "Ngày lễ") + " +" + day.percent() + "%", java.util.TreeMap::new, Collectors.toList()))
            .forEach((label, list) -> result.add(group(label + (list.getFirst().holiday() == null ? "" : " (" + list.stream().map(Raised::holiday).distinct().collect(Collectors.joining(", ")) + ")"),
                list.size(), raisedPrice(list.getFirst().percent()))));
        return result;
    }
    private static Group group(String label, int days, long price) { return new Group(label, days, price, Math.multiplyExact(price, days)); }

    /** Null when neither percents nor raised days exist, so such prices look exactly as before. */
    public View view(DayRates rates) { return rates == null && raised.isEmpty() ? null : new View(rates, surcharge(), groups()); }
    public static View viewOf(Booking b) { return of(b).view(rates(b)); }

    /** The form kept with a booking: "2027-02-04=20=Tết Nguyên đán;2027-02-13=10="; null without raised days. */
    public String save() {
        return raised.isEmpty() ? null : raised.stream().map(day -> day.date() + "=" + day.percent() + "=" + (day.holiday() == null ? "" : day.holiday())).collect(Collectors.joining(";"));
    }
    static List<Raised> read(String saved) {
        if (saved == null || saved.isEmpty()) return List.of();
        return java.util.Arrays.stream(saved.split(";")).map(item -> item.split("=", -1))
            .map(part -> new Raised(LocalDate.parse(part[0]), Integer.parseInt(part[1]), part[2].isEmpty() ? null : part[2])).toList();
    }
    /** Raised days of a booking after its extension. */
    static String join(String first, String next) { return first == null ? next : next == null ? first : first + ";" + next; }
}
