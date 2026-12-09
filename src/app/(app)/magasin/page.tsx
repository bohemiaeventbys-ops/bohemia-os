import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getLang } from "@/lib/lang";
import { addDays, diffDays, formatDayLong, todayISO } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { MAG } from "../evenements/[id]/magasin/texts";

export const metadata = { title: "Magasin" };

type Ev = { id: string; name: string; event_date: string; address: string | null; theme: string | null; status: string; installed_at: string | null };

/** Magasiniers : les événements (récents et à venir) avec leur matériel. Sans aucun montant. */
export default async function MagasinEvents() {
  await requireSession();
  const lang = await getLang();
  const t = (k: keyof typeof MAG) => MAG[k][lang === "ar" ? 1 : 0];
  const supabase = await createClient();
  const today = todayISO();
  const { data } = await supabase.from("events")
    .select("id, name, event_date, address, theme, status, installed_at")
    .gte("event_date", addDays(today, -7)).lte("event_date", addDays(today, 60))
    .not("status", "in", "(annule,prospect)")
    .order("event_date");
  const events = (data ?? []) as Ev[];
  const { data: lineData } = events.length
    ? await supabase.from("event_items").select("event_id, status").in("event_id", events.map((e) => e.id))
    : { data: [] };
  const stats = new Map<string, { n: number; loaded: number }>();
  for (const l of (lineData ?? []) as { event_id: string; status: string }[]) {
    const s = stats.get(l.event_id) ?? { n: 0, loaded: 0 };
    s.n++;
    if (l.status === "charge" || l.status === "retourne") s.loaded++;
    stats.set(l.event_id, s);
  }
  const coming = events.filter((e) => e.event_date >= today);
  const past = events.filter((e) => e.event_date < today).reverse();

  const card = (e: Ev) => {
    const st = stats.get(e.id) ?? { n: 0, loaded: 0 };
    const d = diffDays(e.event_date, today);
    const done = st.n > 0 && st.loaded === st.n;
    return (
      <Link key={e.id} href={`/evenements/${e.id}/magasin`}
        className={cn("block rounded-3xl bg-white p-4 shadow-card ring-2 transition active:scale-[0.99]",
          d === 0 ? "ring-rose-400" : e.installed_at ? "ring-sage-300" : "ring-mist-200")}>
        <div className="flex items-start gap-3">
          <div className={cn("flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl text-white", d === 0 ? "bg-rose-600" : d < 0 ? "bg-ink-400" : "bg-mist-600")}>
            <span className="font-display text-2xl font-bold leading-none">{e.event_date.slice(8, 10)}</span>
            <span className="text-xs font-bold">{d === 0 ? t("today") : d > 0 ? `J-${d}` : `J+${-d}`}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold leading-snug">{e.name}</p>
            <p className="text-sm text-ink-500">{formatDayLong(e.event_date)}{e.theme ? ` · ${e.theme}` : ""}</p>
            {e.address && <p className="truncate text-sm text-ink-500">📍 {e.address}</p>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
          <span className="rounded-full bg-ochre-50 px-3 py-1.5 text-ochre-700">📦 {st.n} {t("articles")}</span>
          {st.n > 0 && <span className={cn("rounded-full px-3 py-1.5", done ? "bg-sage-600 text-white" : "bg-teal-50 text-teal-700")}>🚚 {st.loaded} / {st.n} {t("loaded")}</span>}
          {e.installed_at && <span className="rounded-full bg-sage-600 px-3 py-1.5 text-white">✅ {t("installed")}</span>}
        </div>
      </Link>
    );
  };

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="mx-auto max-w-3xl">
      <PageHeader title={`📦 ${t("events")}`} subtitle={t("eventsHint")} />
      <h2 className="mb-2 text-lg font-bold">{t("coming")}</h2>
      {coming.length ? <div className="grid gap-3 sm:grid-cols-2">{coming.map(card)}</div>
        : <p className="card px-5 py-8 text-center font-semibold text-ink-500">{t("noEvents")}</p>}
      {past.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-lg font-bold">{t("past")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">{past.map(card)}</div>
        </>
      )}
    </div>
  );
}
