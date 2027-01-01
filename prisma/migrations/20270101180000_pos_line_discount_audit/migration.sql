-- POS v3 per-line discount audit. ADDITIVE ONLY: nullable/defaulted columns.
-- InvoiceItem.price/amount now store FINAL charged values; these columns
-- keep the original unit price and total discount per line for staff only.
-- v2 ignores them and keeps working on the same database.
ALTER TABLE "InvoiceItem" ADD COLUMN "originalPrice" INTEGER;
ALTER TABLE "InvoiceItem" ADD COLUMN "discountAmount" INTEGER NOT NULL DEFAULT 0;
