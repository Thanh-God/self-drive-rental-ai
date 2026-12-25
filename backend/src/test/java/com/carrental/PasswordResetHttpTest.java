package com.carrental;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.carrental.modules.auth.service.EmailOtpSender;
import com.carrental.modules.user.entity.Account;
import com.carrental.modules.user.repository.AccountRepository;
import com.carrental.security.TokenService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

/** RENT-1: a forgotten password is replaced only by someone who reads the customer's mail, and nobody learns which emails exist. */
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:password-reset-http;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "app.jwt-secret=password-reset-http-test-secret-at-least-32-bytes",
    "app.mail.mode=dev-log", "app.email-otp-secret=password-reset-http-test-secret-at-least-32-bytes",
    "app.seed-enabled=false", "app.ai-recommendation-enabled=false", "app.ai-criteria-provider=none", "app.ai-routing-enabled=false"
})
@AutoConfigureMockMvc
@Import(PasswordResetHttpTest.Config.class)
class PasswordResetHttpTest {
    private static final String OLD = "Q7!purpleCobalt42", NEXT = "R8!orangeCobalt43";
    @TestConfiguration static class Config { @Bean @Primary Capture capture() { return new Capture(); } }
    static class Capture implements EmailOtpSender {
        final BlockingQueue<String> resets = new LinkedBlockingQueue<>();
        volatile boolean fail;
        @Override public void send(String recipient, String code) { throw new AssertionError("a reset must not send the verification mail"); }
        @Override public void sendPasswordReset(String recipient, String code) {
            if (fail) throw new IllegalStateException("synthetic delivery failure");
            resets.add(recipient + " " + code);
        }
    }
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired AccountRepository accounts;
    @Autowired PasswordEncoder encoder;
    @Autowired TokenService tokens;
    @Autowired Capture mail;

    @BeforeEach void reset() { mail.resets.clear(); mail.fail = false; }

    @Test void newPasswordReplacesTheOldOneAndEndsEverySession() throws Exception {
        Account a = account("USER", "ACTIVE");
        String session = tokens.issue(a);
        assertEquals(204, forgot(a.email.toUpperCase()).getStatus());
        String code = code(a);
        assertFalse(load(a).passwordResetHash.contains(code), "only a hash is stored");
        assertEquals(200, me(session), "asking for a code signs nobody out");
        assertEquals(204, set(a.email, code, NEXT).getStatus());
        assertEquals(401, me(session));
        assertEquals(401, login(a.email, OLD));
        assertEquals(200, login(a.email, NEXT));
        assertRejected(set(a.email, code, "S9!yellowCobalt44"));
        assertEquals(200, login(a.email, NEXT), "a used code changes nothing");
    }

    @Test void unknownStaffAdminAndLockedAccountsLookExactlyLikeACustomer() throws Exception {
        Account customer = account("USER", "ACTIVE");
        var expected = forgot(customer.email); code(customer);
        for (Account a : List.of(account("STAFF", "ACTIVE"), account("ADMIN", "ACTIVE"), account("USER", "LOCKED"))) {
            var answer = forgot(a.email);
            assertEquals(expected.getStatus() + expected.getContentAsString(), answer.getStatus() + answer.getContentAsString());
            assertNull(load(a).passwordResetHash);
            assertRejected(set(a.email, "123456", NEXT));
        }
        assertEquals(204, forgot("nobody-" + UUID.randomUUID() + "@example.test").getStatus());
        assertRejected(set("nobody-" + UUID.randomUUID() + "@example.test", "123456", NEXT));
        assertNull(mail.resets.poll(300, TimeUnit.MILLISECONDS), "no mail for any of them");
    }

    @Test void fifthWrongCodeCancelsTheRightOne() throws Exception {
        Account a = account("USER", "ACTIVE");
        forgot(a.email); String code = code(a), wrong = code.equals("000000") ? "999999" : "000000";
        assertEquals(400, set(a.email, code, "weak").getStatus());
        assertEquals(0, load(a).passwordResetAttempts, "a weak password does not use up an attempt");
        for (int i = 1; i <= 4; i++) { assertRejected(set(a.email, wrong, NEXT)); assertEquals(i, load(a).passwordResetAttempts); }
        assertRejected(set(a.email, wrong, NEXT));
        assertRejected(set(a.email, code, NEXT));
        assertEquals(200, login(a.email, OLD));
    }

    @Test void codeExpiresAndAnAccountLockedMeanwhileCannotUseIt() throws Exception {
        Account expired = account("USER", "ACTIVE");
        forgot(expired.email); String code = code(expired);
        Account stored = load(expired); stored.passwordResetExpiresAt = Instant.now().minusSeconds(1); accounts.saveAndFlush(stored);
        assertRejected(set(expired.email, code, NEXT));
        Account locked = account("USER", "ACTIVE");
        forgot(locked.email); code = code(locked);
        stored = load(locked); stored.status = "LOCKED"; accounts.saveAndFlush(stored);
        assertRejected(set(locked.email, code, NEXT));
        assertTrue(encoder.matches(OLD, load(locked).passwordHash));
    }

