"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Fin du retour : chaque ligne chargée passe « revenue » d'après les scans (bon, à réparer, manquant). */
export async function closeReturn(eventId: string): Promise<{ ok: boolean; n?: number; error?: string }> {
  const s = await requireSession();
  if (!(s.can("stock.move") || s.can("stock.manage")) || !/^[0-9a-f-]{36}$/i.test(eventId)) return { ok: false, error: "Réservé au dépôt." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("scan_close_return", { p_event: eventId, p_note: null });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/evenements/${eventId}`);
  return { ok: true, n: data as number };
}
