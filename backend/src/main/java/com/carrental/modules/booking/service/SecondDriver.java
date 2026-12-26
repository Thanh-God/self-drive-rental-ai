package com.carrental.modules.booking.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.user.service.LicensePolicy;
import com.carrental.modules.vehicle.entity.Vehicle;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.time.LocalDate;

/** DRIVER-1 (user decision 26/12/2026): the one other person who may drive. No account; the customer stays responsible. Photos are private files of this booking. */
public record SecondDriver(String fullName, String licenseNumber, String scheme, String licenseClass, LocalDate expiresOn, boolean automaticOnly,
                           String status, String reason, Instant consentAt, String reviewedBy, Instant reviewedAt, String frontPhoto, String backPhoto) {
    public static final String PENDING = "PENDING", APPROVED = "APPROVED", NEEDS_CHANGES = "NEEDS_CHANGES";
    private static final ObjectMapper JSON = JsonMapper.builder().findAndAddModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS).build();

    /** What the booking page shows: neither the file names nor who reviewed them. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record View(String fullName, String licenseNumber, String scheme, String licenseClass, LocalDate expiresOn, boolean automaticOnly, String status, String reason) {
        public boolean approved() { return APPROVED.equals(status); }
    }

    public static SecondDriver of(Booking b) {
        if (b.secondDriver == null) return null;
        try { return JSON.readValue(b.secondDriver, SecondDriver.class); }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    public static View view(Booking b) {
        var d = of(b);
        return d == null ? null : new View(d.fullName, d.licenseNumber, d.scheme, d.licenseClass, d.expiresOn, d.automaticOnly, d.status, d.reason);
    }
    String write() {
        try { return JSON.writeValueAsString(this); }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    SecondDriver reviewed(boolean approve, String why, String staff, Instant at) {
        return new SecondDriver(fullName, licenseNumber, scheme, licenseClass, expiresOn, automaticOnly, approve ? APPROVED : NEEDS_CHANGES, why, consentAt, staff, at, frontPhoto, backPhoto);
    }

    /** Null when the licence suits this car until then, or when there is no second driver. */
    static String problem(Booking b, Vehicle v, Instant through) {
        var d = of(b);
        if (d == null || LicensePolicy.compatible(d.scheme, d.licenseClass, d.automaticOnly, v.transmission, v.seats, d.expiresOn, through)) return null;
        return "GPLX của người lái thứ hai (" + d.fullName + ") không phù hợp xe hoặc không còn hiệu lực đến hết ngày trả."
            + ("IN_PROGRESS".equals(b.status) ? "" : " Bỏ người này khỏi đơn rồi thử lại.");
    }
    static void requireFits(Booking b, Vehicle v, Instant through) {
        String problem = problem(b, v, through);
        if (problem != null) throw DomainException.bad(problem);
    }
    /** At handover: reviewed photos and a licence that lasts. Staff checks the person and the original card with the checklist. */
    static void requireReady(Booking b, Vehicle v) {
        var d = of(b);
        if (d == null) return;
        if (!APPROVED.equals(d.status)) throw DomainException.conflict("Ảnh GPLX của người lái thứ hai chưa được duyệt. Duyệt ảnh hoặc bỏ người này khỏi đơn trước khi giao xe.");
        requireFits(b, v, b.endAt);
    }
}
