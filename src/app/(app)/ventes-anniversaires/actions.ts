"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePerm } from "@/lib/auth";
import { str, type ActionResult } from "@/lib/action";

const n = (v: string | null) => (v ? Number(v.replace(/\s/g, "").replace(",", ".")) : 0);

export async function saveBirthdaySale(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "event_id");
  const total = n(str(fd, "total"));
  const adv = n(str(fd, "advance"));
  if (!id || !Number.isFinite(total) || total <= 0) return { error: "Tapez le total." };
  if (!Number.isFinite(adv) || adv < 0 || adv > total) return { error: "Avance incorrecte." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_birthday_sale", { p_event: id, p_total: total, p_advance: adv });
  if (error) return { error: "Erreur. Réessayez." };
  revalidatePath("/ventes-anniversaires");
  revalidatePath(`/evenements/${id}`);
  if (data === "autre_devis_accepte") return { error: "Cet anniversaire a déjà un autre devis accepté." };
  return { ok: data === "ok_remise" ? "✅ Enregistré (activités > total : remise ajoutée)" : "✅ Enregistré" };
}
