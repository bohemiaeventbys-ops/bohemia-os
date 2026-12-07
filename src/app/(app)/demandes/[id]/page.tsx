import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { REQUEST_KIND, REQUEST_STATUS, dh, type EmployeeRequest } from "@/lib/payroll";
import { generateAttestation } from "../actions";

export const metadata = { title: "Attestation" };

/** Attestation de travail ou de salaire : générée par la propriétaire, imprimable par l'employé. */
export default async function AttestationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from("employee_requests").select("*").eq("id", id).maybeSingle<EmployeeRequest>();
  if (!data) notFound();
  const r = data;
  const owner = s.can("finance.view");
  const { data: emp } = await supabase.from("employees").select("first_name, last_name").eq("id", r.employee_id).maybeSingle<{ first_name: string; last_name: string }>();
  const d = r.doc as Record<string, string | number | null>;
  const name = `${d.first_name ?? ""} ${d.last_name ?? ""}`.trim();
  const salary = r.kind === "attestation_salaire";

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="flex items-center gap-3 text-sm">
          <Link href="/demandes" className="link">← Demandes</Link>
          <b>{REQUEST_KIND[r.kind]} · {fullName(emp)}</b>
          <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
        </span>
        {r.status === "prete" && <PrintButton />}
      </div>

      {owner && r.status !== "prete" && (
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-2xl bg-plum-50 p-4 ring-2 ring-plum-200 print:hidden">
          <p className="flex-1 text-sm">Les informations viennent de la fiche de l&apos;employé (CIN, poste, date d&apos;embauche{salary ? ", salaire" : ""}). Vérifiez-les dans Équipe avant.</p>
          <ActionForm action={generateAttestation}><input type="hidden" name="id" value={r.id} /><SubmitButton size="lg" variant="success">Générer l&apos;attestation</SubmitButton></ActionForm>
          {r.status === "en_attente" && <ActionForm action={generateAttestation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="accept" value="non" /><SubmitButton variant="secondary">Refuser</SubmitButton></ActionForm>}
        </div>
      )}
      {owner && r.status === "prete" && (
        <div className="mx-auto max-w-3xl print:hidden"><ActionForm action={generateAttestation}><input type="hidden" name="id" value={r.id} /><SubmitButton variant="ghost">Mettre à jour avec la fiche actuelle</SubmitButton></ActionForm></div>
      )}

      {r.status === "en_attente" && !owner && <p className="mx-auto max-w-3xl rounded-2xl bg-ochre-50 p-4 text-center font-semibold text-ochre-700">Demande envoyée le {formatDate(r.created_at.slice(0, 10))}. Vous serez prévenu(e) quand elle est prête.</p>}
      {r.status === "refusee" && <p className="mx-auto max-w-3xl rounded-2xl bg-clay-50 p-4 text-center font-semibold text-clay-700">Demande refusée. Parlez-en à la direction.</p>}

      {r.status === "prete" && (
        <article className="card mx-auto max-w-3xl space-y-8 bg-white p-8 text-[14px] leading-relaxed sm:p-14 print:max-w-none print:border-0 print:p-0 print:shadow-none">
          <header className="flex items-start justify-between gap-6 border-b-4 border-[#E5399B] pb-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" decoding="async" src="/logo-bohemia.png" alt="Bohemia Events" className="h-20 w-auto" />
            <div className="text-right text-xs text-ink-500">
              <p className="text-sm font-bold text-ink">{d.company ?? "Bohemia Events"}</p>
              {d.address && <p className="whitespace-pre-line">{String(d.address)}</p>}
              {d.ice && <p>ICE : {d.ice}</p>}
              {d.rc && <p>RC : {d.rc}</p>}
            </div>
          </header>
          <h1 className="text-center text-2xl font-bold uppercase tracking-wider">{salary ? "Attestation de salaire" : "Attestation de travail"}</h1>
          <div className="space-y-4">
            <p>Nous soussignés, <b>{d.company ?? "Bohemia Events"}</b>, attestons par la présente que :</p>
            <p className="rounded-xl bg-sand-50 p-4 print:border print:border-line">
              <b>{d.last_name ? `${String(d.last_name).toUpperCase()} ${d.first_name}` : name}</b><br />
              {d.cin && <>Titulaire de la CIN n° <b>{d.cin}</b><br /></>}
              {d.cnss_number && <>Immatriculé(e) à la CNSS sous le n° <b>{d.cnss_number}</b><br /></>}
            </p>
            <p>
              est employé(e) au sein de notre société{d.hire_date ? <> depuis le <b>{formatDate(String(d.hire_date))}</b></> : null}
              {d.job_title ? <> en qualité de <b>{d.job_title}</b></> : null}
              {d.contract ? <>, dans le cadre d&apos;un contrat <b>{d.contract}</b></> : null}, et y exerce à ce jour.
            </p>
            {salary && (
              <p>Il/elle perçoit un salaire mensuel brut de <b>{dh(d.gross)}</b>{d.net != null ? <>, soit un salaire net de <b>{dh(d.net)}</b></> : null}.</p>
            )}
            <p>La présente attestation est délivrée à l&apos;intéressé(e), sur sa demande, pour servir et valoir ce que de droit.</p>
          </div>
          <div className="flex justify-end pt-6">
            <div className="text-center">
              <p>Fait à Casablanca, le {formatDate(String(d.date ?? r.done_at?.slice(0, 10) ?? ""))}</p>
              <p className="mt-2 font-semibold">{d.signatory ?? "La Direction"}</p>
              <div className="mt-2 h-24 w-56 rounded-lg border border-dashed border-line" />
              <p className="text-xs text-ink-400">Signature et cachet</p>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
