/**
 * Proportional discount allocation for invoice display.
 *
 * New POS bills store FINAL item prices/amounts (after discount) plus
 * Invoice.discountAmount as an internal total-discount audit figure, so
 * display must NOT allocate that again. This helper is used at checkout /
 * in the bag to spread an extra bill-level discount across lines, and for
 * legacy invoices whose stored line amounts are still pre-discount
 * (sum of amounts > invoice total). The discount is spread in
 * proportion to each line amount (largest-remainder rounding, whole
 * rupees) so that:
 *   sum(effective line totals) === subtotal - discount === invoice total
 * Example: one ₹2,999 item with ₹499 discount -> effective ₹2,500.
 */

export interface DiscountLine {
  /** Original line amount (price x quantity), whole rupees. */
  amount: number;
  quantity: number;
  /** Original unit price, whole rupees. */
  price: number;
}

export interface EffectiveLine {
  /** Original line amount. */
  originalAmount: number;
  /** Discount allocated to this line. */
  lineDiscount: number;
  /** Amount actually charged for this line. */
  effectiveAmount: number;
  /** Effective unit rate (effectiveAmount / quantity). */
  effectiveRate: number;
  hasDiscount: boolean;
}

export function allocateDiscount(
  lines: DiscountLine[],
  discountAmount: number,
): EffectiveLine[] {
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const discount = Math.max(
    0,
    Math.min(Math.round(discountAmount || 0), subtotal),
  );

  if (discount <= 0 || subtotal <= 0) {
    return lines.map((l) => ({
      originalAmount: l.amount,
      lineDiscount: 0,
      effectiveAmount: l.amount,
      effectiveRate: l.quantity > 0 ? l.amount / l.quantity : l.price,
      hasDiscount: false,
    }));
  }

  // Largest-remainder allocation in whole rupees.
  const raw = lines.map((l) => (discount * l.amount) / subtotal);
  const allocated = raw.map((v) => Math.floor(v));
  let remainder = discount - allocated.reduce((s, v) => s + v, 0);
  const byFraction = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of byFraction) {
    if (remainder <= 0) break;
    // Never allocate more than the line amount.
    if (allocated[i] < lines[i].amount) {
      allocated[i] += 1;
      remainder -= 1;
    }
  }

  return lines.map((l, i) => {
    const effectiveAmount = l.amount - allocated[i];
    return {
      originalAmount: l.amount,
      lineDiscount: allocated[i],
      effectiveAmount,
      effectiveRate:
        l.quantity > 0 ? effectiveAmount / l.quantity : effectiveAmount,
      hasDiscount: allocated[i] > 0,
    };
  });
}

/** Per-line discount in whole rupees: ₹ total for the line, or % of gross. */
export function lineDiscountAmount(
  grossAmount: number,
  mode: "amount" | "percent" | undefined,
  value: number | undefined,
): number {
  const gross = Math.max(0, Math.round(grossAmount || 0));
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0 || gross <= 0) return 0;
  if (mode === "percent")
    return Math.min(gross, Math.round((gross * Math.min(v, 100)) / 100));
  return Math.min(gross, Math.round(v));
}
