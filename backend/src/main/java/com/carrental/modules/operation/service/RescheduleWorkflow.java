package com.carrental.modules.operation.service;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.RescheduleService;
import com.carrental.modules.contract.service.ContractService;
import com.carrental.security.Actor;
import java.time.LocalDate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** RENT-4: moving the dates and reissuing the contract happen in one transaction, or not at all. */
@Service
public class RescheduleWorkflow {
    private final RescheduleService reschedules;
    private final BookingService bookings;
    private final ContractService contracts;

    public RescheduleWorkflow(RescheduleService reschedules, BookingService bookings, ContractService contracts) {
        this.reschedules = reschedules; this.bookings = bookings; this.contracts = contracts;
    }

    @Transactional
    public RescheduleService.Quote quote(Actor customer, String id, LocalDate pickup, LocalDate returned) { return reschedules.quote(customer, id, pickup, returned); }

    // Locks are taken before the booking is read; read committed so the reads after each wait see the other transaction's commit.
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View apply(Actor customer, String id, RescheduleService.Request input) {
        var applied = reschedules.apply(customer, id, input);
        var view = bookings.view(applied.booking());
        contracts.reschedule(view, "Theo yêu cầu của Bên thuê, " + applied.clause()
            + ". Tiền thuê tính lại theo giá ngày, mức cộng cuối tuần, ngày lễ (nếu có) và mức giảm thuê dài ngày đã chốt lúc đặt; tiền cọc, xe, chi nhánh và các điều khoản khác giữ nguyên.", applied.agreedAt());
        return view;
    }
}
