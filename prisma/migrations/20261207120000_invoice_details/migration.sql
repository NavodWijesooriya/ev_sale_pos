-- AlterTable: legal / tax details printed on invoices (all optional)
ALTER TABLE "Organization" ADD COLUMN     "brNumber" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "invoiceTerms" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "vatNumber" TEXT,
ADD COLUMN     "website" TEXT;
