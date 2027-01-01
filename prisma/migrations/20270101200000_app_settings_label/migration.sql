-- POS v3 app settings. ADDITIVE ONLY: new key/value table for shop-wide
-- settings (barcode label/sticker defaults). v2 ignores it.
-- Until this runs, label settings fall back to device localStorage.
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);
