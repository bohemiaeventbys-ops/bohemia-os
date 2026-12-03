import { Sparkles } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadEventExtras } from "@/lib/extras";
import { ExtrasEditor } from "./extras/extras-editor";

/** Extras de l'événement : ce qu'on ajoute en plus + notes. Enregistré tout seul. */
export async function ExtrasCard({ eventId, notes, s }: { eventId: string; notes: string | null; s: Session }) {
  const supabase = await createClient();
  const money = s.can("finance.view") || s.can("quotes.make");
  const canEdit = s.can("events.manage") || money;
  const rows = await loadEventExtras(supabase, eventId, money);
  if (!canEdit && rows.length === 0 && !notes) return null;
  return (
    <Card>
      <CardHeader icon={<Sparkles />} tone="plum" title="Extras" subtitle="Ce qu'on ajoute en plus, et les notes. Enregistré tout seul." />
      <CardBody>
        {canEdit ? <ExtrasEditor eventId={eventId} initial={rows} initialNotes={notes} showPrices={money} /> : (
          <div className="space-y-2">
            <ul className="space-y-1">{rows.map((r) => <li key={r.id}>• {r.qty !== 1 ? `${r.qty} × ` : ""}<b>{r.label}</b>{r.note ? ` (${r.note})` : ""}</li>)}</ul>
            {notes && <p className="whitespace-pre-line rounded-xl bg-sand-50 p-3">{notes}</p>}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
