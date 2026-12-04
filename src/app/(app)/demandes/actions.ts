"use server";

import { revalidatePath } from "next/cache";
import { requirePerm, requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, str, type ActionResult } from "@/lib/action";

export async function askAttestation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const kind = str(fd, "kind");
  if (kind !== "attestation_travail" && kind !== "attestation_salaire") return { error: "Choisissez l'attestation." };
  const supabase = await createClient();
  const { error } = await supabase.from("employee_requests").insert({ employee_id: s.employee.id, kind, note: str(fd, "note") });
  if (error) return fail(error);
  revalidatePath("/demandes");
  return { ok: "Demande envoyée. Vous serez prévenu(e) quand elle est prête." };
}

export async function generateAttestation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  if (!id) return { error: "Demande introuvable." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("employee_request_generate", { p_id: id, p_accept: str(fd, "accept") !== "non" });
  if (error) return fail(error);
  revalidatePath(`/demandes/${id}`);
  revalidatePath("/demandes");
  return { ok: str(fd, "accept") !== "non" ? "Attestation prête : l'employé est prévenu." : "Demande refusée." };
}
