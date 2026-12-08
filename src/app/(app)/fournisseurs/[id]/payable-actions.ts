"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, type ActionResult } from "@/lib/action";

const num = (v: FormDataEntryValue | null) => {
  const t = typeof v === "string" ? v.trim().replace(",", ".").replace(/\s/g, "") : "";
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

/** Prix payés au prestataire pour ses stands / gonflables (propriétaire seule) */
export async function saveActivityCosts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("finance.view")) return { error: "Réservé à la direction." };
  const supplierId = String(fd.get("supplier_id") ?? "");
  const codes = fd.getAll("code").map(String);
  const rows = codes.map((code) => ({ code, cost: num(fd.get(`cost_${code}`)), cost_per_person: num(fd.get(`pp_${code}`)) ?? 0, updated_at: new Date().toISOString() }));
  if (rows.some((r) => Number.isNaN(r.cost) || Number.isNaN(r.cost_per_person))) return { error: "Un prix n'est pas un nombre." };
  const supabase = await createClient();
  const { error } = await supabase.from("activity_costs").upsert(rows, { onConflict: "code" });
  if (error) return fail(error);
  revalidatePath(`/fournisseurs/${supplierId}`);
  return { ok: "Prix enregistrés." };
}
