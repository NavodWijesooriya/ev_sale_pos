/*
  Warnings:

  - You are about to drop the column `financed` on the `PartSaleLine` table. All the data in the column will be lost.
  - You are about to drop the column `partsFinanced` on the `Sale` table. All the data in the column will be lost.

  Both were always 0 / false: finance covers the bike only, so parts are never put on the finance amount.
*/
-- AlterTable
ALTER TABLE "PartSaleLine" DROP COLUMN "financed";

-- AlterTable
ALTER TABLE "Sale" DROP COLUMN "partsFinanced";
