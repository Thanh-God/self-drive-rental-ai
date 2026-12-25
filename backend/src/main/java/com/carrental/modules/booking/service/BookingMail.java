package com.carrental.modules.booking.service;

import com.carrental.common.mail.TextEmailSender;
import com.carrental.modules.booking.entity.Booking;
import com.carrental.modules.booking.repository.BookingRepository;
import com.carrental.modules.user.service.AccountService;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * RENT-2: looks at recently changed and soon due bookings and sends what {@link BookingMailPolicy} asks for. Runs beside the
 * business steps, so a mail problem can never undo or delay one. A try is written down before the mail leaves: a second
 * sender finds it taken, and only a crash between sending and noting it can repeat a mail.
 */
@Service
public class BookingMail {
    private static final Logger LOGGER = LoggerFactory.getLogger(BookingMail.class);
    private final BookingRepository repo;
    private final AccountService accounts;
    private final RentalBalanceService balances;
    private final JdbcTemplate jdbc;
    private final TextEmailSender sender;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final boolean enabled, contractAcceptance;
    private final String site;

    public BookingMail(BookingRepository repo, AccountService accounts, RentalBalanceService balances, JdbcTemplate jdbc, TextEmailSender sender,
                       Clock clock, PlatformTransactionManager transactions, @Value("${app.booking-mail-enabled:false}") boolean enabled,
                       @Value("${app.contract-acceptance-enabled:true}") boolean contractAcceptance, @Value("${app.cors-origin}") String site) {
        this.repo = repo; this.accounts = accounts; this.balances = balances; this.jdbc = jdbc; this.sender = sender; this.clock = clock;
        this.tx = new TransactionTemplate(transactions); this.enabled = enabled; this.contractAcceptance = contractAcceptance; this.site = site;
    }

    @Scheduled(fixedDelayString = "${app.booking-mail-ms:30000}", initialDelayString = "${app.booking-mail-ms:30000}")
    public void run() {
        if (!enabled) return;
        Instant now = clock.instant();
        for (String id : candidates(now)) {
            try { send(id, now); }
            catch (RuntimeException failure) { LOGGER.warn("Booking mails could not be prepared for one booking; it is looked at again on the next run", failure); }
        }
    }

    private LinkedHashSet<String> candidates(Instant now) {
        Timestamp since = Timestamp.from(now.minus(BookingMailPolicy.NEWS));
        var ids = new LinkedHashSet<>(jdbc.queryForList("select distinct booking_id from booking_status_history where occurred_at>=?", String.class, since));
        ids.addAll(jdbc.queryForList("select distinct booking_id from payment_events where created_at>=?", String.class, since));
        ids.addAll(repo.findMailDueByDate(now, now.plus(Duration.ofDays(2)), now.minus(Duration.ofDays(120))));
        return ids;
    }

    private void send(String id, Instant now) {
        Booking b = repo.findById(id).orElse(null);
        if (b == null || b.mailLog == null) return;
        var account = accounts.require(b.userId);
        // Only an address its owner proved, never one merely typed in.
        if (account.emailVerifiedAt == null || !"ACTIVE".equals(account.status)) return;
        for (var mail : BookingMailPolicy.due(b, facts(b), now)) {
            if (!note(id, log -> BookingMailPolicy.claim(log, mail.key(), now))) continue;
            try { sender.send(account.email, mail.subject(), mail.body()); }
            catch (RuntimeException failure) { LOGGER.warn("A booking mail was not delivered; tried at most {} times", BookingMailPolicy.MAX_TRIES); continue; }
            note(id, log -> BookingMailPolicy.sent(log, mail.key(), clock.instant()));
        }
    }

    /** Rewrites the log under the row lock; false when the change says there is nothing to do. */
    private boolean note(String id, UnaryOperator<Map<String, Object>> change) {
        return Boolean.TRUE.equals(tx.execute(status -> {
            var next = change.apply(VehicleSwapPolicy.read(jdbc.queryForObject("select mail_log from bookings where id=? for update", String.class, id)));
            return next != null && jdbc.update("update bookings set mail_log=? where id=?", VehicleSwapPolicy.write(next), id) == 1;
        }));
    }

    private BookingMailPolicy.Facts facts(Booking b) {
        var refunds = jdbc.query("select r.id,r.amount,r.status,(select max(e.created_at) from payment_events e where e.payment_id=r.payment_id"
                + " and e.kind in ('REFUND_SUCCEEDED','REFUND_RECONCILED')) as done from payment_refunds r where r.booking_id=? order by r.created_at,r.id",
            (r, n) -> new BookingMailPolicy.Refund(r.getString("id"), r.getLong("amount"), r.getString("status"), instant(r.getTimestamp("done"))), b.id);
        var rent = balances.summary(b, false);
        var rentRefund = balances.refund(b);
        boolean waiting = contractAcceptance && jdbc.queryForObject("select count(*) from contracts where booking_id=? and accepted_at is null", Long.class, b.id) > 0;
        return new BookingMailPolicy.Facts(changed(b.id, List.of("CONFIRMED")), changed(b.id, List.of("CANCELLED", "REJECTED")), refunds,
            rent == null || !"DUE".equals(rent.status()) ? null : rent.dueAmount(), waiting,
            rentRefund == null || rentRefund.refundedAt() == null ? null : rentRefund.amount(), rentRefund == null ? null : rentRefund.refundedAt(),
            site + "/user/bookings/" + b.id);
    }

    /** When the booking entered one of these states; later notes on the same state do not count. */
    private Instant changed(String id, List<String> states) {
        return jdbc.query("select previous_status,next_status,occurred_at from booking_status_history where booking_id=? order by occurred_at",
                (r, n) -> states.contains(r.getString(2)) && !r.getString(2).equals(r.getString(1)) ? instant(r.getTimestamp(3)) : null, id)
            .stream().filter(java.util.Objects::nonNull).reduce((first, last) -> last).orElse(null);
    }

    private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }
}
