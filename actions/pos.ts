"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import type {
  PosCheckoutInput,
  PosProduct,
  PosProductInput,
  PosResult,
} from "@/lib/pos-types";
import { allocateDiscount, lineDiscountAmount } from "@/lib/invoice-discount";
import { calculateProfitFromAmount } from "@/lib/utils";

async function requireUser() {
  const session = await auth();
  return session?.user ?? null;
}

function toPosProduct(p: {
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
}): PosProduct {
  return { ...p };
}

export async function listPosProducts(): Promise<PosResult<PosProduct[]>> {
  if (!(await requireUser()))
    return { status: "error", message: "You must be signed in." };
  try {
    const rows = await db.productMaster.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
    });
    return { status: "success", data: rows.map(toPosProduct) };
  } catch {
    return {
      status: "error",
      message:
        "Product master table not found. Run the POS v3 migration (prisma migrate deploy) on the shared database first.",
    };
  }
}

export async function upsertPosProduct(
  input: PosProductInput,
): Promise<PosResult<PosProduct>> {
  if (!(await requireUser()))
    return { status: "error", message: "You must be signed in." };
  const barcode = input.barcode.trim();
  if (!barcode || !input.name.trim() || !input.category.trim())
    return { status: "error", message: "Barcode, name and category are required." };
  if (input.sellingPrice < 0 || input.stockQty < 0)
    return { status: "error", message: "Price and stock cannot be negative." };
  try {
    // Category/dealer must come from the existing Products/Dealers tables
    // (dropdowns in the UI). Legacy values already saved on this product are
    // allowed unchanged so editing old rows never breaks.
    const [categoryRows, dealerRows, existing] = await Promise.all([
      db.product.findMany({ select: { label: true } }),
      db.dealer.findMany({ select: { label: true } }),
      input.id
        ? db.productMaster.findUnique({
            where: { id: input.id },
            select: { category: true, dealerCode: true },
          })
        : Promise.resolve(null),
    ]);
    const canonical = (rows: { label: string }[], value: string) =>
      rows.find((r) => r.label.toLowerCase() === value.trim().toLowerCase())
        ?.label;
    const category =
      canonical(categoryRows, input.category) ??
      (existing && existing.category === input.category.trim()
        ? existing.category
        : null);
    if (!category)
      return {
        status: "error",
        message:
          "Select a product type / category from the dropdown. Add new categories in Products (admin) first.",
      };
    const dealerInput = input.dealerCode.trim();
    const dealerCode = !dealerInput
      ? ""
      : (canonical(dealerRows, dealerInput) ??
        (existing && existing.dealerCode === dealerInput
          ? existing.dealerCode
          : null));
    if (dealerCode === null)
      return {
        status: "error",
        message:
          "Select a dealer from the dropdown. Add new dealers in Dealers (admin) first.",
      };
    const data = {
      barcode,
      name: input.name.trim(),
      category,
      dealerCode,
      purchaseCode: input.purchaseCode.trim().toUpperCase(),
      sellingPrice: Math.round(input.sellingPrice),
      stockQty: Math.round(input.stockQty),
      lowStockThreshold: Math.max(0, Math.round(input.lowStockThreshold)),
      active: input.active,
    };
    const row = input.id
      ? await db.productMaster.update({ where: { id: input.id }, data })
      : await db.productMaster.create({ data });
    revalidatePath("/dashboard/product-master");
    revalidatePath("/dashboard/pos");
    return { status: "success", data: toPosProduct(row) };
  } catch (e) {
    const msg = e instanceof Error && e.message.includes("Unique")
      ? "That barcode already exists in product master."
      : "Failed to save product.";
    return { status: "error", message: msg };
  }
}

export async function adjustPosStock(
  id: string,
  delta: number,
): Promise<PosResult<PosProduct>> {
  if (!(await requireUser()))
    return { status: "error", message: "You must be signed in." };
  try {
    const row = await db.productMaster.update({
      where: { id },
      data: { stockQty: { increment: Math.round(delta) } },
    });
    if (row.stockQty < 0) {
      await db.productMaster.update({
        where: { id },
        data: { stockQty: 0 },
      });
      return { status: "error", message: "Stock cannot go below zero." };
    }
    revalidatePath("/dashboard/product-master");
    return { status: "success", data: toPosProduct(row) };
  } catch {
    return { status: "error", message: "Failed to adjust stock." };
  }
}

/**
 * Scan-to-bill checkout. Creates a normal Invoice/InvoiceItem (same tables v2
 * reads) and decrements stock in one transaction. Stock is re-checked inside
 * the transaction so two counters cannot oversell the last piece.
 */
