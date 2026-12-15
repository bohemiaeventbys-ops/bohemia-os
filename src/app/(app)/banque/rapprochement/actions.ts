"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePerm } from "@/lib/auth";
import { fail, type ActionResult } from "@/lib/action";
import { remainingOf, type PurchaseInvoice } from "@/lib/purchase-status";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Valide le rapprochement : chaque facture reçoit le montant affecté, l'opération est reliée. */
export async function validateReconciliation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const opId = String(fd.get("op") ?? "");
  const next = String(fd.get("next") ?? "");
  let parts: { id: string; amount: number }[];
  try { parts = (JSON.parse(String(fd.get("alloc") ?? "[]")) as { id: string; amount: number }[]).map((p) => ({ id: String(p.id), amount: r2(Number(p.amount)) })).filter((p) => p.amount > 0); }
  catch { return { error: "Montants illisibles. Rechargez la page." }; }
  if (!opId || !parts.length) return { error: "Choisissez au moins une facture et un montant." };
  const supabase = await createClient();
  const { data: op } = await supabase.from("bank_lines").select("id, op_date, label, debit, supplier_id, expense_id").eq("id", opId).maybeSingle();
  if (!op) return { error: "Opération introuvable." };
  const { data: prev } = await supabase.from("bank_allocations").select("amount").eq("bank_line_id", opId);
  const already = (prev ?? []).reduce((a, p) => a + Number(p.amount), 0);
  const total = parts.reduce((a, p) => a + p.amount, 0);
  if (r2(already + total) > r2(Number(op.debit)) + 0.01) return { error: "Le montant affecté dépasse le montant de l'opération." };
  const { data: exps } = await supabase.from("expenses").select("*").in("id", parts.map((p) => p.id));
  const byId = new Map(((exps ?? []) as PurchaseInvoice[]).map((e) => [e.id, e]));
  for (const p of parts) {
    const e = byId.get(p.id);
    if (!e) return { error: "Une facture choisie n'existe plus." };
    if (p.amount > remainingOf(e) + 0.01) return { error: `Le montant affecté à ${e.invoice_number ?? e.label} dépasse son reste à payer.` };
  }
  const { error } = await supabase.from("bank_allocations").insert(parts.map((p) => ({ bank_line_id: opId, expense_id: p.id, amount: p.amount })));
  if (error) return fail(error);
  for (const p of parts) {
    const e = byId.get(p.id)!;
    const paid = r2(Number(e.paid_mad) + p.amount);
    const full = paid >= Number(e.amount_mad) - 0.01;
    const { error: err } = await supabase.from("expenses").update({
      paid_mad: paid, paid_at: op.op_date, payment_method: e.payment_method ?? "Virement",
      bank_date: op.op_date, bank_label: op.label, ...(full ? { reconcile: "banque" } : {}),
    }).eq("id", p.id);
    if (err) return fail(err);
  }
  const first = byId.get(parts[0].id)!;
  // Reliée au relevé seulement quand tout le montant est affecté ; sinon elle reste dans la liste avec son reste à affecter.
  const done = r2(already + total) >= r2(Number(op.debit)) - 0.01;
  await supabase.from("bank_lines").update({ ...(done ? { expense_id: op.expense_id ?? first.id } : {}), supplier_id: op.supplier_id ?? first.supplier_id }).eq("id", opId);
  revalidatePath("/banque/rapprochement");
  revalidatePath("/factures-achat");
  revalidatePath("/semaine");
  return { ok: "Rapprochement validé.", redirect: done ? next || "/banque/rapprochement" : `/banque/rapprochement?op=${opId}` };
}

/** Opération sans facture (frais bancaires, salaire, transfert…) : sort de la liste à rapprocher. */
export async function markNoInvoice(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const opId = String(fd.get("op") ?? "");
  const next = String(fd.get("next") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("bank_lines").update({ no_invoice: true }).eq("id", opId);
  if (error) return fail(error);
  revalidatePath("/banque/rapprochement");
  revalidatePath("/semaine");
  return { ok: "Opération classée sans facture.", redirect: next || "/banque/rapprochement" };
}
