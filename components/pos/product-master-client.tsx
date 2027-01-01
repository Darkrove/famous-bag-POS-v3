"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, FileArchive, Minus, Pencil, Plus, Printer, Search } from "lucide-react";

import { toast } from "sonner";

import { adjustPosStock, upsertPosProduct } from "@/actions/pos";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { generateInternalBarcode, isValidEan13 } from "@/lib/barcode";
import {
  clampNum,
  DEFAULT_LABEL_SETTINGS,
  effectiveLabelSize,
  LABEL_SETTINGS_STORAGE_KEY,
  sanitizeLabelSettings,
  type LabelSettings,
} from "@/lib/label-settings";
import { LabelSettingsFields } from "@/components/pos/label-settings-fields";
import { downloadLabelPng, downloadLabelsZip } from "@/lib/label-export";
import { ProductLabel } from "@/components/pos/product-label";
import type { PosProduct, PosProductInput } from "@/lib/pos-types";

const NO_DEALER = "__none";

/** Dropdown options from the DB table, keeping a legacy current value selectable. */
function withCurrent(options: string[], current: string): string[] {
  const value = current.trim();
  return value && !options.includes(value) ? [...options, value] : options;
}
const MAX_LABELS_PER_PRODUCT = 200;

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

interface ProductFormState {
  id?: string;
  barcode: string;
  name: string;
  category: string;
  dealerCode: string;
  purchaseCode: string;
  sellingPrice: string;
  stockQty: string;
  lowStockThreshold: string;
  active: boolean;
}

const EMPTY_FORM: ProductFormState = {
  barcode: "",
  name: "",
  category: "",
  dealerCode: "",
  purchaseCode: "",
  sellingPrice: "",
  stockQty: "0",
  lowStockThreshold: "3",
  active: true,
};

function toForm(p: PosProduct): ProductFormState {
  return {
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    category: p.category,
    dealerCode: p.dealerCode,
    purchaseCode: p.purchaseCode,
    sellingPrice: String(p.sellingPrice),
    stockQty: String(p.stockQty),
    lowStockThreshold: String(p.lowStockThreshold),
    active: p.active,
  };
}

