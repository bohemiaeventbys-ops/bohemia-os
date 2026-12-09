import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { cn } from "@/lib/cn";
import { STOCK_BUCKET, type StockCategory, type StockItem } from "@/lib/stock";
import { QtyCard } from "./qty-card";

export const metadata = { title: "Quantités du stock" };

/** Mettre la quantité de chaque article, une catégorie à la fois, sans ouvrir chaque fiche. */
export default async function QuantitiesPage({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  if (!(s.can("stock.manage") || s.can("stock.move") || s.can("events.manage"))) redirect("/stock");
  const supabase = await createClient();
  const [{ data: catData }, { data: itemData }] = await Promise.all([
    supabase.from("stock_categories").select("*").order("sort_order"),
    supabase.from("stock_items").select("id, code, name, category_id, qty_good, photo_path").eq("is_active", true).order("name").limit(3000),
  ]);
  const cats = (catData ?? []) as StockCategory[];
  const items = (itemData ?? []) as Pick<StockItem, "id" | "code" | "name" | "category_id" | "qty_good" | "photo_path">[];
  const counts = new Map<string, number>();
  for (const i of items) if (i.category_id) counts.set(i.category_id, (counts.get(i.category_id) ?? 0) + 1);
  const withItems = cats.filter((c) => counts.get(c.id));
  const q = (sp.q ?? "").trim().toLowerCase();
  const cat = q ? null : withItems.find((c) => c.id === sp.cat) ?? withItems[0] ?? null;
  const shown = q
    ? items.filter((i) => i.name.toLowerCase().includes(q) || (i.code ?? "").toLowerCase().includes(q))
    : items.filter((i) => i.category_id === cat?.id);
  const urls = await signedUrls(supabase, STOCK_BUCKET, shown.map((i) => i.photo_path));

  return (
    <>
      <Link href="/stock" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500"><ArrowLeft className="h-4 w-4" /> Stock</Link>
      <PageHeader title="🔢 Quantités" subtitle="Touchez − ou +, ou tapez le nombre, puis « Enregistrer ». Une catégorie à la fois." />
      <form className="mb-3">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="🔍 Chercher un article (nom ou code)" className="field h-12 w-full text-base" />
      </form>
      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {withItems.map((c) => (
          <Link key={c.id} href={`/stock/quantites?cat=${c.id}`}
            className={cn("shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold", cat?.id === c.id ? "border-ink bg-ink text-ivory" : "border-line bg-paper text-ink-600")}>
            {c.name} · {counts.get(c.id)}
          </Link>
        ))}
      </div>
      {shown.length === 0
        ? <p className="card px-5 py-10 text-center font-semibold text-ink-500">Aucun article.</p>
        : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((i) => (
              <QtyCard key={i.id} id={i.id} name={i.name} code={i.code ?? null} qty={Number(i.qty_good) || 0}
                photo={i.photo_path ? urls.get(i.photo_path) ?? null : null} />
            ))}
          </div>}
    </>
  );
}
