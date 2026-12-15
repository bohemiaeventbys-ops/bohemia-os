import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, Hammer, PartyPopper, Truck } from "lucide-react";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, toLocalISODate, toLocalTime, todayISO } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { getLang } from "@/lib/lang";
import { ACTIVITY, activityOf, phaseOf } from "@/lib/event-flow";
import type { DatedEvent } from "@/lib/types";

type Mark = { ev: DatedEvent; kind: "montage" | "debut" | "demontage"; at: string | null };
type Conflict = { kind: "materiel" | "personne" | "vehicule"; label: string; events: string[] };

const KIND = {
  montage: { label: "Montage", ar: "التركيب", cls: "bg-ochre-50 text-ochre-700 ring-ochre-200", Icon: Hammer },
  debut: { label: "Début", ar: "البداية", cls: "bg-brand-50 text-brand-800 ring-brand-200", Icon: PartyPopper },
  demontage: { label: "Démontage", ar: "التفكيك", cls: "bg-mist-50 text-mist-700 ring-mist-200", Icon: Truck },
} as const;

/** Planning d'une semaine : montage, début et démontage de chaque événement, avec les conflits de ressources. */
export async function WeekPlanning({ monday, session: s, activity }: { monday: string; session: Session; activity?: string }) {
  const ar = (await getLang()) === "ar";
  const supabase = await createClient();
  const sunday = addDays(monday, 6);
  let q = supabase.from("events").select("*").gte("event_date", addDays(monday, -4)).lte("event_date", addDays(sunday, 4)).neq("status", "annule").order("event_date");
  if (activity === "events" || activity === "birthdays" || activity === "collab") q = q.eq("activity", activity);
  const [{ data: evData }, { data: conflictRows }] = await Promise.all([q, supabase.rpc("stock_conflicts", { p_from: addDays(monday, -4), p_to: addDays(sunday, 4) })]);
  const events = (evData ?? []) as DatedEvent[];
  const byId = new Map(events.map((e) => [e.id, e]));
  const day = (ts: string | null | undefined, fallback: string) => (ts ? toLocalISODate(ts) : fallback);
  const marks: Mark[] = events.flatMap((e) => {
    const setup = e.setup_at ?? e.delivery_at ?? e.load_at ?? null;
    return [
      ...(setup ? [{ ev: e, kind: "montage" as const, at: setup }] : []),
      { ev: e, kind: "debut" as const, at: e.start_at },
      ...(e.teardown_at ? [{ ev: e, kind: "demontage" as const, at: e.teardown_at }] : []),
    ];
  });
  const dateOf = (m: Mark) => (m.kind === "debut" ? (m.at ? toLocalISODate(m.at) : m.ev.event_date) : day(m.at, m.ev.event_date));

  // Conflits de matériel (quantité manquante) : calculés par la base sur les périodes réelles de sortie
  const conflicts: Conflict[] = [];
  const stockRows = ((conflictRows ?? []) as { event_id: string; item_name: string; wanted: number; available: number; missing: number; others: string[] }[]).filter((r) => byId.has(r.event_id));
  const seen = new Set<string>();
  for (const r of stockRows) {
    const key = [r.item_name, ...[r.event_id, ...r.others].sort()].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    conflicts.push({ kind: "materiel", label: `${r.item_name} : il manque ${r.missing} (demandé ${r.wanted}, disponible ${r.available})`, events: [r.event_id, ...r.others] });
  }
  // Une même personne sur deux missions qui se chevauchent
  const ids = events.map((e) => e.id);
  const { data: asg } = ids.length ? await supabase.from("event_assignments").select("event_id, employee_id, vehicle_id, start_at, end_at, role, employees!event_assignments_employee_id_fkey(first_name), vehicles(name)").in("event_id", ids) : { data: [] };
  type A = { event_id: string; employee_id: string | null; vehicle_id: string | null; start_at: string | null; end_at: string | null; employees: { first_name: string } | null; vehicles: { name: string } | null };
  const span = (a: A) => {
    const e = byId.get(a.event_id)!;
    const s0 = a.start_at ? Date.parse(a.start_at) : Date.parse(`${e.event_date}T00:00:00Z`);
    const e0 = a.end_at ? Date.parse(a.end_at) : a.start_at ? s0 + 4 * 3600e3 : Date.parse(`${e.event_date}T23:59:00Z`);
    return { s: s0, e: e0 };
  };
  const list = (asg ?? []) as unknown as A[];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.event_id === b.event_id) continue;
    const x = span(a), y = span(b);
    if (!(x.s < y.e && y.s < x.e)) continue;
    if (a.vehicle_id && a.vehicle_id === b.vehicle_id) {
      const key = `v|${a.vehicle_id}|${[a.event_id, b.event_id].sort().join("|")}`;
      if (!seen.has(key)) { seen.add(key); conflicts.push({ kind: "vehicule", label: `${a.vehicles?.name ?? "Un véhicule"} est prévu sur deux missions en même temps`, events: [a.event_id, b.event_id] }); }
    }
    if (a.employee_id && a.employee_id === b.employee_id) {
      const key = `p|${a.employee_id}|${[a.event_id, b.event_id].sort().join("|")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push({ kind: "personne", label: `${a.employees?.first_name ?? "Une personne"} est prévu(e) sur deux missions en même temps`, events: [a.event_id, b.event_id] });
    }
  }
  const inConflict = new Set(conflicts.flatMap((c) => c.events));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const today = todayISO();
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(ar ? "ar-MA" : "fr-FR", { ...o, timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));
  const link = (d: string) => `/evenements?vue=planning&du=${d}${activity ? `&activite=${activity}` : ""}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={link(addDays(monday, -7))} className="grid h-11 w-11 place-items-center rounded-xl bg-paper ring-1 ring-line" aria-label="Semaine précédente"><ChevronLeft className="h-5 w-5 rtl:rotate-180" /></Link>
          <p className="min-w-48 text-center text-lg font-bold">{fmt(monday, { day: "numeric", month: "long" })} → {fmt(sunday, { day: "numeric", month: "long" })}</p>
          <Link href={link(addDays(monday, 7))} className="grid h-11 w-11 place-items-center rounded-xl bg-paper ring-1 ring-line" aria-label="Semaine suivante"><ChevronRight className="h-5 w-5 rtl:rotate-180" /></Link>
          <Link href={link(today)} className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ring-1 ring-line">Aujourd&apos;hui</Link>
        </div>
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Légende">
          {(Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => { const K = KIND[k]; return <li key={k} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 ring-1", K.cls)}><K.Icon className="h-3.5 w-3.5" aria-hidden />{ar ? K.ar : K.label}</li>; })}
        </ul>
      </div>

      {conflicts.length > 0 && (
        <section className="rounded-2xl bg-clay-50 p-4 ring-1 ring-clay-200" aria-labelledby="conflits">
          <h2 id="conflits" className="mb-2 flex items-center gap-2 font-bold text-clay-700"><AlertTriangle className="h-5 w-5" aria-hidden /> {conflicts.length} conflit{conflicts.length > 1 ? "s" : ""} de ressources</h2>
          <ul className="space-y-2">
            {conflicts.map((c, i) => (
              <li key={i} className="text-sm">
                <span className="me-2 rounded-full bg-clay-100 px-2 py-0.5 text-xs font-bold text-clay-700">{c.kind === "materiel" ? "Matériel" : c.kind === "personne" ? "Équipe" : "Véhicule"}</span>
                {c.label} · {c.events.map((id, k) => <span key={id}>{k ? ", " : ""}<Link className="font-semibold underline" href={`/evenements/${id}${c.kind === "materiel" ? "?section=materiel#materiel" : "?section=equipe#equipe"}`}>{byId.get(id)?.name ?? "autre dossier"}</Link></span>)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-3 lg:grid-cols-7">
        {days.map((d) => {
          const ms = marks.filter((m) => dateOf(m) === d).sort((a, b) => (a.at ?? "99").localeCompare(b.at ?? "99"));
          return (
            <section key={d} className={cn("min-h-28 rounded-2xl bg-paper p-3 ring-1", d === today ? "ring-2 ring-brand-600" : "ring-line")} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}>
              <h3 className="mb-2 flex items-baseline justify-between text-sm font-bold capitalize"><span>{fmt(d, { weekday: "long" })}</span><span className="num text-ink-400">{fmt(d, { day: "numeric", month: "short" })}</span></h3>
              {ms.length === 0 ? <p className="text-xs text-ink-300">—</p> : (
                <ul className="space-y-2">
                  {ms.map((m, i) => {
                    const K = KIND[m.kind];
                    const ph = phaseOf(m.ev.status);
                    return (
                      <li key={i}>
                        <Link href={`/evenements/${m.ev.id}`} className={cn("block rounded-xl p-2 text-sm ring-1 hover:shadow-card", K.cls, inConflict.has(m.ev.id) && "outline outline-2 outline-clay-500")}>
                          <span className="flex items-center gap-1 text-xs font-bold"><K.Icon className="h-3.5 w-3.5" aria-hidden />{ar ? K.ar : K.label}{m.at ? <span className="num ms-auto" dir="ltr">{toLocalTime(m.at)}</span> : <span className="ms-auto font-normal">heure ?</span>}</span>
                          <span className="mt-0.5 block font-semibold leading-tight text-ink" dir="auto">{m.ev.name}</span>
                          <span className="block text-xs text-ink-500">{ACTIVITY[activityOf(m.ev)].short} · {ph.label}{m.ev.city ? ` · ${m.ev.city}` : ""}</span>
                          {inConflict.has(m.ev.id) && <span className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-clay-700"><AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Conflit</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {!s.can("events.manage") && <p className="text-sm text-ink-500">Vous voyez les événements auxquels vous avez accès.</p>}
    </div>
  );
}
