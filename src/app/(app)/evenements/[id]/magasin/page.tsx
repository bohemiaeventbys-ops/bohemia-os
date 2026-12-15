import Link from "next/link";
import { NeedDate } from "@/components/events/need-date";
import type { DatedEvent } from "@/lib/types";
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
import { InstallCard } from "../install-card";
import { eventStage } from "@/lib/event-stage";

export const metadata = { title: "Fiche magasinier" };

type Line = EventItem & { etat?: Etat | null; a_reparer?: boolean; a_peindre?: boolean; etat_by?: string | null; etat_at?: string | null };

/** Fiche magasinier : le mobilier choisi pour l'événement, en grand, sans prix. */
export default async function MagasinSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const lang = await getLang();
  const t = (k: keyof typeof MAG) => MAG[k][lang === "ar" ? 1 : 0];
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<DatedEvent>();
  if (!e) notFound();
  if (!e.event_date) return <NeedDate id={id} />;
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

  const [{ data: canField }, { data: instDocs }] = await Promise.all([
    supabase.rpc("can_field", { p_event: id }),
    supabase.from("field_docs").select("id, file_path, created_by").eq("event_id", id).eq("kind", "photo_installation").order("created_at"),
  ]);
  const instUrls = await signedUrls(supabase, "field-docs", (instDocs ?? []).map((d) => d.file_path as string | null));

  const days = diffDays(e.event_date, todayISO());
  return (
    <>
      <PageHeader eyebrow={<Link href={`/evenements/${id}`} className="hover:underline">{e.name}</Link>} title={`📦 ${t("title")}`}
        subtitle={<span>{formatDayLong(e.event_date)}{days >= 0 ? ` · ${days === 0 ? "aujourd'hui" : `J-${days}`}` : ""}{e.address ? ` · ${e.address}` : ""}</span>}
        actions={<PrintButton label={t("print")} />} />
      <Link href={`/evenements/${id}/fiche${lang === "ar" ? "?langue=ar" : ""}`}
        className="mb-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-plum-600 px-4 text-lg font-bold text-white shadow-card print:hidden">
        📄 {t("fichePdf")}
      </Link>
      <p className="mb-4 rounded-2xl bg-mist-50 px-4 py-3 text-base font-semibold text-mist-700 print:hidden">{t("hint")}</p>
      {rows.length === 0
        ? <p className="card px-5 py-10 text-center text-lg font-semibold text-ink-500">{t("none")}</p>
        : <MagasinBoard eventId={id} lines={rows} lang={lang} canAct={canAct} />}
      <div className="mt-6 overflow-hidden rounded-3xl bg-white shadow-card ring-2 ring-sage-200 print:hidden">
        <p className="px-5 pt-4 text-lg font-bold">📸 {t("installTitle")}</p>
        <InstallCard eventId={id} stage={eventStage(e as never)} installedAt={(e as { installed_at?: string | null }).installed_at ?? null}
          installedBy={null} canAct={!!canField} canManage={s.can("events.manage")}
          photos={(instDocs ?? []).map((d) => ({ id: d.id as string, url: d.file_path ? instUrls.get(d.file_path as string) ?? null : null, by: null, mine: d.created_by === s.employee.id }))} />
      </div>
      {canAct && rows.length > 0 && (
        <p className="mt-6 text-center print:hidden"><Link href={`/evenements/${id}/materiel`} className="link text-sm font-semibold">{t("detail")} →</Link></p>
      )}
    </>
  );
}
