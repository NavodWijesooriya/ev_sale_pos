-- AlterTable
ALTER TABLE "AdvanceTransfer" ADD COLUMN     "fromVehicleId" TEXT,
ADD COLUMN     "fromVehicleLabel" TEXT,
ADD COLUMN     "toVehicleId" TEXT,
ADD COLUMN     "toVehicleLabel" TEXT;

-- CreateTable
CREATE TABLE "AdvanceVehicleChange" (
    "id" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "fromVehicleId" TEXT,
    "toVehicleId" TEXT,
    "fromLabel" TEXT NOT NULL,
    "toLabel" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT,
    "changedByName" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdvanceVehicleChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdvanceVehicleChange_advanceId_changedAt_idx" ON "AdvanceVehicleChange"("advanceId", "changedAt");

-- AddForeignKey
ALTER TABLE "AdvanceVehicleChange" ADD CONSTRAINT "AdvanceVehicleChange_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "AdvancePayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
