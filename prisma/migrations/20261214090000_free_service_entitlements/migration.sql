-- Free-service settings
ALTER TABLE "CommissionSettings" ADD COLUMN "defaultFreeServices" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "CommissionSettings" ADD COLUMN "freeServiceValidityMonths" INTEGER;
ALTER TABLE "CommissionSettings" ADD COLUMN "freeServiceValidityKm" INTEGER;

-- CreateTable
CREATE TABLE "FreeServiceEntitlement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleId" TEXT,
    "branchId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "total" INTEGER NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "expiryKm" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FreeServiceEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FreeServiceUse" (
    "id" TEXT NOT NULL,
    "entitlementId" TEXT NOT NULL,
    "serviceRecordId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "mileage" TEXT,
    "branchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FreeServiceUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FreeServiceEntitlement_saleId_key" ON "FreeServiceEntitlement"("saleId");
CREATE INDEX "FreeServiceEntitlement_organizationId_status_idx" ON "FreeServiceEntitlement"("organizationId", "status");
CREATE INDEX "FreeServiceEntitlement_vehicleId_status_idx" ON "FreeServiceEntitlement"("vehicleId", "status");
CREATE INDEX "FreeServiceEntitlement_customerId_idx" ON "FreeServiceEntitlement"("customerId");
CREATE UNIQUE INDEX "FreeServiceUse_serviceRecordId_key" ON "FreeServiceUse"("serviceRecordId");
CREATE INDEX "FreeServiceUse_entitlementId_idx" ON "FreeServiceUse"("entitlementId");

-- AddForeignKey
ALTER TABLE "FreeServiceEntitlement" ADD CONSTRAINT "FreeServiceEntitlement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FreeServiceEntitlement" ADD CONSTRAINT "FreeServiceEntitlement_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FreeServiceEntitlement" ADD CONSTRAINT "FreeServiceEntitlement_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FreeServiceUse" ADD CONSTRAINT "FreeServiceUse_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "FreeServiceEntitlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FreeServiceUse" ADD CONSTRAINT "FreeServiceUse_serviceRecordId_fkey" FOREIGN KEY ("serviceRecordId") REFERENCES "ServiceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: one entitlement per ACTIVE sale that included free services.
-- total = the sale's free services (or the bike's old owner-set entitlement / already-used count, whichever is larger,
-- so nothing already granted is lost). used = COMPLETED service jobs on that bike that were marked Free; 0 otherwise.
-- No expiry for old bikes (validity settings did not exist).
INSERT INTO "FreeServiceEntitlement"
  ("id", "organizationId", "vehicleId", "customerId", "saleId", "branchId", "status", "total", "used", "issuedAt", "updatedAt")
SELECT
  gen_random_uuid()::text, s."organizationId", s."vehicleId", s."customerId", s."id", s."branchId", 'ACTIVE',
  GREATEST(s."freeServices", v."freeServiceEntitlement", COALESCE(f.cnt, 0)),
  COALESCE(f.cnt, 0),
  s."saleDate", CURRENT_TIMESTAMP
FROM "Sale" s
JOIN "Vehicle" v ON v."id" = s."vehicleId"
LEFT JOIN (
  SELECT "vehicleId", COUNT(*)::int AS cnt
  FROM "ServiceRecord"
  WHERE "serviceType" = 'Free' AND "status" = 'COMPLETED'
  GROUP BY "vehicleId"
) f ON f."vehicleId" = s."vehicleId"
WHERE s."status" <> 'CANCELLED'
  AND GREATEST(s."freeServices", v."freeServiceEntitlement", COALESCE(f.cnt, 0)) > 0;

-- Link the already-marked-free service jobs to those entitlements (numbered in date order).
INSERT INTO "FreeServiceUse" ("id", "entitlementId", "serviceRecordId", "sequence", "mileage", "branchId")
SELECT gen_random_uuid()::text, e."id", r."id", r."rn", r."inMileage", r."branchId"
FROM (
  SELECT sr."id", sr."vehicleId", sr."inMileage", sr."branchId",
         ROW_NUMBER() OVER (PARTITION BY sr."vehicleId" ORDER BY sr."inDate", sr."createdAt")::int AS rn
  FROM "ServiceRecord" sr
  WHERE sr."serviceType" = 'Free' AND sr."status" = 'COMPLETED'
) r
JOIN "FreeServiceEntitlement" e ON e."vehicleId" = r."vehicleId" AND e."status" = 'ACTIVE';
