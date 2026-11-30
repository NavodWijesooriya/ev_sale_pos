-- CreateEnum
CREATE TYPE "BikeChequeStatus" AS ENUM ('ISSUED', 'PRESENTED', 'CLEARED', 'BOUNCED', 'CANCELLED');

-- AlterTable
ALTER TABLE "SupplierBikePayment" ADD COLUMN     "chequeId" TEXT;

-- CreateTable
CREATE TABLE "SupplierBikeCheque" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierId" TEXT,
    "supplierName" TEXT NOT NULL,
    "chequeNumber" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "chequeDate" TIMESTAMP(3) NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" "BikeChequeStatus" NOT NULL DEFAULT 'ISSUED',
    "statusReason" TEXT,
    "note" TEXT,
    "presentedAt" TIMESTAMP(3),
    "clearedAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierBikeCheque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierBikeChequeEvent" (
    "id" TEXT NOT NULL,
    "chequeId" TEXT NOT NULL,
    "fromStatus" "BikeChequeStatus",
    "toStatus" "BikeChequeStatus" NOT NULL,
    "note" TEXT,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierBikeChequeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupplierBikeCheque_organizationId_status_chequeDate_idx" ON "SupplierBikeCheque"("organizationId", "status", "chequeDate");

-- CreateIndex
CREATE INDEX "SupplierBikeCheque_supplierId_idx" ON "SupplierBikeCheque"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierBikeChequeEvent_chequeId_idx" ON "SupplierBikeChequeEvent"("chequeId");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_chequeId_idx" ON "SupplierBikePayment"("chequeId");

-- AddForeignKey
ALTER TABLE "SupplierBikePayment" ADD CONSTRAINT "SupplierBikePayment_chequeId_fkey" FOREIGN KEY ("chequeId") REFERENCES "SupplierBikeCheque"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikeCheque" ADD CONSTRAINT "SupplierBikeCheque_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikeCheque" ADD CONSTRAINT "SupplierBikeCheque_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBikeChequeEvent" ADD CONSTRAINT "SupplierBikeChequeEvent_chequeId_fkey" FOREIGN KEY ("chequeId") REFERENCES "SupplierBikeCheque"("id") ON DELETE CASCADE ON UPDATE CASCADE;
