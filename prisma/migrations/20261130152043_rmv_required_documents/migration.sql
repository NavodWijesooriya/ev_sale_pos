-- AlterTable
ALTER TABLE "DMTRegistration" ADD COLUMN     "hasFullDocsSigned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "hasPassportPhotos" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rmvSubmittedAt" TIMESTAMP(3);

-- ---------------------------------------------------------------------------------------------
-- Data normalisation for the new RMV flow (test data only; the old rules already guaranteed that a
-- submitted record had all its documents, a registration number and, for a received book, a submission).
-- ---------------------------------------------------------------------------------------------

-- "Submitted to RMV" used to be stored only as status Processing / Completed: keep it as a date.
UPDATE "DMTRegistration"
SET "rmvSubmittedAt" = COALESCE("plateReceivedAt", "crReceivedAt", CURRENT_TIMESTAMP)
WHERE "status" IN ('Processing', 'Completed') AND "rmvSubmittedAt" IS NULL;

-- The new checklist receives the registration certificate only after the number plate: a book received without a
-- plate (possible before) gets its plate marked received on the same date.
UPDATE "DMTRegistration"
SET "numberPlateStatus" = 'ISSUED', "isNumberPlateOk" = true, "plateReceivedAt" = COALESCE("plateReceivedAt", "crReceivedAt", CURRENT_TIMESTAMP)
WHERE "isBookOk" = true AND "numberPlateStatus" <> 'ISSUED';

-- There is no in-between plate state any more.
UPDATE "DMTRegistration" SET "numberPlateStatus" = 'PENDING', "isNumberPlateOk" = false WHERE "numberPlateStatus" = 'PROCESSING';

-- A record that was already submitted had all of its (old) documents: it counts as having the two new items.
-- (nic -> NIC / Passport and mta2 -> MTA-2 signed keep their values; TIN and vehicle photographs are no longer required.)
UPDATE "DMTRegistration"
SET "hasNIC" = true, "hasMTA2" = true, "hasPassportPhotos" = true, "hasFullDocsSigned" = true
WHERE "rmvSubmittedAt" IS NOT NULL;

-- The status is derived from the steps: Completed = every step done (including both hand-overs), Processing = all four
-- documents collected, otherwise Pending. "DocumentsCollected" is retired. Cancelled sales stay Cancelled.
UPDATE "DMTRegistration"
SET "status" = CASE
  WHEN "status" = 'Cancelled' THEN 'Cancelled'::"DMTStatus"
  WHEN "hasNIC" AND "hasPassportPhotos" AND "hasMTA2" AND "hasFullDocsSigned"
       AND "rmvSubmittedAt" IS NOT NULL AND "numberPlateStatus" = 'ISSUED' AND "isBookOk"
       AND COALESCE("registrationNumber", "registeredNumber") IS NOT NULL
       AND "crHandedOverAt" IS NOT NULL AND "plateHandedOverAt" IS NOT NULL THEN 'Completed'::"DMTStatus"
  WHEN "hasNIC" AND "hasPassportPhotos" AND "hasMTA2" AND "hasFullDocsSigned" THEN 'Processing'::"DMTStatus"
  ELSE 'Pending'::"DMTStatus"
END;
