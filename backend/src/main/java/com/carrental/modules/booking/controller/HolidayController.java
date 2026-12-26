package com.carrental.modules.booking.controller;

import com.carrental.modules.booking.service.HolidayCalendar;
import com.carrental.modules.booking.service.RentalTerms;
import java.time.Clock;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** PRICE-2: public holidays used for prices; pages use them to estimate before a quote and Admin sees which year has no list. */
@RestController
public class HolidayController {
    private final Clock clock;
    public HolidayController(Clock clock) { this.clock = clock; }
    @GetMapping("/api/v1/vehicles/holidays")
    public HolidayCalendar.View holidays() { return HolidayCalendar.view(clock.instant().atZone(RentalTerms.VIETNAM).toLocalDate()); }
}
