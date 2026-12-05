"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { isValidISODate } from "@/lib/dates";
import { LEAVE_TYPE } from "@/lib/labels";

function refresh() {
  for (const p of ["/conges", "/calendrier", "/pointage", "/", "/ma-journee"]) revalidatePath(p);
}

/** Demande de congé / absence. Un employé ne peut créer que pour lui-même, en attente (imposé par RLS). */
export async function requestLeave(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const type = str(fd, "leave_type");
  const start = str(fd, "start_date");
  const end = str(fd, "end_date") ?? start;
  if (!type || !(type in LEAVE_TYPE)) return { error: "Choisissez le type de demande." };
  if (!start || !end || !isValidISODate(start) || !isValidISODate(end)) return { error: "Indiquez la date." };
  if (end < start) return { error: "La date de fin est avant la date de début." };

  const dur = str(fd, "duree") ?? "journee";
  let startTime: string | null = null, endTime: string | null = null;
  if (dur === "matin") { startTime = "09:00"; endTime = "13:00"; }
  else if (dur === "apres_midi") { startTime = "14:00"; endTime = "18:00"; }
  else if (dur === "heures") {
    startTime = str(fd, "start_time"); endTime = str(fd, "end_time");
    const ok = (t: string | null) => !!t && /^\d{2}:\d{2}$/.test(t);
    if (!ok(startTime) || !ok(endTime)) return { error: "Indiquez l'heure de début et de fin." };
    if (endTime! <= startTime!) return { error: "L'heure de fin doit être après l'heure de début." };
  }

  const canManage = s.can("leaves.manage");
  const forWho = canManage ? str(fd, "employee_id") ?? s.employee.id : s.employee.id;
  const direct = canManage && fd.get("direct") === "on";
  let attachment: string | null = null;
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    if (!(file.type.startsWith("image/") || file.type === "application/pdf")) return { error: "Le justificatif doit être une photo ou un PDF." };
    if (file.size > 9.5 * 1024 * 1024) return { error: "Fichier trop lourd (10 Mo maximum)." };
    const ext = file.type === "application/pdf" ? "pdf" : (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    attachment = `${forWho}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error: upErr } = await createAdminClient().storage.from("leave-docs").upload(attachment, file, { contentType: file.type });
    if (upErr) return { error: "Le justificatif n'a pas pu être envoyé. Réessayez." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("leave_requests").insert({
    employee_id: forWho, leave_type: type, start_date: start, end_date: end, comment: str(fd, "comment"),
    start_time: startTime, end_time: endTime, attachment_path: attachment,
    status: direct ? "validee" : "en_attente",
    ...(direct ? { reviewed_by: s.employee.id, reviewed_at: new Date().toISOString() } : {}),
  });
  if (error) return fail(error);
  refresh();
  return { ok: direct ? "Enregistré et validé." : "Demande envoyée. Vous serez prévenu(e) dès qu'elle est validée." };
}

export async function cancelLeave(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const id = str(fd, "id");
  if (!id) return { error: "Demande introuvable." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("leave_requests").update({ status: "annulee" })
    .eq("id", id).eq("employee_id", s.employee.id).eq("status", "en_attente").select("id");
  if (error) return fail(error);
  if (!data?.length) return { error: "Cette demande ne peut plus être annulée." };
  refresh();
  return { ok: "Demande annulée." };
}

/** Validation ou refus (motif obligatoire pour un refus). Contrôle des droits côté base (review_leave). */
export async function reviewLeave(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = str(fd, "id");
  const decision = str(fd, "decision");
  const comment = str(fd, "review_comment");
  if (!id || (decision !== "validee" && decision !== "refusee")) return { error: "Choix invalide." };
  if (decision === "refusee" && !comment) return { error: "Écrivez le motif du refus dans le commentaire." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_leave", { p_leave: id, p_status: decision, p_comment: comment });
  if (error) return fail(error);
  refresh();
  return { ok: decision === "validee" ? "Demande validée. L'employé est prévenu." : "Demande refusée. L'employé est prévenu." };
}
