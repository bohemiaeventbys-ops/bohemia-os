import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import type { Company } from "@/lib/clients";
import { dh, monthLabel, type Payslip } from "@/lib/payroll";
import { deleteSlip, publishSlips, saveSlip } from "../actions";

export const metadata = { title: "Bulletin de paie" };

/** Bulletin de paie : la propriétaire le vérifie et le publie ; l'employé voit et imprime seulement le sien. */
export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from("payslips").select("*").eq("id", id).maybeSingle<Payslip>();
  if (!data) notFound();
  const p = data;
  const owner = s.can("finance.view");
  const { data: company } = await supabase.from("company_settings").select("*").single<Company>();
  const c = p.calc;
  const i = p.info;
  const draft = p.status === "brouillon";
  const gross = Number(c.gross);
  const rows: [string, string, string, number | null, number | null][] = [
    ["Salaire de base", `${Number(p.days_worked)} j`, "", Number(p.base_gross), null],
    ...(Number(p.overtime) ? [["Heures supplémentaires", "", "", Number(p.overtime), null] as [string, string, string, number, null]] : []),
    ...(Number(p.bonus) ? [["Primes", "", "", Number(p.bonus), null] as [string, string, string, number, null]] : []),
    ["Salaire brut imposable", "", "", gross, null],
    ...(p.cnss_on ? [
      ["CNSS (prestations sociales)", dh(Math.min(gross, 6000)), "4,48 %", null, Number(c.cnss)] as [string, string, string, null, number],
      ["AMO", dh(gross), "2,26 %", null, Number(c.amo)] as [string, string, string, null, number],
    ] : []),
    ["Frais professionnels (déduits du revenu imposable)", "", gross <= 6500 ? "35 %" : "25 %", null, null],
    ["Revenu net imposable", dh(c.net_taxable), "", null, null],
    ["Impôt sur le revenu (IR)", "", p.dependents ? `${p.dependents} pers. à charge` : "", null, Number(c.ir)],
    ...(Number(p.non_taxable) ? [["Indemnités non imposables (transport…)", "", "", Number(p.non_taxable), null] as [string, string, string, number, null]] : []),
    ...(Number(p.deductions) ? [["Avances / retenues", "", "", null, Number(p.deductions)] as [string, string, string, null, number]] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="flex items-center gap-3 text-sm">
          <Link href={owner ? `/paie?mois=${p.period.slice(0, 7)}` : "/demandes"} className="link">← Retour</Link>
          <Badge tone={draft ? "ochre" : "sage"}>{draft ? "À vérifier (pas encore visible par l'employé)" : "Publié"}</Badge>
        </span>
        <PrintButton />
      </div>

      {owner && draft && (
        <div className="mx-auto max-w-4xl space-y-3 rounded-2xl bg-plum-50 p-4 ring-2 ring-plum-200 print:hidden">
          <ActionForm action={saveSlip} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <input type="hidden" name="id" value={p.id} />
            <label><span className="label">Salaire de base</span><Input name="base_gross" inputMode="decimal" defaultValue={String(p.base_gross)} /></label>
            <label><span className="label">Primes</span><Input name="bonus" inputMode="decimal" defaultValue={String(p.bonus)} /></label>
            <label><span className="label">Heures sup. (DH)</span><Input name="overtime" inputMode="decimal" defaultValue={String(p.overtime)} /></label>
            <label><span className="label">Transport / panier</span><Input name="non_taxable" inputMode="decimal" defaultValue={String(p.non_taxable)} /></label>
            <label><span className="label">Avance à retenir</span><Input name="deductions" inputMode="decimal" defaultValue={String(p.deductions)} /></label>
            <label><span className="label">Jours travaillés</span><Input name="days_worked" inputMode="decimal" defaultValue={String(p.days_worked)} /></label>
            <label><span className="label">Personnes à charge</span><Input name="dependents" type="number" min={0} max={6} defaultValue={p.dependents} /></label>
            <label className="flex items-center gap-2 pt-6"><input type="checkbox" name="cnss_on" defaultChecked={p.cnss_on} className="h-5 w-5" /> CNSS / AMO</label>
            <label className="col-span-2 sm:col-span-4"><span className="label">Note sur le bulletin</span><Input name="note" defaultValue={p.note ?? ""} /></label>
            <div className="col-span-2 sm:col-span-4"><SubmitButton size="lg">Recalculer</SubmitButton></div>
          </ActionForm>
          <div className="flex flex-wrap gap-2 border-t border-plum-200 pt-3">
            <ActionForm action={publishSlips}><input type="hidden" name="id" value={p.id} /><SubmitButton variant="success">Publier à l&apos;employé</SubmitButton></ActionForm>
            <ActionForm action={deleteSlip}><input type="hidden" name="id" value={p.id} /><SubmitButton variant="ghost">Supprimer ce bulletin</SubmitButton></ActionForm>
          </div>
        </div>
      )}

      <article className="card mx-auto max-w-4xl space-y-5 bg-white p-6 text-[12px] leading-snug sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b-4 border-[#E5399B] pb-3">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-bohemia.png" alt="Bohemia Events" className="h-14 w-auto" />
            <p className="mt-1 font-bold">{company?.legal_name ?? "Bohemia Events"}</p>
            {company?.address && <p className="whitespace-pre-line text-ink-500">{company.address}</p>}
            <p className="text-ink-500">{[company?.ice && `ICE ${company.ice}`, company?.rc && `RC ${company.rc}`].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold uppercase text-[#1FA9C9]">Bulletin de paie</p>
            <p className="text-base font-semibold capitalize">{monthLabel(p.period)}</p>
          </div>
        </header>
        <section className="grid grid-cols-2 gap-2 rounded-xl bg-sand-50 p-3 sm:grid-cols-3 print:border print:border-line">
          {([["Nom", `${(i.last_name ?? "").toUpperCase()} ${i.first_name ?? ""}`], ["Fonction", i.job_title], ["Date d'embauche", i.hire_date ? formatDate(i.hire_date) : null],
            ["CIN", i.cin], ["N° CNSS", i.cnss_number], ["Contrat", i.contract]] as [string, string | null | undefined][]).map(([k, v]) => (
            <div key={k}><p className="text-[10px] uppercase tracking-wider text-ink-400">{k}</p><p className="font-semibold">{v || "—"}</p></div>
          ))}
        </section>
        <table className="w-full border-collapse">
          <thead><tr className="bg-[#3F459C] text-left text-white"><th className="px-2 py-1.5">Rubrique</th><th className="px-2">Base</th><th className="px-2">Taux</th><th className="px-2 text-right">Gains</th><th className="px-2 text-right">Retenues</th></tr></thead>
          <tbody>
            {rows.map(([label, base, rate, gain, ret], k) => (
              <tr key={k} className="border-b border-line odd:bg-ivory/50">
                <td className="px-2 py-1.5">{label}</td><td className="px-2 tabular-nums">{base}</td><td className="px-2">{rate}</td>
                <td className="px-2 text-right tabular-nums">{gain != null ? dh(gain) : ""}</td><td className="px-2 text-right tabular-nums">{ret != null ? dh(ret) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-sage-200 bg-sage-50 px-4 py-3 print:bg-white">
          <span className="text-base font-bold">NET À PAYER</span>
          <span className="text-2xl font-bold tabular-nums">{dh(c.net)}</span>
        </section>
        {owner && (
          <p className="text-[11px] text-ink-500">Charges patronales : CNSS {dh(c.employer_cnss)} · Allocations familiales {dh(c.employer_af)} · Formation pro {dh(c.employer_tfp)} · AMO {dh(c.employer_amo)} = <b>{dh(c.employer_total)}</b></p>
        )}
        {p.note && <p className="italic">{p.note}</p>}
        <footer className="grid grid-cols-2 gap-6 pt-4 text-[11px]">
          <div><p>Paiement : {i.rib ? "virement" : "—"}</p><p className="text-ink-400">Conservez ce bulletin sans limitation de durée.</p></div>
          <div className="text-right"><p className="font-semibold">Signature et cachet de l&apos;employeur</p><div className="ml-auto mt-1 h-16 w-48 rounded border border-dashed border-line" /></div>
        </footer>
      </article>
    </div>
  );
}
