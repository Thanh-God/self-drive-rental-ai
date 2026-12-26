-- PRICE-2 (26/12/2026): percent added to the daily price on weekend days and on public holidays, per vehicle category, edited by Admin. Null = nothing added.
ALTER TABLE vehicle_categories ADD COLUMN weekend_percent INTEGER NULL;
ALTER TABLE vehicle_categories ADD COLUMN holiday_percent INTEGER NULL;
-- Starting percents the owner approved; Admin can change or clear them.
UPDATE vehicle_categories SET weekend_percent = 10, holiday_percent = 20;
-- Each booking keeps the percents of the day it was made and the days that cost more (RentalPrice.java).
-- Older bookings have neither, so their price never changes.
ALTER TABLE bookings ADD COLUMN weekend_percent INTEGER NULL;
ALTER TABLE bookings ADD COLUMN holiday_percent INTEGER NULL;
ALTER TABLE bookings ADD COLUMN raised_days TEXT NULL;
