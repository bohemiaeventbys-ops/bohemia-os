import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { getLang } from "@/lib/lang";
import { diffDays, formatDateTime, formatDayLong, todayISO } from "@/lib/dates";
import { STOCK_BUCKET, type EventItem, type StockItem } from "@/lib/stock";
import type { EventRow } from "@/lib/types";
import { MagasinBoard, type MagLine } from "./board";
import { MAG } from "./texts";
import type { Etat } from "./actions";
import { PrintButton } from "./print-button";

export const metadata = { title: "Fiche magasinier" };

type Line = EventItem & { etat?: Etat | null; a_reparer?: boolean; a_peindre?: boolean; etat_by?: string | null; etat_at?: string | null };

/** Fiche magasinier : le mobilier choisi pour l'événement, en grand, sans prix. */
export default async function MagasinSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const lang = await getLang();
  const t = (k: keyof typeof MAG) => MAG[k][lang === "ar" ? 1 : 0];
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<EventRow>();
  if (!e) notFound();
  const canAct = s.can("stock.manage") || s.can("stock.move") || s.can("events.manage");

  const { data: lineData } = await supabase.from("event_items").select("*").eq("event_id", id).order("created_at");
  const lines = (lineData ?? []) as Line[];
  const ids = Array.from(new Set(lines.map((l) => l.item_id)));
  const [{ data: itemData }, { data: staff }] = await Promise.all([
    ids.length ? supabase.from("stock_items").select("*").in("id", ids) : Promise.resolve({ data: [] }),
    supabase.from("employees").select("id, first_name"),
  ]);
  const items = new Map(((itemData ?? []) as StockItem[]).map((i) => [i.id, i]));
  const people = new Map((staff ?? []).map((p) => [p.id as string, p.first_name as string]));
  const allPhotos = (i?: StockItem) => (i ? Array.from(new Set([i.photo_path, ...(i.photo_paths ?? [])].filter((p): p is string => !!p))) : []);
  const urls = await signedUrls(supabase, STOCK_BUCKET, lines.flatMap((l) => allPhotos(items.get(l.item_id))));

  const rows: MagLine[] = lines.map((l) => {
    const i = items.get(l.item_id);
    return {
      id: l.id, qty: l.qty, status: l.status,
      etat: l.etat ?? null, reparer: !!l.a_reparer, peindre: !!l.a_peindre,
      name: (lang === "ar" && i?.name_ar) || i?.name || "Article",
      code: i?.code ?? null, place: i?.location ?? null,
      photos: allPhotos(i).map((p) => urls.get(p)).filter((u): u is string => !!u),
      color: l.color ?? null, finish: l.finish ?? null, note: l.note ?? null,
      by: l.etat_at ? `${t("etat")} : ${people.get(l.etat_by ?? "") ?? ""} · ${formatDateTime(l.etat_at)}` : null,
    };
  });

  const days = diffDays(e.event_date, todayISO());
  return (
    <>
      <PageHeader eyebrow={<Link href={`/evenements/${id}`} className="hover:underline">{e.name}</Link>} title={`📦 ${t("title")}`}
        subtitle={<span>{formatDayLong(e.event_date)}{days >= 0 ? ` · ${days === 0 ? "aujourd'hui" : `J-${days}`}` : ""}{e.address ? ` · ${e.address}` : ""}</span>}
        actions={<PrintButton label={t("print")} />} />
      <p className="mb-4 text-sm text-ink-600 print:hidden">{t("hint")}</p>
      {rows.length === 0
        ? <p className="card px-5 py-10 text-center text-lg font-semibold text-ink-500">{t("none")}</p>
        : <MagasinBoard eventId={id} lines={rows} lang={lang} canAct={canAct} />}
      {canAct && rows.length > 0 && (
        <p className="mt-6 text-center print:hidden"><Link href={`/evenements/${id}/materiel`} className="link text-sm font-semibold">{t("detail")} →</Link></p>
      )}
    </>
  );
}
