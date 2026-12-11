-- AlterTable
ALTER TABLE "SparePart" ADD COLUMN     "compatibleModelIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
