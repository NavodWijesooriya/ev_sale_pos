-- A new enum value cannot be used in the transaction that adds it, so it gets its own migration.
ALTER TYPE "PartsMarginRule" ADD VALUE IF NOT EXISTS 'SUPPLIER_COMMISSION';
