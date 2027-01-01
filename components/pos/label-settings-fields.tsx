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
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  effectiveLabelSize,
  LABEL_PRESETS,
  labelTooNarrow,
  sanitizeLabelSettings,
  type LabelMode,
  type LabelSettings,
} from "@/lib/label-settings";
import { downloadLabelPng, mmToPx203 } from "@/lib/label-export";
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
          ["template", "Layout template", settings.template, [
            ["standard", "Standard — shop / product / price / barcode"],
            ["price-tag", "Price Tag — bordered PRICE box + barcode (Helett style)"],
            ["compact", "Compact — price + barcode only"],
            ["product-price", "Product + Price"],
          ]],
          ["orientation", "Orientation", settings.orientation, [
            ["landscape", "Landscape"],
            ["portrait", "Portrait (rotate 90°)"],
          ]],
          ["pricePosition", "Price position", settings.pricePosition, [
            ["bottom", "Bottom"], ["top", "Top"], ["left", "Left"], ["right", "Right"],
          ]],
          ["barcodePosition", "Barcode position", settings.barcodePosition, [
            ["bottom", "Bottom"], ["top", "Top"],
          ]],
          ["textAlign", "Text alignment", settings.textAlign, [
            ["center", "Center"], ["left", "Left"],
          ]],
        ] as const
      ).map(([key, label, value, options]) => (
        <div key={key} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${key}`}>{label}</Label>
          <Select
            value={value}
            disabled={disabled}
            onValueChange={(v) =>
              patch({
                [key]: v,
                ...(key === "template" && v === "price-tag" ? { showBorder: true } : {}),
              } as Partial<LabelSettings>)
            }
          >
            <SelectTrigger id={`${idPrefix}-${key}`} className="h-11 py-2.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map(([v, l]) => (
                <SelectItem key={v} value={v}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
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
              ["showProductName", "Product name"],
              ["showCategory", "Category"],
              ["showPrice", "Price"],
              ["showCode", "Code (purchase/dealer)"],
              ["showBarcodeNumber", "Barcode number"],
              ["showBorder", "Border"],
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
      {(
        [
          ["priceFontScale", "Price font size", 50, 200, "%"],
          ["productFontScale", "Product font size", 50, 200, "%"],
          ["barcodeHeightPct", "Barcode height", 10, 60, "% of label"],
          ["barcodeWidthPct", "Barcode width", 40, 100, "% of printable"],
        ] as const
      ).map(([key, label, min, max, unit]) => (
        <div key={key} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${key}`}>
            {label}: {Math.round(settings[key])}{unit}
          </Label>
          <Slider
            id={`${idPrefix}-${key}`}
            min={min}
            max={max}
            step={5}
            disabled={disabled}
            value={[settings[key]]}
            onValueChange={([v]) => patch({ [key]: v } as Partial<LabelSettings>)}
            aria-label={label}
            className="py-3"
          />
        </div>
      ))}
      <div className="space-y-2 sm:col-span-2 lg:col-span-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">
            Live preview — {effectiveLabelSize(settings).widthMm} × {effectiveLabelSize(settings).heightMm} mm
            {" "}({mmToPx203(effectiveLabelSize(settings).widthMm)} × {mmToPx203(effectiveLabelSize(settings).heightMm)} px @ 203 DPI)
          </p>
          <Button
            type="button"
            variant="outline"
            className="px-4 py-2.5"
            onClick={() =>
              void downloadLabelPng(previewProduct ?? SAMPLE_LABEL_PRODUCT, settings)
                .then(() => toast.success("Label PNG downloaded — import it in WePrint / OpenLabel."))
                .catch(() => toast.error("PNG export failed in this browser."))
            }
          >
            Download label PNG (203 DPI)
          </Button>
        </div>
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
            ? `${effectiveLabelSize(settings).widthMm} × ${effectiveLabelSize(settings).heightMm} mm`
            : "A4"}
          , scale 100% (not Fit), margins None, headers/footers off.
          Helett-type Bluetooth printer (58 mm max, 203 DPI): iPhone browser
          cannot print to it directly — download the PNG and import/print it
          from the WePrint / OpenLabel app at the same sticker size; on
          Windows/Mac use the USB driver with this page&apos;s Print button.
        </p>
      </div>
    </div>
  );
}
