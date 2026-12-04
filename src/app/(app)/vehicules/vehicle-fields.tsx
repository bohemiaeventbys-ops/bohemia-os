import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { Vehicle } from "@/lib/vehicles";

/** Champs de la fiche véhicule (création et modification). */
export function VehicleFields({ v, drivers }: { v?: Vehicle; drivers: { id: string; first_name: string; last_name: string }[] }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Véhicule"><Input name="name" required defaultValue={v?.name ?? ""} placeholder="Ex. Renault Master" /></Field>
        <Field label="Immatriculation"><Input name="plate" defaultValue={v?.plate ?? ""} placeholder="12345-A-6" className="uppercase" /></Field>
        <Field label="Chauffeur"><Select name="driver_id" defaultValue={v?.driver_id ?? ""}><option value="">—</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.first_name} {d.last_name}</option>)}</Select></Field>
        <Field label="Kilométrage actuel"><Input name="km" inputMode="numeric" defaultValue={v?.km ?? ""} placeholder="km" /></Field>
      </div>
      <div className="grid gap-4 rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-100 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="📄 Assurance valable jusqu'au"><Input type="date" name="insurance_until" defaultValue={v?.insurance_until ?? ""} /></Field>
        <Field label="🔧 Dernière visite technique"><Input type="date" name="tech_visit_last" defaultValue={v?.tech_visit_last ?? ""} /></Field>
        <Field label="🔧 Prochaine visite technique"><Input type="date" name="tech_visit_next" defaultValue={v?.tech_visit_next ?? ""} /></Field>
        <Field label="🛢️ Dernière vidange (date)"><Input type="date" name="oil_last" defaultValue={v?.oil_last ?? ""} /></Field>
        <Field label="🛢️ Dernière vidange (km)"><Input name="oil_last_km" inputMode="numeric" defaultValue={v?.oil_last_km ?? ""} /></Field>
        <Field label="🛢️ Prochaine vidange (date)"><Input type="date" name="oil_next" defaultValue={v?.oil_next ?? ""} /></Field>
        <Field label="🛢️ Prochaine vidange (km)"><Input name="oil_next_km" inputMode="numeric" defaultValue={v?.oil_next_km ?? ""} /></Field>
        <Field label="Année"><Input name="year" inputMode="numeric" defaultValue={v?.year ?? ""} /></Field>
      </div>
      <Field label="Notes"><Textarea name="notes" rows={2} defaultValue={v?.notes ?? ""} /></Field>
    </div>
  );
}
