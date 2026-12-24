package com.carrental.modules.operation.controller;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.ExtensionService;
import com.carrental.modules.operation.service.ExtensionWorkflow;
import com.carrental.security.Actor;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** NV8: the customer asks to keep the car longer; Staff of the return branch approves and records the money. */
@RestController
@RequestMapping("/api/v1/bookings/{id}/extension")
public class ExtensionController {
    private final ExtensionWorkflow workflow;

    public ExtensionController(ExtensionWorkflow workflow) { this.workflow = workflow; }

    public record Step(long version) {}
    public record Rejection(long version, String reason) {}

    @GetMapping("/quote")
    public ExtensionService.Quote quote(@AuthenticationPrincipal Actor a, @PathVariable String id,
                                        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate returnDate) {
        return workflow.quote(a, id, returnDate);
    }

    @PostMapping
    public BookingService.View request(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody ExtensionService.Request body) {
        return workflow.request(a, id, body);
    }

    @PostMapping("/{requestId}/withdraw")
    public BookingService.View withdraw(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String requestId, @RequestBody Step body) {
        return workflow.withdraw(a, id, requestId, body.version());
    }

    @PostMapping("/{requestId}/approve")
    public BookingService.View approve(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String requestId, @RequestBody Step body) {
        return workflow.approve(a, id, requestId, body.version());
    }

    @PostMapping("/{requestId}/reject")
    public BookingService.View reject(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String requestId, @RequestBody Rejection body) {
        return workflow.reject(a, id, requestId, body.version(), body.reason());
    }

    @PostMapping("/{requestId}/payment")
    public BookingService.View pay(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String requestId, @RequestBody ExtensionService.Payment body) {
        return workflow.pay(a, id, requestId, body);
    }
}
