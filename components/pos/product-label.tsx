"use client";

import * as React from "react";

import { ean13Bars, isValidEan13 } from "@/lib/barcode";
import { clampNum, effectiveLabelSize, type LabelSettings } from "@/lib/label-settings";
import type { PosProduct } from "@/lib/pos-types";

export const LABEL_SHOP_NAME = "Famous Bag House";

export const formatLabelPrice = (value: number) =>
  `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value)}`;

/** EAN-13 bars as SVG rects (consecutive modules merged into one rect). */
export function BarcodeSvg({
  code,
  heightMm = 9,
  widthPct = 100,
}: {
  code: string;
  heightMm?: number;
  widthPct?: number;
}) {
  const bars = ean13Bars(code);
  if (!bars) return null;
  const quietZone = 9;
  const width = bars.length + quietZone * 2;
  const rects: React.ReactNode[] = [];
  let runStart: number | null = null;
  for (let i = 0; i <= bars.length; i++) {
    const isBar = i < bars.length && bars[i];
    if (isBar && runStart === null) runStart = i;
    if (!isBar && runStart !== null) {
      rects.push(
        <rect key={runStart} x={runStart + quietZone} y={0} width={i - runStart} height={40} fill="#000" />,
      );
      runStart = null;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${width} 40`}
      style={{ height: `${heightMm}mm`, width: `${widthPct}%` }}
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
  const { widthMm: w, heightMm: h } = effectiveLabelSize(settings);
  const pad = Math.min(settings.marginMm, Math.max(0.5, w * 0.06));
  const compactH = h < 26;
  const template = settings.template;
  const align = settings.textAlign;
  const alignCls = align === "left" ? "items-start text-left" : "items-center text-center";
  const shopPt = clampNum(h * 0.24, 5.5, 9, 7);
  const namePt = clampNum(Math.min(w * 0.18, h * 0.3), 6.5, 12, 8) * (settings.productFontScale / 100);
  const pricePt =
    clampNum(h * (template === "price-tag" ? 0.52 : 0.36), 8, 24, 10) *
    (settings.priceFontScale / 100);
  const codePt = clampNum(w * 0.15, 5.5, 9, 7);
  const barcodeMm = clampNum((h * settings.barcodeHeightPct) / 100, 4, 30, 9);

  const showShop = settings.showShopName && template === "standard" && !compactH;
  const showProduct =
    settings.showProductName && template !== "compact";
  const showCategory =
    settings.showCategory && template === "standard" && !compactH && !!product.category;
  const showPrice = settings.showPrice;
  const showCode =
    settings.showCode && template !== "compact" && !!(product.purchaseCode || product.dealerCode);
  const codeText = product.purchaseCode || product.dealerCode;

  const priceBlock = showPrice ? (
    template === "price-tag" ? (
      <div
        className="inline-flex flex-col items-center border-2 border-black px-2 py-0.5 leading-none"
        style={{ minWidth: "42%" }}
      >
        <span className="font-bold uppercase tracking-[0.25em]" style={{ fontSize: `${Math.max(5, codePt * 0.8)}pt` }}>
          Price
        </span>
        <span className="font-black leading-tight" style={{ fontSize: `${pricePt}pt` }}>
          {formatLabelPrice(product.sellingPrice)}
        </span>
      </div>
    ) : (
      <p className="max-w-full truncate font-black leading-tight" style={{ fontSize: `${pricePt}pt` }}>
        {formatLabelPrice(product.sellingPrice)}
        {showCategory ? (
          <span className="ml-2 font-normal text-neutral-600" style={{ fontSize: `${codePt}pt` }}>
            {product.category}
          </span>
        ) : null}
      </p>
    )
  ) : null;

  const barcodeBlock = valid ? (
    <div className={`flex w-full flex-col ${alignCls}`}>
      <BarcodeSvg code={product.barcode} heightMm={barcodeMm} widthPct={settings.barcodeWidthPct} />
      {settings.showBarcodeNumber ? (
        <p className="max-w-full truncate font-mono leading-tight tracking-[0.14em]" style={{ fontSize: `${codePt}pt` }}>
          {product.barcode}
        </p>
      ) : null}
    </div>
  ) : (
    <p className="break-all font-mono font-bold leading-tight" style={{ fontSize: `${Math.min(pricePt, 14)}pt` }}>
      {product.barcode}
    </p>
  );

  const headerBlock = (
    <div className={`flex w-full flex-col ${alignCls}`}>
      {showShop ? (
        <p className="max-w-full truncate font-bold uppercase leading-tight tracking-wide" style={{ fontSize: `${shopPt}pt` }}>
          {LABEL_SHOP_NAME}
        </p>
      ) : null}
      {showProduct ? (
        <p className="line-clamp-2 max-w-full font-semibold leading-tight" style={{ fontSize: `${namePt}pt` }}>
          {product.name}
        </p>
      ) : null}
      {showCode ? (
        <p className="max-w-full truncate font-mono leading-tight text-neutral-700" style={{ fontSize: `${codePt}pt` }}>
          {codeText}
        </p>
      ) : null}
    </div>
  );

  const sidePrice = settings.pricePosition === "left" || settings.pricePosition === "right";
  const mainColumn = (
    <div className={`flex min-w-0 flex-1 flex-col justify-between gap-0.5 ${alignCls}`}>
      {settings.barcodePosition === "top" ? barcodeBlock : null}
      {headerBlock}
      {!sidePrice && settings.pricePosition === "top" ? priceBlock : null}
      {settings.barcodePosition === "bottom" ? barcodeBlock : null}
      {!sidePrice && settings.pricePosition === "bottom" ? priceBlock : null}
    </div>
  );

  return (
    <div
      className={`pos-label flex shrink-0 overflow-hidden bg-white text-black ${
        settings.showBorder || template === "price-tag"
          ? "rounded-sm border-2 border-black"
          : "rounded-sm border border-dashed border-neutral-300"
      } ${sidePrice ? "flex-row items-stretch gap-1" : "flex-col"}`}
      style={{
        width: `${w}mm`,
        height: `${h}mm`,
        padding: `${Math.max(0.8, pad * 0.75)}mm ${pad}mm`,
      }}
    >
      {sidePrice && settings.pricePosition === "left" ? (
        <div className="flex shrink-0 items-center justify-center">{priceBlock}</div>
      ) : null}
      {mainColumn}
      {sidePrice && settings.pricePosition === "right" ? (
        <div className="flex shrink-0 items-center justify-center">{priceBlock}</div>
      ) : null}
    </div>
  );
}

export const SAMPLE_LABEL_PRODUCT: PosProduct = {
  id: "sample",
  barcode: "2000000000015",
  name: "Safari Trolley Bag 65cm",
  category: "Trolley Bag",
  dealerCode: "Luggage King",
  purchaseCode: "ECBB",
  sellingPrice: 2499,
  stockQty: 1,
  lowStockThreshold: 3,
  active: true,
};
