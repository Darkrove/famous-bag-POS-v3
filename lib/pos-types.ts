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
  price: number;
  quantity: number;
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
  discountAmount: number;
  amountTendered: number | null;
}

export type PosResult<T> =
  | { status: "success"; data: T }
  | { status: "error"; message: string };
