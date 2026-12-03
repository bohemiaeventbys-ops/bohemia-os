import Link from "next/link";
import { PartyPopper, Plus } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import { buttonClass } from "@/components/ui/button";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMAD } from "@/lib/format";
import { ACTIVITY_CATS, activityPrice, usesQty, type Activity, type EventActivity } from "@/lib/activities";

/** Activités & stands choisis pour l'événement (stands, ateliers créatifs, animations, gonflables) */
export async function ActivitiesCard({ eventId, s }: { eventId: string; s: Session }) {
  const supabase = await createClient();
  const [{ data: mine, error }, { data: cat }] = await Promise.all([
    supabase.from("event_activities").select("*").eq("event_id", eventId),
    supabase.from("activity_catalog").select("*"),
  ]);
  if (error) return null; // mise à jour pas encore installée
  const byCode = new Map(((cat ?? []) as Activity[]).map((a) => [a.code, a]));
  const rows = ((mine ?? []) as EventActivity[]).map((m) => ({ m, a: byCode.get(m.code) })).filter((r): r is { m: EventActivity; a: Activity } => !!r.a)
    .sort((x, y) => x.a.sort_order - y.a.sort_order);
  const money = s.can("finance.view") || s.can("quotes.make");
  const canEdit = s.can("events.manage") || money;
  const total = rows.reduce((t, r) => t + activityPrice(r.a, r.m.qty), 0);

  return (
    <Card>
      <CardHeader icon={<PartyPopper />} tone="rose" title="Activités & stands"
        subtitle={rows.length ? `${rows.length} choisi(s)${money && total ? ` · ${formatMAD(total)} (prix brochure)` : ""}` : "Stands, ateliers créatifs, animations, gonflables"}
        action={canEdit ? <Link href={`/evenements/${eventId}/activites`} className={buttonClass("primary", "md")}><Plus className="h-4 w-4" /> {rows.length ? "Modifier" : "Choisir"}</Link> : undefined} />
      {rows.length === 0 ? <Empty title="Rien de choisi pour l'instant." /> : (
        <ul className="grid gap-2 p-4 sm:grid-cols-2">
          {rows.map(({ m, a }) => {
            const c = ACTIVITY_CATS.find((x) => x.key === a.category);
            return (
              <li key={m.id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ring-1 ${c?.cls ?? ""}`}>
                <span className="text-2xl">{a.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold leading-tight">{a.name}</span>
                  <span className="block text-sm text-ink-600">{c?.label}{usesQty(a) ? ` · ${m.qty} ${c?.qtyLabel}` : ""}</span>
                </span>
                {money && <span className="shrink-0 text-sm font-bold tabular-nums">{formatMAD(activityPrice(a, m.qty))}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
