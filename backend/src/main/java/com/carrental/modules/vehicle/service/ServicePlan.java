package com.carrental.modules.vehicle.service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/** MAINT-1: when a car is due for its periodic service, by distance or by months, whichever comes first. */
public record ServicePlan(int everyKm, int everyMonths, Long lastKm, LocalDate lastOn) {
    public static final int WARN_KM = 500, WARN_DAYS = 14;
    /** One line of the car's history. {@code kind}: DONE (serviced) or SET (Admin entered or corrected the plan). */
    public record Entry(Instant at, String actorId, String actorName, String kind, int everyKm, int everyMonths, Long km, LocalDate on) {}
    /** {@code state}: MISSING, OVERDUE (past either limit), DUE_SOON (500 km or 14 days left) or OK. */
    public record Due(String state, Long dueKm, LocalDate dueOn, Long kmLeft, Long daysLeft) {}

    public Due due(Long currentKm, LocalDate today) {
        if (lastKm == null || lastOn == null) return new Due("MISSING", null, null, null, null);
        long dueKm = lastKm + everyKm, kmLeft = dueKm - known(currentKm);
        LocalDate dueOn = lastOn.plusMonths(everyMonths);
        long daysLeft = ChronoUnit.DAYS.between(today, dueOn);
        String state = kmLeft < 0 || daysLeft < 0 ? "OVERDUE" : kmLeft <= WARN_KM || daysLeft <= WARN_DAYS ? "DUE_SOON" : "OK";
        return new Due(state, dueKm, dueOn, kmLeft, daysLeft);
    }
    /** The highest reading known: the last handover record, or the last service when the car was serviced after it. */
    public long known(Long currentKm) { return Math.max(currentKm == null ? 0 : currentKm, lastKm == null ? 0 : lastKm); }
}
