import type { SupabaseClient } from "@supabase/supabase-js";
import type { PickProduct, PickSupplier } from "@/app/(app)/evenements/supplier-picker";

/** Prestataires et leurs articles pour le choix dans un événement. Les prix ne sont chargés que pour la finance. */
export async function loadSupplierPick(supabase: SupabaseClient, fin: boolean): Promise<{ suppliers: PickSupplier[]; products: PickProduct[] }> {
  const [{ data: sup }, { data: prod }] = await Promise.all([
    supabase.from("suppliers").select("id, name, kind, categories").eq("is_active", true).order("name"),
    supabase.from("supplier_products").select("id, supplier_id, category, name, unit").eq("is_active", true).order("sort_order").order("name"),
  ]);
  const products = (prod ?? []) as PickProduct[];
  if (fin && products.length) {
    const { data: prices } = await supabase.from("supplier_product_prices").select("product_id, cost_mad, price_mad").in("product_id", products.map((p) => p.id));
    const m = new Map((prices ?? []).map((p) => [p.product_id as string, p]));
    for (const p of products) { const x = m.get(p.id); p.cost = x?.cost_mad ?? null; p.price = x?.price_mad ?? null; }
  }
  const withProducts = new Set(products.map((p) => p.supplier_id));
  const suppliers = ((sup ?? []) as (PickSupplier & { kind: string })[])
    .filter((x) => x.kind !== "fournisseur" || withProducts.has(x.id))
    .map(({ id, name, categories }) => ({ id, name, categories: categories ?? [] }));
  return { suppliers, products };
}
