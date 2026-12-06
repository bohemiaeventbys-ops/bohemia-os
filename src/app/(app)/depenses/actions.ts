"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePerm, requireSession } from "@/lib/auth";
import { fail, str, type ActionResult } from "@/lib/action";
import { isValidISODate } from "@/lib/dates";

const BUCKET = "expense-docs";
const UUID = /^[0-9a-f-]{36}$/i;

/** Ticket ou facture : photo ou PDF, rangé au nom de l'employé. */
async function upload(file: FormDataEntryValue | null, who: string): Promise<string | null | "bad"> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (!(file.type.startsWith("image/") || file.type === "application/pdf") || file.size > 14 * 1024 * 1024) return "bad";
  const ext = file.type === "application/pdf" ? "pdf" : "jpg";
  const path = `${who}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await createAdminClient().storage.from(BUCKET).upload(path, file, { contentType: file.type });
  return error ? "bad" : path;
}
const money = (v: string | null) => Number((v ?? "").replace(/\s/g, "").replace(",", "."));
const done = () => { revalidatePath("/depenses"); revalidatePath("/tableau-de-bord"); };

export async function addExpense(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const date = str(fd, "spent_on");
  const label = str(fd, "label");
  const amount = money(str(fd, "amount"));
  if (!date || !isValidISODate(date)) return { error: "Indiquez la date." };
  if (!label) return { error: "Écrivez ce que vous avez acheté." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Indiquez le montant." };
  const ticket = await upload(fd.get("ticket"), s.employee.id);
  if (ticket === "bad") return { error: "Le ticket doit être une photo ou un PDF (14 Mo max)." };
  const paid = str(fd, "paid_with");
  const ev = str(fd, "event_id");
  const supabase = await createClient();
  const { error } = await supabase.from("staff_expenses").insert({
    spent_on: date, label, amount, supplier: str(fd, "supplier"), ticket_path: ticket,
    paid_with: ["especes", "carte", "perso", "virement"].includes(paid ?? "") ? paid : "especes",
    invoice_status: fd.get("a_reclamer") ? "a_reclamer" : "pas_besoin", event_id: ev && UUID.test(ev) ? ev : null,
  });
  if (error) return fail(error);
  done();
  return { ok: "✅ Dépense enregistrée" };
}

export async function deleteExpense(id: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!UUID.test(id)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("staff_expenses").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: "Seule une dépense pas encore validée peut être retirée." };
  done();
  return { ok: true };
}

export async function invoiceReceived(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const id = str(fd, "id") ?? "";
  if (!UUID.test(id)) return { error: "Dépense inconnue." };
  const path = await upload(fd.get("invoice"), s.employee.id);
  if (path === "bad") return { error: "La facture doit être une photo ou un PDF." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_expense_invoice", { p_id: id, p_path: path });
  if (error) return fail(error);
  done();
  return { ok: "✅ Facture reçue" };
}

export async function decideExpense(id: string, ok: boolean, note?: string): Promise<{ ok: boolean; error?: string }> {
  await requirePerm("finance.view");
  if (!UUID.test(id)) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_expense_decide", { p_id: id, p_ok: ok, p_note: note ?? null });
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

export async function correctExpense(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id") ?? "";
  const amount = str(fd, "amount") ? money(str(fd, "amount")) : null;
  const reason = str(fd, "reason");
  if (!UUID.test(id)) return { error: "Dépense inconnue." };
  if (!reason) return { error: "Le motif de la correction est obligatoire." };
  if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) return { error: "Montant invalide." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("staff_expense_correct", { p_id: id, p_amount: amount, p_label: str(fd, "label"), p_reason: reason });
  if (error) return fail(error);
  done();
  return { ok: "✅ Corrigé (tracé)" };
}
