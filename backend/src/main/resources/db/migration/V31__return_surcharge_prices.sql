-- RENT-5 (25/12/2026): price list of the surcharges at return, one per vehicle category, edited by Admin. Null = not charged.
-- Each booking keeps the prices of the day it was made in return_policy_snapshot, so older bookings are never charged.
ALTER TABLE vehicle_categories ADD COLUMN fee_fuel_step BIGINT NULL;
ALTER TABLE vehicle_categories ADD COLUMN fee_cleaning BIGINT NULL;
ALTER TABLE vehicle_categories ADD COLUMN fee_odor BIGINT NULL;
-- Starting prices the owner approved; Admin can change or clear them.
UPDATE vehicle_categories SET fee_fuel_step = 130000, fee_cleaning = 150000, fee_odor = 500000 WHERE name IN ('Hatchback', 'Sedan');
UPDATE vehicle_categories SET fee_fuel_step = 180000, fee_cleaning = 200000, fee_odor = 500000 WHERE name IN ('SUV', 'MPV');
