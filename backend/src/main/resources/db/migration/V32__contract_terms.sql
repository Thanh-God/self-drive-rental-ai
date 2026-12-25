-- CONTRACT-1 (25/12/2026): facts the new rental contract needs. NULL = not entered yet (shown as "chưa cập nhật", never blocks a rental).
ALTER TABLE vehicles ADD COLUMN chassis_number VARCHAR(30) NULL;
ALTER TABLE vehicles ADD COLUMN engine_number VARCHAR(30) NULL;
-- Private file names of the licence copy kept with the contract; separate files, so they stay when the customer changes the profile photos.
ALTER TABLE contracts ADD COLUMN license_front_copy VARCHAR(80) NULL;
ALTER TABLE contracts ADD COLUMN license_back_copy VARCHAR(80) NULL;
-- The new contract is longer; the superseded copies of a contract that is reissued, extended or moved must still fit.
ALTER TABLE contracts MODIFY COLUMN revision_history MEDIUMTEXT NULL;
-- Staff confirmed at handover that the licence still has points; NULL on returns and on handovers before this rule.
ALTER TABLE vehicle_handover_records ADD COLUMN license_points_checked BOOLEAN NULL;
