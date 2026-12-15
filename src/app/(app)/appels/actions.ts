"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";
import { localToISO } from "@/lib/dates";

const UUID = /^[0-9a-f-]{36}$/i;

export interface PhoneMatch { kind: "client" | "event"; id: string; label: string; sub: string | null; phone: string | null; event_date: string | null }

async function canFollow() {
  const s = await requireSession();
  return s.can("finance.view") || s.can("quotes.make") || s.can("clients.manage") || s.can("events.manage") ? s : null;
}

/** Retrouve la fiche cliente (et ses événements) à partir d'un numéro. */
export async function findByPhone(phone: string): Promise<PhoneMatch[]> {
  if (!(await canFollow())) return [];
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("find_by_phone", { p_phone: digits });
  return (data ?? []) as PhoneMatch[];
}

function done() {
  revalidatePath("/appels");
  revalidatePath("/tableau-de-bord");
}

/** « Nouvel appel » ou « À rappeler » : besoin, ce qui est convenu, prochaine action, échéance, responsable. */
export async function saveFollowup(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await canFollow();
  if (!s) return { error: "Réservé à l'équipe commerciale." };
  const kind = str(fd, "kind") === "rappel" ? "rappel" : "appel";
  const phone = str(fd, "phone");
  const clientId = str(fd, "client_id");
  const eventId = str(fd, "event_id");
  const nextAction = str(fd, "next_action");
  const dueDate = str(fd, "due_date");
  const dueTime = str(fd, "due_time") ?? "10:00";
  const owner = str(fd, "owner_id") ?? s.employee.id;
  if (!phone && !clientId && !eventId) return { error: "Tapez le numéro de la cliente." };
  if ((clientId && !UUID.test(clientId)) || (eventId && !UUID.test(eventId)) || !UUID.test(owner)) return { error: "Fiche invalide." };
  if (kind === "rappel" && !dueDate) return { error: "Choisissez le jour du rappel." };
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return { error: "Date invalide." };
  const supabase = await createClient();
  const { error } = await supabase.from("client_followups").insert({
    kind,
    phone,
    client_id: clientId,
    event_id: eventId,
    contact_name: str(fd, "contact_name"),
    direction: kind === "appel" ? (str(fd, "direction") === "sortant" ? "sortant" : "entrant") : null,
    need: str(fd, "need"),
    agreed: str(fd, "agreed"),
    next_action: nextAction ?? (kind === "rappel" ? "Rappeler la cliente" : null),
    due_at: dueDate ? localToISO(dueDate, /^\d{2}:\d{2}$/.test(dueTime) ? dueTime : "10:00") : null,
    owner_id: owner,
    // Un appel sans prochaine action est terminé tout de suite ; un rappel reste ouvert
    done_at: kind === "appel" && !nextAction && !dueDate ? new Date().toISOString() : null,
    done_by: kind === "appel" && !nextAction && !dueDate ? s.employee.id : null,
  });
  if (error) return fail(error);
  done();
  if (eventId) revalidatePath(`/evenements/${eventId}`);
  return { ok: kind === "rappel" ? "Rappel enregistré." : "Appel enregistré.", redirect: "/appels" };
}

/** Marquer une action comme effectuée (appel passé, message envoyé). */
export async function markFollowupDone(id: string, undo = false): Promise<{ ok: boolean; error?: string }> {
  const s = await canFollow();
  if (!s || !UUID.test(id)) return { ok: false, error: "Non autorisé." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("client_followups")
    .update(undo ? { done_at: null, done_by: null } : { done_at: new Date().toISOString(), done_by: s.employee.id })
    .eq("id", id).select("event_id").maybeSingle();
  if (error) return { ok: false, error: error.message };
  done();
  if (data?.event_id) revalidatePath(`/evenements/${data.event_id}`);
  return { ok: true };
}

/**
 * Message WhatsApp préparé depuis la fiche événement. Douae l'envoie elle-même,
 * puis « C'est envoyé » l'enregistre. Rien n'est envoyé par e-mail.
 */
export async function logWhatsapp(eventId: string, template: string, message: string, sent: boolean): Promise<{ ok: boolean; error?: string }> {
  const s = await canFollow();
  if (!s || !UUID.test(eventId)) return { ok: false, error: "Non autorisé." };
  if (!["conception", "design_a_valider", "creneau_confirmer", "creneau_modifier", "suivi"].includes(template)) return { ok: false, error: "Modèle inconnu." };
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("id, client_id, client_phone, client_name").eq("id", eventId).maybeSingle();
  if (!e) return { ok: false, error: "Événement introuvable." };
  const now = new Date().toISOString();
  const { error } = await supabase.from("client_followups").insert({
    kind: "whatsapp", event_id: eventId, client_id: e.client_id, phone: e.client_phone, contact_name: e.client_name,
    template, message: message.slice(0, 4000), owner_id: s.employee.id,
    done_at: sent ? now : null, done_by: sent ? s.employee.id : null,
  });
  if (error) return { ok: false, error: error.message };
  // Étapes visibles par la cliente sur son lien de suivi (droit déjà vérifié ci-dessus)
  const admin = createAdminClient();
  if (sent && template === "conception") await admin.from("events").update({ design_started_at: now }).eq("id", eventId).is("design_started_at", null);
  if (sent && (template === "creneau_confirmer" || template === "creneau_modifier")) await admin.from("events").update({ delivery_confirmed_at: template === "creneau_confirmer" ? now : null }).eq("id", eventId);
  revalidatePath(`/evenements/${eventId}`);
  done();
  return { ok: true };
}

/** Créneau de livraison annoncé à la cliente (texte libre court, ex. « samedi 12 déc, 9h-11h »). */
export async function saveDeliverySlot(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await canFollow();
  const id = str(fd, "id");
  if (!s || !id || !UUID.test(id)) return { error: "Non autorisé." };
  const slot = str(fd, "slot");
  const supabase = await createClient();
  const { data: ev } = await supabase.from("events").select("id").eq("id", id).maybeSingle();
  if (!ev) return { error: "Événement introuvable." };
  const { error } = await createAdminClient().from("events").update({ delivery_slot: slot ? slot.slice(0, 120) : null, delivery_confirmed_at: null }).eq("id", id);
  if (error) return fail(error);
  revalidatePath(`/evenements/${id}`);
  return { ok: "Créneau enregistré." };
}
