-- CreateEnum
CREATE TYPE "SupplierKind" AS ENUM ('BIKES', 'PARTS', 'BOTH');

-- CreateEnum
CREATE TYPE "PartsMarginRule" AS ENUM ('DISCOUNT_OFF_LIST', 'MARKUP_ON_COST');

-- CreateEnum
CREATE TYPE "PartItemType" AS ENUM ('SPARE_PART', 'ACCESSORY');

-- CreateEnum
CREATE TYPE "PartMovementType" AS ENUM ('GRN_IN', 'GRN_VOID', 'SALE_OUT', 'SERVICE_USE', 'SERVICE_RETURN', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN');

-- CreateEnum
CREATE TYPE "PartsPaymentMode" AS ENUM ('CREDIT', 'PAID_NOW');

-- CreateEnum
CREATE TYPE "PartsGrnStatus" AS ENUM ('ACTIVE', 'VOIDED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "partsCreditDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "partsMarginPercent" DOUBLE PRECISION NOT NULL DEFAULT 20,
ADD COLUMN     "partsMarginRule" "PartsMarginRule" NOT NULL DEFAULT 'DISCOUNT_OFF_LIST';

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "creditDays" INTEGER,
ADD COLUMN     "kind" "SupplierKind" NOT NULL DEFAULT 'BIKES',
ADD COLUMN     "partsMarginPercent" DOUBLE PRECISION,
ADD COLUMN     "partsMarginRule" "PartsMarginRule";

-- AlterTable
ALTER TABLE "SparePart" ADD COLUMN     "avgCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "brand" TEXT,
ADD COLUMN     "categoryId" TEXT,
ADD COLUMN     "compatibleModels" TEXT,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "listPrice" DOUBLE PRECISION,
ADD COLUMN     "reorderLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "type" "PartItemType" NOT NULL DEFAULT 'SPARE_PART',
ADD COLUMN     "unit" TEXT NOT NULL DEFAULT 'pcs';

-- CreateTable
CREATE TABLE "PartCategory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" "PartItemType" NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartStock" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartStock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartStockMovement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "type" "PartMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "unitCost" DOUBLE PRECISION,
    "reason" TEXT,
    "refType" TEXT,
    "refId" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartsGrn" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "grnNumber" TEXT NOT NULL,
    "type" "PartItemType" NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT,
    "vendorId" TEXT,
    "sourceName" TEXT NOT NULL,
    "grnDate" TIMESTAMP(3) NOT NULL,
    "invoiceNo" TEXT,
    "paymentMode" "PartsPaymentMode" NOT NULL,
    "paidMethod" TEXT,
    "paidReference" TEXT,
    "dueDate" TIMESTAMP(3),
    "total" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "status" "PartsGrnStatus" NOT NULL DEFAULT 'ACTIVE',
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedByName" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartsGrn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartsGrnLine" (
    "id" TEXT NOT NULL,
    "grnId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "listPrice" DOUBLE PRECISION,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "sellingPrice" DOUBLE PRECISION NOT NULL,
    "updatedPrice" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PartsGrnLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartsGrnPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "grnId" TEXT NOT NULL,
    "supplierId" TEXT,
    "batchId" TEXT,
    "chequeId" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "referenceNo" TEXT,
    "note" TEXT,
    "status" "SupplierBikePaymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedByName" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "PartsGrnPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartCategory_organizationId_type_name_key" ON "PartCategory"("organizationId", "type", "name");

-- CreateIndex
CREATE INDEX "PartStock_organizationId_branchId_idx" ON "PartStock"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "PartStock_itemId_branchId_key" ON "PartStock"("itemId", "branchId");

-- CreateIndex
CREATE INDEX "PartStockMovement_organizationId_itemId_createdAt_idx" ON "PartStockMovement"("organizationId", "itemId", "createdAt");

-- CreateIndex
CREATE INDEX "PartStockMovement_organizationId_branchId_createdAt_idx" ON "PartStockMovement"("organizationId", "branchId", "createdAt");

-- CreateIndex
CREATE INDEX "PartStockMovement_refType_refId_idx" ON "PartStockMovement"("refType", "refId");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_organizationId_name_key" ON "Vendor"("organizationId", "name");

-- CreateIndex
CREATE INDEX "PartsGrn_organizationId_type_grnDate_idx" ON "PartsGrn"("organizationId", "type", "grnDate");

-- CreateIndex
CREATE INDEX "PartsGrn_organizationId_supplierId_paymentMode_idx" ON "PartsGrn"("organizationId", "supplierId", "paymentMode");

-- CreateIndex
CREATE INDEX "PartsGrn_organizationId_vendorId_idx" ON "PartsGrn"("organizationId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "PartsGrn_organizationId_grnNumber_key" ON "PartsGrn"("organizationId", "grnNumber");

-- CreateIndex
CREATE INDEX "PartsGrnLine_grnId_idx" ON "PartsGrnLine"("grnId");

-- CreateIndex
CREATE INDEX "PartsGrnLine_itemId_idx" ON "PartsGrnLine"("itemId");

-- CreateIndex
CREATE INDEX "PartsGrnPayment_organizationId_paymentDate_idx" ON "PartsGrnPayment"("organizationId", "paymentDate");

-- CreateIndex
CREATE INDEX "PartsGrnPayment_grnId_status_idx" ON "PartsGrnPayment"("grnId", "status");

-- CreateIndex
CREATE INDEX "PartsGrnPayment_chequeId_idx" ON "PartsGrnPayment"("chequeId");

-- CreateIndex
CREATE INDEX "PartsGrnPayment_supplierId_idx" ON "PartsGrnPayment"("supplierId");

-- CreateIndex
CREATE INDEX "SparePart_organizationId_type_idx" ON "SparePart"("organizationId", "type");

-- AddForeignKey
ALTER TABLE "PartCategory" ADD CONSTRAINT "PartCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SparePart" ADD CONSTRAINT "SparePart_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "PartCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStock" ADD CONSTRAINT "PartStock_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStock" ADD CONSTRAINT "PartStock_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SparePart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStock" ADD CONSTRAINT "PartStock_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockMovement" ADD CONSTRAINT "PartStockMovement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockMovement" ADD CONSTRAINT "PartStockMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SparePart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockMovement" ADD CONSTRAINT "PartStockMovement_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrn" ADD CONSTRAINT "PartsGrn_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrn" ADD CONSTRAINT "PartsGrn_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrn" ADD CONSTRAINT "PartsGrn_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrn" ADD CONSTRAINT "PartsGrn_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnLine" ADD CONSTRAINT "PartsGrnLine_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "PartsGrn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnLine" ADD CONSTRAINT "PartsGrnLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnPayment" ADD CONSTRAINT "PartsGrnPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnPayment" ADD CONSTRAINT "PartsGrnPayment_grnId_fkey" FOREIGN KEY ("grnId") REFERENCES "PartsGrn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnPayment" ADD CONSTRAINT "PartsGrnPayment_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsGrnPayment" ADD CONSTRAINT "PartsGrnPayment_chequeId_fkey" FOREIGN KEY ("chequeId") REFERENCES "SupplierBikeCheque"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Stock can never be negative (the application also checks, under row locks).
ALTER TABLE "PartStock" ADD CONSTRAINT "PartStock_quantity_nonneg" CHECK ("quantity" >= 0);

-- Existing spare parts only had one organization-wide quantity: move it to the organization's first branch.
INSERT INTO "PartStock" ("id", "organizationId", "itemId", "branchId", "quantity", "updatedAt")
SELECT gen_random_uuid()::text, sp."organizationId", sp."id",
       (SELECT b."id" FROM "Branch" b WHERE b."organizationId" = sp."organizationId" ORDER BY b."createdAt" ASC LIMIT 1),
       sp."stockQuantity", now()
FROM "SparePart" sp
WHERE sp."stockQuantity" > 0
  AND EXISTS (SELECT 1 FROM "Branch" b WHERE b."organizationId" = sp."organizationId");
