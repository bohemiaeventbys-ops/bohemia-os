"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, str, type ActionResult } from "@/lib/action";
import { formatDateTime } from "@/lib/dates";
import type { Company, Quote } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { CONTRACT_BOXES } from "./boxes";

async function guard() {
  const s = await requireSession();
  if (!s.can("finance.view") && !s.can("quotes.make")) throw new Error("Réservé à la propriétaire et aux personnes qui font les devis.");
  return s;
}
function amount(v: string | null) {
  if (!v) return null;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

/** Contrat client à partir d'un événement : le client, les prestations choisies (sans prix), les conditions. Le total est saisi à la main. */
export async function makeEventContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const eventId = str(fd, "event_id");
  if (!eventId) return { error: "Événement introuvable." };
  const supabase = await createClient();
  const { data: open } = await supabase.from("contracts").select("id").eq("event_id", eventId).neq("status", "annule").order("created_at", { ascending: false }).limit(1);
  if (open?.[0]) return { redirect: `/contrats/${open[0].id}` };
  const [{ data: e }, { data: c }, { data: qs }] = await Promise.all([
    supabase.from("events").select("*").eq("id", eventId).maybeSingle<EventRow>(),
    supabase.from("company_settings").select("*").single<Company>(),
    supabase.from("quotes").select("id, number, total_mad, deposit_pct, status").eq("event_id", eventId).not("status", "in", "(refuse,annule)").order("created_at", { ascending: false }).limit(1),
  ]);
  if (!e) return { error: "Événement introuvable." };
  const q = (qs?.[0] ?? null) as Pick<Quote, "id" | "number" | "total_mad" | "deposit_pct"> | null;
  const body = (c?.contract_terms ?? "")
    .replace(/,? ?conformément au devis \{\{devis\}\} accepté par le client/g, q ? `, conformément au devis ${q.number} accepté par le client` : ", selon les prestations listées ci-dessus")
    .replace(/\{\{devis\}\}/g, q?.number ?? "")
    .replace(/\{\{installation\}\}/g, e.setup_at ? formatDateTime(e.setup_at) : "à convenir")
    .replace(/\{\{demontage\}\}/g, e.teardown_at ? formatDateTime(e.teardown_at) : "à convenir");
  const total = q ? Number(q.total_mad) : null;
  const { data, error } = await supabase.from("contracts").insert({
    event_id: eventId, client_id: e.client_id ?? null, quote_id: q?.id ?? null, body,
    total_mad: total, deposit_mad: total != null && q ? Math.round(total * Number(q.deposit_pct)) / 100 : null,
  }).select("id").single();
  if (error) return fail(error);
  revalidatePath(`/evenements/${eventId}`);
  return { redirect: `/contrats/${data.id}` };
}

/** Montant total et acompte, tapés par l'équipe. */
export async function saveContractAmounts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  const total = amount(str(fd, "total_mad"));
  const deposit = amount(str(fd, "deposit_mad"));
  if (!id) return { error: "Contrat introuvable." };
  if (Number.isNaN(total) || Number.isNaN(deposit)) return { error: "Écrivez seulement des chiffres (ex. 12000)." };
  const supabase = await createClient();
  const { error } = await supabase.from("contracts").update({ total_mad: total, deposit_mad: deposit }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/contrats/${id}`);
  return { ok: "Montant enregistré." };
}

/** Cases modifiées à la main : on garde seulement celles qui diffèrent de ce que l'événement donne. */
export async function saveContractFields(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  if (!id) return { error: "Contrat introuvable." };
  const fields: Record<string, string> = {};
  for (const b of CONTRACT_BOXES) {
    const v = String(fd.get(b.key) ?? "").replace(/\r\n/g, "\n").trim().slice(0, 2000);
    const a = String(fd.get(`auto_${b.key}`) ?? "").replace(/\r\n/g, "\n").trim();
    if (v !== a) fields[b.key] = v;
  }
  const supabase = await createClient();
  const { error } = await supabase.from("contracts").update({ fields }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/contrats/${id}`);
  return { ok: "Cases enregistrées." };
}

export async function resetContractFields(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await guard(); } catch (e) { return { error: (e as Error).message }; }
  const id = str(fd, "id");
  if (!id) return { error: "Contrat introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.from("contracts").update({ fields: {} }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/contrats/${id}`);
  return { ok: "Infos de l'événement reprises." };
}
