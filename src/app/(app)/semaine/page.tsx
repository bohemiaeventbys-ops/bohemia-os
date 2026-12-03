import Link from "next/link";
import { PrintChoice } from "@/components/print-choice";
import { ChevronLeft, ChevronRight, FileText, ListChecks, MapPin, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek, toLocalISODate, toLocalTime, todayISO, isValidISODate } from "@/lib/dates";
import { getLang } from "@/lib/lang";
import { ROLES, type Assignment, type RoleKey } from "@/lib/team";
import type { EventRow, Task } from "@/lib/types";
import { DONE_STATUSES, EVENT_TYPE } from "@/lib/labels";
import { cn } from "@/lib/cn";

export const metadata = { title: "Agenda" };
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
export default async function Semaine({ searchParams }: { searchParams: Promise<{ du?: string; jour?: string; acces?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const ar = lang === "ar";
  const today = todayISO();
  // Le mois affiché (?du=2026-12-01) et le jour touché (?jour=…, aujourd'hui par défaut)
  const first = startOfMonth(isValidISODate(sp.du) ? sp.du : today);
  const last = endOfMonth(first);
  const monday = startOfWeek(first);
  const sunday = addDays(startOfWeek(last), 6);
  const picked = isValidISODate(sp.jour) ? sp.jour : first <= today && today <= last ? today : first;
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
  const gridDays: string[] = [];
  for (let d = monday; d <= sunday; d = addDays(d, 1)) gridDays.push(d);
  const dayName = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  // Ce qui tombe chaque jour : l'événement lui-même + mes missions (chargement la veille, démontage le lendemain…)
  const myMissionsOn = (d: string) => mine.filter((a) => (a.start_at ? toLocalISODate(a.start_at) : evMap.get(a.event_id)?.event_date) === d)
    .sort((a, b) => (a.start_at ?? "").localeCompare(b.start_at ?? ""));

  const monthEvents = events.filter((e) => e.event_date >= first && e.event_date <= last);
  const isThisMonth = first === startOfMonth(today);
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Africa/Casablanca" }).format(new Date()));
  const hello = ar ? "السلام" : hour < 18 ? "Bonjour" : "Bonsoir";
  const monthName = new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(first + "T12:00:00Z"));
  const dayNum = (d: string) => Number(d.slice(8, 10));
  const WEEK = ar ? ["ن", "ث", "ر", "خ", "ج", "س", "ح"] : ["L", "M", "M", "J", "V", "S", "D"];
  const evsOn = (d: string) => events.filter((e) => e.event_date === d).sort((a, b) => (firstTime(a) ?? "").localeCompare(firstTime(b) ?? ""));
  const pickedEvents = evsOn(picked);
  const pickedMissions = myMissionsOn(picked);
  const upcoming = monthEvents.filter((e) => e.event_date >= (isThisMonth ? today : first) && e.event_date !== picked);
  const href = (q: Record<string, string>) => `/semaine?${new URLSearchParams(q).toString()}`;

  const EventCard = ({ e }: { e: EventRow }) => {
    const color = TYPE_COLOR[e.event_type] ?? TYPE_COLOR.autre;
    return (
      <li className="flex items-stretch gap-2">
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
  };
  const dayLabel = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {sp.acces === "refuse" && <p className="rounded-xl bg-clay-50 px-4 py-2.5 text-sm text-clay-700">Cette page n&apos;est pas accessible avec votre profil.</p>}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-olive-700 via-olive-700 to-plum-700 px-5 py-5 text-ivory shadow-pop sm:px-8">
        <span aria-hidden className="absolute -end-12 -top-16 h-40 w-40 rounded-full bg-rose-300/20" />
        <h1 className="relative text-3xl font-bold tracking-tight text-ivory sm:text-4xl">{hello} {s.employee.first_name} 👋</h1>
        <p className="relative mt-1 text-[17px] text-ivory/90">
          {monthEvents.length === 0 ? (ar ? "ما كاين حتى حفلة هاد الشهر." : "Pas d'événement ce mois-ci.")
            : ar ? `${monthEvents.length} حفلة هاد الشهر` : `${monthEvents.length} événement${monthEvents.length > 1 ? "s" : ""} ce mois-ci ✨`}
        </p>
      </div>

      {tasksNow > 0 && (
        <Link href="/ma-journee" className="flex items-center gap-4 rounded-3xl bg-rose-50 px-5 py-4 ring-1 ring-rose-200">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-rose-100 text-rose-700"><ListChecks className="h-6 w-6" /></span>
          <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold">{ar ? `عندك ${tasksNow} مهمة اليوم` : `${tasksNow} tâche${tasksNow > 1 ? "s" : ""} pour aujourd'hui`}</span><span className="block text-sm text-ink-500">{ar ? "شوف يومي" : "Voir ma journée"}</span></span>
          <ChevronRight className="h-5 w-5 text-ink-400 rtl:rotate-180" />
        </Link>
      )}

      {/* Le calendrier du mois */}
      <section className="rounded-3xl bg-paper p-3 shadow-card ring-1 ring-line sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2" dir="ltr">
          <Link href={href({ du: addMonths(first, -1) })} className="grid h-12 w-12 place-items-center rounded-2xl bg-sand-100" aria-label="Mois précédent"><ChevronLeft className="h-6 w-6" /></Link>
          <div className="text-center">
            <p className="text-xl font-bold capitalize">{monthName}</p>
            {!isThisMonth && <Link href="/semaine" className="text-sm font-semibold text-rose-700 underline">{ar ? "رجع لهاد الشهر" : "Revenir à ce mois"}</Link>}
          </div>
          <Link href={href({ du: addMonths(first, 1) })} className="grid h-12 w-12 place-items-center rounded-2xl bg-sand-100" aria-label="Mois suivant"><ChevronRight className="h-6 w-6" /></Link>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-ink-400">{WEEK.map((w, i) => <span key={i} className="py-1">{w}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {gridDays.map((d) => {
            const inMonth = d >= first && d <= last;
            const evs = evsOn(d);
            const isToday = d === today;
            const isPicked = d === picked;
            return (
              <Link key={d} href={href({ du: first, jour: d }) + "#jour"} scroll={false}
                className={cn("flex min-h-[64px] min-w-0 flex-col gap-0.5 rounded-xl p-1 text-start ring-1 sm:min-h-[92px] sm:p-1.5",
                  isPicked ? "bg-white ring-2 ring-olive-700" : "bg-white/60 ring-line", !inMonth && "opacity-40")}>
                <span className={cn("grid h-6 w-6 place-items-center rounded-full text-[13px] font-bold tabular-nums", isToday ? "bg-rose-500 text-white" : "text-ink")}>{dayNum(d)}</span>
                {evs.slice(0, 2).map((e) => (
                  <span key={e.id} className="truncate rounded-md px-1 text-[10px] font-semibold leading-4 text-white sm:text-[11px]" style={{ background: TYPE_COLOR[e.event_type] ?? TYPE_COLOR.autre }}>{e.name}</span>
                ))}
                {evs.length > 2 && <span className="text-[10px] font-bold text-ink-500">+{evs.length - 2}</span>}
              </Link>
            );
          })}
        </div>
      </section>

      {/* Le jour touché */}
      <section id="jour" className="scroll-mt-20 rounded-3xl bg-rose-50 p-4 ring-1 ring-rose-200">
        <h2 className="mb-3 text-[17px] font-bold capitalize">{dayLabel(picked)}{picked === today ? (ar ? " · اليوم" : " · aujourd'hui") : ""}</h2>
        {pickedMissions.length > 0 && (
          <ul className="mb-2 space-y-2">
            {pickedMissions.map((a) => {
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
        {pickedEvents.length === 0 ? <p className="text-ink-500">{ar ? "ما كاين حتى حفلة" : "Aucun événement ce jour-là."}</p>
          : <ul className="space-y-2.5">{pickedEvents.map((e) => <EventCard key={e.id} e={e} />)}</ul>}
      </section>

      {upcoming.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="px-1 text-[17px] font-bold">{ar ? "الجايين هاد الشهر" : "À venir ce mois-ci"}</h2>
          {Array.from(new Set(upcoming.map((e) => e.event_date))).map((d) => (
            <div key={d} className="space-y-2">
              <p className="px-1 text-sm font-bold capitalize text-rose-700">{dayLabel(d)}</p>
              <ul className="space-y-2.5">{upcoming.filter((e) => e.event_date === d).map((e) => <EventCard key={e.id} e={e} />)}</ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
