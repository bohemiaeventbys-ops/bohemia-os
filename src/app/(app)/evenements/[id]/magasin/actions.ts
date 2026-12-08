"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, type ActionResult } from "@/lib/action";

export type Etat = "bon" | "mauvais" | "inexistant" | "indispo";

function refresh(eventId: string) {
  revalidatePath(`/evenements/${eventId}/magasin`);
  revalidatePath(`/evenements/${eventId}/materiel`);
  revalidatePath(`/evenements/${eventId}`);
}

/** État de l'article (bon, mauvais, n'existe pas, pas disponible) + à réparer / à peindre */
export async function setEtat(eventId: string, lineId: string, etat: Etat | null, reparer: boolean, peindre: boolean): Promise<ActionResult> {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_set_etat", { p_line: lineId, p_etat: etat, p_reparer: reparer, p_peindre: peindre });
  if (error) return fail(error);
  refresh(eventId);
  return { ok: "ok" };
}

/** Charger dans la voiture (photo facultative ici) */
export async function chargeLine(eventId: string, lineId: string): Promise<ActionResult> {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc("stock_set_step", { p_line: lineId, p_step: "charge", p_photo: null });
  if (error) return fail(error);
  refresh(eventId);
  return { ok: "ok" };
}

/** Décharger au dépôt : tout revient. Mauvais état / à réparer / à peindre → part à l'atelier. */
export async function unloadLine(eventId: string, lineId: string): Promise<ActionResult> {
  await requireSession();
  const supabase = await createClient();
  const { data: l, error: e1 } = await supabase.from("event_items").select("qty, etat, a_reparer, a_peindre").eq("id", lineId).maybeSingle();
  if (e1 || !l) return fail(e1 ?? "Ligne introuvable");
  const bad = l.etat === "mauvais" || l.a_reparer || l.a_peindre;
  const note = bad ? ["Fiche magasinier", l.etat === "mauvais" ? "mauvais état" : null, l.a_reparer ? "à réparer" : null, l.a_peindre ? "à peindre" : null].filter(Boolean).join(" : ") : null;
  const { error } = await supabase.rpc("stock_return", {
    p_line: lineId, p_good: bad ? 0 : l.qty, p_repair: bad ? l.qty : 0, p_broken: 0, p_missing: 0, p_note: note, p_photo: null,
  });
  if (error) return fail(error);
  refresh(eventId);
  return { ok: "ok" };
}

/** Tout charger d'un coup (ce qui n'est pas encore chargé, sauf « n'existe pas » / « pas disponible ») */
export async function chargeAll(eventId: string): Promise<ActionResult> {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from("event_items").select("id, etat").eq("event_id", eventId).in("status", ["reserve", "prepare"]);
  let n = 0;
  for (const l of data ?? []) {
    if (l.etat === "inexistant" || l.etat === "indispo") continue;
    const { error } = await supabase.rpc("stock_set_step", { p_line: l.id, p_step: "charge", p_photo: null });
    if (error) return fail(error);
    n++;
  }
  refresh(eventId);
  return { ok: String(n) };
}
