import Link from "next/link";
import { Wallet } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { formatDate, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import type { Activity } from "@/lib/activities";
import type { Supplier } from "@/lib/suppliers";
import { createClient } from "@/lib/supabase/server";
import { saveActivityCosts } from "./payable-actions";

type Cost = { code: string; cost: number | null; cost_per_person: number };
type Line = { label: string; amount: number | null };
type Ev = { id: string; name: string; event_date: string; status: string };

/** Coût d'une activité pour nous : stand = prix jusqu'à 20 pers. + par personne en plus ; atelier = par enfant ; sinon fixe */
function activityCost(a: Activity, c: Cost | undefined, qty: number): number | null {
  if (!c || c.cost == null) return null;
  const p = Number(c.cost);
  if (a.flat) return p;
  if (a.category === "stand") return p + Math.max(0, qty - 20) * Number(c.cost_per_person ?? 0);
  if (a.category === "atelier") return p * qty;
  return p;
}

/** « À payer à … » : stands, gonflables, animations et articles du prestataire sur tous les événements (propriétaire seule). */
export async function PayableCard({ x, paid }: { x: Supplier; paid: number }) {
  const supabase = await createClient();
  const { data: catData } = await supabase.from("activity_catalog").select("*").order("sort_order");
  const first = x.name.trim().toLowerCase();
  const acts = ((catData ?? []) as (Activity & { made_by?: string | null })[])
    .filter((a) => a.made_by && a.made_by.toLowerCase() !== "bohemia" && first.startsWith(a.made_by.trim().toLowerCase()));
  const codes = acts.map((a) => a.code);
  const byCode = new Map(acts.map((a) => [a.code, a]));

  const [{ data: costData }, { data: eaData }, { data: svcData }] = await Promise.all([
    codes.length ? supabase.from("activity_costs").select("code, cost, cost_per_person").in("code", codes) : Promise.resolve({ data: [] }),
    codes.length ? supabase.from("event_activities").select("event_id, code, qty").in("code", codes) : Promise.resolve({ data: [] }),
    supabase.from("event_services").select("id, event_id, status").eq("supplier_id", x.id),
  ]);
  const costs = new Map(((costData ?? []) as Cost[]).map((c) => [c.code, c]));
  const svcs = ((svcData ?? []) as { id: string; event_id: string; status: string }[]).filter((v) => v.status !== "annule");
  const svcEvent = new Map(svcs.map((v) => [v.id, v.event_id]));
  const { data: slData } = svcs.length ? await supabase.from("event_service_lines").select("id, service_id, label, qty").in("service_id", svcs.map((v) => v.id)) : { data: [] };
  const sl = (slData ?? []) as { id: string; service_id: string; label: string; qty: number }[];
  const { data: spData } = sl.length ? await supabase.from("event_service_line_prices").select("line_id, unit_cost").in("line_id", sl.map((l) => l.id)) : { data: [] };
  const unitCost = new Map(((spData ?? []) as { line_id: string; unit_cost: number | null }[]).map((p) => [p.line_id, p.unit_cost]));

  const perEvent = new Map<string, Line[]>();
  const push = (ev: string, l: Line) => perEvent.set(ev, [...(perEvent.get(ev) ?? []), l]);
  for (const ea of (eaData ?? []) as { event_id: string; code: string; qty: number }[]) {
    const a = byCode.get(ea.code); if (!a) continue;
    const q = a.category === "stand" ? ` (${ea.qty} pers.)` : a.category === "atelier" && !a.flat ? ` (${ea.qty} enfants)` : "";
    push(ea.event_id, { label: `${a.emoji ?? ""} ${a.name}${q}`.trim(), amount: activityCost(a, costs.get(a.code), ea.qty) });
  }
  for (const l of sl) {
    const ev = svcEvent.get(l.service_id); if (!ev) continue;
    const u = unitCost.get(l.id);
    push(ev, { label: `${l.label} × ${Number(l.qty)}`, amount: u == null ? null : Number(u) * Number(l.qty) });
  }

  if (!acts.length && !perEvent.size) return null;

  const ids = [...perEvent.keys()];
  const { data: evData } = ids.length ? await supabase.from("events").select("id, name, event_date, status").in("id", ids) : { data: [] };
  const events = ((evData ?? []) as Ev[]).filter((e) => e.status !== "annule").sort((a, b) => a.event_date.localeCompare(b.event_date));
  const today = todayISO();
  const sum = (ls: Line[]) => ls.reduce((t, l) => t + (l.amount ?? 0), 0);
  const total = events.reduce((t, e) => t + sum(perEvent.get(e.id) ?? []), 0);
  const upcoming = events.filter((e) => e.event_date >= today).reduce((t, e) => t + sum(perEvent.get(e.id) ?? []), 0);
  const missing = events.some((e) => (perEvent.get(e.id) ?? []).some((l) => l.amount == null));
  const who = x.name.split(/\s+/)[0];

  return (
    <Card className="mb-6 border-rose-200">
      <CardHeader icon={<Wallet />} tone="rose" title={`💰 À payer à ${who}`} subtitle={`${events.length} événement(s) saisi(s) · stands, gonflables, animations et articles`} />
      <CardBody className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Box label="Total tous événements" v={total} cls="bg-rose-50 text-rose-700" />
          <Box label="Dont à venir" v={upcoming} cls="bg-mist-50 text-mist-700" />
          <Box label="Déjà payé (saisi)" v={paid} cls="bg-sage-50 text-sage-700" />
          <Box label="Reste à payer" v={Math.max(0, total - paid)} cls="bg-clay-50 text-clay-700" />
        </div>
        {missing && <p className="rounded-xl bg-clay-50 px-3 py-2 text-sm font-bold text-clay-700">⚠️ Certains prix ne sont pas encore saisis (« prix ? ») : ils ne sont pas comptés. Remplissez-les en bas.</p>}

        {events.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl ring-1 ring-line">
            {events.map((e) => {
              const ls = perEvent.get(e.id) ?? [];
              return (
                <li key={e.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/evenements/${e.id}`} className="font-bold hover:underline">{formatDate(e.event_date)} · {e.name}</Link>
                    <span className="shrink-0 font-bold tabular-nums">{formatMAD(sum(ls))}</span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-sm text-ink-600">
                    {ls.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3"><span>{l.label}</span><span className={l.amount == null ? "font-bold text-clay-700" : "tabular-nums"}>{l.amount == null ? "prix ?" : formatMAD(l.amount)}</span></li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}

        {acts.length > 0 && (
          <details className="rounded-2xl bg-sand-50 p-3" open={missing || costs.size === 0}>
            <summary className="cursor-pointer font-bold">Ses prix (ce qu&apos;on lui paie)</summary>
            <ActionForm action={saveActivityCosts} className="mt-3 space-y-2">
              <input type="hidden" name="supplier_id" value={x.id} />
              {acts.map((a) => {
                const c = costs.get(a.code);
                const stand = a.category === "stand" && !a.flat;
                return (
                  <div key={a.code} className="grid grid-cols-[1fr_110px] items-center gap-2 sm:grid-cols-[1fr_120px_150px]">
                    <input type="hidden" name="code" value={a.code} />
                    <span className="text-sm font-semibold">{a.emoji} {a.name}</span>
                    <label className="text-xs text-ink-500">{stand ? "Jusqu'à 20 pers." : a.category === "atelier" && !a.flat ? "Par enfant" : "Prix"}
                      <input name={`cost_${a.code}`} inputMode="decimal" defaultValue={c?.cost ?? ""} placeholder="DH" className="field h-11 w-full text-end" /></label>
                    {stand
                      ? <label className="col-start-2 text-xs text-ink-500 sm:col-start-auto">Par personne en plus<input name={`pp_${a.code}`} inputMode="decimal" defaultValue={c?.cost_per_person || ""} placeholder="DH" className="field h-11 w-full text-end" /></label>
                      : <span className="hidden sm:block" />}
                  </div>
                );
              })}
              <SubmitButton size="lg" className="w-full">Enregistrer les prix</SubmitButton>
            </ActionForm>
          </details>
        )}
      </CardBody>
    </Card>
  );
}

function Box({ label, v, cls }: { label: string; v: number; cls: string }) {
  return (
    <div className={`rounded-2xl px-3 py-3 ${cls}`}>
      <p className="text-xs font-semibold">{label}</p>
      <p className="font-display text-xl font-bold tabular-nums">{formatMAD(v)}</p>
    </div>
  );
}
