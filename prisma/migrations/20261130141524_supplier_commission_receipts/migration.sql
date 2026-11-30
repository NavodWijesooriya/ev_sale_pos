-- DropIndex
DROP INDEX "SupplierCommissionReceipt_organizationId_supplierId_month_key";

-- AlterTable
ALTER TABLE "SupplierCommissionReceipt" ADD COLUMN     "editReason" TEXT,
ADD COLUMN     "method" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "recordedByName" TEXT,
ADD COLUMN     "status" "SupplierBikePaymentStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" TEXT,
ADD COLUMN     "voidedByName" TEXT;

-- CreateIndex
CREATE INDEX "SupplierCommissionReceipt_organizationId_month_status_idx" ON "SupplierCommissionReceipt"("organizationId", "month", "status");

-- CreateIndex
CREATE INDEX "SupplierCommissionReceipt_organizationId_supplierId_month_idx" ON "SupplierCommissionReceipt"("organizationId", "supplierId", "month");
