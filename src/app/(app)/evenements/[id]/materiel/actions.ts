"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";

function done(eventId: string) {
  revalidatePath(`/evenements/${eventId}/materiel`);
  revalidatePath(`/evenements/${eventId}`);
}

/** Demande de modification (fiche bloquée) : un article du dépôt (nom exact) ou un texte libre. */
export async function requestSheetChange(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const eventId = str(fd, "event_id");
  const what = str(fd, "what");
  const qty = Math.max(1, Math.round(Number(str(fd, "qty") ?? "1")) || 1);
  if (!eventId || !what) return { error: "Écrivez ce qu'il faut ajouter." };
  const supabase = await createClient();
  const { data: it } = await supabase.from("stock_items").select("id").ilike("name", what).eq("is_active", true).limit(1);
  const itemId = (it?.[0] as { id: string } | undefined)?.id ?? null;
  const { error } = await supabase.rpc("sheet_request", { p_event: eventId, p_item: itemId, p_label: itemId ? null : what, p_qty: qty, p_note: str(fd, "note") });
  if (error) return fail(error);
  done(eventId);
  return { ok: "Demande envoyée. Vous serez prévenue de la réponse." };
}

export async function decideSheetChange(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const id = str(fd, "id");
  const eventId = str(fd, "event_id");
  const accept = str(fd, "decision") === "oui";
  if (!id || !eventId) return { error: "Demande introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("sheet_decide", { p_request: id, p_accept: accept, p_note: str(fd, "note") });
  if (error) return fail(error);
  done(eventId);
  return { ok: accept ? "Accepté : ajouté à la fiche." : "Refusé." };
}

export async function setLoadingDone(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const eventId = str(fd, "event_id");
  if (!eventId) return { error: "Événement introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("event_loading_done", { p_event: eventId, p_done: str(fd, "done") !== "non" });
  if (error) return fail(error);
  done(eventId);
  return { ok: str(fd, "done") !== "non" ? "Chargement validé." : "Chargement rouvert." };
}

/** « Le matériel revient le soir même » : libère le matériel pour un événement du lendemain. */
export async function setSameNight(eventId: string, value: boolean): Promise<ActionResult> {
  const s = await requireSession();
  if (!(s.can("events.manage") || s.can("stock.manage") || s.can("stock.move"))) return { error: "Permission refusée" };
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { error: "invalid" };
  const { error } = await createAdminClient().from("events").update({ retour_meme_soir: value }).eq("id", eventId);
  if (error) return fail(error);
  done(eventId);
  revalidatePath(`/evenements/${eventId}/materiel/choisir`);
  return { ok: "ok" };
}
