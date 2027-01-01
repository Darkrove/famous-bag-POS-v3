/**
 * Barcode label / sticker settings — shared by Settings page (saved
 * defaults, admin) and Product Master label printing (per-print override).
 * Persisted server-side in the `app_settings` table under LABEL_SETTINGS_KEY_DB;
 * localStorage is only a pre-migration / offline fallback cache.
 */

export type LabelMode = "thermal" | "sheet";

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
  };
}

/** EAN-13 needs roughly this much printable width to scan reliably. */
export function labelTooNarrow(settings: LabelSettings): boolean {
  return settings.widthMm - settings.marginMm * 2 < 34;
}
