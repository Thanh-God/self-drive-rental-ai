-- INCIDENT-1 (25/12/2026): guided incident report, days the car spends in the workshop and the short handover checklist. NULL = not recorded.
ALTER TABLE incident_cases ADD COLUMN cause VARCHAR(20) NULL;
ALTER TABLE incident_cases ADD COLUMN workshop_days INTEGER NULL;
ALTER TABLE incident_cases ADD COLUMN workshop_daily_rate BIGINT NULL;
ALTER TABLE incident_cases ADD COLUMN workshop_basis VARCHAR(300) NULL;
ALTER TABLE incident_cases ADD COLUMN claim_reply_until DATE NULL;
ALTER TABLE incident_cases ADD CONSTRAINT ck_incident_cause CHECK (cause IS NULL OR (kind = 'DAMAGE' AND cause IN ('BREAKDOWN','LOSS')));
-- requested_amount stays the whole claim (repair + workshop days), so debts and payments keep reading one number.
ALTER TABLE incident_cases ADD CONSTRAINT ck_incident_workshop CHECK (
 (workshop_days IS NULL AND workshop_daily_rate IS NULL AND workshop_basis IS NULL)
 OR (workshop_days IS NOT NULL AND workshop_daily_rate IS NOT NULL AND workshop_basis IS NOT NULL AND kind <> 'VIOLATION' AND workshop_days BETWEEN 1 AND 10 AND workshop_daily_rate > 0 AND requested_amount >= workshop_days * workshop_daily_rate)
);
-- Items Staff ticked at handover (PAPERS,SPARE_TIRE,INTRODUCTION); NULL on returns and on handovers before this rule.
ALTER TABLE vehicle_handover_records ADD COLUMN handover_checklist VARCHAR(60) NULL;
