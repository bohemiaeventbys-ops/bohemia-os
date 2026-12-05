"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { CASH_BUCKET, parseAmount, type CashKind } from "@/lib/caisse";
import { readFiles } from "@/lib/caisse-server";

const KINDS: CashKind[] = ["client", "depense", "remboursement", "avance", "retour_avance", "retrait_banque", "depot_banque", "autre_entree", "autre_sortie"];

function refresh(id?: string | null) {
  revalidatePath("/caisse");
  revalidatePath("/caisse/factures");
  if (id) revalidatePath(`/caisse/${id}`);
}

async function attach(supabase: SupabaseClient, movementId: string, files: ReturnType<typeof readFiles>, forceKind?: string) {
  for (const f of files) {
    const { error } = await supabase.rpc("cash_add_attachment", { p_movement: movementId, p_kind: forceKind ?? f.kind, p_path: f.path, p_name: f.name, p_mime: f.mime });
    if (error) return error.message;
  }
  return null;
}

/** Entrée ou sortie : brouillon ou définitif (bouton « intent »). */
export async function saveMovement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const register_id = str(fd, "register_id");
  const kind = str(fd, "kind") as CashKind | null;
  if (!register_id) return { error: "Caisse introuvable." };
  if (!kind || !KINDS.includes(kind)) return { error: "Choisissez le type de mouvement." };
  const amount = parseAmount(str(fd, "amount"));
  if (!amount || amount <= 0) return { error: "Tapez le montant." };
  const post = str(fd, "intent") === "post";
  const id = str(fd, "id");
  const p = {
    id, register_id, kind, amount, op_date: str(fd, "op_date"), motif: str(fd, "motif"), activity: str(fd, "activity"),
    client_id: str(fd, "client_id"), supplier_id: str(fd, "supplier_id"), event_id: str(fd, "event_id"), employee_id: str(fd, "employee_id"),
    beneficiary: str(fd, "beneficiary"), client_payment_type: str(fd, "client_payment_type"), payment_id: str(fd, "payment_id"),
    advance_id: str(fd, "advance_id"), invoice_status: str(fd, "invoice_status"), no_invoice_reason: str(fd, "no_invoice_reason"), note: str(fd, "note"),
  };
  const supabase = await createClient();
  const files = readFiles(fd.get("files_json"), register_id);
  // Les pièces d'abord sur le brouillon, puis l'enregistrement définitif (une facture jointe passe le statut à « reçue »)
  const { data: newId, error } = await supabase.rpc("cash_save", { p, p_post: false });
  if (error) return fail(error);
  const err = await attach(supabase, newId as string, files);
  if (err) return { error: `Mouvement enregistré, mais une pièce n'a pas été jointe : ${err}`, redirect: `/caisse/${newId}` };
  if (post) {
    const { error: e2 } = await supabase.rpc("cash_post", { p_movement: newId });
    if (e2) return { error: `Brouillon enregistré, mais pas encore définitif : ${e2.message}`, redirect: `/caisse/${newId}` };
  }
  refresh(newId as string);
  return { redirect: `/caisse/${newId}?ok=${post ? "definitif" : "brouillon"}` };
}

export async function postMovement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  if (!id) return { error: "Mouvement introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_post", { p_movement: id });
  if (error) return fail(error);
  refresh(id);
  return { ok: "Enregistré définitivement : le solde est à jour." };
}

export async function deleteDraft(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  if (!id) return { error: "Mouvement introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_delete_draft", { p_movement: id });
  if (error) return fail(error);
  refresh();
  return { redirect: "/caisse" };
}

