/**
 * Export barcode labels as PNG at exactly 203 DPI (Helett H65C-type
 * thermal printers) for import into the WePrint / OpenLabel phone app —
 * iPhone Safari cannot Bluetooth-print directly, so the image is the
 * bridge. Canvas rendering mirrors ProductLabel's templates/positions.
 */
import { ean13Bars, isValidEan13 } from "@/lib/barcode";
import { effectiveLabelSize, type LabelSettings } from "@/lib/label-settings";
import type { PosProduct } from "@/lib/pos-types";

export const LABEL_DPI = 203;
const SHOP_NAME = "Famous Bag House";
export const mmToPx203 = (mm: number) => Math.round((mm / 25.4) * LABEL_DPI);

const priceText = (v: number) =>
  `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(v)}`;

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startPx: number,
  weight: string,
  family = "Arial, sans-serif",
): number {
  let size = startPx;
  while (size > 8) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

export function renderLabelCanvas(product: PosProduct, settings: LabelSettings): HTMLCanvasElement {
  const { widthMm: wMm, heightMm: hMm } = effectiveLabelSize(settings);
  const W = mmToPx203(wMm);
  const H = mmToPx203(hMm);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  ctx.textBaseline = "top";

  const pad = Math.max(6, mmToPx203(Math.min(settings.marginMm, Math.max(0.5, wMm * 0.06))));
  if (settings.showBorder || settings.template === "price-tag") {
    ctx.lineWidth = Math.max(2, Math.round(W * 0.006));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth);
  }

  const template = settings.template;
  const alignLeft = settings.textAlign === "left";
  const sidePrice = settings.pricePosition === "left" || settings.pricePosition === "right";
  const priceW = sidePrice ? Math.round(W * 0.36) : W - pad * 2;
  const mainX = sidePrice && settings.pricePosition === "left" ? pad + priceW + 6 : pad;
  const mainW = sidePrice ? W - pad * 2 - priceW - 6 : W - pad * 2;
  const textX = (width: number) => (alignLeft ? mainX : mainX + width / 2);
  ctx.textAlign = alignLeft ? "left" : "center";

  const pt = (points: number) => (points / 72) * LABEL_DPI;
  const namePx = pt(Math.min(12, Math.max(6.5, Math.min(wMm * 0.18, hMm * 0.3)))) * (settings.productFontScale / 100);
  const pricePx =
    pt(Math.min(24, Math.max(8, hMm * (template === "price-tag" ? 0.52 : 0.36)))) *
    (settings.priceFontScale / 100);
  const smallPx = pt(Math.min(9, Math.max(5.5, wMm * 0.15)));
  const barcodeH = Math.max(20, Math.round((H * settings.barcodeHeightPct) / 100));

  type Block = { height: number; draw: (y: number) => void };
  const blocks: Block[] = [];

  const header: Block = {
    height: 0,
    draw: (y) => {
      let cy = y;
      if (settings.showShopName && template === "standard" && hMm >= 26) {
        fitFont(ctx, SHOP_NAME.toUpperCase(), mainW, pt(8), "700");
        ctx.fillText(truncate(ctx, SHOP_NAME.toUpperCase(), mainW), textX(mainW), cy);
        cy += pt(8) * 1.25;
      }
      if (settings.showProductName && template !== "compact") {
        fitFont(ctx, product.name, mainW, namePx, "600");
        ctx.fillText(truncate(ctx, product.name, mainW), textX(mainW), cy);
        cy += namePx * 1.25;
      }
      const code = product.purchaseCode || product.dealerCode;
      if (settings.showCode && template !== "compact" && code) {
        fitFont(ctx, code, mainW, smallPx, "400", "monospace");
        ctx.fillText(truncate(ctx, code, mainW), textX(mainW), cy);
      }
    },
  };
  header.height =
    (settings.showShopName && template === "standard" && hMm >= 26 ? pt(8) * 1.25 : 0) +
    (settings.showProductName && template !== "compact" ? namePx * 1.25 : 0) +
    (settings.showCode && template !== "compact" && (product.purchaseCode || product.dealerCode)
      ? smallPx * 1.25
      : 0);

  const barcode: Block = {
    height: barcodeH + (settings.showBarcodeNumber && isValidEan13(product.barcode) ? smallPx * 1.3 : 0),
    draw: (y) => {
      const bars = ean13Bars(product.barcode);
      if (!bars) {
        fitFont(ctx, product.barcode, mainW, Math.min(pricePx, pt(14)), "700", "monospace");
        ctx.fillText(truncate(ctx, product.barcode, mainW), textX(mainW), y);
        return;
      }
      const quiet = 9;
      const totalModules = bars.length + quiet * 2;
      const bw = Math.floor((mainW * settings.barcodeWidthPct) / 100);
      const moduleW = bw / totalModules;
      const x0 = alignLeft ? mainX : mainX + (mainW - bw) / 2;
      ctx.fillStyle = "#000";
      bars.forEach((bar, i) => {
        if (bar) ctx.fillRect(x0 + (i + quiet) * moduleW, y, Math.ceil(moduleW), barcodeH);
      });
      if (settings.showBarcodeNumber) {
        ctx.font = `400 ${smallPx}px monospace`;
        ctx.textAlign = "center";
        ctx.fillText(product.barcode, x0 + bw / 2, y + barcodeH + 2);
        ctx.textAlign = alignLeft ? "left" : "center";
      }
    },
  };

  const drawPrice = (x: number, y: number, width: number) => {
    if (!settings.showPrice) return;
    const label = priceText(product.sellingPrice);
    if (template === "price-tag") {
      const boxW = Math.min(width, Math.max(width * 0.55, pricePx * 3.2));
      const boxH = smallPx * 1.3 + pricePx * 1.25 + 8;
      const boxX = alignLeft && !sidePrice ? x : x + (width - boxW) / 2;
      ctx.lineWidth = Math.max(2, Math.round(W * 0.006));
      ctx.strokeRect(boxX, y, boxW, boxH);
      ctx.textAlign = "center";
      ctx.font = `700 ${smallPx * 0.85}px Arial, sans-serif`;
      ctx.fillText("P R I C E", boxX + boxW / 2, y + 4);
      fitFont(ctx, label, boxW - 10, pricePx, "900");
      ctx.fillText(label, boxX + boxW / 2, y + smallPx * 1.3 + 4);
      ctx.textAlign = alignLeft ? "left" : "center";
    } else {
      const suffix =
        settings.showCategory && template === "standard" && product.category
          ? `  ${product.category}`
          : "";
      fitFont(ctx, label + suffix, width, pricePx, "900");
      ctx.fillText(truncate(ctx, label + suffix, width), alignLeft && !sidePrice ? x : x + width / 2, y);
    }
  };
  const priceHeight = template === "price-tag" ? smallPx * 1.3 + pricePx * 1.25 + 8 : pricePx * 1.25;
  const price: Block = { height: settings.showPrice ? priceHeight : 0, draw: (y) => drawPrice(mainX, y, mainW) };

  if (settings.barcodePosition === "top") blocks.push(barcode);
  blocks.push(header);
  if (!sidePrice && settings.pricePosition === "top") blocks.push(price);
  if (settings.barcodePosition === "bottom") blocks.push(barcode);
  if (!sidePrice && settings.pricePosition === "bottom") blocks.push(price);

  const totalH = blocks.reduce((sum, b) => sum + b.height, 0);
  const gap = blocks.length > 1 ? Math.max(2, (H - pad * 2 - totalH) / (blocks.length - 1)) : 0;
  let y = pad + Math.max(0, (H - pad * 2 - totalH - gap * (blocks.length - 1)) / 2);
  for (const block of blocks) {
    if (block.height > 0) block.draw(y);
    y += block.height + gap;
  }
  if (sidePrice && settings.showPrice) {
    const x = settings.pricePosition === "left" ? pad : W - pad - priceW;
    drawPrice(x, Math.max(pad, (H - priceHeight) / 2), priceW);
  }
  return canvas;
}

