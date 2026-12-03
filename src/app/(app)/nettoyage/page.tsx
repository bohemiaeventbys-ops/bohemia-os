import { Sparkles } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/dates";
import { cleanTestData } from "./actions";

export const metadata = { title: "Effacer les essais" };
export const dynamic = "force-dynamic";

const box = "flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 border-line bg-paper px-4 py-3 text-base font-semibold has-[:checked]:border-teal-500 has-[:checked]:bg-teal-50";

/** Repartir propre : garder les vrais événements, effacer tâches et essais. Propriétaire seule. */
export default async function CleanPage() {
  await requirePerm("finance.view");
  const admin = createAdminClient();
  const [{ data: events }, { count: nTasks }, { count: nAgenda }] = await Promise.all([
    admin.from("events").select("id, name, event_date, client_name").order("event_date"),
    admin.from("tasks").select("id", { count: "exact", head: true }),
    admin.from("agenda_entries").select("id", { count: "exact", head: true }),
  ]);
  const list = events ?? [];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-bold tracking-tight">Effacer les essais</h1>
      <ActionForm action={cleanTestData} className="space-y-5">
        <Card>
          <CardHeader icon={<Sparkles />} tone="teal" title="1. Cochez les événements à GARDER" subtitle={`${list.length} événement(s) en tout. Les autres seront effacés.`} />
          <CardBody className="space-y-2">
            {list.map((e) => (
              <label key={e.id} className={box}>
                <input type="checkbox" name="garder" value={e.id} className="h-6 w-6 accent-teal-600" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{e.name}</span>
                  <span className="block text-sm font-normal text-ink-500">{formatDate(e.event_date)}{e.client_name ? ` · ${e.client_name}` : ""}</span>
                </span>
              </label>
            ))}
            {list.length === 0 && <p className="text-ink-500">Aucun événement.</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={<Sparkles />} tone="rose" title="2. Que faut-il effacer ?" />
          <CardBody className="space-y-2">
            <label className={box}><input type="checkbox" name="evenements" value="1" defaultChecked className="h-6 w-6 accent-teal-600" />Les événements NON cochés</label>
            <label className={box}><input type="checkbox" name="taches" value="1" defaultChecked className="h-6 w-6 accent-teal-600" />Toutes les tâches ({nTasks ?? 0}) et les tâches qui se répètent</label>
            <label className={box}><input type="checkbox" name="agenda" value="1" defaultChecked className="h-6 w-6 accent-teal-600" />Tout l&apos;agenda ({nAgenda ?? 0})</label>
            <p className="px-1 text-sm text-ink-500">Les factures, achats, banque, clients, fournisseurs, stock et l&apos;équipe ne sont pas touchés.</p>
          </CardBody>
        </Card>

        <label className={`${box} border-clay-200 has-[:checked]:border-clay-500 has-[:checked]:bg-clay-50`}>
          <input type="checkbox" name="confirme" value="1" className="h-6 w-6 accent-clay-600" />Je confirme : c&apos;est définitif
        </label>
        <SubmitButton size="lg" variant="danger" className="w-full">Effacer</SubmitButton>
      </ActionForm>
    </div>
  );
}
