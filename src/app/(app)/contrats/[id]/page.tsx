import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSignature } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { PrintButton } from "@/components/print-button";
import { requirePerm } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CONTRACT_STATUS } from "@/lib/clients";
import { formatDate } from "@/lib/dates";
import { loadContractDoc } from "@/lib/contract-data";
import { setContractStatus, saveContract } from "../../devis/actions";
import { resetContractFields, saveContractAmounts, saveContractFields } from "../actions";
import { CONTRACT_BOXES } from "../boxes";

export const metadata = { title: "Contrat" };

/** Une ligne des conditions : « 1. Titre. » en gras, et **…** en gras. */
function Para({ text }: { text: string }) {
  const m = text.match(/^(\d+\.\s[^.]+\.)\s*(.*)$/s);
  const head = m ? m[1] : null;
  const rest = m ? m[2] : text;
  return (
    <p>
      {head && <b>{head} </b>}
      {rest.split(/(\*\*[^*]+\*\*)/).map((part, i) => part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : <span key={i}>{part}</span>)}
    </p>
  );
}

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePerm(["finance.view", "quotes.make"]);
  const supabase = await createClient();
  const doc = await loadContractDoc(supabase, id);
  if (!doc) notFound();
  const { c, ev, q, auto, val, edited, paras, signed, total, deposit } = doc;

  return (
    <div className="space-y-6">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden">
        <span className="flex items-center gap-3 text-sm">
          {ev && <Link href={`/evenements/${ev.id}`} className="link">← {ev.name}</Link>}
          {q && <Link href={`/devis/${q.id}`} className="link">Devis {q.number}</Link>}
          <Badge tone={CONTRACT_STATUS[c.status].tone}>{CONTRACT_STATUS[c.status].label}</Badge>
        </span>
        <PrintButton />
      </div>

      <Card className="mx-auto max-w-4xl print:hidden">
        <CardHeader icon={<FileSignature />} tone="rose" title="Contrat client" subtitle="Tapez le montant, vérifiez les cases, puis imprimez ou enregistrez en PDF. Envoyez-le au client une fois l'avance reçue." />
        {c.status !== "signe" && (
          <CardBody className="border-t border-line">
            <ActionForm action={saveContractAmounts} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={c.id} />
              <Field label="Total TTC (DH)"><Input name="total_mad" inputMode="decimal" defaultValue={total ?? ""} placeholder="ex. 15000" className="w-40" /></Field>
              <Field label="Avance (DH)" hint="Vide = 50 %"><Input name="deposit_mad" inputMode="decimal" defaultValue={deposit ?? ""} placeholder="ex. 7500" className="w-40" /></Field>
              <SubmitButton size="lg">Enregistrer le montant</SubmitButton>
            </ActionForm>
          </CardBody>
        )}
        <CardBody className="flex flex-wrap items-end gap-3 border-t border-line">
          {c.status === "brouillon" && (
            <ActionForm action={setContractStatus}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="envoye" /><SubmitButton size="lg" variant="secondary">Envoyé au client</SubmitButton></ActionForm>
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
          <details className="border-t border-line">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-rose-700">Modifier les cases (thème, horaires, prestations…)</summary>
            <CardBody className="space-y-3 border-t border-line">
              <ActionForm action={saveContractFields} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="id" value={c.id} />
                {CONTRACT_BOXES.map((b) => (
                  <label key={b.key} className={b.wide ? "sm:col-span-2" : ""}>
                    <span className="label">{b.label}</span>
                    <input type="hidden" name={`auto_${b.key}`} value={auto[b.key]} />
                    <Textarea name={b.key} rows={b.rows ?? 1} defaultValue={val(b.key)} />
                  </label>
                ))}
                <div className="sm:col-span-2"><SubmitButton size="lg">Enregistrer les cases</SubmitButton></div>
              </ActionForm>
              {edited && (
                <ActionForm action={resetContractFields}><input type="hidden" name="id" value={c.id} /><SubmitButton variant="ghost">Reprendre les infos de l&apos;événement</SubmitButton></ActionForm>
              )}
            </CardBody>
          </details>
        )}
        {c.status !== "signe" && (
          <details className="border-t border-line">
            <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-rose-700">Modifier les conditions (1 à 7)</summary>
            <CardBody className="border-t border-line">
              <ActionForm action={saveContract} className="space-y-3">
                <input type="hidden" name="id" value={c.id} />
                <Textarea name="body" rows={18} defaultValue={c.body} className="text-xs" />
                <SubmitButton>Enregistrer</SubmitButton>
              </ActionForm>
            </CardBody>
          </details>
        )}
      </Card>

      {/* ----- Le contrat, sur le modèle Bohemia ----- */}
      <article className="card mx-auto max-w-4xl overflow-hidden bg-white text-[12px] leading-snug text-[#3a3337] print:max-w-none print:border-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 bg-[#F8F1F1] px-6 py-5 sm:px-10">
          <div>
            <p className="text-2xl font-bold tracking-wide">BOHEMIA EVENTS</p>
            <p className="mt-1 text-lg font-bold tracking-wide">CONTRAT DE PRESTATION &amp; LOCATION</p>
            <p className="mt-2 text-[11px] text-ink-500">Décoration • Événementiel • Animation | Conditions particulières et accord du client</p>
          </div>
          <p className="shrink-0 text-right text-[11px] text-ink-500">N° {c.number}</p>
        </header>
        <div className="space-y-4 px-6 py-5 sm:px-10">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {CONTRACT_BOXES.filter((b) => b.key !== "fait").map((b) => (
              <div key={b.key} className={b.wide ? "col-span-2" : ""}>
                <p className="mb-0.5 font-bold">{b.label}</p>
                <p className={`whitespace-pre-line rounded border border-[#E7C9CF] bg-[#FDF6F7] px-2 py-1.5 ${b.rows && b.rows > 1 ? "min-h-[3.2em]" : "min-h-[2em]"}`}>{val(b.key) || " "}</p>
              </div>
            ))}
          </div>
          <section className="space-y-1.5 text-[11px] leading-snug">
            {paras.map((p, i) => <Para key={i} text={p} />)}
          </section>
          <section className="break-inside-avoid space-y-2">
            <div className="grid grid-cols-2 items-end gap-4">
              <div><p className="mb-0.5 font-bold">Fait à / le</p><p className="rounded border border-[#E7C9CF] bg-[#FDF6F7] px-2 py-1.5">{val("fait") || " "}</p></div>
              <p className="flex items-center gap-2 pb-1.5"><span className="inline-block h-3.5 w-3.5 rounded-sm border border-[#8F8CC9] bg-[#E4E3F7]" /> Lu et approuvé : contrat et devis référencé</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              {["Signature du client", "Signature Bohemia Events"].map((w) => (
                <div key={w}><p className="mb-0.5 font-bold">{w}</p><div className="h-20 rounded border border-[#E7C9CF]" /></div>
              ))}
            </div>
          </section>
          <p className="border-t border-line pt-2 text-[10px] text-ink-400">BOHEMIA EVENTS | Contrat {c.number}</p>
        </div>
      </article>
    </div>
  );
}
