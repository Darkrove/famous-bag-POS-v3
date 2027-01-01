"use client";

import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  LABEL_PRESETS,
  labelTooNarrow,
  sanitizeLabelSettings,
  type LabelMode,
  type LabelSettings,
} from "@/lib/label-settings";
import type { PosProduct } from "@/lib/pos-types";
import { ProductLabel, SAMPLE_LABEL_PRODUCT } from "@/components/pos/product-label";

/**
 * All barcode sticker options + live preview. Used in Settings (saved
 * defaults) and Product Master (per-print override).
 */
export function LabelSettingsFields({
  settings,
  onChange,
  previewProduct,
  disabled = false,
  idPrefix = "label",
  extraCopiesControl,
}: {
  settings: LabelSettings;
  onChange: (next: LabelSettings) => void;
  previewProduct?: PosProduct;
  disabled?: boolean;
  idPrefix?: string;
  /** Optional node rendered in the copies slot (Product Master "Apply to all"). */
  extraCopiesControl?: React.ReactNode;
}) {
  const patch = (p: Partial<LabelSettings>) =>
    onChange(sanitizeLabelSettings({ ...settings, ...p }));
  const tooNarrow = labelTooNarrow(settings);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${idPrefix}-preset`}>Sticker size</Label>
        <Select
          value={settings.preset}
          disabled={disabled}
          onValueChange={(id) => {
            const preset = LABEL_PRESETS.find((x) => x.id === id);
            if (!preset) return;
            patch(
              id === "custom"
                ? { preset: "custom" }
                : { preset: id, widthMm: preset.widthMm, heightMm: preset.heightMm, mode: preset.mode },
            );
          }}
        >
          <SelectTrigger id={`${idPrefix}-preset`} className="h-11 py-2.5">
            <SelectValue placeholder="Select sticker size" />
          </SelectTrigger>
          <SelectContent>
            {LABEL_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-mode`}>Printer type</Label>
        <Select
          value={settings.mode}
          disabled={disabled}
          onValueChange={(mode) => patch({ mode: mode as LabelMode })}
        >
          <SelectTrigger id={`${idPrefix}-mode`} className="h-11 py-2.5">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="thermal">Thermal roll (1 label / page)</SelectItem>
            <SelectItem value="sheet">A4 sheet (grid)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-copies`}>Copies each (default)</Label>
        {extraCopiesControl ?? (
          <Input
            id={`${idPrefix}-copies`}
            type="number"
            inputMode="numeric"
            min={0}
            max={200}
            disabled={disabled}
            value={settings.copiesDefault}
            onChange={(e) => patch({ copiesDefault: Number(e.target.value) })}
            className="h-11 py-2.5"
          />
        )}
      </div>
      {(
        [
          ["width", "Width (mm)", "widthMm", 25, 120],
          ["height", "Height (mm)", "heightMm", 15, 100],
          ["gap", "Gap between labels (mm)", "gapMm", 0, 10],
          ["margin", "Inner margin (mm)", "marginMm", 0, 10],
        ] as const
      ).map(([id, label, key, min, max]) => (
        <div key={id} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${id}`}>{label}</Label>
          <Input
            id={`${idPrefix}-${id}`}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step="0.5"
            disabled={disabled}
            value={settings[key]}
            onChange={(e) =>
              patch({ preset: "custom", [key]: Number(e.target.value) } as Partial<LabelSettings>)
            }
            className="h-11 py-2.5"
          />
        </div>
      ))}
      <div className="space-y-3 sm:col-span-2 lg:col-span-4">
        <p className="text-sm font-medium">Show on sticker</p>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {(
            [
              ["showShopName", "Shop name"],
              ["showCategory", "Category"],
              ["showPrice", "Price"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <Switch
                checked={settings[key]}
                disabled={disabled}
                onCheckedChange={(checked) => patch({ [key]: checked } as Partial<LabelSettings>)}
                aria-label={`Show ${label.toLowerCase()} on sticker`}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div className="space-y-2 sm:col-span-2 lg:col-span-4">
        <p className="text-sm font-medium">
          Live preview — {settings.widthMm} × {settings.heightMm} mm
        </p>
        <div className="overflow-x-auto rounded-md bg-muted/40 p-3">
          <ProductLabel product={previewProduct ?? SAMPLE_LABEL_PRODUCT} settings={settings} />
        </div>
        {tooNarrow ? (
          <Alert>
            <AlertDescription>
              ⚠ This width may be too narrow for reliable EAN-13 scanning. Use at least
              ~38 mm wide (or reduce inner margin), print one test label and scan it
              before bulk printing.
            </AlertDescription>
          </Alert>
        ) : null}
        <p className="text-xs text-muted-foreground">
          In the print dialog: choose the label printer, paper ={" "}
          {settings.mode === "thermal"
            ? `${settings.widthMm} × ${settings.heightMm} mm`
            : "A4"}
          , scale 100% (not Fit), margins None, headers/footers off.
        </p>
      </div>
    </div>
  );
}
