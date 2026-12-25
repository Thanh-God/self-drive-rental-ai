package com.carrental.modules.operation.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.booking.service.BookingService;
import com.carrental.modules.booking.service.ReturnPolicy;
import com.carrental.modules.booking.service.ReturnSettlementService;
import com.carrental.modules.booking.service.SurchargePolicy;
import com.carrental.modules.branch.service.BranchService;
import com.carrental.security.Actor;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.function.BiFunction;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** RENT-5: who may add, answer and decide the surcharges of a returned booking, one change at a time. */
@Service
public class SurchargeWorkflow {
    public record Answer(Boolean agreed, String note, Long version) {}
    public record Decision(BigDecimal amountVnd, String reason, Long version) {}
    private final BookingService bookings; private final BranchService branches; private final ReturnSettlementService settlements;
    private final ConditionPhotoStore store; private final Clock clock; private final TransactionTemplate transaction;

    public SurchargeWorkflow(BookingService bookings, BranchService branches, ReturnSettlementService settlements, ConditionPhotoStore store,
                             Clock clock, PlatformTransactionManager transactions) {
        this.bookings = bookings; this.branches = branches; this.settlements = settlements; this.store = store; this.clock = clock;
        transaction = new TransactionTemplate(transactions);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED); // like the other money changes of a returned booking
    }

    /** Staff of the return branch charge cleaning or odour; the photo is required. */
    public BookingService.View add(Actor actor, String id, String kind, String note, Long version, MultipartFile photo) {
        actor.require("STAFF");
        branches.requireStaff(actor, bookings.require(actor, id).returnBranchId); // before any file is written
        String key = store.write(store.normalize(photo, "làm căn cứ"));
        try {
            return change(id, version, (b, assessment) -> {
                branches.requireStaff(actor, b.returnBranchId);
                var terms = b.returnPolicySnapshot == null ? null : bookings.view(b).returnPolicy().terms();
                return SurchargePolicy.inspected(assessment, terms == null ? null : terms.surcharges(), kind, note, key, actor.id(), clock.instant());
            });
        } catch (RuntimeException e) { store.discard(key); throw e; }
    }

    public BookingService.View answer(Actor actor, String id, String itemId, Answer input) {
        actor.require("USER");
        return change(id, input.version(), (b, assessment) -> {
            if (!actor.id().equals(b.userId)) throw DomainException.missing();
            return SurchargePolicy.answer(assessment, itemId, input.agreed(), input.note(), clock.instant());
        });
    }

    public BookingService.View decide(Actor actor, String id, String itemId, Decision input) {
        actor.require("ADMIN");
        return change(id, input.version(), (b, assessment) -> {
            var next = SurchargePolicy.decide(assessment, itemId, input.amountVnd(), input.reason(), actor.id(), clock.instant());
            var ledger = settlements.summary(id, assessment);
            if (next.approvedAmount() < Math.addExact(ledger.receivedAmount(), ledger.waivedAmount()))
                throw DomainException.conflict("Số tiền còn lại thấp hơn khoản đã ghi nhận. Đảo ghi nhận thu hoặc miễn/giảm trước rồi quyết định lại.");
            return next;
        });
    }

    public byte[] photo(Actor actor, String id, String itemId) {
        var item = SurchargePolicy.find(bookings.returnAssessment(bookings.require(actor, id)), itemId);
        if (item == null || item.surcharge().photo() == null) throw DomainException.missing();
        return store.read(item.surcharge().photo());
    }

    private BookingService.View change(String id, Long version, BiFunction<Booking, ReturnPolicy.Assessment, ReturnPolicy.Assessment> next) {
        if (version == null) throw DomainException.bad("Thiếu phiên bản đơn.");
        return transaction.execute(status -> {
            var b = bookings.lockDepositBooking(id);
            return bookings.changeReturnAssessment(b, version, assessment -> next.apply(b, assessment));
        });
    }
}
