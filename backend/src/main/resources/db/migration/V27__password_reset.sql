-- RENT-1 (25/12/2026): a customer who forgot the password sets a new one with a code sent to the account's email.
-- Separate from the email verification code, so neither can be used in place of the other. Columns only (30/30 tables).
ALTER TABLE users ADD COLUMN password_reset_hash VARCHAR(128) NULL;
ALTER TABLE users ADD COLUMN password_reset_expires_at TIMESTAMP(6) NULL;
ALTER TABLE users ADD COLUMN password_reset_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN password_reset_sent_at TIMESTAMP(6) NULL;
