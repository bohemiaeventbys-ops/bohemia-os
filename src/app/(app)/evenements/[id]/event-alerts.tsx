import { AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

/** « À faire avant l'événement » : les alertes du jour (les mêmes que celles envoyées chaque matin). */
export async function EventAlerts({ eventId }: { eventId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_alerts_for", { p_event: eventId });
  const list = (error ? [] : (data ?? [])) as { code: string; title: string; anchor: string }[];
  if (!list.length) return null;
  return (
    <div className="mt-4 rounded-2xl bg-clay-50 p-3 ring-1 ring-clay-200">
      <p className="mb-2 flex items-center gap-2 font-bold text-clay-700"><AlertTriangle className="h-5 w-5" /> À régler avant l&apos;événement</p>
      <ul className="flex flex-wrap gap-2">
        {list.map((a) => (
          <li key={a.code}>
            <a href={`#${a.anchor}`} className="inline-flex min-h-10 items-center rounded-full bg-paper px-3 py-1.5 text-sm font-semibold text-clay-700 ring-1 ring-clay-200 hover:bg-clay-100">{a.title}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}
