-- OPTIONAL one-time repair for POS test invoices created BEFORE the
-- final-amount fix, where InvoiceItem.price/amount still hold the original
-- rate while Invoice."totalAmount" is already discounted.
--
-- Run ONLY after `npx prisma migrate deploy` (needs originalPrice /
-- discountAmount columns), after taking a backup, and review the preview
-- SELECT first. It is idempotent: repaired invoices have
-- SUM(item.amount) = Invoice."totalAmount" and are skipped on re-run.
-- Invoice."totalProfit" is left unchanged: it was already
-- SUM(item.profit) - discount, and each item.profit drops by exactly its
-- allocated discount below.

-- 1) Preview affected invoices:
SELECT i.id,
       i."totalAmount",
       i."discountAmount",
       SUM(it.amount) AS stored_item_total,
       SUM(it.amount) - i."totalAmount" AS discount_to_allocate
FROM "Invoice" i
JOIN "InvoiceItem" it ON it."invoiceId" = i.id
GROUP BY i.id, i."totalAmount", i."discountAmount"
HAVING SUM(it.amount) > i."totalAmount"
ORDER BY i.id;

-- 2) Repair (proportional allocation, whole rupees; rounding remainder
--    goes to the largest line so line amounts sum exactly to the total):
BEGIN;

WITH affected AS (
  SELECT i.id AS invoice_id,
         SUM(it.amount) AS stored_total,
         SUM(it.amount) - i."totalAmount" AS discount
  FROM "Invoice" i
  JOIN "InvoiceItem" it ON it."invoiceId" = i.id
  GROUP BY i.id, i."totalAmount"
  HAVING SUM(it.amount) > i."totalAmount"
),
alloc AS (
  SELECT it.id,
         it."invoiceId",
         it.price AS old_price,
         it.amount AS old_amount,
         it.quantity,
         FLOOR(a.discount::numeric * it.amount / a.stored_total)::int AS base_discount,
         ROW_NUMBER() OVER (
           PARTITION BY it."invoiceId" ORDER BY it.amount DESC, it.id
         ) AS rn
  FROM "InvoiceItem" it
  JOIN affected a ON a.invoice_id = it."invoiceId"
),
final_alloc AS (
  SELECT al.*,
         al.base_discount
           + CASE WHEN al.rn = 1 THEN
               a.discount - SUM(al.base_discount) OVER (PARTITION BY al."invoiceId")
             ELSE 0 END AS allocated_discount
  FROM alloc al
  JOIN affected a ON a.invoice_id = al."invoiceId"
)
UPDATE "InvoiceItem" it
SET "originalPrice" = fa.old_price,
    "discountAmount" = fa.allocated_discount,
    amount = fa.old_amount - fa.allocated_discount,
    price = ROUND((fa.old_amount - fa.allocated_discount)::numeric / fa.quantity)::int,
    profit = it.profit - fa.allocated_discount
FROM final_alloc fa
WHERE it.id = fa.id;

COMMIT;

-- 3) Verify: this should return no rows.
SELECT i.id, i."totalAmount", SUM(it.amount) AS stored_item_total
FROM "Invoice" i
JOIN "InvoiceItem" it ON it."invoiceId" = i.id
GROUP BY i.id, i."totalAmount"
HAVING SUM(it.amount) > i."totalAmount"
ORDER BY i.id;
