package com.carrental.modules.booking.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;

/** PRICE-2: the public holidays by year, from rental/holidays.json. A year without a list has no holidays, never guessed ones. */
public final class HolidayCalendar {
    private HolidayCalendar() {}
    /** Admin is told about a missing year this long before its first day: the official notice comes out in autumn. */
    static final int WARN_DAYS = 90;

    public record Day(LocalDate date, String name) {}
    /** Holidays from today on, the years that have a list, and the years without one that are here or close. */
    public record View(List<Integer> years, List<Integer> missingYears, List<Day> days) {}

    private record Entry(String from, String to, String name) {}
    private record File(String note, Map<Integer, List<Entry>> years) {}
    private static final TreeSet<Integer> YEARS = new TreeSet<>();
    private static final TreeMap<LocalDate, String> DAYS = new TreeMap<>();
    static {
        try (var in = HolidayCalendar.class.getResourceAsStream("/rental/holidays.json")) {
            new ObjectMapper().readValue(in, File.class).years().forEach((year, entries) -> {
                YEARS.add(year);
                for (Entry e : entries)
                    LocalDate.parse(e.from()).datesUntil(LocalDate.parse(e.to()).plusDays(1)).forEach(day -> {
                        if (day.getYear() != year) throw new IllegalStateException("Holiday outside its year: " + day);
                        DAYS.put(day, e.name());
                    });
            });
        } catch (IOException e) { throw new IllegalStateException("rental/holidays.json", e); }
    }

    /** The holiday's name, or null. */
    public static String name(LocalDate day) { return DAYS.get(day); }

    public static View view(LocalDate today) {
        var missing = new TreeSet<Integer>();
        for (int year : new int[]{today.getYear(), today.plusDays(WARN_DAYS).getYear()}) if (!YEARS.contains(year)) missing.add(year);
        return new View(List.copyOf(YEARS), List.copyOf(missing), DAYS.tailMap(today, true).entrySet().stream().map(e -> new Day(e.getKey(), e.getValue())).toList());
    }
}
