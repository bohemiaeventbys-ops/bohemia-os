import Link from "next/link";
import { Truck } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/dates";
import { dueState, type Vehicle } from "@/lib/vehicles";
import { saveVehicle } from "./actions";
import { VehicleFields } from "./vehicle-fields";

export const metadata = { title: "Véhicules" };

const TONE = { late: "bg-clay-100 text-clay-700 ring-clay-300", soon: "bg-ochre-100 text-ochre-700 ring-ochre-300", ok: "bg-sage-100 text-sage-700 ring-sage-300", none: "bg-sand-100 text-ink-500 ring-line" };

export default async function VehiclesPage() {
  await requirePerm(["vehicles.manage", "finance.view"]);
  const supabase = await createClient();
  const [{ data }, { data: emps }] = await Promise.all([
    supabase.from("vehicles").select("*").eq("is_active", true).order("name"),
    supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name"),
  ]);
  const list = (data ?? []) as Vehicle[];
  const people = new Map((emps ?? []).map((e) => [e.id as string, `${e.first_name}`]));
  const today = todayISO();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Véhicules" subtitle="Carte grise, assurance, visite technique, vidange, réparations et gasoil Afriquia." />
      {list.length === 0 ? <Empty icon={<Truck className="h-8 w-8" />} title="Aucun véhicule pour l'instant." /> : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((v) => (
            <Link key={v.id} href={`/vehicules/${v.id}`} className="card block space-y-3 p-5 hover:ring-2 hover:ring-teal-200">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-teal-100 text-2xl">🚚</span>
                <div className="min-w-0"><p className="text-lg font-bold">{v.name}</p><p className="text-sm text-ink-500">{[v.plate, v.driver_id ? people.get(v.driver_id) : null, v.km ? `${v.km.toLocaleString("fr-FR")} km` : null].filter(Boolean).join(" · ")}</p></div>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                {([["Assurance", v.insurance_until], ["Visite", v.tech_visit_next], ["Vidange", v.oil_next]] as const).map(([l, d]) => (
                  <span key={l} className={`rounded-full px-3 py-1 ring-1 ${TONE[dueState(d, today)]}`}>{l} : {d ? formatDate(d) : "à renseigner"}</span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
      <Card>
        <details open={list.length === 0}>
          <summary className="cursor-pointer px-5 py-4 text-lg font-bold text-teal-700">＋ Ajouter un véhicule</summary>
          <ActionForm action={saveVehicle} className="space-y-4 border-t border-line p-5">
            <VehicleFields drivers={(emps ?? []) as { id: string; first_name: string; last_name: string }[]} />
            <SubmitButton size="lg">Créer le véhicule</SubmitButton>
          </ActionForm>
        </details>
      </Card>
    </div>
  );
}
