-- RENT-4 (25/12/2026): date changes the customer made before pickup, oldest first (JSON list with dates and money before and after).
-- Null = never changed. The current dates and money stay in their own columns.
ALTER TABLE bookings ADD COLUMN reschedule_log TEXT NULL;
