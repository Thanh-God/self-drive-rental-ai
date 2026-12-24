-- NV8 (25/12/2026): a customer who has the car may extend the rental; it takes effect only when the return branch
-- approved it and recorded the money for the extra days. Columns only (30/30 tables).
-- extension_total is the part of bookings.total paid for extra days; the rest keeps the rules of the original rent.
ALTER TABLE bookings ADD COLUMN extension_request TEXT;
ALTER TABLE bookings ADD COLUMN extension_history TEXT;
ALTER TABLE bookings ADD COLUMN extension_total BIGINT DEFAULT 0 NOT NULL;
