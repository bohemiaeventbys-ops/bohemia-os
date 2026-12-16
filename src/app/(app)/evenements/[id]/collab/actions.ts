"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";

const UUID = /^[0-9a-f-]{36}$/i;
const money = (fd: FormData, k: string) => { const v = Number(String(fd.get(k) ?? "").replace(/\s/g, "").replace(",", ".")); return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : 0; };
const pct = (fd: FormData, k: string, d: number) => { const v = Math.round(Number(fd.get(k))); return Number.isFinite(v) && v >= 0 && v <= 100 ? v : d; };
const date = (fd: FormData, k: string) => { const v = str(fd, k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };

/** Collaboration : montants, échéancier, ce qu'on lui fait, ce qu'elle publie, contrat. Propriétaire + commerciale seulement. */
export async function saveCollab(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!s.can("finance.view") && !s.can("quotes.make")) return { error: "Accès refusé." };
  const id = str(fd, "event_id");
  if (!id || !UUID.test(id)) return { error: "Dossier introuvable." };
  const p1 = pct(fd, "pct1", 50), p2 = pct(fd, "pct2", 30), p3 = pct(fd, "pct3", 20);
  if (p1 + p2 + p3 !== 100) return { error: `Les trois parts font ${p1 + p2 + p3} % : il faut 100 %.` };
  const total = money(fd, "total_cost"), client = money(fd, "client_amount");
  const supabase = await createClient();
  const { error } = await supabase.from("event_collabs").upsert({
    event_id: id, instagram: str(fd, "instagram"), total_cost: total, client_amount: client,
    pct1: p1, pct2: p2, pct3: p3, paid1_on: date(fd, "paid1_on"), paid2_on: date(fd, "paid2_on"), paid3_on: date(fd, "paid3_on"),
    our_work: str(fd, "our_work"), her_part: str(fd, "her_part"), terms: str(fd, "terms"), signed_on: date(fd, "signed_on"), updated_at: new Date().toISOString(),
  });
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  return { ok: "Collaboration enregistrée." };
}
