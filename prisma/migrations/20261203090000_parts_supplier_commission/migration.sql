-- CreateEnum
CREATE TYPE "PartsCommissionBasis" AS ENUM ('SOLD', 'PURCHASED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "partsCommissionBasis" "PartsCommissionBasis" NOT NULL DEFAULT 'SOLD',
ALTER COLUMN "partsMarginRule" SET DEFAULT 'SUPPLIER_COMMISSION';

-- AlterTable
ALTER TABLE "PartsGrnLine" ADD COLUMN     "commissionBasis" "PartsCommissionBasis",
ADD COLUMN     "commissionPercent" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "partsCommissionBasis" "PartsCommissionBasis";

-- CreateTable
CREATE TABLE "PartSaleAllocation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "saleLineId" TEXT NOT NULL,
    "grnLineId" TEXT NOT NULL,
    "supplierId" TEXT,
    "itemType" "PartItemType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "soldValue" DOUBLE PRECISION NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL,
    "commissionPercent" DOUBLE PRECISION,
    "commissionBasis" "PartsCommissionBasis",
    "active" BOOLEAN NOT NULL DEFAULT true,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartSaleAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartsCommissionReceipt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "status" "SupplierBikePaymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "editReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidedByName" TEXT,
    "voidReason" TEXT,
    "recordedById" TEXT,
    "recordedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartsCommissionReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartSaleAllocation_organizationId_supplierId_soldAt_idx" ON "PartSaleAllocation"("organizationId", "supplierId", "soldAt");

-- CreateIndex
CREATE INDEX "PartSaleAllocation_grnLineId_active_idx" ON "PartSaleAllocation"("grnLineId", "active");

-- CreateIndex
CREATE INDEX "PartSaleAllocation_saleLineId_idx" ON "PartSaleAllocation"("saleLineId");

-- CreateIndex
CREATE INDEX "PartsCommissionReceipt_organizationId_month_status_idx" ON "PartsCommissionReceipt"("organizationId", "month", "status");

-- CreateIndex
CREATE INDEX "PartsCommissionReceipt_organizationId_supplierId_month_idx" ON "PartsCommissionReceipt"("organizationId", "supplierId", "month");

-- AddForeignKey
ALTER TABLE "PartSaleAllocation" ADD CONSTRAINT "PartSaleAllocation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleAllocation" ADD CONSTRAINT "PartSaleAllocation_saleLineId_fkey" FOREIGN KEY ("saleLineId") REFERENCES "PartSaleLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleAllocation" ADD CONSTRAINT "PartSaleAllocation_grnLineId_fkey" FOREIGN KEY ("grnLineId") REFERENCES "PartsGrnLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsCommissionReceipt" ADD CONSTRAINT "PartsCommissionReceipt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rule A: suppliers pay the full list price and sell at it; the income is a monthly commission. The old "discount off list"
-- rule is no longer offered: anyone on it moves to the new default (the dealership default, 20% unless changed).
UPDATE "Supplier" SET "partsMarginRule" = NULL WHERE "partsMarginRule" = 'DISCOUNT_OFF_LIST';
UPDATE "Organization" SET "partsMarginRule" = 'SUPPLIER_COMMISSION' WHERE "partsMarginRule" = 'DISCOUNT_OFF_LIST';
