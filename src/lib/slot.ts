import { addDays, toLocalISODate } from "./dates";

type SlotEvent = { event_date: string; load_at?: string | null; delivery_at?: string | null; teardown_at?: string | null; retour_meme_soir?: boolean | null };

/** Créneau d'occupation du matériel : du chargement (ou de la veille) au démontage (ou au lendemain ; le jour même si retour le soir même). */
export function eventSlot(e: SlotEvent) {
  const starts = [e.load_at, e.delivery_at].filter(Boolean).map((d) => toLocalISODate(d!));
  return {
    from: starts.length ? starts.sort()[0] : addDays(e.event_date, -1),
    to: e.teardown_at ? toLocalISODate(e.teardown_at) : e.retour_meme_soir ? e.event_date : addDays(e.event_date, 1),
  };
}

/** Même règle que events_overlap() en base : un retour le soir même libère le matériel pour l'événement du lendemain. */
export function slotsOverlap(a: SlotEvent, b: SlotEvent) {
  const x = eventSlot(a), y = eventSlot(b);
  if (!(x.from <= y.to && x.to >= y.from)) return false;
  if (a.retour_meme_soir && x.to === y.from && a.event_date < b.event_date) return false;
  if (b.retour_meme_soir && y.to === x.from && b.event_date < a.event_date) return false;
  return true;
}