export const labelPngFilename = (product: PosProduct) =>
  `${product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "label"}-${product.barcode}.png`;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const canvasPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed."))), "image/png"),
  );

export async function downloadLabelPng(product: PosProduct, settings: LabelSettings) {
  downloadBlob(await canvasPng(renderLabelCanvas(product, settings)), labelPngFilename(product));
}

/* Minimal ZIP (store, no compression) so batch export needs no dependency. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export async function downloadLabelsZip(products: PosProduct[], settings: LabelSettings) {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const seen = new Map<string, number>();
  for (const product of products) {
    const png = new Uint8Array(await (await canvasPng(renderLabelCanvas(product, settings))).arrayBuffer());
    let name = labelPngFilename(product);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count > 1) name = name.replace(/\.png$/, `-${count}.png`);
    const nameBytes = encoder.encode(name);
    const crc = crc32(png);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true); // store
    local.setUint32(14, crc, true);
    local.setUint32(18, png.length, true);
    local.setUint32(22, png.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, png);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, png.length, true);
    dir.setUint32(24, png.length, true);
    dir.setUint16(28, nameBytes.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), nameBytes);
    offset += 30 + nameBytes.length + png.length;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, products.length, true);
  end.setUint16(10, products.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const blob = new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/zip",
  });
  downloadBlob(blob, "famous-bag-labels-203dpi.zip");
}
