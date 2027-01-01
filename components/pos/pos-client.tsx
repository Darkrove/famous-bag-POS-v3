"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  ScanLine,
  Search,
  ShoppingBag,
  Trash2,
  User,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { createPosInvoice, upsertPosProduct } from "@/actions/pos";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  PosCartItem,
  PosCheckoutInput,
  PosProduct,
} from "@/lib/pos-types";
import { cn } from "@/lib/utils";
import {
  allocateDiscount,
  lineDiscountAmount,
} from "@/lib/invoice-discount";

const WARRANTY_OPTIONS = [
  { value: "0", label: "No warranty" },
  { value: "180", label: "6 months" },
  { value: "365", label: "1 year" },
  { value: "730", label: "2 years" },
  { value: "1095", label: "3 years" },
];

const PAYMENT_MODES = ["Cash", "Online", "Card", "Cheque"];
const TENDER_CHIPS = [500, 1000, 2000, 5000];
const NONE = "__none";

/** Default walk-in customer when nobody is searched/selected. */
const DEFAULT_CUSTOMER = {
  name: "Local",
  phone: "1234567890",
  address: "Dombivli",
};

interface PosCustomer {
  id: string;
  name: string;
  phone: string;
  address: string;
}

// Minimal typing for the native BarcodeDetector API (not yet in TS DOM lib).
interface DetectedBarcode {
  rawValue?: string;
}
interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}
interface ScannerControls {
  stop: () => void;
}

function inr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function parseNum(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function warrantyLabel(value: string): string {
  return WARRANTY_OPTIONS.find((o) => o.value === value)?.label ?? value;
}

/** Normalise an Indian mobile number to wa.me digits (91 + 10 digits). */
function whatsAppNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length === 12 && digits.startsWith("91") ? digits : null;
}

function StockBadge({ product }: { product: PosProduct }) {
  if (product.stockQty <= 0)
    return <Badge variant="destructive">Out of stock</Badge>;
  if (product.stockQty <= product.lowStockThreshold)
    return (
      <Badge
        variant="outline"
        className="border-amber-500/60 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
      >
        Low stock · {product.stockQty} left
      </Badge>
    );
  return <Badge variant="success">In stock · {product.stockQty}</Badge>;
}

interface SuccessState {
  invoiceId: number;
  total: number;
  change: number;
  subtotal: number;
  discountAmount: number;
  items: PosCartItem[];
  customerName: string;
  phone: string;
  isDefaultCustomer: boolean;
  paymentMode: string;
  warranty: string;
  tendered: number | null;
}

interface QuickAddForm {
  barcode: string;
  name: string;
  category: string;
  dealer: string;
  purchaseCode: string;
  price: string;
  stock: string;
}

const EMPTY_QUICK: QuickAddForm = {
  barcode: "",
  name: "",
  category: "",
  dealer: NONE,
  purchaseCode: "",
  price: "",
  stock: "1",
};

