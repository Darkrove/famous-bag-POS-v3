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
import { calculateProfit } from "@/lib/utils";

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

  const subtotal = input.items.reduce(
    (s, i) => s + i.price * i.quantity,
    0,
  );
  const discount = Math.min(
    Math.max(0, Math.round(input.discountAmount)),
    subtotal,
  );
  const total = subtotal - discount;
  const tendered =
    input.paymentMode === "Cash" && input.amountTendered != null
      ? Math.round(input.amountTendered)
      : null;
  if (tendered != null && tendered < total)
    return { status: "error", message: "Amount tendered is less than total." };
  const change = tendered != null ? tendered - total : 0;

  try {
    const invoice = await db.$transaction(async (tx) => {
      for (const item of input.items) {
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

      const totalProfit =
        input.items.reduce(
          (s, i) =>
            s + calculateProfit(i.purchaseCode, i.price, i.quantity),
          0,
        ) - discount;

      return tx.invoice.create({
        data: {
          ...customerSnapshot,
          cashierName: user.name ?? user.email ?? "POS",
          totalAmount: total,
          totalProfit,
          totalQuantity: input.items.reduce((s, i) => s + i.quantity, 0),
          paymentMode: input.paymentMode,
          warrantyPeriod: input.warrantyPeriod,
          discountAmount: discount,
          amountTendered: tendered,
          changeReturned: tendered != null ? change : null,
          items: {
            create: input.items.map((i) => ({
              productCategory: i.category,
              note: i.name,
              quantity: i.quantity,
              price: i.price,
              amount: i.price * i.quantity,
              code: i.purchaseCode,
              profit: calculateProfit(i.purchaseCode, i.price, i.quantity),
              dealerCode: i.dealerCode,
              productMasterId: i.productMasterId,
            })),
          },
        },
      });
    });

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
