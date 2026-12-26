package com.carrental.modules.vehicle.service;

import com.carrental.exception.DomainException;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;

/** PRICE-2: percent added to the daily price on Saturdays and Sundays, and on public holidays, for one vehicle category; null = nothing added. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record DayRates(Integer weekend, Integer holiday) {
    static final int MAX = 100;

    public DayRates orNull() { return weekend == null && holiday == null ? null : this; }

    static DayRates of(BigDecimal weekend, BigDecimal holiday) { return new DayRates(whole(weekend), whole(holiday)); }
    private static Integer whole(BigDecimal value) {
        if (value == null) return null;
        try {
            int percent = value.intValueExact();
            if (percent > 0 && percent <= MAX) return percent;
        } catch (ArithmeticException ignored) { /* reported below */ }
        throw DomainException.bad("Mức cộng phải là số nguyên từ 1 đến " + MAX + " phần trăm; để trống nếu không cộng.");
    }
}
