package com.carrental.modules.operation.controller;

import com.carrental.modules.operation.service.ServiceReminderService;
import com.carrental.security.Actor;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** MAINT-1: periodic service reminders. Separate from maintenance status, which takes a car out of use. */
@RestController
@RequestMapping("/api/v1")
public class ServiceReminderController {
    private final ServiceReminderService service;
    public ServiceReminderController(ServiceReminderService service) { this.service = service; }

    @GetMapping("/vehicles/service-schedule")
    public List<ServiceReminderService.Row> schedule(@AuthenticationPrincipal Actor actor) { return service.schedule(actor); }

    @PutMapping("/admin/vehicles/{id}/service-plan")
    public ServiceReminderService.Row plan(@AuthenticationPrincipal Actor actor, @PathVariable String id, @RequestBody ServiceReminderService.PlanInput input) {
        return service.plan(actor, id, input);
    }

    @PostMapping("/vehicles/{id}/service-records")
    public ServiceReminderService.Row done(@AuthenticationPrincipal Actor actor, @PathVariable String id, @RequestBody ServiceReminderService.DoneInput input) {
        return service.done(actor, id, input);
    }
}
