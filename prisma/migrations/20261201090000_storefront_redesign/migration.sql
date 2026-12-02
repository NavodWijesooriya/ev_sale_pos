-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "mapUrl" TEXT,
ADD COLUMN     "openingHours" TEXT,
ADD COLUMN     "showOnWebsite" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "whatsappNumber" TEXT;

-- AlterTable
ALTER TABLE "VehicleModel" ADD COLUMN     "colors" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "description" TEXT,
ADD COLUMN     "galleryUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "showOnWebsite" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tagline" TEXT;

-- CreateTable
CREATE TABLE "StorefrontSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "accentColor" TEXT NOT NULL DEFAULT '#0f766e',
    "tagline" TEXT,
    "heroSlides" JSONB NOT NULL DEFAULT '[]',
    "spotlight" JSONB,
    "whyUs" JSONB NOT NULL DEFAULT '[]',
    "socialLinks" JSONB NOT NULL DEFAULT '{}',
    "emiRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 12,
    "emiTermMonths" INTEGER NOT NULL DEFAULT 48,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorefrontSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StorefrontSettings_organizationId_key" ON "StorefrontSettings"("organizationId");

-- AddForeignKey
ALTER TABLE "StorefrontSettings" ADD CONSTRAINT "StorefrontSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

