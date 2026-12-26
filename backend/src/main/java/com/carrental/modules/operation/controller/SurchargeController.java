package com.carrental.modules.operation.controller;

import com.carrental.modules.operation.service.SurchargeWorkflow;
import com.carrental.modules.vehicle.service.VehicleCatalogService;
import com.carrental.security.Actor;
import java.math.BigDecimal;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** RENT-5, PRICE-1, PRICE-2: the price list, long-rental discounts and weekend/holiday percents per vehicle category, and the surcharges of a returned booking. */
@RestController
@RequestMapping("/api/v1")
public class SurchargeController {
    private final SurchargeWorkflow workflow; private final VehicleCatalogService catalog;
    public SurchargeController(SurchargeWorkflow workflow, VehicleCatalogService catalog) { this.workflow = workflow; this.catalog = catalog; }
    public record Prices(BigDecimal fuelStepVnd, BigDecimal cleaningVnd, BigDecimal odorVnd, String expectedRevision) {}

    @PutMapping("/admin/vehicle-categories/{id}/surcharges")
    public Object prices(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody Prices p) {
        return catalog.updateSurcharges(a, id, p.fuelStepVnd(), p.cleaningVnd(), p.odorVnd(), p.expectedRevision());
    }
    /** PRICE-1: percent off from 7, 14 and 30 days; blank = no discount. */
    public record Discounts(BigDecimal days7, BigDecimal days14, BigDecimal days30, String expectedRevision) {}
    @PutMapping("/admin/vehicle-categories/{id}/discounts")
    public Object discounts(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody Discounts d) {
        return catalog.updateDiscounts(a, id, d.days7(), d.days14(), d.days30(), d.expectedRevision());
    }
    /** PRICE-2: percent added on weekend days and holidays; blank = nothing added. */
    public record Days(BigDecimal weekend, BigDecimal holiday, String expectedRevision) {}
    @PutMapping("/admin/vehicle-categories/{id}/day-rates")
    public Object dayRates(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestBody Days d) {
        return catalog.updateDayRates(a, id, d.weekend(), d.holiday(), d.expectedRevision());
    }
    @PostMapping(value = "/bookings/{id}/surcharges", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Object add(@AuthenticationPrincipal Actor a, @PathVariable String id, @RequestParam(required = false) String kind,
                      @RequestParam(required = false) String note, @RequestParam(required = false) Long version, @RequestParam(required = false) MultipartFile photo) {
        return workflow.add(a, id, kind, note, version, photo);
    }
    @GetMapping("/bookings/{id}/surcharges/{itemId}/photo")
    public ResponseEntity<byte[]> photo(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String itemId) {
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).cacheControl(CacheControl.noStore().cachePrivate()).body(workflow.photo(a, id, itemId));
    }
    @PostMapping("/bookings/{id}/surcharges/{itemId}/answer")
    public Object answer(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String itemId, @RequestBody SurchargeWorkflow.Answer input) {
        return workflow.answer(a, id, itemId, input);
    }
    @PostMapping("/bookings/{id}/surcharges/{itemId}/decision")
    public Object decide(@AuthenticationPrincipal Actor a, @PathVariable String id, @PathVariable String itemId, @RequestBody SurchargeWorkflow.Decision input) {
        return workflow.decide(a, id, itemId, input);
    }
}
