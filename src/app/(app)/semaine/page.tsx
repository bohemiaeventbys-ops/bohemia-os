import Link from "next/link";
import { PrintChoice } from "@/components/print-choice";
import { ChevronLeft, ChevronRight, FileText, ListChecks, MapPin, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, startOfWeek, toLocalISODate, toLocalTime, todayISO, isValidISODate } from "@/lib/dates";
import { getLang } from "@/lib/lang";
import { ROLES, type Assignment, type RoleKey } from "@/lib/team";
import type { EventRow, Task } from "@/lib/types";
import { DONE_STATUSES, EVENT_TYPE } from "@/lib/labels";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cette semaine" };
export const dynamic = "force-dynamic";

/** Une couleur par type d'événement (la même que le calendrier) */
const TYPE_COLOR: Record<string, string> = {
  mariage: "#A8577A", anniversaire: "#E07A5F", baby_shower: "#5B8DB8", bapteme: "#8C86AA", corporate: "#2E4434",
  ramadan: "#3E7C6E", stand: "#B87333", ohmybox: "#D0609A", autre: "#6B7280",
};
const TYPE_EMOJI: Record<string, string> = {
  mariage: "💍", anniversaire: "🎂", baby_shower: "🍼", bapteme: "🕊️", corporate: "🏢", ramadan: "🌙", stand: "🎪", ohmybox: "🎁", autre: "✨",
};
const firstTime = (e: EventRow) => e.load_at ?? e.delivery_at ?? e.setup_at ?? e.start_at ?? null;

