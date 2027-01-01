export interface PosProduct {
  id: string;
  barcode: string;
  name: string;
  category: string;
  dealerCode: string;
  purchaseCode: string;
  sellingPrice: number;
  stockQty: number;
  lowStockThreshold: number;
  active: boolean;
}

export interface PosProductInput {
  id?: string;
  barcode: string;
  name: string;
  category: string;
  dealerCode: string;
  purchaseCode: string;
  sellingPrice: number;
  stockQty: number;
  lowStockThreshold: number;
  active: boolean;
}

export interface PosCartItem {
  productMasterId: string;
  barcode: string;
  name: string;
  category: string;
  dealerCode: string;
  purchaseCode: string;
  /** Original unit price before any discount. */
  price: number;
  quantity: number;
  /** Per-line discount entered in the product sheet / bag. */
  discountMode?: "amount" | "percent";
  /** ₹ total for the whole line, or % of the line gross. */
  discountValue?: number;
}

export interface PosCheckoutInput {
  items: PosCartItem[];
  /** Existing Customer row selected in POS search, if any. */
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMode: string; // Cash | Online | Card | Cheque
  warrantyPeriod: string; // days as string, e.g. "365"
  /** Extra bill-level discount, applied after per-line discounts. */
  discountAmount: number;
  amountTendered: number | null;
}

export type PosResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; message: string };
