package com.carrental.modules.auth.service;

import com.carrental.exception.DomainException;
import com.carrental.modules.user.entity.Account;
import com.carrental.modules.user.repository.AccountRepository;
import com.carrental.modules.user.service.AccountService;
import com.carrental.security.PasswordPolicy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * RENT-1: a customer who forgot the password proves the email with a six-digit code and sets a new one.
 * Callers never learn whether an email has an account: a request always looks the same and the mail leaves after the reply.
 */
@Service
public class PasswordResetService {
    static final Duration CODE_TTL = Duration.ofMinutes(10);
    static final Duration RESEND_COOLDOWN = Duration.ofSeconds(60);
    static final int MAX_ATTEMPTS = 5;
    private static final String REJECTED = "Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc yêu cầu mã mới.";
    private static final byte[] DOMAIN = "kdrive-password-reset-v1:".getBytes(StandardCharsets.UTF_8);
    private static final Logger LOGGER = LoggerFactory.getLogger(PasswordResetService.class);
    private final AccountRepository repo;
    private final AccountService accounts;
    private final EmailOtpSender sender;
    private final Clock clock;
    private final byte[] secret;
    private final TransactionTemplate transaction;
    private final SecureRandom random = new SecureRandom();

    public PasswordResetService(AccountRepository repo, AccountService accounts, EmailOtpSender sender, Clock clock,
            PlatformTransactionManager transactions, @Value("${app.email-otp-secret:}") String secret) {
        this.repo = repo;
        this.accounts = accounts;
        this.sender = sender;
        this.clock = clock;
        this.secret = secret.getBytes(StandardCharsets.UTF_8); // length is enforced by EmailVerificationService at startup
        this.transaction = new TransactionTemplate(transactions);
    }

    /** Sends a code when the email belongs to an active customer; does nothing, silently, in every other case. */
    public void request(String email) {
        String address = normalize(email);
        String code = transaction.execute(status -> repo.lockByEmail(address).filter(PasswordResetService::eligible).map(this::issue).orElse(null));
        if (code == null) return;
        // Off the request thread: waiting for the mail server would tell existing emails apart by response time.
        Thread.startVirtualThread(() -> {
            try {
                sender.sendPasswordReset(address, code);
            } catch (RuntimeException error) {
                LOGGER.warn("Password reset mail was not delivered; the customer can ask for another code after the wait.");
            }
        });
    }

    @Transactional(noRollbackFor = DomainException.class)
    public void reset(String email, String code, String password) {
        PasswordPolicy.validate(password); // before the code, so a weak password does not use up an attempt
        Account account = repo.lockByEmail(normalize(email)).filter(PasswordResetService::eligible).orElseThrow(PasswordResetService::rejected);
        if (account.passwordResetHash == null || !account.passwordResetExpiresAt.isAfter(clock.instant())) {
            account.clearPasswordReset();
            throw rejected();
        }
        if (!MessageDigest.isEqual(account.passwordResetHash.getBytes(StandardCharsets.US_ASCII), hash(account, code).getBytes(StandardCharsets.US_ASCII))) {
            if (++account.passwordResetAttempts >= MAX_ATTEMPTS) account.clearPasswordReset();
            throw rejected();
        }
        accounts.setPassword(account, password);
    }

    /** Null while the previous code is too recent; that code keeps working. */
    private String issue(Account account) {
        Instant now = clock.instant();
        if (account.passwordResetSentAt != null && account.passwordResetSentAt.plus(RESEND_COOLDOWN).isAfter(now)) return null;
        String code;
        do {
            code = String.format("%06d", random.nextInt(1_000_000));
        } while (hash(account, code).equals(account.passwordResetHash));
        account.passwordResetHash = hash(account, code);
        account.passwordResetExpiresAt = now.plus(CODE_TTL);
        account.passwordResetAttempts = 0;
        account.passwordResetSentAt = now;
        return code;
    }

    private String hash(Account account, String code) { return EmailVerificationService.hash(secret, DOMAIN, account.id, code); }
    private static boolean eligible(Account account) { return "USER".equals(account.role) && "ACTIVE".equals(account.status); }
    private static String normalize(String email) { return email.strip().toLowerCase(Locale.ROOT); }
    private static DomainException rejected() { return DomainException.bad(REJECTED); }
}