export function ProductMasterClient({
  products,
  categories,
  dealers,
  initialLabelSettings = DEFAULT_LABEL_SETTINGS,
  labelSettingsSource = "none",
}: {
  products: PosProduct[];
  categories: string[];
  dealers: string[];
  /** Saved shop defaults from Settings (DB); overrides here are per print run. */
  initialLabelSettings?: LabelSettings;
  labelSettingsSource?: "database" | "none";
}) {
  const router = useRouter();
  const [rows, setRows] = React.useState<PosProduct[]>(products);
  const [search, setSearch] = React.useState("");
  const [lowStockOnly, setLowStockOnly] = React.useState(false);
  const [form, setForm] = React.useState<ProductFormState | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [labelQty, setLabelQty] = React.useState<Record<string, number>>({});
  const [labelSettings, setLabelSettings] = React.useState<LabelSettings>(initialLabelSettings);
  const [copiesEach, setCopiesEach] = React.useState(String(initialLabelSettings.copiesDefault));
  // No saved DB defaults yet: fall back to this device's last used size.
  React.useEffect(() => {
    if (labelSettingsSource === "database") return;
    try {
      const saved = window.localStorage.getItem(LABEL_SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = sanitizeLabelSettings(JSON.parse(saved) as Partial<LabelSettings>);
        setLabelSettings(parsed);
        setCopiesEach(String(parsed.copiesDefault));
      }
    } catch { /* keep defaults */ }
  }, [labelSettingsSource]);
  // Cache overrides on this device (fallback only; saved defaults live in Settings).
  React.useEffect(() => {
    try { window.localStorage.setItem(LABEL_SETTINGS_STORAGE_KEY, JSON.stringify(labelSettings)); } catch { /* ignore */ }
  }, [labelSettings]);
  const formRef = React.useRef<HTMLDivElement | null>(null);

  // Server data wins whenever the page refreshes.
  React.useEffect(() => {
    setRows(products);
  }, [products]);

  const qtyFor = React.useCallback(
    (p: PosProduct): number =>
      labelQty[p.id] ?? (p.stockQty > 0 ? Math.min(p.stockQty, MAX_LABELS_PER_PRODUCT) : 1),
    [labelQty],
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((p) => {
      if (lowStockOnly && p.stockQty > p.lowStockThreshold) return false;
      if (!q) return true;
      return [p.barcode, p.name, p.category, p.dealerCode, p.purchaseCode]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rows, search, lowStockOnly]);

  const labelProducts = React.useMemo(
    () =>
      rows.flatMap((p) =>
        Array.from({ length: qtyFor(p) }, (_, i) => ({
          key: `${p.id}-${i}`,
          product: p,
        })),
      ),
    [rows, qtyFor],
  );

  function openForm(next: ProductFormState) {
    setForm(next);
    setError(null);
    setNotice(null);
    // Let the card render, then bring it into view (mobile especially).
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function patchForm(patch: Partial<ProductFormState>) {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function handleGenerateBarcode() {
    if (!form) return;
    const taken = new Set(
      rows.filter((p) => p.id !== form.id).map((p) => p.barcode),
    );
    let seed = Date.now() % 1_000_000_000;
    let code = generateInternalBarcode(seed);
    for (let attempt = 0; attempt < 100 && taken.has(code); attempt++) {
      seed += 1;
      code = generateInternalBarcode(seed);
    }
    patchForm({ barcode: code });
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || saving) return;
    const sellingPrice = Number(form.sellingPrice);
    const stockQty = Number(form.stockQty);
    const lowStockThreshold = Number(form.lowStockThreshold);
    if (!form.barcode.trim() || !form.name.trim() || !form.category.trim()) {
      setError("Barcode, name and category are required.");
      return;
    }
    if (
      [sellingPrice, stockQty, lowStockThreshold].some(
        (n) => !Number.isFinite(n) || n < 0,
      )
    ) {
      setError("Price, stock and low-stock threshold must be 0 or more.");
      return;
    }
    const input: PosProductInput = {
      id: form.id,
      barcode: form.barcode.trim(),
      name: form.name.trim(),
      category: form.category.trim(),
      dealerCode: form.dealerCode.trim(),
      purchaseCode: form.purchaseCode.trim().toUpperCase(),
      sellingPrice: Math.round(sellingPrice),
      stockQty: Math.round(stockQty),
      lowStockThreshold: Math.round(lowStockThreshold),
      active: form.active,
    };
    setSaving(true);
    setError(null);
    try {
      const result = await upsertPosProduct(input);
      if (result.status === "error") {
        setError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success(
        form.id ? `Saved ${result.data.name}.` : `Added ${result.data.name}.`,
      );
      setNotice(
        form.id ? `Saved ${result.data.name}.` : `Added ${result.data.name}.`,
      );
      setForm(null);
      router.refresh();
    } catch {
      setError("Failed to save product. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAdjust(product: PosProduct, delta: number) {
    if (busyId) return;
    if (delta < 0 && product.stockQty <= 0) return;
    setBusyId(product.id);
    setError(null);
    // Optimistic, reverted below if the server rejects it.
    setRows((prev) =>
      prev.map((p) =>
        p.id === product.id
          ? { ...p, stockQty: Math.max(0, p.stockQty + delta) }
          : p,
      ),
    );
    try {
      const result = await adjustPosStock(product.id, delta);
      if (result.status === "error") {
        setRows(products);
        setError(result.message);
        toast.error(result.message);
        return;
      }
      toast.success(
        `${product.name} stock ${delta > 0 ? "increased" : "decreased"} to ${result.data.stockQty}.`,
      );
      router.refresh();
    } catch {
      setRows(products);
      setError("Failed to adjust stock. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function setQty(product: PosProduct, value: string) {
    const parsed = Math.floor(Number(value));
    const qty = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), MAX_LABELS_PER_PRODUCT)
      : 0;
    setLabelQty((prev) => ({ ...prev, [product.id]: qty }));
  }

  const barcodeHint =
    form && form.barcode.trim()
      ? isValidEan13(form.barcode.trim())
        ? { text: "Valid EAN-13 — labels will print scannable bars.", ok: true }
        : {
            text: "Not a valid EAN-13 — it will still save, but labels print this code as large text instead of bars. Use Generate for a scannable internal code.",
            ok: false,
          }
      : null;

  return (
    <div className="space-y-6">
      {/* Print: hide the whole app chrome, show only the label sheet. */}
      <style>{`
        @media print {
          @page {
            ${labelSettings.mode === "thermal"
              ? `size: ${effectiveLabelSize(labelSettings).widthMm}mm ${effectiveLabelSize(labelSettings).heightMm}mm; margin: 0;`
              : `size: A4; margin: ${labelSettings.marginMm}mm;`}
          }
          @supports selector(body:has(*)) {
            body *:not(:has(.pos-label-print-area)):not(.pos-label-print-area):not(.pos-label-print-area *) {
              display: none !important;
            }
            body *:has(.pos-label-print-area) {
              display: block !important;
              position: static !important;
              width: auto !important;
              max-width: none !important;
              height: auto !important;
              margin: 0 !important;
              padding: 0 !important;
              overflow: visible !important;
              transform: none !important;
            }
          }
          .pos-label-print-area {
            display: flex !important;
            flex-wrap: wrap;
            gap: ${labelSettings.mode === "sheet" ? labelSettings.gapMm : 0}mm;
          }
          .pos-label {
            border-color: transparent !important;
            break-inside: avoid;
            page-break-inside: avoid;
            ${labelSettings.mode === "thermal" ? "break-after: page; page-break-after: always;" : ""}
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .pos-label:last-child { break-after: auto; page-break-after: auto; }
        }
      `}</style>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert className="border-green-600/40 bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search barcode, name, category, dealer, code…"
            className="h-11 py-2.5 pl-9"
            aria-label="Search products"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={lowStockOnly}
            onCheckedChange={setLowStockOnly}
            aria-label="Show low stock only"
          />
          Low stock only
        </label>
        <Button type="button" className="px-4 py-2.5" onClick={() => openForm({ ...EMPTY_FORM })}>
          <Plus className="mr-2 size-4" />
          Add product
        </Button>
      </div>

      {form ? (
        <div ref={formRef}>
          <Card>
            <CardHeader>
              <CardTitle>{form.id ? "Edit product" : "Add product"}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="pm-barcode">Barcode *</Label>
                  <div className="flex gap-2">
                    <Input
                      id="pm-barcode"
                      value={form.barcode}
                      onChange={(e) => patchForm({ barcode: e.target.value })}
                      placeholder="Scan/type manufacturer barcode, or generate one"
                      autoComplete="off"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleGenerateBarcode}
                      className="shrink-0 px-4 py-2.5"
                    >
                      Generate barcode
                    </Button>
                  </div>
                  {barcodeHint ? (
                    <p
                      className={
                        barcodeHint.ok
                          ? "text-xs text-green-700 dark:text-green-400"
                          : "text-xs text-amber-700 dark:text-amber-400"
                      }
                    >
                      {barcodeHint.text}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="pm-name">Product name *</Label>
                  <Input
                    id="pm-name"
                    value={form.name}
                    onChange={(e) => patchForm({ name: e.target.value })}
                    placeholder="e.g. Safari Trolley Bag 65cm Blue"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-category">Product type / category *</Label>
                  <Select
                    value={form.category || undefined}
                    onValueChange={(category) => patchForm({ category })}
                  >
                    <SelectTrigger id="pm-category" className="h-11 py-2.5">
                      <SelectValue placeholder="Select product type / category" />
                    </SelectTrigger>
                    <SelectContent>
                      {withCurrent(categories, form.category).map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                          {categories.includes(c) ? "" : " (existing value)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {categories.length === 0
                      ? "No categories found — add them first in Products (admin)."
                      : "From the Products table. Add new categories in Products (admin)."}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-dealer">Dealer</Label>
                  <Select
                    value={form.dealerCode || NO_DEALER}
                    onValueChange={(dealerCode) =>
                      patchForm({
                        dealerCode: dealerCode === NO_DEALER ? "" : dealerCode,
                      })
                    }
                  >
                    <SelectTrigger id="pm-dealer" className="h-11 py-2.5">
                      <SelectValue placeholder="Select dealer" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_DEALER}>No dealer</SelectItem>
                      {withCurrent(dealers, form.dealerCode).map((d) => (
                        <SelectItem key={d} value={d}>
                          {d}
                          {dealers.includes(d) ? "" : " (existing value)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    From the Dealers table. Add new dealers in Dealers (admin).
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-code">Purchase code</Label>
                  <Input
                    id="pm-code"
                    value={form.purchaseCode}
                    onChange={(e) =>
                      patchForm({ purchaseCode: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. ECBB"
                    autoComplete="off"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-price">Selling price (₹) *</Label>
                  <Input
                    id="pm-price"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={form.sellingPrice}
                    onChange={(e) => patchForm({ sellingPrice: e.target.value })}
                    placeholder="2300"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-stock">Stock qty</Label>
                  <Input
                    id="pm-stock"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={form.stockQty}
                    onChange={(e) => patchForm({ stockQty: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="pm-threshold">Low-stock threshold</Label>
                  <Input
                    id="pm-threshold"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={form.lowStockThreshold}
                    onChange={(e) =>
                      patchForm({ lowStockThreshold: e.target.value })
                    }
                  />
                </div>

                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <Switch
                    checked={form.active}
                    onCheckedChange={(active) => patchForm({ active })}
                    aria-label="Product active"
                  />
                  Active (can be scanned &amp; billed)
                </label>

                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" className="px-4 py-2.5" disabled={saving}>
                    {saving ? "Saving…" : form.id ? "Save changes" : "Add product"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="px-4 py-2.5"
                    disabled={saving}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Barcode</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Dealer</TableHead>
            <TableHead>Code</TableHead>
            <TableHead className="text-right">Price</TableHead>
            <TableHead>Stock</TableHead>
            <TableHead>Active</TableHead>
            <TableHead>Labels</TableHead>
            <TableHead className="text-right">Edit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((p) => {
            const outOfStock = p.stockQty <= 0;
            const lowStock = !outOfStock && p.stockQty <= p.lowStockThreshold;
            return (
              <TableRow key={p.id} className={p.active ? undefined : "opacity-60"}>
                <TableCell className="font-mono text-xs">{p.barcode}</TableCell>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell>{p.category}</TableCell>
                <TableCell>{p.dealerCode || "—"}</TableCell>
                <TableCell>{p.purchaseCode || "—"}</TableCell>
                <TableCell className="text-right">
                  {inr.format(p.sellingPrice)}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={busyId !== null || outOfStock}
                      onClick={() => void handleAdjust(p, -1)}
                      aria-label={`Decrease stock of ${p.name}`}
                    >
                      <Minus className="size-4" />
                    </Button>
                    <span className="min-w-8 text-center tabular-nums">
                      {p.stockQty}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={busyId !== null}
                      onClick={() => void handleAdjust(p, 1)}
                      aria-label={`Increase stock of ${p.name}`}
                    >
                      <Plus className="size-4" />
                    </Button>
                    {outOfStock ? (
                      <Badge variant="destructive">Out of stock</Badge>
                    ) : lowStock ? (
                      <Badge variant="destructive">Low stock</Badge>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={p.active ? "success" : "secondary"}>
                    {p.active ? "Active" : "Inactive"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_LABELS_PER_PRODUCT}
                    value={qtyFor(p)}
                    onChange={(e) => setQty(p, e.target.value)}
                    className="h-11 w-20 py-2.5"
                    aria-label={`Label quantity for ${p.name}`}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      void downloadLabelPng(p, labelSettings)
                        .then(() => toast.success(`Label PNG for ${p.name} downloaded (203 DPI).`))
                        .catch(() => toast.error("PNG export failed in this browser."))
                    }
                    aria-label={`Download label PNG for ${p.name}`}
                    title="Download label PNG (203 DPI) for WePrint / OpenLabel"
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => openForm(toForm(p))}
                    aria-label={`Edit ${p.name}`}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
          {filtered.length === 0 ? (
            <TableRow>
              <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                {rows.length === 0
                  ? "No products yet. Add your first 3–5 products, print labels, and test scanning before adding the full range."
                  : "No products match this search/filter."}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>

      <Separator />

      <Card>
        <CardHeader>
          <CardTitle>Print barcode labels ({effectiveLabelSize(labelSettings).widthMm} × {effectiveLabelSize(labelSettings).heightMm} mm)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border p-4">
            <p className="mb-4 text-xs text-muted-foreground">
              {labelSettingsSource === "database"
                ? "Defaults loaded from Settings → Barcode label / sticker. Changes here apply to this print run only and do not change the saved defaults."
                : "No saved defaults yet — set them in Settings → Barcode label / sticker. Changes here apply to this print run (cached on this device)."}
            </p>
            <LabelSettingsFields
              settings={labelSettings}
              onChange={setLabelSettings}
              previewProduct={labelProducts[0]?.product ?? rows[0]}
              idPrefix="label"
              extraCopiesControl={
                <div className="flex gap-2">
                  <Input id="label-copies" type="number" min={0} max={MAX_LABELS_PER_PRODUCT} value={copiesEach}
                    onChange={(e) => setCopiesEach(e.target.value)} className="h-11 py-2.5" aria-label="Copies each" />
                  <Button type="button" variant="outline" className="shrink-0 px-4 py-2.5"
                    onClick={() => {
                      const n = clampNum(Math.floor(Number(copiesEach)), 0, MAX_LABELS_PER_PRODUCT, 1);
                      setLabelQty(Object.fromEntries(rows.map((p) => [p.id, n])));
                    }}>
                    Apply to all
                  </Button>
                </div>
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-2 text-sm text-muted-foreground">
              {labelProducts.length} label{labelProducts.length === 1 ? "" : "s"}{" "}
              ready. Quantity defaults to stock (or 1); set 0 to skip a product.
            </p>
            <Button
              type="button"
              variant="outline"
              className="px-4 py-2.5"
              onClick={() =>
                setLabelQty(
                  Object.fromEntries(
                    rows.map((p) => [
                      p.id,
                      p.stockQty > 0
                        ? Math.min(p.stockQty, MAX_LABELS_PER_PRODUCT)
                        : 1,
                    ]),
                  ),
                )
              }
            >
              Qty = stock
            </Button>
            <Button
              type="button"
              variant="outline"
              className="px-4 py-2.5"
              onClick={() =>
                setLabelQty(Object.fromEntries(rows.map((p) => [p.id, 0])))
              }
            >
              Clear
            </Button>
            <Button
              type="button"
              variant="outline"
              className="px-4 py-2.5"
              disabled={rows.every((p) => qtyFor(p) === 0)}
              onClick={() => {
                const selected = rows.filter((p) => qtyFor(p) > 0);
                void downloadLabelsZip(selected, labelSettings)
                  .then(() =>
                    toast.success(
                      `${selected.length} label PNGs (203 DPI) downloaded as ZIP — import in WePrint / OpenLabel.`,
                    ),
                  )
                  .catch(() => toast.error("ZIP export failed in this browser."));
              }}
            >
              <FileArchive className="mr-2 size-4" />
              Download PNGs ZIP (203 DPI)
            </Button>
            <Button
              type="button"
              className="px-4 py-2.5"
              disabled={labelProducts.length === 0}
              onClick={() => window.print()}
            >
              <Printer className="mr-2 size-4" />
              Print labels
            </Button>
          </div>

          {labelProducts.length > 0 ? (
            <div className="pos-label-print-area flex flex-wrap" style={{ gap: `${labelSettings.gapMm}mm` }}>
              {labelProducts.map(({ key, product }) => (
                <ProductLabel key={key} product={product} settings={labelSettings} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No labels selected — increase a quantity in the table above.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Helett-type Bluetooth printer: download PNG/ZIP and print from
            the WePrint / OpenLabel app (iPhone browser cannot Bluetooth-print
            directly); set the app sticker size to match Settings. USB on
            Windows/Mac can print from here. Tip: print one test label first and scan it. If it is shifted,
            check printer paper size matches the sticker size above and scale
            is 100% with margins None.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
