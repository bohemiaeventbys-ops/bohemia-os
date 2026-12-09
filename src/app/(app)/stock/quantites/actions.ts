"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";

/** Mettre le nombre exact en bon état d'un article (tracé comme « Nombre corrigé »). */
export async function setItemCount(id: string, n: number): Promise<{ ok: true; qty: number } | { ok: false; error: string }> {
  const s = await requireSession();
  if (!(s.can("stock.manage") || s.can("stock.move") || s.can("events.manage"))) return { ok: false, error: "Permission refusée" };
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isInteger(n) || n < 0 || n > 100000) return { ok: false, error: "Écrivez un nombre." };
  const supabase = await createClient();
  const { data: item, error: e1 } = await supabase.from("stock_items").select("qty_good").eq("id", id).single();
  if (e1 || !item) return { ok: false, error: "Article introuvable" };
  const delta = n - Number(item.qty_good);
  if (delta !== 0) {
    const { error } = await supabase.rpc("stock_adjust", { p_item: id, p_delta: delta, p_note: "Nombre corrigé (page Quantités)" });
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/stock");
  revalidatePath(`/stock/${id}`);
  return { ok: true, qty: n };
}
