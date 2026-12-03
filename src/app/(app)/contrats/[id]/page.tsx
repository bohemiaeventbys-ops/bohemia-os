import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSignature } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FormulaBox } from "../../evenements/[id]/formula-box";
import { ACTIVITY_CATS, loadEventActivities, usesQty } from "@/lib/activities";
import { loadEventExtras } from "@/lib/extras";
import type { QuoteLine } from "@/lib/clients";
import { saveContractAmounts } from "../actions";
import { PrintButton } from "@/components/print-button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { formatDate, formatDateTime } from "@/lib/dates";
import { CLIENT_DOCS_BUCKET, CONTRACT_STATUS, money2, type Client, type Company, type Contract, type Quote } from "@/lib/clients";
import type { EventRow } from "@/lib/types";
import { saveContract, setContractStatus } from "../../devis/actions";
import { ClientBlock, DocFooter, DocHeader, DocShell } from "../../devis/doc";

export const metadata = { title: "Contrat" };

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePerm(["finance.view", "quotes.make"]);
  const supabase = await createClient();
  const { data: c } = await supabase.from("contracts").select("*").eq("id", id).maybeSingle<Contract>();
  if (!c) notFound();
  const [{ data: company }, { data: client }, { data: event }, { data: quote }] = await Promise.all([
    supabase.from("company_settings").select("*").single<Company>(),
    c.client_id ? supabase.from("clients").select("*").eq("id", c.client_id).maybeSingle<Client>() : Promise.resolve({ data: null }),
    c.event_id ? supabase.from("events").select("*").eq("id", c.event_id).maybeSingle<EventRow>() : Promise.resolve({ data: null }),
    c.quote_id ? supabase.from("quotes").select("*").eq("id", c.quote_id).maybeSingle<Quote>() : Promise.resolve({ data: null }),
  ]);
  const evId = c.event_id;
  const [acts, extras, { data: ql }] = await Promise.all([
    evId ? loadEventActivities(supabase, evId) : Promise.resolve([] as Awaited<ReturnType<typeof loadEventActivities>>),
    evId ? loadEventExtras(supabase, evId, false) : Promise.resolve([] as Awaited<ReturnType<typeof loadEventExtras>>),
    c.quote_id ? supabase.from("quote_lines").select("*").eq("quote_id", c.quote_id).order("sort_order") : Promise.resolve({ data: [] }),
  ]);
  // Lignes du devis qui ne sont pas déjà des activités ou des extras (toujours sans prix)
  const known = new Set([...acts.map((x) => x.a.name.toLowerCase()), ...extras.map((x) => x.label.toLowerCase())]);
  const others = ((ql ?? []) as QuoteLine[]).filter((l) => !known.has(l.label.toLowerCase()) && !acts.some((x) => l.label.toLowerCase().startsWith(x.a.name.toLowerCase())));
  const total = c.total_mad != null ? Number(c.total_mad) : null;
  const deposit = c.deposit_mad != null ? Number(c.deposit_mad) : null;
  const blank = "……………… MAD";
  const body = c.body
    .replace(/\{\{total\}\}/g, total != null ? money2(total) : blank)
    .replace(/\{\{acompte\}\}/g, deposit != null ? money2(deposit) : blank);
  const urls = await signedUrls(supabase, CLIENT_DOCS_BUCKET, [c.signed_file_path]);
  const signed = c.signed_file_path ? urls.get(c.signed_file_path) : undefined;
  const ev = event as EventRow | null;

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="flex items-center gap-3 text-sm">
          {quote && <Link href={`/devis/${quote.id}`} className="link">← Devis {quote.number}</Link>}
          <Badge tone={CONTRACT_STATUS[c.status].tone}>{CONTRACT_STATUS[c.status].label}</Badge>
        </span>
        <PrintButton />
      </div>

      <Card className="mx-auto max-w-4xl print:hidden">
        <CardHeader icon={<FileSignature />} tone="rose" title="Où en est le contrat ?" subtitle="Imprimez-le ou enregistrez-le en PDF, faites-le signer, puis ajoutez la photo du contrat signé." />
        <CardBody className="flex flex-wrap items-end gap-3">
          {c.status === "brouillon" && (
            <ActionForm action={setContractStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="envoye" /><SubmitButton size="lg">Envoyé au client</SubmitButton></ActionForm>
          )}
          {c.status !== "signe" && c.status !== "annule" && (
            <ActionForm action={setContractStatus} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="signe" />
              <label className="text-sm"><span className="label">Photo ou PDF du contrat signé</span><input type="file" name="file" accept="image/*,application/pdf" capture="environment" className="block text-sm" /></label>
              <SubmitButton size="lg" variant="success">Contrat signé</SubmitButton>
            </ActionForm>
          )}
          {c.status === "signe" && <p className="text-sm">Signé le {formatDate(c.signed_at)}. {signed && <a href={signed} target="_blank" rel="noreferrer" className="link">Voir le contrat signé</a>}</p>}
        </CardBody>
        {c.status !== "signe" && (
          <CardBody className="border-t border-line">
            <ActionForm action={saveContractAmounts} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={c.id} />
              <Field label="Montant total (MAD TTC)"><Input name="total_mad" inputMode="decimal" defaultValue={total ?? ""} placeholder="ex. 12000" className="w-40" /></Field>
              <Field label="Avance reçue (MAD)"><Input name="deposit_mad" inputMode="decimal" defaultValue={deposit ?? ""} placeholder="ex. 6000" className="w-40" /></Field>
              <SubmitButton size="lg">Enregistrer le montant</SubmitButton>
            </ActionForm>
          </CardBody>
        )}
        {c.status !== "signe" && (
          <details className="border-t border-line">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-rose-700">Modifier le texte du contrat</summary>
            <CardBody className="border-t border-line">
              <ActionForm action={saveContract} className="space-y-3">
                <input type="hidden" name="id" value={c.id} />
                <Textarea name="body" rows={18} defaultValue={c.body} className="font-mono text-xs" />
                <SubmitButton>Enregistrer</SubmitButton>
              </ActionForm>
            </CardBody>
          </details>
        )}
      </Card>

      <DocShell>
        <DocHeader company={company} kind="Contrat de prestation" number={c.number} date={c.created_at.slice(0, 10)} />
        <section className="space-y-2">
          <p><b>Entre</b> {company?.legal_name ?? "Bohemia Events"}{company?.address ? `, ${company.address.replace(/\n/g, ", ")}` : ""}{company?.ice ? `, ICE ${company.ice}` : ""}, ci-après « le prestataire »,</p>
          <p><b>Et</b> {client?.name ?? "—"}{client?.address ? `, ${client.address}` : ""}{client?.phone ? `, tél. ${client.phone}` : ""}, ci-après « le client ».</p>
        </section>
        <ClientBlock client={client} event={ev} />
        {ev && (
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([["Installation", ev.setup_at], ["Début", ev.start_at], ["Fin", ev.end_at], ["Démontage", ev.teardown_at]] as [string, string | null][]).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-sand-50 px-3 py-2 print:border print:border-line"><p className="text-[11px] text-ink-400">{k}</p><p className="font-semibold">{v ? formatDateTime(v) : "—"}</p></div>
            ))}
          </section>
        )}
        <section className="space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">Prestations choisies par le client</p>
          {ev?.formula_id && <FormulaBox formulaId={ev.formula_id} kids={ev.kids} photos={false} />}
          {acts.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {ACTIVITY_CATS.filter((k) => acts.some((x) => x.a.category === k.key)).map((k) => (
                <div key={k.key} className="break-inside-avoid"><p className="mb-1 font-semibold text-rose-700">{k.emoji} {k.label}</p>
                  <ul className="space-y-0.5">{acts.filter((x) => x.a.category === k.key).map((x) => <li key={x.a.code}>• {x.a.name}{usesQty(x.a) ? ` · ${x.qty} ${k.qtyLabel}` : ""}</li>)}</ul>
                </div>
              ))}
            </div>
          )}
          {others.length > 0 && (
            <div className="break-inside-avoid"><p className="mb-1 font-semibold text-rose-700">Décoration et prestations</p>
              <ul className="space-y-0.5">{others.map((l) => <li key={l.id}>• {Number(l.qty) > 1 ? `${Number(l.qty)} × ` : ""}{l.label}{l.details ? <span className="text-ink-500"> ({l.details})</span> : ""}</li>)}</ul>
            </div>
          )}
          {(extras.length > 0 || ev?.extras_notes) && (
            <div className="break-inside-avoid"><p className="mb-1 font-semibold text-rose-700">Extras</p>
              {extras.length > 0 && <ul className="space-y-0.5">{extras.map((x) => <li key={x.id}>• {x.qty !== 1 ? `${x.qty} × ` : ""}{x.label}{x.note ? <span className="text-ink-500"> ({x.note})</span> : ""}</li>)}</ul>}
              {ev?.extras_notes && <p className="mt-1 whitespace-pre-line">{ev.extras_notes}</p>}
            </div>
          )}
          {!ev?.formula_id && acts.length === 0 && others.length === 0 && extras.length === 0 && !ev?.extras_notes && <p className="text-ink-500">Aucune prestation enregistrée sur l&apos;événement.</p>}
        </section>
        <section className="whitespace-pre-line">{body}</section>
        <section className="break-inside-avoid rounded-xl border-2 border-plum-200 bg-plum-50 p-4 print:bg-white">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-lg font-bold tabular-nums"><span>Montant total</span><span>{total != null ? `${money2(total)} TTC` : blank}</span></div>
          {deposit != null && <div className="flex flex-wrap justify-between gap-2 tabular-nums"><span>Avance reçue</span><span>{money2(deposit)}</span></div>}
          {deposit != null && total != null && <div className="flex flex-wrap justify-between gap-2 tabular-nums"><span>Reste à régler</span><span>{money2(Math.max(total - deposit, 0))}</span></div>}
        </section>
        <section className="grid gap-6 pt-4 sm:grid-cols-2">
          {["Le prestataire", "Le client"].map((w) => (
            <div key={w} className="break-inside-avoid rounded-xl border border-dashed border-line p-4"><p className="font-semibold">{w}</p><p className="text-xs text-ink-400">Signature précédée de « lu et approuvé »</p><div className="h-20" /></div>
          ))}
        </section>
        <DocFooter company={company} />
      </DocShell>
    </div>
  );
}
