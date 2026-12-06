import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDayShort, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { saveBirthdaySale } from "./actions";

export const metadata = { title: "Ventes anniversaires" };

/** Total du devis (hors formule) + avance : activités au prix catalogue, le reste en setup / déco. */
export default async function BirthdaySales() {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const { data: evs } = await supabase.from("events").select("id, name, event_date, child_name, theme, status")
    .neq("status", "annule").gte("event_date", addDays(todayISO(), -90)).order("event_date");
  const list = (evs ?? []).filter((e) => e.child_name || /anniv/i.test(e.name as string));
  const ids = list.map((e) => e.id as string);
  const [{ data: quotes }, { data: pays }] = ids.length ? await Promise.all([
    supabase.from("quotes").select("event_id, total_mad, title").eq("status", "accepte").in("event_id", ids),
    supabase.from("payments").select("event_id, amount_mad").in("event_id", ids),
  ]) : [{ data: [] }, { data: [] }];
  const total = new Map<string, number>();
  for (const q of quotes ?? []) total.set(q.event_id as string, (total.get(q.event_id as string) ?? 0) + Number(q.total_mad));
  const paid = new Map<string, number>();
  for (const p of pays ?? []) paid.set(p.event_id as string, (paid.get(p.event_id as string) ?? 0) + Number(p.amount_mad));

  return (
    <>
      <PageHeader title="🎂 Ventes anniversaires" subtitle="Tapez le total et l'avance. Les activités sont comptées au prix catalogue, le reste va en setup / déco." />
      <Card>
        <ul className="divide-y-2 divide-line">
          {list.map((e) => {
            const t = total.get(e.id as string);
            return (
              <li key={e.id as string} className={`space-y-2 px-4 py-4 ${t ? "bg-sage-50" : ""}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <Link href={`/evenements/${e.id}`} className="text-lg font-bold underline-offset-4 hover:underline">{e.name as string}</Link>
                  <span className="text-sm text-ink-500">{formatDayShort(e.event_date as string)}{e.child_name ? ` · ${e.child_name}` : ""}</span>
                  {t ? <span className="rounded-full bg-sage-200 px-3 py-0.5 text-sm font-bold text-sage-800">✓ {formatMAD(t)} · avance {formatMAD(paid.get(e.id as string) ?? 0)}</span> : null}
                </div>
                <ActionForm action={saveBirthdaySale} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="event_id" value={e.id as string} />
                  <label className="text-sm font-bold">Total<input name="total" inputMode="decimal" required defaultValue={t ?? ""} className="field mt-1 h-12 w-36 text-lg font-bold" /></label>
                  <label className="text-sm font-bold">Avance<input name="advance" inputMode="decimal" defaultValue={paid.get(e.id as string) || ""} className="field mt-1 h-12 w-32 text-lg" /></label>
                  <SubmitButton size="lg">OK</SubmitButton>
                </ActionForm>
              </li>
            );
          })}
          {!list.length && <li className="px-4 py-6 text-ink-400">Aucun anniversaire.</li>}
        </ul>
      </Card>
    </>
  );
}
