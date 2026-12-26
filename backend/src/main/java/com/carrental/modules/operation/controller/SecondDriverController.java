package com.carrental.modules.operation.controller;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.SecondDriverService;
import com.carrental.modules.operation.service.SecondDriverWorkflow;
import com.carrental.modules.user.controller.LicensePhotoController;
import com.carrental.security.Actor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** DRIVER-1: the customer declares a second driver, Staff of the pickup branch reviews; both may remove them before handover. */
@RestController
@RequestMapping("/api/v1/bookings/{id}/second-driver")
public class SecondDriverController {
    private final SecondDriverWorkflow workflow;
    public SecondDriverController(SecondDriverWorkflow workflow) { this.workflow = workflow; }

    public record Review(long version, boolean approve, String reason) {}
    public record Removal(long version, String reason) {}

    @PutMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public BookingService.View declare(@AuthenticationPrincipal Actor a, @PathVariable String id, @ModelAttribute SecondDriverService.Form form,
                                       @RequestPart MultipartFile front, @RequestPart MultipartFile back) {
        return workflow.declare(a, id, form, front, back);
    }
    @PostMapping("/review")
    public BookingService.View review(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody Review r) {
        return workflow.review(a, id, r.version(), r.approve(), r.reason());
    }
    @PostMapping("/removal")
    public BookingService.View remove(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody Removal r) {
        return workflow.remove(a, id, r.version(), r.reason());
    }
    @GetMapping("/license/{side}")
    public ResponseEntity<byte[]> photo(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String side) {
        return LicensePhotoController.privateImage(workflow.photo(a, id, side));
    }
}