function DiscountControl({
  mode,
  value,
  onModeChange,
  onValueChange,
  label,
}: {
  mode: "amount" | "percent";
  value: string;
  onModeChange: (mode: "amount" | "percent") => void;
  onValueChange: (value: string) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <ToggleGroup
        type="single"
        variant="outline"
        value={mode}
        onValueChange={(v) => {
          if (v === "amount" || v === "percent") onModeChange(v);
        }}
        aria-label={`${label} type`}
      >
        <ToggleGroupItem
          value="amount"
          aria-label={`${label} in rupees`}
          className="min-w-11 px-3 py-2.5"
        >
          ₹
        </ToggleGroupItem>
        <ToggleGroupItem
          value="percent"
          aria-label={`${label} in percent`}
          className="min-w-11 px-3 py-2.5"
        >
          %
        </ToggleGroupItem>
      </ToggleGroup>
      <Input
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        placeholder="0"
        inputMode="decimal"
        className="h-11 w-20 py-2.5 text-right"
        aria-label={label}
      />
      {value !== "" && value !== "0" && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${label.toLowerCase()}`}
          onClick={() => onValueChange("")}
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}

export function PosClient({
  products,
  categories,
  dealers,
}: {
  products: PosProduct[];
  categories: string[];
  dealers: string[];
}) {
  const [catalog, setCatalog] = useState<PosProduct[]>(products);
  const [bag, setBag] = useState<PosCartItem[]>([]);
  const [query, setQuery] = useState("");

  const [selected, setSelected] = useState<PosProduct | null>(null);
  const [sheetPrice, setSheetPrice] = useState("");
  const [sheetQty, setSheetQty] = useState(1);
  const [sheetDiscountMode, setSheetDiscountMode] = useState<
    "amount" | "percent"
  >("amount");
  const [sheetDiscountValue, setSheetDiscountValue] = useState("");

  const [quickOpen, setQuickOpen] = useState(false);
  const [quick, setQuick] = useState<QuickAddForm>(EMPTY_QUICK);
  const [quickError, setQuickError] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);

  const [discountMode, setDiscountMode] = useState<"amount" | "percent">(
    "amount",
  );
  const [discountValue, setDiscountValue] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState(DEFAULT_CUSTOMER.name);
  const [phone, setPhone] = useState(DEFAULT_CUSTOMER.phone);
  const [customerAddress, setCustomerAddress] = useState(
    DEFAULT_CUSTOMER.address,
  );
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<PosCustomer[]>([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const customerSearchSeq = useRef(0);
  const [paymentMode, setPaymentMode] = useState("Cash");
  // One warranty for the whole bill; the product sheet edits this same value.
  const [warranty, setWarranty] = useState("365");

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [tendered, setTendered] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<SuccessState | null>(null);

  const [cameraSupported, setCameraSupported] = useState<boolean | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectorRef = useRef<BarcodeDetectorInstance | null>(null);
  const zxingControlsRef = useRef<ScannerControls | null>(null);
  const scanningRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    try {
      zxingControlsRef.current?.stop();
    } catch {
      // Already stopped.
    }
    zxingControlsRef.current = null;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => {
    // Native BarcodeDetector where available (Chrome Android), ZXing
    // fallback elsewhere (iOS Safari). Only getUserMedia is required.
    setCameraSupported(Boolean(navigator.mediaDevices?.getUserMedia));
    return () => stopCamera();
  }, [stopCamera]);

  /** Refocus the manual/USB-scanner input, without popping a mobile keyboard. */
  const focusScanner = useCallback(() => {
    if (window.matchMedia("(pointer: fine)").matches) {
      window.setTimeout(
        () => manualInputRef.current?.focus({ preventScroll: true }),
        60,
      );
    }
  }, []);

  const isDefaultCustomer =
    !customerId &&
    customerName.trim() === DEFAULT_CUSTOMER.name &&
    phone.trim() === DEFAULT_CUSTOMER.phone;

  function resetCustomerToLocal() {
    setCustomerId(null);
    setCustomerName(DEFAULT_CUSTOMER.name);
    setPhone(DEFAULT_CUSTOMER.phone);
    setCustomerAddress(DEFAULT_CUSTOMER.address);
    setCustomerSearch("");
    setCustomerResults([]);
  }

  function selectCustomer(customer: PosCustomer) {
    setCustomerId(customer.id);
    setCustomerName(customer.name);
    setPhone(customer.phone);
    setCustomerAddress(customer.address);
    setCustomerSearch("");
    setCustomerResults([]);
    toast.success(`Customer selected: ${customer.name}`);
  }

  /** Manual edits detach from the selected DB row (quick-add / new customer). */
  function editCustomerField(
    field: "name" | "phone" | "address",
    value: string,
  ) {
    if (customerId) setCustomerId(null);
    if (field === "name") setCustomerName(value);
    if (field === "phone") setPhone(value);
    if (field === "address") setCustomerAddress(value);
  }

  // Same customer search as Create Invoice: /api/customers by name or phone.
  useEffect(() => {
    const query = customerSearch.trim();
    if (query.length < 2) {
      setCustomerResults([]);
      setCustomerSearching(false);
      return;
    }
    const seq = ++customerSearchSeq.current;
    setCustomerSearching(true);
    const timer = window.setTimeout(() => {
      fetch(`/api/customers?query=${encodeURIComponent(query)}`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
        .then((data: { customers?: PosCustomer[] }) => {
          if (customerSearchSeq.current === seq)
            setCustomerResults(data.customers ?? []);
        })
        .catch(() => {
          if (customerSearchSeq.current === seq) {
            setCustomerResults([]);
            toast.error("Customer search failed. Please try again.");
          }
        })
        .finally(() => {
          if (customerSearchSeq.current === seq)
            setCustomerSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [customerSearch]);

  const subtotal = useMemo(
    () => bag.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [bag],
  );
  const bagLineDiscounts = bag.map((item) =>
    lineDiscountAmount(
      item.price * item.quantity,
      item.discountMode,
      item.discountValue,
    ),
  );
  const lineDiscountTotal = bagLineDiscounts.reduce((a, b) => a + b, 0);
  const afterLineSubtotal = subtotal - lineDiscountTotal;
  // Extra bill-level discount, applied after per-line discounts.
  const discountAmount = useMemo(() => {
    const value = parseNum(discountValue);
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (discountMode === "percent")
      return Math.round((afterLineSubtotal * Math.min(value, 100)) / 100);
    return Math.min(Math.round(value), afterLineSubtotal);
  }, [discountValue, discountMode, afterLineSubtotal]);
  const totalDiscount = lineDiscountTotal + discountAmount;
  const total = afterLineSubtotal - discountAmount;
  const bagBillLines = allocateDiscount(
    bag.map((i, idx) => ({
      amount: i.price * i.quantity - bagLineDiscounts[idx],
      quantity: i.quantity,
      price: i.price,
    })),
    discountAmount,
  );
  const bagLines = bag.map((item, idx) => {
    const grossAmount = item.price * item.quantity;
    const effectiveAmount = bagBillLines[idx]?.effectiveAmount ?? grossAmount;
    return {
      grossAmount,
      lineDiscount: bagLineDiscounts[idx],
      effectiveAmount,
      effectiveRate:
        item.quantity > 0 ? effectiveAmount / item.quantity : effectiveAmount,
      hasDiscount: effectiveAmount < grossAmount,
    };
  });

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return catalog
      .filter(
        (p) =>
          p.active &&
          (p.name.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)),
      )
      .slice(0, 20);
  }, [catalog, query]);

  const lowStock = useMemo(
    () =>
      catalog.filter((p) => p.active && p.stockQty <= p.lowStockThreshold),
    [catalog],
  );

  const selectedLive = selected
    ? (catalog.find((p) => p.id === selected.id) ?? selected)
    : null;
  const selectedInBag = selectedLive
    ? bag
        .filter((i) => i.productMasterId === selectedLive.id)
        .reduce((sum, i) => sum + i.quantity, 0)
    : 0;
  const selectedMaxQty = selectedLive
    ? Math.max(0, selectedLive.stockQty - selectedInBag)
    : 0;

  function openProduct(product: PosProduct) {
    setSelected(product);
    setSheetPrice(String(product.sellingPrice));
    setSheetQty(1);
    setSheetDiscountMode("amount");
    setSheetDiscountValue("");
  }

  function addToBag(
    product: PosProduct,
    price: number,
    quantity: number,
    discountMode: "amount" | "percent" = "amount",
    discountValue = 0,
  ) {
    setBag((prev) => {
      const index = prev.findIndex(
        (i) =>
          i.productMasterId === product.id &&
          i.price === price &&
          (i.discountMode ?? "amount") === discountMode &&
          (i.discountValue ?? 0) === discountValue,
      );
      if (index >= 0) {
        const next = [...prev];
        next[index] = {
          ...next[index],
          quantity: next[index].quantity + quantity,
        };
        return next;
      }
      return [
        ...prev,
        {
          productMasterId: product.id,
          barcode: product.barcode,
          name: product.name,
          category: product.category,
          dealerCode: product.dealerCode,
          purchaseCode: product.purchaseCode,
          price,
          quantity,
          discountMode,
          discountValue,
        },
      ];
    });
    toast.success(`${product.name} added to bag`);
  }

  function openQuickAdd(barcode: string) {
    setQuick({ ...EMPTY_QUICK, barcode });
    setQuickError("");
    setQuickOpen(true);
  }

  function handleBarcode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1500)
      return;
    lastScanRef.current = { code, at: now };

    const found = catalogRef.current.find(
      (p) => p.barcode.toLowerCase() === code.toLowerCase(),
    );
    stopCamera();
    setQuery("");
    if (found) {
      if (!found.active) {
        toast.error(`${found.name} is inactive in product master.`);
        return;
      }
      toast.success(`Scanned: ${found.name}`);
      openProduct(found);
    } else {
      toast.info("Unknown barcode — add this product to bill it.");
      openQuickAdd(code);
    }
  }

  async function startCamera() {
    if (cameraSupported === false) {
      const message =
        "Camera is not available in this browser. Use manual entry or a USB scanner below.";
      setCameraError(message);
      toast.error(message);
      return;
    }
    setCameraError("");
    scanningRef.current = true;
    setScanning(true);
    // Let the <video> mount/update before attaching a stream.
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    const video = videoRef.current;
    if (!video) {
      stopCamera();
      setCameraError("Camera view is not ready. Tap Start camera scan again.");
      return;
    }
    try {
      if ("BarcodeDetector" in window) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!scanningRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play().catch(() => undefined);

        const Detector = (
          window as unknown as { BarcodeDetector: BarcodeDetectorConstructor }
        ).BarcodeDetector;
        try {
          detectorRef.current = new Detector({
            formats: [
              "ean_13",
              "ean_8",
              "upc_a",
              "upc_e",
              "code_128",
              "code_39",
              "qr_code",
            ],
          });
        } catch {
          detectorRef.current = new Detector();
        }

        const tick = async () => {
          if (!scanningRef.current) return;
          const v = videoRef.current;
          if (v && detectorRef.current && v.readyState >= 2) {
            try {
              const codes = await detectorRef.current.detect(v);
              const rawValue = codes?.[0]?.rawValue;
              if (rawValue) {
                handleBarcode(String(rawValue));
                return;
              }
            } catch {
              // Individual frame failures are normal; keep scanning.
            }
          }
          if (scanningRef.current)
            rafRef.current = requestAnimationFrame(() => void tick());
        };
        rafRef.current = requestAnimationFrame(() => void tick());
        return;
      }

      // iOS Safari / browsers without BarcodeDetector: ZXing fallback,
      // lazy-loaded so it never weighs down the initial POS bundle.
      const { BrowserMultiFormatReader, BarcodeFormat } = await import(
        "@zxing/browser"
      );
      const reader = new BrowserMultiFormatReader(undefined, {
        delayBetweenScanAttempts: 150,
      });
      reader.possibleFormats = [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.QR_CODE,
      ];
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } }, audio: false },
        video,
        (result) => {
          // Errors here are per-frame "not found" noise; only act on hits.
          const text = result?.getText()?.trim();
          if (text && scanningRef.current) handleBarcode(text);
        },
      );
      if (!scanningRef.current) {
        controls.stop();
        return;
      }
      zxingControlsRef.current = controls;
    } catch (error) {
      stopCamera();
      const name =
        error instanceof DOMException ? error.name : "";
      const message =
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera permission was denied. Allow camera access for this site in browser settings (HTTPS required), then tap Start camera scan again. Manual entry / USB scanner below still work."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No rear camera was found on this device. Use manual entry or a USB scanner below."
            : "Could not open the camera. Check permission (HTTPS required), then tap Start camera scan again. Manual entry / USB scanner below still work.";
      setCameraError(message);
      toast.error(message);
    }
  }

  function submitManual(event: React.FormEvent) {
    event.preventDefault();
    const code = query.trim();
    if (!code) return;
    const exact = catalog.find(
      (p) => p.active && p.barcode.toLowerCase() === code.toLowerCase(),
    );
    if (exact) {
      handleBarcode(code);
      return;
    }
    // A long spaceless code is a scanned barcode we don't know yet.
    if (!/\s/.test(code) && code.length >= 8) {
      handleBarcode(code);
      return;
    }
    if (searchResults.length === 1) {
      setQuery("");
      openProduct(searchResults[0]);
      return;
    }
    if (searchResults.length === 0 && !/\s/.test(code)) {
      handleBarcode(code);
      return;
    }
    toast.error("Select a product from the results below.");
  }

  function addSelectedToBag() {
    if (!selectedLive) return;
    const price = parseNum(sheetPrice);
    if (!Number.isFinite(price) || price <= 0) {
      toast.error("Enter a valid price.");
      return;
    }
    if (selectedMaxQty <= 0) {
      toast.error(
        selectedLive.stockQty <= 0
          ? "This product is out of stock."
          : "All available stock is already in the bag.",
      );
      return;
    }
    const sheetDiscount = parseNum(sheetDiscountValue);
    addToBag(
      selectedLive,
      Math.round(price),
      Math.min(sheetQty, selectedMaxQty),
      sheetDiscountMode,
      Number.isFinite(sheetDiscount) && sheetDiscount > 0
        ? sheetDiscount
        : 0,
    );
    setSelected(null);
    focusScanner();
  }

  async function submitQuickAdd(event: React.FormEvent) {
    event.preventDefault();
    const category = quick.category.trim();
    const dealer = quick.dealer === NONE ? "" : quick.dealer.trim();
    const price = parseNum(quick.price);
    const stock = parseNum(quick.stock);

    if (!quick.barcode.trim() || !quick.name.trim() || !category) {
      setQuickError("Barcode, name and category are required.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setQuickError("Enter a valid selling price.");
      return;
    }
    if (!Number.isFinite(stock) || stock < 1) {
      setQuickError("Stock must be at least 1 to add this to the bag.");
      return;
    }

    setQuickSaving(true);
    setQuickError("");
    try {
      const result = await upsertPosProduct({
        barcode: quick.barcode.trim(),
        name: quick.name.trim(),
        category,
        dealerCode: dealer,
        purchaseCode: quick.purchaseCode.trim().toUpperCase(),
        sellingPrice: Math.round(price),
        stockQty: Math.round(stock),
        lowStockThreshold: 2,
        active: true,
      });
      if (result.status === "error") {
        setQuickError(result.message);
        toast.error(result.message);
        return;
      }
      setCatalog((prev) =>
        prev.some((p) => p.id === result.data.id)
          ? prev.map((p) => (p.id === result.data.id ? result.data : p))
          : [result.data, ...prev],
      );
      setQuickOpen(false);
      addToBag(result.data, result.data.sellingPrice, 1);
      focusScanner();
    } catch {
      setQuickError("Failed to save product. Please try again.");
    } finally {
      setQuickSaving(false);
    }
  }

  function changeBagQty(index: number, delta: number) {
    const item = bag[index];
    if (!item) return;
    if (delta > 0) {
      const product = catalog.find((p) => p.id === item.productMasterId);
      const inBag = bag
        .filter((i) => i.productMasterId === item.productMasterId)
        .reduce((sum, i) => sum + i.quantity, 0);
      if (product && inBag >= product.stockQty) {
        toast.error(`Only ${product.stockQty} in stock for ${item.name}.`);
        return;
      }
    }
    setBag((prev) =>
      prev.map((i, idx) =>
        idx === index
          ? { ...i, quantity: Math.max(1, i.quantity + delta) }
          : i,
      ),
    );
  }

  function updateBagDiscount(
    index: number,
    patch: Partial<Pick<PosCartItem, "discountMode" | "discountValue">>,
  ) {
    setBag((prev) =>
      prev.map((i, idx) => (idx === index ? { ...i, ...patch } : i)),
    );
  }

  function openPayment() {
    if (bag.length === 0) return;
    if (!isDefaultCustomer && !whatsAppNumber(phone)) {
      toast.error(
        "Enter a valid 10-digit mobile number for this customer, or clear back to Local.",
      );
      return;
    }
    if (!customerName.trim()) {
      toast.error("Enter a customer name, or clear back to Local.");
      return;
    }
    setTendered(String(total));
    setCheckoutError("");
    setPaymentOpen(true);
  }

  async function confirmCheckout() {
    const tenderedNum =
      paymentMode === "Cash" ? parseNum(tendered) : null;
    if (
      paymentMode === "Cash" &&
      (tenderedNum == null || !Number.isFinite(tenderedNum) || tenderedNum < total)
    ) {
      setCheckoutError("Amount tendered is less than the total.");
      return;
    }

    const payload: PosCheckoutInput = {
      items: bag,
      customerId,
      customerName: customerName.trim() || DEFAULT_CUSTOMER.name,
      customerPhone: phone.trim() || DEFAULT_CUSTOMER.phone,
      customerAddress: customerAddress.trim() || DEFAULT_CUSTOMER.address,
      paymentMode,
      warrantyPeriod: warranty,
      discountAmount,
      amountTendered:
        tenderedNum != null && Number.isFinite(tenderedNum)
          ? Math.round(tenderedNum)
          : null,
    };

    setSubmitting(true);
    setCheckoutError("");
    try {
      const result = await createPosInvoice(payload);
      if (result.status === "error") {
        setCheckoutError(result.message);
        toast.error(result.message);
        return;
      }
      // Reflect the stock decrement locally until the page data refreshes.
      setCatalog((prev) =>
        prev.map((p) => {
          const sold = bag
            .filter((i) => i.productMasterId === p.id)
            .reduce((sum, i) => sum + i.quantity, 0);
          return sold
            ? { ...p, stockQty: Math.max(0, p.stockQty - sold) }
            : p;
        }),
      );
      setSuccess({
        invoiceId: result.data.invoiceId,
        total: result.data.total,
        change: result.data.change,
        subtotal,
        discountAmount,
        items: bag,
        customerName: payload.customerName,
        phone: payload.customerPhone,
        isDefaultCustomer,
        paymentMode,
        warranty,
        tendered: payload.amountTendered,
      });
      setPaymentOpen(false);
      stopCamera();
      setBag([]);
      setDiscountValue("");
      setQuery("");
      toast.success(`Invoice #${result.data.invoiceId} created`);
    } catch {
      setCheckoutError("Failed to create invoice. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function newBill() {
    setSuccess(null);
    setBag([]);
    setQuery("");
    setDiscountValue("");
    setDiscountMode("amount");
    resetCustomerToLocal();
    setPaymentMode("Cash");
    setWarranty("365");
    setTendered("");
    setCheckoutError("");
    focusScanner();
  }

  if (success) {
    // Never WhatsApp the default Local placeholder number.
    const waNumber = success.isDefaultCustomer
      ? null
      : whatsAppNumber(success.phone);
    const successLines = allocateDiscount(
      success.items.map((i) => ({
        amount:
          i.price * i.quantity -
          lineDiscountAmount(
            i.price * i.quantity,
            i.discountMode,
            i.discountValue,
          ),
        quantity: i.quantity,
        price: i.price,
      })),
      success.discountAmount,
    );
    const receiptLines = [
      "Famous Bag House",
      `Invoice #${success.invoiceId}`,
      ...success.items.map((i, idx) => {
        const line = successLines[idx];
        return `${i.name} x ${i.quantity} — ${inr(line?.effectiveAmount ?? i.price * i.quantity)}`;
      }),
      `Total: ${inr(success.total)} (${success.paymentMode})`,
      ...(success.change > 0 ? [`Change returned: ${inr(success.change)}`] : []),
      ...(success.warranty !== "0"
        ? [`Warranty: ${warrantyLabel(success.warranty)}`]
        : []),
      "Thank you for shopping with us!",
    ];
    const waHref = waNumber
      ? `https://wa.me/${waNumber}?text=${encodeURIComponent(receiptLines.join("\n"))}`
      : null;

    return (
      <Card className="mx-auto w-full max-w-xl">
        <CardContent className="space-y-5 p-5 sm:p-6">
          <div className="space-y-1 text-center">
            <CheckCircle2 className="mx-auto size-12 text-green-600" />
            <h2 className="text-xl font-semibold">
              Invoice #{success.invoiceId}
            </h2>
            <p className="text-sm text-muted-foreground">
              {success.customerName} · {success.paymentMode}
              {success.warranty !== "0"
                ? ` · Warranty ${warrantyLabel(success.warranty)}`
                : ""}
            </p>
            <p className="pt-2 text-4xl font-bold">{inr(success.total)}</p>
            {success.tendered != null && (
              <p className="text-sm text-muted-foreground">
                Tendered {inr(success.tendered)} · Change{" "}
                <span className="font-semibold text-foreground">
                  {inr(success.change)}
                </span>
              </p>
            )}
          </div>

          <ScrollArea className="max-h-64 rounded-md border">
            <ul className="divide-y">
            {success.items.map((item, index) => (
              <li
                key={`${item.productMasterId}-${index}`}
                className="flex items-center justify-between gap-3 p-3 text-sm"
              >
                <span>
                  {item.name}
                  <span className="text-muted-foreground">
                    {" "}
                    × {item.quantity}
                    
                  </span>
                </span>
                <span className="font-medium">
                  
                  {inr(
                    successLines[index]?.effectiveAmount ??
                      item.price * item.quantity,
                  )}
                </span>
              </li>
            ))}
            </ul>
          </ScrollArea>

          <Separator />

          <div className="flex flex-col gap-2 sm:flex-row">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "flex-1 bg-green-600 text-white hover:bg-green-700",
                )}
              >
                <MessageCircle className="mr-2 size-4" />
                WhatsApp receipt
              </a>
            )}
            <Link
              href={`/dashboard/view-invoice/${success.invoiceId}`}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "flex-1",
              )}
            >
              <Printer className="mr-2 size-4" />
              View / Print invoice
            </Link>
            <Button size="lg" className="flex-1" onClick={newBill}>
              New Bill
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const tenderedNum = parseNum(tendered);
  const changeDue =
    Number.isFinite(tenderedNum) && tenderedNum >= total
      ? Math.round(tenderedNum) - total
      : null;
  const shortBy =
    Number.isFinite(tenderedNum) && tenderedNum < total
      ? total - Math.round(tenderedNum)
      : null;

  return (
    <div className="space-y-4">
      {lowStock.length > 0 && (
        <Alert className="space-y-2 border-amber-500/50 bg-amber-50 dark:bg-amber-950/30">
          <p className="flex items-center gap-2 text-sm font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle className="size-4" />
            Low stock ({lowStock.length})
          </p>
          <ScrollArea className="w-full">
            <div className="flex w-max gap-2 pb-3">
            {lowStock.map((product) => (
              <Button
                key={product.id}
                type="button"
                variant="outline"
                onClick={() => openProduct(product)}
                className="shrink-0 rounded-full px-4 py-2.5"
              >
                {product.name}{" "}
                <span
                  className={cn(
                    "font-semibold",
                    product.stockQty <= 0
                      ? "text-destructive"
                      : "text-amber-700 dark:text-amber-400",
                  )}
                >
                  · {product.stockQty} left
                </span>
              </Button>
            ))}
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        </Alert>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Scan + search */}
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <ScanLine className="size-5" />
                Scan barcode
              </h2>
              {scanning && <Badge variant="success">Camera on</Badge>}
            </div>

            <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black sm:aspect-video">
              <video
                ref={videoRef}
                className="absolute inset-0 size-full object-cover"
                playsInline
                muted
                autoPlay
              />
              {scanning ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-1/2 w-3/4 animate-pulse rounded-lg border-2 border-white/80" />
                </div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white/80">
                  <Camera className="size-10" />
                  <p className="text-sm">
                    {cameraSupported === false
                      ? "Camera isn't available in this browser. Manual entry and USB scanner below still work."
                      : "Point the camera at a product barcode."}
                  </p>
                </div>
              )}
            </div>

            {cameraError && (
              <Alert variant="destructive">
                <AlertDescription>{cameraError}</AlertDescription>
              </Alert>
            )}

            {cameraSupported !== false &&
              (scanning ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={stopCamera}
                >
                  <CameraOff className="mr-2 size-4" />
                  Stop camera
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => void startCamera()}
                >
                  <Camera className="mr-2 size-4" />
                  Start camera scan
                </Button>
              ))}

            <form onSubmit={submitManual} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={manualInputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Scan with USB scanner, or type barcode / name"
                  className="h-11 py-2.5 pl-9 pr-12"
                  autoComplete="off"
                  autoCapitalize="off"
                  enterKeyHint="search"
                  aria-label="Barcode or product search"
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-muted-foreground"
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </div>
              <Button type="submit" size="lg" className="h-11 px-5 py-2.5">
                Find
              </Button>
            </form>

            {query.trim() &&
              (searchResults.length > 0 ? (
                <ScrollArea className="max-h-72 rounded-md border">
                  <ul className="divide-y">
                  {searchResults.map((product) => (
                    <li key={product.id}>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setQuery("");
                          openProduct(product);
                        }}
                        className="flex h-auto min-h-11 w-full items-center justify-between gap-3 rounded-none p-3 text-left"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {product.name}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {product.barcode} · {product.category}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="font-semibold">
                            {inr(product.sellingPrice)}
                          </span>
                          <StockBadge product={product} />
                        </span>
                      </Button>
                    </li>
                  ))}
                  </ul>
                </ScrollArea>
              ) : (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  No product matches “{query.trim()}”.
                  {!/\s/.test(query.trim()) &&
                    " Press Enter / Find to quick-add it as a new product."}
                </p>
              ))}
          </CardContent>
        </Card>

        {/* Bag */}
        <Card className="lg:sticky lg:top-4">
          <CardContent className="space-y-4 p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ShoppingBag className="size-5" />
              Bag
              {bag.length > 0 && (
                <Badge variant="secondary">
                  {bag.reduce((sum, i) => sum + i.quantity, 0)} item
                  {bag.reduce((sum, i) => sum + i.quantity, 0) === 1
                    ? ""
                    : "s"}
                </Badge>
              )}
            </h2>

            {bag.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                Bag is empty. Scan or search a product to start billing.
              </p>
            ) : (
              <>
                <ScrollArea className="max-h-[26rem] pr-3">
                <ul className="divide-y">
                  {bag.map((item, index) => (
                    <li key={`${item.productMasterId}-${index}`} className="space-y-2 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {item.barcode} ·{" "}
                            {bagLines[index]?.hasDiscount ? (
                              <>
                                <span className="line-through">
                                  {inr(item.price)}
                                </span>{" "}
                                {inr(bagLines[index].effectiveRate)} each
                              </>
                            ) : (
                              <>{inr(item.price)} each</>
                            )}
                          </p>
                        </div>
                        <p className="shrink-0 font-semibold">
                          {bagLines[index]?.hasDiscount && (
                            <span className="mr-1 font-normal text-muted-foreground line-through">
                              {inr(item.price * item.quantity)}
                            </span>
                          )}
                          {inr(
                            bagLines[index]?.effectiveAmount ??
                              item.price * item.quantity,
                          )}
                        </p>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label={`Decrease quantity of ${item.name}`}
                            onClick={() => changeBagQty(index, -1)}
                            disabled={item.quantity <= 1}
                          >
                            <Minus className="size-4" />
                          </Button>
                          <span className="w-9 text-center font-semibold">
                            {item.quantity}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label={`Increase quantity of ${item.name}`}
                            onClick={() => changeBagQty(index, 1)}
                          >
                            <Plus className="size-4" />
                          </Button>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          className="px-3 py-2.5 text-destructive hover:text-destructive"
                          onClick={() =>
                            setBag((prev) =>
                              prev.filter((_, idx) => idx !== index),
                            )
                          }
                        >
                          <Trash2 className="mr-1 size-4" />
                          Remove
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          Line discount
                          {(bagLines[index]?.lineDiscount ?? 0) > 0
                            ? ` · -${inr(bagLines[index].lineDiscount)}`
                            : ""}
                        </span>
                        <DiscountControl
                          mode={item.discountMode ?? "amount"}
                          value={
                            item.discountValue ? String(item.discountValue) : ""
                          }
                          onModeChange={(mode) =>
                            updateBagDiscount(index, { discountMode: mode })
                          }
                          onValueChange={(value) => {
                            const parsed = parseNum(value);
                            updateBagDiscount(index, {
                              discountValue:
                                value === "" || !Number.isFinite(parsed)
                                  ? 0
                                  : Math.max(0, parsed),
                            });
                          }}
                          label={`Discount for ${item.name}`}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
                </ScrollArea>

                <Separator />
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-medium">{inr(subtotal)}</span>
                  </div>
                  {lineDiscountTotal > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Line discounts</span>
                      <span>-{inr(lineDiscountTotal)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Extra bill discount</span>
                    <div className="flex items-center gap-2">
                      <ToggleGroup
                        type="single"
                        variant="outline"
                        value={discountMode}
                        onValueChange={(value) => {
                          if (value === "amount" || value === "percent")
                            setDiscountMode(value);
                        }}
                        aria-label="Discount type"
                      >
                        <ToggleGroupItem
                          value="amount"
                          aria-label="Discount in rupees"
                          className="min-w-11 px-3 py-2.5"
                        >
                          ₹
                        </ToggleGroupItem>
                        <ToggleGroupItem
                          value="percent"
                          aria-label="Discount in percent"
                          className="min-w-11 px-3 py-2.5"
                        >
                          %
                        </ToggleGroupItem>
                      </ToggleGroup>
                      <Input
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder="0"
                        inputMode="decimal"
                        className="h-11 w-20 py-2.5 text-right"
                        aria-label="Discount value"
                      />
                    </div>
                  </div>
                  {totalDiscount > 0 && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Total discount</span>
                      <span>-{inr(totalDiscount)}</span>
                    </div>
                  )}
                  <Separator />
                  <div className="flex justify-between pt-1 text-base font-bold">
                    <span>Total</span>
                    <span>{inr(total)}</span>
                  </div>
                </div>

                <Separator />
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="pos-customer-search" className="flex items-center gap-2">
                      <User className="size-4" />
                      Customer
                    </Label>
                    {customerId ? (
                      <Badge variant="success">
                        <UserCheck className="size-3.5" />
                        Existing customer
                      </Badge>
                    ) : isDefaultCustomer ? (
                      <Badge variant="secondary">Default · Local</Badge>
                    ) : (
                      <Badge variant="outline">New customer</Badge>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="pos-customer-search"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Search customer by name or phone"
                      className="h-11 py-2.5 pl-9 pr-12"
                      autoComplete="off"
                      enterKeyHint="search"
                      aria-label="Search customer by name or phone"
                    />
                    {customerSearch && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Clear customer search"
                        onClick={() => setCustomerSearch("")}
                        className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-muted-foreground"
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                  </div>

                  {customerSearch.trim().length >= 2 && (
                    <Command
                      shouldFilter={false}
                      className="rounded-md border"
                    >
                      <CommandList className="max-h-64">
                        {customerSearching ? (
                          <div className="space-y-2 p-3" aria-label="Searching customers">
                            <Skeleton className="h-11 w-full" />
                            <Skeleton className="h-11 w-full" />
                          </div>
                        ) : (
                          <>
                            <CommandEmpty>
                              No customer found — enter name &amp; phone below
                              to add a new one, or use Local.
                            </CommandEmpty>
                            <CommandGroup>
                              {customerResults.map((customer) => (
                                <CommandItem
                                  key={customer.id}
                                  value={`${customer.name} ${customer.phone}`}
                                  onSelect={() => selectCustomer(customer)}
                                  className="min-h-11 cursor-pointer p-3"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">
                                      {customer.name}
                                    </span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                      {customer.phone}
                                      {customer.address
                                        ? ` · ${customer.address}`
                                        : ""}
                                    </span>
                                  </span>
                                  {customer.id === customerId && (
                                    <Badge variant="success">Selected</Badge>
                                  )}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </>
                        )}
                      </CommandList>
                    </Command>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="pos-customer">Customer name</Label>
                      <Input
                        id="pos-customer"
                        value={customerName}
                        onChange={(e) =>
                          editCustomerField("name", e.target.value)
                        }
                        placeholder="Local"
                        className="h-11 py-2.5"
                        autoComplete="off"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pos-phone">Phone (for WhatsApp)</Label>
                      <Input
                        id="pos-phone"
                        value={phone}
                        onChange={(e) =>
                          editCustomerField("phone", e.target.value)
                        }
                        placeholder="10-digit mobile"
                        className="h-11 py-2.5"
                        inputMode="tel"
                        autoComplete="off"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pos-customer-address">Address</Label>
                      <Input
                        id="pos-customer-address"
                        value={customerAddress}
                        onChange={(e) =>
                          editCustomerField("address", e.target.value)
                        }
                        placeholder="Customer address"
                        className="h-11 py-2.5"
                        autoComplete="off"
                      />
                    </div>
                  </div>

                  {!isDefaultCustomer && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full px-4 py-2.5"
                      onClick={() => {
                        resetCustomerToLocal();
                        toast.success(
                          `Customer reset to Local · ${DEFAULT_CUSTOMER.phone}`,
                        );
                      }}
                    >
                      <X className="mr-2 size-4" />
                      Clear — use Local ({DEFAULT_CUSTOMER.phone})
                    </Button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label>Payment mode</Label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {PAYMENT_MODES.map((mode) => (
                      <Button
                        key={mode}
                        type="button"
                        variant={paymentMode === mode ? "default" : "outline"}
                        className="min-h-11 px-2 py-2.5"
                        onClick={() => setPaymentMode(mode)}
                      >
                        {mode}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pos-warranty">Warranty (whole bill)</Label>
                  <Select value={warranty} onValueChange={setWarranty}>
                    <SelectTrigger id="pos-warranty" className="h-11 py-2.5">
                      <SelectValue placeholder="Warranty" />
                    </SelectTrigger>
                    <SelectContent>
                      {WARRANTY_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={openPayment}
                >
                  Checkout · {inr(total)}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Sticky mobile checkout bar */}
      {bag.length > 0 && (
        <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-lg border bg-background p-3 shadow-lg lg:hidden">
          <div>
            <p className="text-xs text-muted-foreground">
              {bag.reduce((sum, i) => sum + i.quantity, 0)} item
              {bag.reduce((sum, i) => sum + i.quantity, 0) === 1 ? "" : "s"}
            </p>
            <p className="text-lg font-bold leading-tight">{inr(total)}</p>
          </div>
          <Button type="button" size="lg" onClick={openPayment}>
            Checkout
          </Button>
        </div>
      )}

      {/* Product sheet */}
      <Sheet
        open={selectedLive != null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl"
        >
          {selectedLive && (
            <div className="mx-auto w-full max-w-lg space-y-4">
              <SheetHeader className="text-left">
                <SheetTitle>{selectedLive.name}</SheetTitle>
                <SheetDescription>{selectedLive.barcode}</SheetDescription>
              </SheetHeader>

              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{selectedLive.category}</Badge>
                {selectedLive.dealerCode && (
                  <Badge variant="outline">
                    Dealer: {selectedLive.dealerCode}
                  </Badge>
                )}
                {selectedLive.purchaseCode && (
                  <Badge variant="outline">
                    Code: {selectedLive.purchaseCode}
                  </Badge>
                )}
                <StockBadge product={selectedLive} />
                {selectedInBag > 0 && (
                  <Badge variant="secondary">{selectedInBag} in bag</Badge>
                )}
              </div>

              <div className="flex items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="pos-sheet-price">Price (₹)</Label>
                  <Input
                    id="pos-sheet-price"
                    value={sheetPrice}
                    onChange={(e) => setSheetPrice(e.target.value)}
                    inputMode="decimal"
                    className="h-11 py-2.5 text-lg font-semibold"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Quantity</Label>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-11"
                      aria-label="Decrease quantity"
                      onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                      disabled={sheetQty <= 1}
                    >
                      <Minus className="size-4" />
                    </Button>
                    <span className="w-10 text-center text-lg font-semibold">
                      {sheetQty}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-11"
                      aria-label="Increase quantity"
                      onClick={() =>
                        setSheetQty((q) => Math.min(selectedMaxQty, q + 1))
                      }
                      disabled={sheetQty >= selectedMaxQty}
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label>Discount for this item</Label>
                  <p className="text-xs text-muted-foreground">
                    ₹ is total off this line; % is off the line amount.
                  </p>
                </div>
                <DiscountControl
                  mode={sheetDiscountMode}
                  value={sheetDiscountValue}
                  onModeChange={setSheetDiscountMode}
                  onValueChange={setSheetDiscountValue}
                  label="Item discount"
                />
              </div>
              {(() => {
                const unit = Number.isFinite(parseNum(sheetPrice))
                  ? Math.round(parseNum(sheetPrice))
                  : 0;
                const gross = unit * sheetQty;
                const off = lineDiscountAmount(
                  gross,
                  sheetDiscountMode,
                  parseNum(sheetDiscountValue),
                );
                return off > 0 ? (
                  <p className="rounded-md border border-dashed p-3 text-sm">
                    <span className="text-muted-foreground line-through">
                      {inr(gross)}
                    </span>{" "}
                    <span className="font-semibold">{inr(gross - off)}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {inr((gross - off) / sheetQty)} each · you save{" "}
                      {inr(off)}
                    </span>
                  </p>
                ) : null;
              })()}

              <div className="space-y-1.5">
                <Label htmlFor="pos-sheet-warranty">
                  Warranty (whole bill)
                </Label>
                <Select value={warranty} onValueChange={setWarranty}>
                  <SelectTrigger id="pos-sheet-warranty" className="h-11 py-2.5">
                    <SelectValue placeholder="Warranty" />
                  </SelectTrigger>
                  <SelectContent>
                    {WARRANTY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <SheetFooter>
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={addSelectedToBag}
                  disabled={selectedMaxQty <= 0}
                >
                  {selectedLive.stockQty <= 0
                    ? "Out of stock"
                    : selectedMaxQty <= 0
                      ? "All stock already in bag"
                      : `Add to Bag · ${inr(
                          (Number.isFinite(parseNum(sheetPrice))
                            ? Math.round(parseNum(sheetPrice))
                            : 0) *
                            sheetQty -
                            lineDiscountAmount(
                              (Number.isFinite(parseNum(sheetPrice))
                                ? Math.round(parseNum(sheetPrice))
                                : 0) * sheetQty,
                              sheetDiscountMode,
                              parseNum(sheetDiscountValue),
                            ),
                        )}`}
                </Button>
              </SheetFooter>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Quick-add unknown barcode */}
      <Sheet
        open={quickOpen}
        onOpenChange={(open) => {
          if (!quickSaving) setQuickOpen(open);
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl"
        >
          <form
            onSubmit={(e) => void submitQuickAdd(e)}
            className="mx-auto w-full max-w-lg space-y-4"
          >
            <SheetHeader className="text-left">
              <SheetTitle>New product</SheetTitle>
              <SheetDescription>
                This barcode isn&apos;t in product master yet. Add it once —
                next scan it bills straight away.
              </SheetDescription>
            </SheetHeader>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="pos-quick-barcode">Barcode</Label>
                <Input
                  id="pos-quick-barcode"
                  value={quick.barcode}
                  onChange={(e) =>
                    setQuick((q) => ({ ...q, barcode: e.target.value }))
                  }
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="pos-quick-name">Product name *</Label>
                <Input
                  id="pos-quick-name"
                  value={quick.name}
                  onChange={(e) =>
                    setQuick((q) => ({ ...q, name: e.target.value }))
                  }
                  placeholder="e.g. Safari Trolley Bag 65cm"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pos-quick-category">Product type / category *</Label>
                <Select
                  value={quick.category}
                  onValueChange={(value) =>
                    setQuick((q) => ({ ...q, category: value }))
                  }
                >
                  <SelectTrigger id="pos-quick-category" className="h-11 py-2.5">
                    <SelectValue placeholder="Select product type / category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((category) => (
                      <SelectItem key={category} value={category}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Categories and dealers come from the Products / Dealers tables —
                add new ones there first.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="pos-quick-dealer">Dealer</Label>
                <Select
                  value={quick.dealer}
                  onValueChange={(value) =>
                    setQuick((q) => ({ ...q, dealer: value }))
                  }
                >
                  <SelectTrigger id="pos-quick-dealer" className="h-11 py-2.5">
                    <SelectValue placeholder="Select dealer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No dealer</SelectItem>
                    {dealers.map((dealer) => (
                      <SelectItem key={dealer} value={dealer}>
                        {dealer}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pos-quick-code">Purchase code</Label>
                <Input
                  id="pos-quick-code"
                  value={quick.purchaseCode}
                  onChange={(e) =>
                    setQuick((q) => ({ ...q, purchaseCode: e.target.value }))
                  }
                  placeholder="e.g. ECBB"
                  autoComplete="off"
                  autoCapitalize="characters"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pos-quick-price">Selling price (₹) *</Label>
                <Input
                  id="pos-quick-price"
                  value={quick.price}
                  onChange={(e) =>
                    setQuick((q) => ({ ...q, price: e.target.value }))
                  }
                  inputMode="decimal"
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pos-quick-stock">Stock qty *</Label>
                <Input
                  id="pos-quick-stock"
                  value={quick.stock}
                  onChange={(e) =>
                    setQuick((q) => ({ ...q, stock: e.target.value }))
                  }
                  inputMode="numeric"
                />
              </div>
            </div>

            {quickError && (
              <Alert variant="destructive">
                <AlertDescription>{quickError}</AlertDescription>
              </Alert>
            )}

            <SheetFooter>
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={quickSaving}
              >
                {quickSaving && (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                )}
                Save product &amp; add to bag
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Payment */}
      <Dialog
        open={paymentOpen}
        onOpenChange={(open) => {
          if (!submitting) setPaymentOpen(open);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Take payment</DialogTitle>
            <DialogDescription>
              {customerName.trim() || DEFAULT_CUSTOMER.name}
              {!isDefaultCustomer && phone.trim() ? ` · ${phone.trim()}` : ""} ·{" "}
              {paymentMode} · Warranty{" "}
              {warrantyLabel(warranty)}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <p className="text-center text-4xl font-bold">{inr(total)}</p>

            {paymentMode === "Cash" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="pos-tendered">Cash tendered (₹)</Label>
                  <Input
                    id="pos-tendered"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                    inputMode="decimal"
                    className="h-12 text-center text-xl font-semibold"
                    autoFocus
                  />
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="px-4 py-2.5"
                    onClick={() => setTendered(String(total))}
                  >
                    Exact {inr(total)}
                  </Button>
                  {TENDER_CHIPS.map((chip) => (
                    <Button
                      key={chip}
                      type="button"
                      variant="outline"
                      className="px-4 py-2.5"
                      onClick={() => setTendered(String(chip))}
                    >
                      {inr(chip)}
                    </Button>
                  ))}
                </div>
                {changeDue != null && (
                  <p className="rounded-md border border-green-600/40 bg-green-50 p-3 text-center font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-400">
                    Change to return: {inr(changeDue)}
                  </p>
                )}
                {shortBy != null && (
                  <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-center font-semibold text-destructive">
                    Short by {inr(shortBy)}
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-md border p-3 text-center text-sm text-muted-foreground">
                Collect {inr(total)} via {paymentMode}, then confirm.
              </p>
            )}

            {checkoutError && (
              <Alert variant="destructive">
                <AlertDescription>{checkoutError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => setPaymentOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="lg"
              className="flex-1"
              onClick={() => void confirmCheckout()}
              disabled={submitting || (paymentMode === "Cash" && shortBy != null)}
            >
              {submitting && <Loader2 className="mr-2 size-4 animate-spin" />}
              Confirm · {inr(total)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
