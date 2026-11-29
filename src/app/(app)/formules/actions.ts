"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, str, type ActionResult } from "@/lib/action";
import type { Pricing } from "@/lib/formulas";

const n = (v: string | null) => { if (v === null) return NaN; const x = Number(v.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(x) && x >= 0 ? x : NaN; };

/** Modifie une formule : nom, qui s'en occupe, description, prix (selon son type), active ou non. */
export async function saveFormula(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  const mode = str(fd, "mode") as Pricing["mode"] | null;
  if (!id || !mode) return { error: "Formule invalide." };
  let pricing: Pricing;
  if (mode === "paliers") {
    const prices: Record<string, number> = {};
    for (const t of ["10", "15", "20"]) { const v = n(str(fd, `p${t}`)); if (Number.isNaN(v)) return { error: `Prix ${t} enfants invalide.` }; prices[t] = v; }
    const extra = n(str(fd, "extra"));
    if (Number.isNaN(extra)) return { error: "Prix par enfant en plus invalide." };
    pricing = { mode, prices, extra };
  } else if (mode === "stand") {
    const base = n(str(fd, "base")), per = n(str(fd, "per_pers")), min = n(str(fd, "min"));
    if ([base, per, min].some(Number.isNaN)) return { error: "Prix invalide." };
    pricing = { mode, base, per_pers: per, min: Math.max(1, Math.floor(min)) };
  } else if (mode === "forfait" || mode === "par_enfant") {
    const price = n(str(fd, "price"));
    if (Number.isNaN(price)) return { error: "Prix invalide." };
    pricing = mode === "forfait" ? { mode, price, ...(fd.get("from") === "on" ? { from: true } : {}) } : { mode, price };
  } else pricing = { mode: "sur_mesure" };
  const supabase = await createClient();
  const { error } = await supabase.from("formulas").update({
    name: str(fd, "name") ?? undefined, made_by: str(fd, "made_by"), description: str(fd, "description"),
    pricing, is_active: fd.get("archived") !== "on",
  }).eq("id", id);
  if (error) return fail(error);
  revalidatePath("/formules");
  return { ok: "Formule enregistrée." };
}

export async function addFormula(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const name = str(fd, "name");
  const category = str(fd, "category");
  const price = n(str(fd, "price"));
  if (!name || !category || Number.isNaN(price)) return { error: "Nom, rubrique et prix obligatoires." };
  const mode = (str(fd, "mode") ?? "forfait") as "forfait" | "par_enfant";
  const supabase = await createClient();
  const { error } = await supabase.from("formulas").insert({ name, category, made_by: str(fd, "made_by"), description: str(fd, "description"), pricing: { mode, price }, sort_order: 500 });
  if (error) return fail(error);
  revalidatePath("/formules");
  return { ok: "Ajouté." };
}
