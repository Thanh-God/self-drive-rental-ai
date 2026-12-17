package com.carrental.modules.ai.itinerary.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;

public record ItineraryPreviewRequest(
    @NotNull LocalDate tripDate,
    @NotBlank String startTime,
    @NotBlank String endTime,
    @NotBlank String startLocationId,
    String preferredCategoryId,
    String startBranchId,
    boolean returnToBranch,
    /** ITIN-Q-2: optional 60-minute lunch break starting between 11:00 and 13:30; off by default, preview only. */
    boolean lunchBreak
) {
    public ItineraryPreviewRequest(LocalDate tripDate, String startTime, String endTime,
            String startLocationId, String preferredCategoryId) {
        this(tripDate, startTime, endTime, startLocationId, preferredCategoryId, null, false, false);
    }

    public ItineraryPreviewRequest(LocalDate tripDate, String startTime, String endTime, String startLocationId,
            String preferredCategoryId, String startBranchId, boolean returnToBranch) {
        this(tripDate, startTime, endTime, startLocationId, preferredCategoryId, startBranchId, returnToBranch, false);
    }

    public LocalTime parsedStartTime() {
        return parseTime(startTime, "Giờ bắt đầu");
    }

    public LocalTime parsedEndTime() {
        return parseTime(endTime, "Giờ kết thúc");
    }

    private static LocalTime parseTime(String val, String label) {
        if (val == null || !val.matches("^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")) {
            throw com.carrental.exception.DomainException.bad(label + " phải có định dạng HH:mm.");
        }
        try {
            return LocalTime.parse(val);
        } catch (DateTimeParseException e) {
            throw com.carrental.exception.DomainException.bad(label + " không hợp lệ.");
        }
    }
}
