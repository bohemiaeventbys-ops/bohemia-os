import Link from "next/link";
import { AlertTriangle, Plus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, diffDays, formatDayShort, isValidISODate, startOfWeek, todayISO } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { EVENT_TYPE } from "@/lib/labels";
import { cn } from "@/lib/cn";
import { ACTIVITY, activityOf, loadFlows, phaseOf } from "@/lib/event-flow";
import { getLang } from "@/lib/lang";
import type { EventRow } from "@/lib/types";
import { WeekPlanning } from "./planning";
import { attenteIds } from "@/lib/event-attente";

export const metadata = { title: "Événements" };

type SP = { attente?: string; vue?: string; activite?: string; periode?: string; resp?: string; statut?: string; du?: string };
const PERIODES: Record<string, string> = { avenir: "À venir", semaine: "Cette semaine", mois: "30 prochains jours", brouillons: "Sans date", passes: "Passés", tout: "Tout" };
const STATUTS: Record<string, string> = { demande: "Demande", option: "Option", confirme: "Confirmé", termine: "Terminé", annule: "Annulé" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const ar = (await getLang()) === "ar";
  const supabase = await createClient();
  const today = todayISO();
  const canCreate = s.can("events.manage");
  const header = (
    <PageHeader title={ar ? "الأحداث" : "Événements"} subtitle={ar ? "اللائحة والتخطيط ديال الأسبوع" : "La liste des dossiers et le planning de la semaine."}
      actions={canCreate && <ButtonLink href="/evenements/nouveau" size="lg"><Plus className="h-5 w-5" /> {ar ? "حدث جديد" : "Créer un événement"}</ButtonLink>} />
  );

  if (sp.vue === "planning") {
    const monday = startOfWeek(isValidISODate(sp.du) ? sp.du : today);
    return (<>{header}<WeekPlanning monday={monday} session={s} activity={sp.activite} /></>);
  }

  const periode = sp.periode && sp.periode in PERIODES ? sp.periode : "avenir";
  let q = supabase.from("events").select("*").limit(400);
  if (periode === "avenir") q = q.or(`event_date.gte.${today},event_date.is.null`);
  if (periode === "semaine") q = q.gte("event_date", today).lte("event_date", addDays(today, 7));
  if (periode === "mois") q = q.gte("event_date", today).lte("event_date", addDays(today, 30));
  if (periode === "brouillons") q = q.is("event_date", null);
  if (periode === "passes") q = q.lt("event_date", today);
  q = q.order("event_date", { ascending: periode !== "passes", nullsFirst: true });
  if (sp.activite === "events" || sp.activite === "birthdays" || sp.activite === "collab") q = q.eq("activity", sp.activite);
  if (sp.resp) q = q.eq("manager_id", sp.resp);
  const statusIn: Record<string, string[]> = { demande: ["prospect", "devis_envoye"], option: ["option"], confirme: ["confirme", "en_preparation", "pret"], termine: ["realise", "cloture"], annule: ["annule"] };
  if (sp.statut && statusIn[sp.statut]) q = q.in("status", statusIn[sp.statut]);
  else if (periode !== "tout" && periode !== "passes") q = q.neq("status", "annule");

  // Depuis l'accueil : « validations attendues », « préparations en retard », « soldes à relancer », « conflits »
  const ATTENTE: Record<string, string> = { design: "Validation du design attendue", retard: "Préparation en retard", solde: "Solde client à relancer", conflits: "Conflit de matériel" };
  if (sp.attente && ATTENTE[sp.attente]) {
    const a = await attenteIds(supabase, s.can("finance.view"));
    const ids = sp.attente === "design" ? a.design : sp.attente === "retard" ? a.retard : sp.attente === "solde" ? a.soldes : a.conflits;
    q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  const [{ data }, { data: staff }] = await Promise.all([q, supabase.from("employees").select("id, first_name, last_name, status").order("first_name")]);
  const events = (data ?? []) as EventRow[];
  const flows = await loadFlows(supabase, events, s.can("finance.view"), s.can("quotes.make"));
  const people = new Map((staff ?? []).map((p) => [p.id as string, p]));
  const when = (e: EventRow) => {
    if (!e.event_date) return <span className="font-semibold text-clay-700">{ar ? "التاريخ ناقص" : "Date à fixer"}</span>;
    const d = diffDays(e.event_date, today);
    return <><span className="font-semibold">{formatDayShort(e.event_date)}</span>{d >= 0 && d <= 30 && <span className="block text-xs text-ink-400">{d === 0 ? "Aujourd'hui" : d === 1 ? "Demain" : `Dans ${d} j`}</span>}</>;
  };
  const NextAction = ({ e }: { e: EventRow }) => {
    const n = flows.get(e.id)?.next;
    return n ? <Link href={n.href} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-brand-50 px-2.5 text-sm font-semibold text-brand-700 ring-1 ring-brand-100 hover:bg-brand-100">→ {n.label}</Link>
      : <span className="text-sm font-semibold text-sage-700">✓ {ar ? "كلشي واجد" : "Rien à faire"}</span>;
  };

  return (
    <>
      {header}
      {/* Filtres : activité, période, responsable, statut (gardés dans l'adresse) */}
      <form method="get" action="/evenements" className="mb-5 grid gap-3 rounded-2xl bg-paper p-4 ring-1 ring-line sm:grid-cols-2 lg:grid-cols-5">
        <Sel name="activite" label="Activité" value={sp.activite} options={{ "": "Toutes", events: ACTIVITY.events.label, birthdays: ACTIVITY.birthdays.label, collab: ACTIVITY.collab.label }} />
        <Sel name="periode" label="Période" value={periode} options={PERIODES} />
        <Sel name="resp" label="Responsable" value={sp.resp} options={{ "": "Tous", ...Object.fromEntries((staff ?? []).filter((p) => p.status === "actif" || events.some((e) => e.manager_id === p.id)).map((p) => [p.id as string, fullName(p as never)])) }} />
        <Sel name="statut" label="Statut" value={sp.statut} options={{ "": "Tous (sauf annulés)", ...STATUTS }} />
        <div className="flex items-end gap-2">
          <button className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-charcoal px-4 font-semibold text-white">Afficher</button>
          <Link href="/evenements" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-ink-500 ring-1 ring-line hover:bg-sand-50">Effacer</Link>
        </div>
      </form>
      {sp.attente && ATTENTE[sp.attente] && <p className="mb-3 inline-flex items-center gap-2 rounded-xl bg-ochre-50 px-3 py-2 text-sm font-semibold text-ochre-700 ring-1 ring-ochre-200">Filtre : {ATTENTE[sp.attente]} <Link href="/evenements" className="underline">Retirer</Link></p>}
      <p className="mb-2 text-sm text-ink-500">{events.length} {events.length > 1 ? "dossiers" : "dossier"}</p>
      <Card>
        {events.length === 0 ? <Empty title="Aucun événement pour ces filtres." /> : (
          <>
            {/* Téléphone : une carte par dossier */}
            <ul className="divide-y divide-line sm:hidden">
              {events.map((e) => {
                const ph = phaseOf(e.status);
                return (
                  <li key={e.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/evenements/${e.id}`} className="min-w-0"><span className="block font-bold leading-tight" dir="auto">{e.name}</span><span className="block text-sm text-ink-500">{e.client_name ?? "Client à choisir"}</span></Link>
                      <Badge tone={ph.tone}>{ph.label}</Badge>
                    </div>
                    <p className="text-sm text-ink-600">{when(e)} · {e.city ?? e.address ?? "Lieu à indiquer"} · {e.manager_id ? people.get(e.manager_id)?.first_name : "Sans responsable"}</p>
                    <NextAction e={e} />
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="table-base">
                <thead><tr><th>Date</th><th>Client</th><th>Événement</th><th>Ville</th><th>Responsable</th><th>Prochaine action</th><th>Statut</th></tr></thead>
                <tbody>
                  {events.map((e) => {
                    const ph = phaseOf(e.status);
                    return (
                      <tr key={e.id}>
                        <td className="whitespace-nowrap">{when(e)}</td>
                        <td>{e.client_name ?? <span className="text-ink-400">À choisir</span>}</td>
                        <td><Link href={`/evenements/${e.id}`} className="font-semibold hover:underline" dir="auto">{e.name}</Link>
                          <span className="block text-xs text-ink-400">{ACTIVITY[activityOf(e)].short} · {EVENT_TYPE[e.event_type]}</span></td>
                        <td className="text-ink-600">{e.city ?? (e.address ? <span className="line-clamp-1 max-w-[180px]">{e.address}</span> : "—")}</td>
                        <td>{e.manager_id ? fullName(people.get(e.manager_id) as never) : <span className="text-ink-400">—</span>}</td>
                        <td><NextAction e={e} /></td>
                        <td><Badge tone={ph.tone}>{ph.label}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      {periode === "avenir" && <p className="mt-3 flex items-center gap-2 text-sm text-ink-500"><AlertTriangle className="h-4 w-4" aria-hidden /> Les brouillons sans date apparaissent en premier.</p>}
    </>
  );
}

function Sel({ name, label, value, options }: { name: string; label: string; value?: string; options: Record<string, string> }) {
  return (
    <label className="block text-sm font-semibold text-ink-600">{label}
      <select name={name} defaultValue={value ?? ""} className="field mt-1 h-11">
        {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
}