export async function createPosInvoice(
  input: PosCheckoutInput,
): Promise<PosResult<{ invoiceId: number; total: number; change: number }>> {
  const user = await requireUser();
  if (!user) return { status: "error", message: "You must be signed in." };
  if (!input.items.length)
    return { status: "error", message: "Bag is empty." };

  // Discount order: per-line discount first (₹ total for the line or % of
  // its gross), then the optional extra bill discount spread across the
  // after-line amounts. InvoiceItem.price/amount store the FINAL charged
  // values, so analytics (which sum item amount/profit) equal cash collected.
  const grossLines = input.items.map((i) => {
    const price = Math.max(0, Math.round(i.price));
    const quantity = Math.max(1, Math.round(i.quantity));
    const grossAmount = price * quantity;
    const lineDiscount = lineDiscountAmount(
      grossAmount,
      i.discountMode,
      i.discountValue,
    );
    return { ...i, price, quantity, grossAmount, lineDiscount, afterLineAmount: grossAmount - lineDiscount };
  });
  const grossSubtotal = grossLines.reduce((s, i) => s + i.grossAmount, 0);
  const lineDiscountTotal = grossLines.reduce((s, i) => s + i.lineDiscount, 0);
  const afterLineSubtotal = grossSubtotal - lineDiscountTotal;
  const billDiscount = Math.min(
    Math.max(0, Math.round(input.discountAmount || 0)),
    afterLineSubtotal,
  );
  const billAllocation = allocateDiscount(
    grossLines.map((i) => ({
      amount: i.afterLineAmount,
      quantity: i.quantity,
      price: i.price,
    })),
    billDiscount,
  );
  const lines = grossLines.map((i, idx) => {
    const allocatedBillDiscount = billAllocation[idx]?.lineDiscount ?? 0;
    const finalAmount = i.afterLineAmount - allocatedBillDiscount;
    return {
      ...i,
      allocatedBillDiscount,
      totalLineDiscount: i.lineDiscount + allocatedBillDiscount,
      finalAmount,
      // Whole-rupee unit rate closest to finalAmount / quantity; `amount`
      // is the exact charged total when it does not divide evenly.
      finalPrice: Math.round(finalAmount / i.quantity),
      profit: calculateProfitFromAmount(i.purchaseCode, finalAmount, i.quantity),
    };
  });
  const totalDiscount = lineDiscountTotal + billDiscount;
  const total = afterLineSubtotal - billDiscount;
  const tendered =
    input.paymentMode === "Cash" && input.amountTendered != null
      ? Math.round(input.amountTendered)
      : null;
  if (tendered != null && tendered < total)
    return { status: "error", message: "Amount tendered is less than total." };
  const change = tendered != null ? tendered - total : 0;

  const runCheckout = (includeAuditColumns: boolean) =>
    db.$transaction(async (tx) => {
      for (const item of lines) {
        const updated = await tx.productMaster.updateMany({
          where: {
            id: item.productMasterId,
            active: true,
            stockQty: { gte: item.quantity },
          },
          data: { stockQty: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new Error(
            `Insufficient stock for ${item.name}. Refresh and check stock.`,
          );
        }
      }

      // Customer snapshot: a selected existing customer is re-read from the
      // DB so the invoice always carries that row's exact name/phone/address
      // (never stale or tampered client values). Otherwise quick-add / the
      // default Local customer is matched by name+phone, created if absent.
      let customer;
      if (input.customerId) {
        customer = await tx.customer.findUnique({
          where: { id: input.customerId },
        });
        if (!customer) {
          throw new Error(
            "Selected customer no longer exists. Search and select the customer again, or use Local.",
          );
        }
      } else {
        const name = input.customerName.trim() || "Local";
        const phone = input.customerPhone.trim() || "1234567890";
        const address = input.customerAddress.trim() || "Dombivli";
        customer = await tx.customer.findFirst({
          where: { phone, name },
        });
        if (!customer) {
          customer = await tx.customer.create({
            data: { name, phone, address },
          });
        }
      }
      const customerSnapshot = {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerAddress: customer.address,
      };

      const totalProfit = lines.reduce((s, i) => s + i.profit, 0);

      return tx.invoice.create({
        data: {
          ...customerSnapshot,
          cashierName: user.name ?? user.email ?? "POS",
          totalAmount: total,
          totalProfit,
          totalQuantity: lines.reduce((s, i) => s + i.quantity, 0),
          paymentMode: input.paymentMode,
          warrantyPeriod: input.warrantyPeriod,
          discountAmount: totalDiscount,
          amountTendered: tendered,
          changeReturned: tendered != null ? change : null,
          items: {
            create: lines.map((i) => ({
              productCategory: i.category,
              note: i.name,
              quantity: i.quantity,
              // FINAL charged rate/amount (after all discounts).
              price: i.finalPrice,
              amount: i.finalAmount,
              code: i.purchaseCode,
              profit: i.profit,
              dealerCode: i.dealerCode,
              productMasterId: i.productMasterId,
              // Internal audit only; never shown on the customer invoice.
              ...(includeAuditColumns
                ? {
                    originalPrice: i.price,
                    discountAmount: i.totalLineDiscount,
                  }
                : {}),
            })),
          },
        },
      });
    });

  try {
    let invoice;
    try {
      invoice = await runCheckout(true);
    } catch (e) {
      // Deploy-before-migrate safety: if the audit columns do not exist yet,
      // the transaction rolled back (stock/customer untouched), so retry
      // once without them. Final price/amount/profit are still stored.
      const msg = e instanceof Error ? e.message : "";
      if (!/originalPrice|discountAmount|P2022|column.*does not exist/i.test(msg))
        throw e;
      invoice = await runCheckout(false);
    }

    revalidatePath("/dashboard/invoices");
    revalidatePath("/dashboard/pos");
    revalidatePath("/dashboard/product-master");
    return {
      status: "success",
      data: { invoiceId: invoice.id, total, change },
    };
  } catch (e) {
    return {
      status: "error",
      message:
        e instanceof Error
          ? e.message
          : "Failed to create invoice. Please try again.",
    };
  }
}