export async function requestCorrection(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const reason = str(fd, "reason");
  if (!id || !reason) return { error: "Précisez le motif de la correction." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_request_correction", { p_movement: id, p_reason: reason });
  if (error) return fail(error);
  refresh(id);
  return { ok: "Demande envoyée à la direction." };
}

export async function setInvoiceStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const status = str(fd, "status");
  if (!id || !status) return { error: "Choisissez un statut." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_set_invoice_status", { p_movement: id, p_status: status, p_reason: str(fd, "reason") });
  if (error) return fail(error);
  refresh(id);
  return { ok: status === "demandee" ? "Demande notée (date du jour)." : "Statut de facture enregistré." };
}

/** Ajoute des pièces (ticket, facture, bon…) à un mouvement, même définitif : le solde ne change pas. */
export async function addAttachments(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const register = str(fd, "register_id");
  if (!id || !register) return { error: "Mouvement introuvable." };
  const files = readFiles(fd.get("files_json"), register);
  if (!files.length) return { error: "Ajoutez au moins une photo ou un fichier." };
  const supabase = await createClient();
  const err = await attach(supabase, id, files, str(fd, "force_kind") ?? undefined);
  if (err) return { error: err };
  refresh(id);
  return { ok: files.some((f) => (str(fd, "force_kind") ?? f.kind) === "facture") ? "Facture jointe : la relance s'arrête." : "Pièces ajoutées." };
}

export async function removeAttachment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "attachment_id");
  const movement = str(fd, "id");
  if (!id) return { error: "Pièce introuvable." };
  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc("cash_remove_attachment", { p_attachment: id });
  if (error) return fail(error);
  if (path) await supabase.storage.from(CASH_BUCKET).remove([path as string]);
  refresh(movement);
  return { ok: "Pièce retirée." };
}

/** Retour d'une avance : pièces jointes à l'avance + seule la monnaie rendue entre en caisse. */
export async function returnAdvance(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const register = str(fd, "register_id");
  if (!id || !register) return { error: "Avance introuvable." };
  const change = parseAmount(str(fd, "change")) ?? 0;
  if (change < 0) return { error: "Montant invalide." };
  const supabase = await createClient();
  const err = await attach(supabase, id, readFiles(fd.get("files_json"), register));
  if (err) return { error: err };
  if (change > 0) {
    const { error } = await supabase.rpc("cash_save", {
      p: { register_id: register, kind: "retour_avance", advance_id: id, amount: change, motif: str(fd, "motif") ?? "Monnaie rendue", op_date: str(fd, "op_date") },
      p_post: true,
    });
    if (error) return fail(error);
  } else {
    const { error } = await supabase.rpc("cash_close_advance", { p_movement: id });
    if (error) return fail(error);
  }
  refresh(id);
  return { ok: change > 0 ? "Monnaie rendue enregistrée en entrée. Avance clôturée." : "Avance clôturée (tout a été dépensé)." };
}

export async function submitCount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const register = str(fd, "register_id");
  const amount = parseAmount(str(fd, "amount"));
  if (!register || amount === null || amount < 0) return { error: "Tapez le montant compté." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_submit_count", { p_register: register, p_amount: amount, p_comment: str(fd, "comment") });
  if (error) return fail(error);
  revalidatePath("/caisse/comptage");
  return { ok: "Comptage enregistré. Le solde ne change pas." };
}

// ---------------------------------------------------------------- Direction

async function requireManager() {
  const s = await requireSession();
  if (!s.can("finance.view")) throw new Error("Réservé à la direction.");
  return s;
}

export async function validateCount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  if (!id) return { error: "Comptage introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_validate_count", { p_count: id, p_note: str(fd, "note") });
  if (error) return fail(error);
  revalidatePath("/caisse/comptage");
  return { ok: "Écart validé." };
}

export async function correctMovement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const reason = str(fd, "reason");
  if (!id) return { error: "Mouvement introuvable." };
  if (!reason) return { error: "Indiquez le motif de la correction (il reste dans l'historique)." };
  const cancel = str(fd, "intent") === "cancel";
  const p: Record<string, unknown> = {};
  for (const k of ["op_date", "motif", "activity", "client_id", "supplier_id", "event_id", "employee_id", "beneficiary", "client_payment_type", "note"]) {
    if (fd.has(k)) p[k] = str(fd, k) ?? "";
  }
  if (fd.has("amount")) {
    const a = parseAmount(str(fd, "amount"));
    if (!a || a <= 0) return { error: "Montant invalide." };
    p.amount = a;
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_correct", { p_movement: id, p, p_reason: reason, p_cancel: cancel });
  if (error) return fail(error);
  refresh(id);
  return { ok: cancel ? "Écriture annulée (gardée dans l'historique)." : "Écriture corrigée. L'historique garde l'ancienne version." };
}

export async function resolveCorrection(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "request_id");
  if (!id) return { error: "Demande introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_resolve_correction", { p_request: id, p_accept: str(fd, "decision") === "ok", p_note: str(fd, "note") });
  if (error) return fail(error);
  refresh(str(fd, "id"));
  return { ok: "Demande traitée." };
}

