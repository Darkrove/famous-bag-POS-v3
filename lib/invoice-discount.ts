/**
 * Proportional discount allocation for invoice display.
 *
 * A POS bill stores original item prices/amounts plus one invoice-level
 * discountAmount. For display, the discount is spread across lines in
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
