-- CHILD-1 (26/12/2026): free child seats. Each branch has a stock Admin enters (0 = none, so no booking can ask for one yet).
ALTER TABLE branches ADD COLUMN child_seats INTEGER NOT NULL DEFAULT 0;
ALTER TABLE branches ADD COLUMN booster_seats INTEGER NOT NULL DEFAULT 0;
-- What the customer asked for: seats with a harness and booster cushions.
ALTER TABLE bookings ADD COLUMN child_seats INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN booster_seats INTEGER NOT NULL DEFAULT 0;
-- Given at handover and received at return; null when the booking has none.
ALTER TABLE vehicle_handover_records ADD COLUMN child_seats INTEGER NULL;
ALTER TABLE vehicle_handover_records ADD COLUMN booster_seats INTEGER NULL;
