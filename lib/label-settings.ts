/**
 * Barcode label / sticker settings — shared by Settings page (saved
 * defaults, admin) and Product Master label printing (per-print override).
 * Persisted server-side in the `app_settings` table under LABEL_SETTINGS_KEY_DB;
 * localStorage is only a pre-migration / offline fallback cache.
 */

export type LabelMode = "thermal" | "sheet";
export type LabelTemplate = "standard" | "price-tag" | "compact" | "product-price";
export type LabelOrientation = "landscape" | "portrait";
export type LabelPricePosition = "top" | "bottom" | "left" | "right";
export type LabelTextAlign = "left" | "center";
export type LabelBarcodePosition = "top" | "bottom";

export interface LabelSettings {
  preset: string;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  marginMm: number;
  mode: LabelMode;
  /** Default value for "Copies each" when printing labels. */
  copiesDefault: number;
  showShopName: boolean;
  showCategory: boolean;
  showPrice: boolean;
  showProductName: boolean;
  showCode: boolean;
  showBarcodeNumber: boolean;
  template: LabelTemplate;
  orientation: LabelOrientation;
  pricePosition: LabelPricePosition;
  textAlign: LabelTextAlign;
  barcodePosition: LabelBarcodePosition;
  /** Percentage multipliers, 50–200. */
  priceFontScale: number;
  productFontScale: number;
  /** Barcode height as % of label height; width as % of printable width. */
  barcodeHeightPct: number;
  barcodeWidthPct: number;
  showBorder: boolean;
}

export const LABEL_PRESETS: {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  mode: LabelMode;
}[] = [
  { id: "50x30", label: "50 × 30 mm (thermal, default)", widthMm: 50, heightMm: 30, mode: "thermal" },
  { id: "50x25", label: "50 × 25 mm (thermal)", widthMm: 50, heightMm: 25, mode: "thermal" },
  { id: "40x30", label: "40 × 30 mm (thermal)", widthMm: 40, heightMm: 30, mode: "thermal" },
  { id: "38x25", label: "38 × 25 mm (thermal, small)", widthMm: 38, heightMm: 25, mode: "thermal" },
  { id: "60x40", label: "60 × 40 mm (thermal)", widthMm: 60, heightMm: 40, mode: "thermal" },
  { id: "75x50", label: "75 × 50 mm (thermal)", widthMm: 75, heightMm: 50, mode: "thermal" },
  { id: "100x50", label: "100 × 50 mm (thermal)", widthMm: 100, heightMm: 50, mode: "thermal" },
  { id: "a4-50x30", label: "A4 sheet — 50 × 30 mm labels", widthMm: 50, heightMm: 30, mode: "sheet" },
  { id: "a4-70x37", label: "A4 sheet — 70 × 37 mm labels", widthMm: 70, heightMm: 37, mode: "sheet" },
  { id: "custom", label: "Custom size…", widthMm: 50, heightMm: 30, mode: "thermal" },
];

export const DEFAULT_LABEL_SETTINGS: LabelSettings = {
  preset: "50x30",
  widthMm: 50,
  heightMm: 30,
  gapMm: 2,
  marginMm: 2,
  mode: "thermal",
  copiesDefault: 1,
  showShopName: true,
  showCategory: true,
  showPrice: true,
  showProductName: true,
  showCode: true,
  showBarcodeNumber: true,
  template: "standard",
  orientation: "landscape",
  pricePosition: "bottom",
  textAlign: "center",
  barcodePosition: "bottom",
  priceFontScale: 100,
  productFontScale: 100,
  barcodeHeightPct: 30,
  barcodeWidthPct: 100,
  showBorder: false,
};

/** localStorage fallback cache key (pre-migration / no saved DB settings). */
export const LABEL_SETTINGS_STORAGE_KEY = "famous-bag-label-settings-v1";
/** Row key in the `app_settings` table. */
export const LABEL_SETTINGS_DB_KEY = "barcode_label_settings";

export const clampNum = (v: number, min: number, max: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function sanitizeLabelSettings(
  raw: Partial<LabelSettings> | null | undefined,
): LabelSettings {
  const base = { ...DEFAULT_LABEL_SETTINGS, ...(raw ?? {}) };
  return {
    preset: LABEL_PRESETS.some((x) => x.id === base.preset) ? base.preset : "custom",
    widthMm: clampNum(Number(base.widthMm), 25, 120, 50),
    heightMm: clampNum(Number(base.heightMm), 15, 100, 30),
    gapMm: clampNum(Number(base.gapMm), 0, 10, 2),
    marginMm: clampNum(Number(base.marginMm), 0, 10, 2),
    mode: base.mode === "sheet" ? "sheet" : "thermal",
    copiesDefault: Math.floor(clampNum(Number(base.copiesDefault), 0, 200, 1)),
    showShopName: base.showShopName !== false,
    showCategory: base.showCategory !== false,
    showPrice: base.showPrice !== false,
    showProductName: base.showProductName !== false,
    showCode: base.showCode !== false,
    showBarcodeNumber: base.showBarcodeNumber !== false,
    template: (["standard", "price-tag", "compact", "product-price"] as const).includes(base.template as LabelTemplate) ? base.template : "standard",
    orientation: base.orientation === "portrait" ? "portrait" : "landscape",
    pricePosition: (["top", "bottom", "left", "right"] as const).includes(base.pricePosition as LabelPricePosition) ? base.pricePosition : "bottom",
    textAlign: base.textAlign === "left" ? "left" : "center",
    barcodePosition: base.barcodePosition === "top" ? "top" : "bottom",
    priceFontScale: clampNum(Number(base.priceFontScale), 50, 200, 100),
    productFontScale: clampNum(Number(base.productFontScale), 50, 200, 100),
    barcodeHeightPct: clampNum(Number(base.barcodeHeightPct), 10, 60, 30),
    barcodeWidthPct: clampNum(Number(base.barcodeWidthPct), 40, 100, 100),
    showBorder: base.showBorder === true,
  };
}

/** Physical size after orientation: portrait swaps width/height (rotate 90°). */
export function effectiveLabelSize(settings: LabelSettings): { widthMm: number; heightMm: number } {
  return settings.orientation === "portrait"
    ? { widthMm: settings.heightMm, heightMm: settings.widthMm }
    : { widthMm: settings.widthMm, heightMm: settings.heightMm };
}

/** EAN-13 needs roughly this much printable width to scan reliably. */
export function labelTooNarrow(settings: LabelSettings): boolean {
  return effectiveLabelSize(settings).widthMm - settings.marginMm * 2 < 34;
}
