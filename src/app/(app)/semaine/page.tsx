import Link from "next/link";
import { PrintChoice } from "@/components/print-choice";
import { ChevronLeft, ChevronRight, FileText, ListChecks, MapPin, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek, toLocalISODate, toLocalTime, todayISO, isValidISODate, hhmm } from "@/lib/dates";
import { getLang } from "@/lib/lang";
import { ROLES, type Assignment, type RoleKey } from "@/lib/team";
import type { DatedEvent, Task } from "@/lib/types";
import { DONE_STATUSES, EVENT_TYPE } from "@/lib/labels";
import { cn } from "@/lib/cn";
import { AGENDA_KINDS, AGENDA_STYLE, type AgendaKind } from "@/lib/agenda";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input, Textarea } from "@/components/ui/field";
import { addAgenda, deleteAgenda } from "../calendrier/actions";
import { signedUrls } from "@/lib/storage";
import { eventStage, stageInfo } from "@/lib/event-stage";
import { MyPunch } from "./my-punch";
import { ToAct } from "./to-act";
import { RemindersCard } from "@/components/reminders-card";

type Agenda = { id: string; day: string; start_time: string | null; end_time: string | null; kind: AgendaKind; title: string; details: string | null; phone: string | null; place?: string | null; created_by: string | null };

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
const firstTime = (e: DatedEvent) => e.load_at ?? e.delivery_at ?? e.setup_at ?? e.start_at ?? null;

