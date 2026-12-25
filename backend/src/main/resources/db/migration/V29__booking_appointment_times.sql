-- RENT-3 (25/12/2026): when the customer means to come on the pickup and return day, HH:mm in Vietnam time.
-- A plan only: rental days, money, late fees and no-show keep following the dates. Null = no time agreed (older bookings).
ALTER TABLE bookings ADD COLUMN pickup_time VARCHAR(5) NULL;
ALTER TABLE bookings ADD COLUMN return_time VARCHAR(5) NULL;