export async function saveRegister(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await requireManager(); } catch (e) { return fail(e); }
  const id = str(fd, "id");
  const name = str(fd, "name");
  const company = str(fd, "company_name");
  if (!name || !company) return { error: "Nom de la caisse et société obligatoires." };
  const opening = parseAmount(str(fd, "opening_balance")) ?? 0;
  const activities = (str(fd, "activities") ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const row = { name, company_name: company, activities, opening_balance: opening, opening_date: str(fd, "opening_date") };
  const supabase = await createClient();
  const { error } = id ? await supabase.from("cash_registers").update(row).eq("id", id) : await supabase.from("cash_registers").insert(row);
  if (error) return fail(error);
  revalidatePath("/caisse");
  revalidatePath("/caisse/reglages");
  return { ok: id ? "Caisse enregistrée." : "Caisse créée." };
}

export async function grantAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const register = str(fd, "register_id");
  const employee = str(fd, "employee_id");
  if (!register || !employee) return { error: "Choisissez la caisse et la personne." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_grant_access", { p_register: register, p_employee: employee });
  if (error) return fail(error);
  revalidatePath("/caisse/reglages");
  return { ok: "Accès « Saisie caisse » donné." };
}

export async function revokeAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cash_revoke_access", { p_register: str(fd, "register_id"), p_employee: str(fd, "employee_id") });
  if (error) return fail(error);
  revalidatePath("/caisse/reglages");
  return { ok: "Accès retiré." };
}

/** Invite par e-mail : crée le compte de connexion de l'employé, lui envoie le lien pour choisir son mot de passe, puis lui attribue la caisse. */
export async function inviteToRegister(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let s;
  try { s = await requireManager(); } catch (e) { return fail(e); }
  const register = str(fd, "register_id");
  const employee = str(fd, "employee_id");
  const email = str(fd, "email")?.toLowerCase();
  if (!register || !employee) return { error: "Choisissez la caisse et la personne." };
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return { error: "Écrivez une adresse e-mail valide." };
  const admin = createAdminClient();
  const { data: emp } = await admin.from("employees").select("user_id, first_name").eq("id", employee).single();
  if (!emp) return { error: "Employé introuvable." };
  if (!emp.user_id) {
    const password = crypto.randomUUID() + "Aa1!";
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) return fail(error?.message.includes("already") ? "Cet e-mail est déjà utilisé par un autre compte." : error ?? "Création impossible.");
    const { error: e2 } = await admin.from("employees").update({ user_id: data.user.id, email }).eq("id", employee);
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return fail(e2); }
    await admin.from("audit_log").insert({ actor_employee_id: s.employee.id, actor_user_id: s.userId, table_name: "auth.users", record_id: data.user.id, action: "ACCES_CREE", summary: `Invitation caisse envoyée à ${email}` });
  }
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const supabase = await createClient();
  const { error: e3 } = await supabase.rpc("cash_grant_access", { p_register: register, p_employee: employee });
  if (e3) return fail(e3);
  await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/retour?suite=/profil?nouveau=1` });
  revalidatePath("/caisse/reglages");
  return { ok: `Invitation envoyée à ${email} : ${emp.first_name} choisit son mot de passe avec le lien reçu, puis ouvre « Caisse espèces ».` };
}

export async function saveReminder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try { await requireManager(); } catch (e) { return fail(e); }
  const day = str(fd, "weekday");
  const time = str(fd, "time");
  if ((day && !time) || (!day && time)) return { error: "Choisissez le jour ET l'heure (ou videz les deux pour couper le rappel)." };
  const supabase = await createClient();
  const { error } = await supabase.from("cash_settings").update({ reminder_weekday: day ? Number(day) : null, reminder_time: time, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) return fail(error);
  revalidatePath("/caisse/reglages");
  return { ok: day ? "Rappel enregistré (heure de Casablanca)." : "Rappel désactivé." };
}

/** Paiements déjà saisis pour ce dossier et pas encore reliés à la caisse (pour éviter un doublon). */
export async function paymentCandidates(registerId: string, eventId: string | null, clientId: string | null) {
  await requireSession();
  if (!eventId && !clientId) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("cash_payment_candidates", { p_register: registerId, p_event: eventId, p_client: clientId });
  return (data ?? []) as { id: string; paid_on: string; amount_mad: number; method: string; reference: string | null; invoice: string | null }[];
}
