-- DRIVER-1 (26/12/2026): one more person allowed to drive, declared by the customer before pickup (JSON, SecondDriver.java). Null: only the customer drives.
ALTER TABLE bookings ADD COLUMN second_driver TEXT NULL;
