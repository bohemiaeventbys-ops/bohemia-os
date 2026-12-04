import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dh, type EmployeePayroll, type PayCalc } from "@/lib/payroll";
import { savePayroll, savePayrollQuick, setShowSlips } from "../actions";

export const metadata = { title: "Salaires" };

/** Salaire de chaque employé : tapez le brut, ou seulement le net voulu (le brut est calculé). */
export default async function SalariesPage() {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const [{ data: emps }, { data: pays }] = await Promise.all([
    supabase.from("employees").select("id, first_name, last_name, hire_date").eq("status", "actif").order("first_name"),
    supabase.from("employee_payroll").select("*"),
  ]);
  const payMap = new Map(((pays ?? []) as EmployeePayroll[]).map((p) => [p.employee_id, p]));
  const calcs = await Promise.all(((emps ?? []) as { id: string }[]).map(async (e) => {
    const p = payMap.get(e.id);
    if (!p || !Number(p.base_gross)) return [e.id, null] as const;
    const { data } = await supabase.rpc("payroll_calc", { p_gross: p.base_gross, p_dependents: p.dependents, p_cnss: p.cnss, p_non_taxable: Number(p.transport) + Number(p.panier ?? 0), p_deductions: 0 });
    return [e.id, data as PayCalc] as const;
  }));
  const calcMap = new Map(calcs);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow={<Link href="/paie" className="hover:underline">Paie</Link>} title="Salaires des employés"
        subtitle="Tapez le net de chacun : on calcule tout (base au SMIG, transport, panier, CNSS, AMO, IR). Vous pouvez aussi corriger le détail." />
      <Card className="ring-2 ring-sage-300">
        <ActionForm action={savePayrollQuick} className="space-y-3 p-5">
          <p className="text-lg font-bold text-sage-700">✍️ Saisie rapide : tous les salaires d&apos;un coup</p>
          <p className="text-sm text-ink-500">Une ligne par employé : le salaire NET et, si besoin, la date d&apos;entrée. Puis un seul bouton.</p>
          <div className="divide-y divide-line rounded-xl ring-1 ring-line">
            {((emps ?? []) as { id: string; first_name: string; last_name: string; hire_date: string | null }[]).map((e) => {
              const p = payMap.get(e.id);
              const before = p?.net_target != null ? String(p.net_target) : "";
              return (
                <div key={e.id} className="grid grid-cols-[1fr_7rem] items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_8rem_10rem]">
                  <input type="hidden" name="emp" value={e.id} /><input type="hidden" name={`before_${e.id}`} value={before} />
                  <span className="font-semibold">{e.first_name} {e.last_name}</span>
                  <Input name={`net_${e.id}`} inputMode="decimal" defaultValue={before} placeholder="Net" aria-label={`Net de ${e.first_name}`} className="text-center font-bold" />
                  <Input name={`hire_${e.id}`} type="date" defaultValue={e.hire_date ?? ""} aria-label={`Date d'entrée de ${e.first_name}`} className="col-span-2 sm:col-span-1" />
                </div>
              );
            })}
          </div>
          <SubmitButton size="lg" variant="success" className="w-full">Enregistrer tous les salaires</SubmitButton>
        </ActionForm>
      </Card>
      {((emps ?? []) as { id: string; first_name: string; last_name: string; hire_date: string | null }[]).map((e) => {
        const p = payMap.get(e.id);
        const c = calcMap.get(e.id);
        return (
          <Card key={e.id}>
            <ActionForm action={savePayroll} className="space-y-3 p-5">
              <input type="hidden" name="employee_id" value={e.id} />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-lg font-bold">{e.first_name} {e.last_name}</p>
                {c && <p className="text-sm text-ink-600">Base {dh(c.gross)} · CNSS {dh(c.cnss)} · AMO {dh(c.amo)} · IR {dh(c.ir)} → <b className="text-sage-700">Net {dh(Math.ceil(c.net))}</b></p>}
              </div>
              <input type="hidden" name="net_before" value={p?.net_target != null ? String(p.net_target) : ""} />
              <div className="flex flex-wrap gap-3">
                <label className="block w-44"><span className="label">Salaire NET voulu (DH)</span><Input name="net" inputMode="decimal" defaultValue={p?.net_target != null ? String(p.net_target) : ""} placeholder="ex. 4500" className="text-lg font-bold" /></label>
                <label className="block w-44"><span className="label">Entré(e) le</span><Input name="hire_date" type="date" defaultValue={e.hire_date ?? ""} /></label>
              </div>
              <details className="rounded-xl bg-sand-50 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-plum-700">Détail (calculé à partir du net)</summary>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <label><span className="label">Base brute</span><Input name="base_gross" inputMode="decimal" defaultValue={p ? String(p.base_gross) : ""} /></label>
                  <label><span className="label">Transport</span><Input name="transport" inputMode="decimal" defaultValue={p ? String(p.transport) : "0"} /></label>
                  <label><span className="label">Panier</span><Input name="panier" inputMode="decimal" defaultValue={p ? String(p.panier ?? 0) : "0"} /></label>
                  <label><span className="label">Personnes à charge</span><Input name="dependents" type="number" min={0} max={6} defaultValue={p?.dependents ?? 0} /></label>
                  <label className="flex items-center gap-2 pt-6"><input type="checkbox" name="cnss" defaultChecked={p?.cnss ?? true} className="h-5 w-5" /> Déclaré CNSS</label>
                </div>
              </details>
              <SubmitButton>Enregistrer</SubmitButton>
            </ActionForm>
            {p && (
              <ActionForm action={setShowSlips} className="border-t border-line px-5 py-3">
                <input type="hidden" name="employee_id" value={e.id} /><input type="hidden" name="show" value={(p as EmployeePayroll & { show_slips?: boolean }).show_slips ? "0" : "1"} />
                <button className={`rounded-full px-4 py-2 text-sm font-bold ring-2 ${(p as EmployeePayroll & { show_slips?: boolean }).show_slips ? "bg-sage-100 text-sage-700 ring-sage-300" : "bg-clay-100 text-clay-700 ring-clay-300"}`}>
                  {(p as EmployeePayroll & { show_slips?: boolean }).show_slips ? "👁️ Voit ses bulletins · cacher" : "🙈 Ne voit pas ses bulletins · montrer"}
                </button>
              </ActionForm>
            )}
          </Card>
        );
      })}
    </div>
  );
}
