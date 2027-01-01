import { fetchDealers } from "@/actions/manage-dealers";
import { fetchProducts } from "@/actions/manage-products";
import { listPosProducts } from "@/actions/pos";
import LayoutHeader from "@/components/dashboard/header";
import { PosClient } from "@/components/pos/pos-client";

export const metadata = { title: "Scan to Bill | Famous Bag POS v3" };
export const dynamic = "force-dynamic";

export default async function PosPage() {
  const [products, categories, dealers] = await Promise.all([
    listPosProducts(),
    fetchProducts(),
    fetchDealers(),
  ]);
  return (
    <>
      <LayoutHeader
        heading="Scan to Bill"
        text="Scan a barcode, add to bag, take payment. Stock updates automatically."
      />
      {products.status === "error" ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          {products.message}
        </p>
      ) : (
        <PosClient
          products={products.data}
          categories={(categories.data ?? []).map((c) => c.label)}
          dealers={(dealers.data ?? []).map((d) => d.label)}
        />
      )}
    </>
  );
}
