import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Input } from "@/components/ui/field";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Company } from "@/lib/clients";
import { monthLabel, type Payslip } from "@/lib/payroll";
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
  const base = Number(c.base_paid ?? p.base_gross);
  const taxable = Number(c.gross);
  const daily = Number(p.base_gross) / 26;
  const n2 = (v: number) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  const n4 = (v: number) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(v);
  type Row = { no: string; label: string; nb?: string; base?: string; rate?: string; gain?: number; ret?: number; prate?: string; pret?: number; bold?: boolean; total?: boolean };
  const rows: Row[] = [
    { no: "1", label: "Salaire de base", nb: n2(Number(p.days_worked)), base: n2(daily), rate: n4(100), gain: base },
    ...(Number(p.seniority) ? [{ no: "10", label: `Prime d'ancienneté (${Number(p.seniority_pct)} %)`, base: n2(base), rate: n4(Number(p.seniority_pct)), gain: Number(p.seniority) }] : []),
    ...(Number(p.overtime) ? [{ no: "20", label: "Heures supplémentaires", gain: Number(p.overtime) }] : []),
    ...(Number(p.bonus) ? [{ no: "30", label: "Primes", gain: Number(p.bonus) }] : []),
    ...(Number(p.transport) ? [{ no: "302", label: "Indemnité de transport", gain: Number(p.transport) }] : []),
    ...(Number(p.panier) ? [{ no: "304", label: "Indemnité de panier", gain: Number(p.panier) }] : []),
    { no: "", label: "Total Brut", gain: Number(c.total_brut ?? taxable), total: true },
    ...(p.cnss_on ? [
      { no: "701", label: "Cotisation CNSS", base: n2(Math.min(taxable, 6000)), rate: n4(4.48), ret: Number(c.cnss), prate: n4(8.98), pret: Number(c.employer_cnss) },
      { no: "702", label: "Allocations familiales", base: n2(taxable), prate: n4(6.4), pret: Number(c.employer_af) },
      { no: "703", label: "Taxe de formation professionnelle", base: n2(taxable), prate: n4(1.6), pret: Number(c.employer_tfp) },
      { no: "709", label: "Cotisation A.M.O", base: n2(taxable), rate: n4(2.26), ret: Number(c.amo), prate: n4(4.11), pret: Number(c.employer_amo) },
    ] : []),
    { no: "795", label: "Frais Professionnels", base: n2(taxable), rate: n4(taxable <= 6500 ? 35 : 25), ret: Number(c.frais_pro), prate: n4(0), pret: 0 },
    { no: "", label: "Total Cotisations", ret: Number(c.cnss) + Number(c.amo) + Number(c.frais_pro), pret: Number(c.employer_total), total: true },
    { no: "780", label: "Impôt sur le revenu (IR)", base: n2(Number(c.net_taxable)), ret: Number(c.ir) },
    ...(p.dependents ? [{ no: "790", label: `Déduction personnes à charge (${p.dependents})`, gain: 0 }] : []),
    ...(Number(p.deductions) ? [{ no: "850", label: "Avances / retenues", ret: Number(p.deductions) }] : []),
    ...(Number(c.arrondi) ? [{ no: "996", label: "Arrondi du mois en cours", gain: Number(c.arrondi) }] : []),
  ];
  const end = new Date(`${p.period}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  const d2 = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  const endIso = end.toISOString().slice(0, 10);
  const hire = i.hire_date ? new Date(`${i.hire_date}T00:00:00Z`) : null;
  const months = hire ? Math.max(0, (end.getUTCFullYear() - hire.getUTCFullYear()) * 12 + end.getUTCMonth() - hire.getUTCMonth()) : 0;
  const green = "bg-[#9FD3B9]";
  const cell = "border border-[#5E6B66] px-1.5 py-1 align-top";
  const lab = "block text-center text-[10px] text-ink-600";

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
            <label className="col-span-2 sm:col-span-4"><span className="label">Net à payer voulu (mois complet) — laissez vide pour calculer depuis la base</span><Input name="net_target" inputMode="decimal" defaultValue={p.net_target != null ? String(p.net_target) : ""} className="text-lg font-bold" /></label>
            <label><span className="label">Salaire de base</span><Input name="base_gross" inputMode="decimal" defaultValue={String(p.base_gross)} /></label>
            <label><span className="label">Primes</span><Input name="bonus" inputMode="decimal" defaultValue={String(p.bonus)} /></label>
            <label><span className="label">Heures sup. (DH)</span><Input name="overtime" inputMode="decimal" defaultValue={String(p.overtime)} /></label>
            <label><span className="label">Transport</span><Input name="transport" inputMode="decimal" defaultValue={String(p.transport ?? 0)} /></label>
            <label><span className="label">Panier</span><Input name="panier" inputMode="decimal" defaultValue={String(p.panier ?? 0)} /></label>
            <label><span className="label">Avance à retenir</span><Input name="deductions" inputMode="decimal" defaultValue={String(p.deductions)} /></label>
            <label><span className="label">Jours travaillés (26 = mois complet)</span><Input name="days_worked" inputMode="decimal" defaultValue={String(p.days_worked)} /></label>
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

      <article translate="no" dir="ltr" className="card mx-auto max-w-4xl bg-white p-4 font-[Arial,sans-serif] text-[11px] leading-tight text-black sm:p-6 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <table className="w-full border-collapse">
          <tbody>
            <tr>
              <td className={`${cell} ${green} w-[33%] text-center text-lg font-bold tracking-wide`}>BULLETIN DE PAIE</td>
              <td className={cell} colSpan={3}>Période du : <b>{d2(p.period)}</b> &nbsp; au : <b>{d2(endIso)}</b></td>
              <td className={cell} colSpan={2}>Paiement le : <b>{d2(endIso)}</b> &nbsp; par : <b>{i.rib ? "Virement" : "Espèces"}</b></td>
            </tr>
            <tr>
              <td className={cell} rowSpan={3}>
                <p className="font-bold">{(company?.legal_name ?? "BOHEMIA EVENTS").toUpperCase()}</p>
                {company?.address && <p className="whitespace-pre-line">{company.address}</p>}
                <p className="mt-2">ICE : {company?.ice ?? ""}</p><p>RC : {company?.rc ?? ""}</p>
              </td>
              <td className={cell}><span className={lab}>Matricule</span>{i.matricule ?? ""}</td>
              <td className={cell}><span className={lab}>Catégorie</span>{i.contract ?? ""}</td>
              <td className={cell}><span className={lab}>Horaire</span>{n4(Number(p.hours ?? 191))}</td>
              <td className={cell}><span className={lab}>Ancienneté</span>{Math.floor(months / 12)} an(s) et {months % 12} mois</td>
              <td className={cell}><span className={lab}>N° de Sécurité Sociale</span>{i.cnss_number ?? ""}</td>
            </tr>
            <tr>
              <td className={cell} colSpan={3}><span className={lab}>Emploi occupé</span>{(i.job_title ?? "").toUpperCase()}</td>
              <td className={cell} colSpan={2}><span className={lab}>CIN</span>{i.cin ?? ""}</td>
            </tr>
            <tr>
              <td className={`${cell} ${green} h-20 px-6 py-3 text-[13px]`} colSpan={5}>
                <p className="font-semibold">{(i.last_name ?? "").toUpperCase()} {(i.first_name ?? "").toUpperCase()}</p>
                {i.address && <p className="mt-1 whitespace-pre-line uppercase">{i.address}</p>}
              </td>
            </tr>
            <tr><td className={cell} colSpan={6}>Commentaire : {p.note ?? ""}</td></tr>
          </tbody>
        </table>

        <table className="mt-2 w-full border-collapse">
          <thead>
            <tr className="text-center">
              <th className={cell} rowSpan={2}>N°</th><th className={`${cell} w-[30%]`} rowSpan={2}>Désignation</th><th className={cell} rowSpan={2}>Nombre</th><th className={cell} rowSpan={2}>Base</th>
              <th className={cell} colSpan={3}>Part salariale</th><th className={cell} colSpan={2}>Part patronale</th>
            </tr>
            <tr className="text-center"><th className={cell}>Taux</th><th className={cell}>Gain</th><th className={cell}>Retenue</th><th className={cell}>Taux</th><th className={cell}>Retenue</th></tr>
          </thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={k} className={r.total ? "font-semibold" : ""}>
                <td className="border-x border-[#5E6B66] px-1.5 py-0.5 text-right">{r.no}</td>
                <td className={`border-x border-[#5E6B66] px-1.5 py-0.5 ${r.total ? "text-center" : ""}`}>{r.label}</td>
                <td className="border-x border-[#5E6B66] px-1.5 text-right tabular-nums">{r.nb ?? ""}</td>
                <td className="border-x border-[#5E6B66] px-1.5 text-right tabular-nums">{r.base ?? ""}</td>
                <td className="border-x border-[#5E6B66] px-1.5 text-right tabular-nums">{r.rate ?? ""}</td>
                <td className={`border-x border-[#5E6B66] px-1.5 text-right tabular-nums ${r.total ? "border-t" : ""}`}>{r.gain != null && (r.gain || r.total) ? n2(r.gain) : r.gain === 0 ? "" : ""}</td>
                <td className={`border-x border-[#5E6B66] px-1.5 text-right tabular-nums ${r.total ? "border-t" : ""}`}>{r.ret != null ? n2(r.ret) : ""}</td>
                <td className="border-x border-[#5E6B66] px-1.5 text-right tabular-nums">{r.prate ?? ""}</td>
                <td className={`border-x border-[#5E6B66] px-1.5 text-right tabular-nums ${r.total ? "border-t" : ""}`}>{r.pret != null ? n2(r.pret) : ""}</td>
              </tr>
            ))}
            <tr className="h-40"><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /><td className="border-x border-b border-[#5E6B66]" /></tr>
          </tbody>
        </table>

        <table className="mt-2 w-full border-collapse text-center">
          <thead>
            <tr>
              <th className={cell}>Cumuls</th><th className={cell}>Salaire brut</th><th className={cell}>Net imposable</th><th className={cell}>Charges salariales</th>
              <th className={cell}>Charges patronales</th><th className={cell}>Heures travaillées</th><th className={cell}>Heures sup.</th><th className={`${cell} ${green} text-[13px]`}>NET A PAYER</th>
            </tr>
          </thead>
          <tbody>
            <tr className="tabular-nums">
              <td className={`${cell} text-left`}>Période</td><td className={cell}>{n2(taxable)}</td><td className={cell}>{n2(Number(c.net_taxable))}</td>
              <td className={cell}>{n2(Number(c.charges_salariales ?? Number(c.cnss) + Number(c.amo)))}</td><td className={cell}>{n2(Number(c.employer_total))}</td>
              <td className={cell}>{n2(Number(p.hours ?? 191) * Math.min(Number(p.days_worked), 26) / 26)}</td><td className={cell}>{n2(0)}</td>
              <td className={`${cell} text-base font-bold`}>{n2(Number(c.net_paid ?? c.net))}</td>
            </tr>
          </tbody>
        </table>
        <div className="mt-1 flex items-start justify-between gap-6">
          <p className="text-[10px]">Pour vous aider à faire valoir vos droits, conservez ce bulletin de paie sans limitation de durée.</p>
          <div className="text-center text-[10px]"><p className="font-semibold">Cachet et signature de l&apos;employeur</p><div className="mt-1 h-16 w-48 border border-dashed border-[#5E6B66]" /></div>
        </div>
      </article>
    </div>
  );
}