/** Cette semaine : les événements jour par jour (heure, nom, lieu) et mes missions. Un toucher ouvre la fiche technique. */
export default async function Semaine({ searchParams }: { searchParams: Promise<{ du?: string; jour?: string; acces?: string; vue?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const lang = await getLang();
  const ar = lang === "ar";
  const today = todayISO();
  // Le mois affiché (?du=2026-12-01) et le jour touché (?jour=…, aujourd'hui par défaut)
  const first = startOfMonth(isValidISODate(sp.du) ? sp.du : today);
  const last = endOfMonth(first);
  // Vue « 2 semaines » (par défaut, plus lisible sur téléphone) ou « mois »
  const twoWeeks = sp.vue !== "mois";
  const start2 = startOfWeek(isValidISODate(sp.du) ? sp.du : today);
  const monday = twoWeeks ? start2 : startOfWeek(first);
  const sunday = twoWeeks ? addDays(start2, 13) : addDays(startOfWeek(last), 6);
  const picked = isValidISODate(sp.jour) ? sp.jour : twoWeeks ? (monday <= today && today <= sunday ? today : monday) : first <= today && today <= last ? today : first;
  const supabase = await createClient();

  const seesAll = s.isAdmin || s.can("events.manage") || s.can("stock.move") || s.can("stock.manage");
  const [{ data: evData }, { data: mineData }, { data: myTasks }, { data: agData }] = await Promise.all([
    supabase.from("events").select("*").gte("event_date", addDays(monday, -1)).lte("event_date", addDays(sunday, 1)).not("status", "in", "(annule,prospect)").order("event_date"),
    supabase.from("event_assignments").select("*").eq("employee_id", s.employee.id),
    supabase.from("tasks").select("id, status, planned_date, due_date").eq("assignee_id", s.employee.id).not("status", "in", `(${DONE_STATUSES.join(",")})`).limit(200),
    supabase.from("agenda_entries").select("*").gte("day", monday).lte("day", sunday).order("start_time", { nullsFirst: true }).limit(1000),
  ]);
  const agenda = ((agData ?? []) as Agenda[]).filter((a) => a.kind in AGENDA_STYLE);
  const agOn = (d: string) => agenda.filter((a) => a.day === d);
  const tasksNow = ((myTasks ?? []) as Pick<Task, "id" | "status" | "planned_date" | "due_date">[])
    .filter((t) => (t.planned_date ?? t.due_date ?? "9999") <= today).length;
  const mine = (mineData ?? []) as Assignment[];
  const mineEvents = new Set(mine.map((a) => a.event_id));
  const events = ((evData ?? []) as DatedEvent[]).filter((e) => seesAll || mineEvents.has(e.id));
  const evMap = new Map(events.map((e) => [e.id, e]));
  // Événements faits : passés ou marqués « installé » → icône verte + photos de l'installation
  const { data: instDocs } = events.length
    ? await supabase.from("field_docs").select("event_id, file_path").eq("kind", "photo_installation").in("event_id", events.map((e) => e.id)).order("created_at").limit(600)
    : { data: [] };
  const photosOf = new Map<string, string[]>();
  for (const d of instDocs ?? []) if (d.file_path) photosOf.set(d.event_id as string, [...(photosOf.get(d.event_id as string) ?? []), d.file_path as string]);
  const thumbPaths = [...photosOf.values()].flatMap((v) => v.slice(0, 3));
  const thumbUrls = thumbPaths.length ? await signedUrls(supabase, "field-docs", thumbPaths) : new Map<string, string>();
  const isDone = (e: DatedEvent) => e.event_date < today || ["installe", "desinstalle"].includes(eventStage(e as never));
  const gridDays: string[] = [];
  for (let d = monday; d <= sunday; d = addDays(d, 1)) gridDays.push(d);
  const dayName = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  // Ce qui tombe chaque jour : l'événement lui-même + mes missions (chargement la veille, démontage le lendemain…)
  const myMissionsOn = (d: string) => mine.filter((a) => (a.start_at ? toLocalISODate(a.start_at) : evMap.get(a.event_id)?.event_date) === d)
    .sort((a, b) => (a.start_at ?? "").localeCompare(b.start_at ?? ""));

  const monthEvents = twoWeeks ? events.filter((e) => e.event_date >= monday && e.event_date <= sunday) : events.filter((e) => e.event_date >= first && e.event_date <= last);
  const isThisMonth = first === startOfMonth(today);
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Africa/Casablanca" }).format(new Date()));
  const hello = ar ? "السلام" : hour < 18 ? "Bonjour" : "Bonsoir";
  const monthName = new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(first + "T12:00:00Z"));
  const dayNum = (d: string) => Number(d.slice(8, 10));
  const WEEK = ar ? ["ن", "ث", "ر", "خ", "ج", "س", "ح"] : ["L", "M", "M", "J", "V", "S", "D"];
  const evsOn = (d: string) => events.filter((e) => e.event_date === d).sort((a, b) => (firstTime(a) ?? "").localeCompare(firstTime(b) ?? ""));
  const pickedEvents = evsOn(picked);
  const pickedMissions = myMissionsOn(picked);
  const upcoming = monthEvents.filter((e) => e.event_date >= (twoWeeks ? (today > monday ? today : monday) : isThisMonth ? today : first) && e.event_date !== picked);
  const pastDone = monthEvents.filter((e) => e.event_date < today && e.event_date !== picked).sort((a, b) => (a.event_date < b.event_date ? 1 : -1));
  const href = (q: Record<string, string>) => `/semaine?${new URLSearchParams(twoWeeks ? q : { vue: "mois", ...q }).toString()}`;
  const fmt2 = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  const EventCard = ({ e }: { e: DatedEvent }) => {
    const color = TYPE_COLOR[e.event_type] ?? TYPE_COLOR.autre;
    return (
      <div className="flex items-stretch gap-2">
        <Link href={`/evenements/${e.id}/fiche`} className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-2xl bg-white py-3 pe-4 ps-3 shadow-card ring-1 ring-line" style={{ borderInlineStart: `6px solid ${color}` }}>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${color}22` }} aria-hidden>{TYPE_EMOJI[e.event_type] ?? "✨"}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold leading-tight" dir="auto">{e.name}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
              <span className="font-semibold" style={{ color }}>{EVENT_TYPE[e.event_type] ?? ""}</span>
              {(() => { const i = stageInfo(eventStage(e as never)); return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${i.cls}`}>{i.emoji} {ar ? i.ar : i.label}</span>; })()}
              {firstTime(e) && <span className="font-semibold tabular-nums text-ink" dir="ltr">{toLocalTime(firstTime(e))}</span>}
              {e.guests ? <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{e.guests}</span> : null}
            </span>
            {e.address && <span className="flex items-center gap-1 truncate text-sm text-ink-400"><MapPin className="h-3.5 w-3.5 shrink-0" /><span dir="auto" className="truncate">{e.address}</span></span>}
          </span>
        </Link>
        <PrintChoice eventId={e.id} compact className="self-center" />
      </div>
    );
  };
  const Card = ({ e }: { e: DatedEvent }) => {
    const done = isDone(e);
    const ph = photosOf.get(e.id) ?? [];
    if (!done) return <EventCard e={e} />;
    return (
      <div className="space-y-1.5">
        <div className="relative"><EventCard e={e} />
          <span className="pointer-events-none absolute -start-1 -top-2 rounded-full bg-sage-600 px-2.5 py-0.5 text-xs font-bold text-white shadow">✅ {(() => { const st = eventStage(e as never); const i = stageInfo(st); return st === "installe" || st === "desinstalle" ? (ar ? i.ar : i.label) : ar ? "تدار" : "Fait"; })()}</span>
        </div>
        <Link href={`/evenements/${e.id}#installation`} className="flex items-center gap-2 rounded-xl bg-sage-50 px-3 py-2 ring-1 ring-sage-200">
          {ph.slice(0, 3).map((p) => thumbUrls.get(p) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img loading="lazy" decoding="async" key={p} src={thumbUrls.get(p)} alt="" className="h-12 w-12 rounded-lg object-cover" />
          ) : null)}
          <span className="text-sm font-bold text-sage-800">📸 {ph.length ? `${ph.length} photo${ph.length > 1 ? "s" : ""}` : ar ? "زيد الصور" : "Ajouter les photos"}</span>
        </Link>
      </div>
    );
  };
  const dayLabel = (d: string) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {sp.acces === "refuse" && <p className="rounded-xl bg-clay-50 px-4 py-2.5 text-sm text-clay-700">Cette page n&apos;est pas accessible avec votre profil.</p>}
      {!s.can("finance.view") && <MyPunch s={s} />}
      <RemindersCard s={s} hideEmpty />
      <div className="relative overflow-hidden rounded-3xl bg-charcoal px-5 py-5 text-ivory shadow-pop sm:px-8">
        <span aria-hidden className="absolute -end-12 -top-16 h-40 w-40 rounded-full border-[10px] border-brass/30" />
        <h1 className="relative text-3xl font-bold tracking-tight text-ivory sm:text-4xl">{hello} {s.employee.first_name} 👋</h1>
        {s.can("events.manage") && <Link href="/evenements/nouveau" className="relative mt-3 inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-600 px-4 text-base font-bold text-white shadow-card hover:bg-brand-700 sm:absolute sm:end-6 sm:top-6 sm:mt-0">＋ {ar ? "حدث جديد" : "Créer un événement"}</Link>}
        <p className="relative mt-1 text-[17px] text-ivory/90">
          {monthEvents.length === 0 ? (ar ? "ما كاين حتى حفلة هاد الشهر." : "Pas d'événement ce mois-ci.")
            : ar ? `${monthEvents.length} حفلة هاد الشهر` : `${monthEvents.length} événement${monthEvents.length > 1 ? "s" : ""} ${twoWeeks ? "sur ces 2 semaines" : "ce mois-ci"} ✨`}
        </p>
      </div>

      <ToAct s={s} />

      {/* Équipe : mes missions à venir, avec la fiche et les documents utiles */}
      {!s.can("events.manage") && (() => {
        const next = events.filter((e) => mineEvents.has(e.id) && e.event_date >= today).slice(0, 3);
        if (!next.length) return null;
        return (
          <section aria-labelledby="missions" className="space-y-2.5">
            <h2 id="missions" className="flex items-center gap-2 text-lg font-bold"><span aria-hidden className="brass-rule" /> {ar ? "المهام ديالي" : "Mes prochaines missions"}</h2>
            <ul className="space-y-2">
              {next.map((e) => {
                const ms = mine.filter((a) => a.event_id === e.id);
                return (
                  <li key={e.id} className="rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line">
                    <p className="font-bold" dir="auto">{e.name}</p>
                    <p className="text-sm text-ink-500">{dayLabel(e.event_date)}{e.address ? ` · ${e.address}` : ""}</p>
                    <p className="mt-1 text-sm">{ms.map((a) => `${a.mission ?? ROLES[a.role]?.fr ?? ""}${a.start_at ? ` ${toLocalTime(a.start_at)}` : ""}`).join(" · ")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Link href={`/evenements/${e.id}/fiche`} className="inline-flex min-h-11 items-center rounded-xl bg-charcoal px-4 text-sm font-bold text-white">{ar ? "البطاقة التقنية" : "Fiche technique"}</Link>
                      {ms.some((a) => a.role === "chauffeur" || a.role === "magasinier") && <Link href={`/evenements/${e.id}/chauffeur`} className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold ring-1 ring-line">{ar ? "بطاقة السائق" : "Fiche chauffeur"}</Link>}
                      <Link href="/terrain" className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold ring-1 ring-line">{ar ? "الميدان" : "Terrain"}</Link>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Link href="/fichiers" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline"><FileText className="h-4 w-4" aria-hidden /> {ar ? "الوثائق" : "Documents utiles"}</Link>
          </section>
        );
      })()}

      {tasksNow > 0 && (
        <Link href="/ma-journee" className="flex items-center gap-4 rounded-3xl bg-sand-50 px-5 py-4 ring-1 ring-line">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sand-100 text-ink"><ListChecks className="h-6 w-6" /></span>
          <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold">{ar ? `عندك ${tasksNow} مهمة اليوم` : `${tasksNow} tâche${tasksNow > 1 ? "s" : ""} pour aujourd'hui`}</span><span className="block text-sm text-ink-500">{ar ? "شوف يومي" : "Voir ma journée"}</span></span>
          <ChevronRight className="h-5 w-5 text-ink-400 rtl:rotate-180" />
        </Link>
      )}

      {/* Le calendrier du mois : semaines × jours, une couleur par sorte */}
      <section className="overflow-hidden rounded-3xl bg-paper shadow-card ring-1 ring-line">
        <div className="flex items-center justify-between gap-2 bg-sand-50 px-3 py-3 sm:px-5" dir="ltr">
          <Link href={href({ du: twoWeeks ? addDays(monday, -14) : addMonths(first, -1) })} className="grid h-12 w-12 place-items-center rounded-2xl bg-white ring-1 ring-line" aria-label="Précédent"><ChevronLeft className="h-6 w-6" /></Link>
          <div className="text-center">
            <p className="text-2xl font-bold capitalize text-ink">{twoWeeks ? `${fmt2(monday)} → ${fmt2(sunday)}` : monthName}</p>
            <div className="mt-1 flex justify-center gap-1">
              <Link href="/semaine" className={cn("rounded-full px-3 py-1 text-sm font-bold", twoWeeks ? "bg-charcoal text-white" : "bg-white text-ink ring-1 ring-line")}>{ar ? "جوج سيمانات" : "2 semaines"}</Link>
              <Link href="/semaine?vue=mois" className={cn("rounded-full px-3 py-1 text-sm font-bold", !twoWeeks ? "bg-charcoal text-white" : "bg-white text-ink ring-1 ring-line")}>{ar ? "الشهر" : "Mois"}</Link>
            </div>
          </div>
          <Link href={href({ du: twoWeeks ? addDays(monday, 14) : addMonths(first, 1) })} className="grid h-12 w-12 place-items-center rounded-2xl bg-white ring-1 ring-line" aria-label="Mois suivant"><ChevronRight className="h-6 w-6" /></Link>
        </div>

        {/* Les couleurs */}
        <div className="flex flex-wrap gap-1.5 border-b border-line px-3 py-2.5 sm:px-5">
          <span className="rounded-full bg-rose-500 px-2.5 py-1 text-xs font-bold text-white">🎉 Événement</span>
          {AGENDA_KINDS.filter((k) => k !== "note").map((k) => <span key={k} className={cn("rounded-full px-2.5 py-1 text-xs font-bold", AGENDA_STYLE[k].pill)}>{AGENDA_STYLE[k].emoji} {AGENDA_STYLE[k].label}</span>)}
        </div>

        <div className="p-1.5 sm:p-3">
          <div className="grid grid-cols-[1.4rem_repeat(7,minmax(0,1fr))] gap-px overflow-hidden rounded-2xl bg-line ring-1 ring-line sm:grid-cols-[3.2rem_repeat(7,minmax(0,1fr))]">
            <span className="bg-sand-100" />
            {(ar ? WEEK : ["LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"]).map((w, i) => <span key={i} className="bg-sand-100 py-2 text-center text-[10px] font-bold tracking-wide text-ink sm:text-xs">{w}</span>)}
            {Array.from({ length: gridDays.length / 7 }, (_, wk) => (
              <div key={wk} className="contents">
                <span className="grid place-items-center bg-sand-50 text-[9px] font-bold text-ink [writing-mode:vertical-rl] sm:text-[11px] sm:[writing-mode:horizontal-tb]">{ar ? `أ${wk + 1}` : `SEM ${wk + 1}`}</span>
                {gridDays.slice(wk * 7, wk * 7 + 7).map((d) => {
                  const inMonth = twoWeeks || (d >= first && d <= last);
                  const evs = evsOn(d);
                  const ags = agOn(d);
                  const all = evs.length + ags.length;
                  const isToday = d === today;
                  const isPicked = d === picked;
                  return (
                    <Link key={d} href={href({ du: twoWeeks ? monday : first, jour: d }) + "#jour"} scroll={false}
                      className={cn("flex min-w-0 flex-col gap-0.5 p-0.5 text-start sm:gap-1 sm:p-1.5", twoWeeks ? "min-h-[92px] sm:min-h-[110px]" : "min-h-[76px] sm:min-h-[104px]",
                        isPicked ? "bg-white ring-2 ring-inset ring-brand" : "bg-white", !inMonth && "bg-sand-50 opacity-50")}>
                      <span className={cn("grid h-6 w-6 place-items-center rounded-full text-[12px] font-bold tabular-nums", isToday ? "bg-brand text-white" : "text-ink")}>{dayNum(d)}</span>
                      {twoWeeks && all > 0 && (
                        <span className="flex flex-wrap items-center gap-0.5 sm:gap-1">
                          {evs.slice(0, 4).map((e) => (
                            <span key={e.id} title={e.name} className="flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-rose-500 px-1 py-0.5 text-white">
                              <span className="text-xl leading-6 sm:text-2xl sm:leading-7">{TYPE_EMOJI[e.event_type] ?? "✨"}</span>
                              <span className="hidden truncate text-xs font-bold sm:inline">{e.name}</span>
                            </span>
                          ))}
                          {ags.slice(0, Math.max(0, 6 - Math.min(4, evs.length))).map((a) => (
                            <span key={a.id} title={a.title} className={cn("flex min-w-0 max-w-full items-center gap-1 rounded-lg px-1 py-0.5", AGENDA_STYLE[a.kind].pill)}>
                              <span className="text-lg leading-6 sm:text-xl">{AGENDA_STYLE[a.kind].emoji}</span>
                              <span className="hidden truncate text-xs font-semibold sm:inline">{a.title}</span>
                            </span>
                          ))}
                          {all > 6 && <span className="text-xs font-bold text-ink">+{all - 6}</span>}
                        </span>
                      )}
                      {twoWeeks && evs[0] && <span className="truncate text-[10px] font-bold leading-3 text-ink sm:hidden">{evs[0].name}</span>}
                      {!twoWeeks && evs.slice(0, 2).map((e) => (
                        <span key={e.id} className="block min-w-0 rounded-md bg-rose-500 px-1 py-0.5 text-white sm:rounded-lg sm:px-1.5 sm:py-1">
                          <span className="hidden text-[10px] font-bold uppercase leading-3 opacity-90 sm:block">{TYPE_EMOJI[e.event_type] ?? "✨"} {EVENT_TYPE[e.event_type] ?? ""}</span>
                          <span className="block truncate text-[9px] font-bold leading-3 sm:text-[11px] sm:leading-4"><span className="sm:hidden">{TYPE_EMOJI[e.event_type] ?? "✨"}</span>{e.name}</span>
                        </span>
                      ))}
                      {!twoWeeks && ags.slice(0, Math.max(0, 3 - Math.min(2, evs.length))).map((a) => (
                        <span key={a.id} className={cn("block min-w-0 rounded-md px-1 py-0.5 sm:rounded-lg sm:px-1.5 sm:py-1", AGENDA_STYLE[a.kind].pill)}>
                          <span className="hidden text-[10px] font-bold leading-3 sm:block">{AGENDA_STYLE[a.kind].emoji} {AGENDA_STYLE[a.kind].short}</span>
                          <span className="block truncate text-[9px] font-semibold leading-3 sm:text-[11px] sm:leading-4"><span className="sm:hidden">{AGENDA_STYLE[a.kind].emoji}</span>{a.title}</span>
                        </span>
                      ))}
                      {!twoWeeks && all > 3 && <span className="text-[9px] font-bold text-ink sm:text-[11px]">+{all - 3}</span>}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ajouter au calendrier */}
      <details id="ajouter" className="scroll-mt-20 rounded-3xl bg-white shadow-card ring-2 ring-line">
        <summary className="flex cursor-pointer list-none items-center justify-center gap-2 px-5 py-4 text-lg font-bold text-ink">＋ {ar ? "زيد فالأجندة" : "Ajouter au calendrier"}</summary>
        <ActionForm action={addAgenda} resetOnSuccess className="space-y-3 border-t border-line p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AGENDA_KINDS.map((k, i) => (
              <label key={k} className={cn("flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl px-2 text-center text-base font-bold ring-1 ring-line has-[:checked]:ring-4 has-[:checked]:ring-ink", AGENDA_STYLE[k].pill)}>
                <input type="radio" name="kind" value={k} defaultChecked={i === 0} className="sr-only" /><span className="text-xl">{AGENDA_STYLE[k].emoji}</span>{AGENDA_STYLE[k].label}
              </label>
            ))}
          </div>
          <Input name="title" required placeholder="Quoi ? ex. Repérage salle Mme Alami" className="h-12 text-base" />
          <Input name="day" type="date" defaultValue={picked} required className="h-12 text-base" aria-label="Jour" />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold text-ink-600">Début<Input name="start_time" type="time" className="mt-1 h-12" /></label>
            <label className="text-sm font-semibold text-ink-600">Fin<Input name="end_time" type="time" className="mt-1 h-12" /></label>
          </div>
          <Input name="place" placeholder="Où ? (facultatif)" className="h-12 text-base" />
          <Input name="phone" type="tel" inputMode="tel" placeholder="Téléphone (facultatif)" className="h-12 text-base" />
          <Textarea name="details" rows={2} placeholder="Détails (facultatif)" />
          <SubmitButton size="lg" className="w-full">Ajouter</SubmitButton>
        </ActionForm>
      </details>

      {/* Le jour touché */}
      <section id="jour" className="scroll-mt-20 rounded-3xl bg-sand-50 p-4 ring-1 ring-line">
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
        {pickedEvents.length === 0 && agOn(picked).length === 0 ? <p className="text-ink-500">{ar ? "ما كاين والو" : "Rien ce jour-là."}</p>
          : <ul className="space-y-2.5">{pickedEvents.map((e) => <li key={e.id}><Card e={e} /></li>)}</ul>}
        {agOn(picked).length > 0 && (
          <ul className="mt-2.5 space-y-2">
            {agOn(picked).map((a) => {
              const st = AGENDA_STYLE[a.kind];
              return (
                <li key={a.id} className="flex items-center gap-3 rounded-2xl bg-white px-3 py-3 shadow-card ring-1 ring-line" style={{ borderInlineStart: `6px solid ${st.color}` }}>
                  <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl", st.pill)} aria-hidden>{st.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-bold leading-tight" dir="auto">{a.title}</span>
                    <span className="block text-sm text-ink-500"><b style={{ color: st.color }}>{st.label}</b>{a.start_time ? ` · ${hhmm(a.start_time)}${a.end_time ? `–${hhmm(a.end_time)}` : ""}` : ""}{a.place ? ` · ${a.place}` : ""}</span>
                    {a.details && <span className="block text-sm text-ink-600" dir="auto">{a.details}</span>}
                    {a.phone && <a href={`tel:${a.phone.replace(/\s/g, "")}`} className="text-sm font-semibold text-mist-700 underline">{a.phone}</a>}
                  </span>
                  {(a.created_by === s.employee.id || s.isAdmin) && (
                    <ActionForm action={deleteAgenda}><input type="hidden" name="id" value={a.id} /><button className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-400 underline">Supprimer</button></ActionForm>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {upcoming.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="px-1 text-[17px] font-bold">{ar ? "الجايين" : twoWeeks ? "À venir" : "À venir ce mois-ci"}</h2>
          {Array.from(new Set(upcoming.map((e) => e.event_date))).map((d) => (
            <div key={d} className="space-y-2">
              <p className="px-1 text-sm font-bold capitalize text-ink">{dayLabel(d)}</p>
              <ul className="space-y-2.5">{upcoming.filter((e) => e.event_date === d).map((e) => <li key={e.id}><Card e={e} /></li>)}</ul>
            </div>
          ))}
        </section>
      )}

      {pastDone.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="px-1 text-[17px] font-bold text-sage-700">✅ {ar ? "اللي تدارو" : twoWeeks ? "Déjà faits" : "Déjà faits ce mois-ci"}</h2>
          <ul className="space-y-3.5">{pastDone.map((e) => <li key={e.id}><p className="mb-1 px-1 text-xs font-bold capitalize text-ink-400">{dayLabel(e.event_date)}</p><Card e={e} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}
