package com.carrental.modules.vehicle.service;

import com.carrental.exception.DomainException;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;

/** RENT-5: prices in VND of the surcharges at return for one vehicle category; null = that item is not charged. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SurchargeRates(Long fuelStepVnd, Long cleaningVnd, Long odorVnd) {
    static final long MAX = 10_000_000;

    /** A price list without any price is no price list. */
    public SurchargeRates orNull() { return fuelStepVnd == null && cleaningVnd == null && odorVnd == null ? null : this; }

    static SurchargeRates of(BigDecimal fuelStep, BigDecimal cleaning, BigDecimal odor) {
        return new SurchargeRates(price(fuelStep), price(cleaning), price(odor));
    }
    private static Long price(BigDecimal value) {
        if (value == null) return null;
        try {
            long amount = value.longValueExact();
            if (amount > 0 && amount <= MAX) return amount;
        } catch (ArithmeticException ignored) { /* reported below */ }
        throw DomainException.bad("Giá phụ phí phải là số tiền nguyên từ 1 đến 10.000.000 đ; để trống nếu không thu.");
    }
}
