import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import type { Activity, EventActivity } from "@/lib/activities";
import { ActivityPicker } from "./picker";

export const metadata = { title: "Activités & stands" };

export default async function ActivitiesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requirePerm(["events.manage", "quotes.make", "finance.view"]);
  const supabase = await createClient();
  const [{ data: e }, { data: cat }, { data: mine }] = await Promise.all([
    supabase.from("events").select("id, name, event_date, guests").eq("id", id).maybeSingle(),
    supabase.from("activity_catalog").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("event_activities").select("*").eq("event_id", id),
  ]);
  if (!e) notFound();
  const initial = Object.fromEntries(((mine ?? []) as EventActivity[]).map((m) => [m.code, m.qty]));
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Activités & stands</h1>
        <p className="text-base text-ink-600">{e.name} · {formatDate(e.event_date)}</p>
      </div>
      <p className="rounded-2xl bg-teal-50 px-4 py-3 text-base font-semibold text-teal-700 ring-1 ring-teal-200">Touchez ce que vous voulez, puis « Enregistrer » en bas.</p>
      <ActivityPicker eventId={id} catalog={(cat ?? []) as Activity[]} initial={initial} guests={Number((e as { guests?: number }).guests ?? 0)}
        showPrices={s.can("finance.view") || s.can("quotes.make")} />
    </div>
  );
}
