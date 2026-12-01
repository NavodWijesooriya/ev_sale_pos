-- DropIndex
DROP INDEX "SupplierBikePayment_payableId_idx";

-- CreateIndex
CREATE INDEX "GRNItem_vehicleId_idx" ON "GRNItem"("vehicleId");

-- CreateIndex
CREATE INDEX "GRNItem_grnId_idx" ON "GRNItem"("grnId");

-- CreateIndex
CREATE INDEX "Sale_vehicleId_status_idx" ON "Sale"("vehicleId", "status");

-- CreateIndex
CREATE INDEX "Sale_organizationId_saleDate_idx" ON "Sale"("organizationId", "saleDate");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_payableId_status_idx" ON "SupplierBikePayment"("payableId", "status");

-- CreateIndex
CREATE INDEX "SupplierBikePayment_organizationId_status_paymentDate_idx" ON "SupplierBikePayment"("organizationId", "status", "paymentDate");
