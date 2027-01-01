-- Famous Bag POS v3 scan-to-bill. ADDITIVE ONLY: new table + nullable/defaulted
-- columns. v2 (bag-bee-v2) keeps working on the same database unchanged.
CREATE TABLE "product_master" (
    "id" TEXT NOT NULL,
    "barcode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "dealerCode" TEXT NOT NULL,
    "purchaseCode" TEXT NOT NULL,
    "sellingPrice" INTEGER NOT NULL,
    "stockQty" INTEGER NOT NULL DEFAULT 0,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 3,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_master_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_master_barcode_key" ON "product_master"("barcode");
CREATE INDEX "product_master_active_idx" ON "product_master"("active");
ALTER TABLE "Invoice" ADD COLUMN "discountAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Invoice" ADD COLUMN "amountTendered" INTEGER;
ALTER TABLE "Invoice" ADD COLUMN "changeReturned" INTEGER;
ALTER TABLE "InvoiceItem" ADD COLUMN "productMasterId" TEXT;
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_productMasterId_fkey"
  FOREIGN KEY ("productMasterId") REFERENCES "product_master"("id") ON DELETE SET NULL ON UPDATE CASCADE;
