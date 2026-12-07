import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { dueState, listVehicleDocs, LOG_KINDS, signVehicleFiles, VDOC_KINDS, type Vehicle, type VehicleLog } from "@/lib/vehicles";
import { addVehicleLog, deleteVehicleLog, removeVehicleDoc, saveVehicle, uploadVehicleDocs } from "../actions";
import { VehicleFields } from "../vehicle-fields";

export const metadata = { title: "Véhicule" };
const TONE = { late: "bg-clay-100 text-clay-700 ring-clay-300", soon: "bg-ochre-100 text-ochre-700 ring-ochre-300", ok: "bg-sage-100 text-sage-700 ring-sage-300", none: "bg-sand-100 text-ink-500 ring-line" };

export default async function VehiclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ type?: string }> }) {
  const s = await requirePerm(["vehicles.manage", "finance.view"]);
  const { id } = await params;
  const { type } = await searchParams;
  const fin = s.can("finance.view");
  const supabase = await createClient();
  const { data: v } = await supabase.from("vehicles").select("*").eq("id", id).maybeSingle<Vehicle>();
  if (!v) notFound();
  const [{ data: logData }, { data: emps }, docs, { data: tripData }] = await Promise.all([
    supabase.from("vehicle_logs").select("*").eq("vehicle_id", id).order("log_date", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name"),
    listVehicleDocs(id),
    supabase.from("vehicle_trips").select("*").eq("vehicle_id", id).order("out_at", { ascending: false }).limit(30),
  ]);
  const trips = (tripData ?? []) as { id: string; employee_id: string; out_at: string; out_km: number | null; out_fuel: string | null; out_photos: string[]; in_at: string | null; in_km: number | null; in_fuel: string | null; in_photos: string[]; in_lat: number | null; in_lng: number | null; problem: string | null; km_gap: number | null }[];
  const tripFiles = await signVehicleFiles(trips.flatMap((t) => [...t.out_photos, ...t.in_photos]));
  const empName = new Map((emps ?? []).map((e) => [e.id as string, e.first_name as string]));
  const allLogs = (logData ?? []) as VehicleLog[];
  const logs = type && type in LOG_KINDS ? allLogs.filter((l) => l.kind === type) : allLogs;
  const { data: amt } = fin && allLogs.length ? await supabase.from("vehicle_log_amounts").select("*").in("log_id", allLogs.map((l) => l.id)) : { data: [] };
  const amounts = new Map((amt ?? []).map((a) => [a.log_id as string, Number(a.amount_mad)]));
  const files = await signVehicleFiles(logs.map((l) => l.file_path).filter(Boolean) as string[]);
  const today = todayISO();
  const month = today.slice(0, 7);
  const gasMonth = allLogs.filter((l) => l.kind === "gasoil" && l.log_date.startsWith(month));
  const gasTotal = gasMonth.reduce((a, l) => a + (amounts.get(l.id) ?? 0), 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow={<Link href="/vehicules" className="hover:underline">Véhicules</Link>} title={`🚚 ${v.name}`} subtitle={[v.plate, v.km ? `${v.km.toLocaleString("fr-FR")} km` : null].filter(Boolean).join(" · ")} />

      <div className="grid gap-3 sm:grid-cols-3">
        {([["📄 Assurance", v.insurance_until], ["🔧 Visite technique", v.tech_visit_next], ["🛢️ Vidange", v.oil_next]] as const).map(([l, d]) => {
          const st = dueState(d, today);
          return <div key={l} className={`rounded-2xl p-4 ring-2 ${TONE[st]}`}><p className="text-sm font-bold">{l}</p><p className="text-lg font-bold">{d ? formatDate(d) : "À renseigner"}</p><p className="text-xs">{st === "late" ? "Dépassée !" : st === "soon" ? "Bientôt" : st === "ok" ? "OK" : ""}{l.includes("Vidange") && v.oil_next_km ? ` · ou à ${v.oil_next_km.toLocaleString("fr-FR")} km` : ""}</p></div>;
        })}
      </div>

      {/* Prises et dépôts */}
      <Card>
        <div id="trajets" className="scroll-mt-24" />
        <CardHeader title="🔑 Prises et dépôts" tone="teal" subtitle="Heure, kilométrage, carburant, photos et endroit du dépôt. Les chauffeurs utilisent « Véhicule » dans leur menu." />
        {trips.length === 0 ? <Empty title="Aucun trajet pour l'instant." /> : (
          <ul className="divide-y divide-line">
            {trips.map((t) => (
              <li key={t.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{empName.get(t.employee_id) ?? "—"}</b>
                  <span className="text-sm text-ink-600">🔑 {formatDateTime(t.out_at)}{t.out_km ? ` · ${t.out_km} km` : ""}{t.out_fuel ? ` · ${t.out_fuel}` : ""}</span>
                  {t.in_at ? <span className="text-sm text-ink-600">→ 🅿️ {formatDateTime(t.in_at)}{t.in_km ? ` · ${t.in_km} km` : ""}{t.in_fuel ? ` · ${t.in_fuel}` : ""}{t.in_km && t.out_km ? ` · ${t.in_km - t.out_km} km parcourus` : ""}</span>
                    : <span className="rounded-full bg-ochre-100 px-3 py-1 text-xs font-bold text-ochre-700">Pas encore déposé</span>}
                  {t.in_lat && t.in_lng && <a href={`https://maps.google.com/?q=${t.in_lat},${t.in_lng}`} target="_blank" rel="noreferrer" className="rounded-lg bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700">📍 Où il est garé</a>}
                </div>
                {t.km_gap ? <p className="rounded-lg bg-clay-100 px-3 py-1.5 text-sm font-bold text-clay-700">⚠️ {t.km_gap} km non déclarés depuis le dépôt précédent</p> : null}
                {t.problem && <p className="rounded-lg bg-clay-100 px-3 py-1.5 text-sm font-bold text-clay-700">⚠️ {t.problem}</p>}
                <div className="flex gap-2 overflow-x-auto">
                  {[...t.out_photos, ...t.in_photos].map((p) => tripFiles.get(p) ? (
                    <a key={p} href={tripFiles.get(p)} target="_blank" rel="noreferrer" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img loading="lazy" decoding="async" src={tripFiles.get(p)} alt="" className={`h-20 w-20 rounded-lg object-cover ring-2 ${t.in_photos.includes(p) ? "ring-rose-300" : "ring-teal-300"}`} />
                    </a>
                  ) : null)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Ajouter à l'historique */}
      <Card className="ring-2 ring-teal-200">
        <CardHeader title="＋ Ajouter : gasoil, vidange, réparation…" tone="teal" subtitle="Avec la photo de la facture ou du ticket (vous pouvez aussi la coller)." />
        <ActionForm action={addVehicleLog} resetOnSuccess className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
          <input type="hidden" name="id" value={id} />
          <Field label="Quoi ?"><Select name="kind" defaultValue="gasoil">{Object.entries(LOG_KINDS).map(([k, x]) => <option key={k} value={k}>{x.emoji} {x.label}</option>)}</Select></Field>
          <Field label="Date"><Input type="date" name="log_date" defaultValue={today} /></Field>
          <Field label="Kilométrage"><Input name="km" inputMode="numeric" placeholder="km au compteur" /></Field>
          {fin && <Field label="Montant (DH)"><Input name="amount" inputMode="decimal" placeholder="Ex. 500" className="font-bold" /></Field>}
          <Field label="Litres (gasoil)"><Input name="liters" inputMode="decimal" /></Field>
          <Field label="Détail"><Input name="description" placeholder="Ex. recharge carte Afriquia, plaquettes de frein…" /></Field>
          <label className="sm:col-span-2 lg:col-span-3"><span className="label">Facture / ticket (photo ou PDF)</span><input type="file" name="file" accept="image/*,application/pdf" className="block text-sm" /></label>
          <SubmitButton size="lg" className="sm:col-span-2 lg:col-span-3">Ajouter</SubmitButton>
        </ActionForm>
      </Card>

      {/* Historique */}
      <Card>
        <CardHeader title="Historique" subtitle={fin && gasMonth.length ? `Gasoil ce mois-ci : ${gasMonth.length} recharge(s) · ${formatMAD(gasTotal)}` : "Gasoil, vidanges, visites, réparations"} />
        <div className="flex flex-wrap gap-2 px-5 pb-3 text-sm">
          <Link href={`/vehicules/${id}`} className={`rounded-full px-3 py-1.5 font-bold ring-1 ${!type ? "bg-ink text-ivory ring-ink" : "ring-line"}`}>Tout</Link>
          {Object.entries(LOG_KINDS).map(([k, x]) => <Link key={k} href={`/vehicules/${id}?type=${k}`} className={`rounded-full px-3 py-1.5 font-bold ring-1 ${type === k ? "bg-ink text-ivory ring-ink" : "ring-line"}`}>{x.emoji} {x.label}</Link>)}
        </div>
        {logs.length === 0 ? <Empty title="Rien pour l'instant." /> : (
          <ul className="divide-y divide-line">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="text-2xl">{LOG_KINDS[l.kind]?.emoji ?? "📌"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{LOG_KINDS[l.kind]?.label ?? l.kind}{l.description ? ` · ${l.description}` : ""}</span>
                  <span className="block text-sm text-ink-500">{formatDate(l.log_date)}{l.km ? ` · ${l.km.toLocaleString("fr-FR")} km` : ""}{l.liters ? ` · ${Number(l.liters)} L` : ""}</span>
                </span>
                {fin && amounts.has(l.id) && <b className="tabular-nums">{formatMAD(amounts.get(l.id)!)}</b>}
                {l.file_path && files.get(l.file_path) && <a href={files.get(l.file_path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-3 py-2 text-sm font-bold text-teal-700"><FileText className="h-4 w-4" /> Facture</a>}
                <ActionForm action={deleteVehicleLog}><input type="hidden" name="log_id" value={l.id} /><button className="rounded-lg bg-clay-100 p-2 text-clay-700" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button></ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Documents */}
      <Card>
        <CardHeader title="📂 Documents" tone="plum" subtitle="Carte grise, assurance, visite technique, autorisations… (photo, PDF, ou collez une image)" />
        <div className="grid gap-2 px-5 pb-4 sm:grid-cols-2">
          {Object.entries(VDOC_KINDS).map(([k, label]) => {
            const list = docs.filter((d) => d.kind === k);
            return (
              <div key={k} className={`rounded-xl p-3 ring-2 ${list.length ? "bg-sage-50 ring-sage-200" : "bg-ivory ring-line"}`}>
                <p className="font-bold">{list.length ? "✅" : "⬜"} {label}</p>
                {list.map((d) => (
                  <div key={d.name} className="mt-1 flex items-center justify-between gap-2">
                    <a href={d.url ?? "#"} target="_blank" rel="noreferrer" className="text-sm font-semibold text-plum-700 underline">Ouvrir ({formatDate(d.date)})</a>
                    <ActionForm action={removeVehicleDoc}><input type="hidden" name="id" value={id} /><input type="hidden" name="path" value={d.path} /><button className="rounded-lg p-1.5 text-clay-700" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button></ActionForm>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <ActionForm action={uploadVehicleDocs} resetOnSuccess className="flex flex-wrap items-end gap-2 border-t border-line px-5 py-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Quel document ?"><Select name="kind" defaultValue="carte_grise">{Object.entries(VDOC_KINDS).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</Select></Field>
          <label className="text-sm"><span className="label">Photo ou PDF (plusieurs possibles)</span><input type="file" name="file" multiple accept="image/*,application/pdf" required className="block text-sm" /></label>
          <SubmitButton size="lg">Ajouter</SubmitButton>
        </ActionForm>
      </Card>

      {/* Fiche */}
      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 font-bold text-ink-600">✏️ Modifier la fiche du véhicule (dates, chauffeur, kilométrage)</summary>
          <ActionForm action={saveVehicle} className="space-y-4 border-t border-line p-5">
            <input type="hidden" name="id" value={id} />
            <VehicleFields v={v} drivers={(emps ?? []) as { id: string; first_name: string; last_name: string }[]} />
            <SubmitButton size="lg">Enregistrer</SubmitButton>
          </ActionForm>
        </details>
      </Card>
    </div>
  );
}
