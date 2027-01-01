import { fetchDealers } from "@/actions/manage-dealers";
import { fetchProducts } from "@/actions/manage-products";
import { listPosProducts } from "@/actions/pos";
import { getLabelSettings } from "@/actions/app-settings";
import LayoutHeader from "@/components/dashboard/header";
import { ProductMasterClient } from "@/components/pos/product-master-client";

export const metadata = { title: "Product Master | Famous Bag POS v3" };
export const dynamic = "force-dynamic";

export default async function ProductMasterPage() {
  const [products, categories, dealers, labelSettings] = await Promise.all([
    listPosProducts(),
    fetchProducts(),
    fetchDealers(),
    getLabelSettings(),
  ]);
  return (
    <>
      <LayoutHeader
        heading="Product Master (Stock)"
        text="Barcode products for scan-to-bill. Start with a few products, print labels, then expand."
      />
      {products.status === "error" ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
          {products.message}
        </p>
      ) : (
        <ProductMasterClient
          products={products.data}
          categories={(categories.data ?? []).map((c) => c.label)}
          dealers={(dealers.data ?? []).map((d) => d.label)}
          initialLabelSettings={labelSettings.settings}
          labelSettingsSource={labelSettings.source}
        />
      )}
    </>
  );
}
