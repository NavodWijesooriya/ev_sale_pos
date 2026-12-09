-- AlterTable
ALTER TABLE "InsuranceCompany" ADD COLUMN     "fullInsuranceCommission" DOUBLE PRECISION NOT NULL DEFAULT 2000;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "insurancePolicyNo" TEXT;

-- Keep what the owner had configured: every existing company starts at the organisation's old Full insurance commission.
UPDATE "InsuranceCompany" ic
SET "fullInsuranceCommission" = cs."fullInsuranceCommission"
FROM "CommissionSettings" cs
WHERE cs."organizationId" = ic."organizationId";
