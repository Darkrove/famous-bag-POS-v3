"use client";

import * as React from "react";

import { ean13Bars, isValidEan13 } from "@/lib/barcode";
import { clampNum, type LabelSettings } from "@/lib/label-settings";
import type { PosProduct } from "@/lib/pos-types";

export const LABEL_SHOP_NAME = "Famous Bag House";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/** EAN-13 bars as SVG rects (consecutive modules merged into one rect). */
export function BarcodeSvg({ code, heightMm = 9 }: { code: string; heightMm?: number }) {
  const bars = ean13Bars(code);
  if (!bars) return null;
  const quietZone = 9; // modules of white space either side, for scanners
  const width = bars.length + quietZone * 2;
  const rects: React.ReactNode[] = [];
  let runStart: number | null = null;
  for (let i = 0; i <= bars.length; i++) {
    const isBar = i < bars.length && bars[i];
    if (isBar && runStart === null) runStart = i;
    if (!isBar && runStart !== null) {
      rects.push(
        <rect
          key={runStart}
          x={runStart + quietZone}
          y={0}
          width={i - runStart}
          height={40}
          fill="#000"
        />,
      );
      runStart = null;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${width} 40`}
      style={{ height: `${heightMm}mm` }}
      className="w-full"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Barcode ${code}`}
    >
      <rect x={0} y={0} width={width} height={40} fill="#fff" />
      {rects}
    </svg>
  );
}

export function ProductLabel({
  product,
  settings,
}: {
  product: PosProduct;
  settings: LabelSettings;
}) {
  const valid = isValidEan13(product.barcode);
  const { widthMm: w, heightMm: h, marginMm } = settings;
  const pad = Math.min(marginMm, Math.max(0.5, w * 0.06));
  const shopPt = clampNum(h * 0.24, 5.5, 9, 7);
  const namePt = clampNum(Math.min(w * 0.18, h * 0.3), 6.5, 12, 8);
  const pricePt = clampNum(h * 0.36, 8, 17, 10);
  const codePt = clampNum(w * 0.15, 5.5, 9, 7);
  const barcodeMm = clampNum(h * 0.3, 5, 20, 9);
  const compact = h < 26;
  const showShop = settings.showShopName && !compact;
  const showCategory = settings.showCategory && !compact && !!product.category;
  const showPriceLine = settings.showPrice || showCategory;
  return (
    <div
      className="pos-label flex shrink-0 flex-col items-center justify-between overflow-hidden rounded-sm border border-dashed border-neutral-300 bg-white text-center text-black"
      style={{ width: `${w}mm`, height: `${h}mm`, padding: `${Math.max(0.8, pad * 0.75)}mm ${pad}mm` }}
    >
      <div className="w-full">
        {showShop ? (
          <p className="truncate font-bold uppercase leading-tight tracking-wide" style={{ fontSize: `${shopPt}pt` }}>
            {LABEL_SHOP_NAME}
          </p>
        ) : null}
        <p className="line-clamp-2 font-medium leading-tight" style={{ fontSize: `${namePt}pt` }}>
          {product.name}
        </p>
      </div>
      {valid ? (
        <div className="w-full">
          <BarcodeSvg code={product.barcode} heightMm={barcodeMm} />
          <p className="truncate font-mono leading-tight tracking-[0.18em]" style={{ fontSize: `${codePt}pt` }}>
            {product.barcode}
          </p>
        </div>
      ) : (
        <p className="break-all font-mono font-bold leading-tight" style={{ fontSize: `${pricePt}pt` }}>
          {product.barcode}
        </p>
      )}
      {showPriceLine ? (
        <p className="max-w-full truncate font-bold leading-tight" style={{ fontSize: `${pricePt}pt` }}>
          {settings.showPrice ? inr.format(product.sellingPrice) : null}
          {showCategory ? (
            <span className="ml-2 font-normal text-neutral-600" style={{ fontSize: `${codePt}pt` }}>
              {product.category}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export const SAMPLE_LABEL_PRODUCT: PosProduct = {
  id: "sample",
  barcode: "2000000000015",
  name: "Sample Product Name",
  category: "Trolley Bag",
  dealerCode: "",
  purchaseCode: "",
  sellingPrice: 2499,
  stockQty: 1,
  lowStockThreshold: 3,
  active: true,
};
