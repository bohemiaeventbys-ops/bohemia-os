import Link from "next/link";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { STOCK_BUCKET } from "@/lib/stock";
import { LabelPicker } from "./label-picker";

export const metadata = { title: "Étiquettes du matériel" };
export const dynamic = "force-dynamic";

export default async function LabelsPage() {
  const s = await requirePerm(["stock.manage", "stock.move"]);
  const supabase = await createClient();
  const [{ data: items }, { data: cats }, { data: units }] = await Promise.all([
    supabase.from("stock_items").select("id, name, ref_code, track_units, photo_path, category_id, qty_good, qty_repair, qty_broken").eq("is_active", true).order("name"),
    supabase.from("stock_categories").select("id, name").order("sort_order"),
    supabase.from("stock_units").select("item_id").eq("active", true),
  ]);
  const unitCount = new Map<string, number>();
  for (const u of units ?? []) unitCount.set(u.item_id as string, (unitCount.get(u.item_id as string) ?? 0) + 1);
  const urls = await signedUrls(supabase, STOCK_BUCKET, (items ?? []).map((i) => i.photo_path as string | null));
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/stock" className="link text-sm">← Dépôt & Stock</Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">🏷️ Étiquettes QR</h1>
        <p className="mt-1 text-[15px] text-ink-500">Cochez les meubles, puis « Imprimer ». Planche A4 de 24 étiquettes (70 × 37 mm). Le QR code contient seulement la référence.</p>
      </div>
      <LabelPicker canManage={s.can("stock.manage")} categories={(cats ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))}
        items={(items ?? []).map((i) => ({
          id: i.id as string, name: i.name as string, ref: i.ref_code as string, track: !!i.track_units, cat: i.category_id as string | null,
          photo: i.photo_path ? urls.get(i.photo_path as string) ?? null : null, total: Number(i.qty_good) + Number(i.qty_repair) + Number(i.qty_broken), units: unitCount.get(i.id as string) ?? 0,
        }))} />
    </div>
  );
}
