package com.carrental.modules.operation.controller;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.RescheduleService;
import com.carrental.modules.operation.service.RescheduleWorkflow;
import com.carrental.security.Actor;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** RENT-4: the customer moves the dates of a confirmed booking before pickup. */
@RestController
@RequestMapping("/api/v1/bookings/{id}/reschedule")
public class RescheduleController {
    private final RescheduleWorkflow workflow;

    public RescheduleController(RescheduleWorkflow workflow) { this.workflow = workflow; }

    @GetMapping("/quote")
    public RescheduleService.Quote quote(@AuthenticationPrincipal Actor a, @PathVariable String id,
                                         @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate pickupDate,
                                         @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate returnDate) {
        return workflow.quote(a, id, pickupDate, returnDate);
    }

    @PostMapping
    public BookingService.View apply(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody RescheduleService.Request body) {
        return workflow.apply(a, id, body);
    }
}
