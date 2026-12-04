import Link from "next/link";
import { Briefcase, FileText, Plane, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { REQUEST_KIND, REQUEST_STATUS, monthLabel, type EmployeeRequest, type Payslip } from "@/lib/payroll";
import { askAttestation } from "./actions";

export const metadata = { title: "Mes demandes" };

/** Demandes de l'employé : congé, attestation de travail, attestation de salaire ; et ses bulletins de paie. */
export default async function RequestsPage() {
  const s = await requireSession();
  const owner = s.can("finance.view");
  const supabase = await createClient();
  const [{ data: mine }, { data: slips }, { data: team }, { data: staff }] = await Promise.all([
    supabase.from("employee_requests").select("*").eq("employee_id", s.employee.id).order("created_at", { ascending: false }).limit(20),
    supabase.from("payslips").select("id, period, status").eq("employee_id", s.employee.id).eq("status", "publie").order("period", { ascending: false }).limit(24),
    owner ? supabase.from("employee_requests").select("*").neq("employee_id", s.employee.id).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    owner ? supabase.from("employees").select("id, first_name, last_name") : Promise.resolve({ data: [] }),
  ]);
  const people = new Map(((staff ?? []) as { id: string; first_name: string; last_name: string }[]).map((p) => [p.id, p]));
  const teamReqs = (team ?? []) as EmployeeRequest[];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Mes demandes" subtitle="Congé, attestations et bulletins de paie." />

      <div className="grid gap-3 sm:grid-cols-3">
        <Link href="/conges" className="flex flex-col items-center gap-2 rounded-2xl bg-teal-50 px-4 py-6 text-center text-lg font-bold text-teal-700 ring-2 ring-teal-200 hover:bg-teal-100">
          <Plane className="h-8 w-8" /> Demander un congé
        </Link>
        {(["attestation_travail", "attestation_salaire"] as const).map((k) => (
          <ActionForm key={k} action={askAttestation}>
            <input type="hidden" name="kind" value={k} />
            <SubmitButton className={`h-full w-full flex-col gap-2 rounded-2xl px-4 py-6 text-lg font-bold ring-2 ${k === "attestation_travail" ? "bg-plum-50 text-plum-700 ring-plum-200 hover:bg-plum-100" : "bg-rose-50 text-rose-700 ring-rose-200 hover:bg-rose-100"}`} variant="ghost">
              {k === "attestation_travail" ? <Briefcase className="h-8 w-8" /> : <Wallet className="h-8 w-8" />} {REQUEST_KIND[k]}
            </SubmitButton>
          </ActionForm>
        ))}
      </div>

      {owner && teamReqs.length > 0 && (
        <Card>
          <CardHeader title="Demandes de l'équipe" tone="clay" subtitle={`${teamReqs.filter((r) => r.status === "en_attente").length} en attente`} />
          <ul className="divide-y-2 divide-line">
            {teamReqs.map((r) => (
              <li key={r.id}><Link href={`/demandes/${r.id}`} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-sand-50">
                <span className="flex-1 font-semibold">{fullName(people.get(r.employee_id))} · {REQUEST_KIND[r.kind]}</span>
                <span className="text-xs text-ink-500">{formatDate(r.created_at.slice(0, 10))}</span>
                <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
              </Link></li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader title="Mes attestations" icon={<FileText />} tone="plum" />
        {(mine ?? []).length === 0 ? <p className="px-5 py-4 text-ink-500">Aucune demande pour l&apos;instant.</p> : (
          <ul className="divide-y-2 divide-line">
            {((mine ?? []) as EmployeeRequest[]).map((r) => (
              <li key={r.id}><Link href={`/demandes/${r.id}`} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-sand-50">
                <span className="flex-1 font-semibold">{REQUEST_KIND[r.kind]}</span>
                <span className="text-xs text-ink-500">demandée le {formatDate(r.created_at.slice(0, 10))}</span>
                <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
              </Link></li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Mes bulletins de paie" icon={<Wallet />} tone="sage" />
        {(slips ?? []).length === 0 ? <p className="px-5 py-4 text-ink-500">Pas encore de bulletin.</p> : (
          <ul className="divide-y-2 divide-line">
            {((slips ?? []) as Pick<Payslip, "id" | "period">[]).map((p) => (
              <li key={p.id}><Link href={`/paie/${p.id}`} className="flex items-center justify-between px-5 py-3 font-semibold capitalize hover:bg-sand-50">{monthLabel(p.period)}<span className="text-sm font-bold text-sage-700">Ouvrir / télécharger</span></Link></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
