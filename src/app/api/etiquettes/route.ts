import { createClient } from "@/lib/supabase/server";
import { pdfResponse } from "@/lib/pdf/writer";
import { pdfGuard } from "@/lib/pdf/route-auth";
import { labelsPdf, type Label } from "@/lib/pdf/labels";
import { logSensitive } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Planche d'étiquettes pour les articles choisis : une par pièce suivie à l'unité, une par lot sinon. Dépôt seulement. */
export async function GET(req: Request) {
  const g = await pdfGuard(["stock.manage", "stock.move"]);
  if ("error" in g) return g.error;
  const u = new URL(req.url);
  const ids = u.searchParams.getAll("id").flatMap((v) => v.split(",")).filter((v) => /^[0-9a-f-]{36}$/i.test(v)).slice(0, 400);
  const copies = Math.min(Math.max(Number(u.searchParams.get("copies") ?? 1) || 1, 1), 10);
  if (!ids.length) return new Response("Choisissez au moins un article.", { status: 400 });
  const supabase = await createClient();
  const [{ data: items }, { data: units }] = await Promise.all([
    supabase.from("stock_items").select("id, name, ref_code, track_units, dimensions").in("id", ids).order("name"),
    supabase.from("stock_units").select("item_id, ref_code, num").in("item_id", ids).eq("active", true).order("num"),
  ]);
  const labels: Label[] = [];
  for (const i of items ?? []) {
    const short = (i.name as string).slice(0, 60);
    const list = i.track_units ? (units ?? []).filter((x) => x.item_id === i.id) : [];
    if (list.length) for (const x of list) for (let c = 0; c < copies; c++) labels.push({ ref: x.ref_code as string, name: short, sub: `Pièce n° ${x.num}` });
    else for (let c = 0; c < copies; c++) labels.push({ ref: i.ref_code as string, name: short, sub: i.track_units ? "Lot" : (i.dimensions as string | null) ?? "Lot" });
  }
  if (!labels.length) return new Response("Aucune étiquette.", { status: 404 });
  await logSensitive("etiquettes", null, `${labels.length} étiquette(s)`);
  return pdfResponse(await labelsPdf(labels), `etiquettes-bohemia-${labels.length}.pdf`);
}
