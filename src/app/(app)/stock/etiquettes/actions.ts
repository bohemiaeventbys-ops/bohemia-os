"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Pièce suivie à l'unité (une référence par pièce) ou par lot (une référence pour l'article). */
export async function setTrackUnits(itemId: string, on: boolean): Promise<{ ok: boolean; error?: string }> {
  const s = await requireSession();
  if (!s.can("stock.manage") || !/^[0-9a-f-]{36}$/i.test(itemId)) return { ok: false, error: "Réservé au dépôt." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_track_units", { p_item: itemId, p_on: on });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/stock/etiquettes");
  revalidatePath(`/stock/${itemId}`);
  return { ok: true };
}
