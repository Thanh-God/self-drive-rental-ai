package com.carrental.modules.operation.service;

import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.ExtensionService;
import com.carrental.modules.contract.service.ContractService;
import com.carrental.modules.contract.service.ContractTerms;
import com.carrental.security.Actor;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** NV8: recording the money, moving the return day and reissuing the contract happen in one transaction, or not at all. */
@Service
public class ExtensionWorkflow {
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private final ExtensionService extensions;
    private final BookingService bookings;
    private final ContractService contracts;

    public ExtensionWorkflow(ExtensionService extensions, BookingService bookings, ContractService contracts) {
        this.extensions = extensions; this.bookings = bookings; this.contracts = contracts;
    }

    @Transactional
    public ExtensionService.Quote quote(Actor customer, String id, LocalDate returnDate) { return extensions.quote(customer, id, returnDate); }

    // Locks are taken before the booking is read; read committed so the reads after each wait see the other transaction's commit.
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View request(Actor customer, String id, ExtensionService.Request input) { return extensions.request(customer, id, input); }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View withdraw(Actor customer, String id, String requestId, long version) { return extensions.withdraw(customer, id, requestId, version); }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View approve(Actor staff, String id, String requestId, long version) { return extensions.approve(staff, id, requestId, version); }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View reject(Actor staff, String id, String requestId, long version, String reason) { return extensions.reject(staff, id, requestId, version, reason); }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public BookingService.View pay(Actor staff, String id, String requestId, ExtensionService.Payment input) {
        var applied = extensions.pay(staff, id, requestId, input);
        var view = bookings.view(applied.booking());
        contracts.extend(view, "Theo yêu cầu của Bên thuê, ngày trả đổi từ " + DAY.format(applied.from()) + " sang " + DAY.format(applied.to())
            + ": thêm " + applied.extraDays() + " ngày theo giá ngày đã chốt" + (applied.booking().weekendPercent != null || applied.booking().holidayPercent != null ? ", mức cộng cuối tuần, ngày lễ của đơn" : "") + (applied.booking().discountPercent > 0 ? ", giảm " + applied.booking().discountPercent + "% thuê dài ngày, " : ", ") + ContractTerms.vnd(applied.amount())
            + " đã được chi nhánh trả ghi nhận. Chi nhánh trả và các điều khoản khác giữ nguyên.", applied.agreedAt());
        return view;
    }
}
