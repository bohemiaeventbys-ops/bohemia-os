import { Package, Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMAD } from "@/lib/format";
import { PRODUCT_UNITS, SERVICE_CATEGORIES, type ProductPrice, type Supplier, type SupplierProduct } from "@/lib/suppliers";
import { deleteProduct, saveProduct } from "../actions";

/** Ce que propose le prestataire, avec prix d'achat et de vente (visibles et modifiables par la Direction / finance seulement). */
export async function ProductsCard({ x, s }: { x: Supplier; s: Session }) {
  const supabase = await createClient();
  const fin = s.can("finance.view");
  const canEdit = s.can("suppliers.manage") || fin;
  const { data } = await supabase.from("supplier_products").select("*").eq("supplier_id", x.id).order("sort_order").order("name");
  const products = (data ?? []) as SupplierProduct[];
  const { data: pr } = fin && products.length ? await supabase.from("supplier_product_prices").select("*").in("product_id", products.map((p) => p.id)) : { data: [] };
  const prices = new Map(((pr ?? []) as ProductPrice[]).map((p) => [p.product_id, p]));
  const cats = Array.from(new Set([...x.categories, ...SERVICE_CATEGORIES]));

  return (
    <Card className="mb-6">
      <CardHeader icon={<Package />} tone="plum" title="Ses articles et ses prix"
        subtitle={fin ? "Prix d'achat (ce qu'il nous facture) et prix de vente (au client). Confidentiel." : "Ce qu'on peut commander chez ce prestataire."} />
      {products.length === 0 && <p className="px-5 pb-3 text-sm text-ink-500">Aucun article. Ajoutez par exemple : Cake design, Pop-cakes, Cupcakes…</p>}
      <ul className="divide-y divide-line">
        {products.map((p) => {
          const px = prices.get(p.id);
          return (
            <li key={p.id}>
              <details>
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className={`block font-semibold ${p.is_active ? "" : "text-ink-400 line-through"}`}>{p.name}</span>
                    <span className="block text-xs text-ink-500">{[p.category, `par ${p.unit}`].filter(Boolean).join(" · ")}</span>
                  </span>
                  {fin && <span className="text-end text-sm tabular-nums"><span className="block">Vente <b>{px?.price_mad != null ? formatMAD(Number(px.price_mad)) : "—"}</b></span><span className="block text-xs text-ink-500">Coût {px?.cost_mad != null ? formatMAD(Number(px.cost_mad)) : "—"}</span></span>}
                </summary>
                {canEdit && (
                  <div className="space-y-3 border-t border-line bg-sand-50/60 px-5 py-4">
                    <ProductForm x={x} p={p} px={px} fin={fin} cats={cats} />
                    <ActionForm action={deleteProduct}><input type="hidden" name="id" value={p.id} /><SubmitButton size="sm" variant="ghost">Supprimer cet article</SubmitButton></ActionForm>
                  </div>
                )}
              </details>
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <details className="border-t border-line" open={products.length === 0}>
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 font-semibold text-plum-700"><Plus className="h-4 w-4" /> Ajouter un article</summary>
          <div className="border-t border-line bg-sand-50/60 px-5 py-4"><ProductForm x={x} fin={fin} cats={cats} /></div>
        </details>
      )}
    </Card>
  );
}

function ProductForm({ x, p, px, fin, cats }: { x: Supplier; p?: SupplierProduct; px?: ProductPrice; fin: boolean; cats: string[] }) {
  return (
    <ActionForm action={saveProduct} resetOnSuccess={!p} className="space-y-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <input type="hidden" name="supplier_id" value={x.id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Article"><Input name="name" required defaultValue={p?.name} placeholder="Ex. Pop-cakes" /></Field>
        <Field label="Rubrique">
          <Input name="category" list={`cats-${x.id}`} defaultValue={p?.category ?? x.categories[0] ?? ""} placeholder="Ex. Cake design" />
          <datalist id={`cats-${x.id}`}>{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Prix pour">
          <Select name="unit" defaultValue={p?.unit ?? "pièce"}>{PRODUCT_UNITS.map((u) => <option key={u} value={u}>1 {u}</option>)}</Select>
        </Field>
      </div>
      {fin && (
        <div className="grid gap-3 rounded-xl bg-ochre-50 p-3 sm:grid-cols-2">
          <Field label="Prix d'achat HT (DH)"><Input name="cost_mad" inputMode="decimal" defaultValue={px?.cost_mad ?? ""} placeholder="Ce qu'il nous facture" /></Field>
          <Field label="Prix de vente HT (DH)"><Input name="price_mad" inputMode="decimal" defaultValue={px?.price_mad ?? ""} placeholder="Ce qu'on facture au client" /></Field>
        </div>
      )}
      {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={!p.is_active} className="h-5 w-5" /> Ne plus proposer</label>}
      <SubmitButton>{p ? "Enregistrer" : "Ajouter"}</SubmitButton>
    </ActionForm>
  );
}
