"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, str, type ActionResult } from "@/lib/action";

const num = (v: string | null, d = 0) => { if (!v) return d; const n = Number(v.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };

export async function prepareMonth(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const month = str(fd, "month");
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return { error: "Mois invalide." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payslips_prepare", { p_period: `${month}-01` });
  if (error) return fail(error);
  revalidatePath("/paie");
  return { ok: data ? `${data} bulletin(s) préparé(s).` : "Rien de nouveau : vérifiez les salaires des employés." };
}

export async function publishSlips(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const ids = fd.getAll("id").map(String).filter(Boolean);
  if (!ids.length) return { error: "Aucun bulletin à publier." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payslips_publish", { p_ids: ids });
  if (error) return fail(error);
  revalidatePath("/paie");
  for (const id of ids) revalidatePath(`/paie/${id}`);
  return { ok: `${data} bulletin(s) publié(s) : les employés sont prévenus.` };
}

export async function saveSlip(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  if (!id) return { error: "Bulletin introuvable." };
  const v = {
    base_gross: num(str(fd, "base_gross")), bonus: num(str(fd, "bonus")), overtime: num(str(fd, "overtime")),
    non_taxable: num(str(fd, "non_taxable")), deductions: num(str(fd, "deductions")), days_worked: num(str(fd, "days_worked"), 26),
    dependents: Math.round(num(str(fd, "dependents"))),
  };
  if (Object.values(v).some((x) => Number.isNaN(x) || x < 0)) return { error: "Écrivez seulement des chiffres." };
  const supabase = await createClient();
  const { error } = await supabase.from("payslips").update({ ...v, cnss_on: fd.get("cnss_on") === "on", note: str(fd, "note") }).eq("id", id).eq("status", "brouillon");
  if (error) return fail(error);
  revalidatePath(`/paie/${id}`);
  revalidatePath("/paie");
  return { ok: "Bulletin recalculé." };
}

export async function deleteSlip(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "id");
  const supabase = await createClient();
  const { error } = await supabase.from("payslips").delete().eq("id", id!).eq("status", "brouillon");
  if (error) return fail(error);
  revalidatePath("/paie");
  return { redirect: "/paie" };
}

/** Salaire d'un employé : brut, ou net souhaité (on calcule le brut). */
export async function savePayroll(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "employee_id");
  if (!id) return { error: "Employé introuvable." };
  const dependents = Math.min(6, Math.max(0, Math.round(num(str(fd, "dependents")))));
  const cnss = fd.get("cnss") === "on";
  const transport = num(str(fd, "transport"));
  let gross = num(str(fd, "base_gross"));
  const net = num(str(fd, "net"));
  if ([gross, net, transport].some((x) => Number.isNaN(x) || x < 0)) return { error: "Écrivez seulement des chiffres." };
  const supabase = await createClient();
  if (net > 0 && !gross) {
    const { data, error } = await supabase.rpc("payroll_gross_from_net", { p_net: net, p_dependents: dependents, p_cnss: cnss });
    if (error) return fail(error);
    gross = Number(data);
  }
  const { error } = await supabase.from("employee_payroll").upsert({ employee_id: id, base_gross: gross, dependents, cnss, transport, updated_at: new Date().toISOString() });
  if (error) return fail(error);
  revalidatePath("/paie/salaires");
  return { ok: net > 0 && !str(fd, "base_gross") ? `Brut calculé : ${gross.toFixed(2)} DH.` : "Salaire enregistré." };
}
