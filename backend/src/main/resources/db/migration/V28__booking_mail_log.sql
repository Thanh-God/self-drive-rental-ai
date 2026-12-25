-- RENT-2 (25/12/2026): which mails about a booking the customer was sent, as a JSON object keyed by mail.
-- Null = the booking was made while booking mails were off, so nothing is ever sent for it. Columns only (30/30 tables).
ALTER TABLE bookings ADD COLUMN mail_log TEXT NULL;
CREATE INDEX booking_history_time ON booking_status_history(occurred_at);
CREATE INDEX payment_event_time ON payment_events(created_at);
