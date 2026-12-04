import Link from "next/link";
import { Users, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { buttonClass } from "@/components/ui/button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { dh, monthLabel, type Payslip } from "@/lib/payroll";
import { Input, Select } from "@/components/ui/field";
import { prepareMonth, prepareRange, publishSlips } from "./actions";

export const metadata = { title: "Paie" };

/** Bulletins de paie du mois (propriétaire seule). */
export default async function PayPage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  await requirePerm("finance.view");
  const sp = await searchParams;
  const month = sp.mois && /^\d{4}-\d{2}$/.test(sp.mois) ? sp.mois : todayISO().slice(0, 7);
  const supabase = await createClient();
  const { data } = await supabase.from("payslips").select("*").eq("period", `${month}-01`);
  const { data: emps } = await supabase.from("employees").select("id, first_name, last_name").eq("status", "actif").order("first_name");
  const slips = ((data ?? []) as Payslip[]).sort((a, b) => (a.info.first_name ?? "").localeCompare(b.info.first_name ?? ""));
  const drafts = slips.filter((p) => p.status === "brouillon");
  const tot = (k: "gross" | "net_paid" | "employer_total") => slips.reduce((s, p) => s + Number(p.calc?.[k] ?? 0), 0);
  const prev = new Date(`${month}-01T00:00:00Z`); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const next = new Date(`${month}-01T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Paie" subtitle="Les bulletins du mois. Visible par vous seule ; chaque employé voit seulement son bulletin publié."
        actions={<Link href="/paie/salaires" className={buttonClass("secondary", "lg")}><Users className="h-5 w-5" /> Salaires des employés</Link>} />
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-plum-50 px-4 py-3 ring-2 ring-plum-200">
        <Link href={`/paie?mois=${prev.toISOString().slice(0, 7)}`} className="rounded-xl bg-paper px-4 py-2 font-bold">←</Link>
        <p className="text-xl font-bold capitalize text-plum-700">{monthLabel(`${month}-01`)}</p>
        <Link href={`/paie?mois=${next.toISOString().slice(0, 7)}`} className="rounded-xl bg-paper px-4 py-2 font-bold">→</Link>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <ActionForm action={prepareMonth}><input type="hidden" name="month" value={month} /><SubmitButton size="lg"><Wallet className="h-5 w-5" /> Préparer les bulletins du mois</SubmitButton></ActionForm>
          {drafts.length > 0 && (
            <ActionForm action={publishSlips}>
              {drafts.map((p) => <input key={p.id} type="hidden" name="id" value={p.id} />)}
              <SubmitButton size="lg" variant="success">Publier {drafts.length} bulletin(s) aux employés</SubmitButton>
            </ActionForm>
          )}
          <p className="w-full text-sm text-ink-500">Préparés automatiquement le 25 de chaque mois. Vérifiez (primes, avances, jours), puis publiez.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Mois passés" tone="plum" subtitle="Préparer d'un coup plusieurs mois pour un employé (ex. de janvier à novembre)." />
        <ActionForm action={prepareRange} className="flex flex-wrap items-end gap-3 px-5 py-4">
          <label className="block"><span className="label">Employé</span>
            <Select name="employee_id" required defaultValue="">
              <option value="" disabled>Choisir…</option>
              {((emps ?? []) as { id: string; first_name: string; last_name: string }[]).map((e) => <option key={e.id} value={e.id}>{e.first_name} {e.last_name}</option>)}
            </Select>
          </label>
          <label className="block"><span className="label">De</span><Input name="from" type="month" defaultValue={`${month.slice(0, 4)}-01`} /></label>
          <label className="block"><span className="label">À</span><Input name="to" type="month" defaultValue={month} /></label>
          <SubmitButton size="lg">Préparer</SubmitButton>
        </ActionForm>
      </Card>

      {slips.length > 0 ? (
        <Card>
          <CardHeader title={`${slips.length} bulletin(s)`} tone="sage" subtitle={`Brut ${dh(tot("gross"))} · Net à payer ${dh(tot("net_paid"))} · Charges patronales ${dh(tot("employer_total"))}`} />
          <ul className="divide-y-2 divide-line">
            {slips.map((p) => (
              <li key={p.id}><Link href={`/paie/${p.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-sand-50">
                <span className="flex-1 font-semibold">{p.info.first_name} {p.info.last_name}</span>
                <span className="text-sm tabular-nums text-ink-500">Brut {dh(p.calc.gross)}</span>
                <span className="font-bold tabular-nums">Net {dh(p.calc.net_paid ?? p.calc.net)}</span>
                <Badge tone={p.status === "publie" ? "sage" : "ochre"}>{p.status === "publie" ? "Publié" : "À vérifier"}</Badge>
              </Link></li>
            ))}
          </ul>
        </Card>
      ) : <p className="rounded-2xl bg-ivory p-6 text-center text-ink-500">Aucun bulletin pour ce mois. Renseignez les salaires, puis « Préparer les bulletins du mois ».</p>}
    </div>
  );
}
