/** Extras d'un événement : lignes libres (+ prix à part, propriétaire et devis seulement) */
export interface ExtraRow { id?: string; label: string; qty: number; note: string | null; price: number | null }

export async function loadEventExtras(supabase: { from: (t: string) => any }, eventId: string, withPrices: boolean): Promise<ExtraRow[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [{ data, error }, { data: pr }] = await Promise.all([
    supabase.from("event_extras").select("id, label, qty, note, sort_order").eq("event_id", eventId).order("sort_order"),
    withPrices ? supabase.from("event_extra_prices").select("extra_id, unit_price").eq("event_id", eventId) : Promise.resolve({ data: [] }),
  ]);
  if (error) return [];
  const price = new Map(((pr ?? []) as { extra_id: string; unit_price: number | null }[]).map((p) => [p.extra_id, p.unit_price]));
  return ((data ?? []) as { id: string; label: string; qty: number; note: string | null }[]).map((x) => ({
    id: x.id, label: x.label, qty: Number(x.qty), note: x.note, price: price.has(x.id) && price.get(x.id) != null ? Number(price.get(x.id)) : null,
  }));
}
