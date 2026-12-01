import Link from "next/link";
import { ArrowLeft, Ruler } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Empty } from "@/components/ui/empty";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { cn } from "@/lib/cn";
import { STOCK_BUCKET, needsMeasures, type StockCategory, type StockItem } from "@/lib/stock";
import { MeasureForm } from "./measure-form";

export const metadata = { title: "Mesures à prendre" };

/** Liste des articles sans mesures : l'équipe mesure au dépôt et tape les chiffres, c'est enregistré tout de suite. */
export default async function MeasuresPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const canEdit = s.can("stock.manage") || s.can("stock.move") || s.can("events.manage");
  const supabase = await createClient();
  const [{ data: catData }, { data: itemData }] = await Promise.all([
    supabase.from("stock_categories").select("*").order("sort_order"),
    supabase.from("stock_items").select("*").eq("is_active", true).order("code").limit(2000),
  ]);
  const cats = (catData ?? []) as StockCategory[];
  const todo = ((itemData ?? []) as StockItem[]).filter(needsMeasures);
  const catOrder = new Map(cats.map((c, k) => [c.id, k]));
  todo.sort((a, b) => (catOrder.get(a.category_id ?? "") ?? 999) - (catOrder.get(b.category_id ?? "") ?? 999));
  const counts = new Map<string, number>();
  for (const i of todo) if (i.category_id) counts.set(i.category_id, (counts.get(i.category_id) ?? 0) + 1);
  const shown = sp.cat ? todo.filter((i) => i.category_id === sp.cat) : todo;
  const urls = await signedUrls(supabase, STOCK_BUCKET, shown.map((i) => i.photo_path));
  const catName = new Map(cats.map((c) => [c.id, c.name]));

  return (
    <>
      <Link href="/stock" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500"><ArrowLeft className="h-4 w-4" /> Stock</Link>
      <PageHeader title={`Mesures à prendre (${todo.length})`}
        subtitle="Mesurez l'article, tapez les chiffres en cm, puis « Enregistrer ». Il disparaît de la liste quand largeur et hauteur sont remplies." />

      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href="/stock/mesures" className={cn("shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium", !sp.cat ? "border-ink bg-ink text-ivory" : "border-line bg-paper text-ink-600")}>Tout · {todo.length}</Link>
        {cats.filter((c) => counts.get(c.id)).map((c) => (
          <Link key={c.id} href={`/stock/mesures?cat=${c.id}`}
            className={cn("shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium", sp.cat === c.id ? "border-ink bg-ink text-ivory" : "border-line bg-paper text-ink-600")}>
            {c.name} · {counts.get(c.id)}
          </Link>
        ))}
      </div>

      {shown.length === 0 ? (
        <Card><Empty title="Tout est mesuré, bravo !" icon={<Ruler className="h-8 w-8" />}>Aucun article sans mesures.</Empty></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((i) => {
            const url = i.photo_path ? urls.get(i.photo_path) : undefined;
            const known = i.dimensions && !/^à mesurer$/i.test(i.dimensions.trim()) ? i.dimensions : null;
            return (
              <div key={i.id} className="card p-4">
                <div className="mb-3 flex gap-3">
                  <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url && <img src={url} alt="" className="h-full w-full object-contain" loading="lazy" />}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug">{i.name}</p>
                    <p className="text-xs text-ink-400">{i.code ? `${i.code} · ` : ""}{i.category_id ? catName.get(i.category_id) : ""}</p>
                    {known && <p className="mt-1 text-xs text-ochre-700">Déjà noté : {known}</p>}
                  </div>
                </div>
                {canEdit ? <MeasureForm id={i.id} /> : <p className="text-sm text-ink-400">Demandez au dépôt ou à la direction de remplir les mesures.</p>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