/** Cette semaine : les événements jour par jour (heure, nom, lieu) et mes missions. Un toucher ouvre la fiche technique. */
export default async function Semaine({ searchParams }: { searchParams: Promise<{ du?: string; acces?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const ar = lang === "ar";
  const today = todayISO();
  const monday = startOfWeek(isValidISODate(sp.du) ? sp.du : today);
  const sunday = addDays(monday, 6);
  const supabase = await createClient();

  const seesAll = s.isAdmin || s.can("events.manage") || s.can("stock.move") || s.can("stock.manage");
  const [{ data: evData }, { data: mineData }, { data: myTasks }] = await Promise.all([
    supabase.from("events").select("*").gte("event_date", addDays(monday, -1)).lte("event_date", addDays(sunday, 1)).not("status", "in", "(annule,prospect)").order("event_date"),
    supabase.from("event_assignments").select("*").eq("employee_id", s.employee.id),
    supabase.from("tasks").select("id, status, planned_date, due_date").eq("assignee_id", s.employee.id).not("status", "in", `(${DONE_STATUSES.join(",")})`).limit(200),
  ]);
  const tasksNow = ((myTasks ?? []) as Pick<Task, "id" | "status" | "planned_date" | "due_date">[])
    .filter((t) => (t.planned_date ?? t.due_date ?? "9999") <= today).length;
  const mine = (mineData ?? []) as Assignment[];
  const mineEvents = new Set(mine.map((a) => a.event_id));
  const events = ((evData ?? []) as EventRow[]).filter((e) => seesAll || mineEvents.has(e.id));
  const evMap = new Map(events.map((e) => [e.id, e]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const dayName = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  // Ce qui tombe chaque jour : l'événement lui-même + mes missions (chargement la veille, démontage le lendemain…)
  const myMissionsOn = (d: string) => mine.filter((a) => (a.start_at ? toLocalISODate(a.start_at) : evMap.get(a.event_id)?.event_date) === d)
    .sort((a, b) => (a.start_at ?? "").localeCompare(b.start_at ?? ""));

  const weekEvents = events.filter((e) => e.event_date >= monday && e.event_date <= sunday);
  const isThisWeek = monday === startOfWeek(today);
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Africa/Casablanca" }).format(new Date()));
  const hello = ar ? "السلام" : hour < 18 ? "Bonjour" : "Bonsoir";
  const range = `${new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(monday + "T12:00:00Z"))} → ${new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(sunday + "T12:00:00Z"))}`;
  const dayNum = (d: string) => Number(d.slice(8, 10));
  const dayShort = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "short", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z")).replace(".", "");

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {sp.acces === "refuse" && <p className="rounded-xl bg-clay-50 px-4 py-2.5 text-sm text-clay-700">Cette page n&apos;est pas accessible avec votre profil.</p>}
      <div className="relative overflow-hidden rounded-3xl bg-olive-700 px-5 py-5 text-ivory shadow-pop sm:px-8">
        <span aria-hidden className="absolute -end-12 -top-16 h-40 w-40 rounded-full bg-rose-300/15" />
        <span aria-hidden className="absolute -bottom-14 -start-8 h-28 w-28 rounded-full bg-rose-200/10" />
        <p className="relative text-sm font-medium text-rose-200">{range}</p>
        <h1 className="relative mt-1 text-3xl font-bold tracking-tight text-ivory sm:text-4xl">{hello} {s.employee.first_name}</h1>
        <p className="relative mt-2 text-[17px] text-ivory/85">
          {weekEvents.length === 0 ? (ar ? "ما كاين حتى حفلة هاد السيمانة." : isThisWeek ? "Pas d'événement cette semaine." : "Pas d'événement cette semaine-là.")
            : ar ? `${weekEvents.length} حفلة هاد السيمانة` : `${weekEvents.length} événement${weekEvents.length > 1 ? "s" : ""} ${isThisWeek ? "cette semaine" : "cette semaine-là"} ✨`}
        </p>
        <div className="relative mt-4 flex items-center gap-2" dir="ltr">
          <Link href={`/semaine?du=${addDays(monday, -7)}`} className="grid h-12 w-12 place-items-center rounded-2xl bg-ivory/15 text-ivory" aria-label="Semaine précédente"><ChevronLeft className="h-6 w-6" /></Link>
          <Link href="/semaine" className="h-12 rounded-2xl bg-ivory px-5 text-[15px] font-bold leading-[48px] text-olive-800">{ar ? "اليوم" : "Aujourd'hui"}</Link>
          <Link href={`/semaine?du=${addDays(monday, 7)}`} className="grid h-12 w-12 place-items-center rounded-2xl bg-ivory/15 text-ivory" aria-label="Semaine suivante"><ChevronRight className="h-6 w-6" /></Link>
        </div>
      </div>

      {tasksNow > 0 && (
        <Link href="/ma-journee" className="flex items-center gap-4 rounded-3xl bg-ochre-50 px-5 py-4 ring-1 ring-ochre-200">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-ochre-100 text-ochre-700"><ListChecks className="h-6 w-6" /></span>
          <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold">{ar ? `عندك ${tasksNow} مهمة اليوم` : `${tasksNow} tâche${tasksNow > 1 ? "s" : ""} pour aujourd'hui`}</span><span className="block text-sm text-ink-500">{ar ? "شوف يومي" : "Voir ma journée"}</span></span>
          <ChevronRight className="h-5 w-5 text-ink-400 rtl:rotate-180" />
        </Link>
      )}

      {days.map((d) => {
        const evs = events.filter((e) => e.event_date === d).sort((a, b) => (firstTime(a) ?? "").localeCompare(firstTime(b) ?? ""));
        const missions = myMissionsOn(d);
        const isToday = d === today;
        if (!evs.length && !missions.length && !isToday) return (
          <div key={d} className="flex items-center gap-3 px-2 text-ink-300">
            <span className="w-16 whitespace-nowrap text-sm font-semibold capitalize">{dayShort(d)} {dayNum(d)}</span>
            <span className="h-px flex-1 bg-line" /><span className="text-xs">{ar ? "والو" : "libre"}</span>
          </div>
        );
        return (
          <section key={d} className={cn("rounded-3xl p-4 ring-1", isToday ? "bg-rose-50 ring-rose-200" : "bg-paper ring-line")}>
            <div className="mb-3 flex items-center gap-3">
              <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-xl font-bold tabular-nums", isToday ? "bg-rose-500 text-white" : "bg-sand-100 text-ink")}>{dayNum(d)}</span>
              <h2 className="text-[17px] font-bold capitalize">{dayName(d)}{isToday ? (ar ? " · اليوم" : " · aujourd'hui") : ""}</h2>
            </div>
            {missions.length > 0 && (
              <ul className="mb-2 space-y-2">
                {missions.map((a) => {
                  const e = evMap.get(a.event_id);
                  const r = ROLES[a.role as RoleKey];
                  return (
                    <li key={a.id}>
                      <Link href={`/evenements/${a.event_id}/fiche`} className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-ivory">
                        <span className="text-2xl font-bold tabular-nums" dir="ltr">{a.start_at ? toLocalTime(a.start_at) : "—"}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold leading-tight">{ar ? "مهمتي" : "Ma mission"} : {a.mission ?? (ar ? r?.ar : r?.fr)}</span>
                          <span className="block truncate text-sm opacity-80" dir="auto">{e?.name ?? ""}{e?.address ? ` · ${e.address}` : ""}</span>
                        </span>
                        <FileText className="h-5 w-5 shrink-0" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {evs.length === 0 ? <p className="text-sm text-ink-400">{ar ? "ما كاين حتى حفلة" : "Aucun événement"}</p> : (
              <ul className="space-y-2.5">
                {evs.map((e) => {
                  const color = TYPE_COLOR[e.event_type] ?? TYPE_COLOR.autre;
                  return (
                    <li key={e.id} className="flex items-stretch gap-2">
                      <Link href={`/evenements/${e.id}/fiche`} className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-2xl bg-white py-3 pe-4 ps-3 shadow-card ring-1 ring-line" style={{ borderInlineStart: `6px solid ${color}` }}>
                        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${color}22` }} aria-hidden>{TYPE_EMOJI[e.event_type] ?? "✨"}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[17px] font-bold leading-tight" dir="auto">{e.name}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
                            <span className="font-semibold" style={{ color }}>{EVENT_TYPE[e.event_type] ?? ""}</span>
                            {firstTime(e) && <span className="font-semibold tabular-nums text-ink" dir="ltr">{toLocalTime(firstTime(e))}</span>}
                            {e.guests ? <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{e.guests}</span> : null}
                          </span>
                          {e.address && <span className="flex items-center gap-1 truncate text-sm text-ink-400"><MapPin className="h-3.5 w-3.5 shrink-0" /><span dir="auto" className="truncate">{e.address}</span></span>}
                        </span>
                      </Link>
                      <PrintChoice eventId={e.id} compact className="self-center" />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
