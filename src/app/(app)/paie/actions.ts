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
    transport: num(str(fd, "transport")), panier: num(str(fd, "panier")), deductions: num(str(fd, "deductions")), days_worked: num(str(fd, "days_worked"), 26),
    dependents: Math.round(num(str(fd, "dependents"))),
  };
  if (Object.values(v).some((x) => Number.isNaN(x) || x < 0)) return { error: "Écrivez seulement des chiffres." };
  const supabase = await createClient();
  const nt = str(fd, "net_target") ? num(str(fd, "net_target")) : null;
  if (nt !== null && (Number.isNaN(nt) || nt < 0)) return { error: "Net voulu invalide." };
  const { error } = await supabase.from("payslips").update({ ...v, net_target: nt || null, cnss_on: fd.get("cnss_on") === "on", note: str(fd, "note") }).eq("id", id).eq("status", "brouillon");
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

/** Salaire d'un employé : soit le net voulu (on calcule base au SMIG + transport + panier), soit le détail. */
export async function savePayroll(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "employee_id");
  if (!id) return { error: "Employé introuvable." };
  const dependents = Math.min(6, Math.max(0, Math.round(num(str(fd, "dependents")))));
  const cnss = fd.get("cnss") === "on";
  const net = num(str(fd, "net"));
  let base = num(str(fd, "base_gross"));
  let transport = num(str(fd, "transport"));
  let panier = num(str(fd, "panier"));
  if ([net, base, transport, panier].some((x) => Number.isNaN(x) || x < 0)) return { error: "Écrivez seulement des chiffres." };
  const supabase = await createClient();
  const hire = str(fd, "hire_date");
  if (hire && /^\d{4}-\d{2}-\d{2}$/.test(hire)) {
    const { error: he } = await supabase.from("employees").update({ hire_date: hire }).eq("id", id);
    if (he) return fail(he);
  }
  const changedNet = net > 0 && str(fd, "net") !== str(fd, "net_before");
  if (changedNet) {
    const { data: emp } = await supabase.from("employees").select("hire_date").eq("id", id).maybeSingle<{ hire_date: string | null }>();
    const { data: pct } = await supabase.rpc("seniority_pct", { p_hire: emp?.hire_date ?? null, p_at: new Date().toISOString().slice(0, 10) });
    const { data, error } = await supabase.rpc("payroll_from_net", { p_net: net, p_dependents: dependents, p_cnss: cnss, p_pct: Number(pct ?? 0) });
    if (error) return fail(error);
    const r = data as { base_gross: number; transport: number; panier: number };
    base = Number(r.base_gross); transport = Number(r.transport); panier = Number(r.panier);
  }
  const { error } = await supabase.from("employee_payroll").upsert({
    employee_id: id, base_gross: base, transport, panier, dependents, cnss, net_target: net > 0 ? net : null, updated_at: new Date().toISOString(),
  });
  if (error) return fail(error);
  revalidatePath("/paie/salaires");
  return { ok: changedNet ? `Calculé : base ${base.toFixed(2)} + transport ${transport.toFixed(2)} + panier ${panier.toFixed(2)}.` : "Salaire enregistré." };
}

/** Préparer les bulletins de mois passés pour un employé (de … à …). */
export async function prepareRange(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const emp = str(fd, "employee_id");
  const from = str(fd, "from");
  const to = str(fd, "to");
  if (!emp || !from || !to || !/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || from > to) return { error: "Choisissez l'employé et les mois." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payslips_prepare_range", { p_employee: emp, p_from: `${from}-01`, p_to: `${to}-01` });
  if (error) return fail(error);
  revalidatePath("/paie");
  return { ok: data ? `${data} bulletin(s) préparé(s).` : "Rien de nouveau : vérifiez son salaire et sa date d'entrée." };
}

/** Saisie rapide : tous les nets (et dates d'entrée) d'un coup, puis les bulletins du mois choisi sont préparés. */
export async function savePayrollQuick(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const ids = fd.getAll("emp").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  let n = 0;
  for (const id of ids) {
    const raw = str(fd, `net_${id}`);
    const hire = str(fd, `hire_${id}`);
    if (hire && /^\d{4}-\d{2}-\d{2}$/.test(hire)) await supabase.from("employees").update({ hire_date: hire }).eq("id", id);
    if (!raw) continue;
    const net = num(raw);
    if (Number.isNaN(net) || net <= 0) return { error: "Écrivez seulement des chiffres pour les salaires." };
    if (raw === str(fd, `before_${id}`)) continue;
    const { data: cur } = await supabase.from("employee_payroll").select("dependents, cnss").eq("employee_id", id).maybeSingle<{ dependents: number; cnss: boolean }>();
    const dependents = cur?.dependents ?? 0, cnss = cur?.cnss ?? true;
    const { data: pct } = await supabase.rpc("seniority_pct", { p_hire: hire ?? null, p_at: new Date().toISOString().slice(0, 10) });
    const { data, error } = await supabase.rpc("payroll_from_net", { p_net: net, p_dependents: dependents, p_cnss: cnss, p_pct: Number(pct ?? 0) });
    if (error) return fail(error);
    const r = data as { base_gross: number; transport: number; panier: number };
    const { error: e2 } = await supabase.from("employee_payroll").upsert({
      employee_id: id, base_gross: Number(r.base_gross), transport: Number(r.transport), panier: Number(r.panier), dependents, cnss, net_target: net, updated_at: new Date().toISOString(),
    });
    if (e2) return fail(e2);
    n++;
  }
  revalidatePath("/paie/salaires");
  revalidatePath("/paie");
  return { ok: `${n} salaire(s) enregistré(s). Étape suivante : « Paie », puis « Préparer ».` };
}

/** Réglage par employé : peut-il voir ses bulletins publiés ? */
export async function setShowSlips(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  const id = str(fd, "employee_id");
  if (!id) return { error: "Employé introuvable." };
  const show = str(fd, "show") === "1";
  const supabase = await createClient();
  const { error } = await supabase.from("employee_payroll").update({ show_slips: show }).eq("employee_id", id);
  if (error) return fail(error);
  revalidatePath("/paie/salaires");
  return { ok: show ? "Il/elle voit maintenant ses bulletins." : "Ses bulletins sont cachés." };
}
