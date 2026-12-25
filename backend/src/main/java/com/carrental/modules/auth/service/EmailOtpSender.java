package com.carrental.modules.auth.service;

/** Delivers an OTP without exposing it to callers or persistence logs. */
@FunctionalInterface
public interface EmailOtpSender {
    void send(String recipient, String code);

    /** Same delivery, with wording for a forgotten password where the channel has a text. */
    default void sendPasswordReset(String recipient, String code) { send(recipient, code); }
}
