import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadEmployees, loadSchedules } from "@/lib/queries";
import { addDays, formatDate, todayISO } from "@/lib/dates";
import { fullName } from "@/lib/format";
import type { ScheduleOverride } from "@/lib/types";
import { WEEKDAYS } from "@/lib/labels";
import type { WorkSchedule } from "@/lib/types";
import { deleteOverride, deleteSchedule, saveOverride, saveSchedule } from "../actions";

export default async function SchedulesSettings() {
  await requirePerm("settings.manage");
  const supabase = await createClient();
  const today = todayISO();
  const [schedules, employees, { data: ov }] = await Promise.all([
    loadSchedules(supabase), loadEmployees(supabase),
    supabase.from("schedule_overrides").select("*").gte("work_date", addDays(today, -7)).order("work_date"),
  ]);
  const overrides = (ov ?? []) as ScheduleOverride[];
  const names = new Map(employees.map((e) => [e.id, fullName(e)]));
  return (
    <div className="space-y-6">
      <Card className="border-rose-200">
        <CardHeader title="📅 Jours spéciaux" subtitle="Un jour offert, ou une heure de début différente, pour tout le monde ou pour une personne. Remplace l'horaire habituel ce jour-là." />
        {overrides.length > 0 && (
          <ul className="divide-y divide-line border-y border-line">
            {overrides.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <b className="w-28">{formatDate(o.work_date)}</b>
                <span className="flex-1">{o.employee_id ? names.get(o.employee_id) ?? "—" : "Tout le monde"} · {o.start_t ? `${o.start_t.slice(0, 5)} – ${o.end_t?.slice(0, 5)}` : <Badge tone="sage">Repos</Badge>}{o.reason ? <span className="text-ink-400"> · {o.reason}</span> : null}</span>
                <ActionForm action={deleteOverride}><input type="hidden" name="id" value={o.id} /><SubmitButton size="sm" variant="ghost">Retirer</SubmitButton></ActionForm>
              </li>
            ))}
          </ul>
        )}
        <CardBody>
          <ActionForm action={saveOverride} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.3fr_auto_1fr_1fr] lg:items-end">
            <Field label="Date"><Input type="date" name="work_date" defaultValue={today} required /></Field>
            <Field label="Pour"><Select name="employee_id" defaultValue=""><option value="">Tout le monde</option>{employees.filter((e) => e.status === "actif").map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}</Select></Field>
            <label className="flex h-11 items-center gap-2 rounded-xl border-2 border-sage-500 bg-sage-50 px-3 text-sm font-semibold text-sage-700"><input type="checkbox" name="repos" className="h-5 w-5" /> Repos</label>
            <Field label="Début"><Input type="time" name="start_t" defaultValue="09:00" /></Field>
            <Field label="Fin"><Input type="time" name="end_t" defaultValue="18:00" /></Field>
            <Field label="Motif (facultatif)" className="sm:col-span-2 lg:col-span-4"><Input name="reason" placeholder="Ex. week-end travaillé" /></Field>
            <SubmitButton>Enregistrer</SubmitButton>
          </ActionForm>
        </CardBody>
      </Card>
      <p className="max-w-3xl text-sm text-ink-500">L&apos;heure d&apos;arrivée est comparée à l&apos;horaire de l&apos;employé. Au-delà de la tolérance, le pointage est marqué « En retard ». Au départ, les heures au-delà de la durée prévue sont comptées en heures supplémentaires.</p>
      {schedules.map((s) => (
        <Card key={s.id}>
          <CardHeader title={<span className="flex items-center gap-2">{s.name}{s.is_default && <Badge tone="sage">Par défaut</Badge>}</span>} />
          <CardBody>
            <ScheduleForm s={s} />
            {!s.is_default && (
              <ActionForm action={deleteSchedule} className="mt-3"><input type="hidden" name="id" value={s.id} /><SubmitButton size="sm" variant="danger">Supprimer</SubmitButton></ActionForm>
            )}
          </CardBody>
        </Card>
      ))}
      <Card><CardHeader title="Nouvel horaire" /><CardBody><ScheduleForm /></CardBody></Card>
    </div>
  );
}

function ScheduleForm({ s }: { s?: WorkSchedule }) {
  return (
    <ActionForm action={saveSchedule} className="space-y-4">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Nom" className="md:col-span-2"><Input name="name" defaultValue={s?.name} required /></Field>
        <Field label="Tolérance de retard (minutes)"><Input type="number" name="grace_minutes" min={0} max={120} defaultValue={s?.grace_minutes ?? 10} /></Field>
      </div>
      <div className="grid grid-cols-7 gap-2">
        {WEEKDAYS.map((w, i) => {
          const d = s?.days?.[String(i + 1)];
          return (
            <div key={w} className="rounded-xl border border-line bg-sand-50 p-2.5">
              <label className="mb-2 flex items-center gap-1.5 text-xs font-medium"><input type="checkbox" name={`on_${i + 1}`} defaultChecked={!!d || (!s && i < 5)} className="accent-ink" />{w}</label>
              <Input type="time" name={`start_${i + 1}`} defaultValue={d?.start ?? "09:00"} className="mb-1.5 h-8 px-2 py-0 text-xs" />
              <Input type="time" name={`end_${i + 1}`} defaultValue={d?.end ?? "18:00"} className="h-8 px-2 py-0 text-xs" />
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_default" defaultChecked={s?.is_default} className="h-4 w-4 accent-ink" /> Horaire par défaut</label>
        <SubmitButton size="sm">{s ? "Enregistrer" : "Créer l'horaire"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
