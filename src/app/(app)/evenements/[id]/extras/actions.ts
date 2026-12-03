"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ExtraRow } from "@/lib/extras";

/** Remplace les extras d'un événement (lignes + notes). Les prix ne sont enregistrés que pour la propriétaire et les devis. */
export async function saveEventExtras(eventId: string, rows: ExtraRow[], notes?: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await requireSession();
  if (!(s.can("events.manage") || s.can("quotes.make") || s.can("finance.view"))) return { ok: false, error: "Action non autorisée pour votre profil." };
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { ok: false, error: "Événement introuvable." };
  const money = s.can("finance.view") || s.can("quotes.make");
  const supabase = await createClient();
  const clean = rows.map((r) => ({ ...r, label: (r.label ?? "").trim().slice(0, 200) })).filter((r) => r.label);
  if (notes !== undefined) {
    const { error } = await supabase.from("events").update({ extras_notes: notes?.trim() || null }).eq("id", eventId);
    if (error) return { ok: false, error: error.message };
  }
  // On garde les anciens prix si la personne ne voit pas les prix
  const { error: e1 } = await supabase.from("event_extras").delete().eq("event_id", eventId);
  if (e1) return { ok: false, error: e1.message };
  if (clean.length) {
    const { data, error } = await supabase.from("event_extras").insert(clean.map((r, i) => ({
      event_id: eventId, label: r.label, qty: Number.isFinite(r.qty) && r.qty > 0 ? r.qty : 1, note: r.note?.trim() || null, sort_order: i,
    }))).select("id, sort_order");
    if (error) return { ok: false, error: error.message };
    if (money) {
      const prices = (data ?? []).flatMap((d) => { const r = clean[d.sort_order as number]; return r && r.price != null && Number.isFinite(r.price) ? [{ extra_id: d.id as string, event_id: eventId, unit_price: Math.max(0, r.price) }] : []; });
      if (prices.length) await supabase.from("event_extra_prices").insert(prices);
    }
  }
  revalidatePath(`/evenements/${eventId}`);
  revalidatePath(`/evenements/${eventId}/recap`);
  revalidatePath(`/evenements/${eventId}/fiche`);
  return { ok: true };
}
