import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, startOfWeek, todayISO } from "./dates";

/**
 * Ce que la direction doit suivre, en listes d'événements (mêmes données que les fiches) :
 * événements proches, design en attente du client, préparations en retard, conflits de matériel, soldes à relancer.
 */
export async function attenteIds(supabase: SupabaseClient, fin: boolean) {
  const today = todayISO();
  const in30 = addDays(today, 30);
  const [{ data: soon }, { data: proofs }, { data: lateTasks }, { data: lines }, { data: conflicts }] = await Promise.all([
    supabase.from("events").select("id, event_date").gte("event_date", today).lte("event_date", addDays(today, 7)).not("status", "in", "(annule,prospect,devis_envoye)"),
    supabase.from("design_proofs").select("event_id, events!inner(event_date, status)").eq("status", "a_valider").gte("events.event_date", today).neq("events.status", "annule"),
    supabase.from("tasks").select("event_id, events!inner(event_date, status)").lt("due_date", today).not("status", "in", "(valide,termine)").not("event_id", "is", null).gte("events.event_date", today).neq("events.status", "annule"),
    supabase.from("event_items").select("event_id, status, events!inner(event_date, status)").eq("status", "reserve").gte("events.event_date", today).lte("events.event_date", addDays(today, 1)).neq("events.status", "annule"),
    supabase.rpc("stock_conflicts", { p_from: today, p_to: in30 }),
  ]);
  const uniq = (rows: unknown[] | null) => [...new Set(((rows ?? []) as { event_id: string | null }[]).map((r) => r.event_id).filter(Boolean) as string[])];
  const conf = (conflicts ?? []) as { event_id: string }[];
  let firstConflict: string | null = null;
  if (conf.length) {
    const { data: d } = await supabase.from("events").select("event_date").in("id", uniq(conf)).order("event_date").limit(1);
    firstConflict = (d?.[0]?.event_date as string | undefined) ?? null;
  }
  let soldes: string[] = [];
  if (fin) {
    const [{ data: q }, { data: p }] = await Promise.all([
      supabase.from("quotes").select("event_id, total_mad, events!inner(event_date, status)").eq("status", "accepte").lte("events.event_date", addDays(today, 7)).gte("events.event_date", addDays(today, -120)).neq("events.status", "annule"),
      supabase.from("payments").select("event_id, amount_mad").not("event_id", "is", null).gte("paid_on", addDays(today, -400)),
    ]);
    const due = new Map<string, number>();
    for (const r of q ?? []) due.set(r.event_id as string, (due.get(r.event_id as string) ?? 0) + Number(r.total_mad));
    for (const r of p ?? []) if (due.has(r.event_id as string)) due.set(r.event_id as string, due.get(r.event_id as string)! - Number(r.amount_mad));
    soldes = [...due].filter(([, v]) => v > 1).map(([k]) => k);
  }
  return {
    proches: (soon ?? []).map((e) => e.id as string),
    design: uniq(proofs),
    retard: [...new Set([...uniq(lateTasks), ...uniq(lines)])],
    conflits: uniq(conf),
    conflitWeek: firstConflict ? startOfWeek(firstConflict) : null,
    soldes,
  };
}
