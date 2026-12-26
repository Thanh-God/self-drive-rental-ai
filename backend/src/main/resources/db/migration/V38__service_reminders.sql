-- MAINT-1 (26/12/2026): periodic service of each car, by distance or by months, whichever comes first. A reminder only: nothing is locked by it.
ALTER TABLE vehicles ADD COLUMN service_every_km INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE vehicles ADD COLUMN service_every_months INTEGER NOT NULL DEFAULT 6;
-- Reading and day of the last service; null until somebody enters them.
ALTER TABLE vehicles ADD COLUMN service_km BIGINT NULL;
ALTER TABLE vehicles ADD COLUMN service_on DATE NULL;
-- Who entered what, oldest first (JSON array).
ALTER TABLE vehicles ADD COLUMN service_history TEXT NULL;
