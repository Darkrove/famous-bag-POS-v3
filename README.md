# Famous Bag POS v3

Scan-to-bill point of sale for **Famous Bag House**, forked from
[bag-bee-v2](https://bag-bee-v2.vercel.app) (the Famous Bag invoice app) and
extended with a product master, barcode labels, stock tracking and a
scan-to-bill counter screen.

Unlike v2, **v3 has no customer-facing homepage**. The root route (`/`) goes
straight to the login page when signed out, and to the POS dashboard
(`/dashboard/pos`) when signed in. Keep v2 as the public shop site.

## ⚠️ Same database as v2 — read this first

v3 is designed to run against **the exact same production database as v2**.
That is deliberate:

- Invoices created by scanning in v3 are normal `Invoice` / `InvoiceItem`
  rows, so they **appear in v2 immediately** (invoice list, analytics,
  day-end report, customers — all shared).
- Users, dealers, categories and customers are shared too. Sign in with the
  same Google account you use on v2.
- It also means careless database commands here can hurt the live shop.
  **Never** run `prisma migrate reset`, `prisma db push`, or
  `npm run migrate` (`prisma migrate dev`) against the production database.
  The only production migration command is `prisma migrate deploy`, run
  once, from this repo (see Setup).

### The migration is additive only

The v3 migration (`prisma/migrations/20270101120000_pos_v3_scan_to_bill`)
only **adds** things; it does not rename, drop or alter existing data:

- New table `product_master` (barcode, name, category, dealer, purchase
  code, selling price, stock qty, low-stock threshold, active flag), with a
  unique index on `barcode`.
- `Invoice.discountAmount` — integer, `NOT NULL DEFAULT 0`.
- `Invoice.amountTendered` and `Invoice.changeReturned` — nullable integers.
- `InvoiceItem.productMasterId` — nullable foreign key to `product_master`
  (`ON DELETE SET NULL`).
- `InvoiceItem.originalPrice` (nullable) and `InvoiceItem.discountAmount`
  (`NOT NULL DEFAULT 0`, migration `20270101180000_pos_line_discount_audit`)
  — internal audit of the original unit price and total discount per line.
- New table `app_settings` (key/value, migration
  `20270101200000_app_settings_label`) — shop-wide settings, currently the
  barcode label/sticker defaults from **Settings → Barcode label / sticker**
  (preset/custom size, gap, margin, thermal/A4, copies default, layout
  template — Standard / Price Tag / Compact / Product+Price — orientation,
  price/barcode position, alignment, element toggles, font/barcode sliders,
  border). Admin saves, all staff read; Product Master
  label printing loads these defaults and can override per print run.
  Before this migration runs, label settings fall back to device
  localStorage, so printing keeps working.

**Discount truth:** per-line discounts (₹ total for the line, or % of the
line amount) are set in the product sheet after scanning, and can be edited
per line in the bag; an optional extra bill discount then applies on top.
`InvoiceItem.price` / `amount` / `profit` store the **final charged**
values, `Invoice.totalAmount` / `totalProfit` are their sums, and
`Invoice.discountAmount` is the total discount given (internal only — the
customer invoice shows final values with no discount mention). Analytics,
category/dealer leaderboards and day-end therefore match cash collected.

Deploying this code before running `prisma migrate deploy` is safe: POS
checkout retries without the audit columns if they do not exist yet, and
invoice reads do not select them. Run the migration once to start storing
the per-line audit values. For POS test invoices created before this fix
(stored line amounts still pre-discount), see the optional, idempotent
`scripts/repair-legacy-pos-discount-invoices.sql` — preview first, back up,
never run it blindly on production.

Because every new column is nullable or defaulted, **v2 keeps working
unchanged on the migrated database** — it simply ignores the new table and
columns. Invoices created in v2 have `discountAmount = 0` and no product
link, exactly as before.

### Rollback = keep using v2

There is nothing to undo. If v3 misbehaves, stop using the v3 domain and
bill from v2 as before. Do **not** drop `product_master` or the new columns
to "roll back" — they are harmless to v2, and dropping them would destroy
v3 stock data and the discount/tendered details of v3 invoices. Fix v3,
redeploy, and carry on.

## Features

- **Scan to bill** (`/dashboard/pos`): scan or type a barcode, build the
  bag, apply a discount, take cash and see change due. Checkout creates a
  normal invoice and decrements stock in one transaction, re-checking stock
  inside the transaction so two counters cannot oversell the last piece.
- **Product master** (`/dashboard/product-master`): add/edit products
  (barcode, name, category, dealer, purchase code, price, stock,
  low-stock threshold, active), search, low-stock filter and badges, and
  one-tap stock +/− adjustment.
- **Barcode labels**: generate internal EAN-13 codes (prefix `200`, the
  GS1 in-store range, so they never clash with manufacturer barcodes) or
  keep the manufacturer's barcode. Print 50 × 30 mm labels with shop name,
  product name, price and scannable EAN-13 bars; quantity defaults to stock
  on hand. Non-EAN-13 codes print as large text instead of bars. Layout is
  customizable in Settings (templates incl. a Helett-style bordered PRICE
  tag, positions, alignment, sliders). For Helett H65C-type Bluetooth
  printers (58 mm max width, 203 DPI, WePrint/OpenLabel app): an iPhone
  browser cannot Bluetooth-print directly, so download the label PNG
  (exact mm → px at 203 DPI, single per product or ZIP of selected) from
  Product Master and import it in the app at the same sticker size; on
  Windows/Mac the USB driver can print from the browser (100% scale,
  margins None). Print/scan one test label before bulk.
- **Everything from v2**: invoices, customers, dealers, analytics and the
  day-end report, invite-only registration and Google sign-in — on the
  shared data.
- **Camera scanning** uses the browser `BarcodeDetector` API: works in
  **Chrome on Android**. On **iOS** (Safari has no `BarcodeDetector`), use
  manual barcode entry/search or a Bluetooth/USB barcode scanner, which
  types the code like a keyboard and works everywhere.

## Setup

### 1. Environment variables

Create a **separate Vercel project** for v3 (step 4) and set these in it.
Most values are copied from the v2 project; only the URLs change.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | **Same as v2** (pooled connection string of the shared database) |
| `DIRECT_URL` | **Same as v2** (direct connection string; Prisma migrations use this) |
| `AUTH_SECRET` | Same as v2, ideally — keeps sessions/invite tokens consistent |
| `GOOGLE_CLIENT_ID` | Same Google OAuth client as v2 (if v2 names it `AUTH_GOOGLE_ID`, copy that value) |
| `GOOGLE_CLIENT_SECRET` | Same as v2 (v2 alias: `AUTH_GOOGLE_SECRET`) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Copy from v2 (required by env validation, inherited from the template) |
| `RESEND_API_KEY` | Copy from v2 (magic-link email) |
| `ALLOWED_SIGNIN_EMAILS` | Optional; copy from v2 if set there |
| `BOOTSTRAP_ADMIN_EMAIL` | **Set this on a new/separate database** — owner's email, e.g. `samaralishaikh212@gmail.com`. That account may register without an invitation and is ensured `ADMIN` (see "First sign-in on a new database" below) |
| `NEXT_PUBLIC_APP_URL` | The **new v3 domain**, e.g. `https://famous-bag-pos-v3.vercel.app` |
| `AUTH_URL` / `NEXTAUTH_URL` | The **new v3 domain** (same value as `NEXT_PUBLIC_APP_URL`) |

Do not point `NEXT_PUBLIC_APP_URL` / `AUTH_URL` at the v2 domain — auth
callbacks and links would go to the wrong app.

### 2. Google OAuth redirect URI

In [Google Cloud Console](https://console.cloud.google.com/apis/credentials),
open the OAuth client used by v2 and **add** (do not replace the v2 entry):

- Authorized redirect URI:
  `https://NEW-DOMAIN/api/auth/callback/google`
  (replace `NEW-DOMAIN` with the real v3 domain)
- Authorized JavaScript origin: `https://NEW-DOMAIN`

Without this, Google sign-in on v3 fails with `redirect_uri_mismatch`.
Changes can take a few minutes to propagate.

### 3. Run the migration — once, before first v3 deploy

Take a database backup/snapshot first. Then, from a checkout of **this**
repo with the production `DATABASE_URL` / `DIRECT_URL` in `.env`:

```bash
npx prisma migrate deploy
```

- Run this **once**, before the first v3 deployment serves traffic. v3
  pages error with "Product master table not found" until it has run.
- **Never run migrations from the v2 repo** for v3 changes — v2 does not
  know about this migration.
- The Vercel build only runs `prisma generate` (via `postinstall`); it does
  not migrate. Deploying v3 code never changes the database by itself.

### 4. Deploy on Vercel

1. Vercel → **Add New Project** → import this repository (a separate
   project from bag-bee-v2; do not reuse the v2 project).
2. Add the environment variables from step 1.
3. Deploy. Framework preset: Next.js; no custom build command needed.

### First sign-in on a new (separate) database

If v3 points at a **different, fresh database** instead of the shared v2
one, registration being invite-only would lock everyone out: no user
exists yet who could send the first invitation. Two bootstrap rules
prevent that:

1. **`BOOTSTRAP_ADMIN_EMAIL`** — set it in Vercel to the owner's email
   (e.g. `BOOTSTRAP_ADMIN_EMAIL=samaralishaikh212@gmail.com`), redeploy,
   and sign in with Google using that email. The account is created
   without an invitation and granted `ADMIN`. Afterwards you can remove
   the variable (keeping it is harmless — it only re-promotes that one
   account to `ADMIN` on sign-in — but removing it is tighter).
2. **Empty User table fallback** — even without the variable, if the
   `users` table is completely empty, the first account to register is
   allowed and promoted to `ADMIN`. As soon as one user exists, strict
   invite-only registration applies again, so existing databases are
   unaffected.

For a fresh database, first create the schema by running **all**
migrations against it (not just the v3 one):

```bash
# .env DATABASE_URL / DIRECT_URL pointing at the NEW database
npx prisma migrate deploy
```

Then deploy with `BOOTSTRAP_ADMIN_EMAIL` set and sign in. From Admin →
Users you can then invite staff as usual. Note a separate database means
v3 invoices/users/products are **not** shared with v2.

### 5. Test on a few products first

Do not enter the full catalogue on day one:

1. Sign in on the v3 domain; confirm `/` lands on the POS screen.
2. In **Product Master**, add **3–5 products** — mix one manufacturer
   barcode and one generated internal barcode. Set realistic stock.
3. Print labels for them (label printer, 100% scale, headers/footers off)
   and stick them on the actual bags.
4. In **Scan to Bill**, scan each label (camera on Android Chrome, or a
   USB/Bluetooth scanner), check name/price, add a discount, tender cash
   and confirm the change calculation.
5. Complete the bill, then verify all three:
   - stock decremented in Product Master,
   - the invoice appears in **v3**, and
   - the same invoice appears in **v2** (shared database working).
6. Only then roll out: add the remaining products in batches, print labels,
   and keep v2 open as the fallback counter until scanning feels routine.

## Local development

```bash
npm install        # also runs prisma generate (postinstall)
npm run dev        # http://localhost:3000
```

Point local `.env` at a **development database/branch**, not production —
anything you create locally against the production `DATABASE_URL` is live
shop data. Copy the variable names from the table above.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run preview` | Build, then serve |
| `npm run lint` / `npm run lint:fix` | ESLint (Next.js config) |
| `npm run migrate` | `prisma migrate dev` — **local dev database only, never production** |
| `npm run email` | React Email preview server (port 3333) |

For production schema changes: create the migration locally against a dev
database, commit it, then run `npx prisma migrate deploy` once against
production from this repo — additive changes only, so v2 stays unaffected.

## Tech stack

Next.js 14 (App Router) · TypeScript · Tailwind CSS · shadcn/ui ·
NextAuth (Auth.js) with Google sign-in · Prisma · PostgreSQL (shared with
bag-bee-v2). Barcode generation/rendering is dependency-free
(`lib/barcode.ts` — EAN-13 check digit, internal `200…` codes, bar modules
rendered as SVG by the product-master screen).
