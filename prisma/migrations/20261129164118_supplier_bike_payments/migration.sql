-- CreateEnum
CREATE TYPE "SupplierBikePaymentStatus" AS ENUM ('ACTIVE', 'VOIDED');

-- AlterTable
ALTER TABLE "CommissionSettings" ADD COLUMN     "supplierRmvCharge" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SupplierBikePayable" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "grnId" TEXT NOT NULL,
    "supplierId" TEXT,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "rmvCharge" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierBikePayable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierBikePayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "supplierId" TEXT,
    "batchId" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "referenceNo" TEXT,
    "note" TEXT,
    "status" "SupplierBikePaymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "wasAdvance" BOOLEAN NOT NULL DEFAULT false,
    "wasOverpay" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedByName" TEXT,
    "voidReason" TEXT,
    "editReason" TEXT,

    CONSTRAINT "SupplierBikePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierBikePayable_vehicleId_key" ON "SupplierBikePayable"("vehicleId");

-- CreateIndex
CREATE INDEX "SupplierBikePayable_organizationId_supplierId_idx" ON "SupplierBikePayable"("organizationId", "supplierId");

-- CreateIndex
CREATE INDEX "SupplierBikePayable_grnId_idx" ON "SupplierBikePayable"("grnId");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_organizationId_paymentDate_idx" ON "SupplierBikePayment"("organizationId", "paymentDate");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_payableId_idx" ON "SupplierBikePayment"("payableId");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_batchId_idx" ON "SupplierBikePayment"("batchId");

-- AddForeignKey
ALTER TABLE "SupplierBikePayable" ADD CONSTRAINT "SupplierBikePayable_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayable" ADD CONSTRAINT "SupplierBikePayable_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayable" ADD CONSTRAINT "SupplierBikePayable_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "GRN"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayable" ADD CONSTRAINT "SupplierBikePayable_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayment" ADD CONSTRAINT "SupplierBikePayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayment" ADD CONSTRAINT "SupplierBikePayment_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "SupplierBikePayable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikePayment" ADD CONSTRAINT "SupplierBikePayment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: one payable per bike already received on a GRN (unit price from the GRN line, falling back to the bike's
-- recorded purchase price; RMV = the organization's default supplier RMV charge, 0 when not set yet; nothing paid).
INSERT INTO "SupplierBikePayable" ("id", "organizationId", "vehicleId", "grnId", "supplierId", "unitPrice", "rmvCharge", "version", "updatedAt")
SELECT gen_random_uuid()::text, g."organizationId", i."vehicleId", i."grnId", g."supplierId",
       CASE WHEN i."unitPrice" > 0 THEN i."unitPrice" ELSE v."purchasePrice" END,
       COALESCE(cs."supplierRmvCharge", 0), 0, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT ON ("vehicleId") * FROM "GRNItem" ORDER BY "vehicleId", "id") i
JOIN "GRN" g ON g."id" = i."grnId"
JOIN "Vehicle" v ON v."id" = i."vehicleId"
LEFT JOIN "CommissionSettings" cs ON cs."organizationId" = g."organizationId"
WHERE NOT EXISTS (SELECT 1 FROM "SupplierBikePayable" p WHERE p."vehicleId" = i."vehicleId");
