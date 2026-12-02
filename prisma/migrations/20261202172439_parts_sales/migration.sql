-- AlterEnum
ALTER TYPE "PartMovementType" ADD VALUE 'SALE_CANCEL';

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "partsFinanced" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "partsTotal" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ServicePart" ADD COLUMN     "itemName" TEXT,
ADD COLUMN     "sku" TEXT,
ADD COLUMN     "unitCost" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PartsSale" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "userId" TEXT,
    "soldByName" TEXT NOT NULL,
    "saleDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invoiceNumber" TEXT NOT NULL,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Completed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelledByName" TEXT,
    "cancelReason" TEXT,
    "cancelRefundAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancelRefundMethod" TEXT,

    CONSTRAINT "PartsSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartSaleLine" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "saleId" TEXT,
    "partsSaleId" TEXT,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "itemType" "PartItemType" NOT NULL,
    "categoryName" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitCost" DOUBLE PRECISION NOT NULL,
    "listPrice" DOUBLE PRECISION NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lineTotal" DOUBLE PRECISION NOT NULL,
    "financed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartSaleLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartsSale_invoiceNumber_key" ON "PartsSale"("invoiceNumber");

-- CreateIndex
CREATE INDEX "PartsSale_organizationId_saleDate_idx" ON "PartsSale"("organizationId", "saleDate");

-- CreateIndex
CREATE INDEX "PartsSale_organizationId_branchId_saleDate_idx" ON "PartsSale"("organizationId", "branchId", "saleDate");

-- CreateIndex
CREATE INDEX "PartsSale_customerId_idx" ON "PartsSale"("customerId");

-- CreateIndex
CREATE INDEX "PartSaleLine_organizationId_createdAt_idx" ON "PartSaleLine"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "PartSaleLine_organizationId_itemId_idx" ON "PartSaleLine"("organizationId", "itemId");

-- CreateIndex
CREATE INDEX "PartSaleLine_saleId_idx" ON "PartSaleLine"("saleId");

-- CreateIndex
CREATE INDEX "PartSaleLine_partsSaleId_idx" ON "PartSaleLine"("partsSaleId");

-- AddForeignKey
ALTER TABLE "PartsSale" ADD CONSTRAINT "PartsSale_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsSale" ADD CONSTRAINT "PartsSale_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartsSale" ADD CONSTRAINT "PartsSale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleLine" ADD CONSTRAINT "PartSaleLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleLine" ADD CONSTRAINT "PartSaleLine_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleLine" ADD CONSTRAINT "PartSaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleLine" ADD CONSTRAINT "PartSaleLine_partsSaleId_fkey" FOREIGN KEY ("partsSaleId") REFERENCES "PartsSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartSaleLine" ADD CONSTRAINT "PartSaleLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SparePart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