    @Test void secondRequestWaitsAMinuteThenReplacesTheFirstCode() throws Exception {
        Account a = account("USER", "ACTIVE");
        forgot(a.email); String first = code(a);
        assertEquals(204, forgot(a.email).getStatus());
        assertNull(mail.resets.poll(300, TimeUnit.MILLISECONDS), "one mail a minute");
        Account stored = load(a); stored.passwordResetSentAt = Instant.now().minusSeconds(61); accounts.saveAndFlush(stored);
        forgot(a.email); String second = code(a);
        assertRejected(set(a.email, first, NEXT));
        assertEquals(204, set(a.email, second, NEXT).getStatus());
    }

    @Test void changingThePasswordInTheProfileCancelsAWaitingCode() throws Exception {
        Account a = account("USER", "ACTIVE");
        forgot(a.email); String code = code(a);
        assertEquals(200, mvc.perform(put("/api/v1/me/password").header("Authorization", "Bearer " + tokens.issue(load(a))).contentType("application/json")
            .content(json.writeValueAsString(Map.of("current", OLD, "next", NEXT)))).andReturn().getResponse().getStatus());
        assertRejected(set(a.email, code, "S9!yellowCobalt44"));
        assertEquals(200, login(a.email, NEXT));
    }

    @Test void verificationCodeCannotResetAPassword() throws Exception {
        Account a = account("USER", "ACTIVE");
        a.emailVerificationRequired = true; a.emailOtpHash = "x"; a.emailOtpExpiresAt = Instant.now().plusSeconds(600); accounts.saveAndFlush(a);
        assertRejected(set(a.email, "123456", NEXT));
        forgot(a.email); assertEquals(204, set(a.email, code(a), NEXT).getStatus());
        assertEquals("x", load(a).emailOtpHash); assertNull(load(a).emailVerifiedAt);
    }

    @Test void mailFailureStaysInvisible() throws Exception {
        Account a = account("USER", "ACTIVE"); mail.fail = true;
        assertEquals(204, forgot(a.email).getStatus());
        assertEquals(200, login(a.email, OLD));
    }

    @Test void twoUsesOfOneCodeAtOnceChangeThePasswordOnce() throws Exception {
        Account a = account("USER", "ACTIVE");
        forgot(a.email); String code = code(a);
        var pool = Executors.newFixedThreadPool(2); var gate = new CyclicBarrier(2);
        try {
            var calls = IntStream.range(0, 2).mapToObj(i -> pool.submit(() -> { gate.await(); return set(a.email, code, "T" + i + "!greenCobalt45").getStatus(); })).toList();
            assertEquals(List.of(204, 400), List.of(calls.get(0).get(), calls.get(1).get()).stream().sorted().toList());
        } finally { pool.shutdownNow(); }
        assertEquals(a.tokenVersion + 1, load(a).tokenVersion);
    }

    @Test void malformedInputIsRefusedAndRequestsAreLimited() throws Exception {
        assertEquals(400, forgot("not-an-email").getStatus());
        assertEquals(400, set("a@example.test", "12345", NEXT).getStatus());
        String email = "limited-" + UUID.randomUUID() + "@example.test";
        for (int i = 0; i < 5; i++) assertEquals(204, forgot(email).getStatus());
        assertEquals(429, forgot(email).getStatus());
        for (int i = 0; i < 10; i++) assertEquals(400, set(email, "123456", NEXT).getStatus());
        assertEquals(429, set(email, "123456", NEXT).getStatus());
    }

    private Account account(String role, String status) {
        Account a = new Account(); a.email = "reset-" + UUID.randomUUID() + "@example.test"; a.fullName = "Reset fixture";
        a.passwordHash = encoder.encode(OLD); a.role = role; a.status = status;
        return accounts.saveAndFlush(a);
    }
    private Account load(Account a) { return accounts.findById(a.id).orElseThrow(); }
    private String code(Account a) throws Exception {
        String sent = mail.resets.poll(5, TimeUnit.SECONDS);
        assertNotNull(sent); assertTrue(sent.matches(java.util.regex.Pattern.quote(a.email) + " \\d{6}"), "sent to the account's own address");
        return sent.substring(sent.length() - 6);
    }
    private void assertRejected(MockHttpServletResponse response) throws Exception {
        assertEquals(400, response.getStatus());
        assertEquals("Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc yêu cầu mã mới.",
            json.readTree(response.getContentAsByteArray()).path("message").asText(), "every reason reads the same");
    }
    private int me(String token) throws Exception { return mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + token)).andReturn().getResponse().getStatus(); }
    private int login(String email, String password) throws Exception { return send("/login", Map.of("email", email, "password", password)).getStatus(); }
    private MockHttpServletResponse forgot(String email) throws Exception { return send("/password/forgot", Map.of("email", email)); }
    private MockHttpServletResponse set(String email, String code, String password) throws Exception { return send("/password/reset", Map.of("email", email, "code", code, "password", password)); }
    private MockHttpServletResponse send(String path, Map<String, String> body) throws Exception {
        return mvc.perform(post("/api/v1/auth" + path).with(r -> { r.setRemoteAddr(UUID.randomUUID().toString()); return r; })
            .contentType("application/json").content(json.writeValueAsString(body))).andReturn().getResponse();
    }
}
