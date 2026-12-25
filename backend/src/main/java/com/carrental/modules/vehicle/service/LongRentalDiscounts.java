package com.carrental.modules.vehicle.service;

import com.carrental.exception.DomainException;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;

/** PRICE-1: percent off the rent from 7, 14 and 30 rental days for one vehicle category; null = no discount from that many days. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record LongRentalDiscounts(Integer days7, Integer days14, Integer days30) {
    static final int MAX = 50;

    /** A list without any percent is no list. */
    public LongRentalDiscounts orNull() { return days7 == null && days14 == null && days30 == null ? null : this; }

    /** The percent of the longest step reached; 0 when none is. */
    public int percent(int days) {
        if (days >= 30 && days30 != null) return days30;
        if (days >= 14 && days14 != null) return days14;
        return days >= 7 && days7 != null ? days7 : 0;
    }
    public static int percent(LongRentalDiscounts list, int days) { return list == null ? 0 : list.percent(days); }

    static LongRentalDiscounts of(BigDecimal days7, BigDecimal days14, BigDecimal days30) {
        var list = new LongRentalDiscounts(whole(days7), whole(days14), whole(days30));
        int last = 0;
        for (Integer step : new Integer[]{list.days7, list.days14, list.days30}) {
            if (step == null) continue;
            if (step < last) throw DomainException.bad("Thuê dài hơn không được giảm ít hơn: mức sau phải bằng hoặc cao hơn mức trước.");
            last = step;
        }
        return list;
    }
    private static Integer whole(BigDecimal value) {
        if (value == null) return null;
        try {
            int percent = value.intValueExact();
            if (percent > 0 && percent <= MAX) return percent;
        } catch (ArithmeticException ignored) { /* reported below */ }
        throw DomainException.bad("Mức giảm phải là số nguyên từ 1 đến " + MAX + " phần trăm; để trống nếu không giảm.");
    }

    /** The form kept with a booking: "5,10,15", an empty place for a missing step. */
    public static String save(LongRentalDiscounts list) {
        return list == null ? null : text(list.days7) + "," + text(list.days14) + "," + text(list.days30);
    }
    public static LongRentalDiscounts read(String saved) {
        if (saved == null) return null;
        String[] parts = saved.split(",", -1);
        return new LongRentalDiscounts(number(parts[0]), number(parts[1]), number(parts[2])).orNull();
    }
    private static String text(Integer value) { return value == null ? "" : value.toString(); }
    private static Integer number(String value) { return value.isEmpty() ? null : Integer.valueOf(value); }
}
