/** Activités & stands (prix brochure Bohemia Birthdays) */
export type ActivityCat = "animation" | "gonflable" | "stand" | "atelier";
export interface Activity {
  code: string; category: ActivityCat; name: string; emoji: string | null;
  price: number | null; per_person: number; flat: boolean; from_price: boolean; sort_order: number; is_active: boolean;
}
export interface EventActivity { id: string; event_id: string; code: string; qty: number; note: string | null }

export const ACTIVITY_CATS: { key: ActivityCat; label: string; emoji: string; cls: string; qtyLabel?: string }[] = [
  { key: "stand", label: "Stands", emoji: "🍿", cls: "bg-clay-50 ring-clay-200", qtyLabel: "personnes" },
  { key: "atelier", label: "Ateliers créatifs", emoji: "🎨", cls: "bg-plum-50 ring-plum-200", qtyLabel: "enfants" },
  { key: "animation", label: "Animations", emoji: "🎩", cls: "bg-teal-50 ring-teal-200" },
  { key: "gonflable", label: "Gonflables et jeux", emoji: "🏰", cls: "bg-rose-50 ring-rose-200" },
];

/** Combien on compte : personnes pour un stand, enfants pour un atelier (sauf forfait), sinon 1 */
export function usesQty(a: Activity) {
  return a.category === "stand" || (a.category === "atelier" && !a.flat);
}

/** Prix brochure : stand = prix jusqu'à 20 pers. + supplément par personne ; atelier = prix × enfants */
export function activityPrice(a: Activity, qty: number): number {
  const p = Number(a.price ?? 0);
  if (a.flat) return p;
  if (a.category === "atelier") return p * qty;
  if (a.category === "stand") return p + Math.max(0, qty - 20) * Number(a.per_person);
  return p;
}

/** Les activités choisies pour un événement, dans l'ordre, avec leur fiche (pour récap et fiche technique) */
export async function loadEventActivities(supabase: { from: (t: string) => any }, eventId: string): Promise<{ a: Activity; qty: number }[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [{ data: mine, error }, { data: cat }] = await Promise.all([
    supabase.from("event_activities").select("code, qty").eq("event_id", eventId),
    supabase.from("activity_catalog").select("*"),
  ]);
  if (error) return [];
  const byCode = new Map(((cat ?? []) as Activity[]).map((a) => [a.code, a]));
  return ((mine ?? []) as { code: string; qty: number }[]).flatMap((m) => { const a = byCode.get(m.code); return a ? [{ a, qty: m.qty }] : []; })
    .sort((x, y) => x.a.sort_order - y.a.sort_order);
}
