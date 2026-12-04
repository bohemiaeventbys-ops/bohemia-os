import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dh, type EmployeePayroll, type PayCalc } from "@/lib/payroll";
import { savePayroll } from "../actions";

export const metadata = { title: "Salaires" };

/** Salaire de chaque employé : tapez le brut, ou seulement le net voulu (le brut est calculé). */
export default async function SalariesPage() {
  await requirePerm("finance.view");
  const supabase = await createClient();
  const [{ data: emps }, { data: pays }] = await Promise.all([
    supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name"),
    supabase.from("employee_payroll").select("*"),
  ]);
  const payMap = new Map(((pays ?? []) as EmployeePayroll[]).map((p) => [p.employee_id, p]));
  const calcs = await Promise.all(((emps ?? []) as { id: string }[]).map(async (e) => {
    const p = payMap.get(e.id);
    if (!p || !Number(p.base_gross)) return [e.id, null] as const;
    const { data } = await supabase.rpc("payroll_calc", { p_gross: p.base_gross, p_dependents: p.dependents, p_cnss: p.cnss, p_non_taxable: p.transport, p_deductions: 0 });
    return [e.id, data as PayCalc] as const;
  }));
  const calcMap = new Map(calcs);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow={<Link href="/paie" className="hover:underline">Paie</Link>} title="Salaires des employés"
        subtitle="Tapez le salaire brut. Si vous ne connaissez que le net, laissez le brut vide et tapez le net : le brut est calculé." />
      {((emps ?? []) as { id: string; first_name: string; last_name: string }[]).map((e) => {
        const p = payMap.get(e.id);
        const c = calcMap.get(e.id);
        return (
          <Card key={e.id}>
            <ActionForm action={savePayroll} className="space-y-3 p-5">
              <input type="hidden" name="employee_id" value={e.id} />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-lg font-bold">{e.first_name} {e.last_name}</p>
                {c && <p className="text-sm text-ink-600">CNSS {dh(c.cnss)} · AMO {dh(c.amo)} · IR {dh(c.ir)} → <b className="text-sage-700">Net {dh(c.net)}</b></p>}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <label><span className="label">Brut (DH)</span><Input name="base_gross" inputMode="decimal" defaultValue={p && Number(p.base_gross) ? String(p.base_gross) : ""} placeholder="ex. 6000" /></label>
                <label><span className="label">ou Net voulu</span><Input name="net" inputMode="decimal" placeholder="ex. 5000" /></label>
                <label><span className="label">Transport / mois</span><Input name="transport" inputMode="decimal" defaultValue={p ? String(p.transport) : "0"} /></label>
                <label><span className="label">Enfants / à charge</span><Input name="dependents" type="number" min={0} max={6} defaultValue={p?.dependents ?? 0} /></label>
                <label className="flex items-center gap-2 pt-6"><input type="checkbox" name="cnss" defaultChecked={p?.cnss ?? true} className="h-5 w-5" /> Déclaré CNSS</label>
              </div>
              <SubmitButton>Enregistrer</SubmitButton>
            </ActionForm>
          </Card>
        );
      })}
    </div>
  );
}
