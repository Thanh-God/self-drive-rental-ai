package com.carrental.verify;

import java.nio.file.*;
import java.time.*;
import org.springframework.context.annotation.*;

/** Compiled by run.py into the throwaway copy only: the current time plus the whole days written in the VERIFY_CLOCK file. */
@Configuration
public class VerifyClock {
    @Bean @Primary Clock movableClock() {
        Path file = Path.of(System.getenv("VERIFY_CLOCK"));
        return new Clock() {
            public ZoneId getZone() { return ZoneOffset.UTC; }
            public Clock withZone(ZoneId zone) { return Clock.offset(Clock.system(zone), days()); }
            public Instant instant() { return Instant.now().plus(days()); }
            private Duration days() {
                try { return Files.exists(file) ? Duration.ofDays(Long.parseLong(Files.readString(file).strip())) : Duration.ZERO; }
                catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
            }
        };
    }
}
