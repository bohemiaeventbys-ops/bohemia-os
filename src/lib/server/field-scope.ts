import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Session } from "@/lib/auth";
import { addDays, todayISO } from "@/lib/dates";

const NONE = "00000000-0000-0000-0000-000000000000";
const ACTIVE = "(annule,prospect,devis_envoye,cloture)";

/** Dossiers que cette personne peut emporter sur le terrain : ceux où elle est affectée (équipe ou rôle).
 *  Le dépôt et la direction : tous les événements des 14 prochains jours. */
export async function fieldEventIds(supabase: SupabaseClient, s: Session, onlyIds?: string[]) {
  const seesAll = s.can("stock.move") || s.can("stock.manage") || s.can("events.manage");
  let q = supabase.from("events").select("id").gte("event_date", addDays(todayISO(), -1)).lte("event_date", addDays(todayISO(), 14)).not("status", "in", ACTIVE);
  if (!seesAll) {
    const [{ data: a }, { data: b }] = await Promise.all([
      supabase.from("event_team").select("event_id").eq("employee_id", s.employee.id),
      supabase.from("event_assignments").select("event_id").eq("employee_id", s.employee.id),
    ]);
    const ids = Array.from(new Set([...(a ?? []), ...(b ?? [])].map((x) => x.event_id as string)));
    q = q.in("id", ids.length ? ids : [NONE]);
  }
  if (onlyIds) q = q.in("id", onlyIds.length ? onlyIds : [NONE]);
  const { data } = await q;
  return (data ?? []).map((e) => e.id as string);
}

/** Devis emportés hors connexion : seulement pour les commerciales habilitées et la propriétaire. */
export const canFieldDocs = (s: Session) => s.can("quotes.make") || s.can("finance.view");
