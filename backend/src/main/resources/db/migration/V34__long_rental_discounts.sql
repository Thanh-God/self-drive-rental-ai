-- PRICE-1 (25/12/2026): percent off the rent from 7, 14 and 30 rental days, one list per vehicle category, edited by Admin. Null = no discount.
ALTER TABLE vehicle_categories ADD COLUMN discount_7_days INTEGER NULL;
ALTER TABLE vehicle_categories ADD COLUMN discount_14_days INTEGER NULL;
ALTER TABLE vehicle_categories ADD COLUMN discount_30_days INTEGER NULL;
-- Starting percents the owner approved; Admin can change or clear them.
UPDATE vehicle_categories SET discount_7_days = 5, discount_14_days = 10, discount_30_days = 15;
-- Each booking keeps the list of the day it was made ("5,10,15") and the percent its rent was calculated with.
-- Older bookings have no list, so their price never changes.
ALTER TABLE bookings ADD COLUMN long_rental_discounts VARCHAR(20) NULL;
ALTER TABLE bookings ADD COLUMN discount_percent INTEGER NOT NULL DEFAULT 0;
